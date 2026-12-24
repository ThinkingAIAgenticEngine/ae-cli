# Infobip SMS in Engage

## Choose a channel and answer the user

For a saved task or node test, go directly to [test saved SMS content](#test-saved-sms-content).
For edits, keep the saved channel unless the user explicitly requests a change.
Use the [project channel list](channel-list.md#select-a-channel-for-a-task-or-flow) when creating a task or node
or when the user explicitly requests a channel change.
For `infobip_sms`, parse the channel's `config` JSON string. If the type, sender, purpose or
status needed for the decision is unclear, check [channel get](channel-detail.md) in the same
project. If still unknown, explain what is missing. Never guess from the channel name or locale.

| Verified configuration | What to do |
| --- | --- |
| `messageType=SMS` | Use an international number with country code. A US number such as `+12025550100` passes the current SMS format check even with `market=KR`. Delivery depends on provider coverage. |
| `messageType=LMS` | Require a South Korean number (`+82`) and a non-blank `title` in each message. For a known non-Korean number, explain the restriction and offer SMS. Ask before switching. |
| `channel_status=1` | Reuse the only enabled match for the requested sender, audience and purpose. For a recall campaign use a marketing channel. Continue the requested task or flow without asking for setup details. |
| `channel_status=2` | If all matches are disabled, offer to enable one. Wait for authorization before enabling or editing a channel. |

When selecting a new channel with multiple matching senders, ask the user to choose by sender name or channel name.
Clarify an ambiguous purpose only if it affects the choice. If a successful project lookup
finds no SMS channel, explain that SMS needs setup and use the [SMS settings URL](#when-infobip-authorization-is-needed)
with the verified host and project ID. Check authorization separately before asking the user to connect Infobip.

Reply in the user's language. Keep internal fields (`market`, `KR`, `channelType`, `channelSubBizType`) out of routine replies.
For a draft request, report the draft outcome or the next decision. Name Infobip when asked about the provider.

| Verified situation | Example reply |
| --- | --- |
| Availability with an enabled channel | "Text messaging is enabled for this project." |
| US recipients with SMS | "You can use US numbers. Delivery depends on your provider's coverage." |
| Choosing a channel for US numbers when only LMS is enabled | "This service only accepts South Korean numbers (+82). Would you like to use standard SMS instead?" |

Only explain `market` when asked or when the server explicitly rejects it. Current servers
retain it for backward compatibility and can default it to `KR` even for SMS. It does not
determine the project location, recipient country or SMS coverage. Never filter out an SMS
channel, suggest recreating it or ask to change `market` based on this value.

For an SMS number error, check the international format first. Preserve the server's error
code and message without exposing recipient details. Older servers may enforce `market`
when validating numbers. Mention that possibility only when the rejection supports it.
Never promise delivery or retry a real send to diagnose a failure.

## Test saved SMS content

Use [task test-send](task-test-send.md) or [node test-send](flow-node-test-send.md) with the saved channel.
Do not list channels, ask the user to choose a sender or switch to a channel test.
Use the requested saved group, node and language. Run `--dry-run` with the confirmed test recipient.
For LMS, the saved message must contain a title and the test number must start with `+82`.
If the channel is unavailable or the recipient is incompatible, explain the blocker and stop.
Changing the channel requires a separate edit requested by the user.
After a successful preflight, send only if the user requested a real test.

## Choose an authorization and phone property

Use `engage_setting.infobip_authorization.list` to discover usable authorizations in this project.
Check the sender, purpose, SMS or LMS mode, and the real string or numeric phone property before creating a channel.
LMS supports South Korean numbers (`+82`) only. Channel creation needs neither a recipient number nor a title.
Use the phone property for `pushIdType` and set `title` in the LMS message when composing it.

```bash
ae-cli engage-setting infobip-authorization list --project-id 1
ae-cli engage-setting channel list --project-id 1 --provider-list '["infobip_sms"]'
ae-cli engage-setting channel create --project-id 1 --dry-run --req '{"channelType":8,"channelSubBizType":"infobip_sms","channelName":"Orders","pushIdType":"user:phone","enableTouchEvent":0,"config":"{\"appAuthId\":\"AUTH_ID\",\"sender\":\"Orders\",\"senderType\":\"ALPHANUMERIC\",\"messageType\":\"SMS\",\"purpose\":\"TRANSACTIONAL\",\"shortenUrl\":false,\"clickTrackingEnabled\":false}"}'
```

Replace example IDs and properties. Provide a non-blank `channelName` of at most 80 characters, a phone property as `pushIdType`, and a numeric `enableTouchEvent` of 0 or 1. The CLI selects the sole usable authorization if `appAuthId` is omitted.
With multiple options choose an `app_auth_id` explicitly. On an older host without discovery, supply a verified ID directly.
If no authorization is available, follow the [Infobip authorization steps](#when-infobip-authorization-is-needed). Binding happens automatically on save.

- `senderType` supports `ALPHANUMERIC`, `NUMBER` and `TWO_WAY_NUMBER`. Numeric senders accept digits with an optional leading plus.
- `purpose` is `MARKETING` or `TRANSACTIONAL`. Use `SMS` or `LMS` for `messageType`. An `imageUrl` selects MMS.
- Omit `market` when creating an SMS channel. Preserve existing values on edits. Changing this field does not extend SMS coverage.
- `shortenUrl` controls shortening. Keep `clickTrackingEnabled` consistent with the channel funnel toggle `enableTouchEvent`, which controls effective tracking.
- Read `channel get` before `channel update-config`. For a rename pass the current `--enable-touch-event` and omit `--config`. Replacing `--config` requires a disabled SMS channel and a complete JSON string. If the channel is enabled, explain the impact and obtain confirmation before disabling it. Read back the result and use `channel update-status` for enablement.

## When Infobip authorization is needed

Pause channel creation if `channel create` returns `INFOBIP_AUTHORIZATION_REQUIRED` or a successful `infobip-authorization list` returns an empty `data.items` array. An empty channel list alone does not establish missing authorization. Report lookup failures, permission errors and malformed responses separately.

Give the user a clickable link to **Channel Settings > SMS** in your reply. Prefer the URL in `error.hint`. If it is absent, use the verified AE host (including any deployment path prefix) and project ID to build the link.

```text
<AE_HOST>/#/hermes/setting/taskSet?currentProjectId=<project_id>&tab=sms
```

Ask the user to open the link, select **Application Authorization**, connect Infobip and verify the connection. Never ask the user for an API key or authorization ID. Only the user should enter credentials in the AE authorization form. Do not open the browser or fill out the form for them.

After the user confirms setup, rerun `ae-cli engage-setting infobip-authorization list --project-id "$PROJECT_ID"` on the same host. If the list is still empty, ask them to check the connection in that project. Otherwise, resume with the confirmed channel settings and the authorization selection rules above.

## Read and change project opt-out methods

`engage_setting.sms_subscription.get` returns a writable revision only for the project view.
With `--channel-id` the read-only view reflects purpose, sender and exclusive reply binding.
A transactional channel can have no opt-out methods. Never copy filtered settings back to a project.

```bash
ae-cli engage-setting sms-subscription get --project-id 1
ae-cli engage-setting sms-subscription get --project-id 1 --channel-id CHANNEL_ID
ae-cli engage-setting sms-subscription update --project-id 1 --revision REVISION --unsubscribe '{"methods":["PHONE","REPLY"],"phone":"+12025550100","reply_keyword":"STOP"}' --dry-run
```

`engage_setting.sms_subscription.update` replaces the entire project rule.
As the agent, read the project without `--channel-id` and carry its exact `revision` (initially `"0"`) into `--revision` for both dry-run and execution. Do not ask the user to supply it or refresh it just before writing.
Show the change and impact, then get explicit confirmation before execution. Read back the new revision after success.
On `DATA_ALREADY_UPDATED` (HTTP 409), stop. Read the project again, show what changed and obtain confirmation for the revised proposal before retrying. Never retry automatically.
An empty methods list disables all methods and can block marketing submissions.

| Method | Required setting | Formal marketing placeholder |
| --- | --- | --- |
| URL | `page_url` | `{{unsubscribe_url}}` |
| PHONE | `phone` | `{{unsubscribe_phone}}` |
| REPLY | `reply_keyword` | `{{unsubscribe_reply}}` |

## Compose and test

Use the [task format](save-task.md#sms-draft-content) for tasks and activities, and [sms_push](save-flow.md#sms_push) for flows.
SMS without an image ignores `title` on save and trial sends. LMS requires `title`. SMS with an `imageUrl` sends MMS and keeps the optional title.
Provide default content for every sending group and keep language variants in the same group.
For formal marketing submission include an effective method in each message. Transactional sends do not require one.

For saved tasks and nodes, follow [test saved SMS content](#test-saved-sms-content).
For a channel preview or a standalone message, use the [channel trial](channel-test-send.md#sms-trial).
Use one authorized test number and direct fields. A preview (`sms_preview`, `push_succeeded=false`) sends nothing.
Only send a real test when explicitly requested for the confirmed recipient. A successful send does not confirm delivery.
Trial rendering has no project opt-out values or project subscription check.
Provider blocking still applies to real sends. Do not retry a failed real send automatically.
For non-triggered tasks use [user detail export](task-user-detail-export.md) to distinguish project opt-out, provider blocking and invalid phones.
