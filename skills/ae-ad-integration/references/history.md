# analysis ad-integration history

Use only when the user needs past executions for one specific ad integration plan.

Replace the shell variables in the example with verified values.

```bash
ae-cli analysis ad-integration history --project-id "$PROJECT_ID" --id "$ID" \
  --page-num 1 --page-size 20
```

Capability ID: `analysis.ad_integration.history`.

History returns `items`, `total`, `page_num`, and `page_size`, with one item per execution job. Records are newest first and include both `manual` and `scheduled` trigger types. The defaults are page 1 and 20 entries. The page size limit is 200. Older and scheduled records can have an empty `request_id`. Submitted requests without a job ID are excluded from both the history items and total.

Use `result` when the exact request ID is available.
