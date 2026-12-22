/**
 * Tests of the behaviour of @puddleworks/ai-usage-snapshot, through its two
 * methods, against a fake amp and a fixed clock. Every name and figure is
 * invented.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { parse } from "jsr:@std/yaml@1";
import { ampText, claude, entry, type Json, World } from "./_lib/fake_world.ts";
import { nextReset } from "./_lib/time.ts";

const TIER =
  "**Amp Gigawatt Tier:** agent usage $61.00 of $100.00 remaining (61%), orb usage 150.5h of 300h a1.small orb hours remaining (50%) - period 2026-12-05 to 2027-01-05, resets upon renewal in 13 days";
const CREDITS =
  "**Individual credits:** $12.00 remaining (set up auto-reload to avoid running out) - https://ampcode.com/settings";
const RESET = "2026-12-26T09:00Z"; // the weekly period began 2026-12-19T09:00Z

const allowance = (snapshot: Json, provider: string, name = "weekly limit") => {
  const a = entry(snapshot, provider).allowances.find((x: Json) =>
    x.name === name
  );
  if (!a) throw new Error(`no ${name} for ${provider}`);
  return a;
};

// ---- AC1: what is read -------------------------------------------------

Deno.test("AC1: a run stores a dated snapshot with every provider's allowance and reset", async () => {
  const w = new World({
    providers: [{
      name: "OpenCode Go direct",
      behavior: "go",
      record: "check",
      readAt: "at",
      when: { field: "status", is: "active" },
      allowances: [
        {
          name: "weekly",
          period: "7d",
          used: "weekly.percent",
          resets: "weekly.resetsAt",
        },
        {
          name: "monthly",
          period: "month",
          used: "monthly.percent",
          resets: "monthly.resetsAt",
        },
      ],
    }],
  });
  w.amp = ampText(
    TIER,
    CREDITS,
    "**Workspace zeldaworks:** $40.50 remaining - https://ampcode.com/workspaces/zeldaworks",
    '**Claude Subscription "Work":** 5-hour limit 91% remaining, resets in 2 hours (2026-12-22T22:00Z); weekly limit 80% remaining, resets in 3 days (2026-12-26T09:00Z); Fable weekly limit 100% remaining, resets in 3 days (2026-12-26T09:00Z), last seen 2 hours ago; last seen 9 seconds ago while Amp used it - https://ampcode.com/settings/model-routing',
    '**Claude Subscription "Home":** weekly limit 70% remaining, resets in 3 days (2026-12-26T09:00Z); last seen 3 minutes ago while Amp used it',
    '**ChatGPT Subscription "ChatGPT":** weekly limit 55% remaining, resets in 3 days (2026-12-26T09:00Z) - https://ampcode.com/settings/model-routing',
  );
  w.records.go = [{
    name: "check",
    attributes: {
      status: "active",
      at: "2026-12-22T19:30:00.000Z",
      weekly: { percent: 20, resetsAt: "2026-12-28T00:00:00.000Z" },
      monthly: { percent: 50, resetsAt: "2027-01-01T00:00:00.000Z" },
      detail: "never copied",
    },
  }, { name: "other", attributes: {} }];
  const s = await w.run("2026-12-22T20:00:00.000Z");
  assertEquals(s.ranAt, "2026-12-22T20:00:00.000Z");
  assertEquals(s.items.map((i: Json) => i.provider), [
    "Amp tier",
    "Amp credits",
    "Amp workspace credits",
    "Claude (Work)",
    "Claude (Home)",
    "ChatGPT",
    "OpenCode Go direct",
  ]);
  const agent = allowance(s, "Amp tier", "agent usage");
  assertEquals([agent.left, agent.amount, agent.share, agent.unit], [
    61,
    100,
    61,
    "$",
  ]);
  assertEquals(agent.resetsAt, "2027-01-05T00:00:00.000Z");
  assertEquals(allowance(s, "Amp tier", "orb hours").left, 150.5);
  assertEquals(allowance(s, "Amp credits", "balance").left, 12);
  assertEquals(allowance(s, "Amp workspace credits", "balance").left, 40.5);
  assertEquals(
    entry(s, "Claude (Work)").allowances.map((
      a: Json,
    ) => [a.name, a.left, a.resetsAt, a.readAt]),
    [
      [
        "5-hour limit",
        91,
        "2026-12-22T22:00:00.000Z",
        "2026-12-22T19:59:51.000Z",
      ],
      [
        "weekly limit",
        80,
        "2026-12-26T09:00:00.000Z",
        "2026-12-22T19:59:51.000Z",
      ],
      [
        "Fable weekly limit",
        100,
        "2026-12-26T09:00:00.000Z",
        "2026-12-22T18:00:00.000Z",
      ],
    ],
  );
  assertEquals(
    allowance(s, "ChatGPT").readAt,
    "2026-12-22T20:00:00.000Z",
  );
  const go = allowance(s, "OpenCode Go direct", "weekly");
  assertEquals([go.left, go.readAt], [80, "2026-12-22T19:30:00.000Z"]);
  // 9 days and 4.5 hours of December's 31 days are left.
  assertEquals(
    Math.round(allowance(s, "OpenCode Go direct", "monthly").line),
    30,
  );
  assertEquals(w.writes.length, 1);
  assertEquals(w.ampRuns, 1);
});

// ---- AC2: verdicts -----------------------------------------------------

/** One weekly Claude limit at each time; the last run's entry. */
async function weekly(
  readings: [time: string, left: number, seen?: string, resets?: string][],
  settings = {},
): Promise<Json> {
  const w = new World(settings);
  let s: Json;
  for (const [time, left, seen, resets] of readings) {
    w.amp = ampText(claude(left, resets ?? RESET, seen));
    s = await w.run(time);
  }
  return entry(s, "Claude (Work)");
}

Deno.test("AC2: at or above the line is continue, below it slow down", async () => {
  // Half the week is left at 21:00 on the 22nd, so the line is 50%.
  const at = "2026-12-22T21:00:00.000Z";
  assertEquals((await weekly([[at, 51]])).verdict, "continue");
  assertEquals((await weekly([[at, 50]])).verdict, "continue");
  const below = await weekly([[at, 49]]);
  assertEquals(below.verdict, "slow down");
  assertEquals(below.allowances[0].line, 50);
  assertEquals(below.allowances[0].runsOutAt, null);
});

Deno.test("AC2: above the line is continue, however fast the pace", async () => {
  const e = await weekly([
    ["2026-12-22T09:00:00.000Z", 100],
    ["2026-12-22T21:00:00.000Z", 60],
  ]);
  assertEquals(e.verdict, "continue");
});

Deno.test("AC2: below the line and used up before the reset at this pace is switch", async () => {
  const e = await weekly([
    ["2026-12-22T09:00:00.000Z", 50],
    ["2026-12-22T21:00:00.000Z", 40],
  ]);
  assertEquals(e.verdict, "switch");
  // 10 points in 12 hours: the other 40 last 48 hours.
  assertEquals(e.allowances[0].runsOutAt, "2026-12-24T21:00:00.000Z");
});

Deno.test("AC2: below the line at a pace that lasts is slow down", async () => {
  const e = await weekly([
    ["2026-12-22T09:00:00.000Z", 45],
    ["2026-12-22T21:00:00.000Z", 42],
  ]);
  assertEquals(e.verdict, "slow down");
});

Deno.test("AC2: readings too close, a drop of a point, or a new period give no pace", async () => {
  // 3 hours apart is under a fiftieth of a week.
  assertEquals(
    (await weekly([
      ["2026-12-22T18:00:00.000Z", 45],
      ["2026-12-22T21:00:00.000Z", 30],
    ])).verdict,
    "slow down",
  );
  assertEquals(
    (await weekly([
      ["2026-12-22T17:00:00.000Z", 4],
      ["2026-12-22T21:00:00.000Z", 3],
    ])).verdict,
    "slow down",
  );
  const next = await weekly([
    ["2026-12-26T08:00:00.000Z", 90],
    ["2026-12-26T21:00:00.000Z", 60, "", "2027-01-02T09:00Z"],
  ]);
  assertEquals(next.verdict, "slow down");
  assertStringIncludes(next.allowances[0].change, "new period");
});

Deno.test("AC2: a top-up starts the pace afresh, even one between two readings", async () => {
  const w = new World({
    periods: [{
      allowance: "Amp credits",
      amount: 40,
      period: "7d",
      resets: "2026-12-26",
    }],
  });
  const credits = (n: number) =>
    ampText(`**Individual credits:** $${n.toFixed(2)} remaining`);
  let s: Json;
  for (
    const [time, left] of [
      ["2026-12-21T00:00:00.000Z", 20],
      ["2026-12-21T12:00:00.000Z", 5],
      ["2026-12-21T14:00:00.000Z", 5.2],
      ["2026-12-21T16:00:00.000Z", 5],
    ] as const
  ) {
    w.amp = credits(left);
    s = await w.run(time);
  }
  const e = entry(s, "Amp credits");
  assertEquals(e.verdict, "slow down");
  assertEquals(e.allowances[0].runsOutAt, null);
});

Deno.test("AC2: nothing left is switch while the reset is ahead, at any age", async () => {
  assertEquals(
    (await weekly([["2026-12-22T21:00:00.000Z", 0]])).verdict,
    "switch",
  );
  assertEquals(
    (await weekly([["2026-12-22T21:00:00.000Z", 0, "2 days ago"]])).verdict,
    "switch",
  );
});

Deno.test("AC2: an ended period is not readable, even with nothing left", async () => {
  const e = await weekly([[
    "2026-12-26T10:00:00.000Z",
    0,
    "2 hours ago",
  ]]);
  assertEquals(e.verdict, "not readable");
  assertStringIncludes(e.reason, "period ended");
});

Deno.test("AC2: a reading from before the period began is not readable", async () => {
  const e = await weekly(
    [["2026-12-20T09:00:00.000Z", 5, "3 days ago"]],
    { maxAgeHours: 200 },
  );
  assertEquals(e.verdict, "not readable");
  assertStringIncludes(e.reason, "before this period");
});

Deno.test("AC2: a pause still to end is switch, one that has ended is ignored", async () => {
  const w = new World();
  const line = (until: string) =>
    ampText(
      `**Claude Subscription:** weekly limit 90% remaining, resets in 9 hours (${RESET}); last seen 1 day ago while Amp used it; paused by Amp after reaching a usage limit, resumes in 9 hours (${until}) - https://ampcode.com/settings/model-routing`,
    );
  w.amp = line("2026-12-24T09:00Z");
  let e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Claude");
  assertEquals(e.verdict, "switch");
  assertStringIncludes(e.reason, "paused by Amp until 2026-12-24 09:00 UTC");
  w.amp = line("2026-12-22T20:00Z").replace("1 day ago", "5 minutes ago");
  e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Claude");
  assertEquals(e.verdict, "continue");
});

Deno.test("AC2: a balance has no pacing line unless the settings give one", async () => {
  const w = new World();
  w.amp = ampText(CREDITS);
  let e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Amp credits");
  assertEquals(e.verdict, "no pacing line");

  // A month from the 1st: the date given has passed, so it rolls to 1 January.
  const m = new World({
    periods: [{
      allowance: "Amp credits",
      amount: 24,
      period: "month",
      resets: "2026-10-01",
    }],
  });
  m.amp = ampText(CREDITS);
  e = entry(await m.run("2026-12-22T21:00:00.000Z"), "Amp credits");
  assertEquals(e.allowances[0].resetsAt, "2027-01-01T00:00:00.000Z");
  assertEquals([e.allowances[0].share, e.verdict], [50, "continue"]);
});

Deno.test("AC2: a provider takes the strictest of its allowances", async () => {
  const w = new World();
  w.amp = ampText(
    `**Claude Subscription:** 5-hour limit 10% remaining, resets in 4 hours (2026-12-23T01:00Z); weekly limit 90% remaining, resets in 3 days (${RESET})`,
  );
  const e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Claude");
  assertEquals(e.allowances.map((a: Json) => a.verdict), [
    "slow down",
    "continue",
  ]);
  assertEquals(e.verdict, "slow down");
});

Deno.test("pace: a 5-hour limit read hourly gets one", async () => {
  const w = new World();
  const line = (left: number) =>
    ampText(
      `**Claude Subscription:** 5-hour limit ${left}% remaining, resets in 4 hours (2026-12-22T14:00Z)`,
    );
  w.amp = line(80);
  await w.run("2026-12-22T10:00:00.000Z");
  w.amp = line(20);
  const e = entry(await w.run("2026-12-22T11:00:00.000Z"), "Claude");
  assertEquals(e.verdict, "switch");
});

Deno.test("pace: a weekly limit read every 24 hours and 5 minutes gets one", async () => {
  const e = await weekly([
    ["2026-12-21T20:55:00.000Z", 60],
    ["2026-12-22T21:00:00.000Z", 40],
  ]);
  assertEquals(e.verdict, "switch");
});

Deno.test("pace: a weekly limit read every 12 hours with ages in hours uses the reading a day back", async () => {
  const e = await weekly([
    ["2026-12-21T09:00:00.000Z", 40, "1 hour ago"],
    ["2026-12-21T21:00:00.000Z", 35, "1 hour ago"],
    ["2026-12-22T09:01:00.000Z", 30, "1 hour ago"],
  ]);
  assertEquals(e.verdict, "switch");
});

Deno.test("pace: ages in hours are too coarse for a 5-hour limit", async () => {
  const w = new World();
  const line = (left: number, seen: string) =>
    ampText(
      `**Claude Subscription:** 5-hour limit ${left}% remaining, resets in 3 hours (2026-12-22T13:00Z); last seen ${seen} while Amp used it`,
    );
  w.amp = line(90, "1 hour ago");
  await w.run("2026-12-22T10:00:00.000Z");
  w.amp = line(55, "5 seconds ago");
  const e = entry(await w.run("2026-12-22T10:10:00.000Z"), "Claude");
  assertEquals(e.verdict, "slow down");
});

Deno.test("pace: a monthly allowance read every 10 minutes gets one, and keeps 200 readings at most", async () => {
  const w = new World();
  const start = Date.parse("2026-12-10T00:00:00.000Z");
  let s: Json;
  // 5 days, from $60 down by $8 a day: gone in under 3 days.
  for (let i = 0; i <= 5 * 144; i++) {
    const left = (60 - i / 18).toFixed(2);
    w.amp = ampText(
      TIER.replace("$61.00", `$${left}`).replace("(61%)", "(1%)"),
    );
    s = await w.run(new Date(start + i * 600_000).toISOString());
  }
  const e = entry(s, "Amp tier");
  assertEquals(allowance(s, "Amp tier", "agent usage").verdict, "switch");
  assert(e.memory["agent usage"].length > 30);
  assert(e.memory["agent usage"].length <= 200);
});

// ---- AC3: not readable -------------------------------------------------

Deno.test("AC3: amp missing, signed out, failing or too slow is not readable, with every provider it gave before", async () => {
  for (
    const [amp, why] of [
      [{ code: null, stdout: "", stderr: "", failure: "missing" }, "not found"],
      [
        { code: null, stdout: "", stderr: "", failure: "timeout" },
        "30 seconds",
      ],
      [{ code: 1, stdout: "", stderr: "Please log in. key abc" }, "signed in"],
      [{ code: 7, stdout: "", stderr: "boom sk-secret" }, "failed"],
      [{ code: 0, stdout: "Something else", stderr: "" }, "words it"],
    ] as const
  ) {
    const w = new World();
    w.amp = ampText(claude(80, RESET), CREDITS);
    await w.run("2026-12-22T20:00:00.000Z");
    w.amp = amp;
    const s = await w.run("2026-12-22T21:00:00.000Z");
    assertEquals(
      s.items.map((i: Json) => [i.provider, i.verdict]),
      [
        ["Amp", "not readable"],
        ["Claude (Work)", "not readable"],
        ["Amp credits", "not readable"],
      ],
    );
    assertStringIncludes(s.items[0].reason, why);
    assert(!JSON.stringify(s).includes("secret"));
    // And again: they stay listed until amp can be read.
    const t = await w.run("2026-12-22T22:00:00.000Z");
    assertEquals(t.items.length, 3);
    w.amp = ampText(claude(75, RESET), CREDITS);
    const u = await w.run("2026-12-22T23:00:00.000Z");
    assertEquals(u.items.map((i: Json) => i.provider), [
      "Claude (Work)",
      "Amp credits",
    ]);
    assertStringIncludes(
      allowance(u, "Claude (Work)").change,
      "not readable in the previous",
    );
  }
});

Deno.test("AC3: a gap of unreadable snapshots keeps the readings a pace needs", async () => {
  const w = new World();
  w.amp = ampText(claude(60, RESET));
  await w.run("2026-12-22T09:00:00.000Z");
  w.amp = { code: 1, stdout: "", stderr: "" };
  await w.run("2026-12-22T15:00:00.000Z");
  w.amp = ampText(claude(40, RESET));
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(entry(s, "Claude (Work)").verdict, "switch");
});

Deno.test("AC3: usage unavailable and unknown wording are not readable, never zero", async () => {
  const w = new World();
  w.amp = ampText(
    '**OpenCode Go API Key "OpenCode Go":** usage temporarily unavailable - https://ampcode.com/settings/model-routing',
    "**Claude Subscription:** weekly allowance is 40 percent full",
    "**Amp Gigawatt Tier:** unlimited agent usage remaining",
    "**Individual credits:** lots remaining",
    "**Moon credits for Zelda:** 5% remaining",
    "**Fun fact:** you started early",
  );
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(
    s.items.map((i: Json) => [i.provider, i.verdict, i.allowances.length]),
    [
      ["OpenCode Go", "not readable", 0],
      ["Claude", "not readable", 0],
      ["Amp tier", "not readable", 0],
      ["Amp credits", "not readable", 0],
      ["Another Amp entry", "not readable", 0],
    ],
  );
  assertStringIncludes(s.items[0].reason, "temporarily unavailable");
  assert(!JSON.stringify(s).includes("Moon"));
});

Deno.test("AC3: a reading that may be older than the limit is not readable", async () => {
  const at = "2026-12-22T21:00:00.000Z";
  const old = await weekly([[at, 75, "1 day ago"]]);
  assertEquals(old.verdict, "not readable");
  assertStringIncludes(old.reason, "1 day ago");
  assertEquals((await weekly([[at, 75, "23 hours ago"]])).verdict, "continue");
  assertEquals(
    (await weekly([[at, 75, "1 day ago"]], { maxAgeHours: 48 })).verdict,
    "continue",
  );
});

const GO = {
  name: "Go",
  behavior: "go",
  record: "check",
  readAt: "at",
  when: { field: "status", is: "active" },
  allowances: [{
    name: "weekly",
    period: "7d",
    used: "weekly.percent",
    resets: "weekly.resetsAt",
  }],
};

Deno.test("AC3: another behavior's record that is missing or doesn't fit is not readable, by field name only", async () => {
  const good = {
    status: "active",
    at: "2026-12-22T20:00:00.000Z",
    weekly: { percent: 10, resetsAt: "2026-12-26T09:00:00.000Z" },
  };
  const cases: [Json[] | Error, string][] = [
    [[], "no stored record"],
    [new Error("sk-secret"), "could not be read"],
    [[{ name: "check", attributes: good }, {
      name: "check",
      attributes: good,
    }], "more than one"],
    [
      [{ name: "check", attributes: { ...good, status: "sk-secret" } }],
      "status",
    ],
    [[{ name: "check", attributes: { ...good, at: "sk-secret" } }], "at"],
    [[{
      name: "check",
      attributes: { ...good, at: "2026-12-22T22:00:00.000Z" },
    }], "at"],
    [
      [{ name: "check", attributes: { ...good, weekly: null } }],
      "weekly.percent",
    ],
    [[{
      name: "check",
      attributes: { ...good, weekly: { percent: "sk-secret", resetsAt: null } },
    }], "weekly.percent"],
    [[{
      name: "check",
      attributes: { ...good, weekly: { ...good.weekly, percent: 101 } },
    }], "weekly.percent"],
    [[{
      name: "check",
      attributes: { ...good, weekly: { percent: 10, resetsAt: "sk-secret" } },
    }], "weekly.resetsAt"],
    [[{
      name: "check",
      attributes: { ...good, weekly: { percent: 0, resetsAt: null } },
    }], "no reset time"],
  ];
  for (const [records, why] of cases) {
    const w = new World({ providers: [GO] });
    w.records.go = records;
    const s = await w.run("2026-12-22T21:00:00.000Z");
    const e = entry(s, "Go");
    assertEquals(e.verdict, "not readable", why);
    assertStringIncludes(e.reason, why);
    assert(!JSON.stringify(s).includes("secret"));
    assertEquals(w.reads, ["go"]);
  }
  const w = new World({ providers: [GO] });
  w.records.go = [{ name: "check", attributes: good }];
  assertEquals(
    entry(await w.run("2026-12-22T21:00:00.000Z"), "Go").verdict,
    "continue",
  );
});

Deno.test("AC3: one unreadable allowance is named beside the provider's verdict", async () => {
  const w = new World({
    providers: [{
      ...GO,
      allowances: [...GO.allowances, {
        name: "monthly",
        period: "month",
        left: "monthly.left",
        resets: "monthly.resetsAt",
      }],
    }],
  });
  w.records.go = [{
    name: "check",
    attributes: {
      status: "active",
      at: "2026-12-22T20:00:00.000Z",
      weekly: { percent: 10, resetsAt: "2026-12-26T09:00:00.000Z" },
    },
  }];
  await w.run("2026-12-22T21:00:00.000Z");
  const text = await w.ask("2026-12-22T21:00:00.000Z");
  assertStringIncludes(text!, "- Go: continue. Weekly 90% left");
  assertStringIncludes(text!, "monthly not readable (");
});

Deno.test("settings that don't fit stop the run before anything is read", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ periods: "not json" }, "periods"],
    [{ periods: [{ allowance: "x" }] }, "periods"],
    [{
      periods: [{
        allowance: "x",
        amount: 1,
        period: "soon",
        resets: "2026-10-01",
      }],
    }, "periods"],
    [{
      periods: [{
        allowance: "x",
        amount: 1,
        period: "7d",
        resets: "2026-13-41",
      }],
    }, "periods"],
    [{ providers: "{}" }, "providers"],
    [{ providers: [{ ...GO, extra: 1 }] }, "providers"],
    [{ providers: [GO, GO] }, "providers"],
    [{
      providers: [{
        ...GO,
        allowances: [{ ...GO.allowances[0], left: "x" }],
      }],
    }, "providers"],
    [{ maxAgeHours: "a day" }, "maxAgeHours"],
    [{ maxAgeHours: "0" }, "maxAgeHours"],
  ];
  for (const [settings, name] of cases) {
    const w = new World(settings);
    const error = await assertRejects(
      () => w.run("2026-12-22T21:00:00.000Z"),
      Error,
      name,
    );
    assert(!error.message.includes("not json"));
    assertEquals([w.ampRuns, w.reads.length, w.writes.length], [0, 0, 0]);
  }
});

Deno.test("a period for something no source lists is reported", async () => {
  const w = new World({
    periods: [{
      allowance: "Amp credit",
      amount: 24,
      period: "month",
      resets: "2026-10-01",
    }],
  });
  w.amp = ampText(CREDITS);
  const e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Amp credit");
  assertEquals(e.verdict, "not readable");
  assertStringIncludes(e.reason, "periods");
});

// ---- AC4: change -------------------------------------------------------

Deno.test("AC4: the second run gives each provider's change since the first", async () => {
  const w = new World();
  w.amp = ampText(
    claude(80, RESET),
    claude(50, RESET, "", "Home"),
    CREDITS,
    '**ChatGPT Subscription "Gone":** weekly limit 5% remaining',
  );
  const first = await w.run("2026-12-22T09:00:00.000Z");
  assertEquals(allowance(first, "Claude (Work)").change, "first reading");
  assertEquals(first.previousAt, null);
  w.amp = ampText(
    claude(71, RESET),
    claude(50, RESET, "", "Home"),
    CREDITS.replace("$12.00", "$20.50"),
    '**ChatGPT Subscription "New":** weekly limit 5% remaining',
  );
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(s.previousAt, "2026-12-22T09:00:00.000Z");
  assertEquals(allowance(s, "Claude (Work)").change, "down 9 points");
  assertEquals(allowance(s, "Claude (Home)").change, "no change");
  assertEquals(allowance(s, "Amp credits", "balance").change, "up $8.50");
  assertEquals(allowance(s, "ChatGPT (New)").change, "first reading");
  assertEquals(entry(s, "ChatGPT (Gone)").verdict, "no longer listed");
  assertStringIncludes(
    (await w.ask("2026-12-22T21:00:00.000Z"))!,
    "changes since 2026-12-22 09:00 UTC",
  );
  const third = await w.run("2026-12-22T22:00:00.000Z");
  assert(!third.items.some((i: Json) => i.provider === "ChatGPT (Gone)"));
});

Deno.test("AC4: two entries with the same name are numbered and get no change or pace", async () => {
  const w = new World();
  const two = (a: number, b: number) =>
    ampText(claude(a, RESET), claude(b, RESET));
  w.amp = two(60, 90);
  await w.run("2026-12-22T09:00:00.000Z");
  w.amp = two(40, 60);
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(s.items.map((i: Json) => i.provider), [
    "Claude (Work) 1",
    "Claude (Work) 2",
  ]);
  assertEquals(allowance(s, "Claude (Work) 1").change, null);
  assertEquals(entry(s, "Claude (Work) 1").verdict, "slow down");
});

// ---- AC5: the answer ---------------------------------------------------

Deno.test("AC5: the answer gives each provider's allowance, reset and verdict", async () => {
  const w = new World();
  w.amp = ampText(
    claude(31, RESET, "3 hours ago"),
    TIER,
    CREDITS,
    '**OpenCode Go API Key "OpenCode Go":** usage temporarily unavailable',
  );
  await w.run("2026-12-22T00:00:00.000Z");
  w.amp = ampText(
    claude(20, RESET, "3 hours ago"),
    TIER,
    CREDITS,
    '**OpenCode Go API Key "OpenCode Go":** usage temporarily unavailable',
  );
  await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(
    await w.ask("2026-12-22T21:12:00.000Z"),
    [
      "AI usage at 2026-12-22 21:00 UTC, 12 minutes ago; changes since 2026-12-22 00:00 UTC",
      "- Claude (Work): switch. Weekly limit 20% left, read 3 hours before, line 52%, resets 2026-12-26 09:00 UTC, runs out about 2026-12-24 08:10 UTC at this pace, down 11 points",
      "- Amp tier: continue. Agent usage $61.00 of $100.00 left (61%), line 42%, resets 2027-01-05 00:00 UTC, no change; orb hours 150.5h of 300.0h left (50%), line 42%, resets 2027-01-05 00:00 UTC, no change",
      "- Amp credits: no pacing line. Balance $12.00 left, no change",
      "- OpenCode Go: not readable, Amp says its usage is temporarily unavailable",
    ].join("\n"),
  );
});

Deno.test("AC5: below the line with one reading, the answer says the pace isn't known", async () => {
  const w = new World();
  w.amp = ampText(claude(20, RESET));
  await w.run("2026-12-22T21:00:00.000Z");
  assertStringIncludes(
    (await w.ask("2026-12-22T21:00:00.000Z"))!,
    "slow down. Weekly limit 20% left, line 50%, resets 2026-12-26 09:00 UTC, pace not known yet, first reading",
  );
});

Deno.test("AC5: asking after a reset, a pause or the age limit judges again", async () => {
  const w = new World();
  w.amp = ampText(
    `**Claude Subscription:** 5-hour limit 5% remaining, resets in 2 hours (2026-12-22T11:00Z); weekly limit 80% remaining, resets in 3 days (${RESET})`,
  );
  await w.run("2026-12-22T09:00:00.000Z");
  assertStringIncludes(
    (await w.ask("2026-12-22T09:00:00.000Z"))!,
    "- Claude: slow down.",
  );
  const later = await w.ask("2026-12-22T15:00:00.000Z");
  assertStringIncludes(later!, "- Claude: continue.");
  assertStringIncludes(later!, "5-hour limit has reset since");
  const old = await w.ask("2026-12-23T10:00:00.000Z");
  assertStringIncludes(old!, "- Claude: not readable");
  assertStringIncludes(old!, "25 hours ago");

  const paused = ampText(
    `**Claude Subscription:** weekly limit 90% remaining, resets in 3 days (${RESET}); paused by Amp after reaching a usage limit, resumes in 2 days (2026-12-24T09:00Z)`,
  );
  w.amp = paused;
  await w.run("2026-12-22T21:00:00.000Z");
  // PR4-1: the pause still holds 25 hours later.
  assertStringIncludes(
    (await w.ask("2026-12-23T22:00:00.000Z"))!,
    "- Claude: switch, paused by Amp until 2026-12-24 09:00 UTC",
  );
  assertStringIncludes(
    (await w.ask("2026-12-24T10:00:00.000Z"))!,
    "- Claude: not readable",
  );
});

Deno.test("AC5: nothing left stays switch for a limit, but not for a balance days later", async () => {
  const w = new World();
  w.amp = ampText(
    claude(0, RESET),
    "**Individual credits:** $0.00 remaining",
  );
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(entry(s, "Amp credits").verdict, "switch");
  const text = await w.ask("2026-12-24T21:00:00.000Z");
  assertStringIncludes(text!, "- Claude (Work): switch.");
  assertStringIncludes(text!, "- Amp credits: not readable");
});

Deno.test("AC5: with no snapshot the answer has no item, and asking runs nothing", async () => {
  const w = new World({ providers: [GO] });
  assertEquals(await w.ask("2026-12-22T21:00:00.000Z"), null);
  assertEquals([w.ampRuns, w.reads.length], [0, 0]);
});

Deno.test("AC5: the recipe answers the agreed phrase and nothing near it", async () => {
  const wf = parse(
    await Deno.readTextFile(
      new URL(
        "../../workflows/workflow-ai-usage-snapshot-recipe.yaml",
        import.meta.url,
      ),
    ),
  ) as Json;
  const tag = JSON.parse(wf.tags.puddlerouterRecipe);
  const step = wf.jobs[0].steps[0].task;
  assertEquals([step.methodName, tag.dataName], ["latest", "answer"]);
  assertEquals(tag.empty, "No AI usage snapshot has been taken yet.");
  const pattern = new RegExp(tag.pattern, "i");
  for (const yes of ["ai usage pace", "AI usage pace?", "ai usage pace."]) {
    assert(pattern.test(yes), yes);
  }
  for (
    const no of [
      "ai usage",
      "my ai usage pace",
      "ai usage pace for claude",
      "ai usage paced",
    ]
  ) assert(!pattern.test(no), no);
});

// ---- what must never be stored -----------------------------------------

/** Shaped like a key; invented. */
const KEY = ["sk", "ant", "abcdefghijklmnop1234"].join("-");

Deno.test("no name, email or key reaches a record", async () => {
  const w = new World({ providers: [GO] });
  w.amp = ampText(
    claude(80, RESET, "", "zelda@example.com"),
    claude(70, RESET, "", KEY),
    "**Workspace zeldaworks:** $5.00 remaining - https://ampcode.com/workspaces/zeldaworks",
  );
  w.records.go = [{
    name: "check",
    attributes: { status: "active", at: `zeldaf ${KEY}` },
  }];
  await w.run("2026-12-22T21:00:00.000Z");
  await w.ask("2026-12-22T21:00:00.000Z");
  const all = JSON.stringify(w.writes);
  for (const secret of ["zelda", "Fitzwilliam", "sk-ant", "example.com"]) {
    assert(!all.includes(secret), secret);
  }
  assertStringIncludes(all, "Claude (hidden)");
});

// ---- the one program, and dates ----------------------------------------

Deno.test("the only program run is amp usage, with fixed arguments", async () => {
  let source = await Deno.readTextFile(
    new URL("./ai_usage_snapshot.ts", import.meta.url),
  );
  const lib = new URL("./_lib/", import.meta.url);
  for await (const file of Deno.readDir(lib)) {
    source += await Deno.readTextFile(new URL(file.name, lib));
  }
  assertEquals(source.match(/Deno\.Command\(/g)?.length, 1);
  assertStringIncludes(
    source,
    'new Deno.Command("amp", {\n      args: ["--no-color", "usage"],',
  );
  assert(
    !/\bfetch\(|runModel|Deno\.(?:env|readTextFile|writeTextFile)\b/.test(
      source.replace(/^import .*$/gm, ""),
    ),
  );
});

Deno.test("a monthly reset on the 31st stays on the last day of shorter months", () => {
  const next = (now: string) =>
    nextReset("2026-08-31", { months: 1 }, new Date(now)).slice(0, 10);
  assertEquals(next("2026-09-10T00:00:00Z"), "2026-09-30");
  assertEquals(next("2026-09-30T00:00:00Z"), "2026-10-31");
  assertEquals(next("2027-02-10T00:00:00Z"), "2027-02-28");
  assertEquals(next("2026-05-01T00:00:00Z"), "2026-05-31");
  assertEquals(
    nextReset("2027-03-01", { ms: 7 * 86_400_000 }, new Date("2026-12-22")),
    "2026-12-28T00:00:00.000Z",
  );
});

// ---- code check, round 1 -----------------------------------------------

Deno.test("AC3: nothing left with no known reset is not readable once it is old", async () => {
  const w = new World({ providers: [GO] });
  w.amp = ampText("**Claude Subscription:** weekly limit 0% remaining");
  w.records.go = [{
    name: "check",
    attributes: {
      status: "active",
      at: "2026-12-22T20:00:00.000Z",
      weekly: { percent: 100, resetsAt: null },
    },
  }];
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(s.items.map((i: Json) => i.verdict), ["switch", "switch"]);
  const text = await w.ask("2026-12-25T21:00:00.000Z");
  assertStringIncludes(text!, "- Claude: not readable, last read 3 days ago");
  assertStringIncludes(text!, "- Go: not readable, last read 3 days ago");
});

Deno.test("AC2: a month that ends on a short month's last day has its real length", async () => {
  const w = new World({
    periods: [{
      allowance: "Amp credits",
      amount: 100,
      period: "month",
      resets: "2026-12-31",
    }],
  });
  w.amp = ampText("**Individual credits:** $90.00 remaining");
  const s = await w.run("2027-02-01T00:00:00.000Z");
  const a = allowance(s, "Amp credits", "balance");
  assertEquals(a.resetsAt, "2027-02-28T00:00:00.000Z");
  assertEquals([Math.round(a.line), a.verdict], [96, "slow down"]);
});

Deno.test("AC2: a tier with no orb hours at all is judged by its agent usage", async () => {
  const w = new World();
  w.amp = ampText(TIER.replace("150.5h of 300h", "0h of 0h"));
  const e = entry(await w.run("2026-12-22T21:00:00.000Z"), "Amp tier");
  assertEquals(e.allowances.map((a: Json) => a.verdict), [
    "continue",
    "no pacing line",
  ]);
  assertEquals(e.verdict, "continue");
});

Deno.test("AC3: a failure after amp names who is signed in isn't called signed out", async () => {
  const w = new World();
  w.amp = { code: 1, stdout: ampText(), stderr: "network error" };
  assertEquals(
    entry(await w.run("2026-12-22T21:00:00.000Z"), "Amp").reason,
    "amp usage failed",
  );
});

Deno.test("labels lose keys and the signed-in name, and keep ordinary words", async () => {
  const provider = async (label: string) => {
    const w = new World();
    w.amp = ampText(claude(80, RESET, "", label));
    return (await w.run("2026-12-22T21:00:00.000Z")).items[0].provider;
  };
  for (
    const hidden of [
      ["AKIA", "IOSFODNN7EXAMPLE"].join(""),
      "0123456789abcdef0123",
      ["sk", "ant", "...ab12"].join("-"),
      "Zelda Fitzwilliam",
      "ZELDAF",
    ]
  ) assertEquals(await provider(hidden), "Claude (hidden)", hidden);
  assertEquals(
    await provider("work-laptop-personal"),
    "Claude (work-laptop-personal)",
  );
  assertEquals(await provider("zeldaf at work"), "Claude (hidden at work)");
});

Deno.test("one clock reading serves the whole run", async () => {
  const w = new World();
  w.tickMs = 1;
  w.amp = ampText(claude(75, RESET, "23 hours ago"));
  const s = await w.run("2026-12-22T21:00:00.000Z");
  assertEquals(entry(s, "Claude (Work)").verdict, "continue");
});

Deno.test("a provider can't be named Amp in the settings", async () => {
  const w = new World({ providers: [{ ...GO, name: "Amp" }] });
  await assertRejects(
    () => w.run("2026-12-22T21:00:00.000Z"),
    Error,
    "providers",
  );
});

Deno.test("both methods log what they did in counts, never names", async () => {
  const w = new World();
  w.amp = ampText(claude(80, RESET), CREDITS);
  await w.run("2026-12-22T21:00:00.000Z");
  await w.ask("2026-12-22T21:00:00.000Z");
  assertEquals(w.logs, [
    "Stored a snapshot of {providers} providers, {unreadable} not readable {\"providers\":2,\"unreadable\":0}",
    "Answered from the snapshot of {ranAt} {\"ranAt\":\"2026-12-22T21:00:00.000Z\"}",
  ]);
});
