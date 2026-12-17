# Page Lifecycle, `read-evidence`, Datasources & Schedules

`--space <id>` aliases `--workspace-id <id>` (optional in hosted chat where the space is auto-resolved). Structured JSON flags (`--ui`, `--mapping`, `--parameter-bindings`, `--schema`, `--card`, `--row-json`, `--selection`, `--query`) accept inline JSON or `@file`; `--query-json` is inline-only and exclusive with `--query`. In managed runs, run one direct `ae-cli` command per call (no `|`, `<`, `>`, `&&`, `;`, piped `--stdin`, or `"$VAR"`).

---

## 1. Command Reference

| Command | Purpose / Key Flags | Risk |
| --- | --- | ---: |
| `ae-cli workspace view validate` | Offline A2UI v3 schema check (`--ui @file` or inline JSON) | read |
| `ae-cli workspace page scaffold` | Offline layout starter (`--template overview\|comparison\|drilldown\|trend\|review`, `--title`, `--output`) | read |
| `ae-cli workspace page context` | Inspect space capabilities (`capabilities.scriptPublish`) or pin clipboard `ae-page-selection/v1` (`--selection` or `--page-id`) | read |
| `ae-cli workspace page check-evidence` | Dry-check structure, version, and permissions (`--ui`, optional `--page-id`, `--version`) | read |
| `ae-cli workspace page read-evidence` | Single-pass authorized data read or chat preview (`--query-json '{...}'` or `--query @file`) | read |
| `ae-cli workspace page list` | List standalone pages in the space | read |
| `ae-cli workspace page get` | Read saved `ui`, `datasources`, `version`, and `canManage` (`--page-id`) | read |
| `ae-cli workspace page data` | Read visible page datasets and freshness without refreshing (`--page-id`) | read |
| `ae-cli workspace page create` | Create page (`--from-stream` in portal chat, or `--ui` inline/`@file`, optional `--title`) | write |
| `ae-cli workspace page update` | Update `title`, `ui`, or both at `--version` (`--page-id`, `--version`) | write |
| `ae-cli workspace page patch-card` | Replace one card or metric (`--block-id`, `--card`, optional `--metric-id`; may change `_type` or same-page `datasetId`) | write |
| `ae-cli workspace page revisions` | List revisions (`--page-id`, optional `--limit`, `--version`, `--include-ui true`) | read |
| `ae-cli workspace page confirm` | Record version confirmation (`--page-id`, `--version`) | write |
| `ae-cli workspace page archive` | Soft-archive page (`--page-id`, `--version`) | high-risk-write |
| `ae-cli workspace page unarchive` | Restore archived page without resuming schedules (`--page-id`, `--version`) | high-risk-write |
| `ae-cli workspace page clone` | Clone page structure within or across spaces (`--page-id`, optional `--target-workspace-id`) | write |
| `ae-cli workspace page publish-reference` | Create an `ae-page-reference` asset pointer (`--page-id`, `--version`, `--name *.ae-report.json`) | write |
| `ae-cli workspace page export-snapshot` | Export frozen v3 JSON to a new local file (`--page-id`, `--output`) | read |
| `ae-cli workspace page datasource-bind` | Bind/replace one keyed datasource (`--page-id`, `--version`, `--mapping`, `--share-results true`, optional `--parameter-bindings`) | high-risk-write |
| `ae-cli workspace page datasource-unbind` | Remove a keyed datasource binding (`--page-id`, `--version`, `--key`) | high-risk-write |
| `ae-cli workspace page datasource-run` | Refresh one (`--key`) or all refreshable sources (`--page-id`, `--version`) | write |
| `ae-cli workspace page schedule-get` | Read page refresh schedule, `version`, and `snapshot` | read |
| `ae-cli workspace page schedule-set` | Set/pause page schedule (`--page-id`, `--version`, `--snapshot`, `--enabled`, `--cron`) | high-risk-write |
| `ae-cli workspace portal schedule-get` | Read whole-portal refresh plan and `snapshot` | read |
| `ae-cli workspace portal schedule-set` | Set/pause whole-portal schedule (`--snapshot`, `--enabled`, `--cron`) | high-risk-write |
| `ae-cli workspace portal pin-asset` | Pin a space asset tab (`--path`, `--title`) | high-risk-write |
| `ae-cli workspace portal pin-link` | Pin a product path (`/gaia/...`) or public URL (`--url`, optional `--title`) | high-risk-write |
| `ae-cli workspace script publish` | Publish `.py`/`.js`/`.mjs`/`.cjs`/`.sh` (`<= 1 MiB`) -> `scriptPath` + `scriptDigest` | write |
| `ae-cli workspace apply` | Idempotently converge `meta` -> `scripts` -> `pages` -> `datasources` -> `portalSchedule` (`--manifest @file`) | high-risk-write |

### `--jq` Readback Projections & Page Context
```bash
ae-cli workspace page get --page-id page_a --jq '.version'
ae-cli workspace page data --page-id page_a --jq '.datasets.proposals.rows'
ae-cli workspace page context --selection '@selection.json'
```

- Run `page context` to check `capabilities.scriptPublish` before authoring scripts, or pass `--selection` (`ae-page-selection/v1`) to pin `targetKey`. In hosted chat, native element selections and filters also arrive in `<portal_selection>`.
- **`patch-card` vs `page update`**: `patch-card` replaces one card or metric (may change `_type` or same-page `datasetId`, keeping `id`); `page update` handles `title`, adding/removing blocks, or `datasets`/`controls`/`sources`/`actions` edits.

---

## 2. Single-Pass `read-evidence` & Chat Previews

For a saveable chat table preview (without creating a page), include top-level `preview: { title, tableTitle, columns? }`. For a new page, place each query directly under `datasets[i].query` and let `page create` execute them in parallel.

```bash
ae-cli workspace page read-evidence --query-json '{"mapping":{"kind":"app-table","key":"cases","datasetId":"cases","sceneId":"ops","tableName":"tickets"},"dataset":{"id":"cases","columns":[{"key":"status","type":"string","label":"Status","nullable":false}]},"sourceIds":[{"kind":"app-table","id":"ops/tickets"},{"kind":"asset","id":"data/summary.json"}]}'
```

- **Polling & retries**: CLI polls `HTTP 202`/timeouts up to 180s with a stable `requestId` (keep `requestId` to reconnect; new `requestId` after fixing).
- **Reuse & freshness**: Pass `reuse: { dataset, source, readAt, watermark, reuseProof }` verbatim from a prior `read-evidence` response for the same `dataset.id`; omit `reuse` and pass `"fresh": true` (and `--use-cache false` on probes) for a new read. Resume async jobs via `ae-cli analysis run wait` or DataOps `downloadTaskId`.
- **Public web research**: No `kind: "web"` mapping. Use built-in Exa tools (`web_search_exa`/`web_fetch_exa`), cite URLs & read time, and store results inline (`Table`/`Links`/`Text`).

### Display columns from separate originals

Keep each original dataset separate and select visible `columns` per `Table` card (never merge unrelated tables by position):

```json
[
  {"id":"byChannel","_type":"Table","title":"Channels","datasetId":"counts","columns":["channel"]},
  {"id":"byStatus","_type":"Table","title":"Requests by status","datasetId":"statuses","columns":["received","state"]}
]
```

---

## 3. Five Datasource Contracts

Every mapping requires a unique `key` (`^[a-zA-Z][a-zA-Z0-9_-]{0,119}$`) and an existing `datasetId` on the page:

| `kind` | Required & Optional Fields | Important Contract Notes |
| --- | --- | --- |
| `warehouse-sql` | `projectId`, read-only `sql` (`<= 20,000` chars), optional `params`, `zoneOffset` (`-12..14` or `99` for stored local time), `watermarkColumn` | Supports single-table queries, `JOIN`, `WITH` CTEs, and subqueries. Always bound rows (`LIMIT <= 1000`) and partition filters. |
| `ae-report` | `projectId`, nested `mapping: { reportId, datasetId, scope: "detail" \| "total", titles, columns, keyColumns }`, optional `watermarkColumn` | Probe exact columns via `ae-cli analysis report-data run --preview-rows 1`. `read-evidence` accepts `fingerprint`; `datasource-bind` omits `fingerprint` (server computes it). |
| `app-table` | `sceneId`, `tableName`; optional `recordMode: "read" \| "edit"`, `statusFilter`, `limit` (`1..1000`), `columnMap` | `page create` / `read-evidence` only allow read-only queries (`recordMode: "read"` or omitted); bind `recordMode: "edit"` via `datasource-bind --yes`. All space members see all rows; `meta` role rules govern buttons and edits. |
| `asset` | `assetPath` (workspace-relative `.json` file path) | Inspect with `workspace asset list` / `asset read`. |
| `shell` | `scriptPath`, `scriptDigest` (`sha256:<64-hex>`), `mode: "snapshot" \| "live"`; optional `interpreter`, `args`, `inputPaths`, `stdinJson`, `secretKeys`, `ttlSeconds`, `watermarkColumn` | Publish first via `workspace script publish --file @./script.py`. Scripts print `{ columns, rows }` or `{ rows }` JSON to stdout. |

Example binding:
```bash
ae-cli workspace page datasource-bind --page-id page_a --version 4 --mapping '{"kind":"app-table","key":"cases","datasetId":"rows","sceneId":"ops","tableName":"tickets","recordMode":"read"}' --share-results true --yes
```

- **`parameterBindings`**: `[{ controlId, targetKey, paramName }]` (`<= 30`) supported on `ae-report`, `warehouse-sql`, and `shell`.
- **Visibility, concurrency & schedules**: Saving a fixed page registers its asset with the same page permissions. Pages created in a space are visible to all members of that space (No sharing confirmation is required); `OWNER/ADMIN` co-manage pages and bindings, while `app-table` actions are governed by each table's role rules. Write commands require the current `--version` (stale versions return `409`; re-read with `page get` and retry). Page and portal schedules refresh data directly and do not create conversations.
