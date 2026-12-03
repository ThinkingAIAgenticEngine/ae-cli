# metadata property create-and-bind-csv-dimension-table

> Capability id: `metadata.property.create_and_bind_csv_dimension_table` · Domain: `metadata`.

## Command

```bash
ae-cli metadata property create-and-bind-csv-dimension-table --project-id <project_id> --property-name <name> --property-scope user --input-file-id <input_file_id> --data-table-name datatable_<project_id>_<name> --columns '<columns_json>'
ae-cli metadata property create-and-bind-csv-dimension-table --project-id <project_id> --property-name <name> --property-scope user --input-file-id <input_file_id> --dict-columns '[{"column_name":"device_model","select_type":"string"},{"column_name":"brand","select_type":"string"}]'
```

## Parameters

| Parameter | Required | Description |
|---|---|---|
| `--project-id` / `-p` | Yes | Numeric project ID. |
| `--property-name` | Yes | Property technical name. |
| `--property-scope` | Yes | Property owner table, for example `event` or `user`. |
| `--input-file-id` | Yes | ID returned by `analysis input-file upload`. |
| `--data-table-name` | No | Optional technical data table name. If supplied, use `datatable_<project_id>_<name>`. |
| `--display-name` | No | Human-readable table name. |
| `--description` | No | Table description. |
| `--columns` | No | CSV table column definitions in CSV header order. Preferred fields are `column_name`, `select_type`, and `column_desc`. The CLI also accepts the `name`, `type`, and `display_name` aliases. |
| `--timestamp-join-format` | No | Timestamp join format. |
| `--dict-columns` | No | Binding columns as a JSON array of objects with `column_name` and optional `select_type` (defaults to `string`). Omit or pass `[]` to bind all table columns. An explicit nonempty list must contain the actual primary key. |

## Decision Rules

- Discover the purpose with `analysis input-file purpose list`, then upload the CSV with `analysis input-file upload --purpose data_table.csv`.
- Do not invent `input_file_id`; use the value returned by upload.
- If you provide `--data-table-name`, it must include the project segment, for example `datatable_2_user_dict`.
- Use this one-step command when the user wants a new CSV dimension table bound to a property.
- The first CSV column is the table primary key. The explicit example assumes `device_model` is the first column. Include it alongside any other selected columns and use the table's column types.
- A list missing the key fails with `DICT_COLUMNS_PRIMARY_KEY_REQUIRED` and rolls back the new table. Add the reported key, or omit the option when all columns should be bound.
- This is an ordinary `write` command and does not require CLI confirmation.
