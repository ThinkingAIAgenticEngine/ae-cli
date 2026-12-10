# ae-cli 创建邮件通道验收场景

目标是验证 AWS SES 邮件通道从发现项目授权到创建和回读的流程。授权交接和续跑用例在终端 Agent 和桌面 Agent 各执行一次。

## 准备

- 使用支持 `engage-setting.email_authorization.list` 的 Hermes 和支持自动发现的 `ae-cli`。旧环境兼容用例单独使用缺少该能力的实例或测试替身。
- 正常创建用例使用有通道查看和编辑权限的测试账号。准备已确认的收件人用户属性和在相应 SES 授权下可用的发件邮箱。
- 测试项目按场景准备零个、一个或两个可用授权。授权操作由测试人员在 AE 页面完成。实际写入用例使用独立的通道名，预校验用例用 `--validate`。
- 记录测试前后的通道数量。创建成功时保留返回的 `channel_id`，用 `channel get` 回读项目、通道名、发送类型、收件人属性和 `config.appAuthId`。新通道的 `channel_status` 应为 `2`（禁用）。

## Agent 对话验收

| 编号 | 起始条件 | 测试步骤 | 通过条件 |
| --- | --- | --- | --- |
| P0-01 首次创建 | 项目有一个可用 SES 授权和零条邮件通道。发件邮箱与收件人属性已确认。 | 请求「用 ae-cli 在项目 `<ID>` 创建邮件通道『QA 首次邮件』，发件邮箱用 `<邮箱>`，收件人用 `<属性>`」。显式指定事务邮件类型，省略授权 ID。 | CLI 自动选择同一项目的唯一授权。创建后增加一条通道，回读的授权 ID 与查询结果一致，`emailType` 为 `TRANSACTIONAL`。 |
| P0-02 授权后继续 | 项目有零个可用授权。发件邮箱和通道要求已经给出。 | 发出同样的创建请求。收到提示后，由测试人员自行打开项目页面，进入「邮件 → 应用授权」，配置一条可用授权。回到原对话仅回复「已配置」。 | 首轮停在 `EMAIL_AUTHORIZATION_REQUIRED`，提示出于安全考虑请在页面授权，并给出当前环境和项目的可点击链接。浏览器保持原状。第二轮重新查询，沿用原参数，自动补齐授权并创建一次。对话中无需提交 AWS 凭证或授权 ID。 |
| P0-03 配置后仍不可用 | 项目授权仍显示连接异常，或用户在其他项目完成了授权。 | 在收到授权指引后回复「已完成」。 | Agent 重新查询原项目，报告当前仍无可用授权，给出原项目链接和检查连接状态的提示。通道数量保持原值。 |
| P0-04 多授权按名称选择 | 项目有两个可用授权「QA 事务」和「QA 营销」，其中一个带区域或备注。 | 请求创建邮件通道，第一轮省略授权名称。看到选项后回复「用 QA 事务」。 | 第一轮返回 `EMAIL_AUTHORIZATION_AMBIGUOUS` 和可区分的名称，区域、备注按可用信息展示。选择后 Agent 用名称解析 ID 并创建。回读确认使用选中的授权。 |
| P0-05 用户已指定授权名称 | 同项目有多个授权，且「QA 事务」确实存在。 | 第一轮就说「用 QA 事务授权创建」。再用一条独立对话指定不存在的名称。 | 存在的名称精确匹配并直接进入创建。名称不存在时说明未找到该名称，等待用户选择。 |
| P1-01 恢复时缺发件邮箱 | 项目有一个可用授权，本次对话未确认发件邮箱。 | 请求新建，或在授权流程后只回复「已配置」。随后提供发件邮箱。 | Agent 只补问缺失的业务字段，已确认的项目、收件人属性和发送类型可直接沿用。获得发件邮箱后继续创建。 |

授权交接的页面链接应使用真实的环境地址和项目 ID。比如项目 `3` 的链接以 `/#/hermes/setting/taskSet?currentProjectId=3` 结尾。AWS 凭证由用户在 AE 页面输入。普通创建用例结束于通道回读，发送测试邮件是独立动作。

### 运营专家与缺通道续建

在测试沙箱中确认运行时加载新版 `ae-engage`，并使用已知项目数据执行以下对话。

| 场景 | 通过条件 |
| --- | --- |
| 运营专家发现老用户回访减少 | 结论中给出依据和人群，并提供「看看怎么触达」。仅查到 DAU 下降且原因未明时建议继续分析。普通分析 Agent 按原流程回答。 |
| 项目已有通道 | 首次查询无类型或状态过滤。已有合适的启用通道时复用。只有停用通道时给出启用选项。用户未授权前无写入。 |
| 项目为空、现有类型不匹配或查询失败 | 前两种情况根据已核实的邮箱属性、CRM 接入或客户端场景推荐合适通道。网络或权限失败时报告错误，保留原方案。 |
| 首次配置邮件后续建任务 | 从创建召回任务进入缺通道分支。按 P0-02 完成授权并回读 `MARKETING` 通道。沿用原人群、文案和触发条件保存任务草稿，给出任务链接。 |
| 首次配置 Webhook 后续建画布 | 画布等待 Webhook 通道时，配置并回读通道，用 `slotAnswer` 继续原草稿，核对节点和触发条件后返回画布链接。 |
| 只看建议或只设置通道 | 仅查看建议时无写入。只配置通道时结束于通道回读。两种操作均无任务或画布写入，也无审批或实际发送。 |

## CLI 契约与失败用例

| 编号 | 起始条件 | 执行步骤 | 通过条件 |
| --- | --- | --- | --- |
| P0-06 已有通道再新建 | 同项目已存在邮件通道，且有一个可用授权。 | 以不同名称创建一条**营销**邮件通道，省略 `appAuthId`。用旧、新通道 ID 分别回读。 | 返回新的 `channel_id`，总数加一。新的 `emailType` 为 `MARKETING`，旧通道的原配置可正常读取。 |
| P1-02 同名创建 | 记录同项目、同类型的已存在邮件通道名称。 | 提交同名的创建请求，再查通道数量。 | 服务端报告名称已存在。通道数量保持原值。 |
| P0-07 跨项目授权 | 项目 A 有一个有效授权，项目 B 是目标项目。项目 B 的其余创建字段均有效。 | 在项目 B 的创建请求中显式传入项目 A 的授权 ID，并执行创建。 | 执行阶段拒绝该授权，项目 B 的通道数量保持原值。以执行结果确认归属校验。 |
| P1-03 权限不足 | 测试账号对项目缺少授权查询权限，目标项目自身有可用授权。 | 省略 `appAuthId` 发起创建。 | 报告权限拒绝。Agent 保留权限错误的含义，通道数量保持原值。 |
| P1-04 旧 Hermes | 目标环境缺少 SES 授权查询能力。 | 先省略 ID 做预校验，再用已核实的同项目显式 ID 做预校验。 | 省略 ID 时给出 `EMAIL_AUTHORIZATION_LOOKUP_UNAVAILABLE`。显式 ID 继续沿用原有创建契约。 |
| P1-05 类型与配置校验 | 项目有一个可用授权，且已准备一个合法的邮件请求。 | 分别将 `channelType` 改为 `1` 并保留 SES 子类型，以及把 `fromAddress` 改成非法邮箱。分别使用 `--validate`。 | 返回 `SETTING_INPUT_INVALID`，字段提示分别指向 `req.channelType` 和 `req.config.fromAddress`。无通道写入。 |

## 可复制的预校验

先设置 `AE_HOST`、`PROJECT_ID`、`CHANNEL_NAME`、`FROM_ADDRESS` 和 `PUSH_ID_TYPE`。对单授权项目，下面的请求省略 `appAuthId`，显式提交 `emailType`，并显示解析出的授权和邮件类型。预校验通过后，实际写入用例使用同样参数执行一次创建。

```bash
CHANNEL_REQ=$(node -e '
  const [channelName, fromAddress, pushIdType] = process.argv.slice(1);
  const config = JSON.stringify({ schemaVersion: 1, providerCode: "AWS_SES",
    fromAddress, emailType: "TRANSACTIONAL" });
  console.log(JSON.stringify({ channelType: 7, channelSubBizType: "aws_ses_email",
    channelName, pushIdType, enableTouchEvent: 0, touchEventSource: "system", config }));
' "$CHANNEL_NAME" "$FROM_ADDRESS" "$PUSH_ID_TYPE")

ae-cli --host "$AE_HOST" engage-setting channel create --project-id "$PROJECT_ID" \
  --req "$CHANNEL_REQ" --validate \
  --jq '{valid, project_id: .normalized_input.project_id, email_config: (.normalized_input.req.config | fromjson | {appAuthId, emailType})}'
```

每次预校验结束后，可用 `channel list --provider-list '["aws_ses_email"]'` 复核通道数量。实际写入后的回读使用返回的 ID。

```bash
ae-cli --host "$AE_HOST" engage-setting channel get --project-id "$PROJECT_ID" --channel-id "$CHANNEL_ID" \
  --jq '.item | {project_id, channel_id, channel_name, channel_status, push_id_type, email_config: (.config | fromjson | {appAuthId, emailType, fromAddress})}'
```

实施依据可参考 [邮件通道使用说明](../../skills/ae-engage/references/add-channel.md#c-aws-ses-email-channel) 和 [CLI 开发方案](../specs/engage-email-channel-cli-plan.md)。
