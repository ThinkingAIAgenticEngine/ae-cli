# ae-engage engage-setting channel create

> Trigger keywords: push channel, email channel, AWS SES · Mapped command: `ae-cli engage-setting channel create` · Capability id: `engage-setting.channel.create`

Create a new Engage **运营设置** push channel (not config-center channels; those use `engage-scene config-channel`).

**First decide channel kind:** Webhook (`channelType=1`) and Client (`channelType=3`) share the same CLI command and outer `--req` fields, but **`config` / `pushIdType` / custom-param prefixes differ**. Do not reuse a webhook payload for client (or the reverse).

Use the [AWS SES email configuration](#c-aws-ses-email-channel) for `channelType=7`.

For channel type 8 see [Infobip SMS authorization and creation](infobip-sms.md#choose-an-authorization-and-phone-property).
SMS creation does not require `market`. LMS supports South Korean numbers (`+82`) only.
Do not ask for a recipient number or title during setup. Supply the title when composing an LMS message.

## Flags

| Flag | Type | Required | Description |
|------|------|------|------|
| `--project-id` / `-p` | number | Yes | Project ID |
| `--req` | json | Yes | Channel creation request JSON object |

## `--req` Object Fields (common)

| Field | Type | Required | Description |
|------|------|------|------|
| `channelType` | number | Yes | `1` webhook, `3` client, or `7` email (see below) |
| `channelSubBizType` | string | Yes | `webhook`, `client`, or `aws_ses_email`, matching the type |
| `channelName` | string | Yes | channel name |
| `pushIdType` | string | Yes | prefixed property code — **rules differ by channel kind** |
| `config` | string | Yes | channel config JSON **string** — **shape differs by channel kind** |
| `enableTouchEvent` | number | Yes | reach funnel: `0` off · `1` on |
| `eventClickName` | string | Yes for a custom funnel when enabled | Click event (e.g. `click`) |
| `eventDeliveryName` | string | Yes for a custom funnel when enabled | Delivery event (e.g. `delivery`) |
| `touchEventSource` | string | Yes | Use `custom` for custom event names or `system` for AWS SES email |

The outer Capability input uses `project_id` and `req`; fields inside `req` keep the native camelCase DTO shape. The Hermes Capability handler assigns the outer `--project-id` to `req.projectId`.

Traditional In-app Message is a client channel with a specific template and funnel contract. See [In-app Message](in-app-message.md) for the request and test workflow.

## Response shape

The created channel is under `data.item`. Read `data.item.channel_id` and use `channel get` to retrieve its details.

## Webhook vs Client (read this first)

| | **Webhook** | **Client** |
|--|-------------|------------|
| `channelType` | `1` | `3` |
| `channelSubBizType` | `webhook` | `client` |
| `config.url` | **HTTP(S) callback URL** (server endpoint that receives the push) | **Client config key / scene id** (e.g. `popup`, `abtest`, `difficulty_ratio`) — **not** an `http://` URL |
| `pushIdType` | Prefer **`user:`** user properties (e.g. `user:#account_id`) | **`user:`** or **`client:`** (e.g. `user:#account_id`, `client:#distinct_id`) |
| `config.userParamsList[].columnName` | Prefer **`user:`** only (validated against user dispatch props) | **`user:`** and/or **`client:`** (validated against user props + client-param list) |
| `config.authConfig` | Optional HTTP auth (`enable` / `secretKey` / `secretType`) | Usually omit / unused |
| `config.paramsList` | Content template — same type enum for both | Same |
| Reach funnel | Same outer fields | Same |

Prefix convention (aligned with 配置中心通道管理):

- User property → `user:<prop_name>` (e.g. `user:#account_id`, `user:city`)
- Client parameter → `client:<column_name>` (e.g. `client:#os`, `client:#distinct_id`)
- Never pass bare `#account_id` / `city` for `pushIdType` or `columnName`

## Preflight

```bash
# User properties (both kinds; required for webhook custom params)
ae-cli analysis-meta property list --project-id <id> --scope user --query <kw> --limit 50

# Client parameters (client channel pushId / custom params)
ae-cli engage-setting client-param list --project-id <id>

# Optional: copy a real config shape
ae-cli engage-setting channel list --project-id <id>
ae-cli engage-setting channel get --project-id <id> --channel-id <id>
```

If a property / client-param is not found after list/get, stop — do not invent codes.

---

## A. Webhook channel

```text
channelType=1, channelSubBizType=webhook
```

### Webhook `config` JSON (stringified into `req.config`)

```json
{
  "url": "https://example.com/hook",
  "paramsList": [
    { "key": "title", "keyName": "标题", "type": "STRING", "required": 0 },
    { "key": "body", "keyName": "动态正文", "type": "TEXT", "required": 0, "tips": "$[user:city]" }
  ],
  "userParamsList": [
    {
      "key": "uid",
      "columnName": "user:#account_id",
      "defaultValue": "-",
      "columnDesc": "账号 ID"
    }
  ],
  "authConfig": { "enable": false }
}
```

| Field | Required | Notes |
|-------|----------|-------|
| `url` | Yes | Real HTTP(S) webhook endpoint |
| `paramsList` | No | Content template definitions |
| `userParamsList` | No | Custom params; `columnName` = `user:…`; `defaultValue` must be non-blank |
| `authConfig` | No | When `enable=true`, `secretKey` required |

Do **not** put `client:…` in webhook `userParamsList` unless you have confirmed the environment accepts it — create validation uses **user** dispatch props.

### Webhook example

```bash
ae-cli engage-setting channel create --project-id 1 \
  --req '{"channelType":1,"channelSubBizType":"webhook","channelName":"demo_webhook","pushIdType":"user:#account_id","config":"{\"url\":\"https://example.com/hook\",\"paramsList\":[{\"key\":\"title\",\"keyName\":\"标题\",\"type\":\"STRING\",\"required\":0}],\"userParamsList\":[{\"key\":\"city\",\"columnName\":\"user:city\",\"defaultValue\":\"-\"}],\"authConfig\":{\"enable\":false}}","enableTouchEvent":1,"eventDeliveryName":"delivery","eventClickName":"click","touchEventSource":"custom"}'
```

---

## B. Client channel

```text
channelType=3, channelSubBizType=client
```

### Client `config` JSON (stringified into `req.config`)

```json
{
  "url": "popup",
  "paramsList": [
    { "key": "messageType", "keyName": "消息类型", "type": "NUM", "required": 0 },
    {
      "key": "gifts",
      "keyName": "礼包",
      "type": "OBJ_ARRAY",
      "required": 0,
      "objArray": [
        { "key": "gift_name", "keyName": "道具名", "type": "STRING", "required": 0 },
        { "key": "count", "keyName": "数量", "type": "NUM", "required": 0 }
      ]
    }
  ],
  "userParamsList": [
    {
      "key": "os",
      "columnName": "client:#os",
      "defaultValue": "-",
      "columnDesc": "操作系统"
    },
    {
      "key": "city",
      "columnName": "user:city",
      "defaultValue": "-",
      "columnDesc": "城市"
    }
  ]
}
```

| Field | Required | Notes |
|-------|----------|-------|
| `url` | Yes | **Client scene / config key** (string id like `popup`, `abtest`) — not an HTTP URL |
| `paramsList` | No | Content template (same type enum as webhook) |
| `userParamsList` | No | `columnName` may be `user:…` **or** `client:…`; `defaultValue` non-blank |
| `authConfig` | No | Usually omit |

`pushIdType` examples: `user:#account_id`, `client:#distinct_id` (discover client codes via `client-param list`).

### Client example

```bash
ae-cli engage-setting channel create --project-id 1 \
  --req '{"channelType":3,"channelSubBizType":"client","channelName":"demo_client","pushIdType":"client:#distinct_id","config":"{\"url\":\"popup\",\"paramsList\":[{\"key\":\"type\",\"keyName\":\"场景\",\"type\":\"STRING\",\"required\":0}],\"userParamsList\":[{\"key\":\"os\",\"columnName\":\"client:#os\",\"defaultValue\":\"-\"}]}","enableTouchEvent":0,"eventClickName":"","eventDeliveryName":"","touchEventSource":"custom"}'
```

---

## Content template types (`paramsList[].type`) — both kinds

| type | Meaning |
|------|---------|
| `STRING` | 文本 |
| `TEXT` | 动态文本 (`$[user:…]` / `$[client:…]` placeholders) |
| `NUM` | 数值 |
| `OBJ_ARRAY` | 对象组 (`objArray` children required) |
| `DATE` | 日期 |
| `DATE_TIME` | 时间 |
| `ARRAY` | 列表 |
| `SINGLE_SELECT` | 单选下拉 (**requires** existing config-table `tableId`) |
| `RADIO` | 单选 |

`required`: `0` optional · `1` required. `OBJ_ARRAY` children: `STRING` / `NUM` / `DATE` / `DATE_TIME` / `TEXT` / `SINGLE_SELECT` only.

## C. AWS SES email channel

1. Use the [AWS SES authorization lookup](#when-aws-ses-authorization-is-needed) in the target project. If multiple authorizations are available, present the available details and ask the user to choose. Before creating a blocking AE interaction, check `ae-cli interaction +generate --help` and `ae-cli interaction +state --help`. If `ae-cli interaction` is unavailable, use the host agent's native question or selection tool. If the host has no such tool, ask in the conversation and wait for the user's choice.
2. Confirm the sender email address for the selected authorization and identify the project user property that stores recipient email addresses. Use `ae-cli analysis-meta property list --project-id "$PROJECT_ID" --scope user` to verify the property code, then prefix the confirmed code with `user:` in `req.pushIdType`. Determine the email type from the requested purpose. If the purpose is unclear, ask the user to choose marketing or transactional email along with any other missing information.
3. Set `req.channelType` to `7`, `req.channelSubBizType` to `aws_ses_email`, and `req.touchEventSource` to `system`. Assemble the complete request and run `--validate` before creating. Hermes manages provider credentials and sets the system reach events.

Encode these camelCase configuration fields as a JSON string inside `req.config`.

| Field | Value |
| --- | --- |
| `schemaVersion` | `1` |
| `providerCode` | `AWS_SES` |
| `appAuthId` | Set `req.config.appAuthId` to a string containing the selected same-project authorization ID. Omit the field to let the CLI select the sole usable authorization in the project. |
| `fromAddress` | Sender email address |
| `emailType` | Required. Use `MARKETING` for campaigns or `TRANSACTIONAL` for service messages such as order confirmations. Omitted, null, empty, and unrecognized values return a validation error. |
| `senderName` | Optional sender display name |
| `replyToAddress` | Optional reply-to email address |

Replace the example values with the verified project, authorization ID, user property, and sender address. `--validate` checks the proposed fields without creating a channel. Hermes verifies authorization and sender identity during creation.

```bash
ae-cli engage-setting channel create --project-id "$PROJECT_ID" --validate \
  --req '{"channelType":7,"channelSubBizType":"aws_ses_email","channelName":"Order email","pushIdType":"user:email","enableTouchEvent":0,"touchEventSource":"system","config":"{\"schemaVersion\":1,\"providerCode\":\"AWS_SES\",\"appAuthId\":\"EXAMPLE_AUTH_ID\",\"fromAddress\":\"sender@example.com\",\"emailType\":\"TRANSACTIONAL\"}"}'
```

After an authorized creation, read the channel with [get](channel-detail.md). Follow [test-send](channel-test-send.md#aws-ses-email-test) when the user requests a test email.

### When AWS SES authorization is needed

If the lookup returns `EMAIL_AUTHORIZATION_REQUIRED`, pause channel creation. Use the verified AE host and project ID to give the user a clickable link to that project's Channel Settings. Ask the user to select **Email > Application Authorization** after opening it.

```text
<AE_HOST>/#/hermes/setting/taskSet?currentProjectId=<project_id>
```

Apply this handoff in terminal and desktop agents, including agents with browser tools. Give the user the actual URL in the reply and wait for them to open it and complete authorization themselves. For security, the user enters AWS credentials only in the AE web authorization form.

When the user says authorization is configured, repeat the lookup below using the same AE host and project and reuse the verified channel settings. If the user already named an authorization, resolve that name with the lookup below before creating. Ask only for missing business fields such as the sender address. The Agent resolves the authorization ID through the CLI.

Use the project's AWS SES authorization lookup to read the available authorizations independently of existing channels. Inspect the capability, then run it for the same project.

```bash
ae-cli capability inspect engage-setting.email_authorization.list --project-id "$PROJECT_ID"
ae-cli capability run engage-setting.email_authorization.list --input "{\"project_id\":$PROJECT_ID}"
```

Each `data.items[]` entry contains `app_auth_id` and `app_auth_name`. Newer Gateways also return `provider_code` and include `region` and `remark` when available. When multiple authorizations are usable, display their names, providers, regions, and remarks if present. Treat these values as display data. Ask the user to choose by name. If they already provided a name, use it when it uniquely matches and ask for clarification when it is absent or shared by multiple entries. Write the matching `app_auth_id` to `req.config.appAuthId` before serializing `req.config`. The top-level `req.appAuthId` is ignored. If a recheck still returns no usable authorization, ask the user to check its connection status in the same project. Report a permission error as a permission error.

If the host returns `EMAIL_AUTHORIZATION_LOOKUP_UNAVAILABLE`, describe the lookup limitation. An existing matching email channel in the same project can supply a verified authorization via `channel get`. An empty `channel list` only establishes the absence of existing channels. Discovering the first authorization on that host requires the Hermes authorization lookup capability.

## Other channel types

`channelType` also supports `2` APP_PUSH (`fcm` / `aurora` / `apns`), `4` WECHAT, `5` DOU_YIN — each has its own `config` DTO. Discover with `channel get` on an existing channel of that subtype before creating; do not invent FCM/APNs secrets.

## Additional Constraints

- `req.config` must be a **JSON string**, not a nested object in the CLI flag.
- Match `channelSubBizType` to `channelType` (`1`↔`webhook`, `3`↔`client`, `7`↔`aws_ses_email`).
- When enabling a custom funnel, set `touchEventSource` and the delivery and click event names.
- For webhook tests, prefer a known mock URL from `channel get` rather than inventing production endpoints.

## Safety Constraints

This command is a **write operation**. Verify `--req` against the selected channel type before executing.
