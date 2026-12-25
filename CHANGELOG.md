### 6.1.59
**Date:** 2026-12-25

**Changes:**

* Use `additionalTargets` to filter multiple columns across portal page datasets with one local control. Within a dataset, a row matches if any target column matches. Only loaded rows are filtered. Use a separate control for remote query parameters.
* Offline page validation now accepts up to 10,000 rows per dataset and 10 MiB of JSON per view by default. Each select control still supports up to 1,000 distinct options across its target columns.

### 6.1.58
**Date:** 2026-12-24

**Changes:**

* Fixed an issue that prevented you from creating or updating a portal page when a donut chart used custom labels (`donutLabel`). Charts without custom labels keep their default settings.

### 6.1.57
**Date:** 2026-12-24

**Changes:**

* On supported hosts, use `analysis ad-integration` to export and import ad integration plans in batches, backfill a date range, and check execution results. Imported plans start disabled. Review their settings and complete authorization in the target project.
* Use `analysis dashboard-layout` to inspect an entire dashboard and preview or save card moves and size changes in batches. Append, replace, or clear tags on project date markers.
* Administrators with Manage External Access permission can check a member's CLI token status. Only `--output` saves an active credential to a new private file.
* `kb +compile` now uses the model provided by the current conversation or automation unless you specify `--model`. It falls back to the server default when neither is available.
* Analysis guidance now distinguishes accounts from devices when counting users and checks for server-specific IDs. When the project knowledge base marks a metric as untracked, the agent consults another source only if explicitly directed there.
* Tracking plans can cover multiple code directories and distinguish client and server events. Tracking migration now recognizes and converts GrowingIO calls.
* Asynchronous exports now wait for both the task and the file to be ready before downloading. You can omit the database name when listing AppsFlyer apps.
* Workspace items previously called Things now appear as Threads. Existing `things` commands still work.

#### 6.1-only

* Manage Feature targeting rules, set a sample size to end an experiment, and start or stop a one-time test with live traffic. The CLI checks the experiment status after stopping the test.
* Preview metric changes to submitted experiments with `--dry-run` and confirm with `--yes`. On the first submission of an external experiment, group allocations must be positive integers that total 100.
* Engage now checks client content formats and activity topic audience exclusions before saving.
* Fix asynchronous exports and missing root help entries when commands load on demand.

### 6.1.56
**Date:** 2026-12-21

**Changes:**

* Fix a startup issue that could prevent the packaged CLI from checking the version required by the connected environment.
* On supported hosts, `workspace page create` now runs declared queries, binds data sources and saves the page in one request. Use `workspace page patch` to update individual controls, datasets or page elements. Offline validation now gives more specific errors for invalid dataset definitions.
* **Check your scripts before upgrading.** `workspace page check-evidence` has been removed. Use `workspace view validate --ui @page.json` to check the structure locally. It does not check permissions. For an existing page, use `workspace page get` to check access and read the current version.
* `workspace page context` no longer returns `targetKey` or `sessionAvailable`. Remove `--target-key` from `update`, `patch-card` and `datasource-*` calls. Verify the page and pass `--page-id` and `--version`. If your scripts still need the old interfaces, pin the CLI to `6.1.55` on a compatible host until migration is complete.

### 6.1.55
**Date:** 2026-12-17

**Changes:**

* Remove `--thing-id` from scripts that call `automation create` or `automation update`, and remove `--clear-thing` from updates. These flags are no longer accepted. Use `things conversation bind` or `unbind` for the current conversation only. This does not link a Thing to the automation itself.
* Use `things run binding` in supported sandboxes to check the current run's Thing. Switching or clearing a conversation link leaves the current snapshot intact. The next run uses the new link.

#### 6.1-only

* `workspace page create` no longer accepts `--page-key`. Each invocation creates a new page. If a response is lost, check `workspace page list` before retrying. Update an existing page by its `pageId`.
* The `workspace web` commands and `kind: web` data source have been removed. Use your agent's web tools and include the findings and sources directly in the page.
* Improve streaming page creation and offline validation, including checks for conflicting form and ledger settings.
* For scripts that depend on the removed interfaces, pin the public CLI to `6.1.52` until you have migrated and tested them.

### 6.1.52
**Date:** 2026-12-17

**Changes:**

* On supported AE hosts, preview and confirm a copy of selected resources from a personal workspace to a shared workspace. Track progress and retry failed items. Users with the required permissions and available quota can also create shared workspaces.
* Link a single-agent automation to a Thing, change the linked Thing, or unlink it.
* On supported AE hosts, authorized administrators can view, preview, and confirm changes to the company IP allowlist for CLI and MCP access.
* Device login tries the new authentication API first and supports older hosts. Login and status checks distinguish expired credentials from unavailable validation services and keep existing credentials when validation is unavailable.
* In a flow preview, set `estimateAudiences: true` to estimate custom audiences for scheduled triggers. Get clearer guidance on real-time audiences and time control nodes.
* Improve context handling and error messages for analysis and knowledge base requests.

#### 6.1-only

* Use the new `ae-page-builder` Skill to create and edit A2UI v3 workspace pages, validate them offline, build dashboards in stages, and refresh page data.
* Projects and local data imports support fractional-hour time zones. IANA time zone conversions use the offset in effect when each event occurred.
* Get clearer guidance on experiment client parameters, Feature enum values, approvals, and report interpretation.
* On supported AE hosts, configure Infobip SMS channels, send test messages, and manage opt-outs and SMS tasks. Test marketing emails can use temporary unsubscribe links.
* New client experiment tasks default to assignment by client user ID. When editing a task without specifying an assignment entity, the CLI reads the original task and keeps the saved value.

### 6.1.51
**Date:** 2026-12-11

**Changes:**

* Prepare a Demo and return its initial analysis from one backend capability on supported AE hosts. On older hosts, onboarding can still prepare the Demo and load the overview through the existing capabilities.
* Improve how onboarding resumes an experiment and verifies its results against the replay.

### 6.1.50
**Date:** 2026-12-10

**Changes:**

* Export members from multiple user tags in one ZIP. Each tag gets a CSV or JSONL file and can have its own filter on supported AE hosts. Single-tag downloads still use gzip.
* Keep your own Skills when installing or updating with `--skip-skills`. Use `--with-skills` to restore management of the bundled Skills.
* Preview and confirm changes to a project's cross-source mapping switch on supported AE hosts.
* Preview recipients and remind multiple eligible workspace collaborators about a Thing in one request.
* Report which business semantics shaped an answered analysis question on supported AE hosts. The report is scoped to the question and can be previewed.
* Improve knowledge base guidance for bounded reads, truncated results, and conflicting evidence.

#### 6.1-only

* Test traditional In-app messages on registered Debug devices, track popup delivery, and use Liquid image-and-text template examples on supported AE hosts.
* Configure AWS SES channels for marketing or transactional email. Draft marketing emails for tasks and flows with reusable HTML and unsubscribe support.
* Use the Engage guides for task experiments and flow-canvas splits, with separate guidance for Atlas A/B experiments.

### 6.1.49
**Date:** 2026-12-03

**Changes:**

* Local onboarding can prepare the selected Demo and return its initial analysis in one command. After sign-in, the guide reuses the onboarding progress already returned by the CLI.
* The Demo overview shows the project expiration time when AE provides it. Web onboarding refreshes the initial analysis links and choices in one call.
* Demo experiment results are verified against recorded replay events. The guide can show verified results while the platform report is still processing and offers the existing next steps after the summary.

### 6.1.48
**Date:** 2026-12-03

**Changes:**

* Create Webhook-triggered automations and manage queue policy, HMAC, and IP allowlists. Submit events and track their receipts and runs on supported hosts.
* Manage external access, CLI access policies and query quotas, OpenAPI scopes, and token issuance or expiry. High-risk changes support a dry run and require confirmation.
* Cancel up to 100 eligible query-monitor tasks in one confirmed request. Dashboard exports can reuse a complete, valid cache when requested and run a fresh export when the cache is unavailable or unsuitable.
* Test an unreleased DataOps workflow or a single DEV node, inspect results and logs, and manage table resource groups and access grants for spaces and analytics projects.
* Start, inspect, and end client-triggered push tests for registered SDK Debug devices on supported AE hosts.
* Sign in again after moving to a new machine. Successful reauthorization backs up unreadable credentials for the selected host. Adding an account still requires readable credentials.
* Fix CLI version checks across Node runtimes and prevent updates from using expired, invalid, or future-dated version caches.

#### 6.1-only

* The bundled HearI CLI uses the dedicated research HTTP interface and adds read-only research queries while retaining AE sign-in reuse. HearI requires Node.js 22 or newer.

### 6.1.47
**Date:** 2026-12-01

**Changes:**

* Official website registration links opened by the CLI include referral attribution for recognized AI tools, including Doubao Work, WorkBuddy, and Qianwen Work.

### 6.1.46
**Date:** 2026-11-29

**Changes:**

* After completing the onboarding demo for the US market, open the product introduction video from the closing message alongside the product website and contact links.

### 6.1.45
**Date:** 2026-11-27

**Changes:**

* After installing, follow guidance to create an AE account or sign in to your existing AE environment. The US onboarding flow uses English and displays amounts in US dollars.
* Invite teammates by email from onboarding on AE deployments that support member invitations.
* Review the sample data and A/B experiment plan during onboarding. The US product introduction includes a link to the product video.

### 6.1.44
**Date:** 2026-11-27

**Changes:**

* Use English descriptions for seven bundled Skills while retaining the existing routing scope and workflows.

### 6.1.43
**Date:** 2026-11-26

**Changes:**

* Batch-issue OpenAPI tokens and query your personal tokens.
* Use project-specific business semantics and search the project's semantic knowledge base during analysis. Reuse asset packages and archived source documents when setting up project semantics.
* Drill down into user behavior sequences by account ID, and update AI semantic presentation settings for standard report models.
* Create, update, and inspect Python nodes in DataOps workflows, and discover available Python environments. SQL nodes support OUT parameters, and SQL task details can be queried.
* Look up a knowledge base index by name. The knowledge base guidance also explains how to investigate abnormal build states.
* Configure structured refresh schedules for tags and cohorts while retaining support for legacy Cron parameters. Future dates for user tags are validated in the project's time zone.

#### 6.1-only

* Access HearI user research with your current AE sign-in. The ticket exchange validates the target AE environment.
* Enable value pinning for an experiment Feature and reset pinned values.
* Choose an AE account after a fresh install. Onboarding reports progress while sample data and experiments are being prepared.
* Device authorization can recover when older clusters return HTTP 401.

### 6.1.40
**Date:** 2026-11-19

**Changes:**

* With the appropriate permissions, you can convert a personal Team to a company Team or copy a company Team you can access into your personal space. Use `--dry-run` to preview either operation. A personal copy includes the current workflow. Automation schedules, run history, and notification destinations are handled separately.
* Use `--effort` to set reasoning depth when creating or updating an automation for a single Agent. Team automations use the Team's settings, and the result reports when it ignores a supplied reasoning depth. When you create multiple automations in a conversation, the assistant previews each one and asks you to confirm it.
* Engage common metrics support calendar days, weeks, and months. Set the start of the period with `--time-cycle-def`. This feature requires server support for calendar periods.
* On supported servers, use `kb +schema --content-language` to select a knowledge base's content language. Add `--rewrite-language` to rewrite the existing compilation rules in that language while preserving the rules. Use `kb +compile --content-language` to check the rules' language before compiling.
* The `kb +grep` help and assistant guidance clarify the search scope. Select pages or subdirectories under `wiki/` from the knowledge base navigation.
* The Tracking Matrix Skill is distributed through AE system Skills. If you install only the local CLI and want to use this workflow, configure `ae-tracking-matrix` in your assistant.

#### 6.1-only

* The A/B Experiment Skill guidance now specifies a range of 1 to 365 days for experiments with a day-based duration.

### 6.1.38
**Date:** 2026-11-19

**Changes:**

* AE CLI onboarding now supports signing in through the ThinkingAI website in China. When you ask for onboarding in a Chinese locale, the CLI defaults to the China region. You can also select it with `--region cn`.

### 6.1.37
**Date:** 2026-11-18

**Changes:**

* When you use the public guide to install AE CLI, your AI assistant verifies the CLI and matching Skills, then offers to get started, sign in to an existing account, or continue later.
* Users in Japan, South Korea, and the United States can sign in to AE CLI through their local ThinkingAI website and continue onboarding in their current AI tool.
* Onboarding includes the Star Island game and Season Pass samples. Explore purchase conversion, find growth opportunities, and try the full A/B experiment workflow from planning to reviewing results.
* During onboarding, connect your own project using an SDK, then open the real-time data page to verify that events are arriving.

### 6.1.33
**Date:** 2026-11-12

**Changes:**

#### Agents and knowledge bases

* Use `agent a2a` to submit tasks through an Agent link or the default Agent, retrieve results, and list tasks. You can also cancel tasks or delete a conversation context. Select a workspace and model when the target Agent supports these options.
* Preview company knowledge-base versions pending approval, and use `kb +ask --read-context` to ask questions against the published version and the pending version so you can compare answers before publishing.

#### Analysis and asset governance

* Save personal analysis preferences across projects, including a default project and reusable metric definitions. The assistant loads global preferences at the start of a new analysis and loads project preferences after selecting a project.
* When recommending Bad Cases, the analysis assistant checks whether missing, misunderstood, or inconsistently applied business definitions caused the answer defect. It identifies the definition to clarify and gives a testable improvement criterion.
* Asset certification and revocation affect only the selected assets. On upgraded servers, certification changes to other assets do not block the update, and repeated operations do not inflate change counts. Existing scripts can remove the deprecated `--expected-snapshot-hash` option.
* On upgraded servers, selecting a company administrator as project owner places the project under company administrator management and preserves the administrator's existing permissions.
* When the analysis assistant saves query results as JSON, it keeps terminal diagnostics separate so the result file stays parseable.

#### 6.1-only

* Use `experiment traffic-domain` to list, create, update, and delete traffic domains, set their allocation quotas, and assign a traffic domain to a traffic layer or mutually exclusive experiment.
* On upgraded servers, external experiments can be submitted directly. Feature experiments require approval only when the project has configured approvers. Existing pending reviews remain in place. Viewing or editing the approver list requires the corresponding experiment settings permission.
* The metric configuration guide covers event, formula, retention, and funnel definitions. When creating unique-user, event-count, or active-day metrics, the CLI defaults an omitted purpose and display format to confidence statistics and integer, respectively. Explicit values take precedence.

### 6.1.32
**Date:** 2026-11-05

**Changes:**

#### Installation and usage

* Automatically synchronize matching Skills when a normal command refresh detects changed business availability, or run `ae-cli config refresh` immediately. Environment switches process only affected Skills and show shorter terminal summaries.
* Remove CLI-installed Skills and legacy client links when their business is explicitly disabled, including edited and older copies. Base and analysis Skills remain available, and unrecognized copies are preserved. Start a new Agent session after synchronization.
* Require confirmation for high-impact permission, membership, asset handover, sign-in configuration and query cancellation operations. Authorized non-interactive scripts must explicitly pass global `--yes`.

#### AI Monitor

* Add `ae-cli ai-monitor` and standalone `ai-monitor` entrypoints to list, count and inspect Traces and conversations by platform and environment, with status, user-cancellation and quality-tag filters.
* Read Bad Traces, overviews, Agent/Tool/Model/Skill metrics, costs, security findings and existing diagnosis and investigation reports, and export Trace or conversation ZIPs. These read-only features require the Agent component and `root` or `monitor_admin` permissions in the current company.

#### Analysis and knowledge bases

* Add `analysis bad-case` to discover and save problem cases, deduplicate them against the current batch and history, review them and submit them to the page. Approval synchronizes cases to the project's bound AE evaluation dataset; revocation removes them, and failed synchronization can be retried.
* Restore readable shared assets in dashboard and report lists. Use `--manageable-only` when selecting targets for editing or management.
* Enable optional historical tag backups during scheduled refreshes and query selectable dates with `--include-history-dates true`. Clarify historical-tag references in analysis and virtual properties, and verify the account, user or other analysis subject before creating SQL tags.
* Fix explicit clearing of event, property and metric remarks, missing server notices in some preflight and export results, and waits that did not exit after timeout or cancellation.
* Preserve the dashboard report export compatibility flag `--use-cache true|false`. Export always bypasses the cache, so the flag does not affect export execution; ordinary query caching is unchanged.
* Collect only business answer text for analysis scenarios and answer revisions, excluding client memory citations, rendering directives and local file paths. Filtering historical answers requires server support.
* Add `kb +status --run-id` to follow the exact compile task and any required human action, avoiding confusion between readable older content and a successful new compile. Clarify asset definitions, applicability and evidence limitations in project knowledge bases.

#### Tracking, evaluation and automations

* Add a tracking matrix assistant for requirements-to-tracking suggestions, plan generation and review, incremental improvement, SDK integration questions and data acceptance. Review the plan before choosing synchronization to Tracking Management or Excel delivery.
* Add read-only user ID binding and fragmentation diagnosis using user profiles and bounded behavior sequences to verify Account ID/Distinct ID relationships and provide evidence and prevention guidance.
* Fix writes during `--dry-run` for `tracking plan upload` and `tracking plan delete`. These commands do not support `--validate`; use `--dry-run` to preview them.
* Distinguish undetected evaluation endpoints, insufficient permissions, missing credentials and temporary unavailability, with corresponding guidance. Reconcile uncertain request results before resubmitting.
* Clarify platform automation creation: read back the saved space and configuration before reporting success, so a temporary session plan is not reported as a platform task.

#### 6.1-only

* Add experiment approvals and approver management: view, submit, approve, reject and withdraw approvals, and maintain a separate experiment approver list per project. Requires matching server capabilities.
* Clarify experiment submission and configuration changes by checking approval results separately from actual runtime state, so submission success is not mistaken for a started experiment or an effective configuration. Preserve the submission workflow for older servers.
* Add `--clear-end-time true` to explicitly remove an external experiment's deadline. This requires an upgraded server, and changes to submitted experiments follow the approval workflow. On newer servers, omitting `--end-time` during an update preserves the saved deadline; explicitly resend the original deadline when preservation is required across server versions.
* Add day-based path-analysis session intervals from 1 to 180 days and expand the supported second, minute and hour ranges. Intervals must be positive integers.

### 6.1.30
**Date:** 2026-10-30

**Changes:**

* Improve knowledge-base retrieval within a session by using the knowledge-base references supplied by the current session directly, avoiding redundant discovery. Report evidence gaps without automatically expanding beyond the referenced sources.
* Search relevant preferred knowledge bases first, discovering other accessible sources only when the candidates are unrelated or their evidence is insufficient. Retrieve from at most three newly discovered knowledge bases per task.
* Fix decimal and scientific-notation number parsing in JSON requests while preserving exact transmission of long integer IDs.

### 6.1.29
**Date:** 2026-10-29

**Changes:**

#### Installation & Upgrades

* Show local CLI commands and synchronize bundled Skills according to the businesses enabled in the active environment while preserving user modifications. Run `ae-cli config refresh` after enabling a business and start a new Agent session after synchronization. Built-in sandboxes retain the complete capabilities.
* After automatically switching the public package to the environment-required version, execute the original command once and return its result directly. Existing scripts must remove unconditional retries after successful synchronization and retry only when `AE_CLI_VERSION_SYNCED` explicitly reports that the command was not executed.

#### Analysis & Asset Recommendations

* Add `analysis scenario list` and `analysis scenario get` to inspect collected analysis questions and answers, answer duration, and linked command execution details, with AI-assisted deduplication and review of errors and omissions. Project configuration permission is required.
* Organize asset recommendations by business domain and subtopic with concise calculation definitions and risk explanations. Select manual recommendation candidates by their current uncertified status; earlier recommendations or rejections no longer automatically exclude them.
* Track asset recommendations from export through review submission, prevent competing runs in the same project, and record workflow outcomes.

#### Knowledge Base

* Add publication-status and candidate-version management. The first successful compilation publishes automatically; subsequent company knowledge-base updates require approval, with filtering and pagination for source and page changes before review.
* Pin a published version for consecutive searches and revisit the original version cited by an Ask answer. Resource-package exports can select working content or a published version.
* Resolve and reuse the existing project-semantic knowledge base by project, stopping explicitly on conflicting targets, disabled knowledge bases, or insufficient permissions to avoid creating a replacement by mistake.

#### Community Analysis

* Add community-space and data-source discovery and expand guidance for custom metrics, filters, source-content drilldown, comments, hot topics, livestreams, and risk-content queries.
* Add `community evidence fetch` to retrieve the original content of up to 20 posts or videos per batch, with deduplication, text-length limits, and per-item failure details.

#### Data Integration & Processing

* Support local Parquet input while preserving long integer identifiers, decimals, nested fields, and time semantics. The integration assistant first confirms the output directory and whether delivery uses direct upload or LogBus2 files.
* Expand `metadata data-table get` guidance for reading saved SQL, parameters, update policies, and schedules, with available fields determined by server support.

#### 6.1-only

* Configure scheduled starts and fixed end times for Feature experiments with `--start-time` and `--fixed-end-time`. After saving, submit the experiment to the pending state; the server checks start conditions every half hour.
* Improve guidance for resuming paused experiments while preserving the original start and end times and checking the actual state after resuming.
* Preserve specific fields and correction hints when experiment time validation fails, helping identify missing end times or end times that are not later than the start time.

### 6.1.28
**Date:** 2026-10-22

**Changes:**

#### Evaluation and resource migration

* Add `ae-cli evaluation` to manage datasets, evaluators, agents under test, and models, and to run and schedule evaluations, inspect traces, and export results.
* Evaluation uses the current AE Host. Replace independent `--endpoint` / `AE_EVAL_BASE_URL` settings with `--host`. Canceling evaluations and enabling or disabling evaluation credentials require confirmation, with stronger protection for sensitive inputs and error information.
* Import and export resource packages containing Agents, Teams, Skills, MCP configurations, and knowledge bases across environments, with preflight checks and resumable transfers. Source and target application versions must match.

#### Analysis and knowledge bases

* Manage project member groups and their members.
* Resize and reposition report cards on analysis boards, using the latest layout version to protect concurrent changes.
* Clarify filter scopes for formula numerators, denominators, and saved metrics, and verify saved conditions before reuse.
* Preserve compound filters and the conditions and time ranges of individual formula metrics when generating project knowledge bases. Add topic evidence and pre-delivery review to asset recommendations.
* Add collection of analysis scenarios and follow-up feedback, disabled by default and uploaded only after explicit project opt-in.

#### Automations and Teams

* Schedule automations on multiple weekdays, multiple dates each month, or the last day of the month. Configure result notifications consistently for Agents and Teams and manage automations within the current workspace.
* Fix reconnection while waiting for Team run results, and fix results not being saved to the selected knowledge base.

#### Authentication and upgrades

* Use `--cli-token-file` to supply credentials for one invocation without changing stored login accounts.
* Restrict automatic version synchronization to standard release versions, preserving development and prerelease installations.

#### 6.1-only

* Use platform device authorization to sign in with `ae-cli auth login` even when the Agent component is not installed. Split authorization can resume using the returned instructions, while supported older servers remain compatible.

### 6.1.27
**Date:** 2026-10-19

**Changes:**

* Fix failures in Agent, workspace, automation, memory, and current-page commands when credential files are inaccessible in some sandbox environments.
* Fix environment detection when installing npm tools in Linux sandboxes, supporting both current and legacy sandbox runtimes.

### 6.1.26
**Date:** 2026-10-15

**Changes:**

#### Installation and usability

* Add `ae-cli install` to install the CLI and matching AI assistant Skills together, with Windows support and coordinated upgrades or version changes.
* Fix cases where AI assistants could not read authorized page information, improve installation failure messages, and protect sensitive login information.

#### Workspaces and collaboration

* Manage workspace materials, members, and the capabilities available to AI assistants, and find or restore archived conversations within a workspace.
* Manage memory by workspace with private drafts, shared review, automatic extraction, and history restoration; follow migration hints for selected legacy memory operations.
* Add task management for collaboration, progress records, linked conversations, delivery attachments, reviews, and periodic summaries.
* Manage scheduled tasks through `ae-cli automation`, including immediate execution, stop, retry, and results; replace legacy `agent` automation commands with this entry point.

#### Knowledge bases

* Add, read, and edit text materials directly, check web sources for updates, and view KB compilation time and usage.
* Read relevant pages already located for KB questions, reduce repeated searches, and check whether the material supports the answer.
* Organize project knowledge using adopted personal experience and initialize a knowledge base for new projects without business materials.
* Refresh changed project KB content while preserving manually added materials and reuse existing compilation rules to reduce repeated configuration.

#### Analysis

* Configure report chart types, combo charts, and result-table layouts, adjust dashboard-card display, and move dashboards in batches to other project spaces.
* Improve guidance for list-tag filters and funnel step names, and fix default description handling when creating reports.
* View currently executing queries filtered by project, space, and cluster, and search historical query logs by completion time.
* Submit personal analysis preferences for review and provide satisfaction feedback after analysis results are delivered.

### 6.1.25
**Date:** 2026-09-23

**Changes:**

#### Authentication & Runtime

* Add `auth set-token` with hidden input or stdin support for importing a CLI token copied from External Access Management; validate it against the target Host before writing and optionally retain other accounts on the same Host.
* Harden cross-runtime credential compatibility and secure storage by reconciling new and legacy credential files, protecting credentials that cannot be decrypted, and rolling back partial dual-file writes to avoid invalid imports or false logout states.
* Add `config show` to return the selected Host's compact effective configuration and knowledge-base routing mode; cache configuration per Host and account, and disable automatic knowledge-base routing when configuration is unavailable.

#### Agent & Asset Governance

* Add in-app notification commands for recipient discovery, send, list, detail, unread count, and mark-read, with idempotent retry, sensitive-content redaction, and permission boundaries.
* Add automated review and certification for governance-recommended assets, including expanded batch handling, manual review submission for failed assets, preserved parent-asset context and audit history, and CLI Agent handling of semantic duplicates.
* Forward and record CLI Agent context for Capability requests, and improve knowledge-base discovery, asset-search recall, and current-project memory routing.

#### Analysis

* Complete parameter, filter, time, grouping, and result-interpretation contracts for event, funnel, path, retention, revenue, ranking, interval, heat-map, tag, and related analysis models, including recursive validation and lossless round trips for compound filters.
* Fix report-filter writes, saved-formula round trips, description clearing, metric-versus-analysis-entity handling, invalid dashboard-export cache parameters, and metadata-export authentication scope.
* Complete wait and download flows for asynchronous asset-governance exports, and fix analysis validation, asset export, and temporary-file cleanup.

#### DataOps & Knowledge Base

* Add custom workflow-parameter management and fold task-parameter queries into workflow overviews; align table and view lifecycle, instance-monitoring, and status-filter guidance.
* Add single-field add, modify, and delete operations for data tables, plus table and view recycling, recycle-bin listing, and permanent deletion with semantic preview, explicit confirmation, and structured outcomes.
* Add the knowledge-base compilation-rule import lifecycle, including download, upload, validate, optimize, diff, apply, and abandon operations with revision, hash, asynchronous-task, and conflict protection.
* Guide project knowledge-base discovery from company configuration, consolidate project-semantic entry points, and fix the title and routing information required when consuming personal semantic preferences.

#### Skill Collaboration

* Add decentralized collaboration guidance, shared contracts, and independent distribution checks to ten system Skills, and enforce them in the release gate to prevent omissions or drift during synchronization.

#### 6.1-only

* Add the session analysis model with interval, start-event, start/end-event, and session-ID cutting, plus session or step views, metrics, groups, buckets, and session filters.
* Add `analysis drilldown-session-details run` to inspect individual sessions or steps behind a session-analysis result.
* Harden incremental refresh for project semantic knowledge bases by persisting semantic plans, fragment dependencies, and remote refresh baselines, updating only affected source files, preserving manual edits, and skipping compilation when content is unchanged.

### 6.1.24
**Date:** 2026-09-18

**Changes:**

* Generalize project names, events, properties, and business examples in analysis, data integration, and Engage Skills using generic examples or placeholders, and clarify that review explanations should reference actual events and properties from the current asset definition.
* Remove the fixed Feishu tracking-plan link from the tracking-code generation Skill and use a user-provided tracking-plan document as input instead.

### 6.1.23
**Date:** 2026-09-18

**Changes:**

* Clarify analysis-model Skill input constraints: construct parameters for the selected model and include time ranges and time granularity only when supported.
* Clarify the parameter nesting and historical-date query limitations of user-property analysis to avoid answering historical questions with current property statistics.
* Document the required event scope for path analysis, including the source event, and explain how to traverse nodes and links as two-dimensional arrays grouped by path level.

### 6.1.21
**Date:** 2026-09-17

**Changes:**

#### Analysis & Governance
* Rework `ae-analysis` execution and result recovery to consume valid results directly while preserving exit status, streamline command indexes and model references, strengthen metadata, saved-definition, and result-file reuse, and document natural day/week/month windows and formula-report writeback constraints.
* Add an Agent review and governance-recommendation CLI lifecycle covering batch lists, details, evidence, review, retry, recommendation export, and submission to pages, with recommendation batching, dashboard-space preservation, and project-semantic asset-package export.
* Support personal default dashboard filters and fix SQL report Selector runtime parameters, unified asset search, virtual-event snapshot dates, project member creation, and role-update contracts.

#### Tracking Migration & Data Integration
* Add the `ae-migrate-tracking-code` Skill for migrating Amplitude, Firebase/GA4, Mixpanel, and Sensors Data integrations to AE across Web, server, Android, iOS, React Native, `dataLayer`, and wrapper-based code, with dual-write isolation, common-property and identity mappings, consent switches, and confirmation before removing legacy code.
* Unify user-property code generation, add `user_append`, and preserve the correct direct handling of `user_append` and `user_unset` operations during generation and migration.
* Add ingestion workflows for Lark Base, Lark Sheets, and manually exported files, including snapshot, reuse, UE mapping, and upload guidance; Lark Base snapshots keep stable IDs in reserved `__record_id` and stop on business-field collisions instead of silently replacing the deduplication key.

#### Knowledge Base
* Support replacing and restoring knowledge-base file and ZIP sources while preserving directory structure and revision checks, and add Lark-source update detection for identifying remote document changes.

#### Page Context & Compatibility
* Add `context +current`, `ae-current-context`, and the page-context business Skill so Agents can read the current product-page context on demand, with release gates that keep internal page dictionaries out of public packages.
* Fix CLI ESM compatibility and dependency warnings to improve runtime stability for data-integration and XLSX processing paths.

#### 6.1-only
* Add `experiment external-experiment save-submit` for creating or updating and submitting an external experiment in one operation, with validation for experiment groups, exactly one control group, primary metrics, analysis bucket, and experiment times; updates to submitted experiments must preserve stable group IDs.

### 6.1.20
**Date:** 2026-09-10

**Changes:**

#### Agent & Authentication
* Add CLI-token Agent dependency preflight, same-company recipient discovery, immutable sharing, received/sent share lists, acceptance/rejection, and approval snapshot preview, including after rejection.
* Document company publication through the existing generic `agent.publish@1` approval workflow, with per-recipient failures, optimistic versions, idempotency, safe recovery, and local-only dry-run boundaries.
* Support securely storing and managing multiple accounts for one host, including add, list, switch, and targeted logout operations plus interactive switching through `ae-cli auth` or `auth use`; credentials remain CLI-token-only and compatible with legacy credential formats.
* Add `agent +get-agent-context` and the local Agent usage Skill to retrieve Agent configuration, dependencies, and explicitly requested MCP marketplace connection configuration visible to the current user; also fix standalone local Agent onboarding and dependency request routing.
* Add workspace selection to Agent automation create, list, and update operations, supporting explicit workspace targeting or inheritance from the current conversation to avoid using the wrong personal default workspace.

#### Knowledge Base
* Align knowledge-base External API scope targeting, target resolution, and error contracts, and support importing compiled read-only snapshots into company knowledge bases with import-status inspection.
* Support uploading a ZIP as an editable parent source while preserving its directory hierarchy, with directory listing, child-file reading, revision-checked updates, and recursive deletion.
* Add immutable publication-history inspection, source and directory snapshots, file download, version diffing, and idempotent high-risk asynchronous rollback with status inspection; rollback publishes a new current version while retaining history.
* Standardize page-level `results` from `kb +grep`, retrieval discipline, help text, and catalog-page handling; remove the `kb +ask` round-limit option, preserve typed Ask errors, and clarify publication state after source deletion.

#### Data Integration
* Allow uppercase event names consistently across data-integration plans, mapping, transformation, and Excel tracking-plan output.
* Add routing rules that hand dimension data to `ae-metadata`, and document extracting tracking requirements from XLSX and PPTX product-requirement documents.

#### Analysis
* Support auto-refresh configuration when creating or updating user tags, and let dashboard notes update only explicitly provided fields without overwriting unchanged content.
* Add an L3 discovery and invocation workflow for cross-source asset configuration, covering template download, workbook upload, business preview, import, run inspection, and partial-write evidence handling.
* Validate funnel step-filter property names and value types, document percentile contracts for metric-value tags, and strengthen analysis failure-evidence rules so process success, policy denial, and query failure are not mistaken for business success.

#### Compatibility
* Roll back `archiver` to a compatible release to restore ZIP packaging for data-integration handoffs and sandbox tool packages while retaining Node.js 20 compatibility.

### 6.1.19
**Date:** 2026-09-03

**Changes:**

#### Data Integration
* Strengthen local-file inspection and conversion across Excel date cells and 1904 date systems, uncached formulas, merged cells, hidden rows and columns, namespaced worksheets, title and summary rows, plus duplicate business-key, value-frequency, and numeric-distribution detection
* Tighten file-level data-quality grading, UE routing, source granularity, multi-source merging, and quarantined-row recovery rules to prevent cumulative snapshots, aggregate reports, or overlapping sources from being uploaded as ordinary events

#### Knowledge Base
* Add `kb +import` and `kb +import-status` for asynchronously importing compiled Markdown ZIPs as personal read-only knowledge-base snapshots that support querying, retrieval, and Q&A; schema generation also supports one-time custom instructions and explicit forced restarts
* Add `kb +list-sources` and stable source-ID deletion through `kb +rm-source --id`, avoiding guessed deletion targets derived from filenames or URLs

#### DataOps & Engage
* Add the complete DataOps backfill-job lifecycle for discovering eligible flows, creating and updating drafts, running jobs, reading details, searching, stopping, rerunning, and deleting jobs
* Validate channel and audience compatibility before saving Engage tasks: server-side channels accept only custom or existing clusters, while `client_push` accepts only custom or all-user audiences

#### System & Channels
* Expand `ae-cli system` from 59 to 71 commands with nine-type channel configuration, endpoint routing, WhatsApp Web QR lifecycle operations, Feishu user binding, and resilient 1-100 item batch assignment with per-user Agent overrides
* Add an `ae-system` channel-management workflow that separates channel and personnel confirmations, resolves Feishu identities through `lark-cli`, defaults to group-ready bindings, and records per-item retry evidence without automatic rollback

#### Analysis & Platform
* Extend user-tag semantic time ranges with today, current week/month/quarter/year, previous periods, and fixed-date-through-today or yesterday modes
* Make user-cluster updates high-risk writes and prevent them from changing cluster type or analysis entity; also validate project-timezone update payloads and clarify the shared edit permission used by metadata-creation capabilities
* Keep `auth status` compatible with older services that do not expose CLI-token validation while continuing to reject explicitly invalid or expired tokens
* Add an AI Agent CLI installation and upgrade guide, standardize the minimum Node.js version on 20, clean dependency deprecation warnings and stale build output, and remove the retired MCP integration Skill

#### 6.1-only: Experiment
* Harden semantic validation for experiment metrics and Flow A/B indicators: property comparisons use `metricDefinition.filters`; aggregation types, required properties, comparison operators, and values are validated; Flow A/B indicators use `eventDefinition` and cannot be mixed with the legacy `event` field

### 6.1.18
**Date:** 2026-08-27

**Changes:**

#### Data Integration
* Expand `data-integration handoff` into a reusable delivery package with frozen mappings, pipeline descriptors, shape checks, executable transform/upload stages, runbooks, and a shareable zip for processing future files with the same structure
* Harden local-data transformation with explicit AE system-field contracts, structured failure classification, quarantined-row salvage guidance, quote/UUID/IP handling, and working `flatten_rules` support for XLS and XLSX inputs

#### Analysis & Governance
* Add `analysis-governance asset-authentication` list, export, and update commands with server-side filtering, complete private JSONL exports, typed asset identities, snapshot conflict protection, and structured batch results
* Add the `personal-semantic-preference` domain for listing, reading, creating, updating, and deleting the authenticated user's project-scoped semantic preferences
* Expose normalized effective dashboard settings and saved default, business, space, and fixed-time filter configurations through dashboard get/update workflows
* Define deterministic analysis cache and metadata-discovery behavior: bypass cache only for explicit freshness needs, retry UI mismatches once without cache, cap online metadata misses, and reuse one complete local catalog snapshot

#### Knowledge Base & Engage
* Let `kb +url` rely on server-side Lark/Feishu URL detection and parsing, without requiring a client `--platform` flag; clarify that custom parse instructions are ignored for Lark/Feishu document URLs
* Harden Engage A/B task construction by keeping experiment group tuples aligned across experiment and channel content lists, requiring main-goal touch-cycle fields, and verifying persisted groups after save

#### Agent & CLI
* Harden Skill editing and version synchronization with actionable version-conflict recovery, customer-safe history-conflict errors, internal-only rescan guidance, and explicit public npm registry selection during version installation
* Preserve Host configuration on `auth logout`, and stop capability discovery from guessing unregistered domains or retrying empty catalogs without deployment or permission evidence
* Add `context +current` and the `ae-current-context` Skill for Run-bound, sandbox-authenticated, on-demand reading of generic product-page context without exposing context locators to the model

#### 6.1-only: Project Semantics & Atlas Experiment
* Add the `project-semantic` domain and `ae-project-semantic` Skill for governed asset-package export, evidence-scoped recommendation generation, deterministic candidate validation and submission, candidate activation, semantic lifecycle management, and release publishing
* Extend Atlas Experiment with Feature whitelist list/save/status/delete commands and full metric-binding replacement with guardrail roles; scope duplicate-ID validation to each whitelist bucket and hide the unsupported internal `observation` metric role

### 6.0.45
**Date:** 2026-08-21

**Changes:**

#### Knowledge Base
* Rework KB discovery around deterministic `+index` → `+grep` → `+read` navigation: add `+read --outline` and the `ae-kb-discovery` Skill, require explicit `--sources` / `--paths` scoping for `+grep`, validate `+list --build-status`, and retire `+query`
* Change `kb +ask` to submit-and-poll execution while preserving synchronous-by-default output; add `--no-wait` and `kb +ask-status` for long-running questions, and refine source, section-range, and page-window guidance

#### Data Integration
* Remove the 200 MB hard limit for non-XLS local files and raise the legacy XLS limit to 1 GB; add dry-run size/time estimates and non-blocking processing-time or memory-risk warnings before large-file inspection

### 6.0.44
**Date:** 2026-08-20

**Changes:**

#### Data Integration
* Add an end-to-end local-data workflow for inspecting, profiling, transforming, mapping, reusing, and uploading CSV, TSV, TXT, NDJSON, and Excel files, with encoding detection, nested-data flattening, type and time inference, conflict resolution, and tracking-plan handoff support

#### Analysis
* Add dashboard business-filter updates and project-space business-filter upserts, and include dashboard folders and sticky notes as analysis context
* Support property filters for metric-value and first/last-occurrence tags, and streamline Analysis Agent guidance to reduce redundant reads and ineffective executions

#### Agent & Security
* Enforce CLI access permissions, validate and automatically renew CLI tokens, and unify Agent command authentication and Host routing
* Add generic approval type, request, task, and Effect management commands, with stricter retry, isolation, and risk-control contracts
* Distinguish Agent sandbox requests from external CLI calls, improve KB authentication errors, and harden Agent command registry validation

#### DataOps
* Stream SQL query download results directly to local files for safer handling of large result sets

### 6.1.14
**Date:** 2026-08-13

**Changes:**

#### Engage
* Add inline query and asynchronous export commands for users behind task indicators, with identity-field validation, SQL compilation, artifact lifecycle support, and safeguards for deduplicated metrics
* Add asynchronous user-detail export for non-triggered tasks, including CSV/JSONL artifacts and the shared inspect, wait, download, and cancellation workflow

#### Analysis
* Add multi-keyword search to report, dashboard, BI panel, alert, SQL table, public-link, and project-space lists and report catalog exports
* Allow existing user tags and clusters to update their enabled auto-refresh Quartz cron without enabling auto refresh or triggering recomputation
* Tighten favorite, metric creation, virtual-property SQL update, and dimension-table binding contracts; clarify metric display names in analysis model guidance

### 6.1.13
**Date:** 2026-08-06

**Changes:**

#### Analysis
* Add unified metadata catalog list/resolution and split full-export commands for events, properties, metrics, tags, and clusters, with hardened cache/sync and async-export contracts
* Remove the Analysis MCP compatibility domain and the unauthenticated bare `api` command
* Align BI, member, event-detail, and entity-detail export contracts (jsonl/csv dual format, async full export); remove the generic sync-query `limit` parameter
* Unify analysis query preview and async-wait contracts; document path layer truncation, 120s default timeouts, virtual-node counting, continue-query evidence, and dashboard payload truncation
* Tighten AI analysis aggregation whitelist and Agent capability input / SQL guidance; align report resolutions, sub-property catalog, and Skill reference file coverage

#### Engage
* Add Engage query and export workflows for flow metrics/users/nodes, artifact download, and `request_id` query cancellation; align flow user-query contracts and camelCase field compatibility
* Add flow metric update; retire the task dedup user-detail export CLI
* Require `periodTimeSymbol` on event-triggered task A rules; clarify push-record query fields, task approval submit validation, config-item `show_time_zone`, and experiment-task `groupContentList` group binding

#### DataOps
* Add task-instance check nodes with CLI create and update support
* Support dry-run preview and confirmation when deleting workflow task nodes
* Task instance detail no longer returns disabled timeout configuration fields

#### Agent & Skills
* Remove preset MCP fallback from product Skills and add a release-gate check
* Complete additional `ae-cli system` coverage for usage CSV stream export, sandbox-tool lifecycle, models, and member statistics that landed after 6.0.40

#### 6.1-only: Atlas Experiment
* Clarify that adjacent `compound` groups with the same `relation` are flattened on Atlas experiment save/submit so generated cluster QP stays within backend layer limits; different relations are preserved
* Remove preset MCP / te-mcp fallback wording from experiment design and insight Skills

### 6.1.12
**Date:** 2026-07-31

**Changes:**

#### Agent & System Administration
* Expand `ae-cli system` from 39 to 59 commands, covering member statistics, sandbox configuration, model sync policy and pricing, usage tool-call/drill-down/export workflows, account balance and over-limit users, and the full shared sandbox-tool lifecycle
* Add cache refresh to the usage summary and stream CSV exports to exclusively created local files with structured metadata and partial-file cleanup
* Document the server-side authorization and tenant boundary, excluded system-to-system endpoints, and the fact that Skill rules, dry-run, absent commands, and `--yes` are not security controls

#### Engage
* Add closed semantic-definition validation across flow, task, strategy, preset-event, activity, and common-metric writes, including strict field, operator, aggregation, and embedded DTO checks
* Clarify per-event and behavior-sequence `time_range` requirements and filter-property contracts, including technical-name or structured field references, `array_row` object-group filters, and rejection of unsupported or unknown fields
* Add `engage-activity.activity-data.detail` guidance for delivery-trend queries, covering activity/topic/task selection, time grains, cancellation request IDs, and indicator semantics

#### 6.1-only: Atlas Experiment
* Add curated `experiment report summary`, `experiment report sample-size`, and `experiment report metric-trend` commands, and enumerate the supported `capability search --domain` values
* Harden experiment save and metric workflows with native camelCase DTO guidance, authoritative schema checks, verified metric IDs, `METRIC_NOT_FOUND` / `METRIC_IN_USE` handling, and clearer project-ID resolution

### 6.1.11
**Date:** 2026-07-30

**Changes:**

#### Agent & CLI
* Add the `memory` domain for user-memory lifecycle management, extraction and review, organization, default/context injection, and actual-use accounting
* Add Agent archived-conversation search and restore commands, and fix archived-time timezone display
* Add version-aware Skill add/edit/upload/synchronization workflows with stronger release validation
* Redesign Host/environment configuration with an interactive flow and trial guidance when no Host is configured

#### Analysis
* Expand project and system administration capabilities for project lifecycle, members and roles, MFA/authentication, mail and receiver configuration, monitoring and query tasks, and usage reporting

#### DataOps
* Add `+create_workflow_instance_check_task` and `+update_workflow_instance_check_task`, supporting multi-workflow checks combined by one-level AND/OR and DAY/HOUR/MINUTE check units; creation defaults to three checks at five-minute intervals
* Standardize dependencies and failure retries across SQL, integration, and workflow-instance-check tasks: use the `preTasks` array for multiple upstream tasks, preserve omitted update fields, clear dependencies with an empty array, and default creation retries to three attempts at five-minute intervals (`MINUTE`)

#### Engage
* Add activity topic/task payload validation and restore approval-submission workflows
* Remove obsolete `engage-setting query cluster-qp-skill`; build semantic audience, trigger, and completion definitions from Analysis models for Hermes compilation, including `targetDefinitionRequest` compilation before legacy Flow validation
* Clarify Webhook versus client channel parameters and document optional `relationProps` on task save

#### 6.1-only: Atlas Experiment
* Add `ae-experiment-design` and `ae-experiment-insight` Skills for experiment planning, SDK/exposure readiness, result analysis, and diagnostic playbooks
* Add experiment-save build-guide and validation commands, and tighten metric-property and integer allocation contracts, including a required allocation total of 100

### 6.1.10
**Date:** 2026-07-30

**Changes:**

#### Tracking
* Add local Debug device management and received-data inspection commands, and update tracking-code guidance with an end-to-end CLI verification workflow
* Add tracking-plan display-name synchronization so event and property names can be updated from the generated tracking plan

#### CLI / Agent
* Switch Skills release synchronization to the centralized system service, with updated packaging scripts and regression coverage

### 6.1.9
**Date:** 2026-07-28

**Changes:**

#### CLI / Agent
* Add automatic host-bound CLI and Skills synchronization for public releases, including exact-version upgrade/downgrade, install locking and rate limits, local npm Skills first, GitHub fallback, and partial-failure recovery
* Extend `ae-cli update` with host/target selection, dry-run plans, and structured `AE_CLI_VERSION_SYNCED` retry semantics
* Add `--reuse-conversation` to Agent automation create/update so scheduled runs can continue in one visible conversation, with compatibility fallback coverage

#### Tracking & documentation
* Fix tracking-code generation Wiki references to use `~/.ae-cli/wiki/raw` and `~/.ae-cli/wiki/synthesis`
* Refresh bilingual internal/public README documentation and add a Chinese changelog

#### 6.1-only: Atlas Experiment
* Add the `experiment` capability domain for experiment lifecycle, reports, sample-size and metric trends, traffic-layer conflict checks, Features, metrics, buckets, operation logs, and batch deletion
* Add the `ae-experiment` Skill and verification coverage, including readiness checks and high-risk write guidance

### 6.0.36
**Date:** 2026-07-24

**Changes:**

#### CLI / Agent
* Add host-bound `ae-cli update` to install the CLI and Skills version required by the current AE host
* Add `system` domain for Agent system administration (members, sandboxes, models, usage, cost controls, quotas, IM channels)
* Support npm sandbox tool install/upload under the system domain

#### Analysis
* Migrate `batch_create_metadata` / `batch_edit_metadata` to the new CLI capability entry points
* Simplify dashboard daily-report get/send/update/send-status commands
* Align dashboard empty-shell create/rename and BI panel create/update contracts; clarify BI empty-shell and summary drilldown docs
* Remove `alert-definition-schema get`; adapt alert create/update params for definition builder

#### Engage
* Add `engage-scene strategy predict` for audience size estimation and expand strategy audience docs
* Add `engage-setting query cluster-qp-skill` (require `--project-id`); update save-flow / task-save workflows
* Allow `engage-task task save` to update paused tasks
* Expand activity-topic audience and task orchestration guidelines

### 6.0.35
**Date:** 2026-07-23

**Changes:**

#### Analysis
* Migrate analysis query helpers to capability gateway (`query-cluster list`, `filter-value list`, query cancel path) and retire superseded legacy analysis / meta / common entry points
* Require `--project-id` on drilldown and create-result-cluster flows; document SQL `PartDate` timezone and AI QP compile-failure contracts
* Clarify tag latest-version semantics for `filter-value list` (data-snapshot behavior)

#### Agent
* Add `agent +list-sandbox-tools` to list sandbox tool inventory; ignore oversized unmanaged sandbox tool files
* Harden async command / program lifecycle contracts

#### DataOps
* Complete MySQL Source create contract and MySQL Sink config guidance
* Ignore `syncName` on integration solution update and tighten update contracts

#### Tracking & metadata
* Fix tracking-plan autotrack vs client SDK mismatch for existing auto-collected events; fix public event-property i18n in tracking-related skills
* Remove retired metadata event/property get legacy entry points (gateway-only)

### 6.0.34
**Date:** 2026-07-22

**Changes:**

#### Engage
* Continue capability-gateway migration: move config-channel list/get/status/delete to `engage-scene`, and remove leftover legacy MCP setting/task/flow entry points
* Add `engage-flow flow update-remark` for flow version remarks
* Re-enable activity topic/task create+update; re-enable common-metric create (tighten QP / time-unit contracts) and client-param create (`column_type` only)
* Require `--project-id` on flow node-config schema/validate; align channel `update-status` with backend enums (`1`=on, `2`=off)
* Translate `ae-engage` skill docs to English

#### Knowledge base
* Align `kb +query` with grep-style optional flags: `sources` optional; add `--top-k` and `--locale`

### 6.0.33
**Date:** 2026-07-21

**Changes:**

* Add host version compatibility check (soft tip when local CLI drifts from cluster `te_module_version`); surface tips via `meta._notice` for Agent skills
* Add community chat analysis and community data-report capabilities (including standard v5 report workflow and skill guardrails)
* Add tracking-plan and alert capability commands; fix related plan import / tracking-client / property-get contracts
* Support project-scoped capability discovery (`capability list/search` by project)
* Improve `generate-tracking-plan`: start from an existing plan file, refine event-tag logic, and improve archived xlsx layout
* Align analysis timezone / audience validation and effective-timezone contracts; distinguish dashboard vs BI-panel create routes
* Document Feishu credentials (`app_id` / `app_secret` / `webhook`) for dashboard daily-report send/update
* Preserve long decimals as strings in JSON parsing to avoid precision loss
* Register missing knowledge-base `+url` command; complete high-risk confirmation docs for alert / check / plan delete
* Drop `--yes` from write-only engage activity skill examples

### 6.0.32
**Date:** 2026-07-20

**Changes:**

#### CLI architecture
* Prefer `AE_CLI_CAPABILITY_GATEWAY_DOMAIN*` env when resolving capability gateway domain (overrides call-site default)
* Validate flags before high-risk confirmation; reject illegal boolean values with a unified JSON error
* Align asset-governance capabilities with the new gateway surface and remove superseded legacy CLI entry points

#### Analysis
* CLI-ize report capabilities and align drilldown / detail command contracts with Agent docs
* Add project-management capability commands and related bug fixes
* Clarify cluster/tag auto-compute status in audience docs; fix `ai_models` skill guidance

#### Engage
* Add engage-setting / engage-scene / activity / workbench capability commands and skill docs
* Add `engage-scene config-item list`; re-enable engage-task commands; regroup ops tasks under `task`
* Change engage-flow operation-log query to `--flow-id`; make config-channel `--config` optional and document `channel_type` / config constraints
* Harden channel test-send errors, common-metric empty-QP checks, client-param display-name defaults, and config-table save upload hints
* Expand activity topic/task/copy/approval docs (rich-text TEXT fields, reject reason, whitelist verify risk)

#### Knowledge base & DataOps
* Add knowledge-base list command
* Unify DataOps SQL download authentication

### 6.0.31
**Date:** 2026-07-16

**Changes:**

#### CLI architecture
* Route more domains through capability gateway; add `capability --validate` and keep `--dry-run` as server-side pre-check only
* Replace custom `--jq` path walker with real `jq-wasm` for stable JSON filtering
* Improve Agent error hints, request dispatch guidance, and illegal numeric flag rejection (avoid NaN → null gateway noise)
* Add release-gate skill frontmatter check so `npx skills add` fails fast on unquoted YAML `description`
* Retire gateway-superseded legacy analysis command entry points

#### Analysis
* CLI-ize report/dashboard/adhoc/detail/audience flows: unified run/export routes, drilldown, artifact download, and AI QP contracts
* Merge analysis skills into a single indexed surface (`command_index`) and align Agent contracts with capability gateway schemas
* Move asset governance capabilities to `analysis-governance` (list/search/lineage/impact/batch ops) and fix related governance bugs
* Complete user-analysis CLI (cluster/tag members, history-tag drilldown, definition build) and ID-file import contracts
* Remove old `analysis_audience` / detail MCP fallback commands already covered by gateway; sync tracking-plan upload `lang` and built-in i18n

#### Engage
* Register engage capability gateway route and restore/restructure engage CLI + skill docs
* Add flow version list, flow/task operation-log query, test-run, and push-record query (with local date-range validation)
* Add channel touch-limits L2 command and engage-task P0 set (segment-list / group / metric / race / ops / channel-ref)

### 6.0.30
**Date:** 2026-07-14

**Changes:**

* Fix Skill Hub YAML frontmatter parse errors by quoting `description` in tracking-code, tracking-plan, and data-integration-helper skills
* Add self-check guard for unquoted skill descriptions that contain `: `

### 6.0.29
**Date:** 2026-07-13

**Changes:**

* Add capability gateway discovery commands (`capability list/search/inspect/dry-run/run`) with `ae-capability` skill and command-admission docs for long-tail capabilities
* Migrate project-space and folder create/delete/share/members mutations to L3 capability flows; remove curated L2 commands
* Align CLI risk levels with lark-cli three-tier model (`read` / `write` / `high-risk-write`) and tighten delete confirmation behavior
* Route data-management capabilities to `analysis-meta` domain; fix metric, virtual-property, and super-metadata import CLI input contracts
* Sync analysis and audience CLI contracts: ten ad-hoc QP builders, cluster-definition top-level params, drilldown pagination, and report version fields
* Fix ID cluster update/delete routing to `te_analysis_extend` MCP service
* Document `SqlDatatableDef` qp shape and examples for `metadata data-table sql-write`

### 6.0.28
**Date:** 2026-07-10

**Changes:**

* Add 47 analysis data-management capability commands (event, property, virtual-event, virtual-property, metric, asset, exchange, datatable, super-metadata)
* Align super-metadata export with async XLSX artifact workflow (`request-id`, `timeout-seconds`, run inspect + artifact download)
* Add BI panel version get/publish commands; clarify released vs draft panel contracts, daily-report send flags, and dashboard report filter usage
* Improve tracking-plan and tracking-code skills (snippet delivery and plan workflow docs)

### 6.0.27
**Date:** 2026-07-09

**Changes:**

* Expand te-agent with sandbox/agent CRUD for agents, MCPs, skills, and models
* Add analysis artifact download and run inspect commands; refine dashboard export contracts
* Migrate DataOps API calls to cli-token and support taskInstanceId in task instance detail
* Improve CLI token handling with daily renew, clearer 403 errors, and host URL normalization
* Adapt engage save_flow protocol and support tracking-plan file upload in sandbox workspace

### 6.0.24
**Date:** 2026-07-08

**Changes:**

* Fix auth bugs
* Add 40+ commands across dashboard and project space domains

### 6.0.22
**Date:** 2026-07-07

**Changes:**

* Refactor auth
* Update tracking CLI commands
* Add new metadata domain commands

### 6.0.20
**Date:** 2026-07-02

**Changes:**

* Enhance stability

### 6.0.18
**Date:** 2026-06-27

**Changes:**

* Enhance stability

### 6.0.16
**Date:** 2026-06-25

**Changes:**

* Supports tracking command

### 1.0.30
**Date:** 2026-06-23

**Changes:**

* Enhance stability

### 1.0.29
**Date:** 2026-06-23

**Changes:**

* Enhance stability

### 1.0.28
**Date:** 2026-06-22

**Changes:**

* Enhance the security of use

### 1.0.27
**Date:** 2026-06-18

**Changes:**

* Support customer workspace

### 1.0.24
**Date:** 2026-06-05

**Changes:**

* Add knowledge base (KB) commands

### 1.0.20
**Date:** 2026-05-27

**Changes:**

* Add analysis guided QP builder command and dry-run regression verification

### 1.0.19
**Date:** 2026-05-21

**Changes:**

* Improve skills

### 1.0.17
**Date:** 2026-05-07

**Changes:**

* Improve login flow

### 1.0.16
**Date:** 2026-04-30

**Changes:**

* Initial release of the ae-cli terminal tool
