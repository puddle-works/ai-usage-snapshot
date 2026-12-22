/**
 * What a source gives, before anything is judged.
 *
 * @module
 */
import type { Period } from "./time.ts";

/** One allowance as its source gives it. */
export interface RawAllowance {
  name: string;
  /** A limit comes back only at its reset; a balance can be topped up. */
  kind: "limit" | "balance";
  unit: "%" | "$" | "h";
  left: number;
  /** The full amount, when known. Always 100 for a share. */
  amount: number | null;
  period: Period | null;
  resetsAt: string | null;
  /** When it was read, or the latest time the source's words allow. */
  readAt: string;
  /** How much earlier than `readAt` the reading may really be. */
  roundingMs: number;
  /** The age as the source words it, such as `3 hours ago`. */
  age: string | null;
}

/** An allowance that could not be read. */
export interface RawProblem {
  name: string;
  problem: string;
}

/** One provider as its source gives it. */
export interface RawProvider {
  provider: string;
  source: "amp" | "behavior";
  /** Set when nothing of it could be read. */
  problem: string | null;
  pausedUntil: string | null;
  allowances: (RawAllowance | RawProblem)[];
}
