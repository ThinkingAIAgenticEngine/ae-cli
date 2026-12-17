# A2UI v3 View Specification, Chart Selection & Data Narrative Guide

Validate every authored or revised A2UI v3 JSON locally before any network write:

```bash
ae-cli workspace view validate --ui @./page.json
```

`view validate` runs offline (`usesAeHost: false`, `evidenceChecked: false`) and returns static English rule diagnostics by field path without echoing private input values. After validation passes, submit the original `ui` / `_type` wire JSON file to `page create` or `page update`.

Configurable defaults: wire JSON `<= 1 MiB`, total rows across datasets `<= 1000`, distinct select values `<= 1000`, total UI nodes `<= 30` (including `Section` containers).

---

## 1. Narrative Hierarchy (`headline -> attribution -> detail -> action`)

Structure every analytical page so an executive can grasp the takeaway in five seconds and an analyst can verify the underlying rows without leaving the canvas:

1. **Headline (What happened?)**
   - Place global `controls` (`dateRange`, `dimension`, or `parameter` wired via `parameterBindings`) at the top.
   - Open with 3–6 KPI `Metrics` items carrying same-period `comparison`, `polarity`, and `deltaFormat`, paired with a concise `Text` summary using `metricRefs` (`{{metric_id}}`) so headline figures update automatically on refresh.
2. **Attribution (Why did it move?)**
   - Follow with the primary `Chart` (or a one-level `Section` using `primary-secondary` or `responsive-grid`) showing temporal trajectory and segment drivers.
   - Pair complementary perspectives (e.g., daily trend `Chart` alongside segment breakdown `Chart` or driver `Table`) — never duplicate the exact same series in two adjacent blocks. Use `markLines` (`kind: "value"` for SLA/budget targets, `kind: "category"` for release/incident dates) to anchor visual context.
3. **Detail (Which exact entities or rows prove it?)**
   - Provide a grounded `Table` with human-readable `columnLabels`, `shareColumns` on additive totals, `badgeColumns` for discrete status/risk pills (tones: `negative`, `warning`, `positive`, `neutral`; example: `{"status":{"pending":"warning","done":"positive"}}`), and `linkColumns` for drill-out URLs.
   - Connect charts or summary tables to detail tables interactively via `Chart.link` (`{ datasetId, column }`) or `Table.detailOf` (`{ tableId, keys: [{ source, target }] }` paired with parent `selection: "single"`).
4. **Action (What decision or workflow follows?)**
   - For operational registers, approvals, or trackers, bind the `Table` dataset to `app-table` (`selection: "multiple"` when batch transitions apply) so `meta.actions` render inline row buttons and multi-select batch action bars.
   - For analytical follow-ups, attach up to 3 `actions` (`prepareFollowUp` or `prepareQuery`).

---

## 2. A2UI v3 Wire Schema Contract

### Top-Level Envelope

- `schemaVersion: 3`, `kind: "interactive"`, `title` (`1..120` trimmed chars), `summary?` (`<= 1000` chars), `draft?: boolean`.
- `sources` (`1..10`): `{ kind: "query" | "user" | "suggestion", description, id?, title?, queryId?, definition?, snapshotVersion?, datasetIds? (1..30), pdf? }`. Every source requires a plain-text `description` (`1..500` trimmed chars, no URLs), including pending sources constructed by the CLI.
- `datasets`: `[{ id, columns: [{ key, label, type: "string" | "number" | "boolean" | "date", nullable: boolean, additive?: boolean, format?: "number" | "percent" }], periodRollup?, rows: [{ rowId, values }] }]`.
  - Store `date` values in `YYYY-MM-DD`.
  - Store `format: "percent"` numbers as normalized decimals in `[0, 1]` (e.g., `0.142` renders as `14.2%`).
  - Set `additive: true` **only** on summable counts/amounts (never on ratios, rates, averages, percentiles, or distinct entity counts across overlapping slices).
- `controls` (`0..10`): `dimension` | `filter` (`dateRange` / `select`) | `parameter`.
- `ui`: array of component blocks using `_type` discriminator only (no HTML, CSS, or `$key`).
- `actions` (`0..3`): `prepareFollowUp` | `prepareQuery`.

### Component Catalog

Omit `pendingData` in the page definition. Omit `failedData` as well. The CLI marks waiting and failed components separately without replacing them. A complete signed result clears the affected states even when there are zero rows.

- **`Form`**: `{ id, _type: "Form", title, sceneId, tableName, fields: [{ key, label, type, required? }] }`. Read the registered table schema first. The user submits each record with their own permissions. Use only real field keys and supported types. See [record form](../examples/record-form.json).
- **`Text`**: `{ id, _type: "Text", title?, text, snapshotVersion?, metricRefs?: [{ blockId, metricId }], tone?: "neutral" | "warning", evidence?: [{ sourceId, blockId?, quotes?: string[] }] (1..15) }`
  - Omit `quotes` for explanation and emphasis. A direct extract must use its own source, with the exact table/card when present. For example, `{"sourceId":"feedback","blockId":"notes","quotes":["short wait"]}` requires the exact excerpt in both the displayed text and the cited data. Attach each excerpt to its own reference. Offline validation only checks shape; the server verifies the actual content. Never cite sample rows as verified text.
- **`Metrics`**: `{ id, _type: "Metrics", title?, datasetId, density?: "standard" | "compact", items (1..10) }`. Pick the operation before setting fields. Sum and ratio inputs require numeric columns with `additive: true` and semantically additive values.
  - Count rows with `{"id":"rows","label":"Rows","operation":"countRows"}`. Never add `format` or `column` here.
  - Sum a numeric column with `{"id":"sumN","label":"Total","operation":"sum","column":"n","format":"number"}`. Optional format: number or percent.
  - Divide sums with `{"id":"rate","label":"Rate","operation":"ratioOfSums","numerator":"n","denominator":"total","format":"percent"}`. Only percent is accepted if formatted.
  - For a single group use `value` with `column` and `group`, optionally format as number or percent. Top-level items may add unit, comparison (base metric only), polarity, deltaFormat and sparkline independently of format.
- **`Chart`**: `{ id, _type: "Chart", title, datasetId, chartType, x, y?, series (1 or more), rightSeries? (1..3), comboTypes?: Record<seriesKey, "line" | "bar" | "area">, markLines? (0..5), referenceLines? ({ x?, y? }, scatter only), bubbleSize? (scatter only), selectionKey? (scatter with link), bounds? ({ lower, upper, q1?, q3? }, boxplot), horizontalBarDetails?, statusColumn?, cohortSize?, definition?, window?, metricComparison? (line only), role?: "primary" | "supporting", unit?, annotations? (0..20), link?: { datasetId, column } }`
  Prefer 1–4 numeric series for readability. A line chart can show more series when each needs its own legend entry. Keep all requested series together when the chart type supports them. Use a common number or percent format on each axis.
- **`Table`**: `{ id, _type: "Table", title, datasetId, columns (1 or more), presentation?: "comparison" | "cards", columnLabels?, shareColumns?, badgeColumns?: Record<colKey, Record<valueStr, tone>>, linkColumns?: [{ column, labelColumn? }] (1..10, http:/https: without credentials), detailOf?: { tableId, keys: [{ source, target }] (1..3) }, selection?: "none" | "single" | "multiple", hideSelectionSummary?: true }`
  Use distinct column keys from the dataset. On a standard table, `shareColumns` adds bars showing each value’s share of the filtered total. When set, supply a nonempty list of distinct visible numeric columns without percent formatting. Use nonnegative additive measures in the same unit. Bars appear only when the filtered total is positive.
- **`Details`**: `{ id, _type: "Details", title, itemLayout?: "rows", items: [{ label, value }] (1..30) }`
- **`Timeline`**: `{ id, _type: "Timeline", title, items: [{ id, title, time, description?, basis: "actual" | "planned" }] (1..50) }`
- **`Links`**: `{ id, _type: "Links", title, items: [{ label, url, description? }] (1..20) }` (`http:` / `https:` without credentials)
- **`Workflow`**: `{ id, _type: "Workflow", title, nodes (2..30), edges (1..60) }`
- **`Section`**: `{ id, _type: "Section", title, hideTitle?, layout: "stack" | "responsive-grid" | "primary-secondary" | "tabs", children }` (maximum 1 nesting level; `tabs` requires `>= 2` titled children)

### Minimal Valid Envelope

```json
{"schemaVersion":3,"kind":"interactive","title":"Weekly overview","sources":[{"kind":"user","description":"User supplied weekly data"}],"datasets":[],"controls":[],"ui":[{"id":"summary","_type":"Text","text":"Weekly overview"}],"actions":[]}
```

---

## 3. Chart Selection Matrix (`ae-chart-chooser` -> A2UI v3 `chartType`)

Always choose from the 16 canonical A2UI v3 `chartType` enum literals below. Never emit non-schema aliases such as `"column"`, `"pie"`, `"bubble"`, or `"sankey"`.

| Analytical Intent & Data Shape | TE / Chooser Concept | Exact A2UI v3 `chartType` | Required Schema Constraints & Anti-Patterns |
| --- | --- | --- | --- |
| Continuous trend over many periods | Line / cumulative trend (`L0` / `L9`) | `"line"` or `"area"` | `x` is `date` (or ordered `string`); optional `metricComparison` on `"line"` only (mutually exclusive with `rightSeries`, `comboTypes`, `link`, `annotations`). Never connect unordered categories with `"line"`. |
| Per-period or few-category comparison (`<= 7` groups) | Column chart (`L1`) | `"bar"` | Vertical bars (`"bar"` replaces `"column"`). `x` is `date` or `string` with unique non-null values across rows. |
| Ranked categories or long category labels | Horizontal bar / rank list | `"horizontal-bar"` or `"ranking"` | Sort rows before display. `"horizontal-bar"` (`series` 1..4) supports `horizontalBarDetails` (`thresholds`, `projectedColumn >= current`, `toneColumn` + `labelColumn` when `series.length === 1` and no `periodRollup`). `"ranking"` requires `series.length === 1`. |
| Single-snapshot part-to-whole (`<= 5` slices) | Pie / donut (`L11`) | `"donut"` | `"donut"` replaces `"pie"`. Requires `series.length === 1` on a non-negative `additive: true`, non-`percent` column. `> 5` rows emits a readability warning — group the long tail into `"Other"` or switch to `"horizontal-bar"`. |
| Multi-period or multi-group composition | Stacked column / 100% stacked (`L3`) | `"stacked-bar"` or `"percent-stacked-bar"` | Every series column must have `additive: true`, non-`percent` format, and non-negative finite values; omit `annotations`. Use `"stacked-bar"` when total volume matters and `"percent-stacked-bar"` when relative share matters. |
| Sequential stage conversion | Funnel (`L1` summary) | `"funnel"` | Requires `series.length === 1` (non-negative integer counts, non-`percent`), non-empty `definition`, and `window`. Non-monotonic stage counts emit a warning. |
| Cohort return matrix over periods | Retention matrix | `"retention"` | Requires `x` (cohort `string`/`date`), `y` (period `string`/`date`), `series.length === 1` (`format: "percent"` in `[0, 1]`), `statusColumn` (`"observed" \| "pending" \| "no-cohort" \| "missing"`), integer `cohortSize`, and `definition` (omit `window`). |
| Two-variable correlation or 3-variable bubble | Scatter / bubble plot | `"scatter"` | `"scatter"` + `bubbleSize` replaces `"bubble"`. `x` must be `type: "number"`, `series` has 1 numeric Y column (`y` property must be omitted). Optional `bubbleSize` (non-negative non-`percent` number) and `referenceLines: { x?, y? }`. If `link` is set, `selectionKey` (`string`/`date`, unique non-null) is required. |
| Single-variable bucket distribution | Histogram | `"histogram"` | Ordered bucket labels on `x`, frequency/count series in `series`. |
| Value spread & quartiles across groups | Box plot | `"boxplot"` | Group on `x`, median/center in `series` (`length === 1`), plus `bounds: { lower, upper, q1?, q3? }` pointing to numeric columns. |
| 2D dense interaction or schedule matrix | Heatmap (`heat_map`) | `"heatmap"` | Discrete `x` and `y` (`string`/`date`, non-null, unique `(x, y)` pairs, `|X| * |Y| <= 1000`), `series.length === 1` numeric intensity. |
| Sequential positive/negative bridge to net total | Waterfall bridge | `"waterfall"` | Ordered step drivers on `x` showing additive contributions between start and end totals. |
| Multi-step user journey or branching flow | Path / Sankey (`path`) | `"path"` | `"path"` replaces `"sankey"`. Acyclic stage/node transitions (filter out self-loops or cycles in upstream queries so the DAG renders cleanly). |
| Many metrics with conflicting grains or exact lookup | Result data table | Use `_type: "Table"` | Do not force conflicting metrics onto one chart; render a `Table` (`presentation: "comparison"` or `"cards"` when appropriate). |

---

## 4. Strict Dual-Axis Discipline (`rightSeries` + `comboTypes`)

Dual Y-axes can easily mislead readers if misused. Enforce all four rules below:

1. **Allowed base chart types**: `rightSeries` (`1..3` keys) and `comboTypes` (`Record<seriesKey, "line" | "bar" | "area">`) are valid **only** when `chartType` is `"line"`, `"bar"`, or `"area"` and `metricComparison` is omitted.
2. **Subset & left-axis non-emptiness**: Every key in `rightSeries` and `comboTypes` **must** also be listed in `series`, and at least one key in `series` must remain on the left Y-axis (`series.filter(k => !rightSeries.includes(k)).length >= 1`).
3. **Axis format homogeneity**: Every series on the left Y-axis must share the exact same column `format` (typically `"number"`), and every series on the right Y-axis must share the exact same column `format` (typically `"percent"` or a distinct efficiency rate). Value `markLines` targeting the secondary axis must set `yAxis: "right"`.
4. **Semantic pairing rule**: Reserve `rightSeries + comboTypes` strictly for **same-grain pairings of left-axis absolute volume (`"bar"`) + right-axis rate or unit efficiency (`"line"`)** — for example:
   - Orders / GMV (`bar`, left) + Conversion Rate (`line`, right)
   - Active Users (`bar`, left) + D7 Retention Rate (`line`, right)
   - Ad Spend (`bar`, left) + ROAS or CTR (`line`, right)
   - Request Volume (`bar`, left) + Error Rate (`line`, right)
   Never place two unrelated metrics or two differently scaled volume counts on dual axes just to compress card count; use two aligned single-axis charts in a `responsive-grid` `Section` instead.

---

## 5. Cross-Industry `polarity` & `deltaFormat` Rules

Set explicit `polarity` and `deltaFormat` on every `Metrics` item that carries a `comparison`:

- **`polarity: "higherIsBetter"`**: Revenue, GMV, ARR/MRR, Paid Orders, DAU/MAU, Retention Rate, Conversion Rate, ROAS, LTV, Gross Margin, NPS, SLA Attainment, Throughput.
- **`polarity: "lowerIsBetter"`**: CAC/CPA/CPI, Churn Rate, Refund/Chargeback Rate, Cart Abandonment, P95/P99 Latency, Error/Crash Rate, Open Ticket Backlog, Cost Overrun.
- **`polarity: "neutral"`**: Population/Sample Size, Total Sessions, Impressions, Scheduled Headcount, Record Count (informational scale indicators where growth is neither inherently positive nor negative).
- **`deltaFormat`**:
  - `"percent"` for relative change on counts, currency, or durations (e.g., `$120K -> $138K` = `+15.0%`).
  - `"pp"` for percentage-point differences on `format: "percent"` rates stored in `[0, 1]` (e.g., `0.120 -> 0.145` = `+2.5 pp`, avoiding ambiguity between relative `%` and percentage points).
  - `"none"` when delta display should be suppressed.

---

## 6. Offline Page Scaffolds (`workspace page scaffold`)

Use the offline scaffold to choose a layout. Replace each template dataset with ready rows or a query before creation. The CLI sets the loading state automatically.

```bash
ae-cli workspace page scaffold --template overview --title "Executive Overview" --output ./page.json
ae-cli workspace page scaffold --template review --scene-id ops_review --table-name change_requests --title "Change Request Review" --output ./review-page.json
```

| Template | Generated Hierarchy & Blocks | `datasourceStubs` Output |
| --- | --- | --- |
| `overview` | `dateRange` filter control + KPI `Metrics` + daily `line` `Chart` + segment `Table` | 1 `ae-report` stub (`overview_source`) |
| `comparison` | Current vs. baseline `Metrics` + grouped `bar` `Chart` + comparison `Table` | 1 `warehouse-sql` stub (`comparison_source`) |
| `drilldown` | Summary `Metrics` + single-select parent `Table` + `detailOf` linked child `Table` | 2 `shell` stubs (`summary_source`, `detail_source`) |
| `trend` | `dateRange` filter control + period `Metrics` + `line` `Chart` + daily `Table` | 1 `ae-report` stub (`trend_source`) |
| `review` | Requires `--scene-id` and `--table-name`; generates multi-select `Table` (`selection: "multiple"`) for inline/batch `meta.actions` | 1 `app-table` stub (`review_source` bound to `{ sceneId, tableName }`) |

## Article cards, links and tags

For a link to each article in a standard v3 Table, use `"columns":["title","articleUrl"],"linkColumns":{"articleUrl":"Read original"}`. Each key in `linkColumns` must be a string column listed in `columns`. Use a fixed label in the user's language (1–120 characters). Put each verified absolute HTTP or HTTPS URL in the corresponding row's `values.articleUrl` (up to 2,000 characters, no credentials). For missing destinations, use a nullable column and supply null. Missing or invalid URLs display a non-clickable dash (—). Omit `linkColumns` for cards and comparison tables.

For a feed of articles, use a v3 Table with `presentation:"articles"` and `selection:"none"`. Bind each card to one dataset row. The example below pairs the Table with a single-select industry filter and a multi-select topic filter.

```json
{
  "ui": [{
    "_type": "Table", "id": "newsList", "title": "Articles", "datasetId": "news",
    "presentation": "articles", "selection": "none",
    "columns": ["headline", "publisher", "published", "industry", "topics", "url"],
    "cardConfig": {
      "title": "headline", "source": "publisher", "time": "published",
      "tags": [{"column": "industry", "color": "purple"}, {"column": "topics", "color": "green"}],
      "link": {"column": "url", "label": "Read original"}
    }
  }],
  "controls": [
    {"id": "industryFilter", "kind": "filter", "type": "select", "selectionMode": "single", "presentation": "dropdown", "label": "Industry", "datasetId": "news", "column": "industry", "tagSeparator": ","},
    {"id": "topicFilter", "kind": "filter", "type": "select", "selectionMode": "multiple", "label": "Topics", "datasetId": "news", "column": "topics", "tagSeparator": ","}
  ]
}
```

List each column used by `cardConfig` exactly once in `columns`. Assign a distinct column to each role and omit any extra columns. Use string columns throughout. The time column also accepts a date. Always supply `tags` with zero to two entries, each colored `purple` or `green`. Use `[]` for no tags. The link follows the same URL and label rules as a standard table link. Keep `linkColumns` and `columnLabels` out of article cards. Use `presentation:"cards"` without `cardConfig` for general comparisons.
