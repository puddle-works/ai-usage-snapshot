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

/** The settings, read and checked. */
export interface Settings {
  periods: PeriodSetting[];
  providers: ProviderSetting[];
  maxAgeMs: number;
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
  given: { periods: string; providers: string; maxAgeHours: string },
): Settings {
  const hours = Number(given.maxAgeHours.trim() || "24");
  if (!(hours > 0 && hours <= 24 * 366)) {
    throw new Error(
      "The maxAgeHours setting must be a number of hours above 0, such as 24.",
    );
  }
  return {
    periods: list("periods", given.periods, PeriodsSchema),
    providers: list("providers", given.providers, ProvidersSchema),
    maxAgeMs: hours * 3_600_000,
  };
}
