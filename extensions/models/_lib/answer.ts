/**
 * The answer to "ai usage pace", in words, from one stored snapshot.
 *
 * @module
 */
import { flagLines } from "./flags.ts";
import { type Item, judgeItem, type Previous } from "./snapshot.ts";
import { duration, minute } from "./time.ts";

type Allowance = Item["allowances"][number];

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

function amount(a: Allowance): string {
  if (a.unit === "%") return `${Math.round(a.left!)}% left`;
  const show = (n: number) =>
    a.unit === "$" ? `$${n.toFixed(2)}` : `${n.toFixed(1)}h`;
  return a.amount === null
    ? `${show(a.left!)} left`
    : `${show(a.left!)} of ${show(a.amount)} left (${Math.round(a.share!)}%)`;
}

function describe(a: Allowance, ranAt: string, now: Date): string {
  if (a.verdict === "not readable") {
    return a.resetsAt && a.resetsAt > ranAt && a.resetsAt <= now.toISOString()
      ? `${a.name} has reset since, not readable until the next snapshot`
      : `${a.name} not readable (${a.reason})`;
  }
  const parts = [`${a.name} ${amount(a)}`];
  const before = Date.parse(ranAt) - Date.parse(a.readAt!);
  if (a.age || before >= 60_000) {
    parts.push(
      `read ${a.age?.replace(/ ago$/, "") ?? duration(before)} before`,
    );
  }
  if (a.line !== null) parts.push(`line ${Math.round(a.line)}%`);
  if (a.resetsAt) parts.push(`resets ${minute(a.resetsAt)}`);
  if (a.verdict === "switch" && a.left! > 0 && a.runsOutAt) {
    parts.push(`runs out about ${minute(a.runsOutAt)} at this pace`);
  }
  if (a.verdict === "slow down" && !a.paceKnown) {
    parts.push("pace not known yet");
  }
  if (a.change) parts.push(a.change);
  return parts.join(", ");
}

/**
 * The whole answer: a heading, one line per provider, then one line for each
 * floor or threshold reached or near and each balance that has run out or
 * would before renewal. With none of those, it is the answer 2026.12.22.1 gave.
 */
export function answerText(
  snapshot: Previous & { previousAt: string | null },
  now: Date,
  maxAgeMs: number,
): string {
  const { ranAt, previousAt } = snapshot;
  const old = now.getTime() - Date.parse(ranAt);
  const lines = [
    `AI usage at ${minute(ranAt)}, ${
      old < 60_000 ? "just now" : `${duration(old)} ago`
    }${previousAt ? `; changes since ${minute(previousAt)}` : ""}`,
  ];
  const flags: string[] = [];
  for (const stored of snapshot.items) {
    const item = judgeItem(stored, now, maxAgeMs);
    flags.push(...flagLines(item, now));
    const reason = item.reason ? `, ${item.reason}` : "";
    const detail = item.verdict === "not readable" || !item.allowances.length
      ? ""
      : `. ${
        capital(item.allowances.map((a) => describe(a, ranAt, now)).join("; "))
      }`;
    lines.push(`- ${item.provider}: ${item.verdict}${reason}${detail}`);
  }
  return [...lines, ...flags].join("\n");
}
