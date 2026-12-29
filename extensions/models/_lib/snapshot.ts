/**
 * The stored snapshot: its shape, its verdicts and how one follows another.
 *
 * @module
 */
import { z } from "npm:zod@4";
import type { PeriodSetting, Settings } from "./settings.ts";
import {
  duration,
  minute,
  parsePeriod,
  periodAt,
  periodLength,
} from "./time.ts";
import type { RawAllowance, RawProblem, RawProvider } from "./types.ts";

const Instant = z.iso.datetime();

/** What a provider or an allowance comes out as. */
export const VerdictSchema = z.enum([
  "switch",
  "slow down",
  "continue",
  "no pacing line",
  "not readable",
  "no longer listed",
]);
/** See {@link VerdictSchema}. */
export type Verdict = z.infer<typeof VerdictSchema>;

/** Where an allowance stands against its floor or threshold. */
export const FloorSchema = z.object({
  state: z.enum(["at or below", "near", "above", "no floor set"]),
  /** The floor or threshold set, in the allowance's unit. */
  at: z.number().nullable(),
});
/** See {@link FloorSchema}. */
export type Floor = z.infer<typeof FloorSchema>;

/** Whether the allowance lasts to the next renewal at its recent rate. */
export const RunwaySchema = z.object({
  state: z.enum([
    "rate not known yet",
    "not falling",
    "runs out before renewal",
    "lasts to renewal",
    "run out",
    "no renewal date",
    "workspaces can't be told apart",
  ]),
  /** The fall per day, in the allowance's unit. */
  ratePerDay: z.number().nullable(),
  runsOutAt: Instant.nullable(),
  renewsAt: Instant.nullable(),
});
/** See {@link RunwaySchema}. */
export type Runway = z.infer<typeof RunwaySchema>;

/** One reading of a balance, kept for its burn rate. */
export const BurnReadingSchema = z.object({
  readAt: Instant,
  left: z.number(),
});
/** See {@link BurnReadingSchema}. */
export type BurnReading = z.infer<typeof BurnReadingSchema>;

const ReadingSchema = z.object({
  readAt: Instant,
  roundingMs: z.number(),
  left: z.number(),
  share: z.number(),
  resetsAt: Instant,
});
/** One reading of a limit, kept for its pace. */
export type Reading = z.infer<typeof ReadingSchema>;

const AllowanceSchema = z.object({
  name: z.string(),
  verdict: VerdictSchema,
  reason: z.string().nullable(),
  /** Set when there are no figures at all; the fields below are then null. */
  problem: z.string().nullable(),
  kind: z.enum(["limit", "balance"]).nullable(),
  unit: z.enum(["%", "$", "h"]).nullable(),
  left: z.number().nullable(),
  amount: z.number().nullable(),
  /** The share left, in percent. */
  share: z.number().nullable(),
  resetsAt: Instant.nullable(),
  /** When the reading's period began. */
  periodStart: Instant.nullable(),
  readAt: Instant.nullable(),
  roundingMs: z.number().nullable(),
  age: z.string().nullable(),
  /** The share that should have been left at the reading, in percent. */
  line: z.number().nullable(),
  paceKnown: z.boolean(),
  runsOutAt: Instant.nullable(),
  change: z.string().nullable(),
  /** Added in 2026.12.29.1; missing in earlier snapshots. */
  floor: FloorSchema.nullable().optional(),
  /** Added in 2026.12.29.1; missing in earlier snapshots. */
  runway: RunwaySchema.nullable().optional(),
});
type Allowance = z.infer<typeof AllowanceSchema>;

/** One provider in a snapshot. */
export const ItemSchema = z.object({
  provider: z.string(),
  source: z.enum(["amp", "behavior"]),
  verdict: VerdictSchema,
  reason: z.string().nullable(),
  problem: z.string().nullable(),
  pausedUntil: Instant.nullable(),
  allowances: z.array(AllowanceSchema),
  /** Earlier readings of the current period, for later paces. */
  memory: z.record(z.string(), z.array(ReadingSchema)),
  /** Earlier readings of each balance since its last top-up, for its burn rate. Added in 2026.12.29.1. */
  burn: z.record(z.string(), z.array(BurnReadingSchema)).optional(),
});
/** See {@link ItemSchema}. */
export type Item = z.infer<typeof ItemSchema>;

/** The part of an earlier snapshot the next one follows. */
export interface Previous {
  ranAt: string;
  items: Item[];
}

const TOLERANCE = 300_000;
const near = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) <= TOLERANCE;
const since = (from: string, to: string) => Date.parse(to) - Date.parse(from);

/** The plan's rules 2 to 7 for one allowance, at `now`. */
function judge(
  a: Allowance,
  now: Date,
  maxAgeMs: number,
): { verdict: Verdict; reason: string | null } {
  const at = now.toISOString();
  const no = (reason: string) => ({
    verdict: "not readable" as const,
    reason,
  });
  if (a.problem !== null || a.readAt === null) {
    return no(a.problem ?? "it was not read");
  }
  if (a.resetsAt && a.resetsAt <= at) {
    return no(`its period ended at ${minute(a.resetsAt)}`);
  }
  if (a.periodStart && since(a.readAt, a.periodStart) > TOLERANCE) {
    return no(
      `its last reading, ${ageAt(a, now)} ago, is from before this period`,
    );
  }
  // An allowance of nothing, such as a tier without orbs, says nothing.
  if (a.amount === 0) return { verdict: "no pacing line", reason: null };
  // At any age only while a known reset is ahead: nothing comes back sooner.
  if (a.left === 0 && a.kind === "limit" && a.resetsAt) {
    return { verdict: "switch", reason: "nothing left" };
  }
  if (since(a.readAt, at) + a.roundingMs! > maxAgeMs) {
    return no(`last read ${ageAt(a, now)} ago`);
  }
  if (a.left === 0) return { verdict: "switch", reason: "nothing left" };
  if (a.line === null || a.share === null) {
    return { verdict: "no pacing line", reason: null };
  }
  if (Math.round(a.share) >= Math.round(a.line)) {
    return { verdict: "continue", reason: null };
  }
  return {
    verdict: a.runsOutAt && a.resetsAt && a.runsOutAt < a.resetsAt
      ? "switch"
      : "slow down",
    reason: null,
  };
}

/** How old a reading is, in Amp's own words while the snapshot is new. */
function ageAt(a: Allowance, now: Date): string {
  const ms = since(a.readAt!, now.toISOString());
  const words = a.age?.replace(/ ago$/, "");
  // Amp's words are for the time of the snapshot; `ms` is then a whole unit.
  if (words && ms % 1000 === 0 && ms === wordsMs(words)) return words;
  return duration(ms);
}

function wordsMs(words: string): number {
  const [n, unit] = words.split(" ");
  const size = { minute: 1, hour: 60, day: 1440, week: 10_080 }[
    unit.replace(/s$/, "") as "minute"
  ];
  return Number(n) * size * 60_000;
}

const STRICT: Verdict[] = ["switch", "slow down", "continue", "no pacing line"];

/** Judges a provider and its allowances at `now`: in a run, or when asked. */
export function judgeItem(item: Item, now: Date, maxAgeMs: number): Item {
  if (item.verdict === "no longer listed") return item;
  const allowances = item.allowances.map((a) => ({
    ...a,
    ...judge(a, now, maxAgeMs),
  }));
  const done = (verdict: Verdict, reason: string | null) => ({
    ...item,
    allowances,
    verdict,
    reason,
  });
  if (item.pausedUntil && item.pausedUntil > now.toISOString()) {
    return done("switch", `paused by Amp until ${minute(item.pausedUntil)}`);
  }
  if (item.problem !== null) return done("not readable", item.problem);
  const strictest = STRICT.find((v) => allowances.some((a) => a.verdict === v));
  if (strictest) return done(strictest, null);
  return done(
    "not readable",
    allowances.map((a) =>
      allowances.length > 1 ? `${a.name}: ${a.reason}` : a.reason
    ).join("; ") || "it lists no allowance",
  );
}

/** The readings of the current period since the last rise, `now` included. */
function remember(earlier: Reading[], next: Reading, a: RawAllowance) {
  const last = earlier.at(-1);
  if (!last) return [next];
  if (since(last.readAt, next.readAt) <= 0) {
    // The same reading again, or one whose rounded time slipped back.
    return near(last.resetsAt, next.resetsAt) ? earlier : [next];
  }
  const rose = a.kind === "balance"
    ? next.left > last.left
    : next.share > Math.min(...earlier.map((r) => r.share)) + 1;
  if (rose || !near(last.resetsAt, next.resetsAt)) return [next];
  // Thinned by spacing, so a frequent schedule doesn't push old ones out.
  const spacing = periodLength(a.period!, next.resetsAt) / 200;
  const kept: Reading[] = [];
  for (const r of earlier) {
    if (!kept.length || since(kept.at(-1)!.readAt, r.readAt) >= spacing) {
      kept.push(r);
    }
  }
  return [...kept.slice(-199), next];
}

/** The earlier reading a pace is measured from, or null when there is none. */
export function paceFrom(
  readings: Reading[],
  current: Reading,
  length: number,
): Reading | null {
  const usable = readings.filter((r) => {
    const gap = since(r.readAt, current.readAt);
    return gap >= length / 50 &&
      r.roundingMs + current.roundingMs <= gap / 10;
  });
  return usable.find((r) => since(r.readAt, current.readAt) <= length / 7) ??
    usable.at(-1) ?? null;
}

/** When it runs out at the recent pace, or null when the pace isn't known. */
function pace(
  readings: Reading[],
  current: Reading,
  length: number,
): { known: boolean; runsOutAt: string | null } {
  const from = paceFrom(readings, current, length);
  if (!from) return { known: false, runsOutAt: null };
  const drop = from.share - current.share;
  if (drop <= 1) return { known: false, runsOutAt: null };
  const ms = since(from.readAt, current.readAt) * current.share / drop;
  const at = Date.parse(current.readAt) + ms;
  // Beyond the reset it makes no difference, and the date could overflow.
  return {
    known: true,
    runsOutAt: new Date(
      Math.min(at, Date.parse(current.resetsAt) + length),
    ).toISOString(),
  };
}

/** What changed since the previous snapshot, in words. */
function changeOf(
  a: Allowance,
  previous: Previous | null,
  before: Item | undefined,
): string | null {
  const old = before?.allowances.find((o) => o.name === a.name);
  const readable = a.verdict !== "not readable";
  if (!readable) {
    return old && old.verdict !== "not readable"
      ? "readable in the previous snapshot"
      : null;
  }
  if (!previous || !before || before.verdict === "no longer listed") {
    return "first reading";
  }
  if (before.problem !== null || old?.verdict === "not readable") {
    return "not readable in the previous snapshot";
  }
  if (!old || old.unit !== a.unit) return "first reading";
  if (
    a.kind === "limit" && old.resetsAt && a.resetsAt &&
    !near(old.resetsAt, a.resetsAt)
  ) return "new period since the previous snapshot";
  const digits = a.unit === "%" ? 0 : a.unit === "h" ? 1 : 2;
  const by = Number((a.left! - old.left!).toFixed(digits));
  if (by === 0) return "no change";
  const size = Math.abs(by);
  return `${by > 0 ? "up" : "down"} ${
    a.unit === "$"
      ? `$${size.toFixed(2)}`
      : a.unit === "h"
      ? `${size.toFixed(1)}h`
      : `${size} ${size === 1 ? "point" : "points"}`
  }`;
}

const EMPTY = {
  kind: null,
  unit: null,
  left: null,
  amount: null,
  share: null,
  resetsAt: null,
  periodStart: null,
  readAt: null,
  roundingMs: null,
  age: null,
  line: null,
  paceKnown: false,
  runsOutAt: null,
  change: null,
};

function unread(name: string, problem: string): Allowance {
  return {
    ...EMPTY,
    name,
    problem,
    verdict: "not readable",
    reason: problem,
  };
}

/** An allowance with its line and pace, and the readings to keep for it. */
function pacing(
  raw: RawAllowance,
  earlier: Reading[],
  now: Date,
): { allowance: Allowance; memory: Reading[] } {
  const share = raw.amount ? Math.min(100, raw.left / raw.amount * 100) : null;
  const allowance: Allowance = {
    ...EMPTY,
    name: raw.name,
    problem: null,
    verdict: "no pacing line",
    reason: null,
    kind: raw.kind,
    unit: raw.unit,
    left: raw.left,
    amount: raw.amount,
    share,
    resetsAt: raw.resetsAt,
    readAt: raw.readAt,
    roundingMs: raw.roundingMs,
    age: raw.age,
  };
  if (share === null || !raw.period || !raw.resetsAt) {
    return { allowance, memory: [] };
  }
  const length = periodLength(raw.period, raw.resetsAt);
  allowance.periodStart = new Date(Date.parse(raw.resetsAt) - length)
    .toISOString();
  // A reading from another period says nothing about this one's pace.
  if (
    raw.resetsAt <= now.toISOString() ||
    since(raw.readAt, allowance.periodStart) > TOLERANCE
  ) return { allowance, memory: earlier };
  allowance.line = Math.min(
    100,
    Math.max(0, since(raw.readAt, raw.resetsAt) / length * 100),
  );
  const reading: Reading = {
    readAt: raw.readAt,
    roundingMs: raw.roundingMs,
    left: raw.left,
    share,
    resetsAt: raw.resetsAt,
  };
  const memory = remember(earlier, reading, raw);
  const found = pace(memory, reading, length);
  allowance.paceKnown = found.known;
  allowance.runsOutAt = found.runsOutAt;
  return { allowance, memory };
}

/** Puts the settings' periods on allowances whose source gives none. */
function withPeriods(
  providers: RawProvider[],
  periods: PeriodSetting[],
  now: Date,
): RawProvider[] {
  const used = new Set<PeriodSetting>();
  const result = providers.map((p) => ({
    ...p,
    allowances: p.allowances.map((a) => {
      const names = [p.provider, `${p.provider}: ${a.name}`];
      const setting = periods.find((s) => names.includes(s.allowance));
      if (!setting) return a;
      used.add(setting);
      if ("problem" in a || (a.period && a.resetsAt)) return a;
      const { resetsAt, lengthMs } = periodAt(
        setting.resets,
        parsePeriod(setting.period)!,
        now,
      );
      return {
        ...a,
        amount: a.amount ?? setting.amount ?? null,
        period: { ms: lengthMs },
        resetsAt,
      };
    }),
  }));
  const ampFailed = providers.some((p) =>
    p.provider === "Amp" && p.source === "amp"
  );
  for (const s of periods) {
    const known = providers.some((p) =>
      s.allowance === p.provider || s.allowance.startsWith(`${p.provider}: `)
    );
    if (used.has(s) || known || ampFailed) continue;
    result.push({
      provider: s.allowance,
      source: "behavior",
      problem: "the periods setting names it, but no source lists it",
      pausedUntil: null,
      allowances: [],
    });
  }
  return result;
}

/** Numbers providers that would share a name, in the order given. */
function numbered(
  providers: RawProvider[],
): { raw: RawProvider; ambiguous: boolean }[] {
  const count = new Map<string, number>();
  for (const p of providers) {
    count.set(p.provider, (count.get(p.provider) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return providers.map((raw) => {
    if (count.get(raw.provider) === 1) {
      const names = raw.allowances.map((a) => a.name);
      return { raw, ambiguous: new Set(names).size < names.length };
    }
    const n = (seen.get(raw.provider) ?? 0) + 1;
    seen.set(raw.provider, n);
    return {
      raw: { ...raw, provider: `${raw.provider} ${n}` },
      ambiguous: true,
    };
  });
}

/** Turns what the sources gave into the next snapshot's items. */
export function takeSnapshot(
  sources: RawProvider[],
  previous: Previous | null,
  settings: Settings,
  now: Date,
): Item[] {
  const before = new Map(previous?.items.map((i) => [i.provider, i]));
  const items = numbered(withPeriods(sources, settings.periods, now)).map(
    ({ raw, ambiguous }): Item => {
      const old = before.get(raw.provider);
      const memory: Item["memory"] = {};
      const allowances = raw.allowances.map((a: RawAllowance | RawProblem) => {
        const earlier = ambiguous ? [] : old?.memory[a.name] ?? [];
        if ("problem" in a) {
          if (earlier.length) memory[a.name] = earlier;
          return unread(a.name, a.problem);
        }
        const made = pacing(a, earlier, now);
        if (made.memory.length && !ambiguous) memory[a.name] = made.memory;
        return made.allowance;
      });
      const item = judgeItem(
        {
          provider: raw.provider,
          source: raw.source,
          verdict: "not readable",
          reason: null,
          problem: raw.problem,
          pausedUntil: raw.pausedUntil,
          allowances,
          // Unreadable now: keep what the next pace will need.
          memory: raw.problem && old && !ambiguous ? old.memory : memory,
        },
        now,
        settings.maxAgeMs,
      );
      return {
        ...item,
        allowances: item.allowances.map((a) => ({
          ...a,
          change: ambiguous ? null : changeOf(a, previous, old),
        })),
      };
    },
  );
  // What Amp gave last time and doesn't now.
  const listed = new Set(items.map((i) => i.provider));
  const ampFailed = listed.has("Amp");
  for (const old of previous?.items ?? []) {
    if (
      old.source !== "amp" || old.provider === "Amp" ||
      old.verdict === "no longer listed" || listed.has(old.provider)
    ) continue;
    const reason = ampFailed
      ? "Amp could not be read"
      : "Amp listed it in the previous snapshot";
    items.push({
      ...old,
      // Gone from Amp's list: what comes back may be another balance.
      burn: ampFailed ? old.burn : {},
      verdict: ampFailed ? "not readable" : "no longer listed",
      reason,
      problem: reason,
      pausedUntil: null,
      allowances: [],
      memory: ampFailed ? old.memory : {},
    });
  }
  return items;
}
