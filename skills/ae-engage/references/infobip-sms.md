# Infobip SMS in Engage

## Choose an authorization and phone property

Use `engage_setting.infobip_authorization.list` to discover usable authorizations in this project.
Check the sender, purpose, SMS or LMS mode, and the real string or numeric phone property before creating a channel.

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

For any selected language use the [channel trial](channel-test-send.md#sms-trial).
Use one authorized test number and direct fields. Trial rendering has no project opt-out values or project subscription check.
Provider blocking still applies to real sends. Do not retry a failed real send automatically.
For non-triggered tasks use [user detail export](task-user-detail-export.md) to distinguish project opt-out, provider blocking and invalid phones.
