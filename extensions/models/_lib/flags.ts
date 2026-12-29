/**
 * The credit floor, the orb-hours threshold and the runway (2026.12.29.1).
 * They are added beside each allowance's own fields and change no verdict
 * (ADR 0003). The rules are in docs/adr/0001 and 0002.
 *
 * @module
 */
import type { Floors } from "./settings.ts";
import {
  type BurnReading,
  type Floor,
  type Item,
  paceFrom,
  type Previous,
  type Reading,
  type Runway,
} from "./snapshot.ts";
import { DAY, HOUR, minute } from "./time.ts";

type Allowance = Item["allowances"][number];

/** Readings closer than this count as one; 5 minutes' slack for a schedule. */
const SPACING = HOUR - 300_000;
/** Only the last week's readings make a burn rate. */
const WINDOW = 7 * DAY;
const MOST = 200;

const since = (from: string, to: string) => Date.parse(to) - Date.parse(from);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Personal and workspace credits, numbered when Amp lists two alike. */
const CREDITS = /^(Amp credits|Amp workspace credits)( \d+)?$/;
const isCredits = (i: Item) => i.source === "amp" && CREDITS.test(i.provider);
const isNumbered = (i: Item) => /\d$/.test(i.provider);
const isOrbs = (i: Item, a: Allowance) =>
  i.source === "amp" && i.provider === "Amp tier" && a.name === "orb hours";

const readable = (a: Allowance) =>
  a.verdict !== "not readable" && a.left !== null && a.readAt !== null &&
  a.amount !== 0;

/** Where `left` stands against `at`, counted in cents or tenths of an hour. */
function floorOf(a: Allowance, at: number | null, nearPercent: number): Floor {
  if (at === null) return { state: "no floor set", at: null };
  const scale = a.unit === "h" ? 10 : 100;
  const left = Math.round(a.left! * scale);
  const floor = Math.round(at * scale);
  if (left <= floor) return { state: "at or below", at };
  if (floor > 0 && left <= Math.round(floor * (100 + nearPercent) / 100)) {
    return { state: "near", at };
  }
  return { state: "above", at };
}

/** The balance's readings with this one: since the last top-up, a week at most. */
function burnReadings(earlier: BurnReading[], now: BurnReading): BurnReading[] {
  const list = earlier.filter((r) => since(r.readAt, now.readAt) <= WINDOW);
  const last = list.at(-1);
  if (last && since(last.readAt, now.readAt) <= 0) return list;
  if (last && now.left > last.left + 0.005) return [now];
  if (
    list.length >= 2 &&
    since(list.at(-2)!.readAt, list.at(-1)!.readAt) < SPACING
  ) list.pop();
  return [...list, now].slice(-MOST);
}

/** The end of the Amp tier's period, when it is readable and still ahead. */
function renewalOf(items: Item[], now: Date): string | null {
  const tier = items.find((i) =>
    i.source === "amp" && i.provider === "Amp tier"
  );
  const a = tier?.allowances.find((x) =>
    x.verdict !== "not readable" && x.resetsAt &&
    x.resetsAt > now.toISOString()
  );
  return a?.resetsAt ?? null;
}

function runway(
  state: Runway["state"],
  renewsAt: string | null,
  ratePerDay: number | null = null,
  runsOutAt: string | null = null,
): Runway {
  return { state, ratePerDay, runsOutAt, renewsAt };
}

/** A balance's runway at the rate it fell between kept readings. */
function balanceRunway(
  a: Allowance,
  readings: BurnReading[],
  numbered: boolean,
  renewsAt: string | null,
): Runway {
  if (Math.round(a.left! * 100) === 0) return runway("run out", renewsAt);
  if (numbered) return runway("workspaces can't be told apart", null);
  const from = readings.find((r) => since(r.readAt, a.readAt!) >= SPACING);
  if (!from) return runway("rate not known yet", renewsAt);
  const fall = Math.round(from.left * 100) - Math.round(a.left! * 100);
  if (fall <= 0) return runway("not falling", renewsAt, 0);
  const rate = fall / 100 / (since(from.readAt, a.readAt!) / DAY);
  const at = Date.parse(a.readAt!);
  const cap = renewsAt ? Date.parse(renewsAt) + 31 * DAY : at + 400 * DAY;
  const out = new Date(Math.min(at + a.left! / rate * DAY, cap)).toISOString();
  return runway(
    renewsAt
      ? (out < renewsAt ? "runs out before renewal" : "lasts to renewal")
      : "no renewal date",
    renewsAt,
    round6(rate),
    out,
  );
}

/** Orb hours' runway, from the pace their own readings already give. */
function orbRunway(a: Allowance, memory: Reading[]): Runway {
  const renewsAt = a.resetsAt;
  if (Math.round(a.left! * 10) === 0) return runway("run out", renewsAt);
  const current = memory.at(-1);
  if (!current || current.readAt !== a.readAt || !a.periodStart || !renewsAt) {
    return runway("rate not known yet", renewsAt);
  }
  const from = paceFrom(memory, current, since(a.periodStart, renewsAt));
  if (!from) return runway("rate not known yet", renewsAt);
  if (from.share - current.share <= 1) {
    return runway("not falling", renewsAt, 0);
  }
  if (!a.runsOutAt) return runway("rate not known yet", renewsAt);
  const rate = (from.left - current.left) /
    (since(from.readAt, current.readAt) / DAY);
  return runway(
    a.runsOutAt < renewsAt ? "runs out before renewal" : "lasts to renewal",
    renewsAt,
    round6(rate),
    a.runsOutAt,
  );
}

/** Adds the floor, the runway and the burn readings to a new snapshot's items. */
export function addFlags(
  items: Item[],
  previous: Previous | null,
  floors: Floors,
  now: Date,
): Item[] {
  const before = new Map(previous?.items.map((i) => [i.provider, i]));
  const renewsAt = renewalOf(items, now);
  return items.map((item) => {
    const old = before.get(item.provider);
    const kept = old && old.verdict !== "no longer listed"
      ? old.burn ?? {}
      : {};
    // Not listed, or not readable as a whole: keep what it had.
    if (item.verdict === "no longer listed") return { ...item, burn: {} };
    if (item.problem !== null) return { ...item, burn: item.burn ?? kept };
    const credits = isCredits(item);
    const numbered = isNumbered(item);
    const burn: Record<string, BurnReading[]> = {};
    const allowances = item.allowances.map((a) => {
      const none = { ...a, floor: null, runway: null };
      if (credits && a.kind === "balance") {
        const earlier = numbered ? [] : kept[a.name] ?? [];
        if (!readable(a)) {
          if (earlier.length) burn[a.name] = earlier;
          return none;
        }
        const readings = numbered
          ? []
          : burnReadings(earlier, { readAt: a.readAt!, left: a.left! });
        if (readings.length) burn[a.name] = readings;
        return {
          ...a,
          floor: floorOf(a, floors.credit, floors.nearPercent),
          runway: balanceRunway(a, readings, numbered, renewsAt),
        };
      }
      if (isOrbs(item, a) && readable(a)) {
        return {
          ...a,
          floor: floorOf(a, floors.orbHours, floors.nearPercent),
          runway: orbRunway(a, item.memory[a.name] ?? []),
        };
      }
      return none;
    });
    return { ...item, allowances, burn };
  });
}

const money = (n: number) => `$${n.toFixed(2)}`;
const hours = (n: number) => `${n.toFixed(1)}h`;

/** The answer's extra lines for one provider, judged at the time of asking. */
export function flagLines(item: Item, now: Date): string[] {
  const lines: string[] = [];
  const at = now.toISOString();
  for (const a of item.allowances) {
    if (a.verdict === "not readable" || a.left === null) continue;
    const orbs = isOrbs(item, a);
    const show = orbs ? hours : money;
    const what = orbs ? `orb hours ${show(a.left)}` : show(a.left);
    const mark = orbs ? "threshold" : "floor";
    if (a.floor?.at != null && a.floor.state === "at or below") {
      lines.push(`${what} left, at or below the ${show(a.floor.at)} ${mark}`);
    } else if (a.floor?.at != null && a.floor.state === "near") {
      lines.push(`${what} left, near the ${show(a.floor.at)} ${mark}`);
    }
    // Orb hours' run-out is already in today's line (ADR 0003).
    if (orbs || !a.runway) continue;
    const r = a.runway;
    if (r.state === "run out") lines.push("run out");
    if (
      r.state === "runs out before renewal" && r.runsOutAt && r.renewsAt &&
      r.runsOutAt > at && r.renewsAt > at && r.ratePerDay !== null
    ) {
      const rate = r.ratePerDay < 0.005 ? "under $0.01" : money(r.ratePerDay);
      lines.push(
        `runs out about ${
          minute(r.runsOutAt)
        } at ${rate} a day, before the renewal on ${minute(r.renewsAt)}`,
      );
    }
  }
  return lines.map((line) => `- ${item.provider}: ${line}`);
}
