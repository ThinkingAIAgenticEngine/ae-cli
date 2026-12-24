# experiment report summary

Query experiment report summary.

```bash
ae-cli experiment report summary --project-id 1 --exp-id exp_123
```

Required flags: `--project-id`, `--exp-id`. Optional: `--force-refresh`.

Response shape: `data.report`, with recursively snake_case keys.

Check `data.report.report_phase` on all three reports. The server selects
`test` while testing and `formal` otherwise. Test data starts at `test_start_time`
and excludes the test cutoff. After a manual stop the pending experiment has
no formal samples yet. Formal results start at the effective formal start,
including users exposed again in that phase. Never combine different phases
or infer the phase from dates. Older servers can omit the phase.

Read `data.report.data_date` and check `latest_calculation_failed` before describing freshness. An ended experiment can have an earlier report cutoff. Compare each treatment with its control for the same metric.

- For zero `sample_size`, report the count and mark the group's metric and comparison unavailable, even if an older report returns zero, −100% or `insignificant`. Exclude empty groups from winner selection. If the control is empty, retain observed treatment metrics but omit comparisons.
- With samples, a measured zero is valid. A missing mean is unavailable. A zero control mean makes relative lift undefined.
- `lift_percentage` is already scaled. Display `66.6667` as 66.67%. The confidence interval describes the absolute treatment minus control difference in metric units. For a rate expressed as a fraction, 0.02 equals 2 percentage points.
- Use the returned `significance` and metric goal direction. A decrease may be beneficial. Only `insignificant` indicates a completed non-significant test for a valid comparison. If the test is unavailable, keep the observed values and avoid declaring a winner or guessing the reason.
