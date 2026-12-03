# system query-task cancel

Use when the user needs to cancel one running query-monitor task by task_id.

Do not use it outside the system query-task operation or with fields absent from the inspected capability schema.

Command:

```bash
ae-cli system query-task cancel --dry-run --company-id <company-id> --task-id <task-id>
ae-cli system query-task cancel --company-id <company-id> --task-id <task-id> --yes
```

Capability id: `system.query_task.cancel`.

The task must belong to `--company-id` by project or workspace. A foreign-company or missing task ID is rejected before cancellation.

Legacy gateway cancellation applies to the whole request. If other tasks share the same `request_id`,
include them in the impact summary and obtain confirmation for that scope.

Run `--dry-run` first, summarize the affected target and impact, then wait for explicit user confirmation before rerunning the unchanged command with global `--yes`.

The response uses `ok`, `data`, and `meta`. Preserve `request_id` and `invocation_id` when present.

- `data.cancel_requested: true` means the server accepted the cancellation request. If an older server omits `cancel_requested`, use `data.canceled: true` as the acceptance indicator.
- `data.already_terminal: true` means the task had already ended. `data.status` contains its recorded status.

After the server accepts a cancellation request, check the final task status with `ae-cli system query-task get --company-id <company-id> --task-id <task-id>`.

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `--company-id` | Yes | Company ID. |
| `--task-id` | Yes | Query-monitor task ID, not a CLI run_id. |
