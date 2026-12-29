# 0002. A balance's runway is measured to $0 against the tier's renewal

Status: Accepted, 2026-12-29 (2026.12.29.1)

## Context

A credit balance has no period of its own, so 2026.12.22.1 kept no earlier
readings of it and could give no burn rate. The owner wanted to know whether the
current rate would use a balance up before the next renewal.

## Decision

- Each snapshot keeps, per balance, readings since its last top-up (a rise of
  more than half a cent) from the last 7 days, at least 55 minutes apart (an
  hour, with 5 minutes' slack for a schedule that fires early), 200 at most.
- The rate is the fall from the earliest kept reading at least 55 minutes old to
  now. The run-out date is when the balance would reach $0 at that rate, capped
  at the renewal plus 31 days, or 400 days ahead with no renewal, so a tiny rate
  can't overflow a date.
- The renewal is the end of the Amp tier's period in the same snapshot, used
  only when the tier is readable and that end is still ahead. Otherwise the
  state is `no renewal date`, with the rate and date still given.
- States: `rate not known yet`, `not falling` (a fall under half a cent),
  `runs out before renewal`, `lasts to renewal`, `run out` and
  `workspaces can't be told apart`.
- Two or more workspaces are numbered, as 2026.12.22.1 numbers any two entries
  with the same name, and keep no readings: their names are never stored, and
  Amp's order can change, so taking them by position would read a swap as a
  fall. Each keeps its floor state.
- An entry that is no longer listed loses its readings, so a balance that comes
  back starts again.
- Orb hours take their runway from the pace their verdict already uses; a fall
  of 1 point or less between readings is `not falling`.

## Consequences

- The first rate comes about an hour after the upgrade on an hourly schedule.
- With two or more workspaces there is no workspace runway. Telling them apart
  would mean storing something taken from their names, which the spec rules out.
- With one workspace, a workspace swapped for another between two runs reads as
  a fall or a top-up of the same balance until the readings move on.
