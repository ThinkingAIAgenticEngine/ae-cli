# analysis onboarding experiment-launch

```sh
ae-cli analysis onboarding experiment-launch --session-id <session-id> --run-id <run-id> --format json
```

Use the session and run IDs from the confirmed Demo proposal. After the experiment starts and the Receiver accepts the replay, use [Report verified results](demo-operations.md#report-verified-results) to verify persistence and record shared completion. `--dry-run` previews the launch stages.

Callers that explicitly need to pause after startup can still pass `--start-only`. If an in-progress onboarding run returns `upload_experiment_replay`, immediately resume it with the same IDs and launch flags.

Callers can explicitly pass `--wait-report` to poll persisted events and the platform sample-size report concurrently, each with a 25-second budget and five-second intervals. Event metadata is resolved once per invocation. The receipt scopes exposure by experiment and group, and outcomes by run, sample, item and currency. Successful event verification is cached for this run and account; retries reuse the accepted replay without resending events. Poll an active process handle until it returns before starting another invocation.

When `persistence_verified=true` and `event_verification.state=verified`, use `results.control` and `results.treatment` directly for the Demo result. They contain assigned, exposed, coupon_claims, buyers, conversion_rate, orders, revenue, costs, profit and remaining_follow_up. Do not discover metadata or construct another verification SQL query. `phase=complete` with `--wait-report` means persisted events reconcile with the receipt. Use `persistence_verified` to distinguish confirmed persistence from a Receiver acknowledgement.

`platform_report.state` is `available`, `pending` or `unavailable`; this cross-check does not block verified event results. Label event-derived figures as their source if the platform report is pending or unavailable. Pending event verification returns `phase=pending` and `poll_after_ms`; wait and resume the same session and run in the current turn. Verification errors return `action_required` and must be investigated. Use `experiment_url` for the report link. Older CLI responses without `event_verification` require the fallback [event verification](demo-operations.md#report-verified-results).
