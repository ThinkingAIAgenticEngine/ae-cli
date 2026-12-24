# ae-cli `engage-task task save`

Create or update a Hermes task draft.

Mapped command: `ae-cli engage-task task save`

To configure custom effect metrics after saving (including rolling or current calendar day/week/month windows), use [Task metric update](task-metric-update.md). Do not embed the global metric map in this save request.

This command is the final write step. Do not use it as the first step in task construction.

Recommended workflow:

1. For SMS edits, keep the saved channel unless the user requests a change. When choosing a channel, follow [project channel selection](channel-list.md#select-a-channel-for-a-task-or-flow).
2. `ae-cli engage-task task build-save-guide --project-id <projectId> --req '{...}'`
3. If the guide indicates a custom target audience, build the semantic
   `targetConfig.definitionRequest` contract used by Analysis. Hermes compiles it to persisted QP.
   Use `triggerConfig.triggerDefinition` and
   `completionIndicatorDef.completionIndicators[].eventDefinition` for event conditions.
   For existing-cluster audiences, use `analysis user-cluster get`.
   Never construct persisted execution QP.
4. Build the final grouped `req` and [run a preflight](#preflight-and-recovery).
5. If authorized to save, submit the checked request and [verify the result](#response-shape).

Audience creation is not a fixed preflight step. Use direct create/get only when the guide indicates that you must construct:

- `targetConfig.definitionRequest`
- `triggerConfig.triggerDefinition`
- `completionIndicatorDef.completionIndicators[].eventDefinition`

For the full guide contract, request format, return sections, and handoff usage, read:

- `references/build-task-save-guide.md`

---

## 1. General Principles

`engage-task task save` accepts the grouped draft-save payload. For a custom audience
(`targetClusterType=1`), pass semantic `targetConfig.definitionRequest`; do not pass raw
persisted audience fields.

The command supports two modes:

- create mode: omit `req.taskId`
- update mode: include `req.taskId` for an existing draft or paused task

Regardless of mode, this tool only saves a draft:

- it does not submit approval
- it does not start sending
- it does not register or start trigger execution

The CLI call shape is:

```bash
ae-cli engage-task task save --project-id <projectId> --req '<req-json>'
```

Notes:

- the outer Capability input uses `project_id` and `req`; fields inside `req` keep the native camelCase DTO shape shown below
- Hermes assigns the outer `--project-id` to `req.projectId`; if `req.projectId` is also present, the outer value wins
- the whole `req` must be a JSON object, not a stringified JSON string
- for update mode, Hermes allows modifying **draft** or **paused** tasks (`status` 0 or 2); running/ended tasks are rejected with `invalid_status`
- in update mode, omitted fields are backfilled from the existing task before validation, so partial updates (e.g. rename only) are allowed
- `baseInfo.taskDesc` accepts up to 60 characters. For projects with timezone support disabled, use `baseInfo.tzOffset: 99`, the project default marker. Otherwise use an offset enabled for the project.

### Preflight and recovery

Run `engage-task task save` with either `--validate` or `--dry-run` on the final request.
Both check known input errors before dispatch. A successful preflight does not save a draft
or guarantee that project settings, task state and compiled definitions will pass at save time.
Run preflight separately from the write. Require a successful exit and `ok=true`, then
check `data.valid=true` for `--validate` or `data.dry_run=true` for `--dry-run`.
If the result is missing, ambiguous or reports errors, stop before saving.

- Correct your own generated parameters automatically only when the user's intent uniquely
  determines the fix. Recheck the corrected request with the same flag. If the same error recurs,
  stop and report the field and the remaining issue. For a preview-only request, stop after preflight.
- For example, if the user selected a verified existing email audience and you supplied only
  `clusterKey` with type 1, keep the key and use type 2. For custom conditions, keep type 1 and
  supply `definitionRequest`. Never ask for raw `qp`. An edit may inherit omitted fields. Do not
  infer an audience switch from a leftover key, or rewrite a user-supplied request silently.
- For `TASK_LEGACY_QP_FORBIDDEN`, omit `targetConfig.qp` even if a copied draft contains
  an empty string or object. Keep the verified cluster or semantic definition. If the only
  audience information is stored QP, recover the intended audience from task details or
  ask the user before proceeding. Never drop a filter to pass validation.
- If several clusters match or the intended configuration is unclear, ask the user. Do not
  switch channels, audiences, triggers, dates or message content to work around an error.
  For example, preserve "viewed without adding to cart" instead of triggering on every view.

### Response shape

Read the full save response. Neither exit code zero nor `ok=true` proves the draft was saved.

- **Rejected.** If `meta.task_saved=false` or `data.result.valid=false`, stop writing. Report
  `data.result.errors` with the original error code, field and actionable hint when available.
  Details may include `data.result.operation_mode` and `data.result.warnings`. Keep sensitive values private.
- **Saved.** Preserve the nonempty task ID string in `data.result`, including leading zeros.
  Older versions may omit `meta.task_saved`. Run
  `ae-cli engage-task task get --project-id <project_id> --task-id <task_id>` in the same project.
  Check status, audience, channel, trigger, content and any requested limits. If readback fails,
  report the saved ID and what remains unverified. Do not save again or claim approval or delivery.
- **Uncertain.** After a timeout or an unexpected response, do not repeat the write.
  Read the known task or check candidates with `engage-task task list` and `task get`.
  A matching name alone is insufficient. If still uncertain, report that and stop.

Describe errors by attempt. For example, if two attempts returned field errors and three later
ones returned a generic rejection, distinguish them. Label a local reproduction separately from
the server response. A generic error does not establish a hidden environment restriction.

---

## 2. Required Workflow

### 2.1 Query Real Channels First

For SMS edits, read [task get](task-detail.md) and retain the saved channel. Skip the list lookup unless the user requests a channel change.
When selecting a channel, run

```bash
ae-cli engage-setting channel list --project-id <projectId>
```

Purpose:

- get the real project channel list
- resolve the real `channelId`
- confirm the final `channelType`

Never invent a `channelId`.

Follow the [shared channel selection workflow](channel-list.md#select-a-channel-for-a-task-or-flow)
when no matching channel is enabled. After recovering a verified `channelId`, run the
save guide with that channel and the previously confirmed task settings.

### 2.2 Build the Scenario Guide

Run:

```bash
ae-cli engage-task task build-save-guide --project-id <projectId> --req '{...}'
```

Use the guide to determine:

- required grouped blocks
- required fields for the current trigger and audience mode
- unsupported combinations
- correct content schema
- current handoff template
- whether the current payload is already close to submit-ready

If the guide cannot return the email content schema, follow the [channel detail fallback](build-task-save-guide.md#fieldruleschannelcontentschema).

### 2.3 Build Semantic Conditions

If the guide indicates that audience or event conditions are needed, build semantic definitions
directly. Resolve real events and properties through Analysis metadata.

Use semantic event definitions for:

- `triggerConfig.triggerDefinition`
- `completionIndicatorDef.completionIndicators[].eventDefinition`

Task aggregate and completion event definitions support:

- `aggregation`: `count`, `sum`, or `distinct_count`
- `operator`: `gt`, `gte`, or `eq`

Completion target and experiment main-goal event filters must not use properties whose metadata
`select_type` is `datetime`. The supported filter-property select types are `string`, `number`,
`bool`, `bool-s`, `date`, `array`, `array_string`, `row`, and `array_row`. This restriction applies
to `completionIndicatorDef.completionIndicators[].eventDefinition.filters`; it does not apply to
trigger-event filters.

For an event property whose metadata `select_type` is `array_row`, never submit it as a flat
property filter. Use an object-group filter and place only that parent's child properties inside
`conditions`:

```json
{
  "type": "object_group",
  "field": "items",
  "operator": "any_satisfy",
  "conditions": {
    "relation": "and",
    "items": [
      {
        "field": "items.quantity",
        "operator": "gte",
        "values": [10]
      }
    ]
  }
}
```

Object-group operators are `any_satisfy`, `none_satisfy`, and `all_satisfy`. Resolve the parent
and child fields from current metadata. Hermes validates the metadata type, child-parent
relationship, and supported operators before saving, so do not flatten `array_row` or invent child
field names.

Trigger events have an additional envelope contract selected by `eventTriggerType`. Do not apply
one aggregate event shape to every trigger type. Use the matrix and examples in section 4.4.

`clientConfig.clientQp` is not an AI-authored field. Always omit it from Capability requests;
partial task updates preserve existing server state.

Do not create an audience by default for every task. It is conditional, not mandatory.

### 2.4 Build Final `req` and Save

Build the final grouped `req` and [run a preflight](#preflight-and-recovery). Check the full
response for errors even on exit code zero. Save the same request only after the checks pass
and the user has authorized the write.

---

## 3. Final `req` Shape

The final object passed to `--req` should have this grouped shape:

```json
{
  "taskId": "<string, optional>",
  "baseInfo": {},
  "channelConfig": {},
  "targetConfig": {},
  "triggerConfig": {},
  "controlConfig": {},
  "expConfig": {},
  "activityConfig": {},
  "clientConfig": {}
}
```

Top-level notes:

- `taskId` is used only in update mode
- `baseInfo` / `channelConfig` / `targetConfig` / `triggerConfig` / `controlConfig` are the main blocks
- optional blocks should usually be omitted rather than filled with invented values
- use `build_task_save_guide` output as the source of truth for the current scenario

---

## 4. How To Build Major Blocks

### 4.1 `taskId`

Use `taskId` only when you are updating an existing draft or paused task.

- create mode: omit `taskId`
- update mode: include `taskId`
- update mode can send only the fields that need changing (e.g. `baseInfo.taskName` for rename)
- update mode fails with `invalid_status` if the task is running or ended
- for paused tasks that already started pushing, Hermes rejects changes to key attributes (channel, trigger time/type, audience cluster, timezone, completion indicators); renames and other non-key fields remain allowed

### 4.2 `channelConfig`

Core fields:

- `channelType`
- `channelId`
- `groupContentList`
- optional `channelTemplateId`

Rules:

- derive `channelType` and `channelId` from real channel metadata
- do not guess template IDs
- `groupContentList` maximum size is `5`
- `occasionKeys` are parsed from content automatically and are not accepted as input
- when `expConfig.enableExp=true`, each `groupContentList` item must include
  `expGroupName`, `expGroupType`, `percentageInExperiment`, and `order`, and the list must
  mirror `expConfig.expGroupList` one-to-one by `expGroupName`
- capability `engage-task.task.save` rejects misaligned experiment `groupContentList`
  (`TASK_EXPERIMENT_GROUP_CONTENT_INVALID`) before the inner save service runs
- do not submit experiment content as content-only objects such as
  `{"contentList":[...]}` without the group association fields

#### Content replacement and validation

- On edit, omit `channelConfig.groupContentList` to inherit all saved content. The server also
  treats a null list as omitted. An explicit list replaces the entire list. Never send `[]` to
  keep existing content. Start from `task get`, use the verified channel type and preserve
  unchanged groups, experiment associations and language variants.

- Only skip delivery for a control group (`expGroupType=1`) when both `enableExp=true`
  and `controlGroupSkipPush=true` are set in `expConfig`. Ignore stale skip settings on disabled experiments.
- Email and client tasks still require content when `controlGroupSkipPush=true`.
  On creation and edit, provide a nonempty `contentList` for every submitted group.
  Each language needs its own `content` string encoding a JSON array of channel items.
  Apply the same channel schema checks as for a delivered group. If content is missing, recover
  the intended message or ask the user. Keep the delivery setting unchanged.
- For a client task, a language entry with `content: null` and top-level `key/type/value`
  has misplaced content. Serialize the verified items into `content` and recheck the request.
- For `INVALID_CLIENT_CONTENT_JSON`, check the outer array at the reported language path.
  Use `JSON.stringify` once on the verified item array. Do not wrap an arbitrary object in an
  array or rewrite `inAppMessage.value` to fix the outer format. Preserve the original
  [In-app Message template](in-app-message.md) and preflight the corrected request again.
- do not invent channel-specific payload structures from memory
- use `data.result.field_rules.channel_content_schema` from `task build-save-guide` for valid keys,
  item shape, and examples. For a verified AWS SES channel, also check the
  [email fallback](build-task-save-guide.md#email-content-fallback).
- when schema fields include `paramType`, copy it exactly
- do not use free-form content items such as `{"text":"..."}` as the primary pattern

#### Client draft content

For `channelType=3`, set each supplied `groupContentList[].contentList[].content` to a JSON
array string. Use `JSON.stringify(items)` once for an array. The guide's `example_content` is
already serialized. For [In-app messages](in-app-message.md#save-a-client-triggered-task-and-check-receipts),
keep the full template as a JSON string in the item's `value`. If the outer format is invalid,
`--validate`, `--dry-run` and save return `INVALID_CLIENT_CONTENT_JSON` with the group and
language indexes before dispatch.

#### SMS draft content

For `channelType=8`, serialize the SMS object into each `groupContentList[].contentList[].content`.
Follow the [SMS recipient rules](infobip-sms.md#choose-a-channel-and-answer-the-user). LMS requires South Korean numbers (`+82`) and a `title` for each language.
Existing key/value array strings are accepted. Require `text`. SMS without an image automatically drops `title` on save. With an `imageUrl`, MMS keeps the optional title.
Keep the default language and each localized variant together. An SMS control group configured to skip delivery can omit message content.
Before approval check the [effective marketing opt-out methods](infobip-sms.md).

```json
{"pushLanguageCode":"default","content":"{\"text\":\"Order shipped\"}"}
```

#### Email draft content

With `channelType=7`, serialize the email items with `JSON.stringify` and set the resulting
string at `channelConfig.groupContentList[].contentList[].content`. Keep the guide's language
and experiment group fields when replacing `content`. Serialize the outer `--req` in the host
language and reuse it for `--validate` or `--dry-run` and the actual save. Both prechecks report
invalid JSON array syntax at the indexed content path before calling the Gateway.

Each language entry holds `pushLanguageCode` and `content`. Put the `key`, `type` and `value`
fields inside the serialized array. Use `subject` (STRING) and `body` (TEXT) items.
If you generated a standalone `config` item, rebuild the editor settings from the verified
template. Never copy `config.value` into `body.config` because it may duplicate the HTML.
Keep the original `body.value`, localized unsubscribe links and group associations. Preserve
existing editor metadata on edits. Ask if the intended content or configuration is ambiguous.

##### Marketing unsubscribe footer

Read `emailType` from the verified AWS SES channel's parsed `config`. Reuse the channel data
from selection or use [channel get](channel-detail.md) in the same project. If the config lacks
a valid `emailType`, report a configuration error before building the draft. Apply the footer
for `MARKETING`. For `TRANSACTIONAL`, default to plain-text `body.value` and omit
`body.config` for plain text.

When drafting a new marketing body for a task or Flow, use the [scenario defaults and shared
HTML layout](marketing-email.md). Its footer includes a localized unsubscribe link in each
authored body, including the `default` language entry. For custom copy or a supplied layout,
keep any existing HTML anchor with `href="{{unsubscribe_url}}"` and visible link text in its
original position. If the custom body has no such link, add a final HTML paragraph with
`<a href="{{unsubscribe_url}}">…</a>` and a label in the body language. For a full HTML
document, add the paragraph before `</body>`. Use `editor=html` and `version=1` in the JSON
string for `body.config` when writing new HTML.

Hermes binds the placeholder to a recipient-specific URL at send time. If the project is
known to lack a body unsubscribe URL, keep the placeholder, save the draft, and tell the user
to configure the URL before sending. After saving a marketing task draft, use `task get` to
check that each newly authored language and group has its intended unsubscribe link.

##### Marketing email draft audience

Save the requested task or Flow draft once the intended audience, channel, and trigger are
valid, even if the project has no separate marketing opt-in field, value, or segment.
Look up or clarify opt-in details only when the user requests an opt-in audience filter.
For that filter, resolve the actual field and value or an existing segment. Preserve existing
audience filters on edits unless the user requests a change.

Hermes filters recipients with an applicable unsubscribe record at marketing email delivery.
An available email address and the absence of an unsubscribe record are insufficient evidence
of opt-in.

### 4.3 `targetConfig`

Use the guide to decide which audience shape applies:

- `targetClusterType=1`: custom audience, requires `definitionRequest`
- `targetClusterType=2`: existing cluster, requires `clusterKey`
- `targetClusterType=3`: all users, forbids `definitionRequest` and `clusterKey`

Audience availability depends on delivery side:

- Server-side channels support `targetClusterType=1` (custom) and `2` (existing), but not `3` (all users).
- `client_push` (`channelType=3`) supports `targetClusterType=1` (custom) and `3` (all users), but not `2` (existing).
- Determine the delivery side from the selected real channel; do not infer audience support from `triggerType` alone.

For a custom audience, pass the semantic definition directly. Do not create an intermediate
cluster or copy persisted QP.

### 4.4 `triggerConfig`

Use the guide to determine the current trigger rule set:

- `triggerType=0`: requires `triggerTime`
- `triggerType=1`: requires `startDate`, `endDate`, `triggerCrontab`
- `triggerType=2`: manual, no `triggerDefinition`
- `triggerType=3/4/5`: requires `triggerDefinition`

Rules:

- `triggerType=6` is not supported
- use the guide for cron format and wrong-example checks
- if `triggerDefinition` is needed, build it from semantic event definitions and resolve real
  event/property names through Analysis metadata
- always set the A rule's `eventTriggerType` explicitly
- always set the A rule's `periodTimeSymbol` to `TS01`, `TS02`, `TS03`, or `TS04`; it is
  required even when `periodStart` and `periodEnd` are present
- Hermes compiles the semantic event and then validates the final persisted trigger-rule envelope
- for semantic event-trigger tasks, Hermes backfills missing task-level `startDate` / `endDate`
  from the A rule's `periodStart` / `periodEnd`; explicit task-level dates remain authoritative

#### Trigger envelope matrix

| Channel | `triggerType` | Allowed A-rule `eventTriggerType` |
| --- | --- | --- |
| Server channels | `3` | `0`, `1`, `2` |
| Server channels | `4` | `0` only |
| Server channels | `5` | `0`, `1`, `2` |
| `client_push` (`channelType=3`) | `3` | `1`, `2`, `3` |
| `client_push` (`channelType=3`) | `5` | `1`, `2`, `3` |

For `triggerType=4/5`, the second B rule is always an aggregate rule. It also requires
`delayTime`, `delayTimeSymbol`, and `eventCondition`; use `1` for `triggerType=4` and `0` for
`triggerType=5`. For "did not complete B", define B as the positive completion event
(`aggregation: "count"`, `operator: "gte"`, `value: 1`) and use `eventCondition: 0` to negate it.

#### `eventTriggerType=0`: accumulated completion

Use aggregate semantic events:

```json
{
  "eventTriggerType": 0,
  "events": [
    {
      "type": "event",
      "event": "purchase",
      "aggregation": "sum",
      "property": "amount",
      "operator": "gt",
      "value": 100
    }
  ]
}
```

#### `eventTriggerType=1`: continuous completion

Use exactly one count event with `operator=eq` and `value>=2`. `blackList` is optional and accepts
semantic events that Hermes compiles as non-aggregate event selectors. The rule-level window is
optional; provide `windowGap` and `windowGapTimeUnit` together.
`relationProps` is optional and uses semantic event-property references. Hermes resolves their
legacy metadata before persistence:

```json
{
  "relationProps": [
    {
      "property": {
        "type": "event_property",
        "name": "#city"
      }
    }
  ]
}
```

```json
{
  "eventTriggerType": 1,
  "windowGap": 7,
  "windowGapTimeUnit": "day",
  "events": [
    {
      "type": "event",
      "event": "login",
      "aggregation": "count",
      "operator": "eq",
      "value": 3
    }
  ],
  "blackList": [
    {
      "type": "event",
      "event": "logout",
      "aggregation": "count",
      "operator": "eq",
      "value": 1
    }
  ]
}
```

#### `eventTriggerType=2`: ordered completion

Use at least two sequence steps. The first and last steps must have `hasDone=true`. Put the
Analysis semantic event inside `eventDefinition`; do not add persisted aggregate fields such as
`taPropQuota`, `uceCalcuSymbol`, or `num`.
Optional `relationProps` use the same semantic event-property structure documented for
`eventTriggerType=1`.

```json
{
  "eventTriggerType": 2,
  "events": [
    {
      "eventDefinition": {
        "type": "event",
        "event": "login",
        "aggregation": "count",
        "operator": "eq",
        "value": 1
      },
      "hasDone": true,
      "hasDistanceStart": false
    },
    {
      "eventDefinition": {
        "type": "event",
        "event": "purchase",
        "aggregation": "count",
        "operator": "eq",
        "value": 1
      },
      "hasDone": true,
      "hasDistanceStart": false,
      "windowGap": 2,
      "windowGapTimeUnit": "day"
    }
  ]
}
```

`hasDone=false` is allowed only for optional intermediate steps. Hermes removes aggregate fields
from every persisted sequence step and rejects unsafe sequence envelopes before save.

#### `eventTriggerType=3`: every completion

This type is available only for `client_push`. Use count/eq/1 events and set
`eventTriggerCaliberType` to `0` (combined trigger) or `1` (separate trigger).

```json
{
  "eventTriggerType": 3,
  "eventTriggerCaliberType": 0,
  "events": [
    {
      "type": "event",
      "event": "login",
      "aggregation": "count",
      "operator": "eq",
      "value": 1
    }
  ]
}
```

### 4.5 `controlConfig`

Minimum required field:

- `completionIndicatorDef`

When the guide points to event-based completion or experiment-driven main-goal rules, build
`completionIndicatorDef.completionIndicators[].eventDefinition` from the semantic event contract.
Read `fieldRules.blocks.controlConfig.completionIndicatorDef.filterPropertySelectTypes` and exclude
every property type listed under `excluded` before constructing its `filters`.

For a main goal (`completionIndicatorType=0`), always include `touch_cycle_num` and
`touch_cycle_num_unit`. If the user does not request another completion window, use
`touch_cycle_num=1` and `touch_cycle_num_unit="day"`. Static Capability validation may accept a
main goal without these fields, but the Hermes save service rejects it.

#### Task frequency limits

Set `controlConfig.frequencyLimits` when the user asks to cap task delivery. To limit delivery to
one message per user over the lifetime of this task, use the following value for that field:

```json
{
  "enableFrequencyLimits": true,
  "ruleList": [{ "ruleType": "TASK", "maxTimes": 1 }]
}
```

The field accepts a JSON object or a stringified JSON object. For enabled rules, use a non-empty
`ruleList`. Known rule types are `TASK`, `TIME_CYCLE`, `TIME_CYCLE_ROLL`, and `CLIENT_START`.
`TASK.maxTimes` must be an integer from 1 to 100. After saving, read the task with `engage-task task get`
and check the returned `frequency_limits` for the enabled flag and requested rule. Decode the field
if it is returned as a JSON string.

### Natural completion-goal windows

Set these fields on `req.controlConfig.completionIndicatorDef.completionIndicators[]`,
alongside `completionIndicatorType` and the semantic `eventDefinition`:

| Window | `touch_cycle_num` | `touch_cycle_num_unit` | `timeCycleDef` |
| --- | --- | --- | --- |
| Current day | 1 | `day` | `{"startTime":"00:00"}` |
| Current week | 1 | `week` | `{"startDay":1,"startTime":"00:00"}` |
| Current month | 1 | `month` | `{"startDay":1}` |

Custom day/week times use `HH:mm`. Week `startDay` is 1 (Monday) through 7 (Sunday);
month `startDay` is 1 through 28. Day windows omit `startDay`; month windows omit
`startTime` or use `00:00`. Natural windows require count 1 and a nonempty `timeCycleDef`.
Boundaries use the task timezone; conversions must follow attribution and precede the next boundary.

To return to a rolling window, remove `timeCycleDef` and set a valid `minute`, `hour`,
or `day` count/unit. Without `timeCycleDef`, `1` + `day` remains a rolling one-day window.

Important constraints that still apply:

- `doNotDisturb.enableDoNotDisturb=true` requires `startTime` and `endTime` in `HH:mm`
- `pushDelay.enablePushDelay=true` requires valid `delayType`, and its dependent fields must match the selected mode
- `pushDelay.delayType=1` is only valid for `client_push`
- `pushDelay.delayUnit` must stay within `week`, `day`, `hour`, `minute`, `second`
- `timeoutControl.enableTimeoutControl=true` requires valid `time` and `unit`
- `timeoutControl.unit` must stay within `day`, `hour`, `minute`

### 4.6 `clientConfig`

Use this block only when client-side conditions are needed.

Never include `clientConfig.clientQp` in a Capability request. It is a server-authored
compatibility field, and partial task updates preserve the existing server value. If a requested
client-side condition has no semantic field in the current contract, stop and report that it cannot
be safely authored through this Capability.

### 4.7 Verified A/B Task Template

Use this shape as the starting point for a server-channel split experiment. Replace every
placeholder with metadata discovered from the current project.

```json
{
  "baseInfo": {
    "taskName": "<taskName>",
    "taskDesc": "<taskDescription>",
    "tzOffset": "<projectTimezoneOrDefaultSentinel>"
  },
  "channelConfig": {
    "channelType": 1,
    "channelId": "<verifiedChannelId>",
    "groupContentList": [
      {
        "expGroupName": "Control",
        "expGroupType": 1,
        "percentageInExperiment": 50,
        "order": 0,
        "contentList": [{ "pushLanguageCode": "default", "content": "<channelContentJsonString>" }]
      },
      {
        "expGroupName": "Experiment A",
        "expGroupType": 2,
        "percentageInExperiment": 50,
        "order": 1,
        "contentList": [{ "pushLanguageCode": "default", "content": "<channelContentJsonString>" }]
      }
    ]
  },
  "targetConfig": {
    "targetClusterType": 1,
    "definitionRequest": "<semanticAudienceDefinition>"
  },
  "triggerConfig": { "triggerType": 2 },
  "controlConfig": {
    "completionIndicatorDef": {
      "completionIndicators": [
        {
          "completionIndicatorType": 0,
          "touch_cycle_num": 1,
          "touch_cycle_num_unit": "day",
          "eventDefinition": {
            "type": "event",
            "event": "<verifiedGoalEvent>",
            "aggregation": "count",
            "operator": "gte",
            "value": 1
          }
        }
      ]
    },
    "frequencyLimits": { "enableFrequencyLimits": false, "ruleList": [] }
  },
  "expConfig": {
    "enableExp": true,
    "expType": 1,
    "percentageInLayer": 100,
    "expIndicatorBizType": 1,
    "controlGroupSkipPush": false,
    "expGroupList": [
      { "expGroupName": "Control", "expGroupType": 1, "percentageInExperiment": 50, "order": 0 },
      { "expGroupName": "Experiment A", "expGroupType": 2, "percentageInExperiment": 50, "order": 1 }
    ]
  }
}
```

The experiment group tuple (`expGroupName`, `expGroupType`, `percentageInExperiment`, `order`)
must be identical between each `expConfig.expGroupList` entry and its corresponding
`channelConfig.groupContentList` entry. Validate the final request, save it, then call `task get`
and verify both persisted lists; a successful task ID alone is not sufficient verification.

### Client experiment assignment

These rules apply to split and horse-race experiments with `channelConfig.channelType=3`
and `expConfig.enableExp=true`. Resolve the channel and use `task build-save-guide` first.

| Assignment | How to choose `expConfig.expEntityId` |
|---|---|
| Client user | Use `#client_user_id` for new experiments without asking for a technical ID. Omitted, null and blank values use this web default. |
| Login account | Use `#account_id` when the user requests account-based assignment across devices. Explain that the client must include a valid account ID when fetching configuration. |
| Custom | Verify that the project enables custom assignment and confirm the exact client request parameter. It must start with a letter or `#` and contain at most 80 characters using letters, digits or underscores after the first character. |

For edits, read the original task in the same project. Preserve its assignment unless the
user explicitly changes it. Omit `expConfig` for a content-only change. When resubmitting
an enabled experiment without an entity, the CLI reads and inherits the original value.
If the original is empty (`TASK_EXP_ENTITY_REQUIRED`), confirm the intended assignment
before setting it explicitly. Fix `TASK_EXP_ENTITY_INVALID` with a verified value.
Never pass `DIY` or a template placeholder. Stop on read failure and never repair a running task automatically.

#### Client A/B draft example

This example assumes a client channel with one required string parameter named `title`,
an all-users audience and a UTC+8 project. Replace the channel, serialized content, event
names and time window with verified project values. Keep the group tuples aligned.

```json
{
  "baseInfo": { "taskName": "Client popup A/B" },
  "channelConfig": {
    "channelType": 3,
    "channelId": "<verifiedClientChannelId>",
    "groupContentList": [
      {
        "expGroupName": "Control", "expGroupType": 1, "percentageInExperiment": 50, "order": 0,
        "contentList": [{ "pushLanguageCode": "default", "content": "[{\"key\":\"title\",\"type\":\"STRING\",\"value\":\"Welcome back\",\"name\":\"Title\",\"required\":1}]" }]
      },
      {
        "expGroupName": "Variant", "expGroupType": 2, "percentageInExperiment": 50, "order": 1,
        "contentList": [{ "pushLanguageCode": "default", "content": "[{\"key\":\"title\",\"type\":\"STRING\",\"value\":\"Your reward awaits\",\"name\":\"Title\",\"required\":1}]" }]
      }
    ]
  },
  "targetConfig": { "targetClusterType": 3 },
  "triggerConfig": {
    "triggerType": 3,
    "triggerDefinition": {
      "rules": [{
        "periodStart": "<start yyyy-MM-dd HH:mm>", "periodEnd": "<end yyyy-MM-dd HH:mm>",
        "periodTimeSymbol": "TS02", "zoneoffset": 8,
        "eventTriggerType": 3, "eventTriggerCaliberType": 0,
        "events": [{ "type": "event", "event": "<verifiedTriggerEvent>", "aggregation": "count", "operator": "eq", "value": 1 }]
      }]
    }
  },
  "controlConfig": {
    "completionIndicatorDef": {
      "completionIndicators": [{
        "completionIndicatorType": 0, "touch_cycle_num": 1, "touch_cycle_num_unit": "day",
        "eventDefinition": { "type": "event", "event": "<verifiedGoalEvent>", "aggregation": "count", "operator": "gte", "value": 1 }
      }]
    },
    "frequencyLimits": { "enableFrequencyLimits": false, "ruleList": [] }
  },
  "expConfig": {
    "enableExp": true, "expType": 1, "expEntityId": "#client_user_id",
    "percentageInLayer": 100, "expIndicatorBizType": 1, "controlGroupSkipPush": false,
    "expGroupList": [
      { "expGroupName": "Control", "expGroupType": 1, "percentageInExperiment": 50, "order": 0 },
      { "expGroupName": "Variant", "expGroupType": 2, "percentageInExperiment": 50, "order": 1 }
    ]
  }
}
```

Preview with `--validate` or `--dry-run`. Resolve errors, save the draft, then call
`engage-task task get` with the returned task ID. In `data.result` verify all of the following.

- `exp_config.enable_exp` is true and `exp_config.exp_entity_id` is valid, nonblank and matches the expected entity.
- `exp_config.percentage_in_layer` matches the intended sample.
- Match `exp_config.exp_group_list` to `group_content_list` one-to-one by `exp_group_name`.
  Check each group's type, percentage, order and language content against the draft.

Report the assignment (including whether it was the default), sample, group percentages
and verification result. On a failed read or mismatch, say the draft was saved but its
configuration could not be verified, explain the discrepancy and stop before approval.
Repeat the [approval checks](task-submit-approval.md#check-the-draft-before-submission)
when the user explicitly requests submission.

---

## 5. Final Self-Check Before `engage-task task save`

Before submission, verify:

1. `channelId` comes from a real channel query.
2. `build_task_save_guide` has already been called for the current scenario or partial draft.
3. Content structure comes from `fieldRules.channelContentSchema` or the [email channel detail fallback](build-task-save-guide.md#email-content-fallback).
4. Audience, trigger, and completion conditions use semantic definitions only.
5. `targetClusterType` matches the presence or absence of `clusterKey` / `definitionRequest`.
6. `channelType`, `triggerType`, and `eventTriggerType` match the trigger envelope matrix.
7. `completionIndicatorDef` is present and structurally valid for the current scenario.
8. `taskId` is omitted for create mode and present only for updating a draft or paused task.
9. No unsupported `triggerType=6` is used.
10. Ordered steps contain `eventDefinition` and sequence metadata, not persisted aggregate fields.
11. No placeholder IDs or fabricated resource names remain in the request.
12. Every main goal includes `touch_cycle_num` and `touch_cycle_num_unit`.
13. For experiments, `expGroupList` and `groupContentList` contain identical group tuples.
14. For a requested frequency cap, `controlConfig.frequencyLimits` is enabled and its rules match the requested scope and count.

---

## 6. Standard Example Flow

For an existing email audience, use verified project values and set `TASK_REQ` to the final grouped JSON:

```bash
ae-cli engage-setting channel list --project-id 1
ae-cli engage-task task build-save-guide --project-id 1 --req '{"context":{"channelType":7,"channelId":"channel_123","targetClusterType":2,"triggerType":2}}'
ae-cli engage-task task save --project-id 1 --req "$TASK_REQ" --dry-run
```

Only after a successful preflight and authorization to save, run the same command without
`--dry-run` and check the [save response](#response-shape).

---

## 7. Safety Constraints

This command is a write operation.

- Do not treat `save_task` as “submit and launch task”
- Do not bypass `build_task_save_guide`
- Do not pass the whole `req` as a JSON string
- Do not use `triggerType=6`
- Do not invent `channelId`, `clusterKey`, audience definitions, or content keys
- Do not use `taskId` for a running or ended task
- Do not pass `occasionKeys`; Hermes derives them from content
- Do not create an intermediate cluster merely to obtain an execution QP
