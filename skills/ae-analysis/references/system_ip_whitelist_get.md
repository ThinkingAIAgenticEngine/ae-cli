# system ip-whitelist get

Use `system.ip_whitelist.get` only when inspecting the company's CLI and MCP IP allowlist. The caller needs Manage External Access for their own company. For member access settings, use [external access list](system_external_access_list.md).

```bash
ae-cli system ip-whitelist get --company-id <company-id>
```

The response includes `enabled`, `entries`, `revision`, and `current_ip` (when available). The last field identifies this request's network exit, which may differ from the browser or the user's workstation. A disabled policy can still contain saved entries.

For changes, use [ip-whitelist update](system_ip_whitelist_update.md). If CLI access is denied, use an allowed network or ask an administrator to check External Access Management in the web app.
