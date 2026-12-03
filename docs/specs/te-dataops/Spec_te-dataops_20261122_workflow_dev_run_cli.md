---
id: Spec_te-dataops_20261122_workflow_dev_run_cli
title: ae-cli DataOps 补齐工作流开发环境试跑命令（单节点 / 整条流）
modules: [te-dataops, ae-dataops-skill]
created: 2026-11-22
updated: 2026-11-28
related_documents:
  - docs/specs/te-dataops/Spec_te-dataops_20261121_python_node_cli.md
  - docs/specs/te-dataops/Spec_te-dataops_20261121_sql_output_params_cli.md
status: verified-e2e
risk_level: P1
---

# ae-cli DataOps 补齐工作流开发环境试跑命令（单节点 / 整条流）

## 背景

`ae-cli dataops_flow` 此前只有面向 PROD 的 `+execute_flow`，缺少在 DEV 环境试跑单个节点或整条未发布工作流的 CLI 命令。Agent 在迭代 SQL / Python 节点时无法在发布前做单节点 Mock 参数调试或整条流 DEV 联调，也缺少面向 Agent 的去 ANSI 尾日志、SQL 结构化结果预览和 `OUT` 参数回读入口。

## 目标

在 `dataops_flow` 下新增 5 个 Transitional 命令（全部校验 `dwWorkflowEdit`，与 PROD `+execute_flow` 严格隔离）：

1. `+list_dev_run_params`（`read`）：查询单节点（传 `--taskCode`，`TASK_ONLY`）或整条 DEV 流（省略 `--taskCode`）可赋值的运行参数。
2. `+run_dev_flow`（`write`）：发起单节点或整条 DEV 流试跑，默认异步返回 `executeId`，支持可选 `--wait [--timeout <sec>]` 有界轮询（默认 120s，上限 600s；超时返回 `ok: true`、`timedOut: true`、`status: "RUNNING"`，不自动 kill）。
3. `+get_dev_run`（`read`）：查询 `executeId` 的流状态、节点状态及可选有界 `taskDetail`（默认去 ANSI、尾日志默认 200 行、SQL 预览默认 50 行、自动附带 `runtimeParams.outputParams`）。
4. `+list_dev_runs`（`read`）：按 `flowCode` 查询最近 DEV 试跑记录（默认 10 条，上限 50 条），便于断连会话找回 `executeId`。
5. `+stop_dev_run`（`high-risk-write`，需 `--yes`）：按 `executeId` 终止运行中的 DEV 试跑（严格限定 `env=DEV` 与 `flowCode` 归属）。

## 范围

- `src/commands/te-dataops/shared.ts`：登记 5 条 `/api/cli/dataops/v1/gaia/workflow/dev-run*` 路由。
- `src/commands/te-dataops/flow/`：新增 `dev-run-options.ts` 与 5 个命令文件，并在 `index.ts` 注册与导出。
- `skills/ae-dataops/`：新增 `references/dataops-flow-dev-run.md`，更新 `SKILL.md` 与 `references/dataops-flow-python.md`。
- `tests/`：新增 `tests/dataops-dev-run-contract.test.ts`，同步更新 `tests/dataops-python-task-contract.test.ts`。

## 兼容与边界

- 不修改现有 PROD `+execute_flow` 任何行为与参数。
- 严格仅支持单节点（传 `--taskCode` → `TASK_ONLY`）和整条 DEV 流（省略 `--taskCode`）两种范围，不暴露 `dependType`。
- 所有用户可见报错与文档遵循英文规范。
- 兼容性复核结论：新增 5 个 `+*_dev_run*` 命令与 `references/dataops-flow-dev-run.md`，未改动已发布命令、别名、参数或 Skill 入口；在 `ae-dataops` 现有 Skill 内增量补充 DEV 试跑参考并维持复用。

## 测试与验证记录

| 类型 | 范围 | 结果 | 证据 |
| --- | --- | --- | --- |
| 类型检查 / 构建 / 冒烟 | `npx tsc --noEmit`、`npm run build`、`npm test`、`npm run check:release` | PASS | 构建零错误，`check:release` 6/6 通过，5 个命令 `--dry-run` 预览路由与参数符合预期 |
| 契约、波及、反向逻辑与兼容测试 | `tests/dataops-dev-run-contract.test.ts`（8/8，含既有 PROD `+execute_flow` 及旧工作流命令波及兼容、非法日历 `2026-02-30` / 空白键 / 空值 / 非正 ID / 边界值反向校验、轮询终态与异常传播）+ 全量 `tests/dataops-*.test.ts`（10 套） | PASS | 10 套全绿 |
| `ta1-60` 全链路 SQL+Python+反向+波及 E2E | `ta1-60` 升级 `base_server` 与 `gaia_web` 至 `py_test_6.0` 后，使用 `dist/index.js` 对接未发布 DEV 流 `cli_dev_run_full_20261122022655`（`flowCode=11683330663808`, `TO_RELEASED`）执行 17 项端到端检查 | PASS（17/17） | 覆盖 SQL 与 Python 单节点/整条流参数发现、4 类反向校验（整条流自定义 `IN` `-1006`、非法日历 `2026-02-30`、`baseDate`/`params.bd` 冲突、不存在 `taskCode` `-40230`）、单节点 SQL `queryResult`（`SELECT` SQL + `maxRows` 截断）、无关 `taskCode` 拒绝、单节点 Python mock `IN`（`executeId=144`）、整条未发布流 SQL `OUT→` Python `IN`（`executeId=145`）、Python 失败自动聚焦与 `tailLines=8` 截断（`executeId=146`）、Python 90s 超时不 kill + 无 `--yes` 阻断 + `--yes` 终止至 `KILLED`（`executeId=147`）、PROD/跨流 `-30400` 隔离、既有 PROD `+execute_flow` 波及回归（`prodExecuteId=148`） |
| `gaia_web` (`py_test_6.0`) 真实页面双向兼容实测 | 在真实浏览器验证 `cli_dev_run_full_20261122022655` 页面 DAG/Python 编辑器、页面「调试」执行 `py_dev_consumer`（`executeId=149`, `operateType=DEBUG`）及 CLI 双向回读，并在「运维」页确认 DEV 试跑零污染 PROD（PROD 仅显示 `827` 已完成） | PASS | 浏览器实测与 CLI `+list_dev_runs` / `+get_dev_run --executeId 149` 均吻合（`py_out=web_ui_mock|2026-11-22`） |
| 合入最新 `origin/release/6.0`（`4f192af4`, `6.0.65`）回归 | 消解 `SKILL.md`、`dataops-flow-python.md`、`flow/index.ts`、`shared.ts`、`dataops-python-task-contract.test.ts` 共 5 处重叠冲突后执行全量门禁与契约回归 | PASS | `npx tsc --noEmit`、`npm run build`（`@tant/ae-cli@6.0.65`）、`npm test`、`npm run check:release`、`npm run check:agents-docs`、`npm run verify:dataops-flow-params`（含 SQL 任务 21/21、Python 任务 6/6、补数 9/9）及 `npx tsx tests/dataops-dev-run-contract.test.ts`（8/8）全部通过；5 个 DEV 试跑命令 `--dry-run` 请求路径与参数校验一致 |
