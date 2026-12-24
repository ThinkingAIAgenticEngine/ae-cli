# Workspace command reference

All workspace target commands accept `--space <id>` as an alias for `--workspace-id <id>`.

## Context, profile, and activity

| Command | Risk | Required input | Result boundary |
|---|---:|---|---|
| `list` | read | none | Accessible AgentSpaces and stable IDs. |
| `get` | read | workspace or conversation target | Resolved profile and access. |
| `current` | read | workspace or conversation target | Server-verified target, role, and capabilities. |
| `create` | write | `--name`, optional description | Defaults to personal. Shared creation requires `--type shared`, `--owner-id` and `--idempotency-key` (UUID). |
| `provision show` | read | `--task-id` | A company administrator can read the creation task and current readiness. |
| `provision retry` | write | `--task-id` | Retry a failed creation in the same space and task. |
| `ready` | read | `--workspace-id` | A shared space member or same-company administrator can read current readiness. |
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

If discovery returns no eligible target, ask a company administrator to provision one. Continue copying as the original user after the shared target and its dedicated sandbox are ready.

## Shared AgentSpace provisioning

Shared creation requires `root` or `agent_admin` and available company and cluster capacity. The server checks capacity at creation. On HTTP 409 `SHARED_SANDBOX_BUDGET_EXCEEDED`, stop and report the quota conflict. A dry run only previews inputs.

Resolve the active owner's Agent user ID from `ae-cli system +list-members` in the current company. Choose a new UUID for one logical creation. Save it with the owner ID, name and description before submission.

If a response is lost, replay the same request in the same company. Reuse requires an existing shared space with an active owner, no deletion in progress and a matching current owner ID, name and description. If any of these fields changed, the original request returns HTTP 409 `SHARED_AGENT_SPACE_OPERATION_CONFLICT`. Check the existing space before starting another creation.

```bash
ae-cli workspace create --type shared --name "Team reports" --owner-id "$OWNER" --idempotency-key "$CREATE_UUID" --dry-run
ae-cli workspace create --type shared --name "Team reports" --owner-id "$OWNER" --idempotency-key "$CREATE_UUID"
ae-cli workspace provision show --task-id "$TASK_ID"
ae-cli workspace ready --workspace-id "$SPACE_ID"
```

Creation returns `data.space.id`, `data.task.id` and `data.reused`. Use the returned task ID while provisioning, or the explicit space ID for an existing space. These two checks query the service directly so pending spaces can be checked before normal workspace access is available.

Proceed only on `data.ready=true`. A successful read with `ready=false` is valid. Inspect `data.task`, `data.space.status` and `data.sandboxStatus`. A space lookup can have a null task. Poll pending work at bounded intervals, stop on a terminal failure, and retain the IDs for diagnosis. If an older service rejects shared creation or the read routes, report the compatibility gap and keep the requested space type.

After resolving a failure, a company administrator can run `ae-cli workspace provision retry --task-id "$TASK_ID"` to resume the same task. Check readiness again before use.

### Transition record for shared creation and readiness

Transition status: transitional
Owning module: te-claude AgentSpace
Current transport: CLI-token REST under `/api/cli/workspace/v1`
Gateway target: TBD
Review after: 2027-03-07
Exit condition: equivalent Gateway capabilities preserve company and role checks, idempotent quota reservation, explicit task and space lookup, and live sandbox readiness.

## Files and assets

| Command | Risk | Input |
| --- | ---: | --- |
| `asset list` | read | target, optional `--path` |
| `asset read` | read | target, text `--path` |
| `asset upload` | write | target, `--file`, optional `--path` |
| `asset download` | read | target, `--path`, `--output`, optional `--overwrite true` |
| `asset mkdir` | write | target, `--name`, optional `--path` |
| `asset move` | write | target, `--path`, `--destination` |
| `asset delete` | high-risk-write | target, `--path` |

Upload one authorized CSV or Excel file with `ae-cli workspace asset upload --workspace-id <space> --file <path>`. The asset retains its original bytes. An upload alone does not import the data into a table. A sample cannot establish full totals. If the upload or processing limit prevents complete analysis, recommend a managed import and wait for authorization.

Uploads are capped at 50 MB. Downloads preserve raw bytes and refuse to replace an existing local file unless `--overwrite true` is set.

## Capabilities

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace capability list` | Read current capability revision and available options | read |
| `ae-cli workspace capability set` | Replace one capability type (`agent`, `mcp`, `skill`, `knowledge_base`) at `--version` | high-risk-write |

`capability list` returns revision & options; `capability set` replaces one type (`agent`, `mcp`, `skill`, `knowledge_base`; `--selected-ids '[]'` clears). Pass `--default-agent-id` only when valid in the new `agent` set. On version conflict, re-list and reassess.

```bash
ae-cli workspace capability set --workspace-id <space> --version <rev> --capability-type skill --selected-ids '["<skill-id>"]' --dry-run
```

## Shared-space members

| Command | Risk | Input |
| --- | ---: | --- |
| `member list` | read | target, optional `--candidate-query` |
| `member add` | high-risk-write | target, `--user-id`, `--role ADMIN\|MEMBER\|VIEWER` |
| `member update` | high-risk-write | target, `--user-id`, `--role ADMIN\|MEMBER\|VIEWER` |
| `member transfer-owner` | high-risk-write | target, `--user-id` |
| `member remove` | high-risk-write | target, `--user-id` |

Discover users via `member list --candidate-query`. Ownership transfer is a distinct command from role updates.

## Secrets

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace secret list` | List key names, descriptions, update metadata | read |
| `ae-cli workspace secret set` | Create/rotate `--key` from piped UTF-8 stdin (optional public `--description`) | high-risk-write |
| `ae-cli workspace secret delete` | Delete `--key` (idempotent) | high-risk-write |

OWNER/ADMIN in shared spaces (or owner in personal spaces). Exact stdin bytes (including trailing newline) are stored; empty or > 16 KiB (JSON-encoded) values fail; `--dry-run` does not consume stdin.

```bash
ae-cli workspace secret set --workspace-id <space> --key MY_CALLBACK_TOKEN --dry-run
ae-cli workspace secret set --workspace-id <space> --key MY_CALLBACK_TOKEN --yes < token.txt
```

## Read-only page data

| Command | Risk | Input |
| --- | ---: | --- |
| `page data` | read | `--workspace-id`\|`--space`\|`--conversation-id`, `--page-id` |

See [conversation-data.md](conversation-data.md).
