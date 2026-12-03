# Client-triggered channel send test

Use this workflow for a `client_push` channel. It creates a Hermes Debug task that the client SDK can pull; the generic `channel test-send` command is for server-side single pushes and does not start this workflow.

## Commands

```bash
ae-cli engage-setting client-channel-test start \
  --project-id <project_id> --channel-id <channel_id> --device-id <device_id> \
  --content-list '[]' --wait

ae-cli engage-setting client-channel-test status \
  --project-id <project_id> --task-id <task_id>

ae-cli engage-setting client-channel-test end \
  --project-id <project_id> --task-id <task_id>
```

Capabilities: `engage-setting.client_channel_test.{start,status,end}`. `start` and `end` are writes; `status` is read-only.

## Workflow and boundaries

1. Confirm the channel is `channel_type=3` (`client_push`) with `channel get`, and read its `config.paramsList`. Confirm the Debug device with `ae-cli tracking debug-device list --project-id <id>`. `start` requires a registered device ID, not a `#distinct_id` push ID. Selecting a device for the current CLI user is optional and does not itself start a test.
2. Pass `--content-list '[]'` (or omit it) when `paramsList` is empty. Otherwise provide exactly one `{ "key": "...", "value": "..." }` string pair for each configured template key. Keys must match the channel; required values cannot be blank. No account ID or trigger rule is needed for a channel-level test.
3. `start` returns `data.task_id`. The client SDK must already be running in Debug mode with that Device ID and polling the correct AE host. The test is asynchronous: task creation is not delivery success.
4. Use `--wait` to poll every 5 seconds for up to 120 seconds by default. Override with `--poll-interval-seconds` (1–60) and `--timeout-seconds` (1–3600). A completed wait returns `data.result.step`, `data.result.status` and optional `message`. `wait_timed_out=true` is a CLI wait deadline, not proof that Hermes marked the test failed; keep the returned `task_id` and query `status` later.
5. `status` returns `step=pull|debug_result` and `status=loading|success|fail|timeout`. Only `debug_result/success` proves the SDK reported a successful trigger. `end` stops the Debug task; it does not disable the channel. Do not end a still-running test unless the user asks to stop it.

Only start a new test when the user requests sending; do not infer authorization from device selection or channel enablement. If the current host does not expose these capabilities yet, report the deployment/version gap instead of falling back to the generic `channel test-send` command.
