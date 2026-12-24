# analysis dashboard-layout remove

Capability id: `analysis.dashboard_layout.remove`

This high-risk write detaches report and tag cards without deleting their source assets. Removing a note deletes its contents. Confirm the intended targets with the user and follow the CLI confirmation flow. Read [the board](dashboard_layout_get.md) first.

```bash
ae-cli analysis dashboard-layout remove --project-id 1 --dashboard-id 22 --reports-version 7 --card-ids '["31","tag_8"]' --dry-run
# Summarize what will be removed and wait for explicit user confirmation before using --yes.
ae-cli analysis dashboard-layout remove --project-id 1 --dashboard-id 22 --reports-version 7 --card-ids '["31","tag_8"]' --preview --yes
# Inspect all automatic moves before saving.
ae-cli analysis dashboard-layout remove --project-id 1 --dashboard-id 22 --reports-version 7 --card-ids '["31","tag_8"]' --yes
```

Check removed cards and automatic vertical compaction before committing without --preview. Use a new read after a version conflict. Removed cards in the response describe the change and are absent from the persisted layout.

Do not use for deleting original reports or tags, or for moving cards.
