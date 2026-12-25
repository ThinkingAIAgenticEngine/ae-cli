# A2UI v3 View Specification & Chart Guide

Validate offline with `ae-cli workspace view validate --ui @./page.json`. `page create` and `page update` also check the skeleton locally. The offline validator defaults to 10,000 rows per dataset, 1,000 options per select and 10 MiB of UTF-8 JSON per view. Individual sources can return fewer rows.

---

## 1. Narrative Hierarchy
1. **Headline**: `controls` (`dateRange`/`dimension`/`parameter`) + KPI `Metrics` + `Text` (`metricRefs`).
2. **Attribution**: Primary `Chart` or 1-level `Section` (`primary-secondary`/`responsive-grid`) + `markLines`.
3. **Detail**: `Table` (`columnLabels`/`shareColumns`/`badgeColumns`/`linkColumns`) + drill-down (`Chart.link`/`Table.detailOf`).
4. **Action**: `app-table` (`recordMode:"edit"`, `selection:"multiple"`, optional `Form` with `showRecentRecords:false`) or `actions` (`<=3`).

---

## 2. Wire Schema Contract

### Top-Level Envelope
- `schemaVersion: 3`, `kind: "interactive"`, `title` (`1..120`), `summary?` (`<=1000`), `draft?: boolean`.
- `sources` (required for inline rows): `{ kind: "query"|"user"|"suggestion", description (req, 1..500, no URLs), id? (/^[a-zA-Z][a-zA-Z0-9_-]*$/), title?, queryId?, definition?, snapshotVersion?, datasetIds? }`. Web research: no `kind:"web"`; keep URLs in `Links`/`linkColumns`/`cardConfig.link`/`Text`.
- `datasets`: `[{ id, columns: [{ key, label, type: "string"|"number"|"boolean"|"date", nullable, additive?, format?: "number"|"percent" }], periodRollup?, rows?: [{ rowId, values }], query?: { mapping, fresh?, reuse?, params?, window?, basedOn?, sourceIds? } }]`. Dates `YYYY-MM-DD`; `percent` decimals (`0.142`->`14.2%`, `>1` allowed; composition/`retention` keep non-neg/`[0,1]`); `additive: true` only on summable values.
- `controls` (**strict**; `id` matches `/^[a-zA-Z][a-zA-Z0-9_-]*$/`):
  - `dimension`: `{ id, kind: "dimension", type: "select", label, datasetId, options: [{ datasetId, label }] (2..10) }`
  - `filter`: `{ id, kind: "filter", type: "select"|"text"|"dateRange"|"numberRange", label, datasetId, column, additionalTargets?: [{datasetId, column}], selectionMode?, presentation?, tagSeparator?: ",", excludeOption?, defaultDateRange?, requireDateRange?: true, queryOnApply?, reportTargets? }`
  - `parameter` (strict — **no** `defaultValue`/`default`/`placeholder`/`name`/`paramName`/`parameterName`/`datasetId`/`column`; defaults go in `mapping.params`): `{ id, kind: "parameter", type: "text"|"number"|"select"|"date", label, description?, required?, options?: string[] (1..100), min?, max?, maxLength? (1..4000) }`, e.g. `{"id":"ch","kind":"parameter","type":"select","label":"Channel","options":["WeChat","Douyin"]}`
- `ui`: `_type` nodes (no HTML/CSS). Omit `pendingData` and `failedData`. `actions`: `prepareFollowUp` | `prepareQuery`.

### One local filter across datasets

Check the data and the blocks that use it before linking fields. Equal headings alone do not establish a match. If codes differ, align them at the source. Ask if the intended meaning is unclear. Use one control with explicit, unique dataset and column pairs, including the primary pair.

```json
{
  "id": "contact", "kind": "filter", "type": "select", "label": "Contact",
  "datasetId": "tickets", "column": "creator",
  "additionalTargets": [
    { "datasetId": "tickets", "column": "assignee" },
    { "datasetId": "visits", "column": "owner" }
  ]
}
```

- One choice keeps a ticket if **either** creator or assignee matches, counting each ticket once. Visits match their owner. Different controls combine with AND. Select options are the distinct union of the loaded target columns. Omit `additionalTargets` for one column. For one block only, give that block its own dataset. Other blocks sharing the dataset filter together.
- Select (single or multiple) and text require strings. Date and number ranges require date and number columns respectively. Keep percentage units consistent. One column must satisfy both bounds. For period totals, list select controls in `periodRollup.filterIds`. Use `dateFilterId` for the period and exactly one date column on the source dataset. Text and number ranges are local row filters.
- Only loaded rows participate, including rows beyond the visible page. State the scope when the source is truncated. Use text when the union exceeds the select limit. Keep `queryOnApply`, `reportTargets` and remote `parameterBindings` on separate controls. Validate the complete definition and check a value unique to the second dataset, then clear the filter.

### Component Catalog
- **`Form`**: `{ id, _type: "Form", title, sceneId, tableName, showRecentRecords?, fields: [{ key, label, type, required?, options?, defaultValue?, exclusiveMinimum? }] }`. `options`: `string[]` or `{ label, value }[]` (`label` displayed, `value` submitted). `showRecentRecords: false` hides the 50-row list when paired above an editable `Table` ([record-form.json](../examples/record-form.json)).
- **`Text`**: `{ id, _type: "Text", title?, text, snapshotVersion?, metricRefs?: [{ blockId, metricId }], tone?: "neutral"|"warning", evidence?: [{ sourceId, blockId?, quotes? }] }`.
- **`Metrics`**: `{ id, _type: "Metrics", title?, datasetId, density?: "standard"|"compact", items (1..10) }` — `{"id":"rows","label":"Rows","operation":"countRows"}` (no `column`/`format`), `{"id":"sumN","label":"Total","operation":"sum","column":"n","format":"number"}` (`additive: true`), `{"id":"rate","label":"Rate","operation":"ratioOfSums","numerator":"n","denominator":"total","format":"percent"}` (both `additive: true`), `value` (`group`); optional `unit`, `comparison`, `polarity`, `deltaFormat`, `sparkline`.
- **`Chart`**: `{ id, _type: "Chart", title, datasetId, chartType, x, y?, seriesField?, series (1+), lineSeries?, axisUnits?, rightSeries? (1..3), comboTypes?, rangeBand?, markLines? (0..5), referenceLines?, bubbleSize?, pointLabel?, pointColorBy?, selectionKey?, bounds?, horizontalBarDetails?, horizontalBarValueLabel?, statusColumn?, cohortSize?, definition?, window?, metricComparison?, role?, unit?, annotations? (0..20), link?: { datasetId, column } }`.
  - **`seriesField`**: Groups long tables on `line`, `bar`, `area`, `horizontal-bar`, `stacked-bar`, `percent-stacked-bar`. Needs 1 `series`, non-null `string`/`date` column distinct from `x`/`series`, unique `(x, seriesField)`. Incompatible with `rangeBand`, `metricComparison`, `horizontalBarDetails`, `horizontalBarValueLabel`, `rightSeries`, `comboTypes`, `periodRollup`.
- **`Table`**: `{ id, _type: "Table", title, datasetId, columns (1+), presentation?: "comparison"|"cards"|"articles", columnLabels?, shareColumns?, badgeColumns? (negative|warning|positive|neutral), linkColumns?: Record<col, label>|[{ column, labelColumn? }], cardConfig?, detailOf?: { tableId, keys (1..3) }, selection?: "none"|"single"|"multiple", hideSelectionSummary? }`. Standard tables use `http:`/`https:` `linkColumns`; `articles` uses `selection: "none"` + `cardConfig: { title, source, time, tags (0..2), link }`.
- **`Details`** (`items 1..30`) · **`Timeline`** (`items 1..50`, `actual|planned`) · **`Links`** (`items 1..20`) · **`Workflow`** (`nodes 2..30`, `edges 1..60`) · **`Section`** (`stack|responsive-grid|primary-secondary|tabs`, max 1 nesting level).

---

## 3. Canonical Chart Types (24 Values)

Never emit aliases like `"column"`, `"pie"`, `"bubble"`, or `"sankey"`.

| Intent | Exact `chartType` | Key Schema Rules |
| --- | --- | --- |
| Trend over time | `"line"` / `"area"` | Ordered `x` (`date` or `string`); `seriesField` supported. `metricComparison` and `rangeBand: { lower, upper, label }` only on `"line"` (single date series for `rangeBand`; no `periodRollup`/`metricComparison`). |
| Group comparison | `"bar"` | Unique non-null `x` (or unique `(x, seriesField)` pairs). |
| Bar + line combo | `"combo"` | Up to 4 `series`; requires `lineSeries` (1..3 unique keys inside `series`, leaving `>= 1` bar series). |
| Dual-axis combo | `"dual-axis-combo"` | Exactly 2 `series`; requires `axisUnits: [leftUnit, rightUnit]` (distinct; `"%"` matches `format: "percent"`). Omit global `unit` and `annotations`. |
| Actual vs target | `"target-bar"` | Exactly 2 `series` (`[actual, target]`); omit `annotations`. |
| Ranked / long labels | `"horizontal-bar"` / `"ranking"` | Sort rows before display; `"horizontal-bar"` supports `seriesField`, `horizontalBarDetails`, or `horizontalBarValueLabel` (single series, numeric label column); `"ranking"` requires 1 series. |
| Rank over time | `"rank-trend"` | `date` `x` (whole-week intervals, span `<= 104` weeks), `1..4` non-`percent` safe-integer `>= 1` rank series; omit `unit`, `periodRollup`, `link`, `annotations`. |
| Part-to-whole | `"donut"` / `"treemap"` | 1 non-negative `additive: true`, non-`percent` series; omit `annotations`. `"treemap"` allows `<= 24` positive items. |
| Pareto (80/20) | `"pareto"` | 1 non-negative `additive: true`, non-`percent` series; omit `annotations`. |
| Composition over groups | `"stacked-bar"` / `"percent-stacked-bar"` | All series `additive: true`, non-`percent`, non-negative; `seriesField` supported; omit `annotations`. |
| Two-point comparison | `"dumbbell"` | Exactly 2 `series`; omit `link` and `annotations`. |
| Stage conversion | `"funnel"` | 1 non-negative integer series + `definition` + `window`. |
| Cohort retention | `"retention"` | `x` (cohort), `y` (period), 1 `percent` series in `[0, 1]`, `statusColumn`, `cohortSize`, `definition`. |
| Correlation / 3D bubble | `"scatter"` | Numeric `x`, 1 numeric Y in `series` (omit `y`), optional `bubbleSize`, `pointLabel`, `pointColorBy`, `referenceLines`; `link` requires `selectionKey`. |
| Distribution / spread | `"histogram"` / `"boxplot"` | `"boxplot"` needs 1 center series + `bounds: { lower, upper, q1?, q3? }`. |
| 2D intensity matrix | `"heatmap"` | Discrete `x`, `y` (unique pairs, `|X|*|Y| <= 1000`), 1 numeric series. |
| Daily activity calendar | `"calendar-heatmap"` | `date` `x` (`<= 12` calendar months), 1 non-negative series; omit `periodRollup`, `link`, `annotations`. |
| Bridge / flow | `"waterfall"` / `"path"` | `"path"` requires an acyclic DAG. |

### Dual-Axis & Polarity
- `rightSeries` and `comboTypes` also work on `"line"`/`"bar"`/`"area"` without `metricComparison` (every key in `series`, `>= 1` left-axis series).
- Set `polarity` (`"higherIsBetter"`|`"lowerIsBetter"`|`"neutral"`) and `deltaFormat` (`"percent"`|`"pp"`|`"none"`) on KPI `comparison`.

### Article Cards Example (`presentation: "articles"`)

```json
{"ui":[{"_type":"Table","id":"newsList","title":"Articles","datasetId":"news","presentation":"articles","selection":"none","columns":["headline","publisher","published","industry","topics","url"],"cardConfig":{"title":"headline","source":"publisher","time":"published","tags":[{"column":"industry","color":"purple"},{"column":"topics","color":"green"}],"link":{"column":"url","label":"Read original"}}}],"controls":[{"id":"industryFilter","kind":"filter","type":"select","selectionMode":"single","presentation":"dropdown","label":"Industry","datasetId":"news","column":"industry","tagSeparator":","},{"id":"topicFilter","kind":"filter","type":"select","selectionMode":"multiple","label":"Topics","datasetId":"news","column":"topics","tagSeparator":","}]}
```
