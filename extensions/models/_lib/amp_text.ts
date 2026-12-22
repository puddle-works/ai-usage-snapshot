/**
 * Reads the entries `amp usage` prints. Wording this version doesn't know
 * makes that entry not readable; it is never guessed at, and never quoted.
 *
 * @module
 */
import type { AmpResult } from "./amp_cli.ts";
import { DAY, HOUR, isoInstant, type Period } from "./time.ts";
import type { RawAllowance, RawProvider } from "./types.ts";

const UNKNOWN = "Amp words it in a way this version doesn't know";
const MONEY = "\\$([\\d,]+(?:\\.\\d+)?)";
const AGE = "(just now|\\d+ (?:second|minute|hour|day|week)s? ago)";

const number = (text: string) => Number(text.replaceAll(",", ""));

interface Age {
  readAt: string;
  roundingMs: number;
  age: string | null;
}

/** When a reading was taken, from Amp's words. Amp gives whole units. */
function readAge(words: string | undefined, now: Date): Age {
  if (words === undefined) {
    return { readAt: now.toISOString(), roundingMs: 0, age: null };
  }
  const m = /^(\d+) (second|minute|hour|day|week)/.exec(words);
  const unit = m
    ? {
      second: 1000,
      minute: 60_000,
      hour: HOUR,
      day: DAY,
      week: 7 * DAY,
    }[m[2]]!
    : 60_000;
  const count = m ? Number(m[1]) : 0;
  return {
    readAt: new Date(now.getTime() - count * unit).toISOString(),
    roundingMs: unit,
    // Seconds are as good as now, so they aren't worth showing.
    age: m && unit > 1000 ? words : null,
  };
}

/** The name and login on amp's "Signed in as" line, to keep out of labels. */
function signedIn(stdout: string): string[] {
  const m = /^Signed in as (.+?)(?: \(([^()]*)\))?\s*$/m.exec(stdout);
  return [m?.[1], m?.[2]].filter((n): n is string => !!n && n.length > 2);
}

/** A label safe to store: one line, with no email, key or account name in it. */
export function safeLabel(label: string, names: string[] = []): string {
  let safe = label;
  for (const name of names) {
    const exact = name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    safe = safe.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${exact}(?![\\p{L}\\p{N}])`, "giu"),
      "hidden",
    );
  }
  return safe
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ")
    .replace(/\S+@\S+/g, "hidden")
    // Known key prefixes, whole or shortened.
    .replace(
      /\b(?:sk|pk|rk|sgamp|gh[a-z]|github_pat|xox[a-z]|glpat)[-_]\S+/gi,
      "hidden",
    )
    // Long runs with a digit in them, and very long ones without.
    .replace(/(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{16,}/g, "hidden")
    .replace(/[A-Za-z0-9_]{24,}/g, "hidden")
    .trim()
    .slice(0, 60);
}

const provider = (
  name: string,
  allowances: RawAllowance[],
  problem: string | null = null,
  pausedUntil: string | null = null,
): RawProvider => ({
  provider: name,
  source: "amp",
  problem,
  pausedUntil,
  allowances,
});

/** The Amp tier: dollars of agent usage and hours of orbs, with their dates. */
function tier(text: string, now: Date): RawProvider {
  const m = new RegExp(
    `^agent usage ${MONEY} of ${MONEY} remaining \\([\\d.]+%\\), ` +
      `orb usage ([\\d.,]+)h of ([\\d.,]+)h [^()]*remaining \\([\\d.]+%\\)` +
      ` - period (\\d{4}-\\d\\d-\\d\\d) to (\\d{4}-\\d\\d-\\d\\d)(?:, resets [^;]*)?$`,
  ).exec(text);
  const from = isoInstant(m?.[5]), to = isoInstant(m?.[6]);
  if (!m || !from || !to || from >= to) {
    return provider("Amp tier", [], UNKNOWN);
  }
  const shared = {
    kind: "limit" as const,
    period: { ms: Date.parse(to) - Date.parse(from) },
    resetsAt: to,
    ...readAge(undefined, now),
  };
  return provider("Amp tier", [
    {
      name: "agent usage",
      unit: "$",
      left: number(m[1]),
      amount: number(m[2]),
      ...shared,
    },
    {
      name: "orb hours",
      unit: "h",
      left: number(m[3]),
      amount: number(m[4]),
      ...shared,
    },
  ]);
}

/** Credits: a balance with no period of its own. */
function credits(name: string, text: string, now: Date): RawProvider {
  const m = new RegExp(`^${MONEY} remaining(?: \\([^()]*\\))?$`).exec(text);
  if (!m) return provider(name, [], UNKNOWN);
  return provider(name, [{
    name: "balance",
    kind: "balance",
    unit: "$",
    left: number(m[1]),
    amount: null,
    period: null,
    resetsAt: null,
    ...readAge(undefined, now),
  }]);
}

/** The period a limit's name says it has. */
function namedPeriod(name: string): Period | null {
  const hours = /\b(\d{1,3})-hour limit$/.exec(name);
  if (hours) return { ms: Number(hours[1]) * HOUR };
  if (/\bdaily limit$/.test(name)) return { ms: DAY };
  if (/\bweekly limit$/.test(name)) return { ms: 7 * DAY };
  if (/\bmonthly limit$/.test(name)) return { months: 1 };
  return null;
}

/** A linked subscription or key, with every limit Amp lists for it. */
function connection(name: string, text: string, now: Date): RawProvider {
  if (text === "usage temporarily unavailable") {
    return provider(name, [], "Amp says its usage is temporarily unavailable");
  }
  let seen: string | undefined;
  let pausedUntil: string | null = null;
  let unknown = false;
  const limits: {
    name: string;
    left: number;
    resets?: string;
    seen?: string;
  }[] = [];
  for (const part of text.split("; ")) {
    const limit = new RegExp(
      "^([A-Za-z0-9][\\w .-]{0,40}limit) (\\d+(?:\\.\\d+)?)% remaining" +
        `(?:, resets in [^()]*\\(([^()]+)\\))?(?:, last seen ${AGE})?$`,
    ).exec(part);
    const pause = /^paused by Amp\b[^()]*\(([^()]+)\)$/.exec(part);
    const last = new RegExp(`^last seen ${AGE}(?: while Amp used it)?$`)
      .exec(part);
    if (limit && Number(limit[2]) <= 100) {
      limits.push({
        name: limit[1],
        left: Number(limit[2]),
        resets: limit[3],
        seen: limit[4],
      });
    } else if (pause && isoInstant(pause[1])) {
      pausedUntil = isoInstant(pause[1]);
    } else if (last) {
      seen = last[1];
    } else {
      unknown = true;
    }
  }
  if (
    limits.length === 0 ||
    limits.some((l) => l.resets !== undefined && !isoInstant(l.resets))
  ) unknown = true;
  if (unknown) return provider(name, [], UNKNOWN, pausedUntil);
  return provider(
    name,
    limits.map((l) => ({
      name: safeLabel(l.name),
      kind: "limit",
      unit: "%",
      left: l.left,
      amount: 100,
      period: namedPeriod(l.name),
      resetsAt: isoInstant(l.resets),
      ...readAge(l.seen ?? seen, now),
    })),
    null,
    pausedUntil,
  );
}

/** Every entry in what `amp usage` printed, up to its first `## ` heading. */
export function readAmpText(stdout: string, now: Date): RawProvider[] {
  const found: RawProvider[] = [];
  const names = signedIn(stdout);
  for (const line of stdout.split(/^## /m)[0].split(/\r?\n/)) {
    const m = /^\*\*(.+?):\*\* (.*)$/.exec(line.trim());
    if (!m) continue;
    const label = m[1];
    const text = m[2].replace(/ - https:\/\/\S+$/, "");
    const linked = /^(.{1,40}?) (?:Subscription|API Key)(?: "(.*)")?$/.exec(
      label,
    );
    if (/^Amp .+ Tier$/.test(label)) {
      found.push(tier(text, now));
    } else if (label === "Individual credits") {
      found.push(credits("Amp credits", text, now));
    } else if (label.startsWith("Workspace ")) {
      found.push(credits("Amp workspace credits", text, now));
    } else if (linked) {
      const kind = safeLabel(linked[1], names);
      const own = safeLabel(linked[2] ?? "", names);
      found.push(
        connection(own && own !== kind ? `${kind} (${own})` : kind, text, now),
      );
    } else if (/remaining|limit|unavailable/i.test(text)) {
      found.push(provider("Another Amp entry", [], UNKNOWN));
    }
  }
  return found;
}

/** Why amp's answer can't be used, or null. amp's own words are not repeated. */
export function ampProblem(result: AmpResult): string | null {
  if (result.failure === "missing") {
    return "the amp CLI was not found on the PATH";
  }
  if (result.failure === "blocked") return "the amp CLI could not be started";
  if (result.failure === "timeout") {
    return "amp did not answer within 30 seconds";
  }
  if (result.code !== 0) {
    return /log ?in|sign(?:ed)? ?in|unauthori[sz]ed|not authenticated/i.test(
        // That line only says who is signed in.
        result.stderr + result.stdout.replace(/^Signed in as .*$/m, ""),
      )
      ? "amp is not signed in"
      : "amp usage failed";
  }
  return null;
}

/** The entries of one amp run; a single unreadable `Amp` when there are none. */
export function readAmp(result: AmpResult, now: Date): RawProvider[] {
  const problem = ampProblem(result);
  if (problem) return [provider("Amp", [], problem)];
  const found = readAmpText(result.stdout, now);
  return found.length ? found : [provider("Amp", [], UNKNOWN)];
}
