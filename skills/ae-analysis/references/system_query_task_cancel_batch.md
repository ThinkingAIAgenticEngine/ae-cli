# system query-task cancel-batch

Use this command only when the user has reviewed up to 100 specific query-monitor task IDs in a company.
Use `system query-task realtime-list` to select queued or running tasks with `batch_cancelable: true`,
preview the request, and obtain explicit user confirmation for the exact IDs before submitting.
Batch cancellation supports tasks with a per-task cancellation endpoint. For legacy gateway
tasks, use `system query-task cancel` only after separate confirmation for the entire request.
Use `analysis query cancel` to cancel a CLI async run by its run ID.

```bash
ae-cli system query-task cancel-batch --company-id 7 --task-ids '["task-a","task-b"]' --dry-run
ae-cli system query-task cancel-batch --company-id 7 --task-ids '["task-a","task-b"]' --yes
```

Capability ID: `system.query_task.cancel_batch`. Requires query-monitor management
permission on a non-SaaS deployment. On execution, `--company-id` must match the
deployment's current company. Dry-run validates the request without canceling tasks.

The result is an array with one entry per distinct ID in input order. Each has `task_id`
and `status`. `CANCEL_REQUESTED` means the server accepted the cancellation request.
Use `system query-task get` to confirm the final status of each task.
`ALREADY_TERMINAL`, `NOT_CANCELABLE`, `NOT_AVAILABLE`, and `FAILED` identify other
outcomes. `NOT_ATTEMPTED` means the server did not start canceling that task within
the batch budget. `CANCEL_OUTCOME_UNKNOWN` means the attempt started but the server
could not confirm the outcome. Refresh realtime monitoring before retrying either
status and use the same confirmation flow for the remaining tasks.
