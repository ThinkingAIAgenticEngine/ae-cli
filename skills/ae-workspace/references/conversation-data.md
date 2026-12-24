# Read-only page data inspection

Inspect current page datasets and freshness without modifying the page or starting a refresh:

```bash
ae-cli workspace page data --workspace-id <space> --page-id <page>
```

Flags: `--page-id` (required), `--workspace-id` (or `--space`), `--conversation-id`. Report only verified dataset values and source freshness returned for the current caller.
