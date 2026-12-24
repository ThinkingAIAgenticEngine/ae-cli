# Page Lifecycle, Declare-to-Bind, Datasources & Schedules

`--space <id>` aliases `--workspace-id <id>` (optional in hosted chat where the space is auto-resolved). Structured JSON flags (`--ui`, `--patch`, `--mapping`, `--parameter-bindings`, `--schema`, `--card`, `--row-json`, `--selection`, `--query`) accept inline JSON or `@file`; `--query-json` is inline-only and exclusive with `--query`. In managed runs, run one direct `ae-cli` command per call (no `|`, `<`, `>`, `&&`, `;`, piped `--stdin`, or `"$VAR"`).

---

## 1. Command Reference

| Command | Purpose / Key Flags | Risk |
| --- | --- | ---: |
| `ae-cli workspace view validate` | Offline A2UI v3 schema check (`--ui @file` or inline JSON) | read |
| `ae-cli workspace page scaffold` | Offline layout starter (`--template overview\|comparison\|drilldown\|trend\|review`, `--title`, `--output`) | read |
| `ae-cli workspace page context` | Inspect space capabilities (`capabilities.scriptPublish`) or resolve clipboard `ae-page-selection/v1` (`--selection` or `--page-id`) | read |
| `ae-cli workspace page read-evidence` | Single-pass authorized data read or chat preview (`--query-json '{...}'` or `--query @file`) | read |
| `ae-cli workspace page list` | List standalone pages | read |
| `ae-cli workspace page get` | Read `ui`, `datasources`, `version`, `canManage` | read |
| `ae-cli workspace page data` | Read visible datasets & freshness | read |
| `ae-cli workspace page create` | Atomic create (`--from-stream` or `--ui @page.json`) | write |
| `ae-cli workspace page update` | Full update (`--page-id`, `--version`, `--title`/`--ui`) | write |
| `ae-cli workspace page patch` | Incremental patch (`--page-id`, `--version`, `--patch @patch.json`) | write |
| `ae-cli workspace page patch-card` | Replace one card/metric (`--block-id`, `--card`, `--metric-id?`) | write |
| `ae-cli workspace page revisions` | List revisions (`--version?`, `--include-ui true`) | read |
| `ae-cli workspace page confirm` | Confirm version (`--page-id`, `--version`) | write |
| `ae-cli workspace page archive` | Soft-archive page (`--page-id`, `--version`) | high-risk-write |
| `ae-cli workspace page unarchive` | Restore archived page (`--page-id`, `--version`) | high-risk-write |
| `ae-cli workspace page clone` | Clone page (`--target-workspace-id?`) | write |
| `ae-cli workspace page publish-reference` | Create `ae-page-reference` pointer (`--name *.ae-report.json`) | write |
| `ae-cli workspace page export-snapshot` | Export frozen v3 JSON (`--output`) | read |
| `ae-cli workspace page datasource-bind` | Bind/replace source (`--mapping`, `--share-results true`, `--parameter-bindings?`) | high-risk-write |
| `ae-cli workspace page datasource-unbind` | Remove binding (`--key`) | high-risk-write |
| `ae-cli workspace page datasource-run` | Refresh source(s) (`--key?`) | write |
| `ae-cli workspace page schedule-get` | Read page schedule & `snapshot` | read |
| `ae-cli workspace page schedule-set` | Set/pause page schedule (`--snapshot`, `--enabled`, `--cron`) | high-risk-write |
| `ae-cli workspace portal schedule-get` | Read portal refresh plan & `snapshot` | read |
| `ae-cli workspace portal schedule-set` | Set/pause portal schedule (`--snapshot`, `--enabled`, `--cron`) | high-risk-write |
| `ae-cli workspace portal pin-asset` | Pin space asset tab (`--path`, `--title`) | high-risk-write |
| `ae-cli workspace portal pin-link` | Pin product path/URL (`--url`, `--title?`) | high-risk-write |
| `ae-cli workspace script publish` | Publish `.py`/`.js`/`.mjs`/`.cjs`/`.sh` (`<= 1 MiB`) | write |
| `ae-cli workspace apply` | Converge `meta`->`scripts`->`pages`->`datasources`->`portalSchedule` | high-risk-write |

### `--jq` Readback Projections & Page Context
```bash
ae-cli workspace page get --page-id page_a --jq '.version'
ae-cli workspace page data --page-id page_a --jq '.datasets.proposals.rows'
ae-cli workspace page context --selection '@selection.json'
```

- Run `page context` to check `capabilities.scriptPublish` before authoring scripts, or pass `--selection` (`ae-page-selection/v1`) to inspect a browser selection. In hosted chat, native element selections and filters arrive in `<portal_selection>`.
- **`page patch` vs `patch-card` vs `page update`**: `page patch` merges `controls`/`datasets`/`sources`/`nodes`/`parameterBindings`; `patch-card` replaces one card/metric (`_type` or `datasetId`); `page update` replaces full `ui` (same `datasets[].query` format; compatible column changes need no unbind).

---

## 2. Declare-to-Bind & Single-Pass `read-evidence`

For a new page, declare `datasets[].query.mapping` directly inside `ae-ui-stream` (then run `page create --from-stream`) or inside `page.json` (then run `page create --ui @page.json`). The server fetches every declared source, binds it, and commits v1 atomically in one request.

Use `read-evidence` for saveable chat table previews (with top-level `preview: { title, tableTitle, columns? }`) or ad-hoc verified reads without creating a page:

```bash
ae-cli workspace page read-evidence --query-json '{"mapping":{"kind":"app-table","key":"cases","datasetId":"cases","sceneId":"ops","tableName":"tickets"},"dataset":{"id":"cases","columns":[{"key":"status","type":"string","label":"Status","nullable":false}]},"sourceIds":[{"kind":"app-table","id":"ops/tickets"},{"kind":"asset","id":"data/summary.json"}]}'
```

- **Polling/retries**: CLI polls `HTTP 202`/timeouts up to 180s with stable `requestId` (reuse to reconnect; new ID after fix).
- **Reuse/freshness**: Pass `reuse:{dataset,source,readAt,watermark,reuseProof}` verbatim for the same `dataset.id`, or omit `reuse` and pass `"fresh":true` (`--use-cache false` on probes). Resume async jobs via `analysis run wait` or DataOps `downloadTaskId`.
- **Web research**: No `kind:"web"`. Use Exa (`web_search_exa`/`web_fetch_exa`), cite URLs/read time, store inline (`Table`/`Links`/`Text`).

### Separate datasets per `Table`
Keep originals separate; pick visible `columns` per card (never merge by position):
```json
[{"id":"byCh","_type":"Table","title":"Channels","datasetId":"counts","columns":["channel"]},{"id":"bySt","_type":"Table","title":"Status","datasetId":"statuses","columns":["received","state"]}]
```

---

## 3. Five Datasource Contracts
Unique `key` (`^[a-zA-Z][a-zA-Z0-9_-]{0,119}$`) + existing `datasetId`:

| `kind` | Fields | Notes |
| --- | --- | --- |
| `warehouse-sql` | `projectId`, read-only `sql` (`<=20000`), `params?`, `zoneOffset?` (`-12..14`/`99`), `watermarkColumn?` | `JOIN`/`WITH`/subqueries; bound rows (`LIMIT<=1000`) & partitions. |
| `ae-report` | `projectId`, `mapping:{reportId,datasetId,scope:"detail"\|"total",titles,columns,keyColumns}`, `watermarkColumn?` | Probe via `ae-cli analysis report-data run --preview-rows 1`. `read-evidence` needs `fingerprint`; declarative/bind auto-computes. |
| `app-table` | `sceneId`, `tableName`, `recordMode?:"read"\|"edit"`, `statusFilter?`, `limit?` (`1..1000`), `columnMap?` | `recordMode:"edit"` works in `create`/`update`/`patch`/`datasource-bind`. All space members see rows; `meta` governs mutations. |
| `asset` | `assetPath` (workspace-relative `.json`) | Check via `workspace asset list`/`read`. |
| `shell` | `scriptPath`, `scriptDigest` (`sha256:<64-hex>`), `mode:"snapshot"\|"live"`, `interpreter?`, `args?`, `inputPaths?`, `stdinJson?`, `secretKeys?`, `ttlSeconds?`, `watermarkColumn?` | Publish via `workspace script publish --file @./script.py`. Print `{columns,rows}` or `{rows}` JSON. |

```bash
ae-cli workspace page datasource-bind --page-id page_a --version 4 --mapping '{"kind":"app-table","key":"cases","datasetId":"rows","sceneId":"ops","tableName":"tickets","recordMode":"read"}' --share-results true --yes
```

- **`warehouse-sql` `mapping.params`** (strict; no `type`/`value`): `Record<paramName,{kind:"text"|"selector"|"part_date",defaultValue?:string|{from:"YYYY-MM-DD",to:"YYYY-MM-DD"},options?:string[],useTimezone?:boolean}>`, e.g. `{"mapping":{"kind":"warehouse-sql","key":"cohort","datasetId":"d","projectId":1,"sql":"SELECT ...","params":{"ch":{"kind":"text","defaultValue":"Douyin"},"dr":{"kind":"part_date","defaultValue":{"from":"2026-11-22","to":"2026-12-21"}}}},"parameterBindings":[{"controlId":"chParam","targetKey":"cohort","paramName":"ch"}]}`.
- **`parameterBindings`**: `[{controlId,targetKey,paramName}]` (`<=30`) on `ae-report`/`warehouse-sql`/`shell` (top-level `create`/`update`, `patch`, `datasource-bind`).
- Saving a fixed page registers its asset with the same page permissions. All members see it. No sharing confirmation required. OWNER/ADMIN/MEMBER can edit (`authorizedBy`). VIEWER can only read. Writes take `--version`. On 409, rerun `page get`. Scheduled refreshes do not create conversations.
