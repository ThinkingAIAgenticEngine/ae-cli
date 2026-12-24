# analysis ad-integration export

Use only when the user wants a portable plan configuration file. For execution records use [history](history.md).

```bash
ae-cli analysis ad-integration export --project-id "$SOURCE_PROJECT" --output-file all.json
ae-cli analysis ad-integration export --project-id "$SOURCE_PROJECT" --ids '["17","42"]' --output-file selected.json
```

Capability ID: `analysis.ad_integration.export`.

Requires view access. Use distinct positive IDs from [list](list.md). Quote large IDs. Omit `--ids` to include all available plans, including disabled or migrating plans. An empty selection, an unavailable ID or a configuration parse error fails the whole export.

The result includes the count, local path, bytes, run and artifact IDs. Use a new .json path. Downloads are private and never replace an existing file. The server produces a UTF-8 version 1 file up to 10 MiB. The CLI saves the downloaded bytes unchanged. Authorization values are masked with `***`. Other custom settings may contain sensitive information. Do not print the file or commit it. Use [import](import.md) to transfer it.

## Reporting a successful export

Use the default JSON output. Table output omits `meta`. Report `data.total` and `data.output_path`, then check the top-level `meta.warnings` on `stdout`. If it is missing or empty, report success without inferring cleared fields from the file.

For every warning with `code` equal to `CONFIG_FIELDS_CLEARED`, group the exact paths in `fields` by plan. Use `display_name` and the zero-based `index` in `configs[index]` to distinguish unnamed plans or duplicate names. Keep the export status successful. Remind the user to re-enter target values locally and review any cleared filters before import. Show only field paths, never their values. Do not request credentials in chat.

### Example response

> Exported 1 plan to `selected.json`. For **Campaign costs** (`configs[0]`), re-enter `authorization.app_id` and review `extra_params.package` locally before importing into the target project.

## Export failures

For `PLAN_NOT_AVAILABLE`, check all IDs in `meta.ids` against the source project. For `CONFIG_EXPORT_PARSE_ERROR`, report the first affected `meta.id`. Both failures stop the export before download.
