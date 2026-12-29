/**
 * @puddleworks/ai-usage-snapshot — Snapshot AI allowances and compare them with a pacing line
 *
 * Read each configured AI provider's remaining allowance and reset time, store
 * them as one dated snapshot, and compare each with the share that should be
 * left by now to say continue, slow down or switch; and flag Amp credit
 * balances and orb hours at or near a floor the owner sets, with a runway
 * against the next renewal; without changing any provider or calling a model.
 *
 * Output: One stored, dated snapshot per run. It has one entry per provider:
 * each of its allowances with what is left, when it resets, how old the
 * reading is, the share that should be left by now, and the change since the
 * previous snapshot; and one verdict, the strictest of its allowances.
 * Continue: at or above the pacing line. Slow down: below it. Switch: below it
 * and, at the pace between two readings in the same period, used up before the
 * reset; or already used up. With one reading there is no pace yet, and the
 * entry says so. A balance with no period has no pacing line, and the entry
 * says so instead of giving a verdict. A provider whose numbers can't be read,
 * are out of date or come from a period that has ended is listed as not
 * readable with the reason, never as zero. Asked for the pace, it answers each
 * provider's remaining allowance, reset time and verdict from the latest
 * snapshot, and says so when there is none. Account names and credentials are
 * never stored.
 *
 * Since 2026.12.29.1, each Amp credit balance, personal and each workspace on
 * its own, also has the floor's state and a runway: the burn rate between
 * readings since the last top-up and, once known, the date it would reach
 * nothing and whether that is before the Amp tier's next renewal. Orb hours
 * get the threshold's state and a runway from their pace. These sit beside
 * the fields above and change no verdict; the answer adds a line for each one
 * that needs attention, and is unchanged when none does.
 *
 * Out of scope:
 * - Changing model routing or provider connections (see #595)
 * - Changing the setting that blocks Amp-billed inference
 * - Buying or topping up credits
 *
 * `run` runs `amp usage`, reads the records the `providers` setting names and
 * stores the snapshot. `latest` answers "ai usage pace" from the newest one,
 * judged again at the time of asking. The rules are in `_lib/snapshot.ts`, and
 * the floor, threshold and runway in `_lib/flags.ts`.
 *
 * @module
 */
import { z } from "npm:zod@4";
import { type Amp, type AmpResult, realAmp } from "./_lib/amp_cli.ts";
import { readAmp } from "./_lib/amp_text.ts";
import { answerText } from "./_lib/answer.ts";
import { addFlags } from "./_lib/flags.ts";
import { readProviders, type ReadRecords } from "./_lib/records.ts";
import { readSettings } from "./_lib/settings.ts";
import { ItemSchema, takeSnapshot } from "./_lib/snapshot.ts";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({
  periods: z.string().default("").describe(
    "Pacing lines for allowances whose source gives no period or reset, as a JSON list: the allowance's name, its full amount, its period (such as 7d or month) and when it resets. Empty means only the periods the sources give.",
  ),
  providers: z.string().default("").describe(
    "Other providers, as a JSON list: a name, the installed swamp behavior and stored record to read, and for each allowance its period and the fields holding the share used or left and the reset time. Empty means only what the amp CLI lists.",
  ),
  maxAgeHours: z.coerce.string().default("24").describe(
    "How old a provider's reading may be before it counts as not readable. Default 24.",
  ),
  // Added in 2026.12.29.1. Optional, so a definition written for 2026.12.22.1
  // reads as before; empty, blank or missing means off.
  creditFloor: z.union([z.string(), z.number()]).nullable().optional()
    .describe(
      "Dollars at or below which an Amp credit balance is flagged, such as 20. Each balance, personal and every workspace, is judged on its own. Empty means no floor.",
    ),
  orbHoursThreshold: z.union([z.string(), z.number()]).nullable().optional()
    .describe(
      "Orb hours left in the Amp tier's period at or below which they are flagged, such as 100. Empty means no threshold.",
    ),
  nearPercent: z.union([z.string(), z.number()]).nullable().optional()
    .describe(
      "How far above the floor or threshold counts as near, as a percent of it. Default 25: a floor of 20 is near at 25 or less.",
    ),
});
/** The settings, as the run method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** Arguments for `run` and `latest`: none. */
export const RunArgsSchema = z.object({});
/** The inputs of one run. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

/** One stored, dated snapshot. */
export const ResultSchema = z.object({
  args: RunArgsSchema,
  items: z.array(ItemSchema),
  ranAt: z.iso.datetime(),
  previousAt: z.iso.datetime().nullable(),
});
/** One run's result, as written to the result resource. */
export type Result = z.infer<typeof ResultSchema>;

/** What `latest` says: one item with the text, or none without a snapshot. */
export const AnswerSchema = z.object({
  items: z.array(z.object({ text: z.string() })),
  askedAt: z.iso.datetime(),
});
/** See {@link AnswerSchema}. */
export type Answer = z.infer<typeof AnswerSchema>;

/** Runs amp once and gives what it printed. The settings are checked first. */
export async function run(
  _args: RunArgs,
  settings: GlobalArgs,
): Promise<AmpResult[]> {
  readSettings(settings);
  return [await behaviour.amp()];
}

/** What the methods call. Tests swap these for a fake amp and a fixed clock. */
export const behaviour: {
  run: typeof run;
  amp: Amp;
  now: () => Date;
} = { run, amp: realAmp, now: () => new Date() };

interface MethodContext {
  globalArgs: GlobalArgs;
  writeResource: (
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<{ name: string }>;
  readResource?: (name: string) => Promise<Record<string, unknown> | null>;
  readModelData?: ReadRecords;
  logger?: { info: (message: string, data?: Record<string, unknown>) => void };
}

/** The newest stored snapshot, or null when none has been taken. */
async function stored(context: MethodContext): Promise<Result | null> {
  const data = await context.readResource?.("result");
  if (!data) return null;
  const parsed = ResultSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(
      "The stored snapshot is not in the shape this version reads.",
    );
  }
  return parsed.data;
}

/** The `@puddleworks/ai-usage-snapshot` model: `run` takes a snapshot, `latest` answers from it. */
export const model = {
  type: "@puddleworks/ai-usage-snapshot",
  version: "2026.12.29.1",
  globalArguments: GlobalArgsSchema,
  upgrades: [
    {
      toVersion: "2026.12.29.1",
      description:
        "Adds creditFloor, orbHoursThreshold and nearPercent, empty (off), and changes nothing else",
      upgradeAttributes: (
        old: Record<string, unknown>,
      ): Record<string, unknown> => ({
        creditFloor: "",
        orbHoursThreshold: "",
        nearPercent: "",
        ...old,
      }),
    },
  ],
  resources: {
    result: {
      description:
        "One dated snapshot per run: each provider's allowances with what is left, the reset, the reading's age, the pacing line and the change since the previous snapshot, and one verdict per provider; for Amp credit balances and orb hours, also the floor's state and the runway to the next renewal.",
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: "365d" as const,
    },
    answer: {
      description:
        'The latest answer to "ai usage pace", with any floor, threshold or runway that needs attention.',
      schema: AnswerSchema,
      lifetime: "infinite" as const,
      garbageCollection: 5,
    },
  },
  methods: {
    run: {
      description:
        "Read every provider's remaining allowance and reset time and store one dated snapshot with a verdict for each: continue, slow down or switch; and the floor and runway of Amp credits and orb hours.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        const settings = readSettings(context.globalArgs);
        const previous = await stored(context);
        const printed = await behaviour.run(args, context.globalArgs);
        // Read once: every age in the snapshot counts from it.
        const now = behaviour.now();
        const amp = printed.flatMap((p) => readAmp(p, now));
        const others = await readProviders(
          settings.providers,
          context.readModelData,
          now,
        );
        const result: Result = {
          args,
          items: addFlags(
            takeSnapshot([...amp, ...others], previous, settings, now),
            previous,
            settings.floors,
            now,
          ),
          ranAt: now.toISOString(),
          previousAt: previous?.ranAt ?? null,
        };
        const handle = await context.writeResource("result", "result", result);
        context.logger?.info(
          "Stored a snapshot of {providers} providers, {unreadable} not readable",
          {
            providers: result.items.length,
            unreadable:
              result.items.filter((i) => i.verdict === "not readable").length,
          },
        );
        return { dataHandles: [handle] };
      },
    },
    latest: {
      description:
        "Answer from the newest snapshot, judged again now: each provider's remaining allowance, reset time and verdict, then each floor, threshold or runway that needs attention. Reads no provider.",
      arguments: RunArgsSchema,
      execute: async (_args: RunArgs, context: MethodContext) => {
        const { maxAgeMs } = readSettings(context.globalArgs);
        const snapshot = await stored(context);
        const now = behaviour.now();
        const answer: Answer = {
          items: snapshot
            ? [{ text: answerText(snapshot, now, maxAgeMs) }]
            : [],
          askedAt: now.toISOString(),
        };
        const handle = await context.writeResource("answer", "answer", answer);
        if (snapshot) {
          context.logger?.info("Answered from the snapshot of {ranAt}", {
            ranAt: snapshot.ranAt,
          });
        } else context.logger?.info("No snapshot has been taken yet", {});
        return { dataHandles: [handle] };
      },
    },
  },
};
