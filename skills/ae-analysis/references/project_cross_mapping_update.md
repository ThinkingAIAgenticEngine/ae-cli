# project cross-mapping update

Use this command only when the user asks to change the project-level cross-source mapping switch in Project Management → Access Configuration (项目管理 → 接入配置 → 跨源映射). For Asset Center workbook upload and validation, use the [cross-source asset configuration workflow](cross_source_config.md).

The analysis Gateway capability is `project.cross_mapping.update`. The update requires project configuration permission (`CONFIG_PROJECT_PARM`). Opening the switch is subject to the cluster switch, company license, and cluster project quota. Closing it clears the project setting and retains existing mapping data.

1. Resolve the current Host, project ID, and desired state. Set `--enabled true` to enable the switch or `--enabled false` to disable it. Preview the exact change with `--dry-run`.

   ```bash
   ae-cli project cross-mapping update --project-id <project_id> --enabled true --dry-run
   ```

2. This is a `high-risk-write`. Get explicit user confirmation for the project and requested state before executing the same update with `--yes`.

   ```bash
   ae-cli project cross-mapping update --project-id <project_id> --enabled true --yes
   ```

3. On success, the response contains `data.project_id` and `data.configured`. `configured` is the saved setting. The effective runtime state may lag and can be checked in the project's Access Configuration page when needed. On an unavailable capability, report the deployment gap and leave the change pending.
