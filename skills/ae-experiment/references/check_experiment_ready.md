# experiment experiment ready-check

Check whether an experiment can enter online status transitions.

```bash
ae-cli experiment experiment ready-check --project-id <id> --exp-id <expId>
```

Flags:
- `--project-id`, `-p`: Project ID.
- `--exp-id`: Experiment ID.

Use this for pre-launch readiness. Skip it for `testing → pending` and `paused → running`. Check test eligibility separately with [experiment get](query_experiment_detail.md).

Common `groups` failure: `atlas.service.error.experiment.group.allocation.invalid`. Rule: each `groups[].allocation` must be an **integer**, and **sum = 100 exactly** (for example `34 + 33 + 33 = 100`).

Response shape: the readiness result is in `data.readiness`, with recursively snake_case keys.
