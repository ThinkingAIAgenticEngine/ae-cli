[中文版](./README.zh.md) | [English](./README.md)

# ae-cli

`ae-cli` is the command-line client for the ThinkingAI AgenticEngine (AE) platform. It provides stable, structured interfaces for both AI Agents and human operators across analytics, experimentation, project configuration, metadata, tracking, local-data ingestion, Engage, DataOps, knowledge bases, Agent resources, user memory, and system administration.

The CLI is designed around:

- JSON-first output that Agents can inspect and act on.
- Host-scoped authentication and environment configuration.
- Curated commands for common workflows plus Capability Gateway access for long-tail operations.
- Explicit validation, dry-run, and confirmation contracts for safer writes.
- Exact CLI and Skills version synchronization with the connected AE environment.

## User research with HearI

On Node.js 22+, run `ae-cli heari schema` to explore commands offline. When your AE deployment enables HearI CLI login, HearI verifies your AE ticket on first use and links your active identity to its workspace. You can skip signing in on the HearI website and run `ae-cli heari studies list --no-input` directly after AE login. This grants read access for the current command. Use `ae-cli heari login` to verify access through the current AE registration. AE selects the endpoint; this flow has no browser callback. Use `ae-cli heari` wherever HearI help shows `heari`. The CLI and research Skill ship and update with AE.

## Requirements

- Node.js 20 or later.
- macOS, Linux, or native Windows (PowerShell / Command Prompt); WSL is optional.
- Access to the npm registry for CLI installation.

## Installation

Install the public CLI and Agent Skills:

```bash
npx @thinkingai/ae-cli@latest install
npx @thinkingai/ae-cli@latest install --format json
```

The installer checks Node.js 20+, installs and verifies the CLI, then uses the bundled Skills tool to install matching global Skills for supported clients. First installation includes all bundled Skills when no business state has been confirmed. `--dry-run`, `--format json`, and optional `--host <AE_HOST>` are supported. Being logged out is not an installation failure. See the [installation guide](./cli-installation-guide.md).

Installing the matching Skills is recommended. If you manage your own Skills, run `npx @thinkingai/ae-cli@latest install --skip-skills` to install only the CLI and keep existing local Skills. A successful install remembers this choice for your local OS user across AE environments and accounts. Later installs, updates, and automatic Skill synchronization honor it. To resume official Skill management, run `ae-cli install --with-skills`.

When you ask Codex, Claude Code, Cursor, or another terminal-capable Agent to install AE CLI 6.1, the Agent verifies the installation and offers to create or sign in to an AE account if you are signed out. Creating an account opens guided website signup in China, Japan, South Korea, or the United States after you choose it. Sign in to an existing account using its original AE environment URL. If you used `npm install -g`, run `ae-cli install --format json` first to verify the installed version and sync its Skills. [Agent installation prompts](./cli-installation-guide.md#ai-installation-prompt)

The Skills teach supported coding Agents, including Claude Code, Codex, Cursor, and similar tools, how to discover and call `ae-cli`.

Install optional, approved scenario Skills with an interactive category picker:

```bash
npx skills@latest add ThinkingAIAgenticEngine/scenario-skills
```

See the [scenario-skills repository](https://github.com/ThinkingAIAgenticEngine/scenario-skills) for version-specific and non-interactive installation.

Log in to an AE environment:

```bash
ae-cli auth login --host https://your-ae-host.example.com
ae-cli auth status
```

Use the AE URL supplied by your AgenticEngine administrator.

Business-based command filtering and Skill selection apply only to local CLI use by external Agents; built-in TE Agent sandboxes keep the complete command and Skill sets. After successful login, the CLI filters `--help` and capability discovery by the active environment’s enabled businesses. Analysis remains available by default. With official Skill management enabled, the CLI synchronizes managed global Skills at login and when a configuration refresh detects business changes. Run `ae-cli config refresh` to refresh and synchronize immediately. Switching the active environment refreshes its business state and synchronizes only affected Skills, reusing the current set when no changes are needed. Terminal output summarizes Skill synchronization status and installation/removal counts; use `--format json` for per-directory details. Switching accounts synchronizes again; a one-off `--host` query does not change global Skills.

When a business is explicitly disabled, the CLI uses the Skill business mapping to remove CLI-installed copies and their legacy client links, even if their contents were edited or their versions are older. Base and analysis Skills remain available. AI Monitor belongs to the Agent component and follows its availability. Older servers, missing states, and network failures do not trigger removal; unrecognized copies are preserved and reported. Start a new Agent session after synchronization; existing conversation context is retained.

## Environment-Bound Updates

Each AE environment returns the exact `aeCliVersion` it expects. Use the unified update command to install that CLI version and its matching Skills:

```bash
ae-cli update
ae-cli update --dry-run
```

By default, updates use the same global Skills installation and verification as `install`. Older packages need no installer or generated manifest: their bundled Skills define the expected contents. If Skills fail after the CLI installs, the result reports partial completion and can be retried.

Run `ae-cli update --skip-skills` to update only the CLI and save that choice. Run `ae-cli update --with-skills` to restore official Skill management. Both options apply even when the installed CLI already matches the version required by the host. An update without either option follows your saved preference.

Automatic synchronization runs during normal commands after login; host version checks are cached for up to one hour. `ae-cli update --host <AE_HOST>` checks immediately. After a downgrade, future updates run the older CLI's own updater, including its historical limitations. To use the new installer logic while following an older host, run `npx @thinkingai/ae-cli@latest update --host <AE_HOST>`; the target remains the host-required version.

`ae-cli update` installs the exact version required by the active host rather than npm `latest`. Skills are synchronized from the verified target package. Installation and updates preserve and report user-edited or unrecognized copies; explicitly disabled businesses still remove CLI-installed copies as described above.

Starting with the `6.0.37` and `6.1.9` release lines, ordinary business commands can automatically upgrade or downgrade the CLI to the host-required version, including switching from `6.0.x` to `6.1.x`. Automatic synchronization requires stable `major.minor.patch` versions at both ends; development and other nonstandard versions are skipped. After successful synchronization, the new CLI automatically executes the original command once and returns its result and exit code. Arguments, piped input, working directory, and confirmation behavior are preserved. If the new CLI cannot start, `AE_CLI_VERSION_SYNCED` asks you to re-run manually; an executed command is never retried automatically. Installation failures are reported without replacing the business command's JSON output.

Useful controls:

```bash
# Use another configured host
ae-cli update --host https://another-host.example.com

# Install an explicit version
ae-cli update --target 6.1.9

# Skip compatibility checks for one command
ae-cli --no-update-check capability list --domain analysis
```

## Quick Start

```bash
# Open the interactive environment manager
ae-cli config

# Or manage environments non-interactively
ae-cli config list
ae-cli --format table config list
ae-cli config current
ae-cli config add https://your-ae-host.example.com --label production --use
ae-cli config use production

# Discover capabilities exposed by the host
ae-cli capability list --domain analysis
ae-cli capability search "dashboard list" --domain analysis
ae-cli capability inspect analysis.dashboard.list

# Validate, preview, and execute
ae-cli capability validate analysis.dashboard.list --input '{"project_id":1}'
ae-cli capability dry-run analysis.dashboard.list --input '{"project_id":1}'
ae-cli capability run analysis.dashboard.list --input '{"project_id":1}'

# Filter structured output
ae-cli capability list --domain analysis --jq '.capabilities[] | .id'
```

## Command Map

The table covers every current root command individually. Use `ae-cli --help` for root commands and `ae-cli <command> --help` for the next resource or operation; append `--help` at deeper levels, for example `ae-cli project member --help`. Discover server-provided operations with `ae-cli capability list|search|inspect`.

<!-- root-command-surface:start -->
| Category | Root command | Purpose |
|---|---|---|
| Analysis and projects | `analysis` | Reports, dashboards, ad-hoc analysis, drilldowns, details, alerts, tags, and cohorts |
| Analysis and projects | `experiment` | Atlas experiments, reports, traffic domains and layers, buckets, Features (including fixed values and reset), metrics, and operation logs |
| Analysis and projects | `analysis-meta` | Event/property catalogs, metrics, virtual metadata, tracking governance, and project analysis settings |
| Analysis and projects | `analysis-governance` | Data-asset search, lineage, impact analysis, certification, and governance |
| Analysis and projects | `project` | Project information, members, roles, permissions, entities, time zones, cross-source mapping, and handover settings |
| Analysis and projects | `metadata` | Capability-backed data-table, property, and dimension-table binding operations |
| Analysis and projects | `personal-semantic-preference` | Current-user semantic preferences for a project or across projects (`--project-id -1`) |
| Analysis and projects | `project-semantic` | Project-semantics setup evidence and reusable asset-package export |
| Observability | `ai-monitor` | Read traces, conversations, Bad Traces, metrics, cost, security and existing diagnosis reports; export verified ZIPs ([guide](skills/ae-ai-monitor/SKILL.md)) |
| Data and tracking | `tracking` | Tracking plans, SDK samples, checks, ingestion diagnostics, code generation, and bundled wiki |
| Data and tracking | `data-integration` | Inspect, plan, convert, upload, hand off, and reuse local CSV/JSON/Excel data |
| Community insights | `community` | Community posts, comments, topics, sentiment, livestream, and report workflows |
| Engage | `engage-flow` | Engage flow management |
| Engage | `engage-task` | Engage task and delivery-content management |
| Engage | `engage-setting` | Channel, audience, and Engage settings |
| Engage | `engage-scene` | Engage scene and strategy management |
| Engage | `engage-activity` | Activity, topic, and related task management |
| Engage | `engage-workbench` | Engage workbench and to-do management |
| Engage | `engage-query` | Engage queries, asynchronous exports, and artifact management |
| DataOps | `dataops_repo` | Data-warehouse and data-source management |
| DataOps | `dataops_datatable` | Table/view lifecycle management, including recycling, recycle-bin discovery, and permanent deletion |
| DataOps | `dataops_flow` | Development flows, scheduling, and backfill-job management |
| DataOps | `dataops_ide` | IDE queries and result downloads |
| DataOps | `dataops_integration` | Data-integration task management |
| DataOps | `dataops_operations` | Operations, monitoring, and alert workflows |
| Agent platform | `kb` | Knowledge-base lifecycle, LLM Q&A, and deterministic index/grep/read retrieval |
| Agent platform | `agent` | Agents, approvals, automations, models, MCP servers, Skills, attachments, credentials, and sandbox tools |
| Agent platform | `context` | Read the current product-page context authorized for the active Agent Run |
| Agent platform | `memory` | AgentSpace memory, drafts, shared review, extraction jobs, revisions, and state transitions |
| Agent platform | `team` | Agent Team and TeamRun execution, chat, results, and artifacts |
| Agent platform | `evaluation` | Agent Evaluation datasets, LLM judge evaluators, runs, case results, exports, schedules, and model/agent configs |
| Agent platform | `system` | Root/admin management of members, sandboxes, tools, models, usage, quotas, and channels |
| General tools | `capability` | Capability discovery, schema inspection, validation, dry-run, and generic execution |
| General tools | `auth` | Host-scoped login, status, and multi-account management |
| General tools | `config` | Add, switch, rename, and remove Host environments |
| General tools | `sync` | Push or pull local Skills and MCPs to/from the Agent application; blocked in AgentSpace context |
| General tools | `model` | Inspect and switch the current workspace model inside an Agent sandbox; blocked in AgentSpace context |
| General tools | `update` | Synchronize CLI and Skills to the version required by the current Host |
| General tools | `install` | Install and verify CLI and matching global Skills |
| User research | `heari` | Design studies, manage interviews, and read results in a HearI workspace |
| Agent platform | `workspace` | Manage AgentSpace context, standalone interactive pages, profiles, capabilities, members, activities, and lifecycle. Preview and copy personal resources with `workspace migration copy`, or provision a target with `workspace create --type shared`. [Command examples](skills/ae-workspace/references/commands.md) |
| Agent platform | `things` | Workspace issues, collaborators, batch reminders, timeline, archive, and restore |
| Agent platform | `automation` | Scheduled, manual, and webhook automations, event receipts, runs, and results. Single-Agent tasks support [linking, changing, and clearing a Thing](skills/ae-automation/references/cli.md#discovery-and-management) |
<!-- root-command-surface:end -->

Create standalone interactive portal pages with `workspace view validate --ui @./page.json` and `workspace page create --workspace-id <id> --page-key <stable-key> --title 'Overview' --ui @./page.json`. Open the returned URL to view the page; use `workspace page get` before a versioned update. See the [page workflow and reference](skills/ae-page-builder/references/pages-and-datasources.md).

To preview enabling cross-source mapping for a project, run `ae-cli project cross-mapping update --project-id 1 --enabled true --dry-run`. Use `--enabled false` to preview disabling it. The [project cross-source mapping reference](skills/ae-analysis/references/project_cross_mapping_update.md) covers authorization and execution.

With available company and cluster capacity, `root` or `agent_admin` can provision a shared AgentSpace using `workspace create --type shared`. Check the returned task with `workspace provision show --task-id <id>` or the space with `workspace ready --workspace-id <id>`. Wait for `data.ready=true` before use. [Shared AgentSpace provisioning](skills/ae-workspace/references/commands.md#shared-agentspace-provisioning)

Create standalone interactive pages with `workspace page validate` and `workspace page create --workspace-id <id> --page-key <stable-key> --title 'Overview' --report-file ./page.json`. Open the returned URL to view the page; use `workspace page get` before a versioned update. See the [page workflow and JSON example](skills/ae-workspace/references/pages.md). In an active conversation, the `ae-workspace` Skill uses `page run-context` and `page stage` so a page draft saves only when the turn succeeds. See the [conversation workflow](skills/ae-workspace/references/conversation-pages.md).

For project business-semantics setup, use the bundled [setup workflow](skills/ae-analysis/references/project_semantic_setup.md). `ae-cli project-semantic setup --project-id 5 --asset-scope certified --output ./project-evidence` prepares a private evidence workspace; it does not generate or save semantics. Choose `frequent`, `all`, `specified` (with exact `--asset-refs`) or `none` (with `--materials`) as needed. The CLI Agent reviews complete catalogs and source definitions, proposes a background draft and distinct entries, then saves only user-confirmed changes through existing capabilities. Background publication remains a separate action.

Review collected analysis questions with `ae-cli analysis scenario list --project-id 1 --days 7`. The `ae-analysis` Skill can deduplicate questions and assess badcases with concise, evidence-based reasons. See the [scenario review guide](skills/ae-analysis/references/scenario_list.md). Answers can include elapsed time; use `ae-cli analysis scenario get --help` to query linked command execution details.

On supported PLG environments, the company Root can use `ae-cli analysis member-invitation send` to email an invitation to join the current company with a role in the selected project. The recipient verifies their identity through the link in the email. See the [invitation workflow](skills/ae-onboarding/references/member_invitation_send.md).

To save and review Bad Cases, use `ae-cli analysis bad-case --help`. The Agent semantically deduplicates each batch against all historical states. Review in CLI or explicitly submit to the page; each batch reports discovered, duplicate, and new counts. Notes are optional. Approval adds the case to the bound AE dataset; revoking approval removes it. See the [Bad Case workflow](skills/ae-analysis/references/bad_case_review.md).

Evaluation commands follow the current AE Host in personal terminals and sandboxes; use `--host` to select another host. Evaluation requests use the HTTP or HTTPS scheme configured for that AE Host, consistent with other AE commands. Legacy `--endpoint` and `AE_EVAL_BASE_URL` values may only match the current AE Host; other values fail before credentials are sent. Remove these settings and use `--host` to select a host. Outside a sandbox, export `AE_EVAL_ACCESS_TOKEN` with a platform session token; sandboxes can obtain a session automatically. See [endpoint and authentication rules](skills/ae-evaluation/SKILL.md#endpoint-and-authentication).

### Scheduled Feature experiments

For a configured Feature experiment, save its start time and optional fixed deadline, check readiness, then submit it:

```bash
ae-cli experiment experiment save --project-id 1 --req '{"expId":"exp_123"}' --start-time '2026-11-01T16:00:00+08:00' --fixed-end-time '2026-11-08T16:00:00+08:00'
ae-cli experiment experiment ready-check --project-id 1 --exp-id exp_123
ae-cli experiment experiment manage --project-id 1 --exp-id exp_123 --target-status pending
ae-cli experiment experiment get --project-id 1 --exp-id exp_123
```

This submission path works on older and approval-capable servers. Saving a draft does not start it. On updated servers, Feature experiments require approval only when the project approver roster is non-empty; external experiments are exempt. Exempt Feature submissions retain the existing manual or scheduled start. When approval is required, approval can start a due Feature experiment; scheduled starts are checked every half hour. Verify runtime status and any approval with `experiment experiment get`. Before using dedicated approval commands, check [server compatibility](skills/ae-experiment/references/experiment_approval.md#server-compatibility); submit only once. See [Feature timing](skills/ae-experiment/references/save_experiment.md#feature-timing) for scheduling.

On servers that expose cross-approval settings, use `experiment approver get-config` to read the project switch and `experiment approver update-config` to change it. When enabled, experiment creators cannot approve or reject their own experiments. See [cross-approval settings](skills/ae-experiment/references/experiment_approval.md#cross-approval-configuration).

## Capability Gateway

Capability Gateway is the preferred entry point for operations that do not need a dedicated curated command:

```bash
ae-cli capability list --domain analysis --project-id 1
ae-cli capability search "report list" --domain analysis
ae-cli capability inspect analysis.report.list
ae-cli capability validate analysis.report.list --input input.json
ae-cli capability dry-run analysis.report.list --input input.json
ae-cli capability run analysis.report.list --input input.json
```

Administrators with external access management rights can run `ae-cli system external-access list --company-id <ID>` to inspect each member's CLI access, Token status, and expiration. The CLI also supports member daily call limits, Token issuance and invalidation, and company OpenAPI path settings. See the [external access reference](skills/ae-analysis/references/system_external_access_list.md).

To manage the company CLI/MCP IP allowlist, run `ae-cli system ip-whitelist get --company-id <ID>` with Manage External Access permission. Use the returned revision to [preview and confirm an update](skills/ae-analysis/references/system_ip_whitelist_update.md).

For asynchronous exports, omit `--timeout-seconds` to use the server's default timeout. See the [export guide](skills/ae-analysis/references/analysis_data_export.md) for submitting, waiting for, and downloading results.

On supporting backends, `analysis user-tag-member export --project-id <ID> --tag-names @tags.json --tag-filters @filters.json --artifact-format csv --output tag-members.zip` exports multiple tags in one ZIP, with an individual plain CSV or JSONL file for each tag. Both JSON flags also accept inline JSON. Existing `--tag-name` exports retain their single gzip file. See [tag-member export](skills/ae-analysis/references/user_tag_member_export.md) for file contents and filter examples.

`--input` accepts inline JSON, a JSON file path, `@<path>`, or `-` for stdin.

Use `validate` while fixing complex nested input. Use `dry-run` when you need the final risk, output mode, cancellation support, or delete confirmation preview. Do not stack `validate` and `dry-run` for the same final payload by default; `dry-run` already validates it.

Gateway-backed features follow the [Capability command admission rules](docs/capability-command-admission.md). Common workflows may have curated commands; long-tail capabilities remain dynamically discoverable.

Event-report presentation is separate from its query definition: `analysis report create|update --presentation '{"chart_type":"bar","table_layout":"event"}'` sets the source chart/result-table layout, and `report get` returns its effective presentation. On same-model updates, omit presentation to preserve the saved chart and result-table layout. For a table card on an analysis board, use `analysis dashboard-report get|update` with exact project/dashboard/report IDs; `update --chart-type table --table-layout event --date-outside false` changes only that card, preserving the source definition and other boards. Source report update also supports ordinary-model labels, retention key periods, funnel/pie display, date annotations and other bounded display options; see [source presentation](skills/ae-analysis/references/report_presentation.md) for applicability. Dashboard presentation remains event-only. See [report update](skills/ae-analysis/references/report_update.md) and [card update](skills/ae-analysis/references/dashboard_report_update.md).

Event combination charts use source `presentation.chart_type=combo` and `series` items `{metric_index:1,type:"bar",axis:"primary"}` (`type=bar|line`, `axis=primary|secondary`). Indexes are current 1-based `definition.metrics` positions; updates use the current report version, subset patches, or explicit `series: []`/`chart_type=line` resets. Board trends inherit source series, so source edits affect its other trend cards; `dashboard-report update --chart-type combo` selects existing combo, not a card-local override. Cumulative line is not combo. See [combination-chart scope and safety](skills/ae-analysis/references/event_report_presentation.md).

`analysis user-tag create|update` supports periodic refresh in one command: pass `--auto-refresh-schedule '{"frequency":"daily","time":"02:30"}'` (also daily_multiple, weekly, and monthly). Use `--enable-auto-refresh false` to disable it. Scheduling-only updates do not recompute; omitted settings preserve the existing plan. See the [tag create](skills/ae-analysis/references/user_tag_create.md) and [tag update](skills/ae-analysis/references/user_tag_update.md) references.

## Authentication and Environments

Credentials are stored per host. Switching environments does not reuse a token from another host.
Run `ae-cli config` in a terminal to add, activate, rename, or remove environments interactively.
Run `ae-cli auth` to choose the active account for the current host interactively. `ae-cli auth use` opens the same selector when `--account` is omitted.
For scripts and agents, use the non-interactive subcommands:

```bash
ae-cli auth login --host https://host-a.example.com
ae-cli auth status --host https://host-a.example.com
# Import a CLI token copied from External Access Management (hidden prompt)
ae-cli auth set-token --host https://host-a.example.com
# Non-interactive input for local scripts or tests
printf '%s' "$IMPORTED_CLI_TOKEN" | ae-cli auth set-token --host https://host-a.example.com --token-stdin
# For the uncommon case where one Host needs multiple accounts
ae-cli auth login --host https://host-a.example.com --add
ae-cli auth list --host https://host-a.example.com
ae-cli auth use --host https://host-a.example.com --account <login-name-or-open-id>
ae-cli auth logout --host https://host-a.example.com
ae-cli auth logout --host https://host-a.example.com --all

ae-cli config list
ae-cli config current
ae-cli config add https://host-b.example.com --label staging
ae-cli config use staging
ae-cli config rename staging pre-production
ae-cli config remove pre-production --yes
```

`<env>` accepts either an exact URL or a unique label. The active environment is clearly marked in the interactive manager and in `config list`. Removing an active environment is rejected while other environments remain; switch first so replacement is explicit. `config set-host` remains available as a compatibility command that adds or updates a host and activates it.

**AE Agent sandbox terminals** use the credential provided by Agent. Run `ae-cli auth status` to check the current identity. If the credential is missing or expired, reconnect the sandbox. Use a local terminal to sign in or manage personal accounts.

A successful `auth login` replaces the saved accounts for that host. Use `--add` to keep other accounts. `auth status` shows account details and expiration when available.

On **older clusters**, `auth login` and `auth status` can trust a token if two consecutive responses match and indicate that `/validate` is unsupported. This applies only to newly issued tokens, saved tokens with neither account details nor an expiration time, and ordinary external tokens. Managed tasks and sandbox terminals require server validation.

**Scripts** should check both the exit code and `data.authenticated` from `auth status`. The `data.cli_token.status` field distinguishes server validation (`valid`) from legacy trust (`trusted`).

- `CLI_TOKEN_VALIDATION_UNAVAILABLE` — If the network or validation service is unavailable, `auth login` and `auth status` exit with code 1 and preserve saved credentials. Retry after recovery. Avoid automatic login.
- `EXTERNAL_ACCESS_IP_DENIED` — Switch to an allowed network or contact the administrator.
- `EXTERNAL_ACCESS_IP_UNAVAILABLE` — Retry the policy check later.

`auth set-token` is for local use with a `cli_` token copied from External Access Management. It prompts without echo by default; `--token-stdin` supports non-interactive local testing. The CLI validates the token against the target Host before replacing the stored credential, encrypts it in the existing per-Host vault, and never includes the value in command output. Add `--add` to retain other accounts for the same Host.

Inject credentials into the current CLI invocation through environment variables or a specified file without changing stored machine accounts. This supports automation scripts, CI/CD, shared Agents, and other workflows:

```bash
AE_CLI_TOKEN="$CALLER_CLI_TOKEN" AE_CLI_TOKEN_HOST=https://host-a.example.com ae-cli auth status
AE_CLI_TOKEN_FILE=/secure/caller-token.json ae-cli auth status
ae-cli --cli-token-file /secure/caller-token.json auth status
```

The token file is a read-only JSON object: `{"url":"https://host-a.example.com","token":"cli_REPLACE_WITH_USER_TOKEN"}`. The historical `cli-token` key is also accepted. Keep the file private to its owner (for example, mode `600`). Files must be regular JSON files no larger than 64 KiB. The file URL or `AE_CLI_TOKEN_HOST` selects the host for this invocation; an explicit `--host` must match it. External tokens are sent only to that origin; alternate service origins and HTTP redirects are rejected.

Credential precedence is `--cli-token-file` > `AE_CLI_TOKEN` with required `AE_CLI_TOKEN_HOST` > `AE_CLI_TOKEN_FILE` > the existing stored-account/sandbox sources. An explicitly selected source that is empty, malformed, unreadable, or bound to a different host returns `EXTERNAL_CLI_TOKEN_INVALID`; it never falls back to another identity. External credentials also take precedence over sandbox identity headers for Agent calls. `auth status` reports `environment-cli-token` or `file-cli-token`, account and expiration when available, and never reveals the token. Authentication failures do not replace or delete stored credentials.

If an external token expires, replace it at its source. For a managed task, have the runtime refresh the task credential before retrying.

External mode does not write the token or renewal state to the local credential vault. Renewal is best effort, uses the `cli-token` header, and is limited per host/token per process day; older servers without header-based renewal can still authenticate business calls but cannot automatically extend external tokens. `auth`, `auth login`, `auth set-token`, `auth use`, and `auth logout` return `EXTERNAL_CLI_TOKEN_ACTIVE` while external credentials are selected. Remove these process settings before managing machine accounts; `auth list` continues to list local accounts.

The new CLI persists only CLI tokens, never access or refresh tokens. Multiple accounts live in an encrypted V1 vault while the active account is projected into the historical file shape for automatic downgrades. When the CLI upgrades again, it reconciles login, switch, or logout changes made by the old CLI.

Login uses a cross-platform device-code flow. Use `--no-browser` when the environment cannot open a browser.

On upgraded 6.1 deployments, authorization always uses the UBA device endpoints and the platform `/#/cli/device-activate` page, independently of Kubernetes or Agent state. Only an explicit missing authorization endpoint (HTTP 404) selects the supported legacy Agent flow; network failures, HTML responses and permission denials never change the issuer. Use `auth login --no-wait`, then resume with the returned `--device-code` and the same `--host` for non-interactive authorization. Existing host accounts, CLI tokens and command flags remain compatible.

The CLI calls business endpoints directly; services enforce product License and user/project permissions. An unavailable component returns the actual API error. HTTP 404 can also mean a missing resource or an unsupported route, so it does not by itself establish that a component is not deployed.

Trial guidance is emitted only when no Host is configured; normal commands and authentication flows for configured environments do not display it.

Before every business action, the analysis Skill runs `ae-cli context prepare` for company background and the full global personal directory, then `ae-cli context prepare --project-id <id>` after project selection for project background and personal/public catalogs. Context is cached per conversation, shared duplicates are folded, and every returned page must be consumed. Existing business commands remain independent. See [context preparation](skills/ae-analysis/references/context_prepare.md).

## Security and Permissions

- **Identity and authorization.** For AE platform requests, ae-cli uses the account or CLI Token selected for the target Host. The server checks the caller's access to the requested capability, project, and resource, including requests made through `capability run`. Use `ae-cli auth status --host <URL>` to check the authentication context before running commands.
- **Data access.** Administrators should grant permissions for the intended workflow and review access to custom SQL, user or event details, and data exports separately. Authorized results can include detail records. See [External Access Management](skills/ae-analysis/references/system_external_access_list.md).
- **SQL field masking.** On supported deployments, enable SQL masking and assign a data permission policy to the caller. SQL queries can then return masked values for fields that match the policy. Coverage depends on the server version, query entry point, and field mapping. Verify the returned values with a restricted test account before rollout. See [SQL analysis](skills/ae-analysis/references/ai_models/sql.md).
- **Operation confirmation.** Use `--dry-run` to preview supported operations. High-risk write operations require explicit confirmation. `--yes` confirms the operation, and the server still checks permissions.

## Output and Safety

Commands return a stable envelope:

```json
{
  "ok": true,
  "data": {},
  "_notice": {}
}
```

- `--format json` is the default and is recommended for Agents.
- `--format table` is available for supported human-facing list commands.
- `--jq <expr>` applies jq 1.8 filtering to the business payload before the output envelope is printed.
- The jq input is the command payload, not the outer `{ok,data,meta}` envelope. Use `.capabilities[] | .id` inside the CLI; use `.data.capabilities[]` only with an external jq over saved final JSON.
- `--validate` normalizes Capability Gateway input without business execution.
- `--dry-run` previews an operation without executing its business logic.
- `--yes` skips interactive confirmation for explicitly marked high-risk writes.
- `_notice` may include host compatibility or update guidance without changing successful business data.

JSON flags generally accept inline JSON, `@file`, a file path, or `-` for stdin. Check command help for the exact accepted forms.

## Knowledge Bases

Use `ae-cli kb candidate changes --name <name> --candidate <id>` to review changed sources, Wiki and Index before approving a company compilation. See [Publication previews](skills/ae-kb/references/publication.md) for entry details and bounded text diffs.
For large approval previews, use `kb candidate changes --group wiki --search payment --offset 0 --limit 50`. The first successful compilation publishes automatically; later company KB updates require approval.

Manage the server-side knowledge-base lifecycle:

```bash
ae-cli kb +new --scope company --name engineering-handbook --description "Team docs"
ae-cli kb +import --file ./knowledge-base.zip --name "Imported handbook"
ae-cli kb +import-status --request-id <requestId>
ae-cli kb +add --name engineering-handbook --scope company --files '["./docs/guide.md","https://example.com/page"]'
ae-cli kb +list-sources --name engineering-handbook --scope company
ae-cli kb +rm-source --name engineering-handbook --scope company --id <source-id>
# Legacy compatibility when a source ID is unavailable:
ae-cli kb +rm-source --name engineering-handbook --scope company --display-name kb-1780046712-guide.md
ae-cli kb +schema --name engineering-handbook --scope company --model <model-ref>
ae-cli kb +compile --name engineering-handbook --scope company --model <model-ref>
ae-cli kb +status --name engineering-handbook --scope company
ae-cli kb +status --name engineering-handbook --scope company --run-id <compile-run-id>
ae-cli kb +ask -q "How is the sandbox configured?"
# Submit only, poll later:
ae-cli kb +ask -q "Another question" --no-wait
ae-cli kb +ask-status --execution-id <id>
```

`kb +list-sources` returns stable source `id` values. Copy the exact `id` into `kb +rm-source`; do not guess it from a filename or URL. The `--display-name` selector remains available only for legacy compatibility when an ID is unavailable.

Name-based management commands accept optional `--scope personal|company`; omit it to keep the legacy personal-to-company lookup. For Schema and Compile, prefer the model record `id` from `ae-cli agent +list-models`; historical `modelId` and `modelId::scope` remain compatible, while `displayName` is not a stable reference.

With a supporting Host, use `kb +schema --content-language ko` to select the content language. Add `--rewrite-language` to change the language while retaining the existing guidelines. Use `kb +compile --content-language ko` to check the working language before compiling.

`kb +import` accepts a compiled Markdown ZIP up to 50 MB with root `index.md` and `wiki/**/*.md` pages. It returns `{requestId, status: "queued"}` immediately; use `ae-cli kb +import-status --request-id <requestId>` to read `queued`, `running`, `succeeded`, or `failed`. A succeeded personal read-only snapshot supports list, Index/Wiki, grep/read, Ask, and delete operations; source, Schema, usage, compile, member/settings, ownership transfer, and company publication are unavailable.

External Agents can use deterministic retrieval without a server-side LLM:

```bash
ae-cli kb +list
ae-cli kb +index --sources '[{"scope":"company","name":"engineering-handbook"}]'
ae-cli kb +grep -q "sandbox config" --sources '[{"scope":"company","name":"engineering-handbook"}]' --paths '["wiki/sandbox.md"]'
ae-cli kb +read --source '{"scope":"company","name":"engineering-handbook"}' --path "wiki/sandbox.md" --limit 2000 --expand block
```

## Agent and System Administration

The `agent` domain manages user-visible Agent resources:

```bash
ae-cli agent +list-agents
ae-cli agent +list-models
ae-cli agent +list-mcps
ae-cli agent +list-skills
ae-cli automation list
ae-cli agent +list-attachments
ae-cli agent approval-type list
ae-cli agent approval-request list --status pending
ae-cli agent approval-task list --status pending
ae-cli agent approval-effect list --status manual_required
```

Generic approval commands use versioned CLI-token REST under the Agent application's `/agent` base path. Use `approval-type get` before submitting type-specific snake_case payloads. Effect retry is a `high-risk-write` and requires an auditable reason plus explicit `--yes`. Write-command `--dry-run` output is a local request preview only; it does not verify server permissions, current state, or future conditional routing.

The `system` domain calls administrative `/api/admin/**` and versioned channel `/api/cli/channel/v1/**` endpoints and requires a `root` or `agent_admin` role:

```bash
ae-cli system +list-members --status enabled
ae-cli system +list-sandboxes
ae-cli system +get-sandbox-config
ae-cli system +get-usage-summary --days 30 --refresh true
ae-cli system +export-usage --start-date 2026-07-01 --end-date 2026-07-31 --group-by user --output ./system-usage.csv
ae-cli system +list-quota-rules
ae-cli system +list-channels
ae-cli system channel routing get --endpoint-id <endpoint-id>
ae-cli --dry-run system +bind-feishu-users --channel-id <channel-id> --endpoint-id <endpoint-id> --bindings @bindings.json
ae-cli system +list-sandbox-tools
```

The system domain now exposes 71 commands across members, sandboxes, shared sandbox tools, models and pricing, usage drill-down/CSV export, cost controls, quotas, and channels. Channel management covers nine channel types, endpoint routing, WhatsApp Web QR linking, and 1-100 item Feishu binding batches with per-item results and optional default/per-user Agent assignment. CSV exports stream to a required local path, never overwrite an existing file, and remove partial files on failure.

Authorization and company/resource ownership are always enforced by the server. A missing CLI command is not an access-control boundary: an Agent with Bash/network access can still construct HTTP requests. Do not retry or bypass a permission error, do not use excluded internal member-delete or sandbox-orchestration routes, and obtain explicit user confirmation before every administrative write. Skill instructions, dry-run, and the CLI confirmation prompt are safeguards against mistakes, not substitutes for server authorization; `--yes` bypasses that prompt.

## Agent Skills

### Build a page with your own Agent

Sign in to the target AE host and install the published `ae-analysis` and `ae-page-builder` Skills in your client. Ask for a read-only answer, or explicitly ask for a page. Warehouse reads return verifiable sources. A saved page opens in the browser, and a versioned edit can target the page or card selected there. Direct public research runs immediately in the signed-in client. For optional corroboration, the client asks once with its native choice. The Agent prepares same-topic queries and cites verified bodies. See the [page workflow](skills/ae-page-builder/SKILL.md).

For this task-based public research flow, deploy the matching AE host and CLI package, then run `ae-cli update --host <AE_HOST>` to synchronize the CLI and its `ae-analysis` 4.2.69 and `ae-page-builder` 2.0.10 Skills. Update pinned scripts to use parent task IDs and child query IDs. A version mismatch stops the task. To roll back, restore the previous host, CLI and both Skills together.

The npm package includes the same `skills/` directory used by the public repository:

| Skill | Scope |
|---|---|
| `ae-capability` | Capability discovery and generic invocation |
| `ae-analysis`, `ae-analysis-global` | Analysis, audience, metadata, governance, and multi-cluster workflows |
| `ae-metadata` | Capability-backed metadata data-table operations |
| `ae-engage` | Engage operations and workflow guidance |
| `ae-dataops` | Data warehouse, flow, IDE, integration, and operations |
| `ae-community` | Community analysis and reporting |
| `ae-data-integration` | Local CSV/JSON/Excel inspection, mapping, conversion, upload, and reusable handoff |
| `ae-kb`, `ae-kb-discovery` | Knowledge-base lifecycle, Q&A, deterministic retrieval, and read-only knowledge-base discovery |
| `ae-workspace` | AgentSpace context, standalone interactive pages, profiles, capabilities, members, activities, and lifecycle |
| `ae-things`, `ae-things-progress`, `ae-things-review` | Workspace issues, progress digests, and review summaries |
| `ae-automation` | Scheduled, manual, and webhook automations, event receipts, runs, and results |
| `ae-agent`, `ae-system`, `ae-team` | Agent resources, AgentSpace memory, administration, and TeamRun workflows |
| `ae-generate-tracking-plan`, `ae-generate-tracking-code` | Tracking-plan and tracking-code generation |
| `ae-data-integration-helper` | SDK and LogBus2 integration guidance |

Reinstall all public Skills with:

```bash
ae-cli install
```

## Development

```bash
git clone https://github.com/ThinkingAIAgenticEngine/ae-cli.git
cd ae-cli
npm install
npm run build
node dist/index.js --help
```

Run from source during development:

```bash
npm run dev -- --help
```

Core structure:

```text
src/
├── core/          # auth, config, clients, compatibility, version sync
├── framework/     # command registration, lifecycle, output, errors
└── commands/      # business domains and CLI utilities
skills/            # Agent Skills shipped with the npm package
self-check/        # release and documentation consistency checks
test/, tests/      # command, contract, and regression tests
```

Useful verification commands:

```bash
npm run build
npm test
npm run qa-changed
npm run self-check
npm run check:release
npm run verify:experiment-tools
npm run verify:readme
npm run verify:auth-credentials
npm run verify:update-check
npm run verify:version-sync
npm run verify:install
```

## Changelog

- [English changelog](./CHANGELOG.md)
- [中文更新日志](./CHANGELOG.zh-CN.md)

## License

MIT


Use `ae-cli agent a2a +card --url <A2A-link>` to discover authorized workspaces and models, then pass `--space-id <id>` and `--model <id>` to `agent a2a +send`. Use `agent a2a list`, `cancel`, and `delete-context` to manage tasks and conversations. See the [A2A command reference](skills/ae-agent/references/a2a.md).

### Workspace view and page files

`ae-cli workspace view validate --ui @view.json` validates A2UI v3 locally without a workspace or network. Use `workspace page publish-reference` to publish the existing page ID with explicit reference-sharing consent, and `workspace page export-snapshot` to export a frozen raw JSON file without changing the page. See `skills/ae-page-builder/references/pages-and-datasources.md`.

Ask the Agent in Space Portal to update a saved workspace page from an authorized source or refresh it on a schedule. Use `workspace page read-evidence` for single-pass verified reads, `workspace page datasource-bind|datasource-unbind|datasource-run` for keyed page sources, and `workspace page schedule-get|schedule-set` (or `workspace portal schedule-get|schedule-set`) for refresh schedules; see [pages and datasources](skills/ae-page-builder/references/pages-and-datasources.md) for datasource contracts, sharing consent, and platform time zones.

Use `workspace asset list` to find CSV or Excel files in a workspace and `workspace asset upload --file <path>` to upload an original file. Label the rows covered by any sample. A sample cannot establish full totals. If file size or processing limits prevent complete analysis, consider a managed import before querying the full dataset.

Use `workspace page data` for read-only runtime values, `workspace meta list|get|upsert` for logical table schemas, and `workspace record list|create|update|act|export-confirmed` (with explicit `--scene-id` and `--table-name`) for record transitions and confirmed result packages.

Workspace owners and admins (and personal space owners) can manage script secrets with `workspace secret set|list|delete`. Pipe the value to stdin when setting a secret.
