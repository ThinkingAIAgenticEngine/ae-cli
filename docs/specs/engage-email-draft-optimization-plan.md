# 邮件任务与画布草稿优化方案

基于 2026 年 11 月 27 日项目 7 和项目 1 的终端 Claude Code 实跑。目标是让 Agent 从分析结果直接生成可校验的邮件任务或画布草稿，在保存前发现内容错误，并在更新画布前确认目标身份。 [实跑用例与记录](../engage/email-analytics-to-operation-test-scenarios.md)

## 实跑暴露的问题

| 现象 | 核对结论 | 优先级 |
| --- | --- | --- |
| 事务邮件任务的 `build-save-guide` 未给出可用的内容 schema | `TaskChannelContentSchemaService` 的参数解析分支缺少 AWS SES 邮件。邮件处理器已经定义了 `subject` 和 `body`，并在通道详情中补齐。 | P1 |
| 同一份召回任务请求预校验通过，保存返回 `-1008` | 回看终端记录已确认两次请求一致，内层邮件内容均无法解析为 JSON 数组。Gateway 预校验覆盖外层请求、触发时间和实验分组规则，邮件内容解析在保存业务校验中执行。 | P0 指引，P1 服务端 |
| Claude Code 首次把邮件画布节点保存为 `message_push` | Skill 缺少专用 `email_push` 的说明。现场查询和实际回读均确认当前 Gateway 支持该节点。 | P0 |
| 编辑画布时 Agent 无法从预览确认目标 | 带完整拓扑、`flowName` 和 `flowUuid` 的更新请求可用。`selected_mode=structured` 表示构建方式，预览当前未返回保存意图和目标 UUID。 | P0 指引，P1 服务端 |

## P0 · 更新现有 `ae-engage` Skill

1. 在 `build-task-save-guide.md` 和 `save-task.md` 补充一个完整的营销邮件草稿示例。先按指南构造业务字段，在宿主语言中分别序列化 `body.config`、邮件条目数组和外层 `req`。保留生成后的同一份请求，用 `build-save-guide` 的 `draft` 模式检查内容，再用于 `task save --validate` 和保存。失败时读取 `data.result.valid`、`errors[].path` 和 `errors[].rule`，按返回的字段修正请求。
2. 在 `flow-node-config-schema.md`、`save-flow.md` 和 Skill 的邮件运营入口补齐 `email_push`。先读取节点 schema，核实同项目已启用的邮件通道，再用实际配置调用 `node-config validate`。示例覆盖事件进入、24 小时行为分支、邮件节点和退出节点。按 `flow get` 回读专用节点类型、通道绑定和分支。
3. 补一个编辑原画布的完整例子。`flow get` 读出原名称、UUID 和拓扑，修改目标节点后用 `flowUuid`、`flowName`、`nodes`、`edges` 构建。沿用 `build → preview → commit → get`，从最后一次预览取得版本和令牌，保存后核对原画布身份和草稿状态。对旧响应，用已核实的原 UUID 和构建请求确认目标。遇到 `need_input` 时先检查是否误入新建向导。
4. 保留通道「发送测试」的独立示例。AWS SES 营销和事务通道试发默认只传主题和纯文本正文，HTML 配置与退订占位符为可选项。任务和画布的营销内容示例遵循各自的退订规则。 [任务指引](../../skills/ae-engage/references/build-task-save-guide.md) · [画布指引](../../skills/ae-engage/references/save-flow.md) · [通道试发](../../skills/ae-engage/references/channel-test-send.md)

以下代码演示现有 `--req` 契约中的邮件内容序列化。

```js
const emailItems = [
  { key: 'subject', type: 'STRING', value: 'Welcome back' },
  {
    key: 'body',
    type: 'TEXT',
    config: JSON.stringify({ editor: 'html', version: 1 }),
    value: '<p>Welcome back.</p><a href="{{unsubscribe_url}}">Unsubscribe</a>',
  },
]
const content = JSON.stringify(emailItems)
```

将 `content` 放入 `channelConfig.groupContentList[].contentList[].content`，再序列化完整任务对象。实验分组、语言、受众和触发字段由本次 `build-save-guide` 决定。

## P1 · 完善 Hermes 契约

### 1. 补齐 AWS SES 任务内容 schema

在 `TaskChannelContentSchemaService` 中按实际通道子类型识别 AWS SES，复用 `EmailChannelHandler` 的邮件参数定义。沿用现有项目归属和通道类型校验。指南复用已有 `channelContentSchema` 的字段，给出必需的 `subject`（`STRING`）、`body`（`TEXT`）、可直接采用的内容条目及序列化示例。按通道发送类型提供事务纯文本示例和营销 HTML 示例。历史通道的发送类型使用 Hermes 当前的默认口径。 [Schema 解析](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/service/operation/operationtask/TaskChannelContentSchemaService.java:54) · [邮件参数定义](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/service/operation/channel/handler/EmailChannelHandler.java:410)

### 2. 让任务预校验发现内层内容错误

把邮件内容的 JSON 数组解析及条目校验提取为可在两个入口复用的只读逻辑。对已提交邮件内容的 AWS SES 请求，预校验定位到 `req.channelConfig.groupContentList[i].contentList[j].content`，报出可操作的字段路径和 `invalid_json` 规则。分别接入预校验和实际保存的响应映射，保存沿用 `data.result.valid`、错误路径及 `-1008`。以预校验和保存收到完全相同的合法及非法输入做回归。项目设置和实际投递条件仍在对应业务阶段校验。 [Gateway 校验与保存](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/cli/business/engage/task/application/TaskMcpMigrationCapabilityService.java:65) · [现有内容校验](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/service/operation/operationtask/TaskSaveValidationService.java:275)

### 3. 让画布预览说明保存意图

建议在现有 `data.result.preview` 中新增 `save_mode` 和按模式出现的目标字段。由 Hermes 已保存的规范化草稿请求生成，保证与 `commit` 使用的目标一致。`selected_mode` 继续表示构建方式。

| `preview.save_mode` | 含义 | 预览身份字段 |
| --- | --- | --- |
| `create_draft` | 创建新画布草稿 | 无 |
| `update_draft` | 更新指定的已有草稿 | `target_flow_uuid` |
| `create_version` | 基于已有画布创建新版本 | `parent_flow_uuid` |

Agent 在更新场景校验目标 UUID 与原始请求一致。回归覆盖新建、更新、从已有画布创建版本，以及预览版本过期和令牌不一致。项目归属、角色权限及并发检查继续由现有 Gateway 和领域服务执行。 [预览构造](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/service/operation/flow/draft/FlowDraftPreviewService.java:24) · [草稿提交](/Users/ethanshen/Desktop/front-apollo/ae-common/hermes/web/src/main/java/cn/thinkingdata/hermes/web/service/operation/flow/draft/FlowDraftAuthoringService.java:722)

## 验收与发布顺序

| 验收 | 通过条件 |
| --- | --- |
| T01 营销召回 | 项目 7 复用固定窗口的受众口径。指南提供正确邮件内容形态，合法 HTML 草稿一次保存并回读。用同一份损坏的内层 JSON 验证预校验提前失败，保存入口保留结构化错误。正文退订 URL 为空时按草稿阶段验收。 |
| T02 事务任务 | 使用同项目启用的事务通道。指南直接给出内容 schema 和示例，Agent 可据此保存并回读，无需为内容 schema 额外查询通道。 |
| F01/F02 邮件画布 | 首次构建使用 `email_push`。更新预览回显原 UUID，保存后回读草稿状态、邮件节点和行为分支，使用同一名称复查仅有一份画布。 |
| C02/C03/N01 边界 | 纯文本通道试发成功通过预校验。多授权、非法发件人、停用通道及跨项目通道保留各自的失败语义。预校验和草稿验收对 SES 调用次数为零。实际投递单独使用有权的测试项目、可用的退订设置和已授权测试邮箱。 |
| 数据与兼容性 | 在项目 1 准备已知有数据的 `order → buy` 样本，再验收漏斗口径。分别运行旧 CLI 对新 Hermes、新 Skill 对仍受支持的旧 Hermes。保留原命令、参数及 Skill reference 路径，明确记录尚未实测的组合。 |

先交付 P0 指引与契约回归，同步已安装的 `ae-engage` 后用新开的 Claude Code 会话检查实际加载版本。P1 在 Hermes 测试环境验证后发布，客户端通过现有命令读取新增字段。CLI 回归核对原请求映射、错误和新增字段的透传。合并前运行 `npm run build`、`npm test`、`npm run verify:engage-capability` 和 `npm run check:release`。Hermes 用 JDK 17 运行 `TaskChannelContentSchemaServiceTest`、`TaskSaveGuideServiceTest`、`TaskSaveValidationServiceTest`、`FlowDraftPreviewServiceTest`、`FlowDraftAuthoringServiceTest` 及对应 Gateway 接口回归。 [兼容性规范](../compatibility-policy.md)
