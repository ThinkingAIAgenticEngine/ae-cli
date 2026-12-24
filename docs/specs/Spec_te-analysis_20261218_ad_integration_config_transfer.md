---
id: Spec_te-analysis_20261218_ad_integration_config_transfer
title: ae-cli 三方集成方案导入导出
modules: [te-analysis]
created: 2026-12-18
status: verified-local
---

# ae-cli 三方集成方案导入导出

## 目标与范围

在 [三方集成命令](Spec_te-analysis_20261216_ad_integration_cli.md) 所属的 `analysis ad-integration` 下新增 `export` 和 `import`。用户通过已有 `list` 找到源项目的方案 ID，导出全部或指定方案，再在目标项目预检查和整批新增。CLI 与页面双向兼容，导出时对模板授权字段脱敏，不迁移实际 OAuth Token 和调度任务身份。

服务端契约见 `ta-common-service/docs/specs/ta-web/Spec_ta-web_20261218_ad_integration_config_transfer.md` 的「期望行为」。本 Spec 定义命令行为及验收条件，保留现有列表、详情、拉取和执行查询契约。

## 命令与 Gateway

单个方案沿用列表的 `id`，批量选择使用 `ids`。CLI 参数分别为 `--id` 和 `--ids`。三方集成的服务端、前端和 CLI 应同步更新或回滚。使用开发版参数的脚本也需同步更新，尤其要核对导出范围。

```bash
ae-cli analysis ad-integration list --project-id 101
ae-cli analysis ad-integration export --project-id 101 --output-file all.json
ae-cli analysis ad-integration export --project-id 101 --ids '["17","42"]' --output-file selected.json
ae-cli analysis ad-integration import --project-id 202 --input-file selected.json --dry-run
ae-cli analysis ad-integration import --project-id 202 --input-file selected.json
```

| 命令 | Capability | Gateway 输入 | 权限及风险 |
| --- | --- | --- | --- |
| `export` | `analysis.ad_integration.export` | `project_id`、可选 `ids` | `analysis:read`、查看、`read` |
| `import` | `analysis.ad_integration.import` | `project_id`、`input_file_id` | `analysis:write`、编辑、`write` |

使用现有 CLI token 和 analysis Gateway。两个命令均要求 `--project-id`。本地文件路径只用于读写，不进入业务参数。导入的 `--dry-run` 使用 Gateway 预检查，和正式导入一样需要编辑权限，不与 `--validate` 混用。业务处理同步完成，无需 `--wait`、任务轮询或新的确认开关。

### 导出

1. 使用列表返回的 `id`。省略 `--ids` 代表项目内全部有效方案，包含迁移中及关闭的方案，排除已删除或模板不存在的方案。显式空数组不能降级为全量。
2. `--ids` 为非空 JSON 数组。将合法 ID 无损规范为正的有符号 64 位十进制字符串，按规范值检测重复。拒绝不安全的数值、非正数和越界值。大整数必须加引号。
3. `--output-file` 必填，使用新的 `.json` 路径，不覆盖已有文件。服务端同步生成文件，保证 UTF-8 JSON、v1、非空 `configs`、方案数与摘要一致及最大 10 MiB。CLI 校验 `total`、`run_id`、`artifact_id`、`run_status=SUCCEEDED`、`artifact_status=COMPLETED` 后下载。
4. 直接复用 `downloadAnalysisArtifact`，以 `0600` 权限保存原始字节。沿用公共下载方法的防覆盖、原子落盘和失败或中断清理逻辑。CLI 不读取、解析或校验下载文件内容。`stdout` 返回摘要，不打印配置正文。
5. 导出失败时，`PLAN_NOT_AVAILABLE` 在 `meta.ids` 列出全部不可用 ID，`CONFIG_EXPORT_PARSE_ERROR` 在 `meta.id` 标明首个解析异常的 ID。ID 均为十进制字符串，两类错误都不会进入下载。

成功业务数据示例

```json
{
  "total": 2,
  "output_path": "/tmp/selected.json",
  "bytes": 2048,
  "run_id": "run_example",
  "artifact_id": "artifact_example",
  "run_status": "SUCCEEDED",
  "artifact_status": "COMPLETED"
}
```

不可用的指定 ID 通过 `PLAN_NOT_AVAILABLE` 一次返回 `ids`。源配置解析异常通过 `CONFIG_EXPORT_PARSE_ERROR` 返回首个失败的 `id`。这两种情况都不生成本地文件。无可导出方案或超过大小限制时说明原因。

### 文件编辑与导入

- `--input-file` 必填，只接受可读的非空普通文件，最大 10 MiB（10,485,760 字节）。检查 UTF-8、`version: 1` 和非空 `configs` 数组。按原始字节上传，避免重新序列化引入精度变化或丢失重复键。业务校验和逐项错误汇总交给服务端。
- 文件中的 `configs[i].authorization` 是唯一授权编辑位置。可保留 `"***"`、空字符串或在本地替换。由目标模板过滤多余字段，不回填缺失字段。无需在 `source` 维护第二份。OAuth 方案导出移除 `extra_params.redirect_url`，导入时非空保留、为空重建。实际 OAuth Token 不迁移。
- 使用 `uploadInputFileBytes` 上传到目标项目，用途为 `analysis.ad_integration.json`。取得 `input_file_id` 后调用 import。预检查也会上传临时文件，不创建方案、不占用新增锁、不写入 Token。
- 仅导出支持选择 ID。导入整个文件，不覆盖已有方案。空名自动生成，重名按文件顺序追加序号并为后缀预留 80 字符内的空间。重复提交将再次新增，仍受额度和 Callback 唯一性限制。
- 正式导入在锁内重新检查业务约束。所有方案默认关闭，不触发拉取。提示用户在启用前核对凭据并按需完成 OAuth。结果不确定时先查询 `list`，禁止自动重复提交可能已成功的导入。

## 返回与错误

使用现有 CLI envelope。正式导入的 `data` 按文件顺序返回，`id` 可供现有 `detail --id` 使用。

```json
{
  "total": 1,
  "items": [
    {
      "id": "201",
      "original_display_name": "广告消耗",
      "display_name": "广告消耗(1)",
      "config_disabled": true,
      "requires_oauth": true
    }
  ]
}
```

预检查返回同样的预计业务摘要，省略每项 `id`。不以回显 `input_file_id` 代替预检查结果。正式导入时实际名称可能因目标项目变化而调整。成功与预检查均只输出允许的摘要字段。

Gateway 业务失败时，CLI 保留 `error.type`、`error.code`、`error.message` 及顶层 `meta`，`error.hint` 为可选字段。批量校验失败时，预检查返回 HTTP 400（`validation`），正式执行返回 HTTP 422（`api`）。两者均通过 `error.code=IMPORT_VALIDATION_FAILED` 识别，`meta.total` 为方案数，`meta.error_count` 为错误条数，`meta.errors` 保存逐条明细。以下为预检查失败示例。

```json
{
  "ok": false,
  "error": {
    "type": "validation",
    "code": "IMPORT_VALIDATION_FAILED",
    "message": "Found 2 validation error(s). No plans were imported."
  },
  "meta": {
    "total": 2,
    "error_count": 2,
    "errors": [
      {
        "index": 0,
        "display_name": "广告消耗",
        "code": "INVALID_CONFIG_FILE",
        "field": "fixed_hour",
        "message": "fixed_hour must be a string, but got a number."
      },
      {
        "index": 1,
        "display_name": "归因回调",
        "code": "CALLBACK_CONFIG_DUPLICATE",
        "message": "A callback plan already exists for this platform and interface."
      }
    ]
  }
}
```

- `index` 从 0 开始，项目或文件级错误可无下标。单次返回所有可预判问题，执行阶段失败立即终止并整批回滚。失败使用非零退出码。
- 预检查和正式导入均保留明细中的可选 `field`。同一方案可以有多条格式错误，按 `index` 和 `field` 定位，例如 `configs[0]` 中的 `authorization.app_id`。
- 命令帮助、错误和提示使用英文。成功 JSON 输出到 `stdout`，失败 JSON 和告警输出到 `stderr`。两处均禁止输出配置正文、授权值和带原文的解析错误。非授权业务数据原样保留，文件需按敏感材料处理。

## 实现范围

| 位置 | 变更 |
| --- | --- |
| `src/commands/te-analysis/ad-integration/` | 在 `export.ts`、`import.ts` 定义命令。`index.ts` 注册，`shared.ts` 提供项目参数及导入文件校验。沿用 TypeScript、ESM 和 `createAnalysisCapabilityCommand` |
| 公共运行时 | 复用既有上传、预检查、下载及错误输出。保持 `capability-api.ts`、`runner.ts`、`analysis-async-artifact.ts` 不变。结构化明细由后端按业务生成，CLI 透传 `meta` |
| `skills/ae-ad-integration/` | 同步 `SKILL.md`、`references/command_index.md`、`references/export.md`、`references/import.md`，说明授权编辑、预检查和不可安全重试的情形 |
| `scripts/verify-te-analysis-tools.mjs` 及 `tests/` | 注册校验及命令、Skill 契约测试 |

## 验收

- 全量、指定 ID、超长整型字符串、空数组、重复、越界、不可用 ID 和模板过滤的结果与 Web 一致。
- 导入覆盖恰为 10 MiB、超限 1 字节、非法版本和空数组。导出覆盖响应摘要与指定数量不符、原样下载、已有文件、下载中断、权限及无残留。检查终端不输出凭据。
- 验证上传用途、项目隔离和 403。预检查后目标项目改变时正式导入重新计算。两条路径均在顶层 `meta` 保留全部校验错误和调用标识。检查导出失败时的 `meta.ids` 和 `meta.id`。
- 分别捕获 `stdout` 和 `stderr`，验证成功 JSON 和失败 JSON 的输出位置。失败时检查非零退出码，并覆盖有无 `error.hint` 两种情况。
- 使用 Web 导出文件预检查并导入，使用 CLI 导出文件在页面导入。核对默认关闭、实际名称、新 ID 和再次提交的新增语义。
- 回归原有五条命令、下载和错误处理。实现后执行以下检查。

```bash
npm run build
npm test
node --import tsx --test tests/analysis-ad-integration-command.test.ts tests/analysis-agent-skill-contract.test.ts
node --import tsx --test tests/analysis-wait-cancellation.test.ts
node --import tsx scripts/verify-te-analysis-tools.mjs
node --import tsx scripts/generate-analysis-skill-index.mts --check
node self-check/release-gate.mjs
```

## 本地验证记录

2026-12-18 已通过 TypeScript 类型检查、构建、`npm test`、命令注册检查、Skill 索引检查和 6 项发布检查。命令与 Skill 测试通过 21 项，共享下载与取消测试通过 6 项。测试使用本地文件和模拟 Gateway，覆盖失败 JSON 的 `stderr` 输出和 `meta` 明细、预检查、403、导入 10 MiB 边界、原样下载、中断清理及文件权限。真实项目迁移和页面互导待联调。
