# engage-task task submit-approval

Submit an existing draft engagement task for approval. The legacy full save-and-submit request remains supported.
This is a regular write operation.

> Capability id: `engage-task.task.submit-approval` · Domain: `engage`.

```bash
ae-cli engage-task task submit-approval --project-id <project_id> --task-id <task_id>
```

## Parameters

| Flag | Required | Notes |
|---|---|---|
| `--project-id` / `-p` | yes | Numeric project ID. |
| `--task-id` | conditional | Existing draft task ID. Recommended after `task save`. |
| `--request` | conditional | Legacy `ApprovalSaveAndSubmitDTO` / `OperationTaskOpDTO` JSON (camelCase or snake_case). |

Provide exactly one of `--task-id` or `--request`.

## Output

- `data.task_id`
- Optional `data.notice_code` and `data.notice_message` when a user-time-zone task is submitted after its first send window.

## Check the draft before submission

Only submit when the user requests it. As the agent, run `engage-task task get` in the same
project immediately before submission, even if the draft was just verified after saving.
The CLI's `--task-id` path submits directly and does not perform this read.

For a planned or persisted [client experiment](save-task.md#client-experiment-assignment),
confirm `channel_type=3`, `exp_config.enable_exp=true` and a valid, nonblank
`exp_config.exp_entity_id` matching the intended assignment. Verify `percentage_in_layer`,
group shares and the corresponding content again. Stop before submission if the read fails,
the entity is missing or invalid, or the configuration differs from the intended experiment.
Explain that a missing entity can prevent users from entering a group. Recommend the web
default `#client_user_id` for a missing entity, confirm the intended repair and verify the
corrected draft before proceeding. Never automatically modify a running task.

## Request notes

- Prefer `task save` followed by `submit-approval --task-id`. The server loads the persisted draft, validates its
  trigger rule, and reuses the existing save-and-submit approval workflow.
- Never put `taskId` or `task_id` inside `--request`. Existing drafts must use `--task-id`; embedded task IDs fail
  with `REQUEST_TASK_ID_NOT_ALLOWED` so request fields are never silently discarded.
- Do not reconstruct or pass `trigger_rule`. It is an internal persisted field.
- The legacy `--request` mode remains available for existing callers.
- For new client experiments in a full `--request`, the CLI uses the same default and validation
  for `channelType` with `expConfig.expEntityId` and `channel_type` with `exp_config.exp_entity_id`.
  Check the intended entity and content before sending this combined write.
- Required body fields (server validates): `task_name`, `channel_type`, `channel_id`, `group_content_list`, `target_cluster_type`, `trigger_type`, `completion_indicator_def`, `frequency_limits`, `enable_channel_touch_limits`, `group_id`, `trigger_time_strategy`.
- Missing `expConfig` is auto-filled as `{"enableExp":false}` (same as activity task create/update).
- TEXT channel params missing `config` are auto-filled with Slate.js JSON from `value`.
- For schedule-single (`triggerType=0`), include `triggerTime`, `tzOffset`, and the intended `triggerTimeStrategy`. A fixed-time-zone task still requires a future send time.
- User-time-zone single tasks use UTC+14 as the cutoff for `end_on_timeout` and UTC−12 for `send_on_timeout`. The server returns `TASK_FIRST_SEND_WINDOW_PASSED` or `TASK_LAST_SEND_WINDOW_PASSED` when submission is blocked.
- If `task manage --action approve` returns `TASK_APPROVAL_END_CONFIRMATION_REQUIRED`, the task was not approved. Allow the approver to reject or explicitly confirm ending the task by retrying with `--confirm-end-on-approval true`. A normal approval still uses the original command.
- Prefer save → submit by task ID; do not invent `taskId` / `channelId`.

## Common Errors

| code | when |
|---|---|
| `APPROVAL_INPUT_INVALID` | neither or both of `task_id` and `request` supplied |
| `REQUEST_REQUIRED` | `--request` missing or not an object |
| `REQUEST_TASK_ID_NOT_ALLOWED` | `request.taskId` or `request.task_id` supplied; use `--task-id` |
| `REQUEST_FIELDS_REQUIRED` | required body fields absent/blank |
| `CAPABILITY_EXECUTION_FAILED` | unmapped domain failure; check `invocation_id` / Hermes logs |
