/**
 * The two JSON settings and the age limit, checked before anything is read. A
 * setting that doesn't fit is refused by name, without quoting its value.
 *
 * @module
 */
import { z } from "npm:zod@4";
import { isoInstant, parsePeriod } from "./time.ts";

const Name = z.string().trim().min(1).max(60);
const Field = z.string().regex(/^[\w-]+(?:\.[\w-]+)*$/, "is not a field");
const PeriodText = z.string().refine(
  (p) => parsePeriod(p) !== null,
  "is not a period such as 5h, 7d or month",
);

const PeriodsSchema = z.array(
  z.strictObject({
    allowance: Name,
    amount: z.number().positive().optional(),
    period: PeriodText,
    resets: z.string().refine(
      (d) => isoInstant(d) !== null,
      "is not a date such as 2027-01-01",
    ),
  }),
);

const ProvidersSchema = z.array(
  z.strictObject({
    name: Name,
    behavior: Name,
    record: Name,
    readAt: Field,
    when: z.strictObject({
      field: Field,
      is: z.union([z.string(), z.number(), z.boolean()]),
    }).optional(),
    allowances: z.array(
      z.strictObject({
        name: Name,
        period: PeriodText,
        used: Field.optional(),
        left: Field.optional(),
        resets: Field,
      }).refine(
        (a) => (a.used === undefined) !== (a.left === undefined),
        "needs either used or left",
      ),
    ).min(1).refine(
      (list) => new Set(list.map((a) => a.name)).size === list.length,
      "has two allowances with the same name",
    ),
  }),
).refine(
  (list) => new Set(list.map((p) => p.name)).size === list.length,
  "has two providers with the same name",
).refine(
  (list) => !list.some((p) => p.name === "Amp"),
  "can't name a provider Amp",
);

/** One entry of the `periods` setting. */
export type PeriodSetting = z.infer<typeof PeriodsSchema>[number];
/** One entry of the `providers` setting. */
export type ProviderSetting = z.infer<typeof ProvidersSchema>[number];

/** The floor, the threshold and what counts as near them. */
export interface Floors {
  /** Dollars, for each Amp credit balance on its own; null when not set. */
  credit: number | null;
  /** Orb hours left in the tier's period; null when not set. */
  orbHours: number | null;
  /** How far above either counts as near, as a percent of it. */
  nearPercent: number;
}

/** The settings, read and checked. */
export interface Settings {
  periods: PeriodSetting[];
  providers: ProviderSetting[];
  maxAgeMs: number;
  floors: Floors;
}

/** A setting as swamp may give it: text, a YAML number, or blank. */
export type Given = string | number | null | undefined;

const DECIMAL = /^\d+(?:\.\d+)?$/;

/** A plain decimal at or above 0, or null when empty; refused unquoted. */
function decimal(name: string, given: Given, rule: string): number | null {
  if (given === null || given === undefined) return null;
  const text = typeof given === "number" ? String(given) : given.trim();
  if (text === "") return null;
  const n = Number(text);
  if (
    !Number.isFinite(n) || n < 0 ||
    (typeof given === "string" && !DECIMAL.test(text))
  ) {
    throw new Error(`The ${name} setting must be ${rule}.`);
  }
  return n;
}

function list<T>(name: string, text: string, schema: z.ZodType<T>): T {
  let value: unknown = [];
  if (text.trim()) {
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error(`The ${name} setting is not valid JSON.`);
    }
  }
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues.slice(0, 3).map((i) =>
    `${i.path.join(".") || "the list"}: ${
      i.code === "custom" ? i.message : i.code.replaceAll("_", " ")
    }`
  );
  throw new Error(
    `The ${name} setting doesn't fit (${
      where.join("; ")
    }). README.md has an example.`,
  );
}

/** Reads the settings, or stops with the name of the one that doesn't fit. */
export function readSettings(
  given: {
    periods: string;
    providers: string;
    maxAgeHours: string;
    creditFloor?: Given;
    orbHoursThreshold?: Given;
    nearPercent?: Given;
  },
): Settings {
  const hours = Number(given.maxAgeHours.trim() || "24");
  if (!(hours > 0 && hours <= 24 * 366)) {
    throw new Error(
      "The maxAgeHours setting must be a number of hours above 0, such as 24.",
    );
  }
  const near = decimal(
    "nearPercent",
    given.nearPercent,
    "a percent from 0 to 1000, such as 25",
  ) ?? 25;
  if (near > 1000) {
    throw new Error(
      "The nearPercent setting must be a percent from 0 to 1000, such as 25.",
    );
  }
  return {
    periods: list("periods", given.periods, PeriodsSchema),
    providers: list("providers", given.providers, ProvidersSchema),
    maxAgeMs: hours * 3_600_000,
    floors: {
      credit: decimal(
        "creditFloor",
        given.creditFloor,
        "a number of dollars at or above 0, such as 20, written plainly",
      ),
      orbHours: decimal(
        "orbHoursThreshold",
        given.orbHoursThreshold,
        "a number of hours at or above 0, such as 100, written plainly",
      ),
      nearPercent: near,
    },
  };
}
