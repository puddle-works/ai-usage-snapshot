# Change plan: ai-usage-snapshot, for another request

Request: ai-usage-snapshot: Amp credit floor, orb hours and runway (version 1)

http://127.0.0.1:3002/requests/b8429351-bf22-449e-bd85-d12d5e5f627e

ai-usage-snapshot is already built. This request changes it; it does not replace it, and everything the app does for the requests before this one must keep working.

## What the request asks for

Problem: Agents and the owner check Amp credit balances and remaining orb hours by hand from the CLI and settings pages, and only notice a low balance when work stops. Nothing warns before credits fall to a floor or hours run out before renewal.

Desired outcome: A new version of the published @puddleworks/ai-usage-snapshot (an upgrade, not a new package) that adds, for Amp: personal and workspace credit balances shown separately, the included orb hours left this period, a configurable credit floor that flags when the balance is at or near it, an orb-hours threshold, and a runway check that says whether the current burn rate would run out before the next renewal.

In scope:

- Everything ai-usage-snapshot does today, with its existing arguments, inputs and output still working
- An upgrade entry from the current published version
- Personal and workspace Amp credit balances, shown separately
- Included orb hours left this period
- A configurable credit floor and an orb-hours threshold, each flagged when reached or near
- A runway check against the next renewal date

Out of scope:

- Buying credits, topping up or changing a plan
- Per-thread cost, which amp-thread-usage covers
- Removing or changing the meaning of any existing input or output

Constraints:

- Compatible with the current published version: existing arguments keep their names, meanings and defaults
- Reports only; never buys, tops up or changes a plan
- Records, findings and output hold no email addresses, home-folder paths, host names, account names or secret values
- Answered without calling any model
- The package's README explains in plain language what it is for and how to use it, and significant decisions are recorded as ADRs in docs/adr/NNNN-title.md with Status, Context, Decision and Consequences

Assumptions:

- Owner choice: the owner agreed this batch themselves in the Capture lane at 14:17Z on 29 Dec ("Agree batch A"); the lane wrote this spec from the draft's own text

## Acceptance criteria

- AC1: With fixture CLI output, personal and workspace balances appear separately
- AC2: A balance at or below the configured floor is flagged, and one above it is not
- AC3: A burn rate that would run out before renewal is flagged with the expected run-out date
- AC4: An existing definition written for the current published version runs unchanged after the upgrade

## Phrases to answer

No phrases were agreed.

## The app as it is

Purpose: Read each configured AI provider's remaining allowance and reset time, store them as one dated snapshot, and compare each with the share that should be left by now to say continue, slow down or switch, without changing any provider or calling a model.

Out of scope today:

- Changing model routing or provider connections (see #595)
- Changing the setting that blocks Amp-billed inference
- Buying or topping up credits

## Where the change goes

Closest method: @puddleworks/ai-usage-snapshot run

Fit checks it failed, which the change must fix:

- wholeJob: an existing method produces the spec's output from its inputs, with nothing out of scope added
- output: the output can be shown as text with each, template and empty (for a schedule: it is what the spec's output asks for)

What the change is:

- A new method, or a broader run: say which, and why.
- A broader output from run.

Say where the new code goes and which helpers and test fixtures it reuses.

## The builder profile

extend wrote a starter spec/factory.json: complete it before planning, as the Factory's docs/contracts/factory-profile.md says, then plan where the change goes from it. Nothing in it has been checked against the code yet:

- home.for (unfinished): Read each configured AI provider's remaining allowance and reset time, store them as one dated snapshot, and compare each with the share that should be left by now to say continue, slow down or switch, without changing any provider or calling a model.
- method run (unfinished): extensions/models/ai_usage_snapshot.ts, serves 3f5f747f-22e1-44a1-a06d-1eb5d11a1803, b8429351-bf22-449e-bd85-d12d5e5f627e
- newMethods.model (unfinished): extensions/models/ai_usage_snapshot.ts
- newMethods.workflow (unfinished): workflows/
- newMethods.tests (unfinished): extensions/models/ai_usage_snapshot_test.ts
- reuse and fixtures (unfinished): none listed yet
- INV1 (unfinished): Never changing model routing or provider connections (see #595)
- INV2 (unfinished): Never changing the setting that blocks Amp-billed inference
- INV3 (unfinished): Never buying or topping up credits
- INV4 (unfinished): Existing methods, inputs, settings and workflows keep their names and behaviour

## Compatibility

Existing methods, inputs, settings and workflows keep their names and behaviour. Today's inputs:

No inputs.

Today's settings:

- `periods`
- `providers`
- `maxAgeHours`

A new required setting, or a new required input on an existing method, is breaking: call it out here and agree it with the user before building it.

## Invariants

Each of these needs a test that keeps it, named here:

- Never Changing model routing or provider connections (see #595)
- Never Changing the setting that blocks Amp-billed inference
- Never Buying or topping up credits
- Existing methods, inputs, settings and workflows keep their names and behaviour.

## What it affects

- Agree with the user any change to the purpose, inputs, settings, output, out of scope or delivery in spec/app-spec.json; do not guess. Something this request puts in scope may be on the app's out-of-scope list today: agree taking it off.
- Write a test (or a manual check) for each acceptance criterion first. The reviewer maps them in spec/requests/b8429351-bf22-449e-bd85-d12d5e5f627e/acceptance.json; the requests before this one keep their own maps.
- A phrase needs a recipe that answers it: a recipe workflow of its own for a new method, listed in the manifest, or a wider pattern on one that is there. Readiness checks this request's phrases and every other request's, so a change can't break one the app already answers, and this request's build result reports the recipes that answer its own.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Keep ai-usage-snapshot.app-definition.json, at the repo's root, in step with the app's settings: it lists each one and whether it is secret, ships in the package (the manifest's additionalFiles), and readiness checks it against the type. An app built before app definitions has none: write it as docs/contracts/app-definition.md in the Factory says, and list it in additionalFiles.
- Bump the manifest's version.
- Change the finished code only where this request needs it; keep everything else as it is.
