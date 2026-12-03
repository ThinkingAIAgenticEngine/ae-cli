---
id: Spec_te-dataops_20261128_data_auth_resource_group_cli
title: ae-cli DataOps 支持资源组（表清单与正则）及空间与项目增量授权命令
modules: [te-dataops, ae-dataops-skill]
created: 2026-11-28
updated: 2026-11-28
related_documents:
  - docs/capability-command-admission.md
  - docs/compatibility-policy.md
status: verified-e2e
risk_level: P1
---

# ae-cli DataOps 支持资源组（表清单与正则）及空间与项目增量授权命令

## 背景

`ae-cli` 的 `dataops_repo` 服务此前仅有 `+list_spaces` 一个空间发现命令，缺少将本空间生产库（`PRODUCT`）或临时库（`IDE`）的表放入资源组并授权给其他数开空间或分析项目的 CLI 能力与 Skill 指引。Agent 在完成建表、发布或工作流产表后，无法闭环将产出表授权给下游 BI 项目或其他数开空间。

## 目标

在 `dataops_repo` 下新增 14 个 Transitional 命令（同步更新 `skills/ae-dataops`），覆盖可授权库表与主体发现、规则命中预览、`IN` 显式表清单与 `REGEX` 全串正则两类自定义资源组管理，以及面向空间（`targetSpaceCodes`）与分析项目（`projectIds`）的增量授予和撤回：

1. **只读发现与预览（`read`，需 `dwDataAuthView`）**：
   - `+list_auth_tables`：查询本空间 `PRODUCT` / `IDE` 可授权表
   - `+list_auth_subjects`：查询可授权的目标数开空间与分析项目（返回 `projectId`、`appId`、`projectName`）
   - `+list_resource_groups`：查询可见资源组列表（支持按类型、规则模式、关键字及已授权 `targetSpaceCode` / `projectId` 过滤）
   - `+get_resource_group`：查询资源组详情（含表存在性/`missingTables` 提示、正则规则及已授权空间/项目明细）
   - `+preview_resource_group_rules`：预览指定 `schemaType` 下表清单或正则规则当前命中的物理表
2. **资源组定义管理（需 `dwDataAuthEdit`）**：
   - `+create_resource_group`（`write`）：创建自定义资源组（`--tables` 与 `--regexes` 二选一，`--schemaType` 默认 `PRODUCT`）
   - `+update_resource_group`（`write`）：修改自定义资源组名称和/或备注（支持 `--remark ""` 清空）
   - `+add_resource_group_tables`（`write`）：向 `IN` 自定义资源组增量移入表
   - `+remove_resource_group_tables`（`high-risk-write`）：从 `IN` 自定义资源组增量移出表（语义 `--dry-run` + `--yes`）
   - `+add_resource_group_regexes`（`write`）：向 `REGEX` 自定义资源组增量添加全串正则规则
   - `+remove_resource_group_regexes`（`high-risk-write`）：从 `REGEX` 自定义资源组增量移除正则规则（语义 `--dry-run` + `--yes`）
   - `+delete_resource_group`（`high-risk-write`）：删除自定义资源组（语义 `--dry-run` 预览级联影响的空间与项目 + `--yes`）
3. **授权管理（需 `dwDataAuthEdit`）**：
   - `+grant_resource_group`（`write`）：将内置或自定义资源组增量授权给 `targetSpaceCodes` 和/或 `projectIds`
   - `+revoke_resource_group`（`high-risk-write`）：按 `resourceCode` + `targetSpaceCodes` 和/或 `projectIds` 撤回授权（语义 `--dry-run` + `--yes`）

## 范围

- `src/commands/te-dataops/shared.ts`：登记 14 条 `/api/cli/dataops/v1/gaia/repo/data-auth/*` 路由，并允许 `repo_update_resource_group` 传空串清空 `remark`。
- `src/commands/te-dataops/repo/`：新增 `data-auth-options.ts` 与 14 个命令定义文件，并在 `index.ts` 注册导出。
- `skills/ae-dataops/`：版本递增至 `2.4.0`，更新 `SKILL.md` 路由表与章节，新增参考文档 `references/dataops-resource-group-auth.md`（含 Transitional 记录、权限与 `PRODUCT`/`IDE` 边界、`IN` vs `REGEX` 选型护栏及命令速查表）。
- `tests/`：新增 `tests/dataops-resource-group-contract.test.ts` 覆盖全部 14 个命令注册、本地反向参数校验、普通命令本地 `--dry-run`、高危命令服务端语义 `preview=true` `--dry-run`、既有 `+list_spaces` 兼容性及 Skill 门禁断言。

## 兼容与边界

- 完全保留已有 `dataops_repo +list_spaces` 及其他 `dataops_*` 命令的参数与行为。
- 本地前置拦截 `--schemaType DEV`、空白表名/空白正则、`--tables` 与 `--regexes` 同时传入或均未传入、超过 50 张表或 10 条正则、非正整数 `projectIds`、授权给自身 `spaceCode` 等错误。
- 4 个 `high-risk-write` 命令通过服务端 `preview: true` 执行语义 `--dry-run` 并要求显式 `--yes` 二次确认；其余只读/普通写命令保持无网络开销的本地请求 `--dry-run`。
- 所有源码文案、CLI 帮助信息、报错 `message`/`hint` 与 Skill 正文严格使用英文。

## 测试与验证记录

| 类型 | 范围 | 结果 | 证据 |
| --- | --- | --- | --- |
| 类型检查 / 构建 / 门禁 | `npx tsc --noEmit`、`npm run build`、`npm test`、`npm run check:release`、`npm run check:agents-docs` | PASSED | `npx tsc --noEmit` 0 错误；`npm run build` 产物构建通过；`npm run check:release` 6 项检查（`skill-frontmatter`、`skill-businesses`、`skill-risk-examples`、`skill-preset-mcp`、`skill-internal-distribution`、`skill-collaboration`）全绿；`npm run check:agents-docs` 与 `npm test` 全绿 |
| 契约、反向与兼容性单测 | `tests/dataops-resource-group-contract.test.ts` + 既有 `verify:dataops-*` 套件 + `dist/index.js` CLI `--dry-run` 冒烟 | PASSED | `npx tsx tests/dataops-resource-group-contract.test.ts`（`8 passed, 0 failed`，含 Commander 可选 variadic 参数子进程冒烟、语义 `preview=true`、`CONFIRMATION_REQUIRED`、`-10` 权限错误、`DEV` 库与上限反向拦截、Skill `2.4.0` 契约）；`npx tsx tests/dataops-dev-run-contract.test.ts`（`8 passed, 0 failed`）、`npm run verify:dataops-entity-lifecycle`、`npm run verify:dataops-flow-params` 全部通过 |
| `ta1-60` 全链路 CLI 正向 / 反向 / 波及 E2E | 对接 `http://ta1-60:8996`（`6.0.5-RELEASE`）执行 15 个 `dataops_repo` 命令、Trino 跨空间表级隔离及 `datatable`/`flow`/`operations` 波及回归 | PASSED（30/30） | `30 passed, 0 failed`：验证 `IN`（含 `missingTables` 与 `PRODUCT`+`IDE` 双库增量加减表）、`REGEX`（`dwd_.*` 命中预览与增删）、内置组 `cli_product_all` 授权撤回、Trino 跨空间查询（授前拒绝 -> 授后 `downloadTaskId=5` 成功 -> 撤权恢复拒绝）、全部 8 类反向边界（`-1006`/`-120011`/`-120012`/`-120013`/`-120004`/`-120003`/`-120023`/`HTTP 403`）及 DEV 试跑 `executeId=165 -> SUCCESS` |
| `ta1-60` 浏览器页面双向联动与清理回归 | Chrome 登录 `/gaia/#/application/data-auth?spaceId=test`、`/table/table`、`/development`、`/maintenance/instance` 核验展示、点击「停用」后 CLI 重授权恢复及级联删除清理 | PASSED | 页面准确展示 CLI 新建的 `IN` / `REGEX` 资源组及授权策略；页面点击策略 `104`「停用」弹窗确认变更为「已停用」-> CLI `+get_resource_group` 显示 `DISABLED` -> CLI `+grant_resource_group --projectIds 1` 自动恢复为 `ACTIVE` -> 页面刷新恢复「启用中」；执行 `+delete_resource_group --dry-run`（`cascadeStrategyCount=3`）与 `--yes` 后恢复 `test` 空间 3 个预置组基线，全程 `HTTP 5xx = 0` |
