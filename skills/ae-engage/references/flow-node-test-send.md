# engage-flow node test-send

Gateway capability `engage-flow.node.test_send` sends the saved content of one push node to an explicit test recipient.

```bash
ae-cli engage-flow node test-send --project-id "$PROJECT_ID" --flow-uuid "$FLOW_UUID" \
  --node-uuid "$NODE_UUID" --push-id "$TEST_RECIPIENT" --dry-run
```

- Use [flow get](flow-detail.md) with the exact saved version UUID. Pass the chosen push node's `node_list[].id` as `--node-uuid`. For an A/B branch, identify its actual push node. The command never starts a flow or creates a test version.
- Supported nodes are `message_push`, `wechat_push`, `webhook_push`, `kakao_push`, `sms_push`, and `email_push`. See [task test-send](task-test-send.md) for the shared recipient, language, push environment, and Webhook options. Flow nodes have no `--exp-group-id` option.
- For `sms_push`, use the node's saved channel and selected language. Follow the [saved SMS test rules](infobip-sms.md#test-saved-sms-content) even if other senders are available.
- For marketing email, follow the [shared test link choices](email-test-unsubscribe.md). Pass `--unsubscribe-test-url` only for a default or custom link. Omit it to use the node's saved unsubscribe scope with project defaults. Use the original saved HTML or visual editor content.
- Use `--dry-run` before actual sending. A passing preflight confirms the saved content and configuration checks. Check the test inbox, device, or endpoint when verifying delivery. If the capability is unavailable, report the deployment gap.
