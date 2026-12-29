<!-- BEGIN swamp managed section - DO NOT EDIT -->
# Swamp

This repository is managed with [swamp](https://github.com/swamp-club/swamp).

## Rules

1. **Search before you build.** To use a behavior the repo already has, run it — `swamp behavior list <keyword> --json` shows its methods and arguments. When building new automation for AWS, APIs, or any external service: (a) search community extensions with `swamp extension search <query>` — prefer `@swamp/*` official extensions first, (b) search local/installed types with `swamp behavior type search <query>`, (c) if a community extension exists, install it with `swamp extension pull <package>` instead of building from scratch, (d) extend an existing type if it covers the domain but lacks the method you need, (e) only create a custom extension behavior in `extensions/models/` as a last resort. Use the `swamp` skill for guidance. The `command/shell` behavior is ONLY for ad-hoc one-off shell commands, NEVER for wrapping CLI tools or building integrations.
2. **Extend, don't be clever.** When a behavior covers the domain but lacks the method you need, extend it with `export const extension` — don't bypass it with shell scripts, CLI tools, or multi-step hacks. One method, one purpose. Use `swamp behavior type describe <type> --json` to check available methods.
3. **Use the data model.** Once data exists in a behavior (via `lookup`, `start`, `sync`, etc.), reference it with CEL expressions. Don't re-fetch data that's already available.
4. **CEL expressions everywhere.** Wire behaviors together with CEL expressions. Always prefer `data.latest("<name>", "<dataName>").attributes.<field>` over the deprecated `model.<name>.resource.<spec>.<instance>.attributes.<field>` pattern.
5. **Verify before destructive operations.** Always `swamp behavior get <name> --json` and verify resource IDs before running delete/stop/destroy methods.
6. **Prefer fan-out methods over loops.** When operating on multiple targets, use a single method that handles all targets internally (factory pattern) rather than looping N separate `swamp behavior run` calls against the same behavior. Multiple parallel calls against the same behavior contend on the per-behavior lock, causing timeouts. A single fan-out method acquires the lock once and produces all outputs in one execution. Check `swamp behavior type describe` for methods that accept filters or produce multiple outputs.
7. **Extension npm deps are bundled; pin them.** Swamp's bundler inlines all npm packages (except zod) into extension bundles at bundle time. When the extension has a `deno.json`, the `deno.lock` beside it decides which versions are bundled; otherwise the registry's current release does. Always pin explicit versions in `npm:` and `jsr:` import specifiers (e.g., `npm:lodash-es@4.17.21`) — `swamp extension push` warns on unpinned and range specifiers.
8. **Reports for reusable data pipelines.** When the task involves building a repeatable pipeline to transform, aggregate, or analyze behavior output (security reports, cost analysis, compliance checks, summaries), create a report extension. Use the `swamp` skill for guidance.
9. **"Workflow" means a swamp workflow.** In this repository the word "workflow" (and "create/run/execute/validate/debug workflow", "automate", "orchestrate", "automated/nightly job") refers to a swamp workflow — a declarative YAML DAG of behavior-method steps authored via `swamp workflow create`. Load and follow the `swamp` skill for these requests. Do NOT interpret these as a request to build an agent task list, spin up worktrees, or schedule a cron/remote agent. Only use those orchestration mechanisms when the user explicitly names one (e.g. "task list", "subagent", "worktree", "cron", "remote agent") or explicitly asks you to do the work yourself step by step rather than author a swamp workflow.
10. **Use swamp, don't bypass it.** Always work through swamp commands — don't go around them with raw shell tools. Use `swamp data query` to find data, not `grep`/`find` on `.swamp/` files. Use behavior methods to interact with resources, not `curl`/`aws`/`gcloud`/`kubectl` when a behavior type already wraps that API — check with `swamp behavior type search`. Learn a behavior's methods and arguments from `swamp behavior list <keyword> --json` or `swamp behavior type describe <type> --compact --json`; use `swamp help` for a flag you have not seen or when a command is rejected, not guesswork. Composing with swamp output is fine (e.g. piping `--json` through `jq`) — the anti-pattern is bypassing swamp entirely.
11. **Inspect reports after failures.** When a behavior method or workflow run fails, inspect its generated reports before retrying or changing definitions. Reports run even on failure and capture structured diagnostics — error messages, execution status, arguments, and data output pointers. Use `swamp report get @swamp/method-summary --model <model> --json` for method failures or `swamp report get @swamp/workflow-summary --workflow <workflow> --json` for workflow failures. Run `swamp help report get` to confirm current retrieval syntax.

## Skills

**IMPORTANT:** Always load swamp skills, even when in plan mode. The skills provide
essential context for working with this repository.

- `swamp` - Swamp CLI — behaviors, workflows, data, vaults, extensions, publishing, repos, reports, issues, and troubleshooting
- `swamp-getting-started` - Interactive onboarding for new swamp users

## Getting Started

If you were asked to read a task brief under `tasks/` (a file whose first
line is `<!-- swamp start brief v1 -->`), read that brief, then invoke the
`swamp-getting-started` skill and follow it from its brief entry point.

If the user is new to swamp or asks to get started, or a swamp command you
run shows this repository has no behaviors yet, invoke the
`swamp-getting-started` skill. It checks for existing behaviors itself and walks
new users through an interactive onboarding tutorial.

Otherwise, use the `swamp` skill to work with swamp behaviors.

## Commands

Use `swamp --help` to see available commands. For a machine-readable JSON
schema of the CLI (commands, options, arguments) intended for agent
consumption, run `swamp help [<command>...]` — e.g. `swamp help` returns
the full tree, and `swamp help behavior run` scopes to a subtree.

Behaviors (formerly models) are managed with `swamp behavior` — e.g.
`swamp behavior run <name> <method>` (or
`swamp behavior run @<type> <method> <name>` to run against a type
directly). Every `swamp model …` spelling remains supported.
<!-- END swamp managed section -->

## Puddle repo

This repo is a puddle made from `puddle-works/puddle-template` ([ADR-004][adr]).
It holds one puddle: one extension with one bounded purpose.

- `make test` runs every test in `extensions/models/`. One of them checks that
  each workflow is a `workflow-*.yaml` file with its own UUID `id`; swamp skips
  any other file without a word.
- `make contracts-check` and `make guardrails-check` run the shared checks from
  puddle-tooling. Every workflow in `workflows/` needs `maxReruns` and
  `maxWallClock` tags, and a workflow that reads another model's data with
  `data.latest` needs an entry in `contracts.ts`.
- `make publish VISIBILITY=private DRY_RUN=1` runs the publish dry run. Never
  push with `--yes`; `VISIBILITY` must equal `visibility:` in `manifest.yaml`.
- Review reports live in `swamp-extension-review/` and are committed with the
  version they review. `.claude/settings.json` asks before each adversarial
  review round starts, since a round costs a fresh agent: a build has two at
  most, publish included, as Factory's `round` counts them.
- `example.ts`, its test and `workflows/workflow-example.yaml` are
  placeholders. Replace them; do not extend them.
- A web UI is Preact rendered on the server, written with `h()` in `.ts`,
  because the swamp registry rejects `.tsx`. Capture's page works this way
  ([ADR-006][ui]).

[adr]: https://github.com/puddle-works/puddleworks-apps/blob/main/docs/adr/ADR-004-one-repo-per-puddle.md
[ui]: https://github.com/puddle-works/puddleworks-capture/blob/main/docs/adr/ADR-006-preact-on-the-server.md

<!-- BEGIN puddleworks-factory app section -->
# ai-usage-snapshot

Snapshot AI allowances and compare them with a pacing line. Built by puddleworks-factory from the app spec `ai-usage-snapshot`;
the specification below was agreed before it was handed over.

Spec: [where it was agreed](http://127.0.0.1:3002/requests/3f5f747f-22e1-44a1-a06d-1eb5d11a1803), version 1, hash `767faaa71e08234c06b77a8d1520a65ddabac791d361baf8793b63c6468e2d90`.
Changed for a later request: [where it was agreed](http://127.0.0.1:3002/requests/b8429351-bf22-449e-bd85-d12d5e5f627e), version 1, hash `c195c3c9cd7ee8278fab5392c200a14e92b91fa721b8eb91dc2364d09733b63b` (the credit floor, orb-hours threshold and runway).

## Bounded purpose

Read each configured AI provider's remaining allowance and reset time, store them as one dated snapshot, and compare each with the share that should be left by now to say continue, slow down or switch; and flag Amp credit balances and orb hours at or near a floor the owner sets, with a runway against the next renewal; without changing any provider or calling a model.

## Inputs (the run form)

None.

## Settings (set once per model instance)

- `periods` — Pacing lines for allowances whose source gives no period or reset, as a JSON list: the allowance's name, its full amount, its period (such as 7d or month) and when it resets. Empty means only the periods the sources give.
- `providers` — Other providers, as a JSON list: a name, the installed swamp behavior and stored record to read, and for each allowance its period and the fields holding the share used or left and the reset time. Empty means only what the amp CLI lists.
- `maxAgeHours` — How old a provider's reading may be before it counts as not readable. Default 24.
- `creditFloor` — Dollars at or below which an Amp credit balance is flagged, such as 20. Each balance, personal and every workspace, is judged on its own. Empty means no floor.
- `orbHoursThreshold` — Orb hours left in the Amp tier's period at or below which they are flagged, such as 100. Empty means no threshold.
- `nearPercent` — How far above the floor or threshold counts as near, as a percent of it. Default 25: a floor of 20 is near at 25 or less.

## Output

One stored, dated snapshot per run. It has one entry per provider: each of its allowances with what is left, when it resets, how old the reading is, the share that should be left by now, and the change since the previous snapshot; and one verdict, the strictest of its allowances. Continue: at or above the pacing line. Slow down: below it. Switch: below it and, at the pace between two readings in the same period, used up before the reset; or already used up. With one reading there is no pace yet, and the entry says so. A balance with no period has no pacing line, and the entry says so instead of giving a verdict. A provider whose numbers can't be read, are out of date or come from a period that has ended is listed as not readable with the reason, never as zero. Asked for the pace, it answers each provider's remaining allowance, reset time and verdict from the latest snapshot, and says so when there is none. One stored, dated snapshot per run. It has one entry per provider: each of its allowances with what is left, when it resets, how old the reading is, the share that should be left by now, and the change since the previous snapshot; and one verdict, the strictest of its allowances. Continue: at or above the pacing line. Slow down: below it. Switch: below it and, at the pace between two readings in the same period, used up before the reset; or already used up. With one reading there is no pace yet, and the entry says so. A balance with no period has no pacing line, and the entry says so instead of giving a verdict. A provider whose numbers can't be read, are out of date or come from a period that has ended is listed as not readable with the reason, never as zero. Asked for the pace, it answers each provider's remaining allowance, reset time and verdict from the latest snapshot, and says so when there is none. Account names and credentials are never stored. For each Amp credit balance, personal and each workspace on its own, it also gives the floor's state (at or below, near, above, or no floor set), the burn rate between readings since the last top-up and, once that is known, the date the balance would reach nothing at that rate and whether that is before the Amp tier's next renewal. Orb hours get the threshold's state the same way, with the run-out date their pace gives. These are added beside today's fields and change no verdict. The answer to "ai usage pace" adds a line for each floor or threshold that is reached or near and each balance that would run out before renewal, and is unchanged when there is none.

## Out of scope

- Changing model routing or provider connections (see #595)
- Changing the setting that blocks Amp-billed inference
- Buying or topping up credits

Anything on this list, or anything beyond the purpose above, needs a new
spec. Do not add it here, and do not add permissions or secrets the
settings above do not name.

## How it is built

- `extensions/models/ai_usage_snapshot.ts` has the two methods: `run` takes a
  snapshot, `latest` answers from the newest one. The recipe calls `latest`.
- `_lib/amp_cli.ts` runs the one program, `_lib/amp_text.ts` reads its text, and
  `_lib/records.ts` reads other behaviors' records.
- `_lib/snapshot.ts` has the rules, in the order the owner approved. Change
  them only with a new spec.
- `_lib/flags.ts` adds the credit floor, the orb-hours threshold and the
  runway beside each allowance (2026.12.29.1). They change no verdict; the
  rules are in `docs/adr/`.
- Wording from Amp that isn't known makes that entry not readable. Don't guess,
  and don't store or quote what it said.
- Tests run through both methods with a fake amp and a fixed clock
  (`_lib/fake_world.ts`). Use invented names and figures only.

A web UI is Preact rendered on the server, written with `h()` in `.ts`,
  because the swamp registry rejects `.tsx`. Capture's page works this way
  ([ADR-006][ui]).

[adr]: https://github.com/puddle-works/puddleworks-apps/blob/main/docs/adr/ADR-004-one-repo-per-puddle.md
[ui]: https://github.com/puddle-works/puddleworks-capture/blob/main/docs/adr/ADR-006-preact-on-the-server.md

<!-- BEGIN puddleworks-factory app section -->
# ai-usage-snapshot

Snapshot AI allowances and compare them with a pacing line. Built by puddleworks-factory from the app spec `ai-usage-snapshot`;
the specification below was agreed before it was handed over.

Spec: [where it was agreed](http://127.0.0.1:3002/requests/3f5f747f-22e1-44a1-a06d-1eb5d11a1803), version 1, hash `767faaa71e08234c06b77a8d1520a65ddabac791d361baf8793b63c6468e2d90`.
Changed for a later request: [where it was agreed](http://127.0.0.1:3002/requests/b8429351-bf22-449e-bd85-d12d5e5f627e), version 1, hash `c195c3c9cd7ee8278fab5392c200a14e92b91fa721b8eb91dc2364d09733b63b` (the credit floor, orb-hours threshold and runway).

## Bounded purpose

Read each configured AI provider's remaining allowance and reset time, store them as one dated snapshot, and compare each with the share that should be left by now to say continue, slow down or switch; and flag Amp credit balances and orb hours at or near a floor the owner sets, with a runway against the next renewal; without changing any provider or calling a model.

## Inputs (the run form)

None.

## Settings (set once per model instance)

- `periods` — Pacing lines for allowances whose source gives no period or reset, as a JSON list: the allowance's name, its full amount, its period (such as 7d or month) and when it resets. Empty means only the periods the sources give.
- `providers` — Other providers, as a JSON list: a name, the installed swamp behavior and stored record to read, and for each allowance its period and the fields holding the share used or left and the reset time. Empty means only what the amp CLI lists.
- `maxAgeHours` — How old a provider's reading may be before it counts as not readable. Default 24.
- `creditFloor` — Dollars at or below which an Amp credit balance is flagged, such as 20. Each balance, personal and every workspace, is judged on its own. Empty means no floor.
- `orbHoursThreshold` — Orb hours left in the Amp tier's period at or below which they are flagged, such as 100. Empty means no threshold.
- `nearPercent` — How far above the floor or threshold counts as near, as a percent of it. Default 25: a floor of 20 is near at 25 or less.

## Output

One stored, dated snapshot per run. It has one entry per provider: each of its allowances with what is left, when it resets, how old the reading is, the share that should be left by now, and the change since the previous snapshot; and one verdict, the strictest of its allowances. Continue: at or above the pacing line. Slow down: below it. Switch: below it and, at the pace between two readings in the same period, used up before the reset; or already used up. With one reading there is no pace yet, and the entry says so. A balance with no period has no pacing line, and the entry says so instead of giving a verdict. A provider whose numbers can't be read, are out of date or come from a period that has ended is listed as not readable with the reason, never as zero. Asked for the pace, it answers each provider's remaining allowance, reset time and verdict from the latest snapshot, and says so when there is none. One stored, dated snapshot per run. It has one entry per provider: each of its allowances with what is left, when it resets, how old the reading is, the share that should be left by now, and the change since the previous snapshot; and one verdict, the strictest of its allowances. Continue: at or above the pacing line. Slow down: below it. Switch: below it and, at the pace between two readings in the same period, used up before the reset; or already used up. With one reading there is no pace yet, and the entry says so. A balance with no period has no pacing line, and the entry says so instead of giving a verdict. A provider whose numbers can't be read, are out of date or come from a period that has ended is listed as not readable with the reason, never as zero. Asked for the pace, it answers each provider's remaining allowance, reset time and verdict from the latest snapshot, and says so when there is none. Account names and credentials are never stored. For each Amp credit balance, personal and each workspace on its own, it also gives the floor's state (at or below, near, above, or no floor set), the burn rate between readings since the last top-up and, once that is known, the date the balance would reach nothing at that rate and whether that is before the Amp tier's next renewal. Orb hours get the threshold's state the same way, with the run-out date their pace gives. These are added beside today's fields and change no verdict. The answer to "ai usage pace" adds a line for each floor or threshold that is reached or near and each balance that would run out before renewal, and is unchanged when there is none.

## Out of scope

- Changing model routing or provider connections (see #595)
- Changing the setting that blocks Amp-billed inference
- Buying or topping up credits

Anything on this list, or anything beyond the purpose above, needs a new
spec. Do not add it here, and do not add permissions or secrets the
settings above do not name.

## Finishing the draft

1. Replace the `run` stub in `extensions/models/ai_usage_snapshot.ts` with the
   real behaviour. Keep the argument names: the workflow and the run form
   depend on them.
2. Give `ResultSchema.items` the shape of the output above, and add tests for
   the behaviour to `extensions/models/ai_usage_snapshot_test.ts`. Leave the
   generated tests as they are: they stub `run`, so they keep passing. Tests
   of the behaviour call `run` directly with working settings.
3. If the tests need permissions (`--allow-read`, `--allow-net`, …), add the
   same flags to the "Test it" command in `README.md` and to the test commands
   in `.github/workflows/ci.yml`, and, if the repo has a `Makefile`, to its
   `test` target.
4. `deno check` and `deno test` must pass before review.

A web UI is Preact rendered on the server, written with `h()` in `.ts`,
because the swamp registry rejects `.tsx`. The Factory's viewer works this
way.

<!-- END puddleworks-factory app section -->
