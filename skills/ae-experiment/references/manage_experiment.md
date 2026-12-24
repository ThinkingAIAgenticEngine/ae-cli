# experiment experiment manage

Manage experiment status.

```bash
ae-cli experiment experiment manage --project-id <id> --exp-id <expId> --target-status <status> [--remark <text>]
```

Flags:
- `--project-id`, `-p`: Project ID.
- `--exp-id`: Experiment ID.
- `--target-status`: One of `draft`, `testing`, `pending`, `running`, `paused`, `ended`, `archive`.
- `--remark`: Optional operation remark.

## Feature testing

Use the dedicated commands for a one-time test. Both accept `-p`, `--exp-id`
and an optional `--remark`. Each command reads fresh detail before validation,
dry run or execution. Only execution requests a state change. Use the same
project and host throughout.

```bash
ae-cli experiment experiment get -p 1 --exp-id exp_123
ae-cli experiment experiment start-test -p 1 --exp-id exp_123 --dry-run
ae-cli experiment experiment start-test -p 1 --exp-id exp_123
ae-cli experiment experiment list -p 1 --status testing
ae-cli experiment experiment stop-test -p 1 --exp-id exp_123
ae-cli experiment experiment get -p 1 --exp-id exp_123
```

- Start only when requested. After approval or exempt submission a Feature
  experiment must be `pending`, with no start or a future start, and
  `can_start_test=true`. The test uses the live audience, traffic and sticky
  assignments. Confirm `testing` and `test_start_time`.
- Stop only when `testing` with `can_stop_test=true`. Check `test_end_time`
  and status. A manual stop returns to `pending` with the original schedule.
  A second test is unavailable. A due schedule can take precedence and launch
  the formal run even if it becomes due during the request.
- When a scheduled start succeeds, testing ends automatically. After a failed
  scheduled launch, re-read status and timing before retrying. A closed test
  stays closed. Use the returned formal start for report interpretation.
- External experiments have no test phase. If eligibility fields are absent,
  check server support. Do not retry a rejected action through a different command.

When executing `start-test`, only `data.result=true` confirms the request.
If the server returns `valid=false`, the CLI exits with code 1 and reports
`EXPERIMENT_TEST_START_REJECTED` on stderr. Inspect `error.details.issues`
for readiness failures. For `EXPERIMENT_TEST_START_UNCONFIRMED`, check the
current status before retrying. Dry runs and validation keep their original responses.

After a successful write, `stop-test` reads the experiment again. The status is
a snapshot at that check. A future schedule remains active.

- Exit 0 requires `data.status=pending`. The receipt keeps `data.result=true`
  and includes `exp_id`, `start_time`, `test_start_time` and `test_end_time`.
- Exit 1 with `EXPERIMENT_TEST_STOP_STATUS_MISMATCH` includes the observed
  status and times in `error.details`. If the status is `running`, testing has
  ended and formal delivery has started. Do not stop or pause that run.
- For `EXPERIMENT_TEST_STOP_UNCONFIRMED`, the write may have succeeded.
  Read detail before further action. Never repeat the write automatically.
  For `EXPERIMENT_TEST_STOP_REJECTED`, inspect `error.details` for the reason.

The existing `manage` targets remain supported. `pending → testing` starts a test,
`testing → pending` stops it, and `testing → running` starts formal delivery
immediately. Reserve `running` for an explicit request to launch. Sending
`pending` on a draft submits it, so always distinguish the source state.

## Readiness and scheduling

When target status is `pending`, `testing`, or `running`, Hermes performs a ready
check except for `paused → running` and `testing → pending`.
Resume uses the shared status transition service, which checks permissions,
deadline, and audience readiness and re-enables the Feature rules and RCC sync.
It preserves the first start time and the existing day-based or fixed deadline.
Do not run the standalone `ready-check` as a prerequisite for resuming a paused
experiment; that command accepts only pre-launch states.

On updated servers, `draft → pending` submits the saved draft for approval
only for a Feature experiment with configured approvers; its runtime status
then remains draft. Exempt Feature submissions enter pending and retain the
existing manual or scheduled start. External experiments are exempt and use
their existing time-based state rules. Existing pending reviews still block
resubmission until withdrawn. This command also remains the submission path
for older servers. Read
[server compatibility](experiment_approval.md#server-compatibility) before using
dedicated approval commands; do not submit a second time or use `running` to
bypass approval. Existing command flags and response shapes remain supported.

For Feature scheduling, save `startTime` before submission. The server checks
eligible scheduled experiments every half hour, after approval where required.
For experiments eligible to start,
`running` starts immediately;
read fresh detail and disclose `start_time_adjustment_required=true` before an
early manual start. No extra confirmation field is required. See
[Feature timing](save_experiment.md#feature-timing) for lifecycle and deadline rules.

Response shape: the operation or blocking readiness result is in `data.result`, with object keys recursively converted to snake_case.

For `manage`, an outer `ok=true` does not mean the status changed when `data.result.valid=false`.
Report the returned issues and read `experiment experiment get` to confirm the
actual status. A successful resume normally returns `data.result=true`; do not
report the experiment as running until an independent read confirms it.
