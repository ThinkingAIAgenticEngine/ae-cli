---
name: ae-page-builder
version: 3.0.1
description: "Build and update A2UI v3 Space Portal pages, saveable chat table previews, and AgentSpace app-table microapps with live streaming, keyed datasources, workspace member role actions, shell scripts, declarative workspace apply, and schedules."
---

# ae-page-builder

Build interactive A2UI v3 pages and lightweight `app-table` microapps inside an AgentSpace.
Every page and `app-table` created in a space is visible to all members of that space; space roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) control which `app-table` action buttons and record mutations each viewer sees and can execute.

## 1. Choose the Right Path

| User Goal | Command / Pattern |
| --- | --- |
| **Chat-only saveable table preview** | `ae-cli workspace page read-evidence --query-json '<JSON with preview:{title,tableTitle}>'` |
| **New portal page (hosted chat)** | Emit one `ae-ui-stream` fence ending with `{"op":"done"}`, close the fence, then run `ae-cli workspace page create --from-stream` |
| **New page (file / inline / standalone)** | `ae-cli workspace page create --workspace-id <space> --ui @page.json` (inline JSON or `@file`) |
| **Tracker / approval app (default)** | `ae-cli workspace meta upsert --schema @meta.json --yes` (`initialRows`) -> `Table` -> `datasource-bind` (`kind: "app-table"`, `recordMode: "edit"`; built-in add drawer, no `Form`) |
| **Pure intake form page** | `ae-cli workspace meta upsert --schema @meta.json --yes` -> standalone `Form` only (built-in recent records; no same-table `Table` or `recordMode: "edit"` binding) |
| **Batch declarative sync** | `ae-cli workspace apply --workspace-id <space> --manifest @manifest.yaml --yes` |

- **Targeting**: In hosted portal chat, `--workspace-id` (alias `--space`) is auto-resolved and optional; required in standalone CLI.
- **Direct single-command rule**: In managed runs, invoke `ae-cli` directly as one command — never append `2>&1`, `| head`, pipes (`|`), redirections (`<`, `>`), chaining (`&&`, `;`), piped `--stdin`, or `"$VAR"` expansion.
- **Private-only requests**: For a private preview, show results in chat only and do not run `page create`.

---

## 2. Standard 4-Step Page Workflow

### Step 1: Discover only the missing metadata
- **Load on demand**: Read only the specific `references/*.md` needed; never batch-read all examples/`--help` upfront and never scan `/data/app` or `ae-cli` dist files. For a brand-new page request, skip `workspace page list` (run `page list` only when locating an existing page to update or clone).
- **Page context**: Run `ae-cli workspace page context` to check `capabilities.scriptPublish` before writing scripts, or `--selection '<JSON>'` / `--selection @file` to pin clipboard `ae-page-selection/v1`. In hosted chat, selections and active filters arrive in `<portal_selection>`.
- **`app-table`**: `ae-cli workspace meta list` / `meta get --scene-id <scene> --table-name <table>`. All space members see all rows.
- **`warehouse-sql`**: `ae-cli analysis sql-table list --project-id <id> --queries '["<table>"]'` and `sql-table columns` (`JOIN`, `WITH` CTEs, subqueries, `LIMIT <= 1000`).
- **`ae-report`**: `ae-cli analysis asset search`, `analysis report get`, and `analysis report-data run --preview-rows 1`.
- **`asset`**: `ae-cli workspace asset list` / `asset read`. State sample scope for CSV/Excel files.
- **Public web research**: Use built-in web tools (`web_search_exa` / `web_fetch_exa`) and cite source URLs and read time. No `kind: "web"` mapping exists — embed findings inline (`Table`, `Links`, `Text`; keep `sources[].description` URL-free) and never fabricate figures.
- Stop after metadata for schema-only questions. For static demos, use `sources[].kind: "suggestion"` and never create real Things, tables, or schedules.

### Step 2: Author or stream one A2UI v3 page definition

Static synthetic demo shape (use `kind: "suggestion"` when showing sample data):

```json
{"schemaVersion":3,"kind":"interactive","title":"Activity demo","datasets":[{"id":"examples","columns":[{"key":"status","type":"string","label":"Status","nullable":false},{"key":"count","type":"number","label":"Items","nullable":false}],"rows":[{"rowId":"one","values":{"status":"Done","count":8}}]}],"sources":[{"id":"demo","kind":"suggestion","description":"Illustrative sample only","datasetIds":["examples"]}],"ui":[{"id":"sample","_type":"Table","title":"Illustrative progress","datasetId":"examples","columns":["status","count"]}],"actions":[]}
```

Live-data shape (the CLI executes `datasets[].query.mapping` in parallel and attaches results automatically; never provide both `rows` and `query`):

```json
{"schemaVersion":3,"kind":"interactive","title":"Open items","datasets":[{"id":"items","columns":[{"key":"name","type":"string","label":"Name","nullable":false}],"query":{"mapping":{"kind":"app-table","key":"items","datasetId":"items","sceneId":"service","tableName":"items"}}}],"ui":[{"id":"detail","_type":"Table","title":"Items","datasetId":"items","columns":["name"]}],"sources":[],"actions":[]}
```

**Hosted portal streaming (`ae-ui-stream`, 9 JSONL ops)**: Start streaming as soon as fields and layout are known. Use **node-first progressive order**: emit `init`, then `dataset` (`id` + `columns` only for inline data, or `query.mapping` for live data), then `Section` (`expectedSlots` `1..6`) and leaf `node`s immediately so cards render on canvas right away, then `dataset_rows` + `source` (for inline/static data — never dump large `rows` before the first `node`), then `control`/`action`/`patch`, ending with `done`:

- `{"op":"init","title":"...","viewId":"...","summary":"..."}`
- `{"op":"dataset","dataset":{"id":"...","columns":[...],"query":{"mapping":{...}}}}` (or `id` + `columns` only before `dataset_rows`)
- `{"op":"node","parentId":"...","afterId":"...","node":{...}}` (`Section` supports `expectedSlots` `1..6`)
- `{"op":"dataset_rows","datasetId":"...","rows":[{"rowId":"...","values":{...}}],"append":false}`
- `{"op":"source","source":{"id":"...","kind":"suggestion"|"user","description":"...","datasetIds":["..."]}}`
- `{"op":"control","control":{...}}` · `{"op":"action","action":{...}}` · `{"op":"patch","id":"...","set":{...}}` · `{"op":"done"}`

```ae-ui-stream
{"op":"init","viewId":"open-items","title":"Open items"}
{"op":"dataset","dataset":{"id":"items","columns":[{"key":"name","type":"string","label":"Name","nullable":false},{"key":"points","type":"number","label":"Points","nullable":false}],"query":{"mapping":{"kind":"app-table","key":"items","datasetId":"items","sceneId":"service","tableName":"items"}}}}
{"op":"node","node":{"id":"overview","_type":"Section","title":"Overview","layout":"primary-secondary","expectedSlots":2}}
{"op":"node","parentId":"overview","node":{"id":"trend","_type":"Chart","title":"Points by item","datasetId":"items","chartType":"bar","x":"name","series":["points"]}}
{"op":"node","parentId":"overview","node":{"id":"detail","_type":"Table","title":"Items","datasetId":"items","columns":["name","points"]}}
{"op":"done"}
```

### Step 3: Submit once and handle updates cleanly
- **Create**:
  - Hosted chat: emit `ae-ui-stream` through `{"op":"done"}`, close the fence, then run `ae-cli workspace page create --from-stream`.
  - File / inline / standalone: `ae-cli workspace page create --workspace-id <space> --ui @page.json`.
  - Each create is new. Fix rejected input and retry. Lost response? Check `page list` first. With a `pageId`, update that page even after read failures.
  - Creation runs local validation automatically. The CLI sets `pendingData: true` / `failedData`; omit them in input.
- **Update (`patch-card` vs `page update`)**: Read latest `version` via `ae-cli workspace page get --page-id <id>`.
  - `page patch-card --page-id <id> --version <ver> --block-id <blockId> [--metric-id <metricId>] --card '<JSON>'`: replace one card or metric (may change card `_type` or switch to another same-page `datasetId`, keeping `id`).
  - `page update --page-id <id> --version <ver> [--title "<title>"] [--ui @page.json]`: change `title`, add/remove blocks, edit `datasets`/`controls`/`sources`/`actions`, or update multiple cards. On `409`, re-read `page get`.
- **Partial read recovery**: Check `dataStatus`, `complete`, `results`, `failed`. Re-run `page read-evidence` only for failed datasets (new `requestId` after fixing; same `requestId` to reconnect), then patch via `page update`.

### Step 4: Bind live sources, `app-table` actions, schedules, and member roles
- **Live refresh or editable `app-table` (pick ONE per `(sceneId, tableName)`)**: `page create` / `read-evidence` are read-only for `app-table`. Default for trackers, ledgers, to-dos, memos, and approvals: `Table` + `ae-cli workspace page datasource-bind --page-id <id> --version <ver> --mapping '<JSON>' --share-results true --yes` (`recordMode: "edit"`; `--dry-run` is local-only) — already includes a built-in add-record drawer, row edit/delete, and actions (**never** add a `Form` for the same table). Pure intake only: standalone `Form` (includes recent records; no same-table `Table` or `recordMode: "edit"`).
- **Role-based buttons & members**: Every space member sees the page and `app-table` rows; `meta.actions[].allowedRoles`, `meta.permissions`, and `fields[].writableRoles` control buttons and edits per role (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`). Manage shared space roles (`OWNER`/`ADMIN`):
  - `ae-cli workspace member list --workspace-id <space> [--candidate-query "<name>"]`
  - `ae-cli workspace member add --workspace-id <space> --user-id <uid> --role ADMIN|MEMBER|VIEWER --yes`
  - `ae-cli workspace member update --workspace-id <space> --user-id <uid> --role ADMIN|MEMBER|VIEWER --yes`
- **Verify**: Check committed `version` (and `page get` / `page data` for final numbers). Never call `datasource-run` solely to verify a binding.

---

## 3. Data Integrity & Guardrails

- Ground numbers, labels, and comparisons in observed data; store `null` (`nullable: true`) instead of inventing zeros.
- Keep `readAt` separate from `source watermark`; pass `"fresh": true` (and `--use-cache false`) only when fresh data is requested.
- Distinct counts across overlapping slices are non-additive; compute combined distinct counts at source grain.
- Reference secrets by key name only (`secretKeys`, `urlSecretKey`, `tokenSecretKey`); never place plaintext secrets in manifests, scripts, or mappings.
- Keep labels, titles, and explanations in the user's language.

## References

- **A2UI v3 schema, 16 chart types, dual-axis, polarity, article cards** -> [references/view-spec.md](references/view-spec.md)
- **Page commands, `read-evidence`, 5 datasources, scripts, `apply`, schedules, pinning** -> [references/pages-and-datasources.md](references/pages-and-datasources.md)
- **MicroApps: `meta`, `record`, `app-table` actions, member roles, confirmed exports** -> [references/microapp.md](references/microapp.md)
