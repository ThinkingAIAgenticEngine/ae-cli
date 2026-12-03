# system cli-access get-default

Use only when the operator needs the company-wide default for new members. Use [external access list](system_external_access_list.md) for a member's effective CLI access.

Capability `system.cli_access.get_default`.

```bash
ae-cli system cli-access get-default --company-id <company-id>
```

The response `enabled` describes the new-member default. An existing member can have a different effective value.
