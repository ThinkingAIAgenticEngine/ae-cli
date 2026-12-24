# project mark-time-tag list

List tags currently used by project date markers with `project.mark_time_tag.list`. Do not use this to find individual markers. Use [marker list](project_mark_time_list.md) with `--tag-names` for that.

```bash
ae-cli project mark-time-tag list --project-id 1 --limit 50 --offset 0
```

The project ID is required. Pagination is optional and applies after aggregation. Each returned item contains the exact `key`, optional `color` and distinct marker `count`. Follow `next_offset` while `has_more` is true. Removing the last association removes that name from this list.
