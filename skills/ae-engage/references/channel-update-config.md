# engage-setting channel update-config

> Trigger keywords: push channel · Capability id: `engage-setting.channel.update-config` · Domain: `engage`.

## Command

```bash
ae-cli engage-setting channel update-config \
  --project-id <project_id> --channel-id <channel_id> --enable-touch-event <0|1> \
  [--channel-name <name>] [--push-id-type <prop>] [--config '<json_string>'] \
  [--touch-event-source <src>] [--event-delivery-name <name>] [--event-click-name <name>]
```

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `--project-id` / `-p` | Yes | Numeric project ID. |
| `--channel-id` | Yes | Channel ID to update. |
| `--enable-touch-event` | Yes | Reach funnel toggle: `1` enabled, `0` disabled. |
| `--channel-name` | No | New channel name. |
| `--push-id-type` | No | Prefixed push ID: webhook prefers `user:…`; client allows `user:…` or `client:…` (see `add-channel.md`). |
| `--config` | No | Channel JSON string. Webhook `url` = HTTP(S); client `url` = scene key. Custom `columnName` prefixes differ — see `add-channel.md`. |
| `--touch-event-source` | No | Reach event source. |
| `--event-delivery-name` | No | Actual delivery event name. |
| `--event-click-name` | No | Click event name. |

## Output

- `data.success`: whether the channel config was updated.

## Decision Rules

- Use this command when the user asks to edit/update an existing channel's name, config, push-id type, or reach-funnel settings.
- `--config` is the channel-specific JSON config; discover the existing config with `ae-cli engage-setting channel get` first rather than inventing it.
- For [Infobip SMS](infobip-sms.md#choose-a-channel-and-answer-the-user), keep the existing `market` on edits. It does not control SMS coverage. Replacing the configuration requires a disabled channel and a complete config. Ask before disabling.
- For [traditional In-app](in-app-message.md), preserve the existing template and `inAppFunnel` marker when changing `inAppFunnel.clickButton`. Hermes sets the receipt event names.
- Keep webhook vs client rules from `add-channel.md` when editing `url` / `pushIdType` / `userParamsList`.
- Risk is `write`; ordinary update, no confirmation gate.

## AWS SES email configuration

Find the channel with `--provider-list '["aws_ses_email"]'`, then read its details with `channel get`. Carry the current `enable_touch_event` value into `--enable-touch-event` to keep the reach funnel setting. For a name-only edit, omit `--config`.

For a config edit, provide the full replacement as a JSON string in `--config`. Include the required `emailType` (`MARKETING` or `TRANSACTIONAL`) and retain the [AWS SES settings](add-channel.md#c-aws-ses-email-channel) that the user is keeping. Hermes owns the derived template and sender identity metadata. A channel must be disabled before replacing its email configuration.

If the edit needs an AWS SES authorization that has not been verified, give the user the [project authorization link](add-channel.md#when-aws-ses-authorization-is-needed) and wait for authorization.

```bash
ae-cli engage-setting channel update-config --project-id "$PROJECT_ID" --channel-id "$CHANNEL_ID" \
  --enable-touch-event "$CURRENT_ENABLE_TOUCH_EVENT" --validate \
  --config "$EMAIL_CONFIG_JSON"
```

Gateway validation checks the proposed config against the stored channel type. Read the channel again after executing an authorized update to confirm the saved configuration.
