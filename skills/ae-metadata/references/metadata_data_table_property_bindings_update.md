# metadata data-table property-bindings-update

> Capability id: `metadata.data_table.property_bindings_update` · Domain: `metadata`.

```bash
ae-cli metadata data-table property-bindings-update --project-id <project_id> --data-table-id <id> --bind-properties '<bind_json>'
ae-cli metadata data-table property-bindings-update --project-id <project_id> --data-table-id <id> --bind-properties '[{"property_name":"device","property_scope":"event","dict_columns":[{"column_name":"device_model","select_type":"string"},{"column_name":"score","select_type":"number"}]}]'
ae-cli metadata data-table property-bindings-update --project-id <project_id> --data-table-id <id> --unbind-properties '[{"property_name":"device","property_scope":"event"}]'
```

| Parameter | Required | Description |
|---|---|---|
| `--project-id` / `-p` | Yes | Numeric project ID. |
| `--data-table-id` | Yes | Data table ID. |
| `--bind-properties` | No | Properties to bind as a JSON array. Each item requires `property_name` and `property_scope` and accepts optional `dict_columns` and `timestamp_join_format`. |
| `--unbind-properties` | No | Properties to unbind as a JSON array. Each item requires `property_name` and `property_scope`. |

For each binding, omit `dict_columns` or pass `[]` to bind all table columns. For a subset, use objects with `column_name` and optional `select_type` (defaults to `string`). Use [`metadata data-table get`](metadata_data_table_get.md#inspect-columns-and-bindings) to confirm types and include the table's actual primary key in every nonempty list. The explicit example assumes `device_model` is the primary key. If execution returns `DICT_COLUMNS_PRIMARY_KEY_REQUIRED`, add the reported key before retrying.

This is a write command. Use the direct property dimension-table commands when binding a single property is the user-facing goal.
