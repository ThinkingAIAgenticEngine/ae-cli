# project mark-time update

Use when the user needs to update a project date marker.

Do not use it for unrelated project-management actions or for fields not present in the common-service capability schema. Do not send camelCase aliases.

Command:

```bash
ae-cli project mark-time update --project-id <project_id> --mark-time-id <mark_time_id> --marked-at <marked_at> --zone-offset <zone_offset> --content <content> --is-visible <is_visible> --tags '["Sale"]'
```

Capability id: `project.mark_time.update`.

Input sends `project_id`, `mark_time_id`, `marked_at`, `zone_offset`, `content`, `is_visible`, `tags`, `tag_mode`. Payload keys, JSON arrays, and projection fields must follow the common-service snake_case input schema.

Output uses the gateway envelope: success is `ok=true,data,meta`; failure is `ok=false,error`. Preserve `request_id` and `invocation_id` when present.

## Parameters
| Parameter | Required | Description |
|---|---|---|
| `--project-id` | Yes | Numeric project ID. |
| `--mark-time-id` | Yes | Date marker ID. |
| `--marked-at` | Full edit | Marker timestamp, for example yyyy-MM-dd HH:mm. |
| `--zone-offset` | No | Marker time zone offset. |
| `--content` | Full edit | Marker content. |
| `--tag-mode` | No | With tags only. Defaults to append. Use replace only for an explicit replacement or clear. |
| `--tags` | No | JSON array of nonblank names, up to 24 UTF-16 units each. A marker can have up to five distinct tags. Existing names reuse their colors. |
| `--is-visible` | No | Whether the marker is visible. 1 visible, 0 hidden. |

Marker content is limited to 200 characters. When the project enables time zones, fixed offsets are -12..14 and 99 selects stored local time. Omitted offsets and disabled project time zones retain the existing project-default behavior.

For an existing marker, resolve its ID with [marker list](project_mark_time_list.md). If time, time zone and content identify several candidates, ask which one to edit. For a tag-only change omit all marker details, including the display time and visibility. Full edits require both timestamp and content. Omitting tags preserves them.

```bash
ae-cli project mark-time update --project-id 1 --mark-time-id 42 --tags '["KR"]'
ae-cli project mark-time update --project-id 1 --mark-time-id 42 --tag-mode replace --tags '["Sale","KR"]'
ae-cli project mark-time update --project-id 1 --mark-time-id 42 --tag-mode replace --tags '[]'
```

Read back the returned `id` with [marker list](project_mark_time_list.md) and verify the saved `tags`. If the gateway rejects tag fields or lacks the capability, report the missing support and stop. Never retry without tags. Change report settings only for explicit report visibility requests. Follow [report verification](report_presentation.md#date-markers-on-a-report).
