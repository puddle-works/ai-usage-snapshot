# Snapshot AI allowances and compare them with a pacing line

Read each configured AI provider's remaining allowance and reset time, store them as one dated snapshot, and compare each with the share that should be left by now to say continue, slow down or switch, without changing any provider or calling a model.

## For the user

Ask **"ai usage pace"** through puddlerouter. It answers from the latest
snapshot, without calling a model:

```text
AI usage at 2026-12-22 21:00 UTC, 12 minutes ago; changes since 2026-12-22 00:00 UTC
- Claude (Work): switch. Weekly limit 20% left, read 3 hours before, line 52%, resets 2026-12-26 09:00 UTC, runs out about 2026-12-24 08:10 UTC at this pace, down 11 points
- Amp tier: continue. Agent usage $61.00 of $100.00 left (61%), line 42%, resets 2027-01-05 00:00 UTC, no change
- Amp credits: no pacing line. Balance $12.00 left, no change
- OpenCode Go: not readable, Amp says its usage is temporarily unavailable
```

The **line** is the share that should be left by now if you used the allowance
evenly until its reset.

| It says | When |
|---|---|
| continue | At or above the line |
| slow down | Below the line |
| switch | Below the line and, at the pace between two snapshots, used up before the reset. Also when nothing is left, or Amp has paused that connection |
| no pacing line | A balance with no period, such as Amp credits |
| not readable | The figures couldn't be read, may be more than 24 hours old, or are from a period that has ended. Never shown as zero |

A provider with several limits takes the strictest. If no snapshot has been
taken, the answer is "No AI usage snapshot has been taken yet."

## How often to run it

It takes a snapshot only when it is run. For a useful answer, run it every few
hours. Every hour suits a 5-hour limit.

- More than a day after the last run, most answers are "not readable".
- "Switch" because of the pace needs two snapshots in the same period: at least
  3.4 hours apart for a weekly limit, or 20 when Amp gives the age of both
  readings only in hours. For a 5-hour limit it is 6 minutes, and readings with
  their age in hours give no pace.

## What it reads, stores and changes

- It runs one program, `amp --no-color usage`, with your own amp sign-in, for 30
  seconds at most. Claude, ChatGPT and OpenCode Go come from Amp's list of
  linked connections, so it needs no login of theirs. A Claude reading is from
  when Amp last used that subscription.
- It reads the latest stored record of any behavior you name in `providers`. It
  never runs that behavior.
- It stores the figures and the labels Amp shows for your connections. It never
  stores your account name, workspace names, a key, or amp's own output.
- It changes nothing else: no routing, no settings, no credits.
- Amp has no machine-readable form of this command. If Amp rewords a line, that
  provider shows as not readable until this extension is updated.

## For the builder

Spec: [where it was agreed](http://127.0.0.1:3002/requests/3f5f747f-22e1-44a1-a06d-1eb5d11a1803), version 1, hash `767faaa71e08234c06b77a8d1520a65ddabac791d361baf8793b63c6468e2d90`.
See [CLAUDE.md](CLAUDE.md) for the bounded purpose and what is out of scope.

- Extension: `@puddleworks/ai-usage-snapshot` in `extensions/models/ai_usage_snapshot.ts`
- Entry point: workflow `@puddleworks/ai-usage-snapshot` in
  `workflows/workflow-ai-usage-snapshot.yaml`
- Recipe: `workflows/workflow-ai-usage-snapshot-recipe.yaml`

You need the amp CLI, signed in, on the PATH. Create the model instance both
workflows use:

```bash
swamp model create @puddleworks/ai-usage-snapshot ai-usage-snapshot-model
```

Take a snapshot, and ask:

```bash
swamp workflow run @puddleworks/ai-usage-snapshot
swamp workflow run @puddleworks/ai-usage-snapshot-recipe
```

### Settings

All three are optional. Set them with `--global-arg` when you create the
instance, or later in its definition file.

- `maxAgeHours`: how old a reading may be before it counts as not readable.
  Default 24.
- `periods`: a pacing line for something with no period of its own. The date can
  be any one reset; later ones follow from it. Periods are `5h`, `7d`, `2w`,
  `day`, `week` or `month`. `allowance` is the name in the answer.

  ```json
  [{ "allowance": "Amp credits", "amount": 40, "period": "month", "resets": "2027-01-01" }]
  ```

- `providers`: other behaviors to read. `used` or `left` is the field with that
  share, from 0 to 100. This one reads `@owonwo/opencode-go-usage`, for an
  instance named `opencode-go`; run its `check` on your own schedule:

  ```json
  [{
    "name": "OpenCode Go direct",
    "behavior": "opencode-go",
    "record": "check",
    "readAt": "at",
    "when": { "field": "status", "is": "active" },
    "allowances": [
      { "name": "5-hour limit", "period": "5h", "used": "rolling.percent", "resets": "rolling.resetsAt" },
      { "name": "weekly limit", "period": "7d", "used": "weekly.percent", "resets": "weekly.resetsAt" },
      { "name": "monthly limit", "period": "month", "used": "monthly.percent", "resets": "monthly.resetsAt" }
    ]
  }]
  ```

A setting that doesn't fit stops the run before anything is read.

### Test it

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/ai_usage_snapshot.ts
$DENO test --allow-read extensions/models/
```

CI (`.github/workflows/ci.yml`) runs the tests and a publish dry run. The
dry run needs two repository secrets, `SWAMP_API_KEY` and
`SWAMP_SIGNIN_TOKEN`: `swamp auth token create` prints both.
