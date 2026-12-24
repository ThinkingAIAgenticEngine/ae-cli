---
id: Spec_te-dataops_20261218_datasource_tables_database
require_id: defect_datasource-tables-database_1797570141175
title: 数据源列表命令按来源需要传入库名
modules: [te-dataops, ae-dataops-skill]
created: 2026-12-18
updated: 2026-12-18
related_documents: [docs/compatibility-policy.md, skills/ae-dataops/references/dataops-integration.md]
---

# 数据源列表命令按来源需要传入库名

## 背景

[缺陷 7216296667](https://project.feishu.cn/63feb831cd72cd056c981665/issue/detail/7216296667) 对应回归项 M03。AppsFlyer 通过表列表接口返回应用。CLI 在请求前强制校验库名，导致 Web 和 MCP 能查到的应用在 CLI 中无法直接查询。

## 目标

让 `dataops_integration +list_datasource_tables` 支持无库名查询，并保留原有带库名调用。

## 范围

仅调整 6.0 的列表命令、帮助、ae-dataops 使用说明和回归测试。保持取列命令、公共请求层和服务端不变。

## 期望行为

- `--spaceCode` 和 `--datasourceId` 保持必填。省略 `--database` 或传空字符串时，GET 请求均不携带该字段，由 Gaia 根据数据源判断是否允许。
- 非空库名、目录和环境按原值传递。缺少必需的库名时保留服务端错误，禁止填占位值或自动重试。

## 波及

沿用原命令、路由、鉴权和输出格式。MySQL 仍应提供真实库名。M04 的服务端空字符串行为单独跟踪。该命令只读，无写入、状态转换或并发控制变更。

## 测试用例与验证

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 修复前复现 | failed | ta1-60 上 6.0.69 和已安装的 6.1.50 省略库名或传空串均报 `Missing required flag: --database`，退出 1。 |
| 参数校验与旧调用 | passed | `npx tsx tests/dataops-integration.test.ts` 修复前 24 通过、3 个新用例失败，修复后 27 个全部通过。实测 `--dry-run` 省略空值，保留非空库名、目录和环境。 |
| 构建及回归 | passed | `npm run build`、`npm test`、`npm run verify:dataops-flow-params`、`npm run verify:dataops-entity-lifecycle`、`npm run verify:skill-reference-files` 和 `npm run check:release` 均通过。 |

## 端到端测试

2026-12-18 在 ta1-60 的 `af_ingestion_e2e` 空间使用 DEV 数据源。对照原版 6.0.69、已安装的 6.1.50 和基于 `f35fce57` 的本地修复版。执行 `node dist/index.js dataops_integration +list_datasource_tables --spaceCode af_ingestion_e2e --datasourceId <ID> --env DEV --host <测试地址>`。

- 方案 #51 的 AppsFlyer 数据源，修复版省略库名、传空字符串或保留旧参数 `--database appsflyer` 均退出 0。三次各返回 85 个不同的应用，按 `tableId`、`tableName` 和 `extra.name` 排序后的摘要与同期 HTTP、MCP 及旧版带参结果一致。
- 方案 #161 的 MySQL 数据源，指定 `--database ta`，三个客户端与同期 HTTP、MCP 均返回相同的 408 项。修复版省略库名或传空串时，Gaia 返回 `-1000`，CLI 退出 1。空串不会作为查询参数发送。
- 分别省略空间和数据源 ID，CLI 均在本地返回对应的缺参错误，退出 1。`+get_table_structure` 省略库名仍被本地拒绝。

## 准出结论

6.0 本地修复和当前 ta1-60 只读联调通过。沿用 ae-dataops 的入口和职责，使用说明升至 2.4.1。尚未验证旧版 Gaia 与修复版客户端组合，未发布客户端。
