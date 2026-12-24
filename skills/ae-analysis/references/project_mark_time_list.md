# project mark-time list

Use when the user needs to list project date markers.

Do not use it for unrelated project-management actions or for fields not present in the common-service capability schema. Do not send camelCase aliases.

Command:

```bash
ae-cli project mark-time list --project-id <project_id> --tag-names '["Sale","KR"]' --query <query> --fields <fields> --limit <limit> --offset <offset> --zone-offset <zone_offset>
```

Capability id: `project.mark_time.list`.

Input sends `project_id`, `tag_names`, `query`, `fields`, `limit`, `offset`, `zone_offset`. Payload keys, JSON arrays, and projection fields must follow the common-service snake_case input schema.

Output uses the gateway envelope: success is `ok=true,data,meta`; failure is `ok=false,error`. Preserve `request_id` and `invocation_id` when present.

## Parameters
| Parameter | Required | Description |
|---|---|---|
| `--project-id` | Yes | Numeric project ID. |
| `--tag-names` | No | Nonempty JSON array. Match any exact name and apply the content query before pagination. |
| `--query` | No | Optional keyword filter. |
| `--fields` | No | Optional snake_case fields to return. |
| `--limit` | No | Optional page size. Default: 50, maximum: 200. |
| `--offset` | No | Optional page offset. Default: 0. |
| `--zone-offset` | No | Dashboard locked time zone offset. |

The default fields include `tags`, an array of objects with `key` and optional `color`. Untagged markers return an empty array. To verify a write, request `--fields '["id","mark_time","zone_offset","mark_content","is_show","tags"]'` and locate its exact ID across pages. Omit tag filters during verification so a missing tag remains detectable. For usage counts use [tag list](project_mark_time_tag_list.md).
