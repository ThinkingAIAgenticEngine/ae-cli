# analysis ad-integration pull

Use only when the user requests a one-time pull for an existing plan and a known date range.

Replace the shell variables in the example with verified values.

```bash
ae-cli analysis ad-integration pull --project-id "$PROJECT_ID" --id "$ID" \
  --start-date "$START_DATE" --end-date "$END_DATE"
```

Capability ID: `analysis.ad_integration.pull`.

The CLI reads [detail](detail.md) automatically before validation, dry-run or submission. The host must support that read and the caller needs view access as well as permission to pull. Dates use the local calendar of the CLI machine, as the Web picker uses the browser's local calendar. If a range exceeds the limits, report the allowed range or day count. Keep the requested dates unchanged unless the user approves a different range.

Use calendar dates in `YYYY-MM-DD` format with the start on or before the end. To preview the request, add the global `--dry-run` flag. A successful submission returns `request_id` after the scheduler accepts it. Save the ID as `REQUEST_ID` for the next command.

Query the request immediately with `result`. It may return `pending` with a null `job_id` until the worker writes its first execution record.
