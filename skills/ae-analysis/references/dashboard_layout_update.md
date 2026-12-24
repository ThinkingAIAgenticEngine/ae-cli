# analysis dashboard-layout update

Capability id: `analysis.dashboard_layout.update`

Start with [dashboard-layout get](dashboard_layout_get.md). Use exact string IDs and a fresh reports_version. Ask the server for a plan with --preview. Check each changed card, before box, final x/y/w/h, added, moved, resized, copied, automatic and removed flags. Omit --preview to commit the same request. Verify applied, version and final boxes, then read back. A normal gateway --dry-run validates input and does not replace a layout preview.

## Copy reports and insert a row

1. Read source cards in the requested order. To change analysis conditions, read each [report definition](report_get.md), then [create a separate report](report_create.md) with the requested changes and compatible source presentation. Omit --dashboard-ids. Record the returned report IDs immediately. Leave original reports untouched.
2. In this example new reports 31 and 32 inherit the card presentation and compatible frame sizes of 11 and 12. Use --source-dashboard-id for a different readable source board in this project. Omit add_report when a target is already attached. To reference an existing report without copying, use its ID with add_report and omit from.
3. On failure report the created IDs. Reread the destination, reuse these IDs and plan only remaining work. Never blindly repeat report creation or replay an old version. All changes in a layout request are saved together.

```bash
ae-cli analysis dashboard-layout update --project-id 1 --dashboard-id 22 --reports-version 7 --mode top --changes '[{"id":"31","add_report":true,"from":"11"},{"id":"32","add_report":true,"from":"12"}]' --preview
ae-cli analysis dashboard-layout update --project-id 1 --dashboard-id 22 --reports-version 7 --mode push --changes '[{"id":"note_4","x":0,"y":0,"w":20,"h":2},{"id":"tag_8","add_tag":true,"x":0,"y":2,"frame_size":"medium"}]' --preview
ae-cli analysis dashboard-layout update --project-id 1 --dashboard-id 22 --reports-version 7 --mode repair --preview
```

## Placement

- For a mixed batch, place new cards in the desired input order. Without coordinates, patch and push use the final dimensions after copying and resizing. Saved positions and explicit moves take priority over suggested boxes.
- patch is the default. Supply x and y together. Occupied destinations fail. Swap by sending both final positions together.
- push places the requested boxes and moves only intersecting cards and subsequent collisions down.
- top packs the list in order and shifts the old rows by the total inserted height. bottom appends. before and after take --anchor with a card ID. In these four modes omit x/y. Use new_row:true to break a row early.
- group takes x/y on the first selected card only and preserves relative positions.
- repair takes no changes and fills missing boxes. All modes preserve unrelated dashboard settings.
- Use frame_size per the card's sizes. Small is 5x5 for eligible single-series reports without grouping, event splits or time comparison. Medium is 10x10. Large spans 20 columns and accepts h from 10 to 50. For notes use small, medium or large presets or custom w from 3 to 20 and h from 2 to 50. Moving a legacy narrow note preserves its size. Use [note-upsert](dashboard_update.md) for note content or styling.
- The page can compact vertical gaps. Check the final ordering and dimensions after any manual save. Use [remove](dashboard_layout_remove.md) for removals.

Do not use for editing source report definitions or deleting assets.
