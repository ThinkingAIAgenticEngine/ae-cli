# system cli-access batch-update

Use only when the operator wants to apply the same explicit CLI access setting to named existing company members. The new-member default is a separate setting.

Capability `system.cli_access.batch_update`.

```bash
ae-cli system cli-access batch-update --company-id <company-id> --open-ids '["<open-id>"]' --enabled false --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Supply 1 to 200 member open IDs and explicit `true` or `false`. The result `affected_count` gives the number of targeted members. Check effective access with [external access list](system_external_access_list.md).
