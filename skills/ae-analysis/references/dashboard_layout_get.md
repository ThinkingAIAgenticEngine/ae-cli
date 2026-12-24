# analysis dashboard-layout get

Capability id: `analysis.dashboard_layout.get`

Read every card on one analysis board before planning a batch. This operation does not save anything.

```bash
ae-cli analysis dashboard-layout get --project-id 1 --dashboard-id 22
```

Use the returned `reports_version` for [update](dashboard_layout_update.md) or [remove](dashboard_layout_remove.md). The 20-column grid uses zero-based coordinates. Cards are ordered by y then x. Keep each id as a string. A report uses "11", a note uses "note_11" and a tag uses "tag_11". For each card check name, type, editable, sizes, frame_size and x/y/w/h. When saved is false, the position is a suggestion. Repair only missing entries with update --mode repair. On malformed, duplicate or unknown entries, stop and inspect the error.

Use [dashboard-report get](dashboard_report_get.md) for chart and table settings. Use [report get](report_get.md) for the source query.

Do not use for executing reports or reading a BI dashboard.
