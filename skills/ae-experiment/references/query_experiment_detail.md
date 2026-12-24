# experiment experiment get

Query full experiment detail.

```bash
ae-cli experiment experiment get --project-id <id> --exp-id <expId>
```

Flags:
- `--project-id`, `-p`: Project ID.
- `--exp-id`: Experiment ID.

Response shape: the experiment is in `data.item`, with recursively snake_case keys such as `exp_id` and `feature_key_list`.
The effective traffic-layer routing mode is returned as `data.item.layer_type`
(`remote` or `local`).

On approval-capable servers, `status` remains the runtime state;
`mapping_status` is for display and `approval` describes the latest review.
An absent or null approval is valid for exempt experiments. Historical
rejected/withdrawn records can remain after a direct submission; read the
actual configuration and status rather than treating history as a new review.

On servers with [Feature testing](manage_experiment.md#feature-testing),
read `can_start_test`, `can_stop_test`, `test_start_time` and `test_end_time`
from `data.item`. Check the server flags before acting. A pending experiment
may already have used its test. Keep the scheduled or formal `start_time`
separate from the first test exposure window.

Feature timing is exposed as `start_time`, `end_time`, and `exp_cycle` (including
`cycle_type`, `fixed_end_time`, and planned `end_time`). The top-level `end_time`
records actual completion. Check `scheduled_start_error` for an expired pending
window and `start_time_adjustment_required` before starting a scheduled experiment
early. Use returned `status` to verify execution; a successful save or submission
does not mean the experiment is running.

When targeting contains reversible QP, it is returned as
`targeting.definition_request` with `targeting.definition_status=AVAILABLE`.
An absent definition is `NOT_APPLICABLE`; a historical unsupported definition is
`UNAVAILABLE` with `definition_unavailable_reason`. The internal `target_config`
field is never returned.
