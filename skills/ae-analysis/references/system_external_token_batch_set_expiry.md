# system external-token batch-set-expiry

Use only when the operator wants to set a shared future expiration across selected active Tokens. The batch operation follows the page and supports `cli`, `openapi`, and `mcp`. Missing or expired Tokens are not reactivated.

Capability `system.external_token.batch_set_expiry`.

```bash
ae-cli system external-token batch-set-expiry --company-id <company-id> --open-ids '["<open-id>"]' --types '["cli","mcp"]' --expires-at '<ISO-8601-with-offset>' --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Supply 1 to 200 member open IDs, the JSON array of Token types, and a future timestamp with an explicit timezone. The output `affected_count` counts updated active Token records. The command keeps existing Token values.

When company CLI auto-renewal is off, including your own member ID and the `cli` type rejects the entire batch with `CLI_SELF_EXPIRY_FORBIDDEN`. No member or Token type in the batch is updated. Use the web console for an authorized change to your own CLI Token.
