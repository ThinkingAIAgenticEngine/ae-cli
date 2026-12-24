# project mark-time-tag create

Use `project.mark_time_tag.create` to create or reuse a name and append it to an existing marker. Do not create unused tags. Resolve the target with [marker list](project_mark_time_list.md). For a new marker, pass all names directly to [marker create](project_mark_time_create.md).

```bash
ae-cli project mark-time-tag create --project-id 1 --mark-time-id 42 --name "Sale"
```

All three flags are required. A name must be nonblank and at most 24 UTF-16 units. A marker accepts at most five tags. Adding the same name twice is idempotent. Verify the returned marker ID and tags by listing the marker again. For a named report also follow [report verification](report_presentation.md#date-markers-on-a-report).
