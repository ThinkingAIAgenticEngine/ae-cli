# project mark-time create

Use when the user needs to create a project date marker.

Do not use it for unrelated project-management actions or for fields not present in the common-service capability schema. Do not send camelCase aliases.

Command:

```bash
ae-cli project mark-time create --project-id <project_id> --marked-at <marked_at> --zone-offset <zone_offset> --content <content> --is-visible <is_visible> --tags '["Sale"]'
```

Capability id: `project.mark_time.create`.

Input sends `project_id`, `marked_at`, `zone_offset`, `content`, `is_visible`, `tags`. Payload keys, JSON arrays, and projection fields must follow the common-service snake_case input schema.

Output uses the gateway envelope: success is `ok=true,data,meta`; failure is `ok=false,error`. Preserve `request_id` and `invocation_id` when present.

## Parameters
| Parameter | Required | Description |
|---|---|---|
| `--project-id` | Yes | Numeric project ID. |
| `--marked-at` | Yes | Marker timestamp, for example yyyy-MM-dd HH:mm. |
| `--zone-offset` | No | Marker time zone offset. |
| `--content` | Yes | Marker content. |
| `--tags` | No | JSON array of nonblank names, up to 24 UTF-16 units each. A marker can have up to five distinct tags. Existing names reuse their colors. |
| `--is-visible` | No | Whether the marker is visible. 1 visible, 0 hidden. |

Marker content is limited to 200 characters. When the project enables time zones, fixed offsets are -12..14 and 99 selects stored local time. Omitted offsets and disabled project time zones retain the existing project-default behavior.

Pass new and existing names in one save. Do not create a placeholder marker or put tag names in the content. To tag an existing marker use [update](project_mark_time_update.md).

Read back the returned `id` with [marker list](project_mark_time_list.md) and verify the saved `tags`. If the gateway rejects tag fields or lacks the capability, report the missing support and stop. Never retry without tags. Change report settings only for explicit report visibility requests. Follow [report verification](report_presentation.md#date-markers-on-a-report).
