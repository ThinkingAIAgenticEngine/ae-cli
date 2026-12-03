# system openapi-scope get

Use only when the operator asks to inspect the company OpenAPI path policy. Personal Token availability and per-member CLI access are separate settings.

Capability `system.openapi_scope.get`.

```bash
ae-cli system openapi-scope get --company-id <company-id>
```

The response returns the valid paths in `available_paths` and the current selection in `selected_paths`. `configured=false` means the company is using the system default.
