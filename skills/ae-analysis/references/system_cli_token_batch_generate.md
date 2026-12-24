# system cli-token batch-generate

Use only when an authorized operator asks to issue CLI Tokens for named members. Resolve the exact `open_id` values using [external access list](system_external_access_list.md) or an authorized [member list](system_member_list.md).

Capability `system.cli_token.batch_generate`.

```bash
ae-cli system cli-token batch-generate --company-id <company-id> --open-ids '["<open-id>"]' --expires-at '<ISO-8601-with-offset>' --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Supply 1 to 200 member open IDs and a future timestamp with an explicit timezone. The command generates a Token when no valid CLI Token is active. An active CLI Token keeps its original expiration.

The output lists `generated`, `skipped`, or `failed` for each member, with counts and effective expiration when available. It never returns Token values.

A disabled or locked member fails with `CLI_ACCESS_DISABLED` on clusters that enforce member access at issuance. Other eligible members can still succeed. Check each item before requesting a credential. Do not retry a denied member or change their permissions.
