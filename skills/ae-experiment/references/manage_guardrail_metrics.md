# experiment experiment update-metrics

Replace metric bindings on a draft or, on supported servers, a pending, running or paused experiment.

```bash
ae-cli experiment experiment update-metrics \
  --project-id <id> \
  --exp-id <exp_id> \
  --dry-run \
  --metrics '[{"metricId":"conversion","metricRole":"primary"},{"metricId":"error_rate","metricRole":"guardrail"}]'
```

## Contract

- Discover every `metricId` with `experiment metric list`; never invent metric IDs.
- `--metrics` must be a non-empty array. Each item requires camelCase `metricId` and `metricRole`.
- Choose `primary`, `secondary`, `guardrail`, or `observation`. A submitted experiment requires one primary and at most three each for the other roles. Use distinct metric IDs.
- Include every binding to retain. This command only updates bindings. Leave shared definitions unchanged.
- Show the diff and impact from `--dry-run` before requesting confirmation. Use `--yes` only after explicit authorization. If the preview changes, obtain confirmation again.
- Verify effective roles using `experiment experiment get`. Check pending approvals before retrying. After activation check `experiment operation-log query` and allow time for affected trends to backfill.
