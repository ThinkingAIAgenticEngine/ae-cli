# Dynamic MicroApps: Logical Tables (`meta`), Records (`record`) & `app-table`

Space members can query all rows and fields of the requested business table. Omit `ownerScope` by default. Set `ownerScope: "current_user"` only when the person explicitly requests their own records. This filter grants no write or action permission. Schema permissions govern create, update and delete. Preserve field write limits and action roles.

Use `recordMode: "edit"` for a working tracker, record maintenance or workflow actions. For display and verification keep the default `recordMode: "read"`. The current operator still needs row, field and action permissions. Handle a pending `recordEditQuestion` as described in [binding confirmation](pages-and-datasources.md). Wait for the committed binding before offering edit actions. Enabling edits never authorizes a record mutation.

Stateful portal microapps (trackers, operational registers, review queues, approval workflows, and editable tables) unify around three building blocks:

1. **`workspace meta`** — defines the logical table schema (`fields`, `initialStatus`, `permissions`, and role-gated status transition `actions` with optional `webhook` or `shell` callbacks).
2. **`workspace record`** — creates, updates, transitions (`act`), lists, and exports rows with optimistic concurrency (`recordVersion` / `expectedVersion`).
3. **`app-table` datasource + A2UI v3 `Table`** — binds any portal `Table` (`selection: "none" | "single" | "multiple"`, `badgeColumns` on `status`) directly to `{ sceneId, tableName }`. Only edit mode can expose authorized actions. A request to display, review, refresh or bind a table leaves it read-only.

Explicit `--scene-id` and `--table-name` (`^[A-Za-z0-9_-]{1,64}$`, `tableName` cannot start with `_`) are required on all table and record operations; there is no hardcoded default table or top-level review envelope field.

---

## 1. Logical Table Schemas (`workspace meta`)

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace meta list` | List logical table schemas in the AgentSpace (optional `--scene-id`) | read |
| `ae-cli workspace meta get` | Read one schema and its current `revision` (`--scene-id`, `--table-name` required) | read |
| `ae-cli workspace meta upsert` | Create or update a logical table schema (`--schema @file`) | high-risk-write |

### Copyable Schema Definition (`meta.json`)

Each field requires `key`, `label`, and `type` (`text | number | select | textarea | date | boolean | json`; `select` requires non-empty `options: [{ label, value }]`). Each action requires `actionId`, `label`, `allowedRoles` (non-empty; `VIEWER` cannot trigger callbacks), `fromStatuses`, and `toStatus`.

```json
{
  "sceneId": "creative_ops",
  "tableName": "asset_reviews",
  "title": "Asset reviews",
  "initialStatus": "pending",
  "permissions": {
    "create": { "roles": ["OWNER", "ADMIN", "MEMBER"] },
    "update": { "roles": ["OWNER", "ADMIN"], "scope": "all" },
    "delete": { "roles": ["OWNER", "ADMIN"], "scope": "all" }
  },
  "fields": [
    { "key": "asset_name", "label": "Asset name", "type": "text", "required": true },
    { "key": "channel", "label": "Channel", "type": "select", "options": [{ "label": "Search", "value": "search" }, { "label": "Social", "value": "social" }] },
    { "key": "reason", "label": "Review reason", "type": "textarea" }
  ],
  "actions": [
    {
      "actionId": "approve",
      "label": "Approve",
      "allowedRoles": ["OWNER", "ADMIN"],
      "fromStatuses": ["pending"],
      "toStatus": "approved",
      "requireComment": false,
      "callback": {
        "kind": "webhook",
        "urlSecretKey": "A2UI_CALLBACK_URL",
        "tokenSecretKey": "A2UI_CALLBACK_TOKEN",
        "timeoutMs": 10000
      }
    },
    {
      "actionId": "reject",
      "label": "Reject",
      "allowedRoles": ["OWNER", "ADMIN"],
      "fromStatuses": ["pending"],
      "toStatus": "rejected",
      "requireComment": true
    }
  ]
}
```

- **Optimistic locking**: When updating an existing schema, include `"expectedRevision": <revision>` from `meta get` (or manage declaratively via `ae-cli workspace apply`).
- **Action callbacks**:
  - Prefer declarative `kind: "webhook"` (`urlSecretKey` defaults to `"A2UI_CALLBACK_URL"`, optional distinct `tokenSecretKey`, custom `headers` without overriding protected auth/transport headers, `timeoutMs` `1000..30000`).
  - Use `kind: "shell"` (`scriptPath`, `scriptDigest` from `workspace script publish`, optional `secretKeys`, `inputPaths`, `interpreter`) when payload transformation or custom signing is required.
  - Register secret values beforehand via `ae-cli workspace secret set --workspace-id <space> --key <KEY_NAME> --yes < secret.txt`.
  - If a synchronous callback fails, the server returns an explicit error without advancing the row into an unrecoverable stuck state so the operator can fix the downstream endpoint/secret and retry the action button.

```bash
ae-cli workspace meta upsert --workspace-id "$SPACE_ID" --schema @./meta.json --dry-run
ae-cli workspace meta upsert --workspace-id "$SPACE_ID" --schema @./meta.json --yes
```

---

## 2. Business Records (`workspace record`)

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace record list` | List rows, `version`, and `status` (`--scene-id`, `--table-name` required; optional `--status`, `--limit 1..200`, `--cursor`) | read |
| `ae-cli workspace record create` | Insert a row in `initialStatus` (`--scene-id`, `--table-name`, `--row-json` required; optional `--biz-key`) | high-risk-write |
| `ae-cli workspace record update` | Patch fields at exact `--record-version` (`--scene-id`, `--table-name`, `--record-id`, `--record-version`, `--row-json` required) | high-risk-write |
| `ae-cli workspace record act` | Execute `--action` at exact `--record-version` (`--scene-id`, `--table-name`, `--record-id`, `--record-version`, `--action` required; optional `--comment`, `--page-id`) | high-risk-write |
| `ae-cli workspace record export-confirmed` | Save confirmed (`approved`) records package to a new local `--output` JSON file (`--page-id <id>` or `--table true --scene-id <scene> --table-name <table>`) | read |

- **Idempotent creation & soft-delete key reuse**: Pass `--biz-key <upstream-id>` on `record create` to deduplicate retries within `(workspace, table)`. Active duplicates return `409`; soft-deleted rows automatically release their `bizKey` so a fresh record with the same business key can be recreated cleanly.
- **Version-checked updates & transitions**: Always read exact `--record-id` and `--record-version` from `record list` (following `cursor` pagination when needed). Pass `--comment` whenever the target action sets `requireComment: true`.

```bash
ae-cli workspace record create --workspace-id <space> --scene-id creative_ops --table-name asset_reviews --biz-key item-101 --row-json '{"asset_name":"Summer Hero","channel":"social","reason":"Ready for launch"}' --dry-run
ae-cli workspace record create --workspace-id <space> --scene-id creative_ops --table-name asset_reviews --biz-key item-101 --row-json '{"asset_name":"Summer Hero","channel":"social","reason":"Ready for launch"}' --yes

ae-cli workspace record act --workspace-id <space> --scene-id creative_ops --table-name asset_reviews --record-id <id> --record-version <ver> --action approve --dry-run
ae-cli workspace record act --workspace-id <space> --scene-id creative_ops --table-name asset_reviews --record-id <id> --record-version <ver> --action approve --yes
```

---

For a new portal tracker, put starter items in the schema file as a top-level `initialRows` array of field values, e.g. `"initialRows":[{"title":"Plan the week","done":false}]` for a text title and boolean done field. The table and its rows are created together. Use the page controls for later changes.

## 3. Wiring `app-table` into Portal Pages

The following example assumes the user explicitly requested record maintenance. For review alone, keep the table read-only and omit mutation controls.

1. Scaffold or author a v3 page with a `Table` block (`selection: "multiple"` to enable both per-row action buttons and the top multi-select batch action bar; include `"status"` in `columns` and map status tones in `badgeColumns`, or use `presentation: "cards"` for card-style review queues):
   ```bash
   ae-cli workspace page scaffold --template review --scene-id creative_ops --table-name asset_reviews --title "Creative Asset Review" --output ./page.json
   ae-cli workspace view validate --ui @./page.json
   ae-cli workspace page create --workspace-id <space> --page-key creative-review --ui @./page.json
   ```
2. Bind the table's dataset to `kind: "app-table"` (or manage schema + page + binding together in `workspace apply`):
   ```json
   {
     "key": "review_source",
     "datasetId": "review_records",
     "kind": "app-table",
     "recordMode": "edit",
     "sceneId": "creative_ops",
     "tableName": "asset_reviews"
   }
   ```
   ```bash
   ae-cli workspace page datasource-bind --workspace-id <space> --page-id <page> --version <ver> --mapping @./app-table-source.json --share-results true --dry-run
   ae-cli workspace page datasource-bind --workspace-id <space> --page-id <page> --version <ver> --mapping @./app-table-source.json --share-results true --yes
   ```

---

## 4. Exporting Confirmed Record Packages (`export-confirmed`)

Export verified `approved` records and their latest audit trail to a new local JSON file (existing files are never overwritten; never widen a failed page-scoped export to `--table true` without explicit user authorization):

- **Page-scoped**: `ae-cli workspace record export-confirmed --workspace-id <space> --page-id <page> --output ./confirmed-page.json`
- **Table-scoped**: `ae-cli workspace record export-confirmed --workspace-id <space> --table true --scene-id <scene> --table-name <table> --output ./confirmed-table.json`
