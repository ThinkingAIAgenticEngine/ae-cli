# system ip-whitelist update

Use `system.ip_whitelist.update` only when the user explicitly requests a company CLI/MCP allowlist change. It requires Manage External Access for the caller's own company. Web and OpenAPI access are unaffected.

1. [Read the policy](system_ip_whitelist_get.md) and use its exact `revision`. To add or remove an address, start from the complete saved list and preserve all unrelated entries.
2. Preview the requested operation with `--dry-run`. Enabling replaces the entire list with 1 to 1000 distinct IPv4, IPv6 or CIDR entries. Disabling retains the saved list and takes no `--entries`.

```bash
ae-cli system ip-whitelist update --company-id <company-id> --revision <revision> --enabled true --entries '["192.0.2.7","2001:db8::/64"]' --dry-run
ae-cli system ip-whitelist update --company-id <company-id> --revision <revision> --enabled false --dry-run
```

3. Review the company, the enabled state, and all additions and removals. Warn if the resulting list excludes the intended CLI or MCP network, including the current exit IP. Never add an IP automatically. Obtain explicit user confirmation before replacing `--dry-run` with `--yes`.
4. Check the returned `enabled`, `entries`, and new `revision`. Allow about five seconds for other services to refresh. On `EXTERNAL_IP_REVISION_CONFLICT`, read again and confirm the revised change. Never retry a stale replacement automatically.
