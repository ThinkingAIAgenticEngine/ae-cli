# engage-task task test-send

Gateway capability `engage-task.task.test_send` uses one saved operation task to send to an explicit test recipient.

```bash
ae-cli engage-task task test-send --project-id "$PROJECT_ID" --task-id "$TASK_ID" \
  --push-id "$TEST_RECIPIENT" --dry-run
```

- Use [task get](task-detail.md) to find the saved task and its `exp_config.exp_group_list[].exp_group_id` when testing an experiment. Pass the chosen ID as `--exp-group-id`. Choose a group that receives messages. A holdout group with sending disabled cannot be tested.
- `--push-language-code` selects an exact saved version and defaults to `default`. A missing language returns the available codes. APNs and Aurora require `--push-environment dev|pro`.
- The supported providers are Webhook, FCM, APNs, Aurora, WeChat subscription messages, Douyin game cards, KakaoTalk, AWS SES, and Infobip SMS. For Webhook, `--user-params-list` accepts an array of `{"key":"...","value":"..."}` test overrides for parameters already defined on the saved channel.
- Use one explicit test recipient, or up to five email addresses for AWS SES. Do not put recipient details or Webhook override values in the user-facing result.
- For SMS, use the task's saved channel and selected language. Follow the [saved SMS test rules](infobip-sms.md#test-saved-sms-content) even if other senders are available.
- For marketing email, follow the [shared test link choices](email-test-unsubscribe.md). Pass `--unsubscribe-test-url` only for a default or custom link. Omit it to test the saved unsubscribe scope. Use the same choice across requested A/B groups.
- `--validate` and `--dry-run` check saved content and settings without contacting the provider. Their `normalized_input` is a redacted summary and cannot be replayed as an execution request. Only remove the preflight flag for a requested real send. If it succeeds, `data.push_succeeded` confirms the channel's test-send result. SES acceptance does not establish inbox delivery. Check the test recipients before retrying an ambiguous or partial result.
- Use [node test-send](flow-node-test-send.md) for a flow node and [channel test-send](channel-test-send.md) for a channel connection test.
