# Workspace command reference

## Context and profile

| Command | Risk | Required input | Result boundary |
|---|---:|---|---|
| `list` | read | none | Accessible AgentSpaces and stable IDs. |
| `get` | read | workspace or conversation target | Resolved profile and access. |
| `current` | read | workspace or conversation target | Server-verified target, role, and capabilities. |
| `create` | write | `--name`; optional description | Defaults to personal. With `--type shared`, requires `--owner-id` and `--idempotency-key` (UUID). |
| `update` | write | target, `--name` | Updates profile only. |
| `delete` | high-risk-write | target | Soft-deletes an AgentSpace. |
| `recover` | write | target | Requests runtime recovery for an active but unavailable AgentSpace; it does not undo archival or deletion. |
| `activity list` | read | target | Recent workspace activity, up to 20 items. |

## Personal-to-shared copy

| Command | Inputs | Result |
|---|---|---|
| `migration copy` | Explicit `--source-workspace-id`; optional `--target-workspace-id`, `--categories` (JSON array), `--no-input` | Without a target, inspect source inventory and eligible targets. With a target, review the selected scope and counts. |
| `migration show` | `--task-id`; optional `--after-batch` and `--limit` (1–100) | Current task, batch counts, reasons and pagination. |
| `migration retry` | `--task-id`, `--request-id` (UUID) | Retry recoverable failures in the same task. Reuse the request UUID after a lost response; use a new one for a new retry. |
| `provision show` | `--task-id` | Shared creation stage, error and space ID. |
| `provision retry` | `--task-id` | Retry a failed creation in the same space and task. |

The **Threads** option uses the category value `things` in `--categories`, previews and results.

In a terminal, select the target, inspect all four categories, select a subset and review the refreshed counts and audience. If a scan is partial, counts cover discovered objects only. If the preflight exceeds its budget, narrow the categories or cancel. The review on stderr includes the plan ID and scope for replay after a lost response. The final menu lets you edit, cancel, or submit once. Shared memories are visible to members and agents. Copied automations start paused. The source remains available to its owner.

Active members of the target workspace can read copied Threads. Threads with the `selected` scope keep their selected collaborators and authored `progress`, `note` and `url` entries. Links to source conversations are excluded. Threads with the `all_members` scope stay pending with the reason `wider_audience`.

For scripts, run a read-only preview first. JSON output goes to stdout. Use the returned `data.planId` only when `data.canSubmit` is true. Pass the exact scope and approved plan to submit. Global `--dry-run` prints the local request shape; use `--no-input` for a live preview.

```bash
ae-cli workspace migration copy --source-workspace-id "$SOURCE" --no-input
ae-cli workspace migration copy --source-workspace-id "$SOURCE" --target-workspace-id "$TARGET" --categories '["configuration","things","automations","assets"]' --no-input
ae-cli workspace migration copy --source-workspace-id "$SOURCE" --target-workspace-id "$TARGET" --categories '["configuration","things","automations","assets"]' --reviewed-plan-id "$PLAN" --confirm --no-input
ae-cli workspace migration show --task-id "$TASK"
ae-cli workspace migration retry --task-id "$TASK" --request-id "$RETRY_UUID"
```

The source must be your own personal AgentSpace; the target must be a ready, same-company shared AgentSpace where you are Owner or Admin. A changed plan needs a new preview and approval. Replay the original confirmed request if submission lost its response. Resolve pending dependencies before previewing again. On older hosts, use existing workspace commands and upgrade the service before using copy or shared creation.

If discovery returns no eligible target, a company administrator can provision one. Replay the same create request with its original UUID. Check `data.space.id` and `data.task.id`; continue copying as the original user after the shared target is active and its dedicated sandbox is ready.

```bash
ae-cli workspace create --type shared --name "Team reports" --owner-id "$OWNER" --idempotency-key "$CREATE_UUID"
ae-cli workspace provision show --task-id "$PROVISION_TASK"
ae-cli workspace provision retry --task-id "$PROVISION_TASK"
```

## Files

| Command | Risk | Required input |
|---|---:|---|
| `asset list` | read | target; optional folder `--path` |
| `asset read` | read | target, text file `--path` |
| `asset upload` | write | target, local `--file`; optional destination `--path` |
| `asset download` | read | target, remote `--path`, local `--output` |
| `asset mkdir` | write | target, `--name`; optional parent `--path` |
| `asset move` | write | target, `--path`, `--destination` |
| `asset delete` | high-risk-write | target, `--path` |

Uploads are capped at 50 MB. Downloads preserve raw bytes and refuse to replace an existing local file unless `--overwrite true` is explicit.

## Capabilities

`capability list` returns the current revision and available selections. `capability set` replaces exactly one type: `agent`, `mcp`, `skill`, or `knowledge_base`.

```bash
ae-cli workspace capability list --workspace-id <agent-space-id>
ae-cli workspace capability set --workspace-id <agent-space-id> --version <revision> --capability-type skill --selected-ids '["<skill-id>"]'
```

`--selected-ids '[]'` clears that type. When changing Agent capabilities, pass `--default-agent-id` only when the selected default is valid in the new set. A version conflict means the settings changed; list again and reassess.

## Shared-space members

| Command | Risk | Required input |
|---|---:|---|
| `member list` | read | target; optional `--candidate-query` |
| `member add` | high-risk-write | target, `--user-id`, `--role ADMIN|MEMBER` |
| `member update` | high-risk-write | target, `--user-id`, `--role ADMIN|MEMBER` |
| `member transfer-owner` | high-risk-write | target, new owner `--user-id` |
| `member remove` | high-risk-write | target, `--user-id` |

Discover users through `member list --candidate-query` and use returned IDs. Ownership transfer is a distinct command so it cannot be confused with an ordinary role update.
