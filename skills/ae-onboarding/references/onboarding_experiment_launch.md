# analysis onboarding experiment-launch

```sh
ae-cli analysis onboarding experiment-launch --session-id <session-id> --run-id <run-id> --include-report --format json
```

## Integrated launch and report

Use `--include-report` after the customer approves the saved proposal. It creates, approves and starts the experiment, replays one batch, verifies persisted events, builds the report and saves shared completion when this run owns the round, all in one invocation. It does not request the platform report. A short future start-time gap is waited out internally for up to five seconds, followed by a read of the same running experiment before replay; invalid or excessive gaps return a resumable error.

After Receiver acceptance, the CLI persists `replay.accepted_at` and waits until three seconds after that time before verification. If events are incomplete or a verified replay column is temporarily absent from the query engine, it waits four seconds, then eight seconds between later queries, within a 25-second verification window. The wait deadline, next query time and cumulative query attempts are persisted under the same scoped fingerprint. A resumed command waits only the remaining interval. Once the original window expires, continuation does at most one ten-second-bounded probe when the saved next-query time is due; it never restarts the three-second delay or 25-second window. Cache hits return without waiting.

On `report_status=ready`, use `report`, `event_verification` and `experiment_url` directly. `phase=complete` and `persistence_verified=true` establish event reconciliation. `event_verification.wait_ms` reports actual sleeping time in this invocation, `query_attempts` counts current queries, and `total_query_attempts` counts queries across the persisted wait plan. On `phase=pending`, wait `poll_after_ms` and resume with the same session, run and `--include-report`; do not interleave separate Agent-side verification calls. Errors remain errors and do not cause another replay. Do not combine this mode with `--start-only` or `--wait-report`.

## Existing launch modes

Use the session and run IDs from the confirmed Demo proposal. Without `--include-report`, after the experiment starts and the Receiver accepts the replay, use [Report verified results](demo-operations.md#report-verified-results) to verify persistence and record shared completion. `--dry-run` previews the launch stages.

Callers that explicitly need to pause after startup can still pass `--start-only`. If an in-progress onboarding run returns `upload_experiment_replay`, immediately resume it with the same IDs and launch flags.

Callers can explicitly pass `--wait-report` to poll persisted events and the platform sample-size report concurrently, with a 25-second event-verification budget and a bounded platform-report wait. Event verification queries immediately, then waits one, two, and at most four seconds between queries. Platform sample-size polling retains five-second intervals. Event metadata is resolved once per verification invocation. The receipt scopes exposure by experiment and group, and outcomes by run, sample, item and currency. Both `--wait-report` and `progress --include-report` use the same verification service and versioned cache. Successful verification is cached for the same host, project, account, replay receipt and order cost; retries reuse the accepted replay without resending events. Poll an active process handle until it returns before starting another invocation.

When `persistence_verified=true` and `event_verification.state=verified`, use `results.control` and `results.treatment` directly for the Demo result. An additive `event_verification.cache_hit` identifies reuse; its `query_attempts` and `elapsed_ms` describe the current invocation and are zero on a cache hit. Results contain assigned, exposed, coupon_claims, buyers, conversion_rate, orders, revenue, costs, profit and remaining_follow_up. Do not discover metadata or construct another verification SQL query. `phase=complete` with `--wait-report` means persisted events reconcile with the receipt. Use `persistence_verified` to distinguish confirmed persistence from a Receiver acknowledgement.

`platform_report.state` is `available`, `pending` or `unavailable`; this cross-check does not block verified event results. Label event-derived figures as their source if the platform report is pending or unavailable. Pending event verification returns `phase=pending` and `poll_after_ms`; wait and resume the same session and run in the current turn. Verification errors return `action_required` and must be investigated. Use `experiment_url` for the report link. Older CLI responses without `event_verification` require the fallback [event verification](demo-operations.md#report-verified-results).
