# `path` AI-facing definition

Shared input: [common building blocks](../ai_models.md#common-building-blocks).

Use for behavior paths before or after a source event.

`path.included_events` is required and must be non-empty. Include `path.source_event` and choose the remaining events from the user's requested path scope and confirmed event names.

```json
{
  "time_range": {"mode": "previous", "unit": "day", "value": 7},
  "filters": [
    {"field": {"name": "account_id", "type": "user_property"}, "operator": "exists"}
  ],
  "relation": "and",
  "path": {
    "source_event": "purchase",
    "included_events": ["view_product", "add_to_cart", "purchase"],
    "session_interval": 30,
    "session_unit": "minute",
    "direction": "forward"
  }
}
```

`direction=forward` asks what users do after `source_event`; `direction=backward` asks what users did before it. Do not send original-QP fields such as `source_type` or `event_names`.

Path `filters` are global member filters compiled to the original QP `user_filter`. They support `user_property`, `cluster`, and `tag`, but not `event_property`. Do not move a user filter into the source event's event-property filter.

Path session timeout accepts only these unit/value ranges:

- `second`: `1..999`
- `minute`: `1..999`
- `hour`: `1..24`

Do not use `day`. Express one day as `session_interval=24` with `session_unit=hour`.

Property types come from project metadata. If resolution says a field is an `event_property`, never relabel it as `user_property` just to satisfy the path schema. Remove the unsupported global filter, choose a model that supports event-property filtering, or ask the user to clarify the intended constraint. A familiar name such as `channel` is not universally an event or user property across projects.

## Result

`data.result.nodes` and `data.result.links` are two-dimensional arrays grouped by path level. Each outer item is a list; iterate the level first, then its node or link objects:

```python
# response is the parsed CLI JSON envelope.
result = response["data"]["result"]
for level in result["nodes"]:
    for node in level:
        print(node["id"], node["event_name"], node["times"])
for level in result["links"]:
    for link in level:
        print(link["source"], link["target"], link["times"])
```

For path analysis, `preview_rows` applies a separate display cap per path level. A synchronous preview keeps real nodes up to the smaller of `preview_rows` and the query's node limit per step, then combines overflow nodes into `more`. `result.nodes` retains the synthesized `more` node for graph structure and drilldown coordinates. The top-level `returned_rows` counts real business nodes actually returned across all levels. It excludes synthesized `more` nodes and the real nodes folded into them. The count may still exceed `preview_rows` because the boundary applies independently to each level. `has_more=true` means at least one level contains real nodes folded into `more`. A linear multi-level path can return more real nodes than `preview_rows` with `has_more=false`.

## Source filters and event splits

`path.source_filters` selects source-event occurrences using event-property leaves (`event_property_name`, `operator`, and string `values`) or recursive `items`/`relation` groups. `path.source_filter_relation` combines the top-level source filters. Global `filters` still accept only user properties, tags, and clusters; nested groups and supported relative-time conditions are preserved.

`path.event_splits` splits individual included events into property-value nodes:

```json
{
  "source_filters": [{"event_property_name": "amount", "operator": "gt", "values": ["10"]}],
  "event_splits": [{
    "event": "purchase", "event_property_name": "amount",
    "bucket_mode": "custom", "bucket_boundaries": [10, 100]
  }]
}
```

Each split event must occur in `included_events` and can appear only once in `event_splits`. Numeric bucket, array grouping, and time granularity options follow the shared dimension contract. Retention-only filter phase and dimension options are invalid for path analysis. Report reads preserve source filters and event splits for subsequent updates.

## Path limits

`analysis adhoc run` accepts optional `definition.path.max_steps` (1–30, default 10) and `definition.path.max_nodes_per_step` (7–30, default 7).

For saved writes, inspect the path model branch of the connected server's `analysis.report.create` or `analysis.report.update` capability. Omit each limit field excluded by the write schema. On deployments with both company-controlled limits, writes reject either field and `analysis report get` omits both, including for reports with limits saved by an older version. When editing a definition on an older server, preserve any returned limit that the update schema still accepts unless the user wants to change it.

On deployments with both company-controlled limits, each saved path report queried directly through `analysis report-data run` or `analysis report-data export` uses the current company settings `behavior_path_view_col_limit` for steps and `behavior_path_view_row_limit` for nodes per step. Supported drilldown uses the limits from the run's query context. The respective fallbacks are 10 and 7 when the settings are missing or cannot be parsed as integers. Existing reports use the current settings at query time and can be run without being saved again.
