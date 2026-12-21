# Dynamic MicroApps: `meta`, `record`, `app-table` & Member Roles

Pages and `app-table` datasets are visible to all space members. Action buttons, row edits, and writable fields follow the table's role policy (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`). Set `recordMode: "edit"` on the `app-table` mapping for editable/actionable tables (supported directly during `page create`); keep `"read"` for display-only views.

---

## 1. Logical Table Schemas (`workspace meta`)

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace meta list` | List logical tables in the space (optional `--scene-id`) | read |
| `ae-cli workspace meta get` | Read one schema and its current `revision` (`--scene-id`, `--table-name`) | read |
| `ae-cli workspace meta upsert` | Create or update a table schema (`--schema @file` or inline JSON) | high-risk-write |

### Copyable Schema Example (`meta.json`)

- Field types: `text | number | select | textarea | date | boolean | json` (`select` requires non-empty `options: [{ label, value }]`).
- Pass optional `initialRows` (up to 500 rows) when creating a new table to seed starter items in one call (works in both portal chat and standalone CLI).
- Include `"expectedRevision": <rev>` from `meta get` when updating an existing schema.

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
    { "key": "channel", "label": "Channel", "type": "select", "options": [{"label": "Search", "value": "search"}, {"label": "Social", "value": "social"}] },
    { "key": "reason", "label": "Review reason", "type": "textarea" }
  ],
  "actions": [
    {
      "actionId": "approve", "label": "Approve", "allowedRoles": ["OWNER", "ADMIN"],
      "fromStatuses": ["pending"], "toStatus": "approved", "requireComment": false,
      "callback": { "kind": "webhook", "urlSecretKey": "A2UI_CALLBACK_URL", "tokenSecretKey": "A2UI_CALLBACK_TOKEN", "timeoutMs": 10000 }
    },
    {
      "actionId": "reject", "label": "Reject", "allowedRoles": ["OWNER", "ADMIN"],
      "fromStatuses": ["pending"], "toStatus": "rejected", "requireComment": true
    }
  ]
}
```

- **Action callbacks**: `kind: "webhook"` (`urlSecretKey`, optional `tokenSecretKey`, `headers`, `timeoutMs` `1000..30000`) or `kind: "shell"` (`scriptPath`, `scriptDigest`, `secretKeys`; check `capabilities.scriptPublish` via `page context` first). Reference secret key names only — `OWNER`/`ADMIN` sets secrets out-of-band via `ae-cli workspace secret set` in a local terminal.

---

## 2. Business Records (`workspace record`)

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace record list` | List rows, `version`, and `status` (`--scene-id`, `--table-name`, optional `--status`, `--limit 1..200`, `--cursor`) | read |
| `ae-cli workspace record create` | Insert a row (`--scene-id`, `--table-name`, `--row-json` inline or `@file`, optional `--biz-key`) | high-risk-write |
| `ae-cli workspace record update` | Patch fields at `--record-version` (`--scene-id`, `--table-name`, `--record-id`, `--record-version`, `--row-json` inline or `@file`) | high-risk-write |
| `ae-cli workspace record act` | Run `--action` at `--record-version` (`--scene-id`, `--table-name`, `--record-id`, `--record-version`, `--action`, optional `--comment`, `--page-id`) | high-risk-write |
| `ae-cli workspace record export-confirmed` | Export `approved` records to a new local `--output` file (`--page-id` or `--table true --scene-id --table-name`) | read |

---

## 3. Wiring `app-table`, `Form` + `Table`, & Space Member Roles

1. **Upsert table**: `ae-cli workspace meta upsert --schema @meta.json --yes` (`--workspace-id` is auto-resolved in hosted chat).
2. **Create page in one step** (`recordMode: "edit"` is allowed directly in `datasets[].query.mapping`):
   - **Operational tracker / approval table**: `Table` (`selection: "multiple"` for row/batch actions; include `"status"` with `badgeColumns`) — edit mode provides built-in add-record drawer, row edit/delete, and actions.
   - **Inline intake + full ledger on the same page**: Place `Form` with `"showRecentRecords": false` above the full editable `Table` (`recordMode: "edit"`). `Form` submissions refresh the bound `Table` automatically, and `showRecentRecords: false` avoids duplicating the 50-row preview list.
   - **Pure intake page**: Standalone `Form` (omit `showRecentRecords` or keep `true` to show its built-in recent-records table).
   - `Form.fields[].options` accepts both `string[]` and `{ label, value }[]` (UI shows `label`, submits `value`).
3. **Update or replace binding on an existing page** (optional when already declared at `create`):
   ```bash
   ae-cli workspace page datasource-bind --page-id <page> --version <ver> --mapping '{"key":"review_source","datasetId":"review_records","kind":"app-table","recordMode":"edit","sceneId":"creative_ops","tableName":"asset_reviews"}' --share-results true --yes
   ```
4. **Assign shared-space roles** (`OWNER`/`ADMIN`):

| Command | Purpose | Risk |
| --- | --- | ---: |
| `ae-cli workspace member list` | List members or search candidates (`--candidate-query`) | read |
| `ae-cli workspace member add` | Add user to shared space (`--user-id`, `--role`) | high-risk-write |
| `ae-cli workspace member update` | Change shared space role (`--user-id`, `--role`) | high-risk-write |

```bash
ae-cli workspace member list --workspace-id <space> --candidate-query "Alice"
ae-cli workspace member add --workspace-id <space> --user-id <uid> --role VIEWER --yes
ae-cli workspace member update --workspace-id <space> --user-id <uid> --role ADMIN --yes
```
- `OWNER`/`ADMIN` see actions whose `allowedRoles` include them; `MEMBER`/`VIEWER` still see all rows and only buttons granted in `meta.actions`.
