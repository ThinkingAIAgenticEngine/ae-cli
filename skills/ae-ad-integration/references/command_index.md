# Ad integration command index

The commands use the AE CLI login for the selected host. Specify the project for each command.
Use the numeric plan `id` from `list` as `--id`.

| Command | Purpose | Risk | Reference |
| --- | --- | --- | --- |
| `ae-cli analysis ad-integration list` | List plans and view the latest execution for each plan. | read | [list.md](list.md) |
| `ae-cli analysis ad-integration detail` | Inspect a plan, its date limits and its latest execution. | read | [detail.md](detail.md) |
| `ae-cli analysis ad-integration pull` | Submit a pull for a date range and get a request ID. | write | [pull.md](pull.md) |
| `ae-cli analysis ad-integration result` | Check the recorded status, count, or failure reason for a request. | read | [result.md](result.md) |
| `ae-cli analysis ad-integration history` | Page through manual and scheduled jobs for a plan. | read | [history.md](history.md) |
| `ae-cli analysis ad-integration export` | Download the server-generated JSON for all or selected plans. | read | [export.md](export.md) |
| `ae-cli analysis ad-integration import` | Preview or create disabled plans and inspect batch issues in `meta.errors`. | write | [import.md](import.md) |
