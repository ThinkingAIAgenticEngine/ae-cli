# ae-engage engage-setting channel get

> Trigger keywords: push channel · Mapped command: `ae-cli engage-setting channel get`

Query the details of a single Engage push channel.

## Response shape

The channel detail is under `data.item`. Response fields use snake_case, for example
`data.item.channel_status` and `data.item.channel_type`. Parse `data.item.config` as a JSON string to read native config fields such as `paramsList`. For AWS SES email, the config also contains `appAuthId`, `fromAddress`, and the configured `emailType`.

For Infobip, use the parsed `messageType`, `sender` and `purpose` with the
[SMS selection rules](infobip-sms.md#choose-a-channel-and-answer-the-user).
The legacy `market` value alone cannot establish a destination restriction.

## Flags

| Flag | Type | Required | Description |
|------|------|------|------|
| `--project-id` / `-p` | number | Yes | Project ID |
| `--channel-id` | string | Yes | channel ID |

## Common enums in the response

### `data.item.channel_status`

- `1`: enabled
- `2`: disabled

### `data.item.channel_type`

- `1`: `WEBHOOK`
- `2`: `APP_PUSH`
- `3`: `CLIENT_PUSH`
- `4`: `WECHAT`
- `5`: `DOU_YIN`
- `7`: `EMAIL`
- `8`: `SMS`

### `data.item.channel_sub_biz_type`

Common values include:

- `webhook`
- `fcm`
- `aurora`
- `apns`
- `client`
- `wechat_mini_game`
- `dou_yin_recommended_game_card`
- `aws_ses_email`
- `infobip_sms`

### `data.item.enable_touch_event`

- `0`: disable the touch funnel
- `1`: enable the touch funnel

## Examples

```bash
ae-cli engage-setting channel get --project-id 1 --channel-id <channel_id>
```
