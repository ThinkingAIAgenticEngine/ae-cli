# system cli-access set-default

Use only when an operator requests a new default for future members of the caller's company. Use `batch-update` to change the access of named existing members.

Capability `system.cli_access.set_default`.

```bash
ae-cli system cli-access set-default --company-id <company-id> --enabled false --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Use the explicit value `true` or `false` for `--enabled`. The response returns the new default. Existing members retain their effective CLI access.
