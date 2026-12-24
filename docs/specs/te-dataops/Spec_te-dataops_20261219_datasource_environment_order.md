---
id: Spec_te-dataops_20261219_datasource_environment_order
require_id: defect_datasource-environment-order_1797613096169
title: 数据源双环境配置顺序说明
modules: [te-dataops, ae-dataops-skill]
created: 2026-12-19
updated: 2026-12-19
related_documents: [docs/compatibility-policy.md, skills/ae-dataops/SKILL.md, skills/ae-dataops/references/dataops-integration.md]
---

# 数据源双环境配置顺序说明

## 背景

回归项 D01 发现，CLI 帮助和 Skill 参考文档曾引导用户先填开发配置。Gaia 按数组位置依次绑定生产和开发实例，两端都能连通也可能绑定错误。

## 目标

让用户及 AI 在新增、编辑和读取详情时按相同顺序理解两个环境。

## 范围

更新 6.0 的三个命令说明及参数帮助、ae-dataops 入口与集成参考文档，补充契约测试。保留命令、参数大小写、必填性、风险级别、路由、输出和退出码。

## 期望行为

- `+add_datasource`、`+modify_datasource` 在 `--sharedConfig false` 时按 `[PROD, DEV]` 提交两份完整配置。共用时提交一份。仅改备注时省略两个连接参数。
- `+get_datasource_detail` 的脱敏详情按相同顺序解读。命令按输入原样传递数组，不猜测环境、不自动对调。

## 波及

所有数据源共用这一约定。旧脚本和历史绑定不变，使用者需要核对旧输入。Gaia 6.0 同步更正 MCP Tool、Skill 和数量错误提示。

## 测试用例与验证

| 场景 | 预期 | 结果 |
| --- | --- | --- |
| 命令与 Skill | 三条命令、两个写入参数、Skill 入口和参考文档顺序一致 | passed，解包确认 ae-dataops 2.4.2 与 dataops-integration 1.0.1 及三个命令的帮助 |
| 正向与边界 | 独立新增、编辑、共用单项、仅改备注、读详情保持请求格式和原始值 | passed，改动前后 6 组请求一致 |
| 兼容性 | 旧输入不重排，不新增客户端拒绝或重试。数量错误由 Gaia 处理 | passed，另核对仅修改开发、反向输入和单项独立配置，合计 9 组请求均与已安装 CLI 一致 |

不新增状态、持久化和并发逻辑，无需额外幂等与并发测试。

在仓库根目录执行以下检查。使用临时 HOME 隔离 CLI 的自动配置和 Skill 同步。

```sh
export HOME="$(mktemp -d)" AE_CLI_NO_UPDATE_CHECK=1
npx --no-install tsx tests/dataops-integration.test.ts
npm run build
npm test
npm run verify:dataops-flow-params
npm run verify:dataops-entity-lifecycle
npm run verify:skill-reference-files
npm run check:release
node self-check/scan.mjs --json
npm pack --ignore-scripts --pack-destination "$HOME" --json
git diff --check
```

- 修复前 29 项通过，命令帮助与 Skill 两项失败。修复后集成测试 31/31。构建、冒烟、工作流参数、实体生命周期、参考文件 5 项、发布检查 6 项及差异检查通过。
- `self-check` 全仓扫描返回 1，输出与修改前逐字相同。既有问题包括 ae-agent 命令引用文件不匹配、ae-agent 和 ae-community 文档缺失、未配置 typecheck，另有 2 条信息提示。没有 ae-dataops 告警。
- 首轮 CLI 验证触发本机 Skill 自动同步。恢复受影响的受管副本后，使用独立的临时 HOME 重跑，构建与测试结果一致。

## 端到端测试

- 本地通过。解包后运行 `node package/bin/ae-cli.js --no-update-check --dry-run dataops_integration` 下的新增、编辑和详情命令。用预装的 6.1.50 和本次 6.0.69 请求分别调用 Gaia 旧包 `893f9b6` 与本地新包，4 组各验证 9 种请求、7 次详情回读。新旧 CLI 均将生产配置放在调用方传入的位置。使用测试替身隔离权限、存储、字段校验与 Base RPC。
- 2026-12-19 下午，ta1-60 集成复测 `passed`。使用工作树 6.0.69 构建包，运行 `node dist/index.js dataops_integration` 下的 `+add_datasource`、`+modify_datasource`、`+get_datasource_detail` 和 `+list_datasource_tables`。在 `af_ingestion_e2e` 独立新增、只改开发、仅改备注、切换共用和直接新增共用共 5 项通过。仅改开发后，生产库仍为 3 张表，开发库从 1 张变为 2 张。CLI 及对应 Web 接口共 16 次查表与数据库登录账号匹配。见回归归档 `ta1-60-1219-d01-d07/D01.json`、`tool-contract.json` 和 `pages.json`。
- 独立配置传 0、1、3 项，新增和编辑共 6 种组合均退出 1，未产生写入。编辑返回 `-1008`。额外错误分类检查 `failed`，新增均返回 `-1000`，未显示环境顺序。见 `bounds.json`。专用数据源和临时库已清理。

## 准出结论

2026-12-19，Codex 完成 D01 本地及 ta1-60 验证。双环境顺序和实际绑定通过。尚未发布 CLI，保留全仓自检既有告警和上述异常提示问题。已经安装的旧版本及按旧说明生成的脚本不会自动修正。
