---
name: ae-ad-integration
version: 1.0.0
description: "List AE advertising integrations, export or import plan configurations across projects, inspect details and date limits, re-pull or backfill a date range, and check execution status, failure reasons, or history."
---

# AE Ad Integration

Use `ae-cli analysis ad-integration` to inspect and re-pull an existing advertising integration. Use the [command index](references/command_index.md) to choose an action and open its reference for flags, examples, and status interpretation.

## Scope

- This Skill covers plan discovery, configuration transfer, one-time pulls, results and execution history. Complete media authorization in the target project.
- Importing business data from files and online sheets belongs to `ae-data-integration`. Analysis of data already in AE belongs to `ae-analysis`.

## Transfer plan configurations

1. Identify the source project and selection. Use [export](references/export.md) with IDs from the list or omit IDs for all plans. Treat files as sensitive even with masked authorization fields.
2. After a successful export, check `meta.warnings` in the JSON on `stdout`. For each `CONFIG_FIELDS_CLEARED` warning, list the cleared field paths by plan and remind the user to fill them in or review them locally for the target project before import. Never display values or ask for credentials in chat.
3. Identify the target project. Use [import](references/import.md) with `--dry-run` to check the whole file and preview names. Never print file contents or ask for credentials in chat.
4. Import only when requested. Report created IDs, renamed plans, and OAuth follow-up. Plans start disabled. If the response is lost, check the list before any resubmission.

On transfer failure, read the JSON on `stderr`. Use `error.code` and `error.message` with any top-level `meta` diagnostics. Report unavailable or malformed plan IDs for export and affected file entries for import. Include `error.hint` only when present.

## Workflow

1. Resolve the AE host and numeric project ID from the user's request or verified context. Use `list` to find the configured plan. Match the display name, platform, and interface. If multiple plans could be the target, ask which one before submitting a pull. Use the returned numeric `id` as `--id`.
2. Use `detail` to inspect plan settings and date limits. For a quick status check, use `last_execution`. Use `history` for older runs and `result` for a specific request ID on the same project and plan.
3. Run `pull` when the user requests a re-pull and identifies the plan and date range. Use the requested start and end dates. Report the returned `request_id` as a submission receipt and use it with `result` to check that execution.
4. Report the recorded status, available row count, and failure reason. A `pending` result means the request exists and no worker has recorded an execution yet. A null result means the current project and plan have no matching request record. Keep the same request ID for any later check. Avoid submitting again solely because the request is pending, the result is empty, or the original submission response was lost.
5. If the goal is to recover missing cost, distinguish the recorded pull outcome from verification of the affected dates in TE. Report cost recovery as verified only when the corresponding data was checked.

When the host does not expose these commands or denies access, report that blocker. Keep the selected project and plan when discussing what the user can verify next.
