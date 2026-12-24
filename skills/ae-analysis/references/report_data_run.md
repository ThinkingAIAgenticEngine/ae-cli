# analysis report-data run

Execute bounded inline data from one or more saved reports.

Typical closed loop: discover a saved report -> verify its definition -> resolve any unknown exact filter value with `analysis filter-value list` -> optionally resolve a physical route with `analysis query-cluster list` -> run -> inspect actual scope and warnings. Use query context only for a requested, supported follow-up action.

Routing: read [`analysis_data_retrieval.md`](analysis_data_retrieval.md) before choosing this `run` command instead of `report-data export`.

Do not use this command for full, unknown-size, larger than the current runtime synchronous maximum, or long-running report data; use `report-data export`.

This gateway report-data capability executes saved reports with model-specific overrides. Supported saved assets include [analysis models](ai_models.md) and tag reports. Use the saved definition to identify the model. The ad-hoc model registry excludes `tag`.

For event results, read [event totals by metric](ai_models/event.md#event-totals-and-comparison-columns). Check `row_metadata` when present. If unavailable, verify the definition before treating an Overview value as a total.

Before adding any query-condition override, reuse each report definition already read or call `analysis report get` for the missing `report_id` and branch on `data.model_type`:

| Saved report model | Valid query-condition overrides |
|---|---|
| `sql` | Only `--sql-params`. SQL time conditions must be saved `definition.params` items of type `part_date` or time and overridden there. |
| Non-SQL analysis model | `--filters`, `--group-by`, `--start-time`, `--end-time`, `--time-granularity` |
| `tag` | No generic report-data override. Execute the saved tag definition or use `analysis history-tag-data run` for a tag-specific view. |

Command:

```bash
# Non-SQL analysis report
ae-cli analysis report-data run --project-id <project_id> --report-ids '[1001]' --filters '{"relation":"and","items":[{"field":{"name":"country","type":"user_property"},"operator":"eq","values":["US"]}]}' --start-time 2026-07-01 --end-time 2026-07-09 --preview-rows 20

# SQL report, after analysis report get confirms a selector option has options[].name=Production
ae-cli analysis report-data run --project-id <project_id> --report-ids '[2001]' --sql-params '[{"name":"environment","value":"Production"}]' --preview-rows 20

# Explicit local-time mode (not UTC+99)
ae-cli analysis report-data run --project-id <project_id> --report-ids '[1001]' --zone-offset 99 --preview-rows 20

# One physical slave query cluster
ae-cli analysis report-data run --project-id <project_id> --report-ids '[1001]' --cluster-query-scope SLAVE --slave-cluster-id jp --preview-rows 20
```

Input also accepts optional `cluster_query_scope` and conditional `slave_cluster_id`. Omit both for current-self data. Use `GLOBAL` only for explicit cross-cluster aggregation; use `SLAVE` with exactly one ID returned by `analysis query-cluster list`. SQL reports reject `GLOBAL`. Omit `--preview-rows` to use each report model's current cluster synchronous limit; explicit values must not exceed the runtime model limit. Agents should normally pass 100. `--timeout-seconds` accepts 1–180. The deployment may apply a shorter synchronous budget. Use `export` for longer runs.

For each saved path report queried through this command on deployments with company-controlled path limits, the current company settings determine the graph's maximum steps and nodes per step. The run and its supported drilldown use those settings even for existing reports. `--preview-rows` can further reduce the number of real nodes returned per step. See [path limits](ai_models/path.md#path-limits).

Timezone contract:

- Omit `--zone-offset` to match the report UI for the current user. The backend uses that user's selected timezone when it is available for the project, otherwise the project default.
- Pass a fixed UTC offset enabled in the project, from `-12` through `14` hours. For example, `--zone-offset 5.5` means UTC+05:30.
- Pass `--zone-offset 99` for local-time mode: event timestamps retain their reported local time instead of being converted to one fixed UTC offset. `99` is a mode identifier, not `UTC+99`.
- The option changes only this execution. It does not update the saved report or the user's UI preference.

Override model:

- `filters`: AI-facing intent object `{relation:"and|or", items:[{field:{name,type?}, operator, values?}]}`. `field.type` supports `event_property`, `user_property`, `cluster`, and `tag`; omit it only when the field name is unambiguous. Use field names from `analysis report get` definition output or metadata commands. Do not pass raw QP fields such as `taFilters`, `junctionKind`, `columnName`, `tableType`, or `selectType`.
- `group-by`: AI-facing intent array `[{field:{name,type?}}]`. Use the same field model and tag snapshot options as report definitions. Put `cluster_date_policy` beside `field` and supply `specified_cluster_date` only for SPECIFIED. This applies to filter and group overrides. Do not pass raw `TaGroupByVo`. Time granularity is controlled by `--time-granularity`, not by `--group-by`.
- `sql-params`: SQL report dynamic parameter value overrides. First read `analysis report get`; saved SQL params are exposed as AI-facing `definition.params`. Every name must exist in every target SQL report because one batch shares the override. Send only override values for existing parameter names: `[{"name":"environment","value":"Production"}]`, `[{"name":"server_id","operator":"contains","value":"s1"}]`, `[{"name":"level","operator":"eq","values":["42"]}]`, `[{"name":"amount","operator":"between","values":["10","20"]}]`, `[{"name":"part_date","start_time":"2026-07-01 00:00:00","end_time":"2026-07-09 23:59:59"}]`, or `[{"name":"part_date","recent_day":"1-7"}]`. Time fields require a saved `part_date` or time parameter. Operators `eq`/`in`, `neq`/`not_in`, and `between` use `values`; comparison/like/contains operators use single `value`. Do not send definition fields such as `type`, `options`, or `use_timezone`; change them through report update.

Selector runtime contract:

- Find the matching selector in the live `data.definition.params` returned by `analysis report get`.
- The override object still uses the field named `value`, but its content must be the exact UI label from that selector's `options[].name`, including case and punctuation.
- Never put `options[].value` in the runtime override. That field is the saved SQL expansion fragment, not the runtime selector name. For example, if an option is `{"name":"Production","value":"AND is_dev = false"}`, send `{"name":"environment","value":"Production"}`, not the SQL fragment.
- Do not guess from a stale knowledge-base snapshot and do not automatically translate ambiguous labels. Re-read the live report definition. If execution returns `INVALID_REPORT_DEFINITION` with `selectorName invalid`, correct the override from `options[].name`; do not repeat the unchanged request.

A homogeneous SQL request that includes `filters`, `group_by`, `start_time`, `end_time`, or `time_granularity` fails with `INVALID_OVERRIDE_FOR_MODEL`. A homogeneous non-SQL request with `sql_params` also fails. Mixed-model batches are best-effort: data still returns and `meta.warnings[]` uses `OVERRIDE_IGNORED_FOR_MODEL`, `model_type`, `report_ids`, and `ignored_fields` to identify fields that did not apply. Do not discard these warnings.

For a SQL report query, pass the requested value overrides directly through `--sql-params`; omit it when the saved defaults are requested.

Output is the gateway envelope. When at least one report exposes a follow-up action, `data` contains bounded inline report result items plus `query_context_id` and compact `sources[]` summaries. Each source includes `effective_zone_offset`, the timezone value actually used for that query. When `zone_offset` is omitted, this is the resolved current-user timezone when available, otherwise the project default; when `zone_offset` is explicit, this is its resolved effective value. SQL-only and otherwise non-drillable results omit query context entirely. Use `analysis query-context get` to read the selected source's full coordinate options.

`meta.actual_cluster_query_scope`, optional `meta.actual_slave_cluster_id`, and `meta.cluster_query_scope_source` describe the actual physical route. Verify them before comparing or drilling down. An empty batch or report result with no rows is a successful query: it means the requested time range has no data. The command fails only when every returned report entry contains an explicit execution error.

Only when the user requests a supported follow-up action, read [`analysis_drilldown_contract.md`](analysis_drilldown_contract.md). Call `analysis query-context get`, select only its returned row/column/metric options, and call only the advertised event, entity, or result-cluster action. Do not pass raw QP.
