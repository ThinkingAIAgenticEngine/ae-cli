# experiment report sample-size

Query experiment sample-size report.

```bash
ae-cli experiment report sample-size --project-id 1 --exp-id exp_123 --start-time 2026-07-01 --end-time 2026-07-07
ae-cli experiment report sample-size --project-id 1 --exp-id exp_123 --start-time 2026-07-01 --end-time 2026-07-07 --by-hour true
```

Required flags: `--project-id`, `--exp-id`, `--start-time`, `--end-time`.
Optional: `--request-id`, `--force-refresh`, `--by-hour`.

Response shape: `data.report`, with recursively snake_case keys. Preserve `request_id` for cancellation via `capability run experiment.query.cancel`.

Read `data.report.data`. Match each `x[i]` with `total[i]` and `values[i]` in `exp_group_list` order. The `total` entry in `x` is a rollup. Exclude it when summing time buckets.

Daily or hourly counts measure first entries within the [report phase](query_experiment_report_summary.md) returned in `data.report.report_phase`. A user exposed in testing can enter again during formal delivery. A bucket with zero entries can still have active participants and a nonzero cumulative sample. For example, 160 first entries followed by 40 and then 0 give cumulative counts of 160, 200 and 200 when measured from experiment start.
