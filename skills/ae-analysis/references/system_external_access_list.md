# system external-access list

Use only when a company operator needs member CLI access, Token status, or expiration. Use `system member list` for member identity and project membership.

Capability `system.external_access.list`.

```bash
ae-cli system external-access list --company-id <company-id> --query '<login-or-display-name>' --page 1 --page-size 20
```

The result contains `items`, `total`, `page`, and `page_size`. Each item exposes the member identifier, CLI access and its source, and status and expiration for CLI, OpenAPI, and MCP Tokens. The response contains metadata only.

Use `--cli-status`, `--openapi-status`, and `--mcp-status` independently with `not_generated`, `active`, or `expired`. Leave a filter absent to include every status.
