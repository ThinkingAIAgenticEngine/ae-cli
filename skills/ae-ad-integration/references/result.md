# analysis ad-integration result

Use only when the request ID for this manual pull is available.

Replace the shell variables in the example with verified values.

```bash
ae-cli analysis ad-integration result --project-id "$PROJECT_ID" --id "$ID" \
  --request-id "$REQUEST_ID"
```

Capability ID: `analysis.ad_integration.result`.

If a request has multiple recorded attempts, this returns the latest recorded one. Interpret `data` as follows.

| Result | Meaning |
| --- | --- |
| `status: pending` | The request is recorded with a null `job_id`. Check the same request ID later if needed. |
| `status: running` | The execution is recorded as running. Check the same request ID later if needed. |
| `status: success` | The execution succeeded. `total_count` is the recorded row count, and zero is a valid result. |
| `status: failed` | The execution failed. Report the available `fail_reason` for that attempt. |
| `status: cancel` | The execution was cancelled. |
| `data: null` | No request record matches the current project, plan, and request ID. |

For a pending request, `create_time` is the time the request was saved. Once the worker records an execution, it is the time the execution record was written. For a check on this exact request, use `result` rather than treating the latest execution on the plan as its result.
