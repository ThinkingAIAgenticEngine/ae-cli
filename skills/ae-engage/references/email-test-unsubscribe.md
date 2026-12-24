# Marketing email test links

Use this workflow for AWS SES marketing content in a channel, a saved operation task or a saved
Flow email node. Skip it for transactional email and plain-text channel connection tests.
Reuse the verified channel type (`emailType` in its parsed config). For saved content, a
preflight reporting `unsubscribe_scope` or a missing marketing body page also identifies
marketing email. Do not require channel editing permission for a task or node test.

## Ask once per batch

Ask “Which unsubscribe link should this test email use?” in the user's language. Use the
host's single-choice control when available, or present the same options in chat, in this order.

1. **Use the default test URL.** Use `https://www.example.com` for layout and navigation.
2. **Use the URL configured for the project.** Verify real unsubscription using a dedicated
   test account. Opening or confirming the link can change the account's subscription.
3. **Enter a custom test URL.** Use the supplied HTTPS address. If the link is bound to a
   user or contains a valid token, opening or confirming it can change that user's subscription.

Warn that the email client's unsubscribe button can still trigger a real unsubscribe with
**all three choices**. The choice only affects the body link. Keep the existing Header rules.

If the user already specified a choice, use it directly. Otherwise wait for their selection.
Never infer consent from a preselected option. Stop on cancellation. Reuse the choice for
all requested A/B variants and languages in this batch only. If a custom address is missing,
ask only for that address. Require an absolute HTTPS URL without credentials, fragments,
control characters or template expressions. For a literal apostrophe, ask for a URL with
`%27` in its place. Show only the hostname in summaries. Never print full custom URLs,
tokens, recipient addresses or raw channel preflight payloads.

## Apply the choice

| Choice | Channel content test | Saved task or Flow node test |
|---|---|---|
| Default | Copy the body and use the default test URL | `--unsubscribe-test-url https://www.example.com` |
| Project | Keep `href="{{unsubscribe_url}}"` | Omit `--unsubscribe-test-url` |
| Custom | Copy the body and use the supplied URL | `--unsubscribe-test-url "$TEST_URL"` |

- For [channel tests](channel-test-send.md), replace only `href="{{unsubscribe_url}}"` in the
  copied `--content-list` for a default or custom link. HTML-escape the URL for the attribute.
  Preserve other links, Liquid and editor settings. Add no project parameters, identifiers
  or tokens. The project option uses project-wide scope. Channel preflights can echo the
  entire body. Use `--jq '{valid, dry_run}'` with `--dry-run` or `--validate` to limit output.
- For a [task](task-test-send.md) or [Flow node](flow-node-test-send.md), use its own command.
  Hermes reads the original template, validates its unsubscribe anchor and preserves the saved
  scope and group. Never edit the draft or project settings or switch to a channel test.
- If the saved anchor is missing, explain how to add `<a href="{{unsubscribe_url}}">Unsubscribe</a>`
  to the HTML or add an unsubscribe component. A temporary URL still requires this anchor.
- A missing project body page permits default and custom links. If the user chose the project
  link, guide them to Email Unsubscribe Settings on the email channel page or offer the other
  choices. Never switch automatically. Korean marketing still requires a valid Header endpoint.
- If Hermes rejects `unsubscribe_test_url` as unknown, report that the deployed Hermes version
  needs an upgrade. Do not retry without the flag. If a channel rejects a literal link, report
  its rejection and let the user decide whether to test the project link.

Run `--dry-run` with the selected arguments for each requested variant before sending.
Only send variants that passed preflight. Keep the same recipient, language, group and link.
Send only to authorized test recipients when the user explicitly requests delivery.
Report each variant separately. A preflight sends nothing. SES acceptance does not prove
inbox delivery. For default or custom links state that real project unsubscription was not
verified. Remind the user about the email client's unsubscribe button.
