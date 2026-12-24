# Analysis query results

Use this reference for analysis query results: ad-hoc, saved reports/boards, BI charts, detail, drilldown and member data. Asset lists, metadata catalogs and configuration commands use their own references.

## Run or export

Use `run` for bounded results. For full, unknown-size, over-limit, long-running or timed-out data, select the matching `export --output <file>` and read [export handling](analysis_data_export.md). A complete `run` result saved for local calculation does not need an export.

Normally pass `--preview-rows 100`; omit it to use the model's configured synchronous limit. An explicit value must fit that runtime limit. Member list commands are the exception: omission returns at most 1000 rows. Summary rows do not consume business-row slots. Detail, drilldown and member previews have no row pagination; `has_more=true` requires export when complete data is needed. Use returned `has_more`, not the number of rows alone, to decide completeness.

Keep `meta.request_id` for caller correlation. When a synchronous query returns `meta.execution_request_id`, use that ID to correlate this execution with server traces. A retry can keep the same caller request ID while receiving a new execution ID.

Saved history-tag reports allow at most 1000 tag-value groups per preview. Their native result keeps `x`, `y`, and `union_groups`; `returned_rows` counts the returned tag-value groups, excluding the total-user record, and `has_more` compares that count with the exact total `group_num`.

## Preserve and interpret results

For discovery, keep only identity, name, match evidence and paging fields once the response shape is known. For `analysis asset search` use `--jq '.items |= map({asset_type,asset_id,asset_name,matched_queries,matched_fields,rank_reasons,authentication_status})'` to narrow each item while retaining the other directory fields. Check the actual command schema first. Retain any additional scope, status or completeness fields it returns. Never drop partial failures, preview limits or warnings. For query results keep titles, metric order, row metadata, group keys, units and effective scope together. Never aggregate a truncated preview as a full result.

Use the tool response directly for bounded query data and small metadata search results. Save original JSON only when the user requests a file or necessary local processing requires one.

When saving a result, follow the [JSON redirection rule](../SKILL.md#global-ae-cli-rules) and retain stderr separately for diagnostics. Use the CLI exit status reported by the tool. Do not append `; echo "EXIT:$?"` because the shell would report echo's exit status. Process saved JSON only after the CLI command succeeds. On failure, read the structured error from stderr and correct the reported input before resubmitting.

If result files already exist, the optional reader can inspect all needed files together, including event and retention:

```bash
python3 <skill-directory>/scripts/read_results.py event.json retention.json
```

`<skill-directory>` is the directory of the `ae-analysis/SKILL.md` already loaded. Result paths are relative to the current working directory. The reader reports status, scope, warnings, resolved bindings, titles, values and row/column metadata together; use that view directly.

- The view defaults to 40 rows and 40 columns per file. It already bounds output; keep its complete JSON output so the truncation indicators remain visible.
- `data.rows[i]` pairs with `data.row_metadata[i]`; an array cell is `data.rows[i][j]`. Preserve column indexes and repeated titles. Event totals and comparison blocks are described in [event results](ai_models/event.md#event-totals-and-comparison-columns); retention row types and Dn columns in [retention results](ai_models/retention.md#returned-rows).
- `local_view.rows_omitted` and `local_view.truncations` mean the local display omitted content. Increase `--rows`/`--columns` or read the required cells from the same original file. This is separate from upstream `data.has_more`; changing the display needs no new business query.
- For non-tabular results, use `local_view.structure` and `omitted_data_keys` to read the needed paths from the original file. The reader's exit status reports file-reading success; each `ok`/`error` reports query success.

CLI `--jq` starts at the business payload (`--jq '.rows'`); external jq starts at the saved envelope (`jq '.data.rows' query.json`). A null projection alone does not establish empty data. On `OUTPUT_PROJECTION_FAILED`, stdout retains the original `data` and `meta` in an error envelope and the CLI exits non-zero. Fix the local projection using that returned data.

## Local calculation

Compute only the missing requested values, together, and print them. Select measure cells by the actual titles, dates and scope; keep labels and IDs as strings. For JSON numeric literals and numeric strings:

```python
import json
from decimal import Decimal

# Set response_json to the actual returned JSON text before running this example.
data = json.loads(response_json, parse_float=Decimal)["data"]
# Select the measure cell from the returned row/column structure.
value = Decimal(str(data["rows"][row_index][column_index]))
```

Convert selected cells before summing or dividing; handle missing values and a zero denominator. The reader displays decimal numbers as strings; calculate from the original JSON. Print Decimal output with `json.dumps(..., default=str)`. Correct a local calculation using the same data and reuse completed values.

## Cache policy for report and ad-hoc data

Apply this policy to inline queries that expose `--use-cache`. [Dashboard report export](dashboard_report_data_export.md) runs fresh by default. Pass `--use-cache true` to opt in when a valid, complete snapshot is available for the supported report.

For an ordinary query, omit `--use-cache`; the default permits cache reads but does not prove a cache hit. Use `--use-cache false` for an explicit request for fresh data, refresh or recomputation, bypass/disable cache, newly updated data, or comparison with a freshly refreshed analysis UI. “Latest” or “current” only implies this when it means data freshness, not a time window.

If the user reports that the result differs from the analysis UI, repeat the same semantic query exactly once with `--use-cache false`. Keep the project, definition, filters, time range, timezone and cluster route. Explain that cache policy or refresh timing may account for a difference. Claim a cache hit or miss only from explicit backend evidence.

## Query safety and delivery guardrails

Apply these guardrails across data queries and analytical deliverables:

- **Confirmed untracked or out-of-scope requests (zero business queries):** When authoritative project semantics, project background, or verified metadata confirms that a requested metric, entity, or module is untracked or outside project capability, state that boundary directly in the opening paragraph and execute zero business data queries. Never present an unrelated proxy as if it answered the request.
- **Lock entity granularity and approved filters:** Aggregate on the authoritative primary-entity merge key from confirmed semantics when defined; otherwise use the verified entity key matching the requested granularity from live reports or metadata. Never substitute a lower-level proxy (such as a cluster, instance, sub-account, or device) for a higher-level parent entity, and never replace approved inclusion/exclusion filters with ad-hoc name-based heuristics.
- **Inspect live report definitions before querying:** Before relying on any saved report or dashboard, verify its live internal events, filters, dimensions, parameters, and time window (`analysis report get` / `analysis dashboard get`) to intercept misleading/invalid reports whose title diverges from their actual definition as well as backend auto-generated snapshots.
- **Equal-length windows and complete aggregation:** Compare complete, equal-length, non-overlapping periods and label any incomplete current day separately. Whenever `has_more=true` and complete totals, rankings, or cross-period entity lists are required, export the full dataset (`export --output <file>`) or compute complete server-side aggregation rather than calculating from truncated previews.
- **100% same-scope, same-source delivery:** Prose, tables, and charts must share the exact same metric definition, filter scope, entity key, time window, and source query. Never mix unfiltered overall totals into a filtered-scope report or blend incompatible definitions across text and visuals.
- **Concise audit footnote:** Close data-analysis deliverables with a compact audit footnote stating the metric definitions, asset/report IDs (or query source), applied filters, effective time window and timezone, and known limitations or missing dimensions.

## Follow-up

When the user needs a follow-up action advertised in synchronous `sources[]`, read [the drilldown contract](analysis_drilldown_contract.md). Use the returned `query_context_id` and original project ID. An export file provides data, not selectable drilldown coordinates.
