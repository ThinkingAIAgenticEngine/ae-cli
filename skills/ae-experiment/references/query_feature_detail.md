# experiment feature get

Query Feature detail by key and optional version.

```bash
ae-cli experiment feature get --project-id <id> --feature-key <key> [--version <versionId>]
```

Flags:
- `--project-id`, `-p`: Project ID.
- `--feature-key`: Feature key.
- `--version`: Optional Feature version ID.

Response shape: the Feature is in `data.item`, with recursively snake_case keys such as `feature_key` and `target_platform`.

## Feature enum values

Omit `--version` to read the workspace options at `data.item.enum_options`. Each option has a
`value` for experiment assignment and a `display_name` for the Web selector. Feature list
returns `enum_options` on each item.
An empty array allows the usual type-based group values.

```bash
ae-cli experiment feature get --project-id 1 --feature-key button_color
ae-cli experiment feature update-enum-values --project-id 1 --feature-key button_color --enum-options '[{"value":"blue","display_name":"Ocean"},{"value":"green","display_name":"Forest"}]'
```

Supply the complete ordered list. Pass `[]` to clear the options. Each option requires a
non-blank display name and a value string, such as `"true"` for a Boolean, `"42"` for a number, or
JSON text such as `"{\"enabled\":true}"` for a JSON Feature. Hermes checks type compatibility and
duplicate actual values on save. Use actual values when saving experiment groups.
