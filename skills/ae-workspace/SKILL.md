---
name: ae-workspace
version: 1.17.1
description: "Manage AgentSpace workspaces with ae-cli: targeting, profiles, assets, capability bindings, personal-to-shared copy, shared-space provisioning and membership, activity logs, secrets, read-only page data inspection, and scoping automations or archived conversations."
---

# ae-workspace

Manage AgentSpace resources via `ae-cli workspace`. `workspace_id` / `--workspace-id` (or `--space`) always means `AgentSpace.id` (never legacy sandbox `Workspace.id` or a directory name). Read [references/commands.md](references/commands.md) for the command matrix and transfer rules.

For persistent business record entry, use the v3 Form with a registered space table. See [record form](examples/record-form.json).

## Targeting

1. Pass an explicit `--workspace-id` (or `--space`) from the user or `workspace list`.
2. Inside a run, the CLI resolves `TE_AGENT_CURRENT_AGENT_SPACE_ID`, `/spaces/actived/<id>/.conversations/...`, or `TE_AGENT_CONVERSATION_ID`; pass both workspace and conversation IDs when available so scope mismatches fail fast.
3. Outside a run, pick a real ID from `workspace list`. Never fall back to an account default.
4. Run `workspace current` before multi-step mutations to confirm ID, space type, role, and capabilities.

## Safety

- Read the latest revision before `--version` mutations.
- Preview `high-risk-write` commands (capabilities, membership, secrets, file/workspace delete) with `--dry-run` and obtain explicit authorization before `--yes`.
- For a shared AgentSpace, `root` or `agent_admin` uses `workspace create --type shared` with a verified owner ID and a fresh idempotency UUID. Retain that UUID across retries. Follow the [provisioning workflow](references/commands.md#shared-agentspace-provisioning) and wait for `data.ready=true` before using the space. Omitting `--type` creates a personal space.
- Use workspace capability commands in an AgentSpace runtime (`ae-cli sync` / `ae-cli model` target legacy sandbox Workspaces).
- Store secrets exclusively via `workspace secret set` over piped stdin.
- Use `workspace migration copy` with an explicit personal source. Read the preview and target audience before approving one batch. Use `--no-input` when scripting.

## Read-only page data & related domains

- Read-only page dataset Q&A (`page data`): [references/conversation-data.md](references/conversation-data.md).
- Related: `ae-cli memory ...` (same target), `ae-cli automation ... --agent-space-id ...` (`ae-automation` skill), `ae-cli agent +find-archived-conversations|+restore-conversation --workspace-id ...`.

## Transition record

Transition status: transitional
Owning module: te-claude AgentSpace
Current transport: CLI-token REST under `/api/cli/workspace/v1`
Admission: L1 for copy orchestration. Shared creation and task commands use transitional L2 for typed inputs, idempotency and structured results.
Gateway target: TBD until typed Workspace copy and provisioning capabilities are published
Review after: 2027-01-11
Exit condition: equivalent stable Gateway capabilities exist; keep only commands that still add orchestration, file handling, safety, or stable typed output.
