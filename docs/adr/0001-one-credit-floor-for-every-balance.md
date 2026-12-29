# 0001. One credit floor for every balance, with a shared "near"

Status: Accepted, 2026-12-29 (2026.12.29.1)

## Context

Amp lists personal credits and each workspace's credits as separate balances.
The owner wanted a warning before any of them falls to a floor, and before orb
hours run low, without having to look. "Near" needed a meaning, and floats make
edges such as $23.00 against a 15% margin over $20 come out wrong.

## Decision

- One setting, `creditFloor`, in dollars, applies to each credit balance on its
  own: personal and every workspace. `orbHoursThreshold` does the same for orb
  hours left in the Amp tier's period. Empty means off.
- `nearPercent`, default 25, says how far above either counts as near. Empty
  reads as 25, as an empty `maxAgeHours` reads as 24.
- States are `at or below`, `near`, `above` and `no floor set`. A floor of 0 is
  reached only at 0 and is never near.
- Figures are compared in whole cents, and tenths of an hour, rounded once.
- The settings must be plain decimals. Hex, exponents, signs and values too
  large to be finite are refused by name, without quoting them.
- A tier with no orbs (an amount of 0) gets no threshold or runway.

## Consequences

- One number covers every balance; a separate workspace floor would need a new
  setting and a new request.
- The three settings are optional in the model's schema, so a definition made
  for 2026.12.22.1, with or without a typeVersion, reads as before. The upgrade
  entry to 2026.12.29.1 writes them as empty strings.
