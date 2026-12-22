/**
 * Reads other behaviors' latest stored records, as the `providers` setting
 * names them. Nothing is run. Only the named fields are used, only as numbers
 * or times, and a reason names a field, never its value.
 *
 * @module
 */
import type { ProviderSetting } from "./settings.ts";
import { isoInstant, parsePeriod } from "./time.ts";
import type { RawAllowance, RawProblem, RawProvider } from "./types.ts";

/** A stored record, as swamp's `readModelData` gives it. */
export interface StoredRecord {
  name: string;
  attributes?: unknown;
}

/** Reads the latest records of one behavior. */
export type ReadRecords = (behavior: string) => Promise<StoredRecord[]>;

function field(record: unknown, path: string): unknown {
  let value = record;
  for (const key of path.split(".")) {
    if (
      typeof value !== "object" || value === null || !Object.hasOwn(value, key)
    ) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** One provider from its record. */
async function readProvider(
  setting: ProviderSetting,
  read: ReadRecords | undefined,
  now: Date,
): Promise<RawProvider> {
  const base = {
    provider: setting.name,
    source: "behavior" as const,
    pausedUntil: null,
  };
  const failed = (problem: string): RawProvider => ({
    ...base,
    problem,
    allowances: [],
  });
  let records: StoredRecord[];
  try {
    if (!read) throw new Error("not available");
    records = (await read(setting.behavior)).filter((r) =>
      r.name === setting.record
    );
  } catch {
    return failed("its behavior's data could not be read");
  }
  if (records.length === 0) return failed("it has no stored record yet");
  if (records.length > 1) {
    return failed("more than one stored record has that name");
  }
  const data = records[0].attributes;
  if (setting.when && field(data, setting.when.field) !== setting.when.is) {
    return failed(
      `its field ${setting.when.field} doesn't have the value set for it`,
    );
  }
  const readAt = isoInstant(field(data, setting.readAt));
  if (!readAt || Date.parse(readAt) > now.getTime() + 300_000) {
    return failed(`its field ${setting.readAt} is not a time in the past`);
  }
  const allowances = setting.allowances.map(
    (a): RawAllowance | RawProblem => {
      const path = (a.used ?? a.left)!;
      const share = field(data, path);
      if (
        typeof share !== "number" || !Number.isFinite(share) || share < 0 ||
        share > 100
      ) {
        return {
          name: a.name,
          problem: `its field ${path} is not a number from 0 to 100`,
        };
      }
      const given = field(data, a.resets);
      const resetsAt = isoInstant(given);
      if (given !== null && !resetsAt) {
        return { name: a.name, problem: `its field ${a.resets} is not a time` };
      }
      const left = a.used === undefined ? share : 100 - share;
      if (left === 100 && !resetsAt) {
        return {
          name: a.name,
          problem:
            "it shows nothing used and no reset time, as an unread one would",
        };
      }
      return {
        name: a.name,
        kind: "limit",
        unit: "%",
        left,
        amount: 100,
        period: parsePeriod(a.period),
        resetsAt,
        readAt,
        roundingMs: 0,
        age: null,
      };
    },
  );
  return { ...base, problem: null, allowances };
}

/** Every provider in the setting, in its order. */
export function readProviders(
  settings: ProviderSetting[],
  read: ReadRecords | undefined,
  now: Date,
): Promise<RawProvider[]> {
  return Promise.all(settings.map((s) => readProvider(s, read, now)));
}
