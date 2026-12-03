---
name: dataops-flow-dev-run
version: 1.0.0
description: "DEV workflow runs for Agent debugging without releasing to PROD: discover assignable DEV run parameters, run one single task node (TASK_ONLY) or an entire DEV workflow with optional bounded --wait polling, inspect ANSI-stripped tail logs, SQL query result previews, and OUT parameter outputs, list recent DEV runs, or stop an active DEV run. Trigger keywords: DEV run, debug node, single node run, dev flow run, test task in DEV, mock upstream params, dev run log."
metadata:
  requires:
    bins: ["ae-cli"]
---

# DataOps DEV Workflow Runs (Single-Node & Whole-Flow)

> **Prerequisites:** Read [`ae-dataops/SKILL.md`](../SKILL.md) for general rules. Use [flow configuration](dataops-flow-create.md) or [Python nodes](dataops-flow-python.md) to edit DEV definitions. Use [execution and monitoring](dataops-flow-monitor.md) for **PROD** runs (`+execute_flow` and `dataops_operations`).

## Scope, Permissions, and Safety Boundaries

- **Two supported scopes only**:
  1. **Single-node DEV run**: pass `--taskCode <id>`. Runs only that single task (`TASK_ONLY`). Supports system parameters (`--baseDate` / `bd`) **and** custom task `IN` parameters via `--params` (for mocking upstream `OUT` values).
  2. **Whole DEV flow run**: omit `--taskCode`. Runs the entire DEV DAG from top to bottom. Supports system parameters (`--baseDate` / `bd`) only; custom task `IN` overrides are rejected by the server.
- **Strictly isolated from PROD**: All 5 DEV run commands operate on `Env.DEV` only, require `dwWorkflowEdit` in `spaceCode` (no `dwOMInstanceView` or `dwWorkflowRelease` needed), never touch PROD definitions/instances, and never appear in `dataops_operations` PROD instance lists.
- **Async by default + optional `--wait`**: `+run_dev_flow` submits asynchronously and returns `executeId`. Pass `--wait` (default `--timeout 120`, range `10..600` seconds) for Agent inner-loop debugging. If `--timeout` elapses while still active, the CLI exits `0` with `ok: true`, `timedOut: true`, `status: "RUNNING"`, and `executeId`—it never auto-kills the run.
- **Stop confirmation**: `+stop_dev_run` is `high-risk-write`. Preview with `--dry-run`, confirm explicitly with the user, then pass `--yes`.

---

## Step 1: Discover Assignable Parameters Before Running (read-only)

```bash
# Single-node DEV run: discover bd and any custom IN params (such as upstream OUT refs to mock)
ae-cli dataops_flow +list_dev_run_params --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --taskCode ${taskCode}

# Whole DEV flow run: discover system params (customAssignmentSupported=false)
ae-cli dataops_flow +list_dev_run_params --spaceCode "${spaceCode}" \
  --flowCode ${flowCode}
```

Inspect `customAssignmentSupported` and `params[]` (`paramKey`, `defaultValue`, `builtIn`) before calling `+run_dev_flow`.

---

## Step 2: Run One Node or the Entire DEV Workflow

```bash
# Single-node DEV run with mocked upstream param and bounded --wait (recommended for Agent debugging)
ae-cli dataops_flow +run_dev_flow --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --taskCode ${taskCode} \
  --baseDate "2026-11-22" \
  --params '{"upstream_val":"mock_v1"}' \
  --wait --timeout 120

# Whole DEV flow run (verifies unreleased DAG and upstream OUT -> downstream IN propagation)
ae-cli dataops_flow +run_dev_flow --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --baseDate "2026-11-22" --wait --timeout 180

# Async submit without waiting (returns executeId immediately)
ae-cli dataops_flow +run_dev_flow --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --taskCode ${taskCode}
```

- Do not pass conflicting `--baseDate` and `--params '{"bd":"..."}'`.
- When `--wait` reaches a terminal status (`SUCCESS`, `FAILED`, `KILLED`, `PAUSED`):
  - **Single-node run**: automatically returns `taskDetail` with ANSI-stripped bounded tail log (`--tailLines`, default `200`, max `1000`), structured SQL `queryResult` preview (`--maxRows`, default `50`, max `200`), and `runtimeParams.outputParams`.
  - **Whole-flow run**: returns flow status and `tasks[]`; if any task failed, automatically attaches `taskDetail` for the first failed task without flooding logs for passing nodes.

---

## Step 3: Inspect Status, Bounded Logs, SQL Preview, or Recent History

```bash
# Inspect status + tasks for an executeId
ae-cli dataops_flow +get_dev_run --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --executeId ${executeId}

# Inspect one task node's bounded tail log, SQL queryResult preview, and runtimeParams.outputParams
ae-cli dataops_flow +get_dev_run --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --executeId ${executeId} \
  --taskCode ${taskCode} --tailLines 200 --maxRows 50

# Recover executeId from recent DEV runs (newest first, default limit 10, max 50)
ae-cli dataops_flow +list_dev_runs --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --limit 10
```

- Logs strip ANSI escape codes by default (`ansiStripped: true`); pass `--rawAnsi true` only when raw terminal sequences are needed.
- Inspect `log.truncated`, `log.totalMainLines`, and `queryResult.truncated` before concluding output is complete.

---

## Step 4: Stop an Active DEV Run (`high-risk-write`)

```bash
# Preview stop request first
ae-cli dataops_flow +stop_dev_run --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --executeId ${executeId} --dry-run

# Stop only after explicit user confirmation
ae-cli dataops_flow +stop_dev_run --spaceCode "${spaceCode}" \
  --flowCode ${flowCode} --executeId ${executeId} --yes
```

After stopping, verify termination with `+get_dev_run --executeId ${executeId}`.

---

## Command Quick Reference

| Command | Purpose | Risk | Key Flags |
|---------|---------|------|-----------|
| `ae-cli dataops_flow +list_dev_run_params` | Discover assignable DEV run parameters | read | `--spaceCode` `--flowCode` `[--taskCode]` |
| `ae-cli dataops_flow +run_dev_flow` | Run one DEV node (`TASK_ONLY`) or whole DEV flow | write | `--spaceCode` `--flowCode` `[--taskCode]` `[--baseDate]` `[--params]` `[--failureStrategy]` `[--wait]` `[--timeout]` `[--tailLines]` `[--maxRows]` `[--rawAnsi]` |
| `ae-cli dataops_flow +get_dev_run` | Inspect DEV run status, tasks, bounded log, SQL preview, and OUT params | read | `--spaceCode` `--flowCode` `--executeId` `[--taskCode]` `[--includeLog]` `[--tailLines]` `[--maxRows]` `[--rawAnsi]` |
| `ae-cli dataops_flow +list_dev_runs` | List recent DEV runs for a workflow | read | `--spaceCode` `--flowCode` `[--limit]` |
| `ae-cli dataops_flow +stop_dev_run` | Stop an active DEV run | high-risk-write | `--spaceCode` `--flowCode` `--executeId` `--yes` |

## Transport Status

Transition status: transitional

Owning module: gaia-mcp workflow

Current transport: DataOps CLI REST

Covered workflow tools: `flow_list_dev_run_params`, `flow_run_dev_flow`, `flow_list_dev_runs`, `flow_get_dev_run`, and `flow_stop_dev_run`

Gateway target: TBD after DataOps workflow Gateway schema review

Review after: 2026-12-22

Exit condition: Migrate or remove these commands after equivalent Capability Gateway actions are available.
