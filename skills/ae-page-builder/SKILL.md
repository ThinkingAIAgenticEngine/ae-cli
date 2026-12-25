---
name: ae-page-builder
version: 3.1.3
description: "Build and update A2UI v3 Space Portal pages, saveable chat table previews, and AgentSpace app-table microapps with live streaming, atomic declare-to-bind datasources, workspace member role actions, shell scripts, declarative workspace apply, and schedules."
---

# ae-page-builder

Build interactive A2UI v3 pages and lightweight `app-table` microapps inside an AgentSpace.
Every page and `app-table` created in a space is visible to all members of that space; space roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) control which `app-table` action buttons and record mutations each viewer sees and can execute.

## 1. Choose the Right Path

| User Goal | Command / Pattern |
| --- | --- |
| Chat table preview | `ae-cli workspace page read-evidence --query-json '<JSON with preview:{title,tableTitle}>'` |
| New portal page (chat) | Emit `ae-ui-stream` ending with `{"op":"done"}`, close the fence, then `ae-cli workspace page create --from-stream` |
| New page (file/inline) | `ae-cli workspace page create --workspace-id <space> --ui @page.json` |
| Tracker / approval app | `ae-cli workspace meta upsert --schema @meta.json --yes` (`initialRows`) -> `Table` (`recordMode: "edit"` in `datasets[].query`) |
| Intake + full ledger | `Form` (`showRecentRecords: false`) above editable `Table` (`recordMode: "edit"`), or standalone `Form` |
| Incremental edit | `ae-cli workspace page patch --page-id <id> --version <ver> --patch @patch.json` (or `patch-card` for one card) |
| Declarative batch sync | `ae-cli workspace apply --workspace-id <space> --manifest @manifest.yaml --yes` |

- In hosted chat, `--workspace-id` (`--space`) is auto-resolved; required standalone.
- Run one direct `ae-cli` command per call — never use `2>&1`, `| head`, `|`, `<`, `>`, `&&`, `;`, piped `--stdin`, or `"$VAR"`. Use `--from-stream` or `@file.json`.
- For a private preview, show results in chat only and do not run `page create`.

---

## 2. Standard 4-Step Page Workflow

### Step 1: Discover only the missing metadata
- **Load on demand**: Read only the specific `references/*.md` needed; never batch-read all examples/`--help` upfront and never scan `/data/app` or `ae-cli` dist files. For a brand-new page request, skip `workspace page list` (run `page list` only when locating an existing page to update or clone).
- **One filter across tables**: Verify the field meanings, types, units, values and affected blocks. For one local filter use the primary `datasetId` and `column` plus explicit `additionalTargets`. Only loaded rows participate. See [the filter example](references/view-spec.md).
- **Page context**: Run `ae-cli workspace page context` to check `capabilities.scriptPublish` before writing scripts, or `--selection @file` / inline JSON to inspect clipboard `ae-page-selection/v1`. In hosted chat, selections and active filters arrive in `<portal_selection>`.
- **`app-table`**: `ae-cli workspace meta list` / `meta get --scene-id <scene> --table-name <table>`. All space members see all rows.
- **`warehouse-sql`**: `ae-cli analysis sql-table list --project-id <id> --queries '["<table>"]'` and `sql-table columns` (`JOIN`, `WITH` CTEs, subqueries, `LIMIT <= 1000`).
- **`ae-report`**: `ae-cli analysis asset search`, `analysis report get`, and `analysis report-data run --preview-rows 1`.
- **`asset`**: `ae-cli workspace asset list` / `asset read`. State sample scope for CSV/Excel files.
- **Public web research**: Use built-in web tools (`web_search_exa` / `web_fetch_exa`) and cite source URLs and read time. No `kind: "web"` mapping exists — embed findings inline (`Table`, `Links`, `Text`; keep `sources[].description` URL-free) and never fabricate figures.
- Stop after metadata for schema-only questions. For static demos, use `sources[].kind: "suggestion"` and never create real workspace Threads, tables, or schedules.

### Step 2: Author or stream one A2UI v3 page definition

Static synthetic demo shape (use `kind: "suggestion"` when showing sample data):

```json
{"schemaVersion":3,"kind":"interactive","title":"Activity demo","datasets":[{"id":"examples","columns":[{"key":"status","type":"string","label":"Status","nullable":false},{"key":"count","type":"number","label":"Items","nullable":false}],"rows":[{"rowId":"one","values":{"status":"Done","count":8}}]}],"sources":[{"id":"demo","kind":"suggestion","description":"Illustrative sample only","datasetIds":["examples"]}],"ui":[{"id":"sample","_type":"Table","title":"Illustrative progress","datasetId":"examples","columns":["status","count"]}],"actions":[]}
```

Live declare-to-bind shape (declare `datasets[].query.mapping` once — the server executes queries, binds all 5 datasource kinds including editable `app-table`, and commits v1 atomically; never provide both `rows` and `query`):

```json
{"schemaVersion":3,"kind":"interactive","title":"Open items","datasets":[{"id":"items","columns":[{"key":"name","type":"string","label":"Name","nullable":false}],"query":{"mapping":{"kind":"app-table","key":"items","datasetId":"items","sceneId":"service","tableName":"items","recordMode":"edit"}}}],"ui":[{"id":"detail","_type":"Table","title":"Items","datasetId":"items","columns":["name"]}],"sources":[],"actions":[]}
```

**Hosted portal streaming (`ae-ui-stream`, 9 JSONL ops)**: Start streaming as soon as fields and layout are known. Use **node-first progressive order**: emit `init`, then `dataset` (`id` + `columns` only for inline data, or `query.mapping` for live declare-to-bind data), then `Section` (`expectedSlots` `1..6`) and leaf `node`s immediately so cards render on canvas right away, then `dataset_rows` + `source` (for inline/static data — never dump large `rows` before the first `node`), then `control`/`action`/`patch`, ending with `done`:

- `{"op":"init","title":"...","viewId":"...","summary":"...","parameterBindings":[...]}`
- `{"op":"dataset","dataset":{"id":"...","columns":[...],"query":{"mapping":{...}}}}` (or `id` + `columns` only before `dataset_rows`)
- `{"op":"node","parentId":"...","afterId":"...","node":{...}}` (`Section` supports `expectedSlots` `1..6`)
- `{"op":"dataset_rows","datasetId":"...","rows":[{"rowId":"...","values":{...}}],"append":false}`
- `{"op":"source","source":{"id":"...","kind":"suggestion"|"user","description":"...","datasetIds":["..."]}}` (inline rows only; never list queried dataset IDs)
- `{"op":"control","control":{...}}` · `{"op":"parameter_binding","binding":{"controlId":"...","targetKey":"...","paramName":"..."}}` · `{"op":"action","action":{...}}` · `{"op":"patch","id":"...","set":{...}}` · `{"op":"done"}`

```ae-ui-stream
{"op":"init","viewId":"open-items","title":"Open items"}
{"op":"dataset","dataset":{"id":"items","columns":[{"key":"name","type":"string","label":"Name","nullable":false},{"key":"points","type":"number","label":"Points","nullable":false}],"query":{"mapping":{"kind":"app-table","key":"items","datasetId":"items","sceneId":"service","tableName":"items","recordMode":"edit"}}}}
{"op":"node","node":{"id":"overview","_type":"Section","title":"Overview","layout":"primary-secondary","expectedSlots":2}}
{"op":"node","parentId":"overview","node":{"id":"trend","_type":"Chart","title":"Points by item","datasetId":"items","chartType":"bar","x":"name","series":["points"]}}
{"op":"node","parentId":"overview","node":{"id":"detail","_type":"Table","title":"Items","datasetId":"items","columns":["name","points"]}}
{"op":"done"}
```

### Step 3: Commit once and iterate incrementally
- **Create**:
  - Hosted chat: close `ae-ui-stream` after `{"op":"done"}`, then `ae-cli workspace page create --from-stream` (atomic server read + query + bind + save v1).
  - File/inline: `ae-cli workspace page create --workspace-id <space> --ui @page.json` (top-level `parameterBindings` supported).
  - Each create is new; if response is lost, check `page list`. Omit `pendingData` and `failedData` in input.
- **Update** (read `--version` via `page get`; on `409` re-read):
  - `page patch --page-id <id> --version <ver> --patch @patch.json` — incremental `controls`/`datasets`/`sources`/`nodes`/`parameterBindings`.
  - `page patch-card --page-id <id> --version <ver> --block-id <blockId> [--metric-id <metricId>] --card @card.json` — replace one card or metric (`_type` or `datasetId`).
  - `page update --page-id <id> --version <ver> [--title "<t>"] [--ui @page.json]` — full update with `datasets[].query`; compatible column changes need no unbind.

### Step 4: Bindings, `app-table`, schedules & roles
- **Editable `app-table` & `Form`**: Declare `recordMode: "edit"` in `datasets[].query.mapping` at create. Use `Table` alone (add drawer/edit/delete/actions), `Form` (`showRecentRecords: false`) above editable `Table`, or standalone `Form`. Use `datasource-bind --page-id <id> --version <ver> --mapping '<JSON>' --share-results true --yes` to modify existing pages.
- **Roles**: All members see rows; `meta.actions[].allowedRoles`, `meta.permissions`, and `fields[].writableRoles` govern actions (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`). Manage roles:
  - `ae-cli workspace member list --workspace-id <space> [--candidate-query "<name>"]`
  - `ae-cli workspace member add --workspace-id <space> --user-id <uid> --role ADMIN|MEMBER|VIEWER --yes`
  - `ae-cli workspace member update --workspace-id <space> --user-id <uid> --role ADMIN|MEMBER|VIEWER --yes`
- Check `version` and `datasourcesBound` (or `page get` / `page data`). Do not call `datasource-run` just to verify a binding.

---

## 3. Data Integrity & Guardrails

- Ground numbers, labels, and comparisons in observed data; store `null` (`nullable: true`) instead of inventing zeros.
- Keep `readAt` separate from `source watermark`; pass `"fresh": true` (and `--use-cache false`) only when fresh data is requested.
- Distinct counts across overlapping slices are non-additive; compute combined distinct counts at source grain.
- Reference secrets by key name only (`secretKeys`, `urlSecretKey`, `tokenSecretKey`); never place plaintext secrets in manifests, scripts, or mappings.
- Keep labels, titles, and explanations in the user's language.

## References

- **A2UI v3 schema, 24 chart types, `seriesField`, `Form.showRecentRecords`, polarity, article cards** -> [references/view-spec.md](references/view-spec.md)
- **Page commands, atomic create, `page patch`, `read-evidence`, 5 datasources, scripts, `apply`, schedules** -> [references/pages-and-datasources.md](references/pages-and-datasources.md)
- **MicroApps: `meta`, `record`, `app-table` actions, `Form` + `Table` pairing, member roles, exports** -> [references/microapp.md](references/microapp.md)
