# Automation command contract

A Team target in a shared workspace must be an enabled company Team. Personal Teams can be used in personal workspaces. Validate the saved workspace and target in the server dry-run.

Transition status: transitional
Owning module: te-claude automation and team scheduling
Current transport: authenticated TE REST /api/cli/automation/v1
Gateway target: TBD (automation lifecycle)
Review after: 2026-12-15
Exit condition: equivalent gateway capabilities preserve permissions, idempotency, typed configuration and read-only results.

## Discovery and management

- `ae-cli automation list [--agent-space-id ID] [--target-type agent|team] [--trigger-type scheduled|manual|signal] [--q NAME] [--status active|paused] [--limit 20] [--cursor CURSOR]`
- `ae-cli automation get --id ID`
- `ae-cli automation create --target-type agent --agent-id ID --name NAME --message TEXT --schedule-kind daily --time 09:00 [--model MODEL_CONFIG_ID] [--effort adaptive|low|medium|high|max] [--reuse-conversation true|false] [--thing-id THING_ID]`
- `ae-cli automation create --target-type team --team-id ID --name NAME --message TEXT --trigger-type manual [--scope JSON] [--channels JSON_ARRAY]`
- `ae-cli automation update --id ID --target-type agent|team <changed fields>`
- `ae-cli automation enable|disable --id ID`
- `ae-cli automation delete --id ID --yes`

Scheduled creation needs `--schedule-kind` or `--cron-expression`. Frequencies: hourly with `--minute 0..59`; daily with `--time HH:mm`; weekly also `--weekdays '[1,3,5]'` (0=Sunday through 6=Saturday); monthly also `--days-of-month '[1,15,31]'` (integers 1–31 and `"L"` for the actual last day of the month). Existing single-day flags `--weekday 0..6` and `--day-of-month 1..31` remain supported; do not combine a single-day flag with its plural array. Arrays must be non-empty; duplicates are removed and dates sorted. Dates absent in the current month are skipped, never shifted into the next month. `"L"` follows the actual month end in the server timezone (including leap years). It can be selected alone or with numeric dates; overlapping selections at the same time run only once. Any minute 00–59 is valid in `--time`. Times use the server timezone. Manual creation does not require a schedule. `--trigger-immediately` executes after creation; `--wait` then waits for that execution. Creation and immediate execution have separate results: do not create another automation if only its execution failed.

On update, omitted fields retain their values. `--model null`, `--scope null`, destination IDs set to `null`, and `--save-to-knowledge-base-id null` clear nullable fields. `--channels '[]'` clears notifications; `--clear-message` clears instructions; `--reuse-conversation false` disables reuse. An automation's target is immutable on update. Target-specific fields are rejected on the other target, except for `--effort` on Team automations.

On a server with automation Thing binding, add `--thing-id THING_ID` when you create a single-Agent automation. On update, pass `--thing-id THING_ID` to replace the binding or `--clear-thing` to remove it. Omit both to keep the saved binding. The creator must be an assignee or collaborator of the new Thing, and the Thing must be active and belong to the automation's workspace. The creator can clear an existing binding after losing access to that Thing if the workspace is still editable. Read back `thingBinding` with `automation get --id ID`. If an update conflicts with another edit, review the latest binding before trying again.

For a single Agent, `--effort` accepts `adaptive`, `low`, `medium`, `high`, or `max`. Omit it on create for adaptive reasoning. Omit it on update to keep the saved depth, or pass `--effort adaptive` to clear an override. Verify the saved `effort` with `automation get` (`null` means adaptive). Never infer a depth from the current chat.

For an Agent Team, ignore any `--effort` value before validating the other fields. Create or update with the remaining settings. An update containing only `--effort` verifies the existing target and update permission and returns `unchanged: true` without writing. Preflight and successful command results identify an explicit Team depth in `ignoredFields: ["effort"]`. An effort-only success means the team kept its own settings. For a mixed update, report the saved changes and the ignored depth. Report permission and validation errors from their error envelope.

Team configuration supports `--scope`, `--channels`, `--feishu-chat-id`, `--lark-chat-id`, `--slack-channel-id`, `--save-to-knowledge-base-id`. Other supported notification channels use the team's existing notification configuration. Team visibility and management permissions follow the Web application.

`--dry-run` returns a redacted local request preview plus the server preflight result. The preflight applies the same authentication, space, schema, permissions, target state, run state, field applicability and idempotency checks as execution, but does not write data, create or cancel runs, or emit product events. A later real request validates current state again.

Disable stops future schedules and leaves the current execution running. Stop cancels one execution and leaves the schedule enabled. Delete soft-deletes the automation and cancels active execution.

Delete and stop are high-risk writes. Interactive shells ask for confirmation. Non-interactive shells require global `--yes` and otherwise exit with `CONFIRMATION_REQUIRED` before sending a request.

## Executions and results

```bash
ae-cli automation run --id ID --command-id REQUEST_ID
ae-cli automation runs list --id ID --limit 20
ae-cli automation runs get --id ID --run-id RUN_ID
ae-cli automation runs result --id ID --run-id RUN_ID
ae-cli automation runs stop --id ID --run-id RUN_ID --yes
ae-cli automation runs retry --id ID --run-id FAILED_RUN_ID --command-id REQUEST_ID --wait --timeout 300
```

To manually run or retry a single-Agent task with a linked Thing, the caller needs run permission on the task and permission to link that Thing. Being the task creator alone does not grant the latter permission.

Retry creates a new complete execution from current configuration after failure or cancellation. It retains the original result and returns a new run ID with a source reference. It does not resume failed steps or erase the old run.

`--command-id` makes run/retry repeatable after uncertain responses. Within each target type, reuse the same value for the same request; changing its automation ID or source run produces a conflict. Preserve the generated command ID from output or an error hint. A network timeout is not proof that execution was rejected.

Without `--wait`, success means accepted. With `--wait`, output includes completion or timeout information; timeout preserves the run ID and does not restart or cancel the execution. Read the same result later. If polling fails, the accepted response and identifiers remain available with an `observation` error; query that run instead of triggering again. `partial_success` is distinct from success. Result availability is `pending`, `available`, `empty` or `unavailable`; missing historical links are not replaced with newer output.

`--format json` produces scriptable envelopes; `--format table` is available for interactive inspection. Full conversations, tool traces and terminal continuation are outside this interface. URLs are optional Web references and contain no credentials. The CLI does not automatically open a browser.

## Compatibility

The retired Agent-domain automation commands are unavailable. Use the `automation` domain for the complete lifecycle, including teams.

## Shared result notifications and identity

Agent and Agent Team both accept `--channels '["feishu","slack"]'`, `--feishu-chat-id`, `--lark-chat-id` and `--slack-channel-id`. Supported channels: `feishu`, `lark`, `slack`, `discord`, `dingtalk`, `wecom`, `mattermost`, `google_chat`, `zoom_chat`, `whatsapp`. Availability and destination permissions are validated by the server. Omitted update fields keep the existing values; `--channels '[]'` disables external delivery, and a receiver value of `null` clears that override. Results remain available in the application.

Automation requests use the current user's `cli-token`, including in a shared sandbox. They do not infer an owner from `SandboxUser` or fall back to a different member. `--agent-space-id` takes precedence over `TE_AGENT_CURRENT_AGENT_SPACE_ID` or the current AgentSpace working directory. When the shell has changed directories, `TE_AGENT_CONVERSATION_ID` resolves the space through the existing authenticated workspace target API; a resolution failure never falls back to the personal space. Membership and write permissions are enforced by the server.

For conversational creation, keep the supplied prompt editable until the user sends it. Resolve missing or ambiguous targets, then run `automation create --dry-run` and present the complete draft. Wait for the user to approve that specific preview before the real create, including paused tasks. Each new task in the same chat and each revised configuration requires a fresh preview and confirmation. A clarification or an earlier approval does not authorize this write. After saving, verify the task with `automation get`. In AE chat, leave the management URL out of the answer. The chat attaches it from the structured result of the successful create. A single Agent inherits its model unless explicitly overridden. Include its reasoning depth (adaptive by default) in the confirmation and ask only about ambiguous or conflicting depth requests. For an Agent Team, ignore any requested depth and state that the team uses its own settings. Omit `--trigger-immediately` unless the user requests an immediate run.

## Links in chat

For the actual `ae-cli automation create` in AE chat, use this output selection so long task instructions cannot truncate the creation receipt. Run the command directly and keep its stdout intact.

```bash
--format json --jq '{automation: (.automation | {id, name, targetType, agentSpaceId, detailPath}), execution}'
```

Example of the resulting receipt:

```json
{"ok":true,"data":{"automation":{"id":"payments","name":"Payment alerts","targetType":"agent","agentSpaceId":"finance","detailPath":"/tenant/agent/workspace/automations/payments?agentSpaceId=finance"},"execution":null}}
```

AE chat uses `data.automation.detailPath` as the link target, including the deployment prefix and full query. Report the verified settings in prose. A separate request to look up an existing automation can use the `detailPath` from `automation get`.

## Multi-date examples

```bash
ae-cli automation create --target-type agent --agent-id ID --name "Weekly report" --message "Summarize the latest metrics" --schedule-kind weekly --weekdays '[1,3,5]' --time 09:17
ae-cli automation update --id ID --target-type team --schedule-kind monthly --days-of-month '[1,15,"L"]' --time 18:59
```

Each schedule has one execution time. Select `[1,2,3,4,5]` for Monday–Friday or `[0,6]` for weekends; these are weekdays, not a regional holiday calendar. Five-field cron accepts equivalent comma-separated weekday or month-day lists, such as `17 9 * * 1,3,5` and `59 18 1,15,L * *`. `L` is supported only in the month-day field. Ranges, steps and multiple execution times are not supported. `get` returns the saved `cronExpression` and notification configuration. On a scheduled active task, `nextRunAt`, `scheduleTimeZone` and `serverUtcOffset` describe the server's next execution.

## External webhook events

A signal task accepts one Agent in a personal or shared workspace. It has no schedule or immediate run. Omitted busy policy defaults to `queue`. Use `skip` to record a skipped event when the task is busy. The trigger type is fixed after creation.

```bash
ae-cli automation create --target-type agent --agent-id AGENT --agent-space-id SPACE --name "Payment alerts" --message "Analyze the supplied payment alert" --trigger-type signal --queue-policy queue --dry-run
# After the user approves, keep one UUID for this confirmed creation and any retry.
ae-cli automation create --target-type agent --agent-id AGENT --agent-space-id SPACE --name "Payment alerts" --message "Analyze the supplied payment alert" --trigger-type signal --queue-policy queue --idempotency-key UUID
ae-cli automation webhook get --id TASK
ae-cli automation webhook update --id TASK --expected-auth-revision REVISION --queue-policy skip --hmac-enabled true --ip-allowlist '["192.0.2.0/24"]' --yes
ae-cli automation run --id TASK --event-file event.json --dry-run
ae-cli automation run --id TASK --event-file event.json --wait --timeout 300
ae-cli automation run --id TASK --stdin < event.json
ae-cli automation events get --id TASK --receipt-id RECEIPT
ae-cli automation events cancel --id TASK --receipt-id RECEIPT --yes
ae-cli automation runs result --id TASK --run-id RUN
```

For an editable Webhook draft, add `--form-link` to the create dry-run above. Only this explicit option includes the task instructions and form settings in `validation.formPath`. Copy the complete relative path as a Markdown link, including everything after `#`. The path opens a form in the validated space with the selected single Agent. Read the Agent ID from the current chat selection or resolve its localized display name with `agent +list-agents --q`. Do not issue a real create after a request for a form link.

Dry-run checks the current user, space, Agent and settings. Event dry-run validates the input and delivery permission. Both leave credentials, receipts, Runs and notifications untouched. Actual creation accepts a caller-supplied UUID or generates one and returns it. After a lost response, resubmit the same UUID and identical creation fields. A revised configuration requires fresh approval and its own creation UUID.

The event file or standard input (`--stdin` or `--event-file -`) must contain one raw UTF-8 JSON object up to 256 KiB. Preserve the sender's original bytes, including large numbers and nested fields. The service validates a stable string `id`, a string `source`, an object `data`, optional `type`, and optional ISO 8601 `time` with timezone. Duplicate JSON keys are rejected. This example starts the configured payment alert workflow when accepted for execution.

```json
{"id":"payment-alert-184","source":"payments","type":"payment.failed","data":{"paymentId":"184","amount":25}}
```

Use a distinct ID for each business event. Send it only on the user's explicit request. Web, CLI and chat use the signed-in user's task management and workspace run permissions. If an IP allowlist is configured, it must allow the source of the incoming request. The public endpoint requires the task's current Bearer token and any enabled HMAC signature. The CLI sends a business event with the user's CLI credentials. The automation runs as its creator.

Every 202 includes a `conversationUrl` string equal to this automation's `detailPath`. It opens the task in its workspace. The same task path is returned for queued and skipped events and for a duplicate delivery. Preserve this root-relative path with its deployment prefix and workspace query. The `receiptId` identifies the individual event and is returned separately. For example, the task above can return this receipt when it is busy.

```json
{"receiptId":"receipt-184","eventId":"payment-alert-184","status":"accepted","disposition":"skipped","eventState":"skipped","taskState":"active","conversationUrl":"/tenant/agent/workspace/automations/payments?agentSpaceId=finance"}
```

After a lost response, resend the original event ID and identical contents. A duplicate returns the original receipt ID and the same task path. Read an individual event with `events get --id TASK --receipt-id RECEIPT`, even for events older than the first page. Use `runs get` or `runs result` with its linked Run ID. A skip, cancellation or pre-dispatch failure can finish without a Run. On 409, check the error code for a paused task, an ID/content conflict or a configuration change. On 429, honor `Retry-After`. Manual `--command-id`, manual execution and Run retry apply to other trigger types.

`--wait` observes the receipt and then its Run under one deadline (300 seconds by default). A pause, timeout or observation error returns the accepted IDs for later lookup. Cancelling a queued receipt applies only before a Run exists. Stopping a linked Run uses the Run action and its permissions.

`webhook get` displays a copyable Webhook URL when the CLI is connected to an HTTPS portal. It combines that portal with the public endpoint path returned by AE. A connection over HTTP displays the endpoint path. The response also includes the credential mask, version, auth revision, busy policy and permissions. Update only changed fields and supply the auth revision read from this task. To clear the IP allowlist use `--ip-allowlist '[]'`. Local task managers can deliberately run `ae-cli automation webhook credential --id TASK` to read the current secrets, or `ae-cli automation webhook rotate --id TASK --expected-version VERSION --expected-auth-revision REVISION --yes` to rotate them. Rotation invalidates the old credentials. On conflict or an uncertain response, read the current versions before deciding whether to retry. Keep actual secrets out of logs and shared output. In chat, return the management link for credential access or rotation.
