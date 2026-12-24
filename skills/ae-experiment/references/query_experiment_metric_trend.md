# experiment report metric-trend

Query experiment metric trend report.

```bash
ae-cli experiment report metric-trend --project-id 1 --exp-id exp_123 --metric-id metric_1 --start-time 2026-07-01 --end-time 2026-07-07
```

Required flags: `--project-id`, `--exp-id`, `--metric-id`, `--start-time`, `--end-time`.
Optional: `--request-id`, `--force-refresh`.

Response shape: `data.report`, with recursively snake_case keys. Preserve `request_id` for cancellation via `capability run experiment.query.cancel`.

Read `data.report.data`. Match `x[i]` to the overall row `total[i]` and group rows `values[i][j]` in `exp_group_list` order. Locate columns by the exact strings in `headers` (such as `metricMean` and `sampleSize`). These are string values and retain camelCase.

Each date covers the [report phase](query_experiment_report_summary.md) through that date. Check `data.report.report_phase` and count behavior from each user's first entry in that phase. The requested range selects dates to display. Do not sum daily snapshots, average group means or interpret these counts as daily active users.

- Read `metricValue` using the configured metric definition and use `metricMean` directly. For a purchase sum of 5 across 10 entrants the mean is 0.5, including non-buyers. A configured ratio may already return 0.5 in both columns. Do not divide it again.
- Apply the [summary comparison rules](query_experiment_report_summary.md) per date, including the units of `liftPercentage` and the zero-sample checks. Preserve explicit percentage strings.
- An all-null row is missing data. Leave a gap and identify the affected dates. Do not fill with zero or carry forward a prior result. Compare with the summary only at matching cutoffs.
