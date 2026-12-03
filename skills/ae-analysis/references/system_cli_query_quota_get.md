# system cli-query-quota get

Use only to inspect the daily CLI query quota and usage for one company member. Do not use this to check Token validity or company-wide usage.

Capability `system.cli_query_quota.get`.

```bash
ae-cli system cli-query-quota get --company-id <company-id> --open-id <open-id>
```

The result returns `daily_limit`, `used`, `reset_at`, and `timezone`. A `null` limit means unlimited. Zero blocks counted calls.
