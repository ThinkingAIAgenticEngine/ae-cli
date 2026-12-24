# ae-engage engage-setting channel list

> Trigger keywords: push channel · Mapped command: `ae-cli engage-setting channel list`

Query the list of Engage push channels in a project.

The result is `{ data: { items, total } }`. Channel fields recursively use snake_case, for
example `data.items[].channel_id`, `data.items[].channel_status`, and `data.items[].channel_type`.

## Flags

| Flag | Type | Required | Description |
|------|------|------|------|
| `--project-id` / `-p` | number | Yes | Project ID |
| `--provider-list` | json | No | Provider list JSON array |
| `--channel-status` | number | No | Channel status filter |

## Enum Notes

### `--channel-status`

- `1`: enabled
- `2`: disabled

### `--provider-list`

Common provider / channelSubBizType values:

- `webhook`
- `fcm`
- `aurora`
- `apns`
- `client`
- `wechat_mini_game`
- `dou_yin_recommended_game_card`
- `infobip_sms` for [SMS, LMS and MMS](infobip-sms.md)
- `aws_ses_email`

## Select a channel for a task or flow

Use this workflow when the user asks to plan outreach or when a requested task or flow
needs a push channel. Carry forward the verified project, audience, trigger, and content.
For SMS edits, keep the saved channel unless the user requests a change.
For [saved SMS tests](infobip-sms.md#test-saved-sms-content), skip this selection workflow entirely.

1. Run `ae-cli engage-setting channel list --project-id <projectId>` without provider or
   status filters. An empty successful project-wide response means no channel is configured.
   If the lookup fails, explain the actual error and keep the outreach plan pending.
2. Reuse an enabled channel that fits the audience, trigger, and delivery requirements. If the
   user named a type, look for that type first and ask before switching. For SMS, follow the
   [sender and recipient rules](infobip-sms.md#choose-a-channel-and-answer-the-user).
   Check `config.messageType` even if the saved `market` is `KR`. For email recall,
   reuse an AWS SES channel only when its parsed `config.emailType` is `MARKETING`.
   Use [channel get](channel-detail.md) if the list does not include the config. If the
   verified config lacks a valid `emailType`, report a configuration error and stop using that
   channel. If several
   channels match and the choice affects delivery, ask the user to choose. If matching channels
   exist but all are disabled, offer to [enable one](update-channel-status.md) before suggesting a duplicate.
   A project with only unsuitable channels has no match for this outreach.
3. When no channel fits, recommend the option best supported by the project context. Explain
   why it fits and which setup information is still missing. Ask only for information needed
   for the next step. If options fit equally well, prefer email, then Webhook, then client.

| Channel | When to recommend it |
| --- | --- |
| Infobip SMS | The user requests a text message and a phone property can be verified. For SMS recall, use a marketing sender. Only LMS requires a South Korean number (`+82`) and a title. |
| AWS SES email | Off-product outreach when a recipient email property can be verified. For recall campaigns, recommend `MARKETING` explicitly. Follow the [draft audience rules](save-task.md#marketing-email-draft-audience) and the [unsubscribe footer rules](save-task.md#marketing-unsubscribe-footer). Confirm the sender and use the [project authorization workflow](add-channel.md#when-aws-ses-authorization-is-needed) if SES authorization is missing. |
| Webhook | A CRM or another service will handle the outreach, and the HTTP(S) endpoint and field mapping can be confirmed. |
| Client | The audience still opens the product, and the client has integrated the scene used for the in-product action. Verify the scene key and compatibility with the requested trigger. |

Create or enable a channel only after the user authorizes that action. Follow the
[channel creation reference](add-channel.md) for the selected provider. After creation or
enablement, use [channel get](channel-detail.md) in the same project to verify the channel
ID, type, and enabled status before using it. If a write result is uncertain, check the
project for the requested channel before retrying. If the user returns after completing
setup, recheck the same project and reuse the information already confirmed.

Continue the original task or flow with the verified channel and the previously confirmed
audience, content, and trigger. Only save a draft if the user requested one. An outreach
recommendation or a channel-only request ends without a task or flow write.

## Examples

```bash
ae-cli engage-setting channel list --project-id 1
ae-cli engage-setting channel list --project-id 1 --provider-list '["webhook","fcm"]'
ae-cli engage-setting channel list --project-id "$PROJECT_ID" --provider-list '["aws_ses_email"]'
```
