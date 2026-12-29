# 0003. Floors and runways sit beside the verdicts and don't change them

Status: Accepted, 2026-12-29 (2026.12.29.1)

## Context

The request ruled out changing the meaning of any existing output. Readers of
2026.12.22.1's snapshots and answers rely on its verdicts: credits always say
"no pacing line".

## Decision

- `floor` and `runway` are new fields on each allowance, and `burn` a new field
  on each item. All are optional in the schema, so snapshots stored by
  2026.12.22.1 still read. No verdict reads them.
- The answer to "ai usage pace" keeps its provider lines as they are and adds,
  after them, one line for each floor or threshold at or below or near, each
  balance that runs out before renewal (while both dates are still ahead when
  asked), and each balance that has run out. Lines for an allowance that is not
  readable when asked are left out.
- Orb hours' runway is stored but gets no line: their run-out is already in the
  tier's line when it matters, and a line of its own would need no setting and
  so change what 2026.12.22.1's users see.

## Consequences

- With no floor or threshold set and no balance running out, the answer is
  2026.12.22.1's, byte for byte; a test holds a stored 2026.12.22.1 snapshot and
  its answer.
- An upgraded definition with no new setting sees a new line in two cases: a
  balance that would run out before renewal, as the request intends, and a
  balance at $0, which gets a "run out" line beside the "switch ... $0.00 left"
  it already had.
