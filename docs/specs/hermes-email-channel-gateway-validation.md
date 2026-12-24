# Hermes 邮件通道 Gateway 参数校验方案

待评审。实施位置为 `ae-common/hermes` 的 `web` 模块。方案以 Hermes `origin/release/6.1` 的 `f8f2073940` 为源码核对基线。实施分支需包含该版本的邮件通道实现。

## 目标与范围

让运营人员和 Agent 调用 `ae-cli engage-setting channel create --validate` 时，能在提交前发现 AWS SES 邮件通道的类型组合错误或配置字段错误。编辑通道配置也复用同一套邮件字段校验。CLI 使用已有命令和 Gateway 请求格式，实施顺序为先创建、再编辑。

## 现有调用链

| 操作 | Hermes Gateway 入口 | 当前行为 |
| --- | --- | --- |
| `engage-setting.channel.create` | `SettingMcpMigrationCapabilityService.validateFields()` | 预校验检查 `req` 为对象。执行时转换为 `ChannelNewDTO`，用外层 `project_id` 设置项目，再调用 `ChannelMcpService.addChannel()`。 |
| `engage-setting.channel.update-config` | `ChannelCapabilityService.validateUpdateConfig()` | 预校验处理外层字段。执行时读取通道，构建 `ChannelEditDTO` 并调用 `ChannelManageService.modify()`。 |
| 邮件配置解析 | `EmailChannelHandler.parseSenderConfig()` | 解析 `ChannelEmailConfigDTO` 并校验字段。`checkConfig()` 随后校验 SES 应用授权的归属和类型。 |

Gateway 类位于 `web/src/main/java/cn/thinkingdata/hermes/web/cli/business/engage/setting/`，邮件处理器位于 `web/src/main/java/cn/thinkingdata/hermes/web/service/operation/channel/handler/`。CLI 已通过通用 Capability 客户端调用 `/validate`。 [CLI 创建入口](../../src/commands/te-engage/engage-setting/channel/create.ts) · [Gateway 客户端](../../src/core/capability-api.ts)

## 实现设计

### 1. 提取邮件配置校验

把 `EmailChannelHandler.parseSenderConfig()` 中的解析和字段检查提取到 `web/service/operation/channel/email/` 下的 `EmailChannelConfigValidator`。继续使用现有 `ChannelEmailConfigDTO` 和 JSON 解析口径。校验器返回解析后的 DTO，失败时提供固定字段路径和英文修正提示。Gateway 将错误转换为结构化失败，`EmailChannelHandler` 将同一错误映射回既有的领域错误，供页面和发送链路继续使用。

| 字段 | 校验口径 |
| --- | --- |
| `config` | 外层为字符串，字符串内容可解析为邮件配置 JSON 对象。 |
| `schemaVersion` | 解析后的值为 `1`。 |
| `providerCode` | 为 `AWS_SES`。 |
| `appAuthId` | 非空。授权存在性、项目归属及提供方类型由执行阶段继续校验。 |
| `fromAddress` | 使用 Hermes 现有邮箱格式规则。 |
| `emailType` | 必填，仅接受 `MARKETING` 或 `TRANSACTIONAL`。 |
| `senderName` | 可选。`String.length()` 最大为 80，禁止 CR 和 LF。 |
| `replyToAddress` | 可选。非空白值按现有邮箱格式校验。 |

校验器只解析和检查字段。授权查询、SES 发件身份确认、连接状态检查和保存由各自的现有业务入口负责。错误只返回字段路径与规则，原始 JSON 和字段值留在调用端。

### 2. 接入创建通道

在 `validateFields()` 保留已有 `req` 对象检查。`req.channelType` 对应 `EMAIL`（`7`），或 `req.channelSubBizType` 对应 `AWS_SES_EMAIL`（`aws_ses_email`）时进入邮件分支，要求两者同时匹配。识别类型时沿用 `ChannelNewDTO` 的转换口径，覆盖现有可转换的值。其他通道继续走现有 DTO 和校验路径。

类型匹配后用共享校验器检查 `req.config`。沿用 `SETTING_INPUT_INVALID`，例如 `req.channelSubBizType must be aws_ses_email when req.channelType is 7.` 或 `req.config.fromAddress must be a valid email address.`。`execute()` 已先调用同一套校验，校验通过后继续用外层 `project_id` 构造请求并交给领域服务。创建和编辑沿用 `engage:write` scope、`opsEditChannel` 权限及 `write` 风险等级。

### 3. 接入编辑通道配置

在 `validateUpdateConfig()` 完成外层校验后，仅在提交非空配置时读取现有通道。先确认通道属于 `project_id`，再使用保存的通道子类型决定是否进行邮件校验。邮件配置失败使用相同错误码，字段路径为 `config.<field>`。缺失通道和跨项目通道沿用项目内资源校验的对外错误语义。

省略、传 `null` 或传空白 `config` 时延续原来的局部更新语义，允许只修改名称或漏斗。执行阶段完成外层校验后，使用已有的通道查询核对归属，并把查询结果传给与预校验共用的邮件配置检查。公开的 `normalized_input` 继续只返回参数。`ChannelManageService.modify()` 继续判断启停状态和写入条件。保留 `ChannelCapabilityCatalog` 的通用 schema，在字段描述中补充邮件约束。

## 回归与验收

| 覆盖位置 | 验收用例 |
| --- | --- |
| `SettingMcpMigrationCapabilityServiceTest` | 合法 SES 请求通过。分别只传邮件类型、只传邮件子类型、两者冲突时返回字段错误。用原 Webhook、Client 请求复测校验结果和执行映射。验证成功保留原请求结构，执行继续使用外层项目 ID。 |
| `EmailChannelHandlerTest` | 覆盖非法 JSON、错误配置版本、提供方、空授权 ID、邮箱、非法发送类型及发件人名称边界。省略 `emailType`、传 `null` 或传空字符串时拒绝请求。合法配置仍可携带扩展字段。领域入口仍返回已有业务错误。 |
| `ChannelCapabilityServiceTest` | 编辑使用保存的子类型。同项目邮件配置通过，错误字段、非字符串配置、跨项目和不存在通道被拒绝。局部更新和既有非邮件配置继续通过。校验阶段只读取需要的记录，参数校验失败时对 `modify()` 的调用次数为零。 |
| Gateway 与 CLI 联调 | 用真实校验处理器验证 `/validate` 和已有 `/dry-run` 路由。分别验证有效和无效输入，确认校验期间对创建、修改及发信方法的调用次数均为零。新 Hermes 接收已发布 CLI 的旧请求，正常输出仍可按原结构解析。 |

Hermes 使用 JDK 17 运行定向测试。现有 `ChannelCapabilityGatewayIntegrationTest` 使用 mock 处理器验证注册，涉及实际参数校验的用例须接入真实处理器或使用已部署的测试网关。

```bash
mvn -s settings.xml -pl web -am test \
  -Dtest=SettingMcpMigrationCapabilityServiceTest,ChannelCapabilityServiceTest,EmailChannelHandlerTest,ChannelCapabilityCatalogTest,ChannelCapabilityGatewayIntegrationTest \
  -Dsurefire.failIfNoSpecifiedTests=false
```

CLI 联调时使用有运营通道编辑权限的测试项目。以下为示例，替换项目 ID、授权 ID、发送属性和邮箱后运行。将 `channelType` 改为 `1` 并保留邮件子类型，可以复现类型不匹配。

```bash
ae-cli engage-setting channel create --project-id "$PROJECT_ID" --validate \
  --req '{"channelType":7,"channelSubBizType":"aws_ses_email","channelName":"Email validation","pushIdType":"user:email","enableTouchEvent":0,"touchEventSource":"system","config":"{\"schemaVersion\":1,\"providerCode\":\"AWS_SES\",\"appAuthId\":\"EXAMPLE_AUTH_ID\",\"fromAddress\":\"sender@example.com\",\"emailType\":\"MARKETING\"}"}'
```

上线顺序为 Hermes 校验和定向回归、测试环境 CLI 联调、更新已有 `ae-engage` 创建与编辑参考。兼容性验收记录需包含旧 CLI 对新 Hermes 的回归，以及旧 Hermes 仍返回原有校验结果的版本差异。 [CLI 与 Skill 兼容性规范](../compatibility-policy.md)
