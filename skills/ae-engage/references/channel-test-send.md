# engage-setting channel test-send

> Trigger keywords: push channel · Capability id: `engage-setting.channel.test-send` · Domain: `engage`.

## SMS trial

Check the [recipient rules](infobip-sms.md#choose-a-channel-and-answer-the-user). Use one international number for SMS. LMS requires a South Korean number (`+82`) and a `title`.
Select one language and convert its SMS object to direct string-valued fields. Use `imageUrl` for MMS. SMS without an image ignores `title` in previews and trial sends.
Use `--validate` for input checks or `--mock-push` for a rendered preview. A preview returns `sms_preview` with `push_succeeded=false`. No message was sent.
Running `test-send` without a preview or validation flag requests a real send. Only do this with explicit authorization for the confirmed recipient. Trials do not support project unsubscribe variables.
Provider blocking still applies. See [SMS workflow](infobip-sms.md).

```bash
ae-cli engage-setting channel test-send --project-id 1 --channel-id CHANNEL_ID --push-id '+12025550100' --content-list '[{"key":"text","type":"TEXT","value":"Hello"}]' --mock-push
```

## Command

```bash
ae-cli engage-setting channel test-send \
  --project-id <project_id> --channel-id <channel_id> --push-id <send_id> \
  --content-list '[{"key":"title","value":"hello"}]' \
  [--user-params-list '<json_array>'] [--push-environment dev|pro] \
  [--mock-push] [--channel-template-id <id>]
```

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `--project-id` / `-p` | Yes | Numeric project ID. |
| `--channel-id` | Yes | Channel ID to test. |
| `--push-id` | Standard test | Recipient send ID, such as an authorized test email address. Provide either `--push-id` or `--device-id`. |
| `--device-id` | Traditional In-app test | Registered Debug device ID. See [In-app Message](in-app-message.md). |
| `--content-list` | Yes | JSON array of key/value content pairs, e.g. `[{"key":"title","value":"hello"}]`. |
| `--user-params-list` | No | JSON array of custom user params for the test push. |
| `--push-environment` | No | Push environment: `dev` or `pro`. |
| `--mock-push` | No | Simulate a request on supported channels or validate a traditional In-app message. For AWS SES, use `--validate` to check input. |
| `--channel-template-id` | No | WeChat channel template ID. |

## Output

- `data.push_succeeded` reports the send result. For email, a successful result means the provider accepted the request. Verify final delivery in the test inbox when needed.
- Traditional In-app tests return `data.test_status=queued` and `data.debug_task_id`. The push is unconfirmed at this point. With `--mock-push`, the command validates the message and returns `data.test_status=validated` without creating a Debug task.

## AWS SES email test

Use `channel get` to verify the channel is `aws_ses_email`. For marketing and transactional channel connection tests, send a `subject` of type `STRING` and a plain-text `body` of type `TEXT` as direct content entries. Use a test recipient the user has authorized. A sandboxed SES account can require the recipient identity to be verified.

```bash
ae-cli engage-setting channel test-send --project-id "$PROJECT_ID" --channel-id "$CHANNEL_ID" \
  --push-id "$TEST_EMAIL" \
  --content-list '[{"key":"subject","type":"STRING","value":"Channel test"},{"key":"body","type":"TEXT","value":"This is a channel connection test."}]'
```

If Hermes explicitly returns `body_link_required`, the environment still uses the earlier marketing-content validation for CLI tests. For a plain-text connection test, use **Channel Settings > Send Test** in the AE web app.

For saved task or Flow content, use [task test-send](task-test-send.md) or [node test-send](flow-node-test-send.md).

## Decision Rules

- Use this command for server-side channel single-push tests and [traditional In-app tests](in-app-message.md). For custom client channels, use [client-channel-test](client-channel-test.md) to create and query a client Debug task.
- Discover the real channel id with `ae-cli engage-setting channel list` first; never invent a channel id.
- If an AWS SES channel returns `EMAIL_CHANNEL_TEST_MOCK_UNSUPPORTED`, use `--validate` to check request parameters without sending. An actual test send also checks channel configuration, rendered content, and SES acceptance.
- Use the reported failure reason. In a multi-recipient test, check which recipients received the message before retrying.
- Risk is `write`; sending a real test push to a recipient is a write action.

## Marketing email unsubscribe link

Follow the [shared test link choices](email-test-unsubscribe.md) once per batch. The channel command accepts no test URL flag. Present these options when the user has not already chosen a link.

1. **Use the default test URL.** Use `https://www.example.com` for layout and link navigation checks. Report that actual unsubscription was not verified.
2. **Use the URL configured for the project (recommended for checking unsubscription).** Keep `href="{{unsubscribe_url}}"` so Hermes can generate a link from the project's body unsubscribe page and project-level unsubscribe scope. Use a dedicated test account, since opening the link or confirming on the page can change that account's subscription. For a task's subscription-group scope, use the send test in the operation task.
3. **Enter a custom test URL.** Ask for a complete HTTPS URL and tell the user: "If this link is bound to a real user or contains a valid unsubscribe token, clicking it or confirming on the page may update that user's subscription status. Use a dedicated test account." Show only the destination hostname in the confirmation and result summary.

For the default or custom URL, copy the test `--content-list` and replace only the `href` of the unsubscribe anchor whose value is `{{unsubscribe_url}}` in the copied email body. HTML-escape the replacement URL as an attribute value. Keep the rest of the HTML and other content entries. If that anchor is missing, ask the user to add the unsubscribe button. Use the supplied test URL without adding recipient identifiers or tokens. Keep `{{unsubscribe_url}}` in the original task and canvas templates and leave project configuration as it is.

If the deployment requires `href="{{unsubscribe_url}}"` in a marketing test request, relay its rejection and offer the project-configured URL. If the configured body unsubscribe page is missing or invalid, report the error and ask the user to supply the project setting or choose a test URL if the deployment accepts literal links. Use the user-approved test recipient for an actual send.
