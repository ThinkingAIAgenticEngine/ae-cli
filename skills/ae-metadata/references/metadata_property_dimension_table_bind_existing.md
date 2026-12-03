# metadata property bind-existing-dimension-table

> Capability id: `metadata.property.bind_existing_dimension_table` · Domain: `metadata`.

## Command

```bash
ae-cli metadata property bind-existing-dimension-table --project-id <project_id> --property-name <name> --property-scope user --data-table-id <id>
ae-cli metadata property bind-existing-dimension-table --project-id <project_id> --property-name <name> --property-scope event --data-table-id <id> --dict-columns '[{"column_name":"device_model","select_type":"string"},{"column_name":"score","select_type":"number"}]'
```

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `--project-id` / `-p` | Yes | Numeric project ID. |
| `--property-name` | Yes | Property technical name. |
| `--property-scope` | Yes | Property owner table, for example `event` or `user`. |
| `--data-table-id` | Yes | Existing dimension data table ID. |
| `--timestamp-join-format` | No | Timestamp join format. |
| `--dict-columns` | No | JSON array of objects with `column_name` and optional `select_type` (defaults to `string`). The CLI also accepts string entries as shorthand. Omit or pass `[]` to bind all table columns. An explicit nonempty list must contain the actual table primary key. |

## Decision Rules

- Confirm the property with `analysis-meta property get` or `analysis-meta property list`.
- Read the table with [`metadata data-table get`](metadata_data_table_get.md#inspect-columns-and-bindings). Find the actual primary key in `columns[].is_primary_key` and use the table's technical column names and types. The explicit example assumes `device_model` is the primary key.
- If execution returns `DICT_COLUMNS_PRIMARY_KEY_REQUIRED`, add the reported key to the explicit list. Omit the option if all columns should be bound.
- This is an ordinary `write` command and does not require CLI confirmation.

## Repair a historical binding

If the same table is already bound to the property and the saved binding omits the primary key, inspect that binding and check which reports or other assets consume its dimension properties before changing it.

1. Record the exact project, table ID, property name and scope, join format if set, and the bound columns and their types. Prepare an explicit list with the actual primary key and the existing columns and types. Use the original table column names in this list.
2. Use [`metadata data-table property-bindings-update --unbind-properties`](metadata_data_table_property_bindings_update.md) on the same table ID, targeting only the affected property. Verify that the binding was removed before proceeding.
3. Bind the property back to the same table with the prepared list and original join format, using the lowercase format name for the CLI. Read the table again to verify the binding, then rerun the affected report with the repaired dimension property as a grouping.
