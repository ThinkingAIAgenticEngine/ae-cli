# analysis ad-integration import

Use only when the user wants to preview or create plans from a version 1 [export](export.md) or a Web configuration download. Do not use this command to import event data or update existing plans.

```bash
ae-cli analysis ad-integration import --project-id "$TARGET_PROJECT" --input-file selected.json --dry-run
ae-cli analysis ad-integration import --project-id "$TARGET_PROJECT" --input-file selected.json
```

Capability ID: `analysis.ad_integration.import`.

Both commands require edit access and upload the original UTF-8 JSON file (maximum 10 MiB). Preview checks the entire batch without creating plans or reserving names. Keep credentials out of chat and logs.

For `IMPORT_VALIDATION_FAILED` during preview or execution, read `meta.total` for the plan count and `meta.error_count` for the issue count. Inspect every item in `meta.errors`. Use the zero-based `index` and optional `field` to locate each issue. Several issues can refer to one plan. File or project errors may omit the index. Correct the file locally and preview again.

The result lists original and assigned names, disabled state and OAuth requirements. Execution returns each new plan ID in `items[].id`. Preview omits this field. Blank names get defaults and duplicates get suffixes. A callback conflict or any other validation failure prevents the entire batch. A failed write rolls back the batch. Every new submission creates new plans, so check [list](list.md) after an uncertain outcome.

Authorization values can be edited locally in each plan's top-level `authorization` object or left masked. A successful import does not verify credentials. Check the settings and complete any required OAuth in the target project before enabling the plans.
