[中文版](./README.zh.md) | [English](./README.md)

# ae-cli

`ae-cli` 是 ThinkingAI AgenticEngine（AE）平台的命令行客户端，为 AI Agent 和人工操作提供稳定、结构化的接口，覆盖分析、实验、项目配置、元数据、埋点、本地数据接入、运营、DataOps、知识库、Agent 资源、用户记忆及系统管理。

CLI 的核心设计包括：

- JSON 优先的输出，便于 Agent 读取和执行后续操作。
- 按 Host 隔离的认证与多环境配置。
- 常用工作流使用精选命令，长尾操作通过 Capability Gateway 动态发现。
- 明确的参数校验、dry-run 和高风险确认契约。
- CLI 与 Skills 按当前 AE 环境要求的精确版本同步。

## 使用 HearI 开展用户研究

使用 Node.js 22+ 时，可以运行 `ae-cli heari schema` 离线查看命令。当前 AE 环境启用 HearI CLI 登录后，首次使用时，HearI 验票后会为有效的 AE 身份建立工作区绑定，无需提前登录 HearI 网页。登录 AE 即可运行 `ae-cli heari studies list --no-input` 查看研究。每次调用获取只读权限。运行 `ae-cli heari login` 可验证当前 AE 绑定的 HearI 工作区，无需设置地址或浏览器回调。将 HearI 帮助中的 `heari` 替换为 `ae-cli heari` 即可执行示例。CLI 和配套研究技能随 AE 安装和更新。

## 环境要求

- Node.js 20 或更高版本。
- 支持 macOS、Linux 和原生 Windows（PowerShell / CMD），无需安装 WSL。
- 安装 CLI 时能够访问 npm 仓库。

## 安装

安装公开版 CLI 和 Agent Skills：

```bash
npx @thinkingai/ae-cli@latest install
npx @thinkingai/ae-cli@latest install --format json
```

安装器检查 Node.js 20+、安装并验证 CLI，再通过内置的 Skills 工具向支持的客户端安装同版本全局 Skills。首次安装且尚无已确认业务状态时安装全量内置 Skills。支持 `--dry-run`、`--format json` 和可选的 `--host <AE_HOST>`。未登录不算安装失败。详见[安装指南](./cli-installation-guide.md)。

推荐安装匹配的 Skills。如果你自行维护 Skills，可运行 `npx @thinkingai/ae-cli@latest install --skip-skills`，只安装 CLI 并保留本地已有的 Skills。安装成功后，CLI 为当前操作系统用户记住此选择，适用于该用户的所有 AE 环境和账号。后续安装、更新及自动 Skill 同步都遵循此选择。要恢复官方 Skill 管理，请运行 `ae-cli install --with-skills`。

让 Codex、Claude Code、Cursor 等 AI Agent 安装 AE CLI 6.1 时，Agent 会验收安装，并在尚未登录时询问你要创建 AE 账号还是登录已有账号。选择创建账号后，Agent 会打开对应的中国、日本、韩国或美国官网注册流程。已有账号使用原 AE 环境地址登录。如果通过 `npm install -g` 安装，请先执行 `ae-cli install --format json` 验证版本并同步对应的 Skills。[Agent 安装提示词](./cli-installation-guide.md#ai-installation-prompt)

Skills 会帮助 Claude Code、Codex、Cursor 等编码 Agent 理解、发现并调用 `ae-cli`。

按业务分类交互安装可选的已准出场景 Skill：

```bash
npx skills@latest add ThinkingAIAgenticEngine/scenario-skills
```

指定版本或非交互安装方式请查看 [scenario-skills 仓库](https://github.com/ThinkingAIAgenticEngine/scenario-skills)。

登录 AE 环境：

```bash
ae-cli auth login --host https://your-ae-host.example.com
ae-cli auth status
```

请使用 AgenticEngine 管理员提供的 AE 地址。

按业务过滤命令和剪裁 Skills 仅适用于外部 Agent 使用的本机 CLI；TE Agent 内置沙箱始终保留完整命令与全部 Skills。登录成功后，CLI 按当前环境已开通的业务过滤 `--help` 和能力发现，分析能力默认保留。启用官方 Skill 管理时，CLI 会在登录成功后及刷新配置检测到业务状态变化时，同步受管的全局 Skills。也可执行 `ae-cli config refresh` 立即刷新并同步。切换活动环境会刷新业务状态，仅同步受影响的 Skills；无需变化时复用当前集合，终端仅汇总 Skill 同步状态及安装、移除数量；需要目录明细时使用 `--format json`。切换账号会重新同步；单次 `--host` 查询不改变全局 Skills。

业务明确关闭时，CLI 会按 Skill 业务映射移除由 CLI 安装的副本及对应客户端历史链接，即使内容已被用户修改或版本落后；基础和分析 Skills 始终保留；AI Monitor 属于 Agent 组件，随该组件的开通状态提供。旧服务端、缺失状态或网络失败不会触发删除，来源不明的副本也会保留并报告。同步后请新开 Agent 会话，已有会话的上下文不会被撤回。

## 环境版本同步

每个 AE 环境都会返回其要求的精确 `aeCliVersion`。使用统一更新命令安装对应版本的 CLI 和 Skills：

```bash
ae-cli update
ae-cli update --dry-run
```

更新默认与 `install` 复用全局 Skills 安装和校验。旧包无需包含安装器或生成的清单，直接以目标包内置 Skills 为准。CLI 安装后 Skills 失败会返回部分成功信息，修复后可重复执行。

运行 `ae-cli update --skip-skills` 可只更新 CLI 并保存该偏好。运行 `ae-cli update --with-skills` 可恢复官方 Skill 管理。即使已安装的 CLI 版本与环境要求一致，仍可用这两个选项更新偏好。直接运行 `ae-cli update` 会沿用已保存的偏好。

自动同步在登录后的普通命令中触发，集群版本检查最长缓存 1 小时；`ae-cli update --host <AE_HOST>` 可立即查询。降级后，后续更新由旧版 CLI 自身执行，也受旧版实现限制。需要用新安装逻辑匹配旧集群时，可运行 `npx @thinkingai/ae-cli@latest update --host <AE_HOST>`，目标仍是集群要求的版本。

`ae-cli update` 安装当前 Host 要求的精确版本，不依赖 npm `latest`。Skills 从已验证的目标包同步。安装或更新时，用户修改或来源不明的副本会保留并报告；业务明确关闭时，仍按上述规则移除由 CLI 安装的副本。

从 `6.0.37` 和 `6.1.9` 维护线开始，普通业务命令可以自动升级或降级到环境要求的版本，包括从 `6.0.x` 切换到 `6.1.x`。自动同步要求本地和目标均为 `主版本.次版本.补丁号` 格式的正式版本，开发版等不规则版本会跳过。同步成功后，新版 CLI 会自动执行原命令一次，并返回该命令的结果和退出码；参数、管道输入、工作目录和确认行为保持不变。如果新版 CLI 无法启动，会返回 `AE_CLI_VERSION_SYNCED` 并提示手动重跑；已经执行的命令不会自动重试。安装失败会给出提示，但不会用安装输出污染业务命令的 JSON 结果。

常用控制方式：

```bash
# 更新到另一个已配置 Host 要求的版本
ae-cli update --host https://another-host.example.com

# 安装指定版本
ae-cli update --target 6.1.9

# 单次命令跳过兼容性检查
ae-cli --no-update-check capability list --domain analysis
```

## 快速开始

```bash
# 打开交互式环境管理器
ae-cli config

# 或使用非交互命令管理环境
ae-cli config list
ae-cli --format table config list
ae-cli config current
ae-cli config add https://your-ae-host.example.com --label production --use
ae-cli config use production

# 发现当前 Host 暴露的能力
ae-cli capability list --domain analysis
ae-cli capability search "dashboard list" --domain analysis
ae-cli capability inspect analysis.dashboard.list

# 校验、预览和执行
ae-cli capability validate analysis.dashboard.list --input '{"project_id":1}'
ae-cli capability dry-run analysis.dashboard.list --input '{"project_id":1}'
ae-cli capability run analysis.dashboard.list --input '{"project_id":1}'

# 筛选结构化输出
ae-cli capability list --domain analysis --jq '.capabilities[] | .id'
```

## 命令地图

下表逐项覆盖当前所有根命令。使用 `ae-cli --help` 查看根命令，使用 `ae-cli <命令> --help` 查看下一层资源或操作；层级命令可以继续追加 `--help`，例如 `ae-cli project member --help`。服务端动态能力通过 `ae-cli capability list|search|inspect` 发现。

<!-- root-command-surface:start -->
| 类别 | 根命令 | 用途 |
|---|---|---|
| 分析与项目 | `analysis` | 报告、看板、即席分析、下钻、详情、告警、标签和分群 |
| 分析与项目 | `experiment` | Atlas 实验、报表、流量域与流量层、分桶、Feature（含值固定与重置）、指标和操作日志 |
| 分析与项目 | `analysis-meta` | 事件/属性目录、指标、虚拟元数据、埋点治理和项目分析配置 |
| 分析与项目 | `analysis-governance` | 数据资产搜索、血缘、影响分析、认证和治理 |
| 分析与项目 | `project` | 项目信息、成员、角色、权限、实体、时区、跨源映射和交接配置 |
| 分析与项目 | `metadata` | 基于 Capability Gateway 的数据表、属性及维度表绑定 |
| 分析与项目 | `personal-semantic-preference` | 当前用户的项目内或跨项目个人语义偏好（`--project-id -1`） |
| 分析与项目 | `project-semantic` | 项目业务语义搭建资料准备及资产包导出 |
| 可观测性 | `ai-monitor` | 查询 Trace、会话、Bad Trace、指标、成本、安全与已有诊断报告，导出校验后的 ZIP（[指南](skills/ae-ai-monitor/SKILL.md)） |
| 数据与埋点 | `tracking` | 埋点方案、SDK 示例、检查、采集诊断、代码生成和内置 Wiki |
| 数据与埋点 | `data-integration` | 检查、规划、转换、上传、交接和复用本地 CSV/JSON/Excel 数据 |
| 社区洞察 | `community` | 社区帖子、评论、话题、情感、直播和报告工作流 |
| 运营 | `engage-flow` | 运营流程管理 |
| 运营 | `engage-task` | 运营任务及触达内容管理 |
| 运营 | `engage-setting` | 渠道、受众和运营设置 |
| 运营 | `engage-scene` | 运营场景和策略管理 |
| 运营 | `engage-activity` | 活动、专题及其任务管理 |
| 运营 | `engage-workbench` | 运营工作台和待办管理 |
| 运营 | `engage-query` | 运营查询、异步导出和产物管理 |
| DataOps | `dataops_repo` | 数仓和数据源管理 |
| DataOps | `dataops_datatable` | 表/视图生命周期管理，包括回收、查询回收站与彻底删除 |
| DataOps | `dataops_flow` | 开发流程、调度和补数作业管理 |
| DataOps | `dataops_ide` | IDE 查询及结果下载 |
| DataOps | `dataops_integration` | 数据集成任务管理 |
| DataOps | `dataops_operations` | 运维、监控和告警工作流 |
| Agent 平台 | `kb` | 知识库生命周期、LLM 问答及确定性的 index/grep/read 检索 |
| Agent 平台 | `agent` | Agent、审批、自动化、模型、MCP、Skills、附件、凭证和沙盒工具 |
| Agent 平台 | `context` | 读取当前 Agent Run 已授权的产品页面上下文 |
| Agent 平台 | `memory` | AgentSpace 记忆、草稿、共享审核、提取任务、版本与状态治理 |
| Agent 平台 | `team` | Agent Team 和 TeamRun 的执行、对话、结果及产物 |
| Agent 平台 | `evaluation` | Agent Evaluation 评测数据集、LLM 裁判、评测任务、用例结果、导出、调度，以及模型/Agent 配置 |
| Agent 平台 | `system` | root/admin 的成员、沙盒、工具、模型、用量、配额和渠道管理 |
| 通用工具 | `capability` | 能力发现、Schema 查看、参数校验、dry-run 和通用执行 |
| 通用工具 | `auth` | 按 Host 登录、查看状态及管理同一 Host 的多个账号 |
| 通用工具 | `config` | 添加、切换、重命名和删除 Host 环境 |
| 通用工具 | `sync` | 在本地工作区与 Agent 应用之间推送或拉取 Skills 和 MCP；在 AgentSpace 上下文中禁用 |
| 通用工具 | `model` | 在 Agent 沙盒中查看并切换当前工作区模型；在 AgentSpace 上下文中禁用 |
| 通用工具 | `update` | 将 CLI 和 Skills 同步到当前 Host 要求的版本 |
| 通用工具 | `install` | 一键安装、验证 CLI 和同版本全局 Skills |
| 用户研究 | `heari` | 在 HearI 工作区设计研究、管理访谈和查看结果 |
| Agent 平台 | `workspace` | 管理 AgentSpace 上下文、独立交互页面、资料、能力、成员、动态与生命周期。通过 `workspace migration copy` 预览并复制个人空间成果，通过 `workspace create --type shared` 开通共享目标。[命令示例](skills/ae-workspace/references/commands.md) |
| Agent 平台 | `things` | 工作空间事项、协作成员、批量提醒查看、时间线、归档与恢复 |
| Agent 平台 | `automation` | 定时、手动和 Webhook 触发式自动化，事件回执、执行历史和结果。单 Agent 任务支持[绑定、换绑和解绑事项](skills/ae-automation/references/cli.md#discovery-and-management) |
<!-- root-command-surface:end -->

使用 `workspace view validate --ui @./page.json` 在本地校验视图，再通过 `workspace page create --workspace-id <id> --page-key <stable-key> --title '概览' --ui @./page.json` 创建空间门户交互页面。打开返回的 URL 查看页面；更新前先用 `workspace page get` 读取最新版本。详见[页面与数据源操作指南](skills/ae-page-builder/references/pages-and-datasources.md)。

运行 `ae-cli project cross-mapping update --project-id 1 --enabled true --dry-run` 预览开启项目跨源映射，改用 `--enabled false` 可预览关闭。权限和执行方式见[项目跨源映射说明](skills/ae-analysis/references/project_cross_mapping_update.md)。

公司和集群额度充足时，`root` 或 `agent_admin` 可通过 `workspace create --type shared` 开通共享空间。用 `workspace provision show --task-id <id>` 查询任务，或用 `workspace ready --workspace-id <id>` 检查空间。等 `data.ready=true` 后再使用。[共享空间开通说明](skills/ae-workspace/references/commands.md#shared-agentspace-provisioning)

使用 `workspace page validate` 校验报告，再通过 `workspace page create --workspace-id <id> --page-key <stable-key> --title '概览' --report-file ./page.json` 创建独立交互页面。打开返回的 URL 查看页面；更新前先用 `workspace page get` 读取最新版本。详见[页面操作流程与 JSON 示例](skills/ae-workspace/references/pages.md)。 在进行中的会话里，`ae-workspace` Skill 通过 `page run-context` 和 `page stage` 暂存页面，等本轮成功后保存。详见[会话页面流程](skills/ae-workspace/references/conversation-pages.md)。

项目业务语义首次搭建使用随 CLI 分发的[专项流程](skills/ae-analysis/references/project_semantic_setup.md)。`ae-cli project-semantic setup --project-id 5 --asset-scope certified --output ./project-evidence` 只准备私有资料目录，不自动生成或保存语义。可选择高频资产 `frequent`、全部资产 `all`、指定资产 `specified`（传入准确的 `--asset-refs`），或仅业务资料 `none`（传入 `--materials`）。CLI Agent 完整读取目录和来源定义，整理背景草稿与条目提案，经用户确认后通过现有能力保存；背景发布单独确认。

使用 `ae-cli analysis scenario list --project-id 1 --days 7` 查询已采集的分析问题，由 `ae-analysis` Skill 指导 Agent 去重、判断 badcase 并简要说明原因和证据。详见[分析问题复盘指南](skills/ae-analysis/references/scenario_list.md)。 回答可附带耗时；使用 `ae-cli analysis scenario get --help` 查看关联命令执行明细的查询方式。

在支持的 PLG 环境中，公司 Root 账号可用 `ae-cli analysis member-invitation send` 发送邀请邮件，让收件人加入当前公司并获得所选项目的角色。收件人通过邮件中的链接验证身份。详见[邀请流程](skills/ae-onboarding/references/member_invitation_send.md)。

需保存并审核 Bad Case 时，使用 `ae-cli analysis bad-case --help`。Agent 按语义对同批及所有历史状态去重；CLI 可直接审核，也可显式提交页面。每批汇报发现、重复、新增数量，补充说明选填。认证后将案例加入已绑定的 AE 评测集，取消认证后移除。详见[Bad Case 工作流](skills/ae-analysis/references/bad_case_review.md)。

评测命令在普通终端和沙箱中均跟随当前 AE Host，可通过 `--host` 切换。评测请求沿用该 AE Host 配置的 HTTP 或 HTTPS 协议，与其他 AE 命令一致。旧 `--endpoint` 和 `AE_EVAL_BASE_URL` 只能与当前 AE Host 一致，其他值会在发送凭证前报错；请移除这些配置，统一使用 `--host` 切换。沙箱外需设置 `AE_EVAL_ACCESS_TOKEN` 平台 session token，沙箱内可自动获取会话。详见 [地址与鉴权规则](skills/ae-evaluation/SKILL.md#endpoint-and-authentication)。

### Feature 实验定时开启

对于已完成配置的 Feature 实验，保存开始时间和可选的固定截止时间，检查就绪状态后提交：

```bash
ae-cli experiment experiment save --project-id 1 --req '{"expId":"exp_123"}' --start-time '2026-11-01T16:00:00+08:00' --fixed-end-time '2026-11-08T16:00:00+08:00'
ae-cli experiment experiment ready-check --project-id 1 --exp-id exp_123
ae-cli experiment experiment manage --project-id 1 --exp-id exp_123 --target-status pending
ae-cli experiment experiment get --project-id 1 --exp-id exp_123
```

此提交流程兼容旧服务端和支持审批的服务端。保存草稿不会开启实验。新版服务端仅在项目审批人名单非空时要求 Feature 实验审批，外部实验免审批；免审批的 Feature 提交沿用原有手动或预约开启流程。需要审批时，批准可能开启已到开始时间的 Feature 实验，预约由服务端每半小时检查。使用 `experiment experiment get` 确认实际运行状态及审批信息。使用专用审批命令前，按 [服务端兼容性指引](skills/ae-experiment/references/experiment_approval.md#server-compatibility) 确认能力支持，同一次提交只执行一次。时间配置见 [Feature 时间配置](skills/ae-experiment/references/save_experiment.md#feature-timing)。

在支持交叉审批的服务端，使用 `experiment approver get-config` 查看项目开关，使用 `experiment approver update-config` 修改。启用后，实验创建者不能通过或拒绝自己创建的实验。详见[交叉审批设置](skills/ae-experiment/references/experiment_approval.md#cross-approval-configuration)。

## Capability Gateway

不需要独立精选命令的能力，应优先通过 Capability Gateway 调用：

```bash
ae-cli capability list --domain analysis --project-id 1
ae-cli capability search "report list" --domain analysis
ae-cli capability inspect analysis.report.list
ae-cli capability validate analysis.report.list --input input.json
ae-cli capability dry-run analysis.report.list --input input.json
ae-cli capability run analysis.report.list --input input.json
```

有外部访问管理权限的管理员可通过 `ae-cli system external-access list --company-id <ID>` 查看成员的 CLI 权限、Token 状态和到期时间。CLI 也支持管理成员每日调用限额、签发或失效 Token，以及配置公司 OpenAPI 接口范围。详情见[外部访问管理参考](skills/ae-analysis/references/system_external_access_list.md)。

有外部访问管理权限的管理员可通过 `ae-cli system ip-whitelist get --company-id <ID>` 查看公司 CLI / MCP IP 白名单，再使用返回的版本号[预览并确认更新](skills/ae-analysis/references/system_ip_whitelist_update.md)。

异步导出时，省略 `--timeout-seconds` 即使用服务端默认超时。提交、等待和下载结果的方法见[导出使用指南](skills/ae-analysis/references/analysis_data_export.md)。

在支持此功能的后端上，`analysis user-tag-member export --project-id <ID> --tag-names @tags.json --tag-filters @filters.json --artifact-format csv --output tag-members.zip` 可一次导出多个标签，ZIP 内每个标签独立生成一个未二次压缩的 CSV 或 JSONL 文件。两个 JSON 参数也支持内联 JSON。已有 `--tag-name` 仍导出单个 gzip 文件。文件内容及筛选示例见[标签用户明细导出](skills/ae-analysis/references/user_tag_member_export.md)。

`--input` 支持内联 JSON、JSON 文件路径、`@<path>`，或通过 `-` 从 stdin 读取。

复杂嵌套参数尚在调整时使用 `validate`；需要确认最终风险等级、输出模式、取消能力或删除门禁时使用 `dry-run`。默认不要对同一份最终入参连续执行 `validate` 和 `dry-run`，因为 `dry-run` 已包含参数校验。

Gateway 命令遵循 [Capability 命令收录规则](docs/capability-command-admission.md)。常见工作流可以提供精选命令，长尾能力则保持动态发现。

事件报表的展示配置与查询定义分开：`analysis report create|update --presentation '{"chart_type":"bar","table_layout":"event"}'` 设置原报表图形及结果表布局，`report get` 返回实际生效的展示配置。同模型更新时省略 presentation 可保留原有图形和结果表布局。看板表格卡片使用 `analysis dashboard-report get|update`，明确项目、看板和报表 ID；`update --chart-type table --table-layout event --date-outside false` 只改变该卡片，保留原报表定义及其他看板。源报表更新还支持常规模型的数值标签、留存关键周期、漏斗及饼图展示、日期标注等配置，适用范围见[源报表展示](skills/ae-analysis/references/report_presentation.md)；看板展示配置仍限事件报表。详见[报表更新](skills/ae-analysis/references/report_update.md)和[卡片更新](skills/ae-analysis/references/dashboard_report_update.md)。

事件组合图使用原报表 `presentation.chart_type=combo` 和 `series` 项 `{metric_index:1,type:"bar",axis:"primary"}`（`type=bar|line`，`axis=primary|secondary`）。索引是当前 `definition.metrics` 从 1 开始的位置；更新使用当前报表版本，支持部分指标补丁及显式 `series: []` / `chart_type=line` 重置。看板趋势图继承原报表系列，修改源系列会影响该报表的其他趋势卡片；`dashboard-report update --chart-type combo` 选择已有组合图，不提供卡片独立覆盖。累计折线不等于组合图。详见[组合图作用域与安全规则](skills/ae-analysis/references/event_report_presentation.md)。

`analysis user-tag create|update` 支持一次配置自动更新：传入 `--auto-refresh-schedule '{"frequency":"daily","time":"02:30"}'`（也支持每天多次、每周、每月）。用 `--enable-auto-refresh false` 关闭自动更新。仅修改调度计划不触发即时重算；省略调度参数则保留原计划。详见[创建标签](skills/ae-analysis/references/user_tag_create.md)和[更新标签](skills/ae-analysis/references/user_tag_update.md)。

## 认证与多环境

凭证按 Host 独立存储，切换环境不会复用其他 Host 的 token。
在终端运行 `ae-cli config`，可以交互式添加、激活、重命名或删除环境。
运行 `ae-cli auth` 可以交互式选择当前 Host 的 active 账号；省略 `--account` 的 `ae-cli auth use` 也会打开同一个选择器。
脚本和 Agent 应使用非交互子命令：

```bash
ae-cli auth login --host https://host-a.example.com
ae-cli auth status --host https://host-a.example.com
# 导入从“外部访问管理”复制的 CLI Token（隐藏输入）
ae-cli auth set-token --host https://host-a.example.com
# 本地脚本或测试使用非交互输入
printf '%s' "$IMPORTED_CLI_TOKEN" | ae-cli auth set-token --host https://host-a.example.com --token-stdin
# 少量需要同一 Host 多账号的场景
ae-cli auth login --host https://host-a.example.com --add
ae-cli auth list --host https://host-a.example.com
ae-cli auth use --host https://host-a.example.com --account <login-name-or-open-id>
ae-cli auth logout --host https://host-a.example.com
ae-cli auth logout --host https://host-a.example.com --all

ae-cli config list
ae-cli config current
ae-cli config add https://host-b.example.com --label staging
ae-cli config use staging
ae-cli config rename staging pre-production
ae-cli config remove pre-production --yes
```

`<env>` 可以是完整 URL 或唯一 label。交互管理器和 `config list` 都会明确标识 active 环境。当还存在其他环境时，不允许直接删除 active 环境；应先显式切换。`config set-host` 作为兼容命令继续保留，其语义是添加或更新 Host 并立即激活。

**AE Agent 沙箱终端**默认使用 Agent 下发的凭证。可运行 `ae-cli auth status` 查看当前身份。凭证缺失或过期时，请重新连接沙箱。登录和管理个人账号请在本机终端操作。

`auth login` 登录成功后会替换该 Host 已保存的账号。使用 `--add` 可保留其他账号。服务端提供账号和到期时间时，`auth status` 会一并显示。

在**旧集群**上，只有连续两次收到相同响应且均表明服务端不支持 `/validate` 时，`auth login` 和 `auth status` 才能直接信任 Token。此兼容方式仅适用于新签发的 Token、既无账号信息也无到期时间的本地 Token 和普通外部 Token。托管任务和沙箱终端仍需服务端校验。

**自动化脚本**应同时检查 `auth status` 的退出码和 `data.authenticated`。`data.cli_token.status` 为 `valid` 表示服务端校验通过，`trusted` 表示使用了旧集群兼容方式。

- `CLI_TOKEN_VALIDATION_UNAVAILABLE` — 网络或服务故障导致 Token 无法校验时，`auth login` 和 `auth status` 以退出码 1 结束，保留原凭证。请等服务恢复后重试，避免自动重新登录。
- `EXTERNAL_ACCESS_IP_DENIED` — 请切换至允许的网络或联系管理员。
- `EXTERNAL_ACCESS_IP_UNAVAILABLE` — 请稍后重试白名单校验。

`auth set-token` 用于在本地导入从“外部访问管理”复制的 `cli_` Token。默认使用不回显的隐藏输入，`--token-stdin` 支持本地测试等非交互场景。CLI 会先向目标 Host 校验 Token，再替换本地凭证，并写入现有的按 Host 加密凭据库；命令输出不会包含 Token。需要保留同一 Host 的其他账号时增加 `--add`。

支持通过环境变量或指定文件，为当前 CLI 调用注入凭证，不改变机器上已保存的账号；适用于自动化脚本、CI/CD、公共Agent等场景。

```bash
AE_CLI_TOKEN="$CALLER_CLI_TOKEN" AE_CLI_TOKEN_HOST=https://host-a.example.com ae-cli auth status
AE_CLI_TOKEN_FILE=/secure/caller-token.json ae-cli auth status
ae-cli --cli-token-file /secure/caller-token.json auth status
```

Token 文件是只读 JSON 对象：`{"url":"https://host-a.example.com","token":"cli_REPLACE_WITH_USER_TOKEN"}`，也兼容历史字段 `cli-token`。文件应仅允许所有者读取，例如权限 `600`；必须是大小不超过 64 KiB 的普通 JSON 文件。文件中的 URL 或 `AE_CLI_TOKEN_HOST` 决定本次调用的 Host；显式 `--host` 必须与之匹配。外部 Token 仅发送到该 Origin，拒绝其他服务 Origin 和 HTTP 重定向。

凭证优先级为 `--cli-token-file` > `AE_CLI_TOKEN`（必须同时提供 `AE_CLI_TOKEN_HOST`）> `AE_CLI_TOKEN_FILE` > 现有本地账号或沙箱来源。显式来源为空、格式错误、无法读取或 Host 不匹配时返回 `EXTERNAL_CLI_TOKEN_INVALID`，不会回退到其他身份。外部凭证也优先于 Agent 调用的沙箱身份头。`auth status` 的来源为 `environment-cli-token` 或 `file-cli-token`，并在后端支持时展示账号与到期时间，不输出 Token。认证失败不会替换或删除本地凭证。

普通外部 Token 过期时，请在注入凭证的环境变量或文件中更换 Token。托管任务的凭证过期时，请由运行环境刷新任务凭证后再重试。

外部模式不将 Token 或续期状态写入本地凭据库。自动续期使用 `cli-token` 请求头，失败不阻断业务请求，每个进程按 Host、Token 和当天日期限频；旧后端不支持请求头续期时仍可认证业务请求，但不能自动延长外部 Token。选择外部凭证时，`auth`、`auth login`、`auth set-token`、`auth use` 和 `auth logout` 返回 `EXTERNAL_CLI_TOKEN_ACTIVE`。管理机器账号前先移除这些进程设置；`auth list` 仍只列出本地账号。

新版 CLI 只持久化 CLI Token，不保存 access token 或 refresh token。多账号保存在加密的 V1 凭据文件中，同时维护旧文件格式的当前账号投影，保证 CLI 自动降级后仍可登录；再次升级时会合并旧 CLI 对投影的登录、切换或退出变更。

登录使用跨平台设备码流程。当前环境无法打开浏览器时，可使用 `--no-browser`。

已改造的 6.1 环境统一使用 UBA 设备授权接口与平台 `/#/cli/device-activate` 页面，不随 K8s 或 Agent 状态切换。只有授权端点明确不存在（HTTP 404）时才兼容旧 Agent 流程；网络失败、HTML 响应和权限拒绝均不会更换授权方。非交互环境使用 `auth login --no-wait`，再携带返回的 `--device-code` 和同一个 `--host` 继续授权。原有 Host 多账号、CLI Token 与命令参数保持兼容。

CLI 直接请求对应业务接口，由服务端校验产品 License 和用户/项目权限。组件不可用时会返回实际接口错误；HTTP 404 也可能表示资源不存在或路由不支持，不能据此直接判断组件未部署。

试用引导仅在尚未配置 Host 时出现；已配置环境的正常命令和认证流程不会展示该提示。

分析 Skill 在所有业务动作前先执行 `ae-cli context prepare`，读取公司背景与完整个人全局目录；确定项目后执行 `ae-cli context prepare --project-id <id>`，读取项目背景、个人与公共语义目录。上下文按会话缓存，重复共享条目折叠展示；请消费全部返回页。现有业务命令保持独立。详见[上下文准备](skills/ae-analysis/references/context_prepare.md)。

## 安全与权限

- **身份与授权。** ae-cli 请求 AE 平台时，使用目标 Host 当前选定的账号或 CLI Token。服务端按调用者身份校验对相应能力、项目和资源的访问权限，`capability run` 也遵循这些规则。执行命令前可用 `ae-cli auth status --host <URL>` 核对认证状态。
- **数据访问范围。** 管理员应按使用场景授予权限，分别评估自定义 SQL、用户或事件明细及数据导出的访问范围。获得相应权限后，查询结果可能包含明细记录。详见[外部访问管理](skills/ae-analysis/references/system_external_access_list.md)。
- **SQL 字段脱敏。** 在支持此功能的部署中，启用 SQL 脱敏并为调用账号分配数据权限后，SQL 查询可对命中策略的字段返回脱敏值。覆盖范围取决于服务端版本、查询入口和字段关联。上线前请用受限测试账号核对返回值。详见 [SQL 分析](skills/ae-analysis/references/ai_models/sql.md)。
- **操作确认。** 支持 `--dry-run` 的操作可以先预览。高风险写操作需要显式确认。使用 `--yes` 确认操作后，服务端仍会执行权限校验。

## 输出与安全

命令返回稳定的输出信封：

```json
{
  "ok": true,
  "data": {},
  "_notice": {}
}
```

- 默认使用 `--format json`，推荐 Agent 使用。
- 支持的人工列表命令可使用 `--format table`。
- `--jq <expr>` 使用 jq 1.8 筛选业务结果，再输出统一信封。
- CLI 内置 jq 的输入是业务结果，不是外层 `{ok,data,meta}` 信封。CLI 内使用 `.capabilities[] | .id`；只有对最终保存的 JSON 执行外部 jq 时才使用 `.data.capabilities[]`。
- `--validate` 仅规范化 Capability Gateway 参数，不执行业务逻辑。
- `--dry-run` 预览操作，不执行业务逻辑。
- `--yes` 跳过明确标记为高风险写操作的交互确认。
- `_notice` 可以携带 Host 兼容性或更新提示，不改变成功的业务数据。

JSON 参数通常支持内联 JSON、`@file`、文件路径或通过 `-` 从 stdin 读取，具体以命令帮助为准。

## 知识库

公司知识库编译审批前，可用 `ae-cli kb candidate changes --name <name> --candidate <id>` 查看数据源、Wiki 和 Index 的变化。条目详情和文本差异用法见[审批预览](skills/ae-kb/references/publication.md)。
审批变化较多时，可用 `kb candidate changes --group wiki --search payment --offset 0 --limit 50` 分页检索；首次成功编译自动发布，后续公司知识库更新进入审批。

管理服务端知识库生命周期：

```bash
ae-cli kb +new --scope company --name engineering-handbook --description "Team docs"
ae-cli kb +import --file ./knowledge-base.zip --name "Imported handbook"
ae-cli kb +import-status --request-id <requestId>
ae-cli kb +add --name engineering-handbook --scope company --files '["./docs/guide.md","https://example.com/page"]'
ae-cli kb +list-sources --name engineering-handbook --scope company
ae-cli kb +rm-source --name engineering-handbook --scope company --id <source-id>
# 兼容旧命令：无法取得来源 ID 时仍可使用精确展示名
ae-cli kb +rm-source --name engineering-handbook --scope company --display-name kb-1780046712-guide.md
ae-cli kb +schema --name engineering-handbook --scope company --model <model-ref>
ae-cli kb +compile --name engineering-handbook --scope company --model <model-ref>
ae-cli kb +status --name engineering-handbook --scope company
ae-cli kb +status --name engineering-handbook --scope company --run-id <compile-run-id>
ae-cli kb +ask -q "如何配置沙盒？"
# 仅提交，后续轮询：
ae-cli kb +ask -q "另一个问题" --no-wait
ae-cli kb +ask-status --execution-id <id>
```

`kb +list-sources` 返回稳定的来源 `id`。请把精确的 `id` 复制到 `kb +rm-source`，不要根据文件名或 URL 猜测。`--display-name` 仅用于无法取得 ID 时的旧版兼容。

按名称管理知识库的命令都支持可选 `--scope personal|company`；省略时保留 personal 到 company 的旧查找顺序。Schema 与 Compile 优先使用 `ae-cli agent +list-models` 返回的模型记录 `id`；历史 `modelId` 和 `modelId::scope` 仍兼容，`displayName` 不是稳定引用。

配套 Host 支持后，可用 `kb +schema --content-language ko` 指定知识库内容语言。添加 `--rewrite-language` 可在保留现有规则的基础上改写语言。用 `kb +compile --content-language ko` 可在编译前核对工作准则的语言。

`kb +import` 接受最大 50 MB 的编译后 Markdown ZIP，根目录必须包含 `index.md`，页面放在 `wiki/**/*.md`。命令立即返回 `{requestId, status: "queued"}`；通过 `ae-cli kb +import-status --request-id <requestId>` 查询 `queued`、`running`、`succeeded` 或 `failed`。导入成功后可执行列表、Index/Wiki、grep/read、Ask 和删除；个人只读快照不支持来源、Schema、用量、编译、成员/设置、所有权转移和公司发布。

外部 Agent 可以使用不依赖服务端 LLM 的确定性检索：

```bash
ae-cli kb +list
ae-cli kb +index --sources '[{"scope":"company","name":"engineering-handbook"}]'
ae-cli kb +grep -q "沙盒配置" --sources '[{"scope":"company","name":"engineering-handbook"}]' --paths '["wiki/sandbox.md"]'
ae-cli kb +read --source '{"scope":"company","name":"engineering-handbook"}' --path "wiki/sandbox.md" --limit 2000 --expand block
```

## Agent 与系统管理

`agent` 域管理当前用户可见的 Agent 资源：

```bash
ae-cli agent +list-agents
ae-cli agent +list-models
ae-cli agent +list-mcps
ae-cli agent +list-skills
ae-cli automation list
ae-cli agent +list-attachments
ae-cli agent approval-type list
ae-cli agent approval-request list --status pending
ae-cli agent approval-task list --status pending
ae-cli agent approval-effect list --status manual_required
```

通用审批命令使用 Agent 应用 `/agent` base path 下的版本化 CLI-token REST。提交类型专属的 snake_case payload 前，先用 `approval-type get` 获取契约。Effect 人工重试属于 `high-risk-write`，必须提供可审计理由并显式传入 `--yes`。写命令的 `--dry-run` 仅在本地预览请求，不验证服务端权限、实时状态或未来条件流转。

`system` 域调用管理接口 `/api/admin/**` 和版本化渠道接口 `/api/cli/channel/v1/**`，要求当前用户拥有 `root` 或 `agent_admin` 角色：

```bash
ae-cli system +list-members --status enabled
ae-cli system +list-sandboxes
ae-cli system +get-sandbox-config
ae-cli system +get-usage-summary --days 30 --refresh true
ae-cli system +export-usage --start-date 2026-07-01 --end-date 2026-07-31 --group-by user --output ./system-usage.csv
ae-cli system +list-quota-rules
ae-cli system +list-channels
ae-cli system channel routing get --endpoint-id <endpoint-id>
ae-cli --dry-run system +bind-feishu-users --channel-id <channel-id> --endpoint-id <endpoint-id> --bindings @bindings.json
ae-cli system +list-sandbox-tools
```

system 域现有 71 条命令，覆盖成员、沙箱、共享沙箱工具、模型与价格、用量下钻与 CSV 导出、成本控制、配额和渠道。渠道管理覆盖九类渠道、Endpoint 路由、WhatsApp Web 扫码关联，以及 1-100 人飞书批量绑定的逐项结果与公共/逐人默认 Agent 分配。CSV 导出必须显式指定本地路径，采用流式写入，不覆盖已有文件，失败时清理不完整文件。

最终权限、公司隔离和资源归属始终由服务端校验。“没有对应 CLI 命令”不是安全边界：拥有 Bash/网络能力的 Agent 仍可直接构造 HTTP 请求。遇到权限错误时不要重试或绕过，不要调用明确排除的其他系统成员删除或底层沙箱编排接口；所有管理员写操作都应先 dry-run 并取得用户明确确认。Skill、dry-run 和 CLI 确认提示只是防误操作措施，不能替代服务端鉴权；`--yes` 会跳过该提示。

## Agent Skills

### 用自己的 Agent 查数和建页

登录目标 AE 环境，在客户端安装 `ae-analysis` 和 `ae-page-builder` 两个 Skill。只问数字时不会建页。明确要求建页后，Agent 会返回浏览器可打开的地址。要改已有卡片，可以从浏览器复制所选位置。直接询问公开信息时，Agent 会在当前客户端立即查询。如已有材料足以作答，只有补查外部资料时才在当前客户端询问一次。Agent 自行拟定同一话题的检索词，并引用实际读到的正文。操作示例见[建页流程](skills/ae-page-builder/SKILL.md)。

此版本的公开检索按任务执行。部署支持该协议的 AE 宿主及对应 CLI 包后，在客户端执行 `ae-cli update --host <AE_HOST>`，同步 CLI 和配套的 `ae-analysis` 4.2.69、`ae-page-builder` 2.0.10。固定了旧 CLI 的脚本需同步改用父任务和子查询编号。遇到版本不匹配时暂停该任务。回退时一起恢复上一版宿主、CLI 和两份 Skill。

npm 包内包含与公开仓库一致的 `skills/` 目录：

| Skill | 范围 |
|---|---|
| `ae-capability` | Capability 发现和通用调用 |
| `ae-analysis`、`ae-analysis-global` | 分析、受众、元数据、治理及多集群工作流 |
| `ae-metadata` | 基于 Capability Gateway 的元数据数据表操作 |
| `ae-engage` | 运营操作和工作流指南 |
| `ae-dataops` | 数仓、任务流、IDE、数据集成和运维 |
| `ae-community` | 社区分析和报告 |
| `ae-data-integration` | 本地 CSV/JSON/Excel 数据的检查、映射、转换、上传和可复用交接 |
| `ae-kb`、`ae-kb-discovery` | 知识库生命周期、问答、确定性检索及只读知识库发现 |
| `ae-agent`、`ae-system`、`ae-team` | Agent 资源与用户记忆（含 `memory +write-context`）、系统管理和 TeamRun 工作流 |
| `ae-generate-tracking-plan`、`ae-generate-tracking-code` | 埋点方案和埋点代码生成 |
| `ae-data-integration-helper` | SDK 和 LogBus2 集成指南 |

重新安装全部公开 Skills：

```bash
ae-cli install
```

## 开发

```bash
git clone https://github.com/ThinkingAIAgenticEngine/ae-cli.git
cd ae-cli
npm install
npm run build
node dist/index.js --help
```

开发时直接从源码运行：

```bash
npm run dev -- --help
```

核心目录：

```text
src/
├── core/          # 认证、配置、客户端、兼容性和版本同步
├── framework/     # 命令注册、生命周期、输出和错误
└── commands/      # 业务域和 CLI 工具
skills/            # 随 npm 包发布的 Agent Skills
self-check/        # 发布和文档一致性检查
test/, tests/      # 命令、契约和回归测试
```

常用验证命令：

```bash
npm run build
npm test
npm run qa-changed
npm run self-check
npm run check:release
npm run verify:experiment-tools
npm run verify:readme
npm run verify:auth-credentials
npm run verify:update-check
npm run verify:version-sync
npm run verify:install
```

## 更新日志

- [English changelog](./CHANGELOG.md)
- [中文更新日志](./CHANGELOG.zh-CN.md)

## 许可证

MIT


### 通过 A2A 调用 Agent

先登录目标部署，再用 `ae-cli agent a2a +card --url <A2A-link>` 查看可用空间和模型；调用 `agent a2a +send` 时可指定 `--space-id <id>` 和 `--model <id>`。用 `agent a2a +get` 查询结果，`list`、`cancel` 和 `delete-context` 管理任务及会话。CLI 自动使用当前用户的授权。详见 [A2A 命令参考](skills/ae-agent/references/a2a.md)。

### 工作空间视图与页面文件

`ae-cli workspace view validate --ui @view.json` 在本地校验 A2UI v3，不依赖工作空间或网络。明确同意公开引用文件后，可通过 `workspace page publish-reference` 发布指向现有页面 ID 的实时引用；通过 `workspace page export-snapshot` 导出冻结的原始 JSON，不修改页面。详见 `skills/ae-page-builder/references/pages-and-datasources.md`。

可在空间门户中直接告诉 Agent 从授权数据源更新已保存页面或按计划定时刷新。单次取数核验使用 `workspace page read-evidence`，多源绑定、解绑和刷新使用 `workspace page datasource-bind|datasource-unbind|datasource-run`，单页或门户定时刷新使用 `workspace page schedule-get|schedule-set` 与 `workspace portal schedule-get|schedule-set`；数据源契约、共享授权和平台时区说明见[页面与数据源指南](skills/ae-page-builder/references/pages-and-datasources.md)。

用 `workspace asset list` 查找空间内的 CSV 或 Excel 文件，用 `workspace asset upload --file <路径>` 上传原文件。分析样本时请注明覆盖范围，不能据此推断全量结果。如果文件大小或处理上限影响全量分析，建议先通过数据接入流程正式导入，再查询完整数据。

通过 `workspace page data` 只读查询当前数据；使用 `workspace meta list|get|upsert` 管理动态表结构，使用 `workspace record list|create|update|act|export-confirmed`（显式传入 `--scene-id` 与 `--table-name`）执行记录状态流转或导出已确认业务结果。

空间所有者和管理员（以及个人空间所有者）可用 `workspace secret set|list|delete` 管理脚本密钥。设置时从标准输入读取密钥值。
