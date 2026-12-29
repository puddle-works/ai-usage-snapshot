/**
 * Test helper: a fake amp, fake records of other behaviors, a fixed clock and
 * a store that keeps what the methods write. Every name and figure is invented.
 *
 * @module
 */
import { behaviour, model } from "../ai_usage_snapshot.ts";
import type { AmpResult } from "./amp_cli.ts";

/** A stored item, loosely typed so tests read it like JSON. */
// deno-lint-ignore no-explicit-any
export type Json = any;

/** What amp prints around its entries. The name must never be stored. */
export function ampText(...lines: string[]): string {
  return [
    "Signed in as Zelda Fitzwilliam (zeldaf)",
    ...lines,
    "**All-time orbs started:** 12",
    "",
    "## How Usage Is Charged",
    "",
    "- **Models served by Amp:** 5% remaining of nothing.",
  ].join("\n");
}

/** One Claude connection with a weekly limit. */
export function claude(
  left: number,
  resets: string,
  seen = "",
  label = "Work",
): string {
  return `**Claude Subscription "${label}":** weekly limit ${left}% remaining, resets in 9 hours (${resets})${
    seen ? `; last seen ${seen} while Amp used it` : ""
  } - https://ampcode.com/settings/model-routing`;
}

/** One world: set `amp` and `records`, then `run` and `ask` at chosen times. */
export class World {
  /** What amp prints, or its whole result. */
  amp: string | AmpResult = ampText();
  /** Stored records by behavior name, or an error to throw. */
  records: Record<string, Json[] | Error> = {};
  /** How often amp was run. */
  ampRuns = 0;
  /** Which behaviors were read. */
  reads: string[] = [];
  /** What the methods logged. */
  logs: string[] = [];
  /** How far the clock moves each time it is read. */
  tickMs = 0;
  /** Every write, as spec name and data. */
  writes: { spec: string; data: Json }[] = [];
  private stored = new Map<string, Json>();

  /** Settings as a builder would give them; lists are turned into JSON. */
  constructor(private settings: Record<string, unknown> = {}) {}

  private async at(time: string, method: "run" | "latest"): Promise<Json> {
    const before = { ...behaviour };
    let clock = Date.parse(time) - this.tickMs;
    behaviour.now = () => new Date(clock += this.tickMs);
    behaviour.amp = () => {
      this.ampRuns++;
      return Promise.resolve(
        typeof this.amp === "string"
          ? { code: 0, stdout: this.amp, stderr: "" }
          : this.amp,
      );
    };
    const globalArgs = model.globalArguments.parse(
      Object.fromEntries(
        Object.entries(this.settings).map((
          [k, v],
        ) => [k, typeof v === "object" ? JSON.stringify(v) : v]),
      ),
    );
    try {
      await model.methods[method].execute({}, {
        globalArgs,
        logger: {
          info: (message: string, data?: Record<string, unknown>) => {
            this.logs.push(`${message} ${JSON.stringify(data)}`);
          },
        },
        writeResource: (spec: string, name: string, data: Json) => {
          // Stored as JSON, as swamp does.
          const copy = JSON.parse(JSON.stringify(data));
          model.resources[spec as "result" | "answer"].schema.parse(copy);
          this.stored.set(name, copy);
          this.writes.push({ spec, data: copy });
          return Promise.resolve({ name });
        },
        readResource: (name: string) =>
          Promise.resolve(this.stored.get(name) ?? null),
        readModelData: (name: string) => {
          this.reads.push(name);
          const r = this.records[name] ?? [];
          return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
        },
      });
    } finally {
      Object.assign(behaviour, before);
    }
    return this.writes.at(-1)!.data;
  }

  /** Puts a record in the store as if an earlier run had written it. */
  keep(name: string, data: Json): void {
    this.stored.set(name, JSON.parse(JSON.stringify(data)));
  }

  /** Takes a snapshot at `time` and returns it. */
  run(time: string): Promise<Json> {
    return this.at(time, "run");
  }

  /** Asks at `time`; the answer's text, or null when it has no item. */
  async ask(time: string): Promise<string | null> {
    const answer = await this.at(time, "latest");
    return answer.items.length ? answer.items[0].text : null;
  }
}

/** The entry of one provider in a snapshot. */
export function entry(snapshot: Json, provider: string): Json {
  const found = snapshot.items.find((i: Json) => i.provider === provider);
  if (!found) {
    throw new Error(
      `no ${provider} in ${snapshot.items.map((i: Json) => i.provider)}`,
    );
  }
  return found;
}
