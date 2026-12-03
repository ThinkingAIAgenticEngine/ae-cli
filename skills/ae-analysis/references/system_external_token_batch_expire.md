# system external-token batch-expire

Use only when the operator has selected the exact members and Token types to invalidate immediately. Use the expiration command for a future date.

Capability `system.external_token.batch_expire`.

```bash
ae-cli system external-token batch-expire --company-id <company-id> --open-ids '["<open-id>"]' --types '["cli","openapi"]' --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Select 1 to 200 member open IDs and a nonempty JSON array containing `cli`, `openapi`, or `mcp`. The output `affected_count` counts Token records, not members. Use [external access list](system_external_access_list.md) for readback.
