# system external-token set-expiry

Use only when the operator requests an expiration change for one active CLI or OpenAPI Token. A missing or expired Token requires generation. Use the batch expiration setting for MCP.

Capability `system.external_token.set_expiry`.

```bash
ae-cli system external-token set-expiry --company-id <company-id> --open-id <open-id> --type openapi --expires-at '<ISO-8601-with-offset>' --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Supply a future expiration with a timezone. The output returns the member, Token type, and resulting expiration. The existing Token value is retained.

When company CLI auto-renewal is off, a CLI request to change your own CLI Token expiration fails with `CLI_SELF_EXPIRY_FORBIDDEN`. Use the web console for an authorized change.
