# A2UI v3 View Specification & Chart Guide

Use `ae-cli workspace view validate --ui @./page.json` for offline checks (`usesAeHost: false`); `page create` / `update` also validate locally. Limits: JSON `<= 272 KiB` (wire `<= 1 MiB`), total rows `<= 1000`, distinct select values `<= 1000`, UI nodes `<= 30` (including `Section`).

---

## 1. Narrative Hierarchy
1. **Headline**: `controls` (`dateRange`, `dimension`, `parameter`) + 3–6 KPI `Metrics` (`comparison`, `polarity`, `deltaFormat`) + `Text` summary with `metricRefs`.
2. **Attribution**: Primary `Chart` or one-level `Section` (`primary-secondary` 2:1 or `responsive-grid`) with `markLines` for targets/events.
3. **Detail**: Grounded `Table` (`columnLabels`, `shareColumns`, `badgeColumns` `negative | warning | positive | neutral`, `linkColumns`) + drill-down (`Chart.link` / `Table.detailOf`).
4. **Action**: Operational `app-table` (`recordMode: "edit"`, `selection: "multiple"`) or up to 3 `actions` (`prepareFollowUp` | `prepareQuery`).

---

## 2. Wire Schema Contract

### Top-Level Envelope
- `schemaVersion: 3`, `kind: "interactive"`, `title` (`1..120` chars), `summary?` (`<= 1000` chars), `draft?: boolean`.
- `sources` (`0..10`; required for inline rows): `{ kind: "query" | "user" | "suggestion", description (1..500 chars, no URLs), id?, title?, queryId?, definition?, snapshotVersion?, datasetIds? }`. For web research (Exa, no `kind: "web"`), keep `description` URL-free and put URLs in `Links`, `Table.linkColumns`, `cardConfig.link`, or `Text`.
- `datasets`: `[{ id, columns: [{ key, label, type: "string" | "number" | "boolean" | "date", nullable: boolean, additive?: boolean, format?: "number" | "percent" }], periodRollup?, rows?: [{ rowId, values }], query?: { mapping, fresh?, reuse?: { dataset, source, readAt, watermark, reuseProof }, params?, window?, basedOn?, sourceIds? } }]`. Dates: `YYYY-MM-DD`; `percent`: `[0, 1]` decimals (`0.142` -> `14.2%`); `additive: true` only on summable counts/amounts.
- `controls` (`0..10`): `dimension` | `filter` (`dateRange` / `select`) | `parameter`.
- `ui`: component array using `_type` discriminator only (no HTML/CSS). Omit `pendingData` and `failedData` in authored definitions; the CLI manages them.
- `actions` (`0..3`): `prepareFollowUp` | `prepareQuery`.

### Component Catalog
- **`Form`**: `{ id, _type: "Form", title, sceneId, tableName, fields: [{ key, label, type, required?, options?, defaultValue?, exclusiveMinimum? }] }` (`options` is `string[]`, unlike `meta` `[{ label, value }]`; see [record-form.json](../examples/record-form.json)). Includes its own recent-records table; mutually exclusive with a same-table editable `Table` (`recordMode: "edit"`).
- **`Text`**: `{ id, _type: "Text", title?, text, snapshotVersion?, metricRefs?: [{ blockId, metricId }], tone?: "neutral" | "warning", evidence?: [{ sourceId, blockId?, quotes?: string[] }] }`.
- **`Metrics`**: `{ id, _type: "Metrics", title?, datasetId, density?: "standard" | "compact", items (1..10) }`:
  - `countRows`: `{"id":"rows","label":"Rows","operation":"countRows"}` — omit `column` and `format`.
  - `sum`: `{"id":"sumN","label":"Total","operation":"sum","column":"n","format":"number"}` (requires `additive: true`; optional `format: "number" | "percent"`).
  - `ratioOfSums`: `{"id":"rate","label":"Rate","operation":"ratioOfSums","numerator":"n","denominator":"total","format":"percent"}` (both columns `additive: true`).
  - `value`: `{ id, label, operation: "value", column, group, format?: "number" | "percent" }`.
  - Optional item fields: `unit`, `comparison`, `polarity`, `deltaFormat`, `sparkline`.
- **`Chart`**: `{ id, _type: "Chart", title, datasetId, chartType, x, y?, series (1+), rightSeries? (1..3), comboTypes?, markLines? (0..5), referenceLines?, bubbleSize?, selectionKey?, bounds?, horizontalBarDetails?, statusColumn?, cohortSize?, definition?, window?, metricComparison?, role?, unit?, annotations? (0..20), link?: { datasetId, column } }`.
- **`Table`**: `{ id, _type: "Table", title, datasetId, columns (1+), presentation?: "comparison" | "cards" | "articles", columnLabels?, shareColumns?, badgeColumns?: Record<colKey, Record<val, "negative" | "warning" | "positive" | "neutral">>, linkColumns?: Record<colKey, string> | [{ column, labelColumn? }], cardConfig?, detailOf?: { tableId, keys: [{ source, target }] (1..3) }, selection?: "none" | "single" | "multiple", hideSelectionSummary?: true }`.
  - `linkColumns`: use `"linkColumns": {"articleUrl": "Read original"}` (fixed label) or `[{"column": "url", "labelColumn": "title"}]` on standard tables; URLs must be `http:`/`https:` without credentials. Omit `linkColumns` on `cards`/`comparison`/`articles`.
  - `presentation: "articles"`: set `selection: "none"`, list every `cardConfig` column once in `columns`, omit `linkColumns`/`columnLabels`, and provide `cardConfig: { title, source, time, tags: [{ column, color: "purple" | "green" }] (0..2), link: { column, label } }`.
- **`Details`**: `{ id, _type: "Details", title, itemLayout?: "rows", items: [{ label, value }] (1..30) }`.
- **`Timeline`**: `{ id, _type: "Timeline", title, items: [{ id, title, time, description?, basis: "actual" | "planned" }] (1..50) }`.
- **`Links`**: `{ id, _type: "Links", title, items: [{ label, url, description? }] (1..20) }`.
- **`Workflow`**: `{ id, _type: "Workflow", title, nodes (2..30), edges (1..60) }`.
- **`Section`**: `{ id, _type: "Section", title, hideTitle?, layout: "stack" | "responsive-grid" | "primary-secondary" | "tabs", children }` (max 1 nesting level; `tabs` needs `>= 2` titled children).

---

## 3. Canonical Chart Types (16 Values)

Never emit aliases like `"column"`, `"pie"`, `"bubble"`, or `"sankey"`.

| Intent | Exact `chartType` | Key Schema Rules |
| --- | --- | --- |
| Trend over time | `"line"` / `"area"` | Ordered `x` (`date` or `string`); `metricComparison` only on `"line"` (exclusive with `rightSeries`/`comboTypes`/`link`/`annotations`). |
| Group comparison (`<= 7`) | `"bar"` | Unique non-null `x`. |
| Ranked / long labels | `"horizontal-bar"` / `"ranking"` | Sort rows before display; `"ranking"` requires 1 series. |
| Part-to-whole (`<= 5` slices) | `"donut"` | 1 non-negative `additive: true`, non-`percent` series. |
| Composition over groups | `"stacked-bar"` / `"percent-stacked-bar"` | All series `additive: true`, non-`percent`, non-negative; omit `annotations`. |
| Stage conversion | `"funnel"` | 1 non-negative integer series + `definition` + `window`. |
| Cohort retention | `"retention"` | `x` (cohort), `y` (period), 1 `percent` series in `[0,1]`, `statusColumn`, `cohortSize`, `definition`. |
| Correlation / 3D bubble | `"scatter"` | Numeric `x`, 1 numeric Y in `series` (omit `y`), optional `bubbleSize` / `referenceLines`; `link` requires `selectionKey`. |
| Distribution / spread | `"histogram"` / `"boxplot"` | `"boxplot"` needs 1 center series + `bounds: { lower, upper, q1?, q3? }`. |
| 2D intensity matrix | `"heatmap"` | Discrete `x`, `y` (unique pairs, `|X|*|Y| <= 1000`), 1 numeric series. |
| Bridge / flow | `"waterfall"` / `"path"` | `"path"` requires an acyclic DAG. |

### Dual-Axis (`rightSeries` + `comboTypes`) & Polarity
- Valid on `"line"`, `"bar"`, `"area"` without `metricComparison`. Every `rightSeries`/`comboTypes` key must be in `series` with `>= 1` series on the left axis; keep axis formats homogeneous (e.g. left `"bar"` volume, right `"line"` rate).
- Always set `polarity` (`"higherIsBetter"` | `"lowerIsBetter"` | `"neutral"`) and `deltaFormat` (`"percent"` for counts/currency, `"pp"` for `[0, 1]` rates, `"none"` to hide) on KPI `comparison` items.

### Article Cards Example (`presentation: "articles"`)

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
