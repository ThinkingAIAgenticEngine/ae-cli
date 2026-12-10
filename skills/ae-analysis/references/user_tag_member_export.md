# analysis user-tag-member export

Stream one native full tag-member download as an async gzip artifact, or export multiple selected tags in one ZIP artifact. Read `analysis_data_retrieval.md` first.

Do not use this command for an inline sample or filtered keyword search; use `user-tag-member list` for preview behavior.

`--project-id` is required. Pass exactly one of `--tag-name <exact_name>` or `--tag-names <json>`; explicitly empty or blank names are rejected. `--tag-names` is a non-empty array of exact technical `tag_name` strings. Duplicate names are removed in first-occurrence order; names are not trimmed or renamed. Discover real names with `analysis user-tag list`.

Optional flags: `--tag-filters`, `--snapshot-date`, `--property-names`, `--request-id`, `--artifact-format jsonl|csv`, `--timeout-seconds`. The default member format is `jsonl`. A single `--tag-name` retains the existing `jsonl.gz` or `csv.gz` artifact. Any `--tag-names` request, including a one-element array, returns a ZIP containing one plain `jsonl` or `csv` file per selected tag. `--artifact-format` selects the member format, not the outer ZIP format.

Only this command's `--tag-names` and `--tag-filters` accept inline JSON or `@<path>` to a readable UTF-8 JSON file. Each JSON input is limited to 1 MiB. Invalid UTF-8 is rejected before dispatch; a UTF-8 BOM is supported. Paths may contain spaces when the complete argument is quoted. A bare filename or `-` is not supported by these flags. Shell expansion such as `--tag-names "$(cat tags.json)"` remains valid. This does not change JSON parsing for other commands.

`--tag-filters` is batch-only and requires `--tag-names`. Any supplied `--tag-filters`, including an empty object or empty flag value, is rejected with `--tag-name`. The value is an object keyed by selected technical tag names. Each entry is a non-empty filter leaf or a group `{relation:"AND"|"OR",items:[...]}`. The server validates fields, operators, typed values, and permissions and applies each filter before streaming that tag's result. Omit a key to export that tag without an additional filter. Filter properties do not have to appear in `--property-names`. Example: `{"score":{"field":"tag_value","operator":"gte","values":[80]}}`. Do not pass a SQL WHERE fragment or raw QP.

Unquoted integer filter values beyond JavaScript's safe-integer range retain their exact JSON number tokens on the wire. Quoted strings remain strings; do not quote a large numeric threshold to preserve it. JSON object keys `__proto__` and `constructor` are explicitly rejected by the existing safe parser with `UNSUPPORTED_JSON_KEY`, rather than ignored. These names are preserved when used as strings in `--tag-names`, but keyed filters for them are unsupported. The ordinary `prototype` key remains supported without prototype mutation.

If you provide `--request-id`, use `cli_<32 lowercase hex>`. Omit it unless you need to correlate logs or cancel a known running query.

For a single tag, Common executes the native current-tag or history-tag full-download SQL once and streams result rows directly as gzip. It does not concatenate preview pages. The existing full-download ceiling still applies.

Batch export submits one detail query for all selected tags. Tags sharing an entity, time zone and source can share a scan. The backend combines the groups in that query and streams rows to the corresponding ZIP members. Permission and snapshot metadata checks happen before the detail query. `--snapshot-date` and `--property-names`, when supplied, apply to every selected tag. Export rejects `--offset`, `--fields`, `--query`, and `--use-cache`. Deployment timeouts and resource limits still apply.

For a batch, an explicitly supplied `--snapshot-date` must be a valid `yyyy-MM-dd` date, and `--property-names` must be a JSON array of at most 50 non-blank property names. An empty array requests no extra properties. Explicitly empty flag values are rejected rather than treated as omitted. Existing single-tag option handling remains compatible.

A batch can mix analysis entities for local tags in the same project. Cross-source tags are unsupported. An unavailable snapshot or a permission failure fails the entire batch explicitly. Extra `property_names` and user-property filters require the primary user entity; requests for other entities are rejected instead of silently ignoring those options.

```bash
ae-cli analysis user-tag-member export --project-id <project_id> --tag-name user_level --artifact-format jsonl --output tag-members.jsonl.gz

# tags.json contains ["score", "user_level"].
# filters.json contains {"score":{"field":"tag_value","operator":"gte","values":[80]}}.
ae-cli analysis user-tag-member export --project-id <project_id> --tag-names @tags.json --tag-filters @filters.json --artifact-format csv --output tag-members.zip

ae-cli analysis user-tag-member export --project-id <project_id> --tag-names '["score","user_level"]' --artifact-format jsonl --output tag-members.zip
```

Use `--output` to wait and download the completed artifact. If interrupted, resume with `ae-cli analysis run wait --run-id <run_id> --output <file>` using the same export response. See [`run_wait.md`](run_wait.md).

Batch selection and structured filters require a supporting backend. An unsupported-field or capability error must be reported; do not remove `tag_names` or `tag_filters` and retry a broader export. Existing single-tag requests without new fields remain compatible.
