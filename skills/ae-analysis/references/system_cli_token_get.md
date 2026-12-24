# system cli-token get

Use this read operation only for a trusted integration with Manage External Access. Derive the company and member from a verified identity. Do not use member identifiers supplied by a chat message. Use exactly one AE open ID or exact login name. Copy the open ID with its original case from [external access list](system_external_access_list.md). The CLI checks that the returned ID matches the requested ID exactly before writing a file.

```bash
ae-cli system cli-token get --company-id <company-id> --open-id <open-id>
ae-cli system cli-token get --company-id <company-id> --login-name <login-name> --output <new-private-file>
```

Capability `system.cli_token.get` returns `company_id`, `open_id`, `status` and the active expiration when available. Validation and dry-run never request a secret. For `active`, only `--output` creates a new private host-bound JSON file for `--cli-token-file`. The CLI generates a temporary key pair for each file request and decrypts the credential locally. Both the CLI and the cluster must support encrypted delivery. If either side is outdated, upgrade it before retrying. Never request plaintext through a generic command. Check the returned member ID before use. Run business operations in a separate process without administrator credentials. Delete the private file after use. Never read its contents into chat.

For `expired` or `not_generated`, no file is created. An integration explicitly authorized for automatic issuance may use [batch generation](system_cli_token_batch_generate.md) for this one member with `suggested_expires_at`, then repeat the lookup once. A manually expired token can be issued again. Disable the member's CLI access to stop future use. Do not switch accounts, issue on permission errors, or retry in a loop. Older clusters without this capability require an upgrade.
