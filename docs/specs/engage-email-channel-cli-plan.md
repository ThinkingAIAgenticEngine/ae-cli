# AE CLI 邮件通道开发计划

CLI 已实现，待带凭证的 Hermes 联调。开发分支为 `feature/engage-email-channle-cli`，基线为 `te-cli` 的 `release/6.1`（`c7adae2b`）。范围为运营设置中基于已有 AWS SES 授权的邮件通道管理与试发。通道管理和试发按各自的验收条件交付。

## 当前状态

- Hermes 的 `feature/engage-email-capability-service` 工作树已接入创建与编辑的邮件配置校验。创建校验 `channelType` 与 `channelSubBizType` 的组合。编辑依据已保存的通道类型校验配置，并检查资源归属。Hermes 侧实现另见 [参数校验方案](hermes-email-channel-gateway-validation.md)。
- 本地 Hermes `http://127.0.0.1:8999` 的健康检查返回 `200`。本次探测的 Gateway 请求未携带 CLI 凭证，返回 `403`。带凭证的 `inspect`、正反例参数校验、项目内读写和真实试发列入实施验收。
- 已按锁文件安装 CLI 测试依赖。构建、`npm test`、Engage 定向回归和发布检查通过。用构建后的 CLI 检查本地 Gateway 时，CLI 报告缺少绑定 `http://127.0.0.1:8999` 的凭证。
- 现有 `engage-setting channel` 命令已经转发对应的 Gateway 请求。CLI 的主要工作是补充帮助和 Skill、校验跨仓请求契约，并为试发提供符合 Hermes 行为的指引。 [现有命令注册](../../src/commands/te-engage/engage-setting/index.ts) · [命令收录规则](../capability-command-admission.md)

## 命令契约

| 操作 | CLI 入口 | 邮件通道的用法 |
| --- | --- | --- |
| 查找 | `engage-setting channel list` | `--provider-list '["aws_ses_email"]'`，从 `data.items[]` 获取真实 ID。状态筛选 `1` 为启用，`2` 为禁用。 |
| 查看 | `engage-setting channel get` | 返回 `data.item`。检查 `channel_type=7`、`channel_sub_biz_type=aws_ses_email` 和已保存的配置。`config` 是 JSON 字符串，解析后读取 `appAuthId`、`emailType` 与正文参数。 |
| 创建 | `engage-setting channel create` | `--req` 保留原 DTO。传 `channelType: 7`、`channelSubBizType: "aws_ses_email"`、真实的 `pushIdType`、`enableTouchEvent` 和字符串形式的 `config`。返回 `data.item.channel_id`。 |
| 编辑 | `engage-setting channel update-config` | 按当前通道读取配置和漏斗状态。`--config` 提供替换后的邮件配置 JSON 字符串。只改名称时省略 `--config`，并传入当前的 `--enable-touch-event` 值。 |
| 启停和清理 | `engage-setting channel update-status`、`channel delete` | 启停使用 `--status 1` 或 `--status 2`。删除使用已有的禁用状态与高风险确认流程。 |
| 试发 | `engage-setting channel test-send` | `--push-id` 传已授权的测试邮箱，`--content-list` 直接传 `subject`（`STRING`）与 `body`（`TEXT`）条目。营销邮件正文使用 HTML，并添加退订链接。 |

邮件配置使用 `schemaVersion: 1`、`providerCode: "AWS_SES"`、`appAuthId` 与 `fromAddress`。创建时必须显式提交 `emailType`，取值为 `MARKETING` 或 `TRANSACTIONAL`。`senderName`、`replyToAddress` 可选。SES 凭证继续由 Hermes 管理，CLI 仅引用当前项目的授权 ID。收件人属性从项目元数据确认，触达漏斗使用 Hermes 的系统事件。

缺少可用 SES 授权时，终端和桌面 Agent 将目标项目的通道设置链接发给用户，请用户自行打开「邮件 → 应用授权」。AWS 凭证由用户在页面表单填写。CLI 收到缺少 `appAuthId` 的邮件创建请求时，在结构化校验错误中提供相同的项目链接。若 CLI 无法查询授权，说明授权尚未核实，并保留已确认的项目和收件人属性。

## 开发顺序与文件

### 1. 交付邮件通道管理

1. 用现有 CLI 对本地 Hermes 执行 `capability inspect` 和 `channel create --validate`。固定一组有效配置、一组类型冲突和一组字段错误作为契约样例，再验证邮件列表、详情和配置编辑预校验。
2. 在 `src/commands/te-engage/engage-setting/channel/` 的 `create.ts`、`list.ts`、`update-config.ts` 更新英文 flag 说明。修正文档中启停状态的表述。复用现有 helper、命令、参数和输出。CLI 一次性提示缺少的 SES 配置字段，字段值校验仍由 Hermes 负责。
3. 在 `skills/ae-engage/SKILL.md` 增加邮件通道路由，递增 Skill 版本。更新 `references/add-channel.md`、`channel-list.md`、`channel-detail.md`、`channel-update-config.md`。保留 Webhook、Client 示例与已发布 reference 路径。
4. 在 `test/engage/engage-capability-command.test.mjs` 复用请求捕获测试。断言 `provider_list`、`req` 的内外命名、两层 JSON 类型、`enable_touch_event: 0`、生产和直连路由，以及 Gateway 的错误码和字段路径能够被 CLI 保留。更新 `engage-skill-capability.test.mjs` 核对邮件使用入口与参考文件。

### 2. 交付邮件通道试发

Hermes Gateway 当前调用 `MessagePushService.sendTest()`。事务邮件可用该路径联调纯文本。营销邮件走要求 HTML 退订链接的内容校验。运营设置页面的邮件通道试发调用 `sendTestDebug()`，支持纯文本，并展示实际失败原因。这两条路径的行为差异由 Hermes 决定。 [页面试发实现](/Users/ethanshen/Desktop/front-apollo/ae-common/ta-multiverse/apps/hermes/src/pages/setting/channel/miniapp/components/list-item/index.tsx:570)

营销邮件试发前，确认当前项目的「邮件设置」已保存正文退订页面 URL，并在 HTML 正文的链接 `href` 中使用 `{{unsubscribe_url}}`。CLI 在帮助和缺少退订链接的结构化错误中提供这两步。命令继续使用现有 Gateway 请求、`push_succeeded` 输出和 Hermes 内容校验。试发命令日志应遮盖收件人和正文。使用测试项目的已授权邮箱验证实际发送，模拟用例单独断言 SES 发送调用次数为零。

首版使用运营设置中已有的 SES 授权。若后续要在 CLI 中完成授权发现，再由 Hermes 提供项目内授权列表和发件身份查询，优先通过通用 Capability 命令调用。 [兼容性规范](../compatibility-policy.md)

## 本地联调

安装项目依赖，使用当前 `feature/engage-email-channle-cli` 的构建产物。为本机服务准备其认可的测试项目 CLI token，通过现有 host 绑定或 `--cli-token-file` 传入。`AE_CLI_CAPABILITY_GATEWAY_DOMAIN_ENGAGE_SETTING` 设为空字符串时，当前进程直连 Hermes 的 `/api/cli/v1/...`。

以下示例假定 `AE_TEST_PROJECT_ID` 是测试项目 ID，`AE_TEST_CLI_TOKEN_FILE` 指向绑定本地 Hermes 的凭证文件。替换示例授权 ID、收件人属性和发件地址。

```bash
(
  export AE_CLI_CAPABILITY_GATEWAY_DOMAIN_ENGAGE_SETTING=''
  cli=(node dist/index.js --host http://127.0.0.1:8999 --cli-token-file "$AE_TEST_CLI_TOKEN_FILE" --no-update-check)

  "${cli[@]}" capability inspect engage-setting.channel.create --project-id "$AE_TEST_PROJECT_ID"
  "${cli[@]}" engage-setting channel list --project-id "$AE_TEST_PROJECT_ID" --provider-list '["aws_ses_email"]'
  "${cli[@]}" engage-setting channel create --project-id "$AE_TEST_PROJECT_ID" --validate \
    --req '{"channelType":7,"channelSubBizType":"aws_ses_email","channelName":"Email validation","pushIdType":"user:email","enableTouchEvent":0,"touchEventSource":"system","config":"{\"schemaVersion\":1,\"providerCode\":\"AWS_SES\",\"appAuthId\":\"EXAMPLE_AUTH_ID\",\"fromAddress\":\"sender@example.com\",\"emailType\":\"TRANSACTIONAL\"}"}'
)
```

正例预期 `data.valid=true`。将类型改为 `1` 并保留邮件子类型，预期 `SETTING_INPUT_INVALID` 指向 `req.channelType`。另用非法发件地址验证 `req.config.fromAddress`。成功的预校验只证明配置形态和字段通过，项目授权、发件身份和实际发送分别由执行与联调用例确认。

## 验收与上线

| 验收项 | 通过条件 |
| --- | --- |
| 请求和错误 | `project_id` 等外层参数使用 snake_case，创建 `req` 和 `config` 内保持已有 camelCase。错误输出保留 Gateway 的结构化错误码和字段。 |
| 有效请求 | 测试项目能查到邮件通道，创建后回读 `channel_id`，编辑后回读发件人配置，启停状态准确。创建和编辑的预校验对业务数据零写入。 |
| 拒绝路径 | 拒绝类型冲突、非法配置、跨项目编辑和无权限调用。执行阶段验证 SES 授权归属。 |
| 旧调用 | 已发布 CLI 可调用新的 Hermes，保留旧 Webhook、Client、状态值和 JSON 输出。当前 CLI 对受支持的旧 Hermes 复测原有调用，并报告相同邮件非法输入的校验差异。 |
| 试发 | 事务邮件使用纯文本正文。营销邮件试发前确认项目已保存正文退订页面 URL，并提示用户添加 HTML 退订链接。发送结果和收件箱观察分别记录。 |

在 CLI 开发分支运行 `npm run build`、`npm test`、`npm run verify:engage-capability`、`npm run check:release`。先确认目标环境已部署 Hermes 邮件通道校验，再发布 CLI 帮助和 `ae-engage` Skill 更新。真实创建、编辑、启停和发送使用有明确授权的测试资源。

本地回归使用 Gateway 替身验证了原有 Webhook 和 Client 创建请求，以及邮件通道的查询、校验、编辑和事务试发请求。`ae-engage` 升至 `1.0.3`，沿用既有 Skill 入口和职责。已发布 CLI 对新 Hermes、当前 CLI 对旧 Hermes 的环境验证仍待执行。

后续修复将 `ae-engage` 升至 `1.0.4`，在现有创建参考中补充授权选择、收件人属性核对和交互回退。CLI 帮助及授权歧义提示明确指向 `req.config.appAuthId`。现有命令、请求结构和 Skill 入口继续适用。
