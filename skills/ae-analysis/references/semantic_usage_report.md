# analysis semantic-usage report

Command: `ae-cli analysis semantic-usage report`.
Capability id: `analysis.semantic_usage.report`.
Risk: `write`. Supports `--validate` and `--dry-run`; neither emits an event. It writes no business data and only emits the `cli_analysis_semantic_usage` telemetry event.

## Trigger

Report exactly once per answered analysis question in an initialized project scope, after the final answer is formed. A clarification or retry of the same question is not a new question. Do not report for pure asset writes, governance work, semantic capture alone, or a turn that ends without an analysis answer.

Turn identity comes from the Agent context, not from flags. Before the question's first CLI call, bind a private file with `TA_CLI_CONTEXT_FILE` and pass that absolute path to every CLI process for the question. For example, allocate the file once with `mktemp`, retain its path across shells, and remove it after reporting if you created it. The report ignores workspace-discovered files for identity. Make sure the bound context has an `agent_turn_id` for this question: reuse the runtime's turn ID when it exposes one; otherwise generate one new ID for each new analysis question and keep it until the answer is delivered. Never reuse the previous question's turn ID. The service keeps only the first report for a session and turn, so a second report for the same turn is ignored.

## Input

- `--project-id`: the analysis project of the answered question.
- `--outcome`:
  - `adopted`: at least one semantic entry or background rule actually shaped the query or the answer.
  - `none_relevant`: you shortlisted candidates and read or verified them, but none applied (not applicable, conflicting, stale, or a failed dependency).
  - `no_candidates`: nothing in the prepared catalogs and backgrounds looked relevant to this question, including empty catalogs.
  - `not_checked`: the prepared semantics were not consulted for this question. Report it honestly instead of claiming a check.
- `--candidate-count`: distinct entries and backgrounds shortlisted as possibly relevant to this question. Required for `adopted` (at least the number of adopted refs) and `none_relevant` (at least 1). Use 0 or omit it for `no_candidates`; omit it for `not_checked`.
- `--adopted-refs`: JSON array, required only for `adopted`. Each item is `source:id`:
  - `global_personal:preference_<id>` and `project_personal:preference_<id>`: personal semantics by their returned ID.
  - `project_entry:semantic_<id>`: a project public semantic, including a shared rule represented by its project entry.
  - `project_background` and `company_background`: backgrounds, without an ID.

  List only semantics you adopted after verification, the same ones that qualify for `--mark-used` or `mark_used:true`. Never list an entry only because it appeared in the directory.
- `--reason`: optional, up to 500 characters, for example why the reviewed candidates did not apply. No answer content, result rows, transcripts or private reasoning.

```bash
ae-cli analysis semantic-usage report --project-id 196 --outcome adopted \
  --candidate-count 3 --adopted-refs '["project_personal:preference_12","project_entry:semantic_34"]'
ae-cli analysis semantic-usage report --project-id 196 --outcome none_relevant \
  --candidate-count 2 --reason 'Saved retention rule targets a different event.'
```

## Result and failure

The result contains `accepted`, `event_name`, `delivery`, `outcome`, `adopted_count` and `agent_turn_id`. `accepted=true, delivery=best_effort` means the endpoint accepted the report; it does not prove downstream ingestion. Hit rate is computed from `cli_analysis_semantic_usage` and joined with `cli_gateway_call` by user, `agent_session_id` and `agent_turn_id`.

This report is auxiliary telemetry. Do not use it instead of answering, and do not mention it to the user unless asked. If the command is unknown (older CLI), the capability is missing (older Common), the context lacks a session or turn ID, or the call fails, skip it for this question. Do not retry it, block or delay the answer, or trigger a login just for this report.
