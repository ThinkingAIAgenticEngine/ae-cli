# system cli-query-quota batch-set

Use only to set the same daily limit for the selected company members. Do not use this to reset current usage.

Capability `system.cli_query_quota.batch_set`.

```bash
ae-cli system cli-query-quota batch-set --company-id <company-id> --open-ids '["<open-id>"]' --daily-limit 100 --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Pass exactly one of `--daily-limit` or `--unlimited`. Numeric limits are at most 2147483647. Zero is permitted for one member. A numeric limit for multiple members starts at one.

The output lists updated or failed members, counts, and current quota metadata when available. The command preserves the day's existing usage.
