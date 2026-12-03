# system openapi-scope update

Use only when an authorized operator asks to replace the company's entire OpenAPI path selection. Read [the current scope](system_openapi_scope_get.md) and confirm the full resulting selection before submitting.

Capability `system.openapi_scope.update`.

```bash
ae-cli system openapi-scope update --company-id <company-id> --paths '["<registered-path>"]' --dry-run
```

Run the command with `--dry-run` first. Review the company, targets, and requested change, then use `--yes` only after explicit user confirmation. Preflight does not change state.

Pass a JSON array of exact registered paths. `--paths '[]'` applies an explicit empty company policy, which allows no paths through that policy. Omitting `--paths` is invalid.

The output returns `configured`, `available_paths`, and `selected_paths` after applying the replacement.
