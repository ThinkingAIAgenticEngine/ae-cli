---
id: Spec_te-analysis_20261216_ad_integration_cli
title: ae-cli 三方广告集成单次拉取与执行查询
modules: [te-analysis]
created: 2026-12-16
status: verified-e2e
---

# ae-cli 三方广告集成单次拉取与执行查询

## 目标与范围

在 AE 项目中查看现有 Web 列表可见的三方广告集成方案，按日期重拉并查询执行结果和历史。目标基线为 6.0，开发分支为 `feature/6.0/ad-integration-cli-1216`。

五个命令使用 `analysis` 下的 `ad-integration` 子域，参照 `analysis alert` 的注册方式。命令提供类型化参数、分页和可直接交给下一条命令的请求标识。后端契约见 `ta-common-service/docs/specs/ta-cli/Spec_ta-cli_20261216_ad_integration_cli.md` 的「组件与契约」。本期提供独立业务 Skill [ae-ad-integration](../../skills/ae-ad-integration/SKILL.md)，覆盖五条已实现命令。模板管理、方案增删改、自动轮询和页面状态展示属于后续范围。

## 命令与 Gateway

使用现有 CLI token、`analysis` Gateway 和 `createAnalysisCapabilityCommand`。CLI flags 使用 kebab-case，Gateway 字段使用 snake_case。

| 命令（均以 `ae-cli analysis ad-integration` 开头） | Gateway 能力 | 输入 | 类型 |
| --- | --- | --- | --- |
| `list` | `analysis.ad_integration.list` | `--project-id` | read |
| `detail` | `analysis.ad_integration.detail` | `--project-id`、`--id` | read |
| `pull` | `analysis.ad_integration.pull` | `--project-id`、`--id`、`--start-date`、`--end-date` | write |
| `result` | `analysis.ad_integration.result` | `--project-id`、`--id`、`--request-id` | read |
| `history` | `analysis.ad_integration.history` | `--project-id`、`--id`、可选 `--page-num` 与 `--page-size` | read |

- 项目和方案参数分别映射为 `project_id`、`id`。日期为合法日历日期 `YYYY-MM-DD`，开始日期不得晚于结束日期；映射为 `start_date`、`end_date`。后端继续执行既有拉取校验。
- `detail` 复用 Web 详情结构，保留已打码的顶层 `token`，在 Gateway 遮盖 `source` 与 `extra_params` 中的敏感凭据。
- `pull` 在校验、预览和正式提交前均需先以查看权限读取 `detail`。按 CLI 本地日期及 `view_config.regular.limited_date_range` 限制首尾日期，按可选的 `max_pull_days` 限制包含首尾的天数。详情读取失败、规则不可用或日期越界时停止，不调用拉取能力。
- `pull` 返回 `request_id`，该请求在调用调度前已写入 `pending`，受理后可立即按该键查询。验证和 dry-run 走框架预览路径。提交、鉴权重试及 API 错误采用现有 Gateway 客户端语义。
- `result` 将合法请求的空数据正常输出为 `data: null`，可读提示为 `No execution record yet.`。空数据表示当前项目和方案没有匹配记录。受理后 Worker 写历史前返回 `status: pending` 和 `job_id: null`，后续查询使用同一个 `request_id`。调度明确拒绝沿用既有提交错误响应；调度状态不确定时 Common 保留占位。
- `history` 默认第 1 页，每页 20 条，上限 200 条。响应使用 `items,total,page_num,page_size`。每条历史对应一个 `job_id`。历史明细、总数和最近执行均排除尚未绑定 `job_id` 的提交记录。
- `list` 复用 Web 列表业务，方案范围、筛选和顺序与现有 Web 接口一致。找不到模板的配置按现行规则跳过。
- `list` 的 `last_execution` 以及两个结果命令使用同一执行摘要。保留可空 `request_id`、`total_count`、失败原因，成功拉取零条时显示数值 `0`。状态与错误通过现有结构化输出交给脚本。
- 查询走服务端项目查看权限，提交走项目编辑权限。命令按现有框架传递项目、方案和日期，权限由 Gateway 与服务端校验。

## 代码位置与风格

- TypeScript / ESM、Node.js 20+，现有 Commander 命令框架。
- 在 `src/commands/te-analysis/ad-integration/` 下按动作分别使用 `list.ts`、`detail.ts`、`pull.ts`、`result.ts`、`history.ts`。共享的项目和方案参数集中在 `shared.ts`。资源 `index.ts` 负责命令数组和具名导出，由 `te-analysis/index.ts` 注册。沿用现有 Gateway transport 和输出转换。
- 独立 Skill 位于 `skills/ae-ad-integration/`，与 `ae-analysis` 平级。命令参考按动作命名为 `list.md`、`detail.md`、`pull.md`、`result.md` 和 `history.md`，通过包内的 [command_index.md](../../skills/ae-ad-integration/references/command_index.md) 查找。CLI 继续按 `analysis ad-integration` 调用，现有校验脚本按 Skill 归属检查参考文档。
- 在 `src/core/skill-businesses.json` 将该 Skill 注册到 analysis 分发组件。CLI 的 help 和提示使用英文，业务数据保留原值。
- 契约测试放在 `tests/analysis-ad-integration-command.test.ts`，与相邻命令测试使用同样的请求捕获与注册验证。

示例（参数用测试项目和测试方案替换）：

```bash
ae-cli analysis ad-integration list --project-id 1
ae-cli analysis ad-integration detail --project-id 1 --id 23
ae-cli analysis ad-integration pull --project-id 1 --id 23 --start-date 2026-12-01 --end-date 2026-12-03
ae-cli analysis ad-integration result --project-id 1 --id 23 --request-id 53ea9d08-3382-42ff-8a31-d6fa872451b1
ae-cli analysis ad-integration history --project-id 1 --id 23 --page-num 2 --page-size 20
```

## 实现验证与验收

```bash
node --import tsx --test tests/analysis-ad-integration-command.test.ts tests/analysis-agent-skill-contract.test.ts
node --import tsx scripts/verify-te-analysis-tools.mjs
node --import tsx scripts/generate-analysis-skill-index.mts --check
node self-check/release-gate.mjs
```

验证五个子命令的帮助、路由和项目参数，日期校验、分页参数映射、安全的 dry-run、五条命令收到 Gateway HTTP 403 时的退出码、结构化权限错误和调用标识、输出 envelope、提交后立即可查的 `pending`、空 `job_id`、无记录和零条成功。在目标 6.0 环境的授权项目中核对相同项目和查看权限下 CLI 与现有 Web 列表的方案及顺序一致，并选取不同渠道类型的方案验证按日期重拉和历史分页。按同一 `request_id` 核对执行结果与历史记录中的状态、拉取条数和失败原因是否一致。客户端在正式迁移、Worker、Common Gateway 发布后交付。

## 2026-12-18 CLI 自测记录

AE 6.0 项目 5（三方集成测试）使用全局安装的 `ae-cli 6.0.67`，五条命令的功能用例均通过。对四个方案各提交一次 2026-12-17 的单日拉取，三个成功任务共返回 108,065 条。AppLovin 和 Meta 的验收目标是确认凭据缺失时能查到失败状态及原因，两个用例均通过。

### 渠道与执行证据

| 方案（ID） | 操作 | 执行结果 | 历史总数 | request_id |
| --- | --- | --- | --- | --- |
| TopOn（4） | 单日拉取 | `success`，291 条 | 7 → 8 | `5bedf119-d689-4749-9782-7e8956696b2b` |
| Mintegral（5） | 单日拉取 | `success`，4,306 条 | 2 → 3 | `2bb2123e-79bc-4470-a94c-36d2e7038523` |
| Adjust（6） | 单日拉取 | `success`，103,468 条 | 2 → 3 | `00e823c6-04ae-4a89-90c6-f2eb7130fe2e` |
| AppLovin（9） | 单日拉取，验证失败路径 | `failed`，符合预期 | 0 → 1 | `9ccfbe61-2db5-455f-aa93-7e25c002d2ac` |
| Meta（10） | 复核已有失败记录 | `failed`，符合预期 | 查询时共 3 条 | `7effa5e4-e2df-4005-b919-3d185966af05` |

两个失败样本均返回 `fail_reason = Thirdparty Token Not Found!`、`total_count = null`。Meta 初始快照对应 10:11:43 的任务，测试期间新增了 10:20:51 的手动任务。刷新后，`list`、`detail` 与 `history` 首条记录逐字段一致。比较最近执行时先对齐 `job_id`，跟踪指定提交时使用其 `request_id`。

### 五条命令的实测断言

| 命令 | 通过的检查 |
| --- | --- |
| `list` | 方案和顺序与 Web 一致，依次为 Meta、AppLovin、Adjust、Mintegral、TopOn。新任务绑定前，最近执行排除待处理请求。 |
| `detail` | 核对方案标识、配置状态、最近执行及手动日期范围。TopOn、Mintegral 的凭据字段和 Adjust 的顶层令牌均已打码。 |
| `pull` | 四个提交方案均拦截早于下限和晚于上限的日期。`--validate`、`--dry-run` 后历史不变，预览中的项目、方案和首尾日期正确，正式提交各返回一个 UUID。 |
| `result` | 四次提交均立即查到 `pending` 且 `job_id` 为空。成功任务随后依次查到 `running`、`success`，AppLovin 查到 `failed`。重复查询终态稳定，跨方案使用同一请求标识返回 `null`。 |
| `history` | 默认第 1 页、每页 20 条，另测每页 1 条及 200 条、倒序、翻页和超出末页。待处理请求不计入总数。四次提交各新增一条历史，执行摘要与 `result`、`list`、`detail` 一致。 |

### 本地回归与兼容性

「实现验证与验收」中的四条验证命令均通过。命令及 Skill 契约测试通过 13/13，覆盖日期格式、倒序、含首尾的 `max_pull_days`、无效规则、禁用方案、分页边界、无记录、成功零条和 HTTP 403。命令注册校验通过（383 条能力命令、8 条 Gateway 生命周期命令），Skill 索引校验通过（395 条命令），发布检查通过 6/6。

12 月 17 日已使用原有四条命令测试 TopOn 和 Mintegral。新增 `detail` 后，相同参数形式在本轮继续可用。`pull` 增加了读取详情的前置依赖，发布时需确保服务端已提供该能力。独立的 `ae-ad-integration` 统一管理广告方案、重拉和执行查询，保留原有命令参考入口。文件导入由 `ae-data-integration` 负责，已入库数据分析由 `ae-analysis` 负责。

本节的通过结论限于五条 CLI 命令。旧版 CLI 对新版服务端、新版 CLI 对发布窗口内其他服务端版本的组合尚未实测。本轮没有 `npm run build` 和 `npm test` 的执行记录。跨工程验收进度见 `ta-common-service/docs/specs/ta-cli/Spec_ta-cli_20261216_ad_integration_cli.md` 的「目标环境联调验证记录」。
