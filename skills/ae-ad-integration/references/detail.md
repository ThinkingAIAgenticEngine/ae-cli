# analysis ad-integration detail

Use only when the user needs the configuration, date limits or latest execution of a specific existing plan. Use [list](list.md) to find a plan ID.

```bash
ae-cli analysis ad-integration detail --project-id "$PROJECT_ID" --id "$ID"
```

Capability ID: `analysis.ad_integration.detail`.

The response follows the Web plan detail structure. Credential values in `source` and `extra_params` are masked. The top-level `token` uses the Web mask. Avoid sharing unrelated configuration in the answer.

Read the manual pull rules from `view_config.regular`. A `limited_date_range` of `"1,90"` allows dates from 90 days ago through yesterday, inclusive. Optional `max_pull_days` counts both endpoints. The top-level `date_range` describes the schedule.
