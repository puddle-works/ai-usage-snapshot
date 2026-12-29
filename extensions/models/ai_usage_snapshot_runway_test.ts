/**
 * Tests of the credit floor, the orb-hours threshold and the runway that
 * 2026.12.29.1 adds, through the two methods, against a fake amp and a fixed
 * clock. Every name and figure is invented.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { GlobalArgsSchema, model } from "./ai_usage_snapshot.ts";
import { readSettings } from "./_lib/settings.ts";
import { ampText, entry, type Json, World } from "./_lib/fake_world.ts";

const RENEWAL = "2027-01-05T00:00:00.000Z";
const tier = (orbs = "150.5", period = "2026-12-05 to 2027-01-05") =>
  `**Amp Gigawatt Tier:** agent usage $61.00 of $100.00 remaining (61%), orb usage ${orbs}h of 300h a1.small orb hours remaining (50%) - period ${period}, resets upon renewal in 13 days`;
const credits = (n: string) => `**Individual credits:** $${n} remaining`;
const workspace = (n: string, name = "zeldaworks") =>
  `**Workspace ${name}:** $${n} remaining - https://ampcode.com/workspaces/${name}`;

const T0 = "2026-12-22T08:00:00.000Z";
const at = (hours: number) =>
  new Date(Date.parse(T0) + hours * 3_600_000).toISOString();

const balance = (snapshot: Json, provider = "Amp credits") =>
  entry(snapshot, provider).allowances.find((a: Json) => a.name === "balance");
const orbs = (snapshot: Json) =>
  entry(snapshot, "Amp tier").allowances.find((a: Json) =>
    a.name === "orb hours"
  );

/** One run with these settings and credits; the personal balance back. */
async function once(settings: Record<string, unknown>, left: string) {
  const w = new World(settings);
  w.amp = ampText(tier(), credits(left));
  return balance(await w.run(T0));
}

/** Runs with the personal balance at each figure, hours apart. */
async function series(
  steps: [number, string][],
  settings: Record<string, unknown> = {},
  extra: string[] = [tier()],
) {
  const w = new World(settings);
  let last: Json = null;
  for (const [hours, left] of steps) {
    w.amp = ampText(...extra, credits(left));
    last = await w.run(at(hours));
  }
  return { w, last };
}

// ---- AC1: personal and workspace balances, each on its own --------------

Deno.test("AC1: personal and workspace credits are separate, each with its own floor and runway", async () => {
  const w = new World({ creditFloor: "20" });
  w.amp = ampText(tier(), credits("30.00"), workspace("18.00"));
  const s = await w.run(T0);
  assertEquals(balance(s).left, 30);
  assertEquals(balance(s).floor, { state: "above", at: 20 });
  assertEquals(balance(s).runway.state, "rate not known yet");
  const ws = balance(s, "Amp workspace credits");
  assertEquals(ws.left, 18);
  assertEquals(ws.floor, { state: "at or below", at: 20 });
  assertEquals(ws.runway.state, "rate not known yet");
  w.amp = ampText(tier(), credits("30.00"), workspace("17.00"));
  const next = await w.run(at(1));
  assertEquals(balance(next).runway.state, "not falling");
  assertEquals(
    balance(next, "Amp workspace credits").runway.state,
    "runs out before renewal",
  );
});

Deno.test("AC1: two workspaces each get a floor, but no runway, since they can't be told apart", async () => {
  const w = new World({ creditFloor: "20" });
  w.amp = ampText(
    tier(),
    credits("30.00"),
    workspace("10.00"),
    workspace("40.00", "linkworks"),
  );
  await w.run(T0);
  const s = await w.run(at(1));
  const one = balance(s, "Amp workspace credits 1");
  const two = balance(s, "Amp workspace credits 2");
  assertEquals(one.floor.state, "at or below");
  assertEquals(two.floor.state, "above");
  for (const a of [one, two]) {
    assertEquals(a.runway, {
      state: "workspaces can't be told apart",
      ratePerDay: null,
      runsOutAt: null,
      renewsAt: null,
    });
  }
  assertEquals(Object.keys(entry(s, "Amp workspace credits 1").burn), []);
  const text = await w.ask(at(1));
  assertStringIncludes(
    text!,
    "- Amp workspace credits 1: $10.00 left, at or below the $20.00 floor",
  );
  const all = JSON.stringify(w.writes) + w.logs.join("\n");
  for (const name of ["zeldaworks", "linkworks", "Zelda", "zeldaf"]) {
    assert(!all.includes(name), name);
  }
});

// ---- AC2: the floor and the orb-hours threshold -------------------------

Deno.test("AC2: a balance at or below the floor is flagged, near it is near, above it is not", async () => {
  const cases: [string, string][] = [
    ["19.99", "at or below"],
    ["20.00", "at or below"],
    ["20.01", "near"],
    ["25.00", "near"],
    ["25.01", "above"],
  ];
  for (const [left, state] of cases) {
    const a = await once({ creditFloor: "20" }, left);
    assertEquals(a.floor, { state, at: 20 }, left);
  }
});

Deno.test("AC2: near is counted in whole cents, so a 15% margin over $20 includes $23.00", async () => {
  const s = { creditFloor: "20", nearPercent: "15" };
  assertEquals((await once(s, "23.00")).floor.state, "near");
  assertEquals((await once(s, "23.01")).floor.state, "above");
});

Deno.test("AC2: a floor of 0 is reached only at 0 and is never near", async () => {
  assertEquals(
    (await once({ creditFloor: "0" }, "0.00")).floor.state,
    "at or below",
  );
  assertEquals((await once({ creditFloor: "0" }, "0.01")).floor.state, "above");
});

Deno.test("AC2: with no floor set, the balance says so and the answer is today's", async () => {
  const w = new World();
  w.amp = ampText(tier(), credits("1.00"));
  const s = await w.run(T0);
  assertEquals(balance(s).floor, { state: "no floor set", at: null });
  assertEquals(orbs(s).floor, { state: "no floor set", at: null });
  const text = await w.ask(T0);
  assertEquals(text!.split("\n").length, 3);
});

Deno.test("AC2: an empty nearPercent reads as 25, and a floor given as a number is taken", async () => {
  assertEquals(
    (await once({ creditFloor: "20", nearPercent: "" }, "25.00")).floor.state,
    "near",
  );
  assertEquals(
    (await once({ creditFloor: 20 }, "19.00")).floor.state,
    "at or below",
  );
});

Deno.test("AC2: orb hours are flagged at or near the threshold, in tenths of an hour", async () => {
  const cases: [string, string][] = [
    ["99.9", "at or below"],
    ["100.0", "at or below"],
    ["100.1", "near"],
    ["125.0", "near"],
    ["125.1", "above"],
  ];
  for (const [left, state] of cases) {
    const w = new World({ orbHoursThreshold: "100" });
    w.amp = ampText(tier(left));
    assertEquals(orbs(await w.run(T0)).floor, { state, at: 100 }, left);
  }
});

Deno.test("AC2: a tier with no orbs has no threshold or runway", async () => {
  const w = new World({ orbHoursThreshold: "100" });
  w.amp = ampText(tier().replace("150.5h of 300h", "0h of 0h"));
  const a = orbs(await w.run(T0));
  assertEquals(a.floor, null);
  assertEquals(a.runway, null);
  assertEquals((await w.ask(T0))!.split("\n").length, 2);
});

Deno.test("AC2: the answer names each floor or threshold reached or near", async () => {
  const w = new World({ creditFloor: "20", orbHoursThreshold: "100" });
  w.amp = ampText(tier("110.0"), credits("18.00"), workspace("24.00"));
  await w.run(T0);
  const lines = (await w.ask(T0))!.split("\n");
  assertEquals(lines.slice(-3), [
    "- Amp tier: orb hours 110.0h left, near the 100.0h threshold",
    "- Amp credits: $18.00 left, at or below the $20.00 floor",
    "- Amp workspace credits: $24.00 left, near the $20.00 floor",
  ]);
});

Deno.test("AC2: settings that don't fit are refused by name, unquoted, before amp runs", async () => {
  const bad: Record<string, string>[] = [
    { creditFloor: "-1" },
    { creditFloor: "abc" },
    { creditFloor: "0x10" },
    { creditFloor: "1e3" },
    { creditFloor: "Infinity" },
    { creditFloor: "1" + "0".repeat(400) },
    { orbHoursThreshold: "many" },
    { nearPercent: "1001" },
  ];
  for (const settings of bad) {
    const [name, value] = Object.entries(settings)[0];
    const w = new World(settings);
    const error = await assertRejects(() => w.run(T0));
    assertStringIncludes((error as Error).message, `The ${name} setting`);
    assert(!(error as Error).message.includes(value.slice(0, 20)), value);
    assertEquals(w.ampRuns, 0);
  }
});

Deno.test("AC2: a blank setting from YAML reads as empty", () => {
  const s = readSettings({
    periods: "",
    providers: "",
    maxAgeHours: "24",
    creditFloor: null,
    orbHoursThreshold: undefined,
    nearPercent: null,
  });
  assertEquals(s.floors, { credit: null, orbHours: null, nearPercent: 25 });
});

// ---- AC3: the runway ----------------------------------------------------

Deno.test("AC3: a fall that runs out before renewal is flagged with the run-out date", async () => {
  const { w, last } = await series([[0, "30.00"], [1, "29.00"], [2, "28.00"]]);
  assertEquals(balance(last).runway, {
    state: "runs out before renewal",
    ratePerDay: 24,
    runsOutAt: "2026-12-23T14:00:00.000Z",
    renewsAt: RENEWAL,
  });
  const text = await w.ask(at(2));
  assertStringIncludes(
    text!,
    "\n- Amp credits: runs out about 2026-12-23 14:00 UTC at $24.00 a day, before the renewal on 2027-01-05 00:00 UTC",
  );
});

Deno.test("AC3: the first reading has no rate yet, and an hourly run a minute early still gives one", async () => {
  const first = await series([[0, "30.00"]]);
  assertEquals(balance(first.last).runway.state, "rate not known yet");
  const early = await series([[0, "30.00"], [59 / 60, "29.00"]]);
  assertEquals(balance(early.last).runway.state, "runs out before renewal");
  const tooSoon = await series([[0, "30.00"], [0.5, "29.00"]]);
  assertEquals(balance(tooSoon.last).runway.state, "rate not known yet");
});

Deno.test("AC3: a fall that lasts to renewal is not flagged in the answer", async () => {
  const { w, last } = await series([[0, "30.00"], [1, "29.99"]]);
  assertEquals(balance(last).runway.state, "lasts to renewal");
  assertEquals(balance(last).runway.ratePerDay, 0.24);
  assert(!(await w.ask(at(1)))!.includes("runs out"));
});

Deno.test("AC3: a top-up starts the readings again", async () => {
  const { last } = await series([[0, "30.00"], [1, "29.00"], [2, "50.00"]]);
  assertEquals(balance(last).runway.state, "rate not known yet");
  assertEquals(entry(last, "Amp credits").burn.balance.length, 1);
});

Deno.test("AC3: readings older than 7 days are dropped", async () => {
  const { last } = await series([[0, "30.00"], [8 * 24, "20.00"]]);
  assertEquals(balance(last).runway.state, "rate not known yet");
});

Deno.test("AC3: with no readable renewal, the rate and run-out date are still given", async () => {
  const cases = [
    [],
    [tier("150.5", "2026-11-05 to 2026-12-05")],
    ["**Amp Gigawatt Tier:** something new"],
  ];
  for (const extra of cases) {
    const { last } = await series([[0, "30.00"], [1, "29.00"]], {}, extra);
    assertEquals(balance(last).runway, {
      state: "no renewal date",
      ratePerDay: 24,
      runsOutAt: "2026-12-23T14:00:00.000Z",
      renewsAt: null,
    });
  }
});

Deno.test("AC3: no fall, or a fall under half a cent, is not falling", async () => {
  for (const next of ["30.00", "29.996"]) {
    const { last } = await series([[0, "30.00"], [1, next]]);
    assertEquals(balance(last).runway, {
      state: "not falling",
      ratePerDay: 0,
      runsOutAt: null,
      renewsAt: RENEWAL,
    });
  }
});

Deno.test("AC3: a balance at 0 has run out, and the answer says so with no floor set", async () => {
  const { w, last } = await series([[0, "0.00"]]);
  assertEquals(balance(last).runway.state, "run out");
  assertStringIncludes((await w.ask(T0))!, "\n- Amp credits: run out");
});

Deno.test("AC3: a tiny rate on a large balance gives a capped date, not an error", async () => {
  const { last } = await series([[0, "100000.00"], [1, "99999.99"]]);
  assertEquals(balance(last).runway.state, "lasts to renewal");
  assertEquals(balance(last).runway.runsOutAt, "2027-02-05T00:00:00.000Z");
  const none = await series([[0, "100000.00"], [1, "99999.99"]], {}, []);
  assertEquals(
    balance(none.last).runway.runsOutAt,
    new Date(Date.parse(at(1)) + 400 * 86_400_000).toISOString(),
  );
});

Deno.test("AC3: a rate under a cent a day is written so", async () => {
  const { w } = await series([[0, "0.02"], [80, "0.01"]]);
  assertStringIncludes(
    (await w.ask(at(80)))!,
    "at under $0.01 a day, before the renewal on",
  );
});

Deno.test("AC3: a runway line whose run-out has passed when asked is left out", async () => {
  const { w } = await series([[0, "30.00"], [1, "29.00"], [2, "28.00"]], {
    maxAgeHours: "48",
  });
  assertStringIncludes((await w.ask(at(27)))!, "runs out about");
  assert(!(await w.ask(at(31)))!.includes("runs out"));
});

Deno.test("AC3: orb hours get a runway from today's pace, stored but not answered", async () => {
  const w = new World();
  w.amp = ampText(tier("160.0"));
  await w.run(T0);
  w.amp = ampText(tier("150.0"));
  const s = await w.run(at(16));
  assertEquals(orbs(s).runway, {
    state: "runs out before renewal",
    ratePerDay: 15,
    runsOutAt: orbs(s).runsOutAt,
    renewsAt: RENEWAL,
  });
  assert(orbs(s).runsOutAt < RENEWAL);
  assert(!(await w.ask(at(16)))!.includes("\n- Amp tier: orb hours"));
});

Deno.test("AC3: orb hours that hardly fall between readings are not falling", async () => {
  const w = new World();
  w.amp = ampText(tier("150.0"));
  await w.run(T0);
  const s = await w.run(at(16));
  assertEquals(orbs(s).runway, {
    state: "not falling",
    ratePerDay: 0,
    runsOutAt: null,
    renewsAt: RENEWAL,
  });
});

Deno.test("AC3: an item no longer listed loses its readings, so its return starts afresh", async () => {
  const w = new World();
  w.amp = ampText(tier(), credits("30.00"));
  await w.run(T0);
  w.amp = ampText(tier());
  await w.run(at(1));
  w.amp = ampText(tier(), credits("20.00"));
  assertEquals(balance(await w.run(at(2))).runway.state, "rate not known yet");
});

// ---- AC4: what 2026.12.22.1 wrote still works ---------------------------

const OLD = JSON.parse(
  await Deno.readTextFile(
    new URL("./fixtures/snapshot_2026_12_22_1.json", import.meta.url),
  ),
);

Deno.test("AC4: a snapshot stored by 2026.12.22.1 gives exactly its answer, with no new setting", async () => {
  const w = new World();
  w.keep("result", OLD.snapshot);
  assertEquals(await w.ask(OLD.askedAt), OLD.answer);
});

Deno.test("AC4: a run after 2026.12.22.1's snapshot keeps its paces and adds the new fields", async () => {
  const w = new World({ periods: "", providers: "", maxAgeHours: "24" });
  w.keep("result", OLD.snapshot);
  w.amp = ampText(tier("140.5"), credits("27.75"));
  const s = await w.run("2026-12-23T04:00:00.000Z");
  assertEquals(orbs(s).change, "down 10.0h");
  assertEquals(orbs(s).paceKnown, true);
  assertEquals(balance(s).floor.state, "no floor set");
  assertEquals(balance(s).runway.state, "rate not known yet");
});

Deno.test("AC4: the upgrade adds the three settings, empty, and keeps the rest", () => {
  const upgrades = model.upgrades;
  assertEquals(upgrades.at(-1)!.toVersion, model.version);
  assertEquals(model.version, "2026.12.29.1");
  const old = { periods: "[]", providers: "", maxAgeHours: "12" };
  const copy = structuredClone(old);
  const up = upgrades.at(-1)!.upgradeAttributes(old);
  assertEquals(old, copy);
  assertEquals(up, {
    periods: "[]",
    providers: "",
    maxAgeHours: "12",
    creditFloor: "",
    orbHoursThreshold: "",
    nearPercent: "",
  });
  assertEquals(upgrades.at(-1)!.upgradeAttributes(up), up);
  assertEquals(
    upgrades.at(-1)!.upgradeAttributes({ ...old, creditFloor: "5" })
      .creditFloor,
    "5",
  );
  assert(GlobalArgsSchema.safeParse(up).success);
});

Deno.test("AC4: a definition with only today's settings, and none at all, still runs", async () => {
  for (
    const settings of [{ periods: "", providers: "", maxAgeHours: "24" }, {}]
  ) {
    const w = new World(settings);
    w.amp = ampText(tier(), credits("30.00"));
    const s = await w.run(T0);
    assertEquals(balance(s).floor.state, "no floor set");
  }
});

// ---- what must stay true ------------------------------------------------

Deno.test("no account or workspace name, email or key reaches a record, log or answer when flags fire", async () => {
  const key = ["sk", "ant", "api03", "x".repeat(20)].join("-");
  const w = new World({ creditFloor: "50", orbHoursThreshold: "200" });
  const lines = [tier(), credits("30.00"), workspace("40.00")];
  w.amp = ampText(...lines, `**Workspace ${key}:** $1.00 remaining`);
  await w.run(T0);
  w.amp = ampText(...lines.slice(0, 1), credits("29.00"), workspace("39.00"));
  await w.run(at(1));
  await w.ask(at(1));
  const all = JSON.stringify(w.writes) + w.logs.join("\n");
  for (const secret of ["zelda", "Zelda", "Fitzwilliam", "sk-ant", key]) {
    assert(!all.includes(secret), secret);
  }
  assertStringIncludes(all, "at or below the $50.00 floor");
});
