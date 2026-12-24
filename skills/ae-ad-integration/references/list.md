# analysis ad-integration list

Use only when the user needs existing ad integration plans in an AE project.

Replace the shell variables in the example with verified values.

```bash
ae-cli analysis ad-integration list --project-id "$PROJECT_ID"
```

Capability ID: `analysis.ad_integration.list`.

Plans appear in the same order and follow the same visibility rules as the project’s Web ad integration list. The response contains the plan ID, display name, platform, interface, and configuration state. `last_execution` is the latest recorded manual or scheduled execution for the plan. Its status may differ from the plan's configuration state. The latest execution only includes recorded jobs. Submitted requests without a job ID are available through `result`.
