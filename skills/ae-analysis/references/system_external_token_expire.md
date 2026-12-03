# system external-token expire

Use only when the operator asks to immediately invalidate one member's Token. Use `set-expiry` for a future expiration change.

Capability `system.external_token.expire`.

```bash
ae-cli system external-token expire --company-id <company-id> --open-id <open-id> --type cli --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Other supported types are `openapi` and `mcp`. The response identifies the member and Token type for the completed operation. Read the updated status with [external access list](system_external_access_list.md).
