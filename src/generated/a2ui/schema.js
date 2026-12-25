import { isCompleteDaysPreset } from "./date-presets.js";
import { readingScope } from "./reading.js";
import { groupValue } from "./group-value.js";
import {
  getInteractiveFilterMaxOptions,
  getInteractiveViewMaxRows,
  getInteractiveViewMaxBytes,
} from "./limits.js";
import { linkedDateReports } from "./date-query.js";
import { validWorkflow } from "./workflow.js";
import { isAdvancedChart, validAdvancedChart } from "./advanced-analysis.js";
import { z } from "zod";
import { pdfEvidenceSchema } from "./pdf-evidence.js";

export const MAX_REPORT_FILTER_VALUE_LENGTH = 256;

const id = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
  .refine((v) => !["__proto__", "prototype", "constructor"].includes(v));
const label = z.string().trim().min(1).max(120);
const text = z.string().max(4000);
const barTone = z.enum(["negative", "warning", "positive", "neutral"]);
const scalar = z.union([text, z.number().finite(), z.boolean(), z.null()]);
const kvItem = z.object({ label, value: text }).strict();
const baseNode = { id, pendingData: z.literal(true).optional() };
const baseLeaf = { ...baseNode, failedData: z.literal(true).optional() };

export function isViewDate(value        )          {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isSafeHttpUrl(value        )          {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000) return false;
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
  } catch {
    return false;
  }
}

export const RANK_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RANK_WEEKS = 104;

function validRankWeeks(rows                                       , dateKey        ) {
  if (rows.length === 0) return true;
  const times = rows.map(({ values }) => Date.parse(String(values[dateKey])));
  const first = Math.min(...times);
  return times.every((time) => {
    const week = (time - first) / RANK_WEEK_MS;
    return Number.isInteger(week) && week < MAX_RANK_WEEKS;
  });
}
const formOptionString = z
  .string()
  .min(1)
  .max(4000)
  .refine((option) => !!option.trim(), "选项文本不能为空白。");
const formOptionObject = z
  .object({
    label,
    value: formOptionString,
  })
  .strict();


export function formOptionValue(option                 )         {
  return typeof option === "string" ? option : option.value;
}

export function formOptionLabel(option                 )         {
  return typeof option === "string" ? option : option.label;
}

const formIdentifier = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .refine(
    (value) => value !== "prototype" && !Object.hasOwn(Object.prototype, value),
    "标识符不能使用 prototype 或对象原型保留字。",
  );
const formField = z
  .object({
    key: formIdentifier,
    label,
    type: z.enum(["text", "textarea", "number", "date", "select"]),
    required: z.boolean().optional(),
    defaultValue: z.union([text, z.number().finite()]).optional(),
    options: z
      .union([z.array(formOptionString).min(1), z.array(formOptionObject).min(1)])
      .optional(),
    exclusiveMinimum: z.number().finite().optional(),
  })
  .strict()
  .superRefine((field, ctx) => {
    const { type, defaultValue, options, exclusiveMinimum } = field;
    const issue = (path          , message        ) =>
      ctx.addIssue({ code: "custom", path, message });
    if (type !== "number" && exclusiveMinimum !== undefined) {
      issue(["exclusiveMinimum"], "只有 number 类型字段才允许设置 exclusiveMinimum。");
    }
    if (type === "select") {
      if (!options) {
        issue(["options"], "select 类型字段必须提供非空的 options 选项数组。");
        return;
      }
      const values = options.map(formOptionValue);
      if (!unique(values)) {
        issue(["options"], "select 类型字段的 options 选项值不能重复。");
      }
      if (
        defaultValue !== undefined &&
        (typeof defaultValue !== "string" || !values.includes(defaultValue))
      ) {
        issue(["defaultValue"], "select 类型字段的 defaultValue 必须是 options 中存在的选项值。");
      }
      return;
    }
    if (options !== undefined) {
      issue(["options"], "只有 select 类型字段才允许设置 options。");
    }
    if (defaultValue === undefined) return;
    if (type === "number") {
      if (typeof defaultValue !== "number") {
        issue(["defaultValue"], "number 类型字段的 defaultValue 必须为有限数字。");
      } else if (exclusiveMinimum !== undefined && defaultValue <= exclusiveMinimum) {
        issue(
          ["defaultValue"],
          `number 字段的 defaultValue 必须大于 exclusiveMinimum（${exclusiveMinimum}）。`,
        );
      }
      return;
    }
    if (typeof defaultValue !== "string") {
      issue(["defaultValue"], `${type} 类型字段的 defaultValue 必须为字符串。`);
      return;
    }
    if (type === "date" && !isViewDate(defaultValue)) {
      issue(["defaultValue"], "date 类型字段的 defaultValue 必须为合法的 YYYY-MM-DD 日期。");
    }
  });
const recordForm = z
  .object({
    id,
    pendingData: z.never().optional(),
    failedData: z.never().optional(),
    title: label,
    sceneId: formIdentifier,
    tableName: formIdentifier,
    showRecentRecords: z.boolean().optional(),
    fields: z
      .array(formField)
      .min(1)
      .max(200)
      .refine(
        (fields) => unique(fields.map((field) => field.key)),
        "表单 fields 的字段 key 不能重复。",
      ),
  })
  .strict();

const column = z
  .object({
    key: id,
    label,
    type: z.enum(["string", "number", "boolean", "date"]),
    nullable: z.boolean(),
    additive: z.boolean().optional(),
    format: z.enum(["number", "percent"]).optional(),
  })
  .strict();

const horizontalBarDetails = z
  .object({
    thresholds: z
      .array(z.object({ value: z.number().finite().positive(), label, tone: barTone }).strict())
      .max(4)
      .optional(),
    defaultTone: barTone.optional(),
    toneColumn: id.optional(),
    projectedColumn: id.optional(),
    labelColumn: id.optional(),
    valueLabel: z
      .object({ column: id, label: label.optional(), unit: label.optional() })
      .strict()
      .optional(),
    missingLabel: label.optional(),
    description: label.optional(),
  })
  .strict();

const periodRollup = z
  .object({
    dateFilterId: id,
    groupBy: z.array(id).max(3),
    filterIds: z.array(id).max(5).optional(),
    match: z
      .object({
        column: id,
        value: text,
        exclude: z.literal(true).optional(),
        overrideFilterId: id.optional(),
        defaultOnlyColumns: z.array(id).max(8).optional(),
      })
      .strict()
      .optional(),
    recordCount: id.optional(),
    retainGroups: z.literal(true).optional(),
    label: z.object({ key: id, name: id, identifier: id }).strict().optional(),
    previousColumns: z.record(id, id).optional(),
    scaledColumns: z
      .array(z.object({ key: id, column: id, factor: z.number().positive().finite() }).strict())
      .max(8)
      .optional(),
    ratios: z
      .array(z.object({ key: id, numerator: id, denominator: id }).strict())
      .max(8)
      .optional(),
    order: z
      .object({ column: id, direction: z.enum(["asc", "desc"]) })
      .strict()
      .optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

const dataset = z
  .object({
    id,
    columns: z.array(column).min(1),
    periodRollup: periodRollup.optional(),
    rows: z
      .array(z.object({ rowId: id, values: z.record(z.string(), scalar) }).strict())
      .refine((rows) => rows.length <= getInteractiveViewMaxRows()),
  })
  .strict();

const baseMetric = z.discriminatedUnion("operation", [
  z.object({ id, label, operation: z.literal("countRows") }).strict(),
  z
    .object({
      id,
      label,
      operation: z.literal("sum"),
      column: id,
      format: z.enum(["number", "percent"]).optional(),
    })
    .strict(),
  z
    .object({
      id,
      label,
      operation: z.literal("ratioOfSums"),
      numerator: id,
      denominator: id,
      format: z.literal("percent").optional(),
    })
    .strict(),
  z
    .object({
      id,
      label,
      operation: z.literal("value"),
      column: id,
      group: z.record(id, z.union([label, z.number().finite(), z.boolean()])),
      format: z.enum(["number", "percent"]).optional(),
    })
    .strict(),
]);
const metricPresentation = {
  unit: label.optional(),
  comparison: baseMetric.optional(),
  polarity: z.enum(["higherIsBetter", "lowerIsBetter", "neutral"]).optional(),
  deltaFormat: z.enum(["percent", "pp", "none"]).optional(),
  sparkline: z.object({ date: id, column: id }).strict().optional(),
};
const metric = z.discriminatedUnion("operation", [
  baseMetric.options[0].extend(metricPresentation),
  baseMetric.options[1].extend(metricPresentation),
  baseMetric.options[2].extend(metricPresentation),
  baseMetric.options[3].extend(metricPresentation),
]);

const comparisonMetricFields = { id, label, unit: label.optional() };
const chartMetricComparison = z
  .object({
    options: z
      .array(
        z.discriminatedUnion("operation", [
          z
            .object({ ...comparisonMetricFields, operation: z.literal("value"), column: id })
            .strict(),
          z
            .object({
              ...comparisonMetricFields,
              operation: z.literal("ratio"),
              numerator: id,
              denominator: id,
            })
            .strict(),
        ]),
      )
      .min(2)
      .max(10),
    defaults: z.tuple([id, id]),
  })
  .strict();
const articleCardConfig = z
  .object({
    title: id,
    source: id,
    time: id,
    tags: z.array(z.object({ column: id, color: z.enum(["purple", "green"]) }).strict()).max(2),
    link: z.object({ column: id, label }).strict(),
  })
  .strict();


const markLine = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("value"),
      value: z.number().finite(),
      label: label.optional(),
      yAxis: z.enum(["left", "right"]).optional(),
      tone: barTone.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("category"),
      category: label,
      label: label.optional(),
      tone: barTone.optional(),
    })
    .strict(),
]);

export const reportComponentSchemas = {
  Text: z
    .object({
      ...baseLeaf,
      title: label.optional(),
      text,
      tone: z.enum(["neutral", "warning"]).optional(),
      snapshotVersion: z.number().int().positive().optional(),
      metricRefs: z
        .array(z.object({ blockId: id, metricId: id }).strict())
        .min(1)
        .max(20)
        .optional(),
      evidence: z
        .array(
          z.strictObject({
            sourceId: id,
            blockId: id.optional(),
            quotes: z
              .array(
                z
                  .string()
                  .min(1)
                  .max(4000)
                  .refine((text) => text.trim().length > 0),
              )
              .min(1)
              .max(15)
              .optional(),
          }),
        )
        .min(1)
        .max(15)
        .optional(),
    })
    .strict(),
  Metrics: z
    .object({
      ...baseLeaf,
      title: label.optional(),
      datasetId: id,
      items: z.array(metric).max(10),
      density: z.enum(["standard", "compact"]).optional(),
    })
    .strict(),
  Chart: z
    .object({
      ...baseLeaf,
      title: label,
      datasetId: id,
      chartType: z.enum([
        "line",
        "bar",
        "area",
        "combo",
        "dual-axis-combo",
        "target-bar",
        "horizontal-bar",
        "stacked-bar",
        "percent-stacked-bar",
        "donut",
        "treemap",
        "pareto",
        "dumbbell",
        "funnel",
        "retention",
        "heatmap",
        "calendar-heatmap",
        "scatter",
        "ranking",
        "rank-trend",
        "histogram",
        "boxplot",
        "waterfall",
        "path",
      ]),
      x: id,
      y: id.optional(),
      seriesField: id.optional(),
      selectionKey: id.optional(),
      bubbleSize: id.optional(),
      pointLabel: z.object({ column: id, show: z.boolean().optional() }).strict().optional(),
      pointColorBy: id.optional(),
      referenceLines: z
        .object({ x: z.number().finite().optional(), y: z.number().finite().optional() })
        .strict()
        .refine(({ x, y }) => x !== undefined || y !== undefined)
        .optional(),
      bounds: z
        .object({ lower: id, upper: id, q1: id.optional(), q3: id.optional() })
        .strict()
        .optional(),
      statusColumn: id.optional(),
      horizontalBarDetails: horizontalBarDetails.optional(),
      donutLabel: z
        .object({
          show: z.boolean().optional(),
          mode: z.enum(["auto", "outside", "list"]).optional(),
          content: z
            .array(z.enum(["category", "value", "percent"]))
            .min(1)
            .max(3)
            .refine((fields) => new Set(fields).size === fields.length)
            .optional(),
          showTotal: z.boolean().optional(),
        })
        .strict()
        .optional(),
      horizontalBarValueLabel: z
        .object({ column: id, unit: label.max(8).optional() })
        .strict()
        .optional(),
      cohortSize: id.optional(),
      definition: text.optional(),
      window: label.optional(),
      series: z.array(id).min(1),
      lineSeries: z.array(id).min(1).max(3).optional(),
      rangeBand: z.object({ lower: id, upper: id, label }).strict().optional(),
      axisUnits: z.tuple([label.max(8), label.max(8)]).optional(),
      rightSeries: z.array(id).min(1).max(3).optional(),
      comboTypes: z.record(id, z.enum(["line", "bar", "area"])).optional(),
      markLines: z.array(markLine).max(5).optional(),
      metricComparison: chartMetricComparison.optional(),
      role: z.enum(["primary", "supporting"]).optional(),
      unit: label.optional(),
      annotations: z
        .array(z.object({ rowId: id, series: id, label }).strict())
        .max(20)
        .optional(),
      link: z.object({ datasetId: id, column: id }).strict().optional(),
    })
    .strict(),
  Table: z
    .object({
      ...baseLeaf,
      title: label,
      datasetId: id,
      columns: z.array(id).min(1),
      presentation: z.enum(["comparison", "cards", "articles"]).optional(),
      cardConfig: articleCardConfig.optional(),
      columnLabels: z.record(id, label).optional(),
      columnSettings: z.literal(true).optional(),
      groupBy: id.optional(),
      shareColumns: z.array(id).min(1).optional(),
      badgeColumns: z.record(id, z.record(z.string(), barTone)).optional(),
      linkColumns: z
        .union([
          z.record(id, label),
          z.array(z.object({ column: id, labelColumn: id.optional() }).strict()).max(10),
        ])
        .optional(),
      detailOf: z
        .object({
          tableId: id,
          keys: z
            .array(z.object({ source: id, target: id }).strict())
            .min(1)
            .max(3),
        })
        .strict()
        .optional(),
      selection: z.enum(["none", "single", "multiple"]).default("none"),
      hideSelectionSummary: z.literal(true).optional(),
    })
    .strict(),
  Details: z
    .object({
      ...baseLeaf,
      title: label,
      itemLayout: z.literal("rows").optional(),
      items: z.array(kvItem).max(30),
    })
    .strict(),
  Timeline: z
    .object({
      ...baseLeaf,
      title: label,
      items: z
        .array(
          z
            .object({
              id,
              title: label,
              time: label,
              description: text.optional(),
              basis: z.enum(["actual", "planned"]),
            })
            .strict(),
        )
        .max(50),
    })
    .strict(),
  Links: z
    .object({
      ...baseLeaf,
      title: label,
      items: z
        .array(
          z
            .object({
              label,
              description: text.optional(),
              url: z.string().max(2000).refine(isSafeHttpUrl),
            })
            .strict(),
        )
        .max(20),
    })
    .strict(),
  Form: recordForm,
  Workflow: z
    .object({
      ...baseLeaf,
      title: label,
      nodes: z
        .array(
          z
            .object({
              id,
              title: label,
              kind: z.enum(["trigger", "condition", "wait", "action", "end"]),
              summary: z.string().max(300),
              details: z.array(kvItem).max(12),
            })
            .strict(),
        )
        .max(30),
      edges: z.array(z.object({ from: id, to: id, label: label.optional() }).strict()).max(60),
    })
    .strict(),
  Section: z
    .object({
      ...baseNode,
      title: label,
      hideTitle: z.boolean().optional(),
      layout: z.enum(["stack", "responsive-grid", "primary-secondary", "tabs"]),
    })
    .strict(),
};

export const reportNodeSchemas = {
  Form: reportComponentSchemas.Form.extend({ _type: z.literal("Form") }).strict(),
  Workflow: reportComponentSchemas.Workflow.extend({ _type: z.literal("Workflow") }).strict(),
  Details: reportComponentSchemas.Details.extend({ _type: z.literal("Details") }).strict(),
  Timeline: reportComponentSchemas.Timeline.extend({ _type: z.literal("Timeline") }).strict(),
  Links: reportComponentSchemas.Links.extend({ _type: z.literal("Links") }).strict(),
  Text: reportComponentSchemas.Text.extend({ _type: z.literal("Text") }).strict(),
  Metrics: reportComponentSchemas.Metrics.extend({ _type: z.literal("Metrics") }).strict(),
  Chart: reportComponentSchemas.Chart.extend({ _type: z.literal("Chart") }).strict(),
  Table: reportComponentSchemas.Table.extend({ _type: z.literal("Table") }).strict(),
};
const componentLeaf = z.discriminatedUnion("_type", [
  reportNodeSchemas.Text,
  reportNodeSchemas.Metrics,
  reportNodeSchemas.Chart,
  reportNodeSchemas.Table,
  reportNodeSchemas.Details,
  reportNodeSchemas.Timeline,
  reportNodeSchemas.Links,
  reportNodeSchemas.Workflow,
  reportNodeSchemas.Form,
]);
export const reportSectionNodeSchema = reportComponentSchemas.Section.extend({
  _type: z.literal("Section"),
  children: z.array(componentLeaf).min(1),
}).strict();
const componentNode = z.discriminatedUnion("_type", [
  ...componentLeaf.options,
  reportSectionNodeSchema,
]);

const relativeDateRangeDefault = z
  .object({
    preset: z.enum(["previousWeek", "last7CompleteDays", "last30CompleteDays"]),
    timeZone: z
      .string()
      .min(1)
      .max(64)
      .refine((timeZone) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone });
          return true;
        } catch {
          return false;
        }
      }),
  })
  .strict();
const viewDate = z.string().refine(isViewDate);
const dateRangeDefault = z.union([
  relativeDateRangeDefault,
  z
    .object({ preset: z.literal("fixed"), from: viewDate, to: viewDate })
    .strict()
    .refine(({ from, to }) => from <= to),
]);
const control = z.discriminatedUnion("kind", [
  z
    .object({
      id,
      kind: z.literal("dimension"),
      type: z.literal("select"),
      label,
      datasetId: id,
      options: z
        .array(z.object({ datasetId: id, label }).strict())
        .min(2)
        .max(10),
    })
    .strict(),
  z
    .object({
      id,
      kind: z.literal("filter"),
      type: z.enum(["select", "text", "dateRange", "numberRange"]),
      label,
      datasetId: id,
      column: id,
      additionalTargets: z
        .array(z.object({ datasetId: id, column: id }).strict())
        .min(1)
        .optional(),
      defaultDateRange: dateRangeDefault.optional(),
      requireDateRange: z.literal(true).optional(),
      queryOnApply: z
        .object({
          zoneOffset: z.union([z.number().int().min(-12).max(14), z.literal(99)]),
          totalDatasets: z.array(id).min(1).max(5).optional(),
          reports: z
            .array(
              z
                .object({
                  datasetId: id,
                  column: id,
                  scope: z.enum(["total", "detail"]),
                  window: z.literal("lastDay").optional(),
                  granularity: z.literal("hour").optional(),
                  previousColumns: z.record(id, id).optional(),
                })
                .strict(),
            )
            .min(1)
            .max(5)
            .optional(),
        })
        .strict()
        .optional(),
      reportTargets: z
        .array(
          z
            .object({
              datasetId: id,
              optionColumn: id.optional(),
              property: z
                .string()
                .max(120)
                .regex(/^(?:#vp@|#)?[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/),
            })
            .strict(),
        )
        .min(1)
        .max(5)
        .optional(),
      selectionMode: z.enum(["single", "multiple"]).optional(),
      tagSeparator: z.literal(",").optional(),
      presentation: z.enum(["auto", "inline", "dropdown", "segmented"]).optional(),
      excludeOption: label.optional(),
    })
    .strict(),
  z
    .object({
      id,
      kind: z.literal("parameter"),
      description: z.string().trim().min(1).max(500).optional(),
      type: z.enum(["text", "number", "select", "date"]),
      label,
      required: z.boolean().default(false),
      options: z.array(label).min(1).max(100).optional(),
      min: z.number().finite().optional(),
      max: z.number().finite().optional(),
      maxLength: z.number().int().min(1).max(4000).optional(),
    })
    .strict(),
]);

const action = z
  .object({
    id,
    type: z.enum(["prepareFollowUp", "prepareQuery"]),
    label,
    intent: z.string().trim().min(1).max(1000),
    tableId: id.optional(),
    parameterIds: z.array(id).max(10),
  })
  .strict();

export const interactiveReportWireSchema = z
  .object({
    schemaVersion: z.literal(3),
    kind: z.literal("interactive"),
    draft: z.literal(true).optional(),
    title: label,
    summary: z.string().max(1000).optional(),
    sources: z
      .array(
        z
          .object({
            kind: z.enum(["query", "user", "suggestion"]),
            id: id.optional(),
            title: label.optional(),
            queryId: label.optional(),
            reading: readingScope.optional(),
            readIssue: z.enum(["web_mismatch", "unconfirmed"]).optional(),
            snapshotVersion: z.number().int().positive().optional(),
            definition: z.string().trim().min(1).max(1000).optional(),
            datasetIds: z.array(id).min(1).max(30).optional(),
            pdf: z
              .object({
                artifactId: z.string().regex(/^[A-Za-z0-9_-]{1,191}$/),
                filename: z
                  .string()
                  .trim()
                  .min(1)
                  .max(255)
                  .refine((v) => /\.pdf$/i.test(v) && !/[\\/]/.test(v)),
                anchor: pdfEvidenceSchema,
              })
              .strict()
              .optional(),
            description: z
              .string()
              .trim()
              .min(1)
              .max(500)
              .refine((v) => !/(?:https?:\/\/|javascript:|data:|file:\/\/)/i.test(v)),
          })
          .strict(),
      )
      .min(1),
    datasets: z.array(dataset).default([]),
    controls: z.array(control).default([]),
    ui: z.array(componentNode).min(1),
    actions: z.array(action),
  })
  .strict();
const streamingWireSchema = interactiveReportWireSchema.extend({
  sources: z.array(interactiveReportWireSchema.shape.sources.element),
  ui: z
    .array(
      z.discriminatedUnion("_type", [
        ...componentLeaf.options,
        reportSectionNodeSchema.extend({ children: z.array(componentLeaf) }),
      ]),
    )
    .min(1),
});


























export function leafBlocks(view                 )              {
  return view.blocks.flatMap((node) => (node.type === "Section" ? node.children : [node]));
}

export function isAnalysisChart(type        )          {
  return (
    isAdvancedChart(type) || ["funnel", "retention", "heatmap", "scatter", "ranking"].includes(type)
  );
}

const unique = (values                              )          =>
  new Set(values).size === values.length;



const noopFail             = () => false;

function validAnalysisChart(
  node                                       ,
  data         ,
  warnings              ,
  fail             = noopFail,
)          {
  if (isAdvancedChart(node.chartType)) {
    if (!validAdvancedChart(node, data)) {
      return fail(
        "",
        "invalid_advanced_chart",
        `高级分析图（${node.chartType}）的列映射或行数据不满足结构约束（请检查 bounds、statusColumn、y 或序列取值）。`,
      );
    }
    return true;
  }
  if (node.bounds) {
    return fail(
      "bounds",
      "unsupported_analysis_option",
      `图表类型「${node.chartType}」不支持 bounds 配置。`,
    );
  }
  if (node.series.length !== 1) {
    return fail(
      "series",
      "invalid_series_count",
      `分析图「${node.chartType}」的 series 必须只包含 1 个指标列。`,
    );
  }
  if (node.annotations?.length) {
    return fail(
      "annotations",
      "unsupported_chart_annotations",
      `分析图「${node.chartType}」不支持 annotations 标注。`,
    );
  }
  const col = (key         ) => data.columns.find((c) => c.key === key);
  const key = node.series[0];
  if (
    node.chartType !== "funnel" &&
    node.chartType !== "retention" &&
    (node.definition || node.window)
  ) {
    return fail(
      node.definition ? "definition" : "window",
      "unsupported_analysis_option",
      `仅 funnel 或 retention 图表支持 definition / window 配置。`,
    );
  }
  if (node.chartType === "retention" && node.window) {
    return fail("window", "unsupported_analysis_option", "retention 图表不支持 window 字段。");
  }
  if (node.chartType === "scatter") {
    if (
      node.pointLabel?.column &&
      !["string", "date"].includes(col(node.pointLabel.column)?.type ?? "")
    ) {
      return fail(
        "pointLabel.column",
        "invalid_column_type",
        `散点图 pointLabel 引用的列「${node.pointLabel.column}」必须为 string 或 date 类型。`,
      );
    }
    if (node.pointColorBy && !["string", "date"].includes(col(node.pointColorBy)?.type ?? "")) {
      return fail(
        "pointColorBy",
        "invalid_column_type",
        `散点图 pointColorBy 引用的列「${node.pointColorBy}」必须为 string 或 date 类型。`,
      );
    }
    const size = node.bubbleSize;
    if (size) {
      const sizeCol = col(size);
      if (!sizeCol) {
        return fail(
          "bubbleSize",
          "missing_column",
          `散点图 bubbleSize 引用的列「${size}」在数据集中不存在。`,
        );
      }
      if (sizeCol.type !== "number" || sizeCol.format === "percent") {
        return fail(
          "bubbleSize",
          "invalid_column_type",
          `散点图 bubbleSize 列「${size}」必须为非百分比的 number 类型。`,
        );
      }
      if (data.rows.some((row) => Number(row.values[size]) < 0)) {
        return fail(
          "bubbleSize",
          "negative_bubble_size",
          `散点图 bubbleSize 列「${size}」的值不能为负数。`,
        );
      }
    }
    if (node.y || node.statusColumn || node.cohortSize || node.definition || node.window) {
      return fail(
        "",
        "unsupported_analysis_option",
        "散点图（scatter）不支持 y、statusColumn、cohortSize、definition 或 window。",
      );
    }
    return true;
  }
  if (node.chartType === "funnel" || node.chartType === "ranking") {
    if (node.y || node.statusColumn || node.cohortSize) {
      return fail(
        "",
        "unsupported_analysis_option",
        `图表「${node.chartType}」不支持 y、statusColumn 或 cohortSize。`,
      );
    }
    if (node.chartType === "funnel") {
      if (!node.definition?.trim() || !node.window) {
        return fail(
          !node.definition?.trim() ? "definition" : "window",
          "invalid_funnel_chart",
          "漏斗图（funnel）必须提供非空的 definition 和 window 说明。",
        );
      }
      if (col(key)?.format === "percent") {
        return fail(
          "series",
          "invalid_funnel_chart",
          `漏斗图（funnel）指标列「${key}」不能使用 format: "percent"，请提供整数计数。`,
        );
      }
      const values = data.rows.map((row) => row.values[key]);
      if (
        values.some((v) => v !== null && (typeof v !== "number" || v < 0 || !Number.isInteger(v)))
      ) {
        return fail(
          "series",
          "invalid_funnel_chart",
          `漏斗图（funnel）指标列「${key}」必须为非负整数或 null。`,
        );
      }
      const known = values.filter((v)              => typeof v === "number");
      if (known.some((v, i) => i > 0 && v > known[i - 1]))
        warnings?.add(`Funnel chart "${node.id}" has non-monotonic stage counts.`);
    }
    return true;
  }
  if (!node.y) {
    return fail("y", "missing_y_axis", `矩阵图「${node.chartType}」必须指定 y 轴列。`);
  }
  const yCol = col(node.y);
  if (!yCol) {
    return fail("y", "missing_column", `图表 y 轴引用的列「${node.y}」在数据集中不存在。`);
  }
  if (!["string", "date"].includes(yCol.type)) {
    return fail("y", "invalid_axis_type", `图表 y 轴列「${node.y}」必须为 string 或 date 类型。`);
  }
  if (data.rows.some((r) => r.values[node.y ] === null)) {
    return fail("y", "null_y_value", `图表 y 轴列「${node.y}」不能包含 null 值。`);
  }
  if (
    new Set(data.rows.map((r) => r.values[node.x])).size *
      new Set(data.rows.map((r) => r.values[node.y ])).size >
    1000
  ) {
    return fail(
      "",
      "matrix_grid_too_large",
      `矩阵图（${node.chartType}）的 (x, y) 网格单元总数不能超过 1000。`,
    );
  }
  if (!unique(data.rows.map((r) => JSON.stringify([r.values[node.x], r.values[node.y ]])))) {
    return fail(
      "",
      "duplicate_matrix_coordinate",
      `矩阵图（${node.chartType}）存在重复的 (${node.x}, ${node.y}) 坐标组合。`,
    );
  }
  if (node.chartType === "heatmap") {
    if (node.statusColumn || node.cohortSize || node.definition || node.window) {
      return fail(
        "",
        "unsupported_analysis_option",
        "热力图（heatmap）不支持 statusColumn、cohortSize、definition 或 window。",
      );
    }
    return true;
  }
  if (col(key)?.format !== "percent") {
    return fail(
      "series",
      "invalid_retention_chart",
      `留存图（retention）的指标列「${key}」必须声明 format: "percent"。`,
    );
  }
  if (col(node.statusColumn)?.type !== "string") {
    return fail(
      "statusColumn",
      "invalid_retention_chart",
      "留存图（retention）必须提供 string 类型的 statusColumn。",
    );
  }
  if (col(node.cohortSize)?.type !== "number") {
    return fail(
      "cohortSize",
      "invalid_retention_chart",
      "留存图（retention）必须提供 number 类型的 cohortSize。",
    );
  }
  if (!node.definition?.trim()) {
    return fail(
      "definition",
      "invalid_retention_chart",
      "留存图（retention）必须提供非空的 definition 说明。",
    );
  }
  const sizes = new Map                ();
  for (const row of data.rows) {
    const value = row.values[key],
      status = row.values[node.statusColumn ],
      size = row.values[node.cohortSize ];
    if (typeof size !== "number" || size < 0 || !Number.isInteger(size)) {
      return fail(
        "cohortSize",
        "invalid_retention_chart",
        `留存图 cohortSize 列「${node.cohortSize}」必须为非负整数。`,
      );
    }
    const cohort = String(row.values[node.x]);
    if (sizes.has(cohort) && sizes.get(cohort) !== size) {
      return fail(
        "cohortSize",
        "invalid_retention_chart",
        "留存图同一群组（x）的 cohortSize 必须保持一致。",
      );
    }
    sizes.set(cohort, size);
    if (status === "observed") {
      if (size === 0 || typeof value !== "number" || value < 0 || value > 1) {
        return fail(
          "series",
          "invalid_retention_chart",
          "留存图 observed 状态的样本数必须大于 0，且留存率必须在 [0, 1] 区间内。",
        );
      }
    } else if (
      !["pending", "no-cohort", "missing"].includes(String(status)) ||
      value !== null ||
      (status === "no-cohort") !== (size === 0)
    ) {
      return fail(
        "statusColumn",
        "invalid_retention_chart",
        "留存图非 observed 状态的指标值必须为 null，且 status 为 no-cohort 时 cohortSize 须为 0。",
      );
    }
  }
  return true;
}
export function splitReportTags(value         )           {
  if (typeof value !== "string") return [];
  return [
    ...new Set(
      value
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}



export function conflictingLocalFilterId(
  controls         ,
  bindings                                   ,
)                     {
  if (!bindings?.length || !Array.isArray(controls)) return;
  return bindings.find((b) =>
    controls.some((c) => c?.kind === "filter" && c.id === b.controlId && c.additionalTargets),
  )?.controlId;
}

export function localFilterTargets(control               ) {
  return [
    { datasetId: control.datasetId, column: control.column },
    ...(control.additionalTargets ?? []),
  ];
}

export function localFilterColumns(control               , datasetId        ) {
  return localFilterTargets(control)
    .filter((t) => t.datasetId === datasetId)
    .map((t) => t.column);
}

export function reportFilterSources(control               ) {
  const sources = localFilterTargets(control);
  for (const target of control.reportTargets ?? []) {
    if (target.optionColumn)
      sources.push({ datasetId: target.datasetId, column: target.optionColumn });
  }
  return sources;
}

export function collectFilterOptions(
  control               ,
  lookup                                     ,
) {
  const options = new Set        ();
  for (const { datasetId, column } of reportFilterSources(control)) {
    const data = lookup(datasetId);
    for (const row of data?.rows ?? []) {
      const value = row.values[column];
      if (control.tagSeparator) {
        for (const tag of splitReportTags(value))
          if (tag !== control.excludeOption) options.add(tag);
        continue;
      }
      if (
        typeof value === "string" &&
        value &&
        value !== control.excludeOption &&
        (!control.reportTargets || value.length <= MAX_REPORT_FILTER_VALUE_LENGTH)
      )
        options.add(value);
    }
  }
  return [...options];
}

const MARK_LINE_CHARTS = new Set([
  "line",
  "bar",
  "area",
  "horizontal-bar",
  "stacked-bar",
  "percent-stacked-bar",
  "ranking",
  "scatter",
]);
const CARTESIAN_COMBO_CHARTS = new Set(["line", "bar", "area"]);
const COMPOSITION_CHARTS = new Set(["stacked-bar", "percent-stacked-bar", "donut"]);
const NON_UNIQUE_X_CHARTS = new Set(["heatmap", "retention", "scatter", "path"]);
const SERIES_FIELD_CHARTS = new Set([
  "line",
  "bar",
  "area",
  "horizontal-bar",
  "stacked-bar",
  "percent-stacked-bar",
]);

function validChartBlock(
  node                                       ,
  data         ,
  columns                     ,
  datasets                      ,
  leaves             ,
  warnings              ,
  fail             = noopFail,
)          {
  const xCol = columns.get(node.x);
  if (!xCol) {
    return fail("x", "missing_column", `图表 x 轴引用的列「${node.x}」在数据集中不存在。`);
  }
  const allowedXTypes = node.chartType === "scatter" ? ["number"] : ["date", "string"];
  if (!allowedXTypes.includes(xCol.type)) {
    return fail(
      "x",
      "invalid_axis_type",
      node.chartType === "scatter"
        ? `散点图（scatter）的 x 轴列「${node.x}」必须为 number 类型。`
        : `图表「${node.chartType}」的 x 轴列「${node.x}」必须为 date 或 string 类型。`,
    );
  }
  if (!unique(node.series)) {
    return fail("series", "duplicate_series", "图表 series 列表中存在重复列名。");
  }
  for (const key of node.series) {
    const sCol = columns.get(key);
    if (!sCol) {
      return fail("series", "missing_column", `图表 series 引用的列「${key}」在数据集中不存在。`);
    }
    if (sCol.type !== "number") {
      return fail(
        "series",
        "invalid_series_type",
        `图表 series 引用的列「${key}」必须为 number 类型。`,
      );
    }
  }
  if (node.seriesField !== undefined) {
    if (!SERIES_FIELD_CHARTS.has(node.chartType)) {
      return fail(
        "seriesField",
        "unsupported_series_field",
        `图表类型「${node.chartType}」不支持 seriesField，仅支持 line、bar、area、horizontal-bar、stacked-bar、percent-stacked-bar。`,
      );
    }
    if (node.seriesField === node.x) {
      return fail(
        "seriesField",
        "series_field_conflicts_with_x",
        `seriesField「${node.seriesField}」不能与 x 轴列「${node.x}」相同。`,
      );
    }
    if (node.series.length !== 1) {
      return fail(
        "series",
        "invalid_series_field_cardinality",
        "使用 seriesField 分组时，series 必须只包含 1 个数值指标列。",
      );
    }
    if (node.series.includes(node.seriesField)) {
      return fail(
        "seriesField",
        "series_field_conflicts_with_series",
        `seriesField「${node.seriesField}」不能与 series 指标列重复。`,
      );
    }
    const sfCol = columns.get(node.seriesField);
    if (!sfCol) {
      return fail(
        "seriesField",
        "missing_column",
        `seriesField 引用的列「${node.seriesField}」在数据集中不存在。`,
      );
    }
    if (!["string", "date"].includes(sfCol.type)) {
      return fail(
        "seriesField",
        "invalid_series_field_type",
        `seriesField 引用的列「${node.seriesField}」必须为 string 或 date 维度类型。`,
      );
    }
    if (
      node.rangeBand ||
      node.metricComparison ||
      node.horizontalBarDetails ||
      node.horizontalBarValueLabel ||
      node.rightSeries ||
      node.comboTypes
    ) {
      return fail(
        "seriesField",
        "incompatible_series_field_option",
        "seriesField 不能与 rangeBand、metricComparison、horizontalBarDetails、horizontalBarValueLabel、rightSeries 或 comboTypes 同时使用。",
      );
    }
    if (data.rows.some((row) => row.values[node.seriesField ] === null)) {
      return fail(
        "seriesField",
        "null_series_field_value",
        `seriesField 列「${node.seriesField}」的分组值不能包含 null。`,
      );
    }
  }
  const calendar = node.chartType === "calendar-heatmap";
  const rankTrend = node.chartType === "rank-trend";
  if (calendar || rankTrend) {
    if (xCol.type !== "date") {
      return fail(
        "x",
        "invalid_axis_type",
        `图表「${node.chartType}」的 x 轴列「${node.x}」必须为 date 类型。`,
      );
    }
    if (data.periodRollup || node.link || node.annotations?.length) {
      return fail(
        node.link ? "link" : node.annotations?.length ? "annotations" : "",
        calendar ? "invalid_calendar_heatmap" : "invalid_rank_trend",
        `图表「${node.chartType}」不支持 periodRollup、link 或 annotations。`,
      );
    }
    if (calendar) {
      if (node.series.length !== 1) {
        return fail(
          "series",
          "invalid_calendar_heatmap",
          "日历热力图（calendar-heatmap）的 series 必须只包含 1 个指标列。",
        );
      }
      if (new Set(data.rows.map(({ values }) => String(values[node.x]).slice(0, 7))).size > 12) {
        return fail(
          "x",
          "invalid_calendar_heatmap",
          "日历热力图（calendar-heatmap）最多展示 12 个自然月的数据。",
        );
      }
    }
    if (rankTrend) {
      if (node.series.length > 4) {
        return fail(
          "series",
          "invalid_rank_trend",
          "排名趋势图（rank-trend）最多支持 4 个 series。",
        );
      }
      if (node.unit) {
        return fail("unit", "invalid_rank_trend", "排名趋势图（rank-trend）不支持设置 unit。");
      }
      if (!validRankWeeks(data.rows, node.x)) {
        return fail(
          "x",
          "invalid_rank_trend",
          "排名趋势图（rank-trend）的日期间隔必须为整周且跨度不超过 104 周。",
        );
      }
      if (node.series.some((key) => columns.get(key)?.format === "percent")) {
        return fail(
          "series",
          "invalid_rank_trend",
          '排名趋势图（rank-trend）不支持 format: "percent" 指标。',
        );
      }
    }
    if (
      data.rows.some(({ values }) =>
        node.series.some((key) => {
          const value = values[key];
          return (
            typeof value === "number" &&
            (calendar ? value < 0 : !Number.isSafeInteger(value) || value < 1)
          );
        }),
      )
    ) {
      return fail(
        "series",
        calendar ? "invalid_calendar_heatmap" : "invalid_rank_trend",
        calendar
          ? "日历热力图（calendar-heatmap）指标值不能为负数。"
          : "排名趋势图（rank-trend）名次必须为大于等于 1 的安全整数。",
      );
    }
  }
  if (node.rangeBand) {
    const { lower, upper } = node.rangeBand;
    const [actual] = node.series;
    const format = columns.get(actual)?.format ?? "number";
    if (
      node.chartType !== "line" ||
      node.series.length !== 1 ||
      xCol.type !== "date" ||
      node.metricComparison ||
      data.periodRollup
    ) {
      return fail(
        "rangeBand",
        "invalid_range_band",
        "rangeBand 仅支持单序列日期折线图（line），且不可与 metricComparison 或 periodRollup 共用。",
      );
    }
    if (!unique([actual, lower, upper])) {
      return fail(
        "rangeBand",
        "invalid_range_band",
        "rangeBand 的 lower、upper 与主指标列不能重复。",
      );
    }
    for (const key of [lower, upper]) {
      const col = columns.get(key);
      if (!col) {
        return fail(
          "rangeBand",
          "missing_column",
          `rangeBand 引用的列「${key}」在数据集中不存在。`,
        );
      }
      if (col.type !== "number" || (col.format ?? "number") !== format) {
        return fail(
          "rangeBand",
          "invalid_range_band",
          `rangeBand 列「${key}」必须为 number 类型且 format 与主指标一致。`,
        );
      }
    }
    if (
      data.rows.some(({ values }) => {
        const low = values[lower];
        const high = values[upper];
        return typeof low === "number" && typeof high === "number" && low > high;
      })
    ) {
      return fail(
        "rangeBand",
        "invalid_range_band",
        "rangeBand 数据行中下界（lower）不能大于上界（upper）。",
      );
    }
  }
  if (node.chartType === "dumbbell") {
    if (node.series.length !== 2) {
      return fail(
        "series",
        "invalid_series_count",
        "哑铃图（dumbbell）的 series 必须恰好包含 2 个对比指标列。",
      );
    }
    if (node.annotations?.length || node.link) {
      return fail(
        node.link ? "link" : "annotations",
        "unsupported_analysis_option",
        "哑铃图（dumbbell）不支持 link 或 annotations。",
      );
    }
  }
  if (node.chartType === "target-bar") {
    if (node.series.length !== 2) {
      return fail(
        "series",
        "invalid_series_count",
        "目标对比柱图（target-bar）的 series 必须恰好包含 [实际值, 目标值] 2 个列。",
      );
    }
    if (node.annotations?.length) {
      return fail(
        "annotations",
        "unsupported_chart_annotations",
        "目标对比柱图（target-bar）不支持 annotations。",
      );
    }
  }
  if (node.chartType === "dual-axis-combo") {
    const units = node.axisUnits;
    if (!units) {
      return fail(
        "axisUnits",
        "invalid_dual_axis_combo",
        "双轴图（dual-axis-combo）必须配置 axisUnits 左右轴单位二元组。",
      );
    }
    if (node.series.length !== 2) {
      return fail(
        "series",
        "invalid_dual_axis_combo",
        "双轴图（dual-axis-combo）的 series 必须恰好包含 2 个列。",
      );
    }
    if (units[0].trim().toLowerCase() === units[1].trim().toLowerCase()) {
      return fail(
        "axisUnits",
        "invalid_dual_axis_combo",
        "双轴图（dual-axis-combo）左右轴单位不能相同。",
      );
    }
    if (node.unit || node.annotations?.length) {
      return fail(
        node.unit ? "unit" : "annotations",
        "invalid_dual_axis_combo",
        "双轴图（dual-axis-combo）不支持全局 unit 或 annotations。",
      );
    }
    if (
      node.series.some(
        (key, index) => (columns.get(key)?.format === "percent") !== (units[index] === "%"),
      )
    ) {
      return fail(
        "axisUnits",
        "invalid_dual_axis_combo",
        '双轴图 format 为 "percent" 的序列必须对应 "%" 轴单位，反之亦然。',
      );
    }
  } else if (node.axisUnits) {
    return fail(
      "axisUnits",
      "unsupported_chart_option",
      `仅 dual-axis-combo 图表支持 axisUnits 配置。`,
    );
  }
  if (node.chartType === "combo") {
    if (!node.lineSeries) {
      return fail(
        "lineSeries",
        "invalid_combo_series",
        "柱线组合图（combo）必须指定 lineSeries 折线列名数组。",
      );
    }
    if (node.series.length > 4) {
      return fail("series", "invalid_combo_series", "柱线组合图（combo）最多支持 4 个 series。");
    }
    if (node.lineSeries.length >= node.series.length) {
      return fail(
        "lineSeries",
        "invalid_combo_series",
        "柱线组合图（combo）的 lineSeries 数量必须少于 series 总数（至少保留 1 个柱状序列）。",
      );
    }
    if (!unique(node.lineSeries) || node.lineSeries.some((key) => !node.series.includes(key))) {
      return fail(
        "lineSeries",
        "invalid_combo_series",
        "lineSeries 中的列名必须去重且全部包含在 series 中。",
      );
    }
  } else if (node.lineSeries) {
    return fail("lineSeries", "unsupported_chart_option", "仅 combo 图表支持 lineSeries 配置。");
  }
  if (node.donutLabel && node.chartType !== "donut") {
    return fail("donutLabel", "unsupported_chart_option", "仅环形图支持 donutLabel 配置。");
  }
  if (node.horizontalBarValueLabel) {
    const labelCol = columns.get(node.horizontalBarValueLabel.column);
    if (
      node.chartType !== "horizontal-bar" ||
      node.horizontalBarDetails ||
      node.series.length !== 1 ||
      node.horizontalBarValueLabel.column === node.series[0] ||
      labelCol?.type !== "number"
    ) {
      return fail(
        "horizontalBarValueLabel",
        "invalid_horizontal_bar_label",
        "horizontalBarValueLabel 仅支持单序列 horizontal-bar（不可与 horizontalBarDetails 共用），且引用列必须为不同于主指标的 number 列。",
      );
    }
  }
  if (node.chartType === "treemap" || node.chartType === "pareto") {
    if (node.series.length !== 1) {
      return fail(
        "series",
        "invalid_series_count",
        `图表「${node.chartType}」的 series 必须只包含 1 个指标列。`,
      );
    }
    const [series] = node.series;
    const col = columns.get(series);
    if (col?.additive !== true) {
      return fail(
        "series",
        "non_additive_column",
        `图表「${node.chartType}」要求指标列「${series}」在数据集中声明 additive: true。`,
      );
    }
    if (col.format === "percent") {
      return fail(
        "series",
        "percent_not_allowed_in_composition",
        `图表「${node.chartType}」不支持 format: "percent" 列「${series}」，请提供可累加数值列。`,
      );
    }
    if (node.annotations?.length) {
      return fail(
        "annotations",
        "unsupported_chart_annotations",
        `图表「${node.chartType}」不支持 annotations。`,
      );
    }
    const known = data.rows.flatMap(({ values }) =>
      typeof values[series] === "number" ? [values[series]] : [],
    );
    if (known.some((value) => value < 0)) {
      return fail(
        "series",
        "negative_value_not_allowed",
        `图表「${node.chartType}」指标列「${series}」不能包含负数。`,
      );
    }
    if (node.chartType === "treemap" && known.filter((value) => value > 0).length > 24) {
      return fail("series", "treemap_too_many_items", "矩形树图（treemap）正数项不能超过 24 条。");
    }
    if (!Number.isFinite(known.reduce((sum, value) => sum + value, 0))) {
      return fail(
        "series",
        "invalid_numeric_sum",
        `图表「${node.chartType}」指标列「${series}」累加结果溢出。`,
      );
    }
  }
  if (node.metricComparison) {
    const { options, defaults } = node.metricComparison;
    const ids = options.map((m) => m.id);
    if (node.chartType !== "line" || node.link || node.annotations?.length) {
      return fail(
        "metricComparison",
        "invalid_metric_comparison",
        "metricComparison 仅支持无 link / annotations 的折线图（line）。",
      );
    }
    if (
      ids.includes(node.x) ||
      !unique(ids) ||
      !unique(defaults) ||
      defaults.some((key) => !ids.includes(key))
    ) {
      return fail(
        "metricComparison",
        "invalid_metric_comparison",
        "metricComparison 的 options[].id 不可重复且不能与 x 轴冲突，defaults 必须指向两个不同的 option id。",
      );
    }
    if (
      options.some((m) =>
        (m.operation === "value" ? [m.column] : [m.numerator, m.denominator]).some(
          (key) => columns.get(key)?.type !== "number",
        ),
      )
    ) {
      return fail(
        "metricComparison.options",
        "invalid_column_type",
        "metricComparison 引用的指标列必须在数据集中存在且为 number 类型。",
      );
    }
  }
  if (node.horizontalBarDetails) {
    const { thresholds, toneColumn, projectedColumn, labelColumn, valueLabel } =
      node.horizontalBarDetails;
    const [mKey] = node.series;
    if (
      node.chartType !== "horizontal-bar" ||
      data.periodRollup ||
      node.series.length !== 1 ||
      node.annotations?.length
    ) {
      return fail(
        "horizontalBarDetails",
        "invalid_horizontal_bar_details",
        "horizontalBarDetails 仅支持无 periodRollup / annotations 的单序列 horizontal-bar。",
      );
    }
    if (!unique((thresholds ?? []).map(({ value }) => value))) {
      return fail(
        "horizontalBarDetails.thresholds",
        "invalid_horizontal_bar_details",
        "horizontalBarDetails.thresholds 的阈值不能重复。",
      );
    }
    if (valueLabel && columns.get(valueLabel.column)?.type !== "number") {
      return fail(
        "horizontalBarDetails.valueLabel",
        "invalid_column_type",
        `horizontalBarDetails.valueLabel 列「${valueLabel.column}」必须为 number 类型。`,
      );
    }
    if (toneColumn && columns.get(toneColumn)?.type !== "string") {
      return fail(
        "horizontalBarDetails.toneColumn",
        "invalid_column_type",
        `horizontalBarDetails.toneColumn 列「${toneColumn}」必须为 string 类型。`,
      );
    }
    if (labelColumn && columns.get(labelColumn)?.type !== "string") {
      return fail(
        "horizontalBarDetails.labelColumn",
        "invalid_column_type",
        `horizontalBarDetails.labelColumn 列「${labelColumn}」必须为 string 类型。`,
      );
    }
    if (
      projectedColumn &&
      (columns.get(projectedColumn)?.type !== "number" ||
        (columns.get(projectedColumn)?.format ?? "number") !==
          (columns.get(mKey)?.format ?? "number") ||
        projectedColumn === mKey)
    ) {
      return fail(
        "horizontalBarDetails.projectedColumn",
        "invalid_horizontal_bar_details",
        `projectedColumn「${projectedColumn}」必须为不同于主指标的 number 列且 format 一致。`,
      );
    }
    if (
      data.rows.some(({ values }) => {
        const current = values[mKey];
        const projected = projectedColumn ? values[projectedColumn] : null;
        const tone = toneColumn ? values[toneColumn] : null;
        const note = labelColumn ? values[labelColumn] : null;
        return (
          (typeof current === "number" && current < 0) ||
          (typeof projected === "number" && (typeof current !== "number" || projected < current)) ||
          (tone != null &&
            (!barTone.safeParse(tone).success || typeof note !== "string" || !note.trim()))
        );
      })
    ) {
      return fail(
        "horizontalBarDetails",
        "invalid_horizontal_bar_details",
        "horizontalBarDetails 数据行须满足当前值非负、预测值不低于当前值，且存在 tone 时必须有非空说明标签。",
      );
    }
  }
  if (node.selectionKey && (node.chartType !== "scatter" || !node.link)) {
    return fail(
      "selectionKey",
      "unsupported_scatter_option",
      "selectionKey 仅支持配合 link 的散点图（scatter）使用。",
    );
  }
  if (
    (node.bubbleSize || node.referenceLines || node.pointLabel || node.pointColorBy) &&
    node.chartType !== "scatter"
  ) {
    return fail(
      "",
      "unsupported_scatter_option",
      "bubbleSize、referenceLines、pointLabel 和 pointColorBy 仅支持散点图（scatter）。",
    );
  }
  if (
    !isAnalysisChart(node.chartType) &&
    (node.bounds ||
      node.y ||
      node.statusColumn ||
      node.cohortSize ||
      node.definition ||
      node.window)
  ) {
    return fail(
      "",
      "unsupported_analysis_option",
      `普通图表「${node.chartType}」不支持 bounds、y、statusColumn、cohortSize、definition 或 window。`,
    );
  }
  if (isAnalysisChart(node.chartType) && !validAnalysisChart(node, data, warnings, fail)) {
    return false;
  }
  const rightSet = node.rightSeries ? new Set(node.rightSeries) : undefined;
  const leftSeries = rightSet ? node.series.filter((key) => !rightSet.has(key)) : node.series;
  if (node.rightSeries) {
    if (!CARTESIAN_COMBO_CHARTS.has(node.chartType) || node.metricComparison) {
      return fail(
        "rightSeries",
        "invalid_combo_axis",
        "rightSeries 仅支持无 metricComparison 的 line、bar 或 area 图表。",
      );
    }
    if (
      !unique(node.rightSeries) ||
      node.rightSeries.some((key) => !node.series.includes(key)) ||
      leftSeries.length === 0
    ) {
      return fail(
        "rightSeries",
        "invalid_combo_axis",
        "rightSeries 必须去重、全部包含在 series 中，且至少为左轴保留 1 个序列。",
      );
    }
  }
  if (node.comboTypes) {
    if (!CARTESIAN_COMBO_CHARTS.has(node.chartType) || node.metricComparison) {
      return fail(
        "comboTypes",
        "invalid_combo_types",
        "comboTypes 仅支持无 metricComparison 的 line、bar 或 area 图表。",
      );
    }
    if (Object.keys(node.comboTypes).some((key) => !node.series.includes(key))) {
      return fail(
        "comboTypes",
        "invalid_combo_types",
        "comboTypes 中的列名必须全部属于图表 series。",
      );
    }
  }
  if (node.markLines) {
    if (!MARK_LINE_CHARTS.has(node.chartType)) {
      return fail(
        "markLines",
        "unsupported_mark_lines",
        `图表类型「${node.chartType}」不支持 markLines 参考线。`,
      );
    }
    for (const ml of node.markLines) {
      if (ml.kind === "value") {
        if (ml.yAxis === "right" && !node.rightSeries?.length) {
          return fail(
            "markLines",
            "invalid_mark_lines",
            'markLines 设置 yAxis: "right" 时必须同时配置 rightSeries。',
          );
        }
      } else if (xCol.type !== "string" && (xCol.type !== "date" || !isViewDate(ml.category))) {
        return fail(
          "markLines",
          "invalid_mark_lines",
          "category 类型参考线在 date 坐标轴上必须使用合法的 YYYY-MM-DD 日期。",
        );
      }
    }
  }
  if (COMPOSITION_CHARTS.has(node.chartType)) {
    for (const key of node.series) {
      const col = columns.get(key);
      if (col?.additive !== true) {
        return fail(
          "series",
          "non_additive_column",
          `构成图「${node.chartType}」要求指标列「${key}」在数据集中声明 additive: true。`,
        );
      }
      if (col.format === "percent") {
        return fail(
          "series",
          "percent_not_allowed_in_composition",
          `构成图「${node.chartType}」不允许直接使用 format: "percent" 的列「${key}」，请传入非负可累加原始数值。`,
        );
      }
    }
    if (node.annotations?.length) {
      return fail(
        "annotations",
        "unsupported_chart_annotations",
        `构成图「${node.chartType}」不支持 annotations 标注。`,
      );
    }
    if (
      data.rows.some(
        (row) =>
          node.series.some(
            (key) => typeof row.values[key] !== "number" || Number(row.values[key]) < 0,
          ) || !Number.isFinite(node.series.reduce((sum, key) => sum + Number(row.values[key]), 0)),
      )
    ) {
      return fail(
        "series",
        "negative_or_null_composition_value",
        `构成图「${node.chartType}」要求所有指标行均为非负有限数值（不可为负数或 null）。`,
      );
    }
    if (node.chartType === "donut") {
      if (node.series.length !== 1) {
        return fail(
          "series",
          "invalid_series_count",
          "环形图（donut）的 series 必须只包含 1 个指标列。",
        );
      }
      if (
        !Number.isFinite(
          data.rows.reduce((sum, row) => sum + Number(row.values[node.series[0]]), 0),
        )
      ) {
        return fail("series", "invalid_numeric_sum", "环形图（donut）指标累加结果溢出。");
      }
      if (data.rows.length > 5)
        warnings?.add(
          `Donut chart "${node.id}" has ${data.rows.length} rows (>5); consider horizontal-bar for readability.`,
        );
    }
  }
  const fmtCount = (keys          ) =>
    new Set(keys.map((k) => columns.get(k)?.format ?? "number")).size;
  if (
    (node.chartType !== "dual-axis-combo" && fmtCount(leftSeries) > 1) ||
    (node.rightSeries && fmtCount(node.rightSeries) > 1)
  ) {
    return fail(
      "series",
      "mixed_axis_formats",
      "同一坐标轴上的 series 列必须使用一致的 format（不可混用 number 与 percent）。",
    );
  }
  if (node.link) {
    if (node.chartType === "scatter") {
      if (!node.selectionKey) {
        return fail("link", "invalid_chart_link", "散点图配置 link 时必须同时指定 selectionKey。");
      }
      const selCol = columns.get(node.selectionKey);
      if (!selCol || !["string", "date"].includes(selCol.type)) {
        return fail(
          "selectionKey",
          "invalid_chart_link",
          `散点图 selectionKey 列「${node.selectionKey}」必须为 string 或 date 类型。`,
        );
      }
      if (
        data.rows.some((r) => r.values[node.selectionKey ] === null) ||
        !unique(data.rows.map((r) => String(r.values[node.selectionKey ])))
      ) {
        return fail(
          "selectionKey",
          "invalid_chart_link",
          `散点图 selectionKey 列「${node.selectionKey}」的值不能包含 null 或重复。`,
        );
      }
    }
    const target = datasets.get(node.link.datasetId);
    const targetCol = target?.columns.find((c) => c.key === node.link .column);
    if (!target) {
      return fail(
        "link.datasetId",
        "invalid_chart_link",
        `图表 link 目标数据集「${node.link.datasetId}」不存在。`,
      );
    }
    if (!targetCol) {
      return fail(
        "link.column",
        "missing_column",
        `图表 link 目标列「${node.link.column}」在数据集「${node.link.datasetId}」中不存在。`,
      );
    }
    if (targetCol.type !== columns.get(node.selectionKey ?? node.x)?.type) {
      return fail(
        "link.column",
        "invalid_chart_link",
        `图表 link 目标列「${node.link.column}」的类型必须与源列「${node.selectionKey ?? node.x}」一致。`,
      );
    }
    if (node.link.datasetId === data.id && node.link.column !== (node.selectionKey ?? node.x)) {
      return fail(
        "link.column",
        "invalid_chart_link",
        "图表 link 指向同一数据集时，link.column 必须与 x（或 selectionKey）一致。",
      );
    }
    if (!leaves.some((l) => l.type === "Table" && l.datasetId === node.link .datasetId)) {
      return fail(
        "link.datasetId",
        "invalid_chart_link",
        `图表 link 目标数据集「${node.link.datasetId}」必须在页面中绑定至少一个 Table 组件。`,
      );
    }
  }
  if (
    node.annotations?.some(
      (a) =>
        !node.series.includes(a.series) ||
        typeof data.rows.find((row) => row.rowId === a.rowId)?.values[a.series] !== "number",
    )
  ) {
    return fail(
      "annotations",
      "invalid_chart_annotation",
      "图表 annotations 必须引用 series 中存在的列，且目标 rowId 对应值为有效数字。",
    );
  }
  if (node.chartType !== "scatter" && data.rows.some((row) => row.values[node.x] === null)) {
    return fail(
      "x",
      "null_x_value",
      `图表「${node.chartType}」的 x 轴列「${node.x}」不能包含 null 值。`,
    );
  }
  if (!NON_UNIQUE_X_CHARTS.has(node.chartType)) {
    if (node.seriesField) {
      if (
        !unique(
          data.rows.map((row) =>
            JSON.stringify([row.values[node.x], row.values[node.seriesField ]]),
          ),
        )
      ) {
        return fail(
          "seriesField",
          "duplicate_x_series_pair",
          `图表存在重复的 (${node.x}, ${node.seriesField}) 组合键，每个维度分组在同一 x 轴值下最多只能有一行。`,
        );
      }
    } else if (!unique(data.rows.map((row) => String(row.values[node.x])))) {
      return fail(
        "x",
        "duplicate_x_value",
        `x 轴列「${node.x}」存在重复值但未设置 seriesField 分组列。若为多维度窄表，请设置 seriesField；否则请先按 ${node.x} 聚合去重。`,
      );
    }
  }
  return true;
}

function validDataLeaf(
  node                                           ,
  data         ,
  datasets                      ,
  leavesById                        ,
  leaves             ,
  warnings              ,
  fail             = noopFail,
)          {
  if (data.periodRollup) {
    const [group, ...otherGroups] = data.periodRollup.groupBy;
    if (node.type === "Chart") {
      if (!["line", "horizontal-bar"].includes(node.chartType)) {
        return fail(
          "chartType",
          "invalid_period_rollup_chart",
          "使用 periodRollup 的数据集仅支持折线图（line）或横向柱图（horizontal-bar）。",
        );
      }
      if (group !== node.x || otherGroups.length > 0) {
        return fail(
          "x",
          "invalid_period_rollup_axis",
          "使用 periodRollup 的图表 x 轴必须与唯一的 groupBy 列一致。",
        );
      }
      if (node.annotations?.length) {
        return fail(
          "annotations",
          "unsupported_chart_annotations",
          "使用 periodRollup 的图表不支持 annotations 标注。",
        );
      }
      if (node.seriesField) {
        return fail(
          "seriesField",
          "unsupported_series_field",
          "使用 periodRollup 的图表不支持 seriesField 分组。",
        );
      }
    }
    if (node.type === "Table" && node.presentation) {
      return fail(
        "presentation",
        "invalid_period_rollup_table",
        "使用 periodRollup 的数据集不支持设置表格 presentation 形态。",
      );
    }
    if (node.type === "Metrics" && group) {
      return fail(
        "items",
        "invalid_period_rollup_metrics",
        "分组汇总（periodRollup.groupBy 非空）数据集不支持直接绑定 Metrics 指标块。",
      );
    }
  }
  const columns = new Map(data.columns.map((col) => [col.key, col]));
  if (node.type === "Table") {
    const displayedColumns = new Set(node.columns);
    if (displayedColumns.size !== node.columns.length) {
      return fail("columns", "duplicate_column_reference", "表格 columns 列表中存在重复列名。");
    }
    for (const key of node.columns) {
      if (!columns.has(key)) {
        return fail(
          "columns",
          "missing_column",
          `表格 columns 引用的列「${key}」在数据集中不存在。`,
        );
      }
    }
    if (node.groupBy) {
      if (node.presentation) {
        return fail(
          "groupBy",
          "invalid_table_group_by",
          "设置 presentation 的表格不支持同时使用 groupBy。",
        );
      }
      const groupCol = columns.get(node.groupBy);
      if (!groupCol) {
        return fail(
          "groupBy",
          "missing_column",
          `表格 groupBy 引用的列「${node.groupBy}」在数据集中不存在。`,
        );
      }
      if (groupCol.type !== "string") {
        return fail(
          "groupBy",
          "invalid_column_type",
          `表格 groupBy 列「${node.groupBy}」必须为 string 类型。`,
        );
      }
    }
    if (node.presentation === "articles") {
      const config = node.cardConfig;
      if (!config) {
        return fail(
          "cardConfig",
          "missing_card_config",
          "presentation 为 articles 的表格必须提供 cardConfig 配置。",
        );
      }
      if (node.selection !== "none") {
        return fail(
          "selection",
          "invalid_table_selection",
          '文章卡片（articles）表格不支持行选择，请将 selection 设为 "none"。',
        );
      }
      const fields = [
        config.title,
        config.source,
        config.time,
        config.link.column,
        ...config.tags.map((tag) => tag.column),
      ];
      if (
        !unique(fields) ||
        fields.length !== node.columns.length ||
        fields.some((key) => {
          const type = columns.get(key)?.type;
          return (
            !displayedColumns.has(key) ||
            (type !== "string" && !(key === config.time && type === "date"))
          );
        })
      ) {
        return fail(
          "cardConfig",
          "invalid_card_config",
          "cardConfig 引用的字段必须与表格 columns 1:1 对应且去重，其中 time 列可为 string/date，其余列必须为 string 类型。",
        );
      }
    } else if (node.cardConfig) {
      return fail(
        "cardConfig",
        "unexpected_card_config",
        "仅 presentation 为 articles 的表格允许配置 cardConfig。",
      );
    }
    if (node.columnSettings && (node.presentation || node.columns.length < 2)) {
      return fail(
        "columnSettings",
        "invalid_column_settings",
        "columnSettings 仅支持无 presentation 且至少包含 2 列的表格。",
      );
    }
    if (
      node.columnLabels &&
      (node.presentation ||
        Object.keys(node.columnLabels).some((key) => !displayedColumns.has(key)))
    ) {
      return fail(
        "columnLabels",
        "invalid_column_labels",
        "columnLabels 仅支持无 presentation 的表格，且所有键必须属于表格 columns。",
      );
    }
    if (node.shareColumns) {
      if (node.presentation) {
        return fail(
          "shareColumns",
          "invalid_share_columns",
          "设置 presentation 的表格不支持 shareColumns。",
        );
      }
      if (!unique(node.shareColumns)) {
        return fail("shareColumns", "duplicate_column_reference", "shareColumns 存在重复列名。");
      }
      for (const key of node.shareColumns) {
        const col = columns.get(key);
        if (!displayedColumns.has(key)) {
          return fail(
            "shareColumns",
            "invalid_column_reference",
            `shareColumns 引用的列「${key}」必须在表格 columns 中展示。`,
          );
        }
        if (col?.type !== "number" || col.format === "percent") {
          return fail(
            "shareColumns",
            "invalid_column_type",
            `shareColumns 引用的列「${key}」必须为非百分比的 number 类型。`,
          );
        }
      }
    }
    if (
      node.badgeColumns &&
      Object.keys(node.badgeColumns).some((key) => !displayedColumns.has(key) || !columns.has(key))
    ) {
      return fail(
        "badgeColumns",
        "invalid_column_reference",
        "badgeColumns 引用的列必须在表格 columns 中展示且存在于数据集。",
      );
    }
    if (node.linkColumns && node.presentation) {
      return fail(
        "linkColumns",
        "invalid_link_columns",
        "设置 presentation 的表格不支持 linkColumns。",
      );
    }
    if (node.linkColumns && !Array.isArray(node.linkColumns)) {
      if (
        Object.keys(node.linkColumns).some(
          (key) => !displayedColumns.has(key) || columns.get(key)?.type !== "string",
        )
      ) {
        return fail(
          "linkColumns",
          "invalid_link_columns",
          "linkColumns 引用的列必须在表格 columns 中展示且为 string 类型。",
        );
      }
    } else if (node.linkColumns) {
      if (!unique(node.linkColumns.map((item) => item.column))) {
        return fail(
          "linkColumns",
          "duplicate_column_reference",
          "linkColumns 存在重复的 column 配置。",
        );
      }
      for (const item of node.linkColumns) {
        if (!displayedColumns.has(item.column) || columns.get(item.column)?.type !== "string") {
          return fail(
            "linkColumns",
            "invalid_link_columns",
            `linkColumns 列「${item.column}」必须在表格 columns 中展示且为 string 类型。`,
          );
        }
        if (
          item.labelColumn !== undefined &&
          (!columns.has(item.labelColumn) || item.labelColumn === item.column)
        ) {
          return fail(
            "linkColumns",
            "invalid_column_reference",
            `linkColumns.labelColumn「${item.labelColumn}」必须存在于数据集且不能与 column 相同。`,
          );
        }
        if (
          data.rows.some((row) => {
            const value = row.values[item.column];
            return value !== null && (typeof value !== "string" || !isSafeHttpUrl(value));
          })
        ) {
          return fail(
            "linkColumns",
            "unsafe_link_url",
            `linkColumns 列「${item.column}」的数据行包含不安全的非 http(s) 链接或含凭证 URL。`,
          );
        }
      }
    }
    if (node.detailOf) {
      const { tableId, keys } = node.detailOf;
      const parent = leavesById.get(tableId);
      if (
        node.presentation ||
        parent?.type !== "Table" ||
        parent.presentation ||
        parent.detailOf ||
        parent.datasetId === node.datasetId ||
        !unique(keys.map(({ source }) => source)) ||
        !unique(keys.map(({ target }) => target))
      ) {
        return fail(
          "detailOf",
          "invalid_detail_table",
          "detailOf 仅支持关联其他数据集的普通明细 Table，且 source/target 映射键不可重复。",
        );
      }
      const parentData = datasets.get(parent.datasetId);
      if (
        keys.some(
          ({ source, target }) =>
            parentData?.columns.find(({ key }) => key === source)?.type !== "string" ||
            columns.get(target)?.type !== "string",
        )
      ) {
        return fail(
          "detailOf.keys",
          "invalid_column_type",
          "detailOf 关联的 source 与 target 列均须在各自数据集中存在且为 string 类型。",
        );
      }
    }
    return true;
  }
  if (node.type === "Chart")
    return validChartBlock(node, data, columns, datasets, leaves, warnings, fail);
  if (!unique(node.items.map((item) => item.id))) {
    return fail("items", "duplicate_metric_id", "Metrics 的 items 中存在重复指标 id。");
  }
  if (
    node.items.some(
      (item) =>
        item.comparison &&
        (item.operation === "value" ||
          item.operation !== item.comparison.operation ||
          ("format" in item ? item.format : undefined) !==
            ("format" in item.comparison ? item.comparison.format : undefined)),
    )
  ) {
    return fail(
      "items",
      "invalid_metric_comparison",
      '指标 comparison 不能用于 operation 为 "value" 的指标，且主指标与对比指标的 operation 与 format 必须一致。',
    );
  }
  for (const item of node.items) {
    if (!item.sparkline) continue;
    const { date, column } = item.sparkline;
    const series = columns.get(column);
    const percent = "format" in item && item.format === "percent";
    if (data.periodRollup || item.operation === "countRows") {
      return fail(
        "items",
        "invalid_metric_sparkline",
        "countRows 指标或 periodRollup 数据集不支持 sparkline。",
      );
    }
    if (
      columns.get(date)?.type !== "date" ||
      series?.type !== "number" ||
      (series.format === "percent") !== percent ||
      (item.operation === "sum" && column !== item.column)
    ) {
      return fail(
        "items",
        "invalid_metric_sparkline",
        "sparkline 的 date 必须为 date 列、column 必须为同 format 的 number 列，且 sum 指标的 sparkline.column 须与指标 column 一致。",
      );
    }
    if (
      data.rows.some(({ values }) => values[date] === null) ||
      !unique(data.rows.map(({ values }) => String(values[date])))
    ) {
      return fail(
        "items",
        "duplicate_sparkline_date",
        "sparkline 数据集的日期列不可包含 null 或重复日期。",
      );
    }
  }
  for (const item of node.items.flatMap((i) => (i.comparison ? [i, i.comparison] : [i]))) {
    if (item.operation === "value") {
      if (groupValue(item, data).status === "error") {
        return fail(
          "items",
          "invalid_metric_group",
          `指标「${item.id}」的分组筛选与数据集列不匹配或命中多行。`,
        );
      }
      continue;
    }
    const keys =
      item.operation === "sum"
        ? [item.column]
        : item.operation === "ratioOfSums"
          ? [item.numerator, item.denominator]
          : [];
    for (const k of keys) {
      const col = columns.get(k);
      if (!col) {
        return fail(
          "items",
          "missing_column",
          `指标「${item.id}」引用的列「${k}」在数据集中不存在。`,
        );
      }
      if (col.type !== "number") {
        return fail(
          "items",
          "invalid_column_type",
          `指标「${item.id}」引用的列「${k}」必须为 number 类型。`,
        );
      }
      if (col.additive !== true) {
        return fail(
          "items",
          "non_additive_column",
          `指标「${item.id}」对列「${k}」执行求和或比值聚合时，该列必须在数据集中声明 additive: true。`,
        );
      }
    }
  }
  return true;
}

function validFilterControl(
  dateReports                                              ,
  item                                      ,
  datasets                      ,
)                                               {
  const invalid = (field        , message        ) => ({ field, message });
  if (item.additionalTargets && (item.queryOnApply || item.reportTargets))
    return invalid(
      "additionalTargets",
      "Local filter targets cannot be combined with queryOnApply or reportTargets.",
    );
  if (item.defaultDateRange && item.type !== "dateRange") return false;
  if (item.requireDateRange && !item.defaultDateRange) return false;
  if (
    item.queryOnApply &&
    (!item.requireDateRange || !isCompleteDaysPreset(item.defaultDateRange?.preset))
  )
    return false;
  if (item.presentation && item.type !== "select") return false;
  if (item.selectionMode !== undefined && item.type !== "select") return false;
  if (item.tagSeparator && (item.type !== "select" || item.reportTargets || item.queryOnApply))
    return false;
  if (
    item.reportTargets &&
    (item.type !== "select" ||
      item.selectionMode === "multiple" ||
      !unique(item.reportTargets.map(({ datasetId }) => datasetId)) ||
      item.reportTargets.some(({ datasetId, optionColumn }) => {
        const target = datasets.get(datasetId);
        return (
          !dateReports?.some((report) => report.datasetId === datasetId) ||
          target?.periodRollup ||
          (optionColumn !== undefined &&
            !target?.columns.some(
              (column) => column.key === optionColumn && column.type === "string",
            ))
        );
      }))
  )
    return false;
  if (item.excludeOption && item.type !== "select") return false;
  const data = datasets.get(item.datasetId);
  const col = data?.columns.find((c) => c.key === item.column);
  const reports = linkedDateReports(item);
  if (reports) {
    if (
      (item.queryOnApply?.reports && item.queryOnApply.totalDatasets) ||
      reports.some(
        (r) =>
          r.previousColumns &&
          (r.scope !== "total" ||
            !Object.keys(r.previousColumns).length ||
            Object.entries(r.previousColumns).some(([dst, src]) => {
              const cols = datasets.get(r.datasetId)?.columns;
              const out = cols?.find((c) => c.key === dst);
              return (
                dst === r.column ||
                dst === src ||
                !out?.nullable ||
                !cols?.some((c) => c.key === src && c.type === out.type)
              );
            })),
      ) ||
      reports.some(
        (r) =>
          (r.window && (r.scope !== "total" || r.previousColumns)) ||
          (r.granularity &&
            (r.scope !== "detail" ||
              !datasets
                .get(r.datasetId)
                ?.columns.some((c) => c.key === r.column && c.type === "string"))),
      ) ||
      !unique(reports.map((r) => r.datasetId)) ||
      !reports.some((r) => r.datasetId === item.datasetId && r.column === item.column) ||
      reports.some(
        (r) =>
          !datasets
            .get(r.datasetId)
            ?.columns.some(
              (c) =>
                c.key === r.column &&
                (c.type === "string" || (r.scope === "detail" && c.type === "date")),
            ),
      )
    )
      return false;
  } else {
    const columnType =
      item.type === "dateRange" ? "date" : item.type === "numberRange" ? "number" : "string";
    const seen = new Set        ();
    for (const [index, { datasetId, column }] of localFilterTargets(item).entries()) {
      const field = index === 0 ? "column" : "additionalTargets." + (index - 1);
      const key = datasetId + "." + column;
      if (seen.has(key)) return invalid(field, "Duplicate filter target " + key + ".");
      seen.add(key);
      const target = datasets.get(datasetId)?.columns.find((c) => c.key === column);
      if (target?.type !== columnType)
        return invalid(field, "Expected " + columnType + " column " + key + ".");
      if (columnType === "number" && (target.format === "percent") !== (col?.format === "percent"))
        return invalid(field, "Inconsistent percentage format for " + key + ".");
    }
  }
  if (
    item.type === "select" &&
    collectFilterOptions(item, (id) => datasets.get(id)).length > getInteractiveFilterMaxOptions()
  )
    return invalid("column", "Too many options for " + item.id + ". Use a text filter instead.");
  return true;
}

function blockNodePath(view                 , target       )         {
  for (let i = 0; i < view.blocks.length; i++) {
    const block = view.blocks[i];
    if (block === target) return `ui.${i}`;
    if (block.type === "Section") {
      const childIndex = block.children.indexOf(target             );
      if (childIndex >= 0) return `ui.${i}.children.${childIndex}`;
    }
  }
  return "ui";
}

export function groupedMetricIssues(
  source                                    ,
  block                                         ,
  ds                     ,
  leaves             ,
) {
  const issues                                 = [];
  if (!source.reading?.business?.grain.length && (ds?.rows.length ?? 0) <= 1) return issues;
  const countVisibleRecords =
    !source.reading?.business &&
    source.reading?.recordSet &&
    source.reading.complete &&
    ds &&
    leaves.some(
      (n) =>
        n.type === "Table" &&
        n.datasetId === ds.id &&
        ds.columns.every((c) => n.columns.includes(c.key)),
    );
  for (const m of block.items) {
    if (
      (m.operation !== "value" &&
        !(countVisibleRecords && m.operation === "countRows" && !m.comparison)) ||
      (m.comparison && m.comparison.operation !== "value")
    ) {
      issues.push({ id: m.id, code: "group_not_unique" });
    }
  }
  if (ds?.rows.length) {
    for (const m of block.items) {
      if (m.operation !== "value") continue;
      const dimensions = Object.entries(m.group);
      if (
        !dimensions.length ||
        dimensions.some(([key]) => !ds.columns.some((c) => c.key === key))
      ) {
        issues.push({ id: m.id, code: "group_field_invalid" });
        continue;
      }
      const matches = ds.rows.filter((r) =>
        dimensions.every(([key, value]) => r.values[key] === value),
      );
      if (matches.length !== 1)
        issues.push({ id: m.id, code: matches.length ? "group_not_unique" : "group_missing" });
    }
  }
  return issues;
}

function validReferences(
  view                 ,
  warnings              ,
  issues                    ,
  streaming = false,
)          {
  const fail = (path        , code        , message        )        => {
    issues?.push({ path, code, message });
    return false;
  };
  const leaves = leafBlocks(view);
  const leavesById = new Map(leaves.map((node) => [node.id, node]));
  const datasets = new Map(view.datasets.map((item) => [item.id, item]));
  for (const [sourceIndex, source] of view.sources.entries()) {
    if (source.queryId?.startsWith("ev1_")) {
      for (const block of leaves) {
        if (block.type !== "Metrics" || !source.datasetIds?.includes(block.datasetId)) continue;
        const issue = groupedMetricIssues(source, block, datasets.get(block.datasetId), leaves)[0];
        if (issue) {
          const message =
            issue.code === "group_field_invalid"
              ? "Metric group filter must reference declared dimension columns in the dataset."
              : issue.code === "group_missing"
                ? "Metric group filter did not match any row in the dataset."
                : "Grouped query evidence requires Metrics items to use operation 'value' matching a single row.";
          return fail(blockNodePath(view, block), issue.code, message);
        }
      }
    }
    if (source.readIssue) {
      const id = source.datasetIds?.[0];
      const targets = leaves.filter((node) => "datasetId" in node && node.datasetId === id);
      if (
        !id ||
        source.datasetIds?.length !== 1 ||
        source.kind !== "query" ||
        source.queryId ||
        source.reading ||
        source.pdf ||
        datasets.get(id)?.rows.length !== 0 ||
        !targets.length ||
        !targets.every((node) => node.failedData)
      )
        return fail(
          `sources.${sourceIndex}.readIssue`,
          "invalid_source_reference",
          "A read issue only describes an unresolved empty query, never a signed result.",
        );
    }
    if (!source.reading) continue;
    if (
      source.kind !== "query" ||
      !source.queryId?.startsWith("ev1_") ||
      source.datasetIds?.length !== 1
    )
      return fail(
        `sources.${sourceIndex}`,
        "invalid_source_reference",
        "Source with reading scope must be kind 'query' with a valid queryId and exactly one datasetId.",
      );
  }
  const sourcesById = new Map(view.sources.flatMap((s) => (s.id ? ([[s.id, s]]         ) : [])));
  if (sourcesById.size !== view.sources.filter((s) => s.id).length)
    return fail("sources", "duplicate_source_id", "Source IDs must be unique across sources.");
  for (const [sourceIndex, s] of view.sources.entries()) {
    if (s.datasetIds && (!unique(s.datasetIds) || s.datasetIds.some((dsId) => !datasets.has(dsId))))
      return fail(
        `sources.${sourceIndex}.datasetIds`,
        "invalid_source_dataset",
        "Source datasetIds must be unique and reference declared datasets.",
      );
  }
  for (const node of leaves) {
    if (node.type === "Text" && node.metricRefs) {
      const tokens = new Set(
        Array.from(node.text.matchAll(/\{\{([A-Za-z][A-Za-z0-9_-]*)\}\}/g), (m) => m[1]),
      );
      let invalidField                    ;
      if (tokens.size !== node.metricRefs.length || !unique(node.metricRefs.map((r) => r.metricId)))
        invalidField = "text";
      else
        for (const [i, ref] of node.metricRefs.entries()) {
          const target = leavesById.get(ref.blockId);
          if (!tokens.has(ref.metricId)) invalidField = "text";
          else if (target?.type !== "Metrics") invalidField = `metricRefs.${i}.blockId`;
          else if (!target.items.some((metric) => metric.id === ref.metricId))
            invalidField = `metricRefs.${i}.metricId`;
          if (invalidField) break;
        }
      if (invalidField) {
        return fail(
          `${blockNodePath(view, node)}.${invalidField}`,
          "invalid_metric_reference",
          "Text metricRefs must match {{metricId}} placeholders 1:1 and reference an existing Metrics item.",
        );
      }
    }
    if (node.type !== "Text" || !node.evidence) continue;
    if (!unique(node.evidence.map((ref) => `${ref.sourceId}:${ref.blockId ?? ""}`)))
      return fail(
        `${blockNodePath(view, node)}.evidence`,
        "invalid_evidence_reference",
        "Text evidence entries must not contain duplicates.",
      );
    for (const [refIndex, ref] of node.evidence.entries()) {
      const source = sourcesById.get(ref.sourceId);
      if (!source)
        return fail(
          `${blockNodePath(view, node)}.evidence.${refIndex}.sourceId`,
          "invalid_evidence_reference",
          "Text evidence sourceId must reference a declared source with an id.",
        );
      if (ref.blockId) {
        const target = leavesById.get(ref.blockId);
        if (!target || (target.type !== "Chart" && target.type !== "Table"))
          return fail(
            `${blockNodePath(view, node)}.evidence.${refIndex}.blockId`,
            "invalid_evidence_reference",
            "Text evidence blockId must reference a declared Chart or Table block.",
          );
        if (!source.datasetIds?.includes(target.datasetId))
          return fail(
            `${blockNodePath(view, node)}.evidence.${refIndex}.blockId`,
            "invalid_evidence_reference",
            "Referenced Chart or Table datasetId must be listed in the cited source datasetIds.",
          );
      }
    }
  }
  const nodes = view.blocks.flatMap((node) =>
    node.type === "Section" ? [node, ...node.children] : [node],
  );
  if (
    !unique(nodes.map((n) => n.id)) ||
    datasets.size !== view.datasets.length ||
    !unique(view.controls.map((c) => c.id)) ||
    !unique(view.actions.map((a) => a.id))
  )
    return fail(
      "$",
      "invalid_collection_bounds",
      "IDs must be unique within each collection of blocks, datasets, controls, and actions.",
    );
  for (const node of leaves) {
    if (node.failedData && node.pendingData)
      return fail(
        blockNodePath(view, node),
        "invalid_block_structure",
        "A block cannot be pending and failed at the same time.",
      );
    if (node.type === "Timeline" && !unique(node.items.map((item) => item.id)))
      return fail(
        `${blockNodePath(view, node)}.items`,
        "invalid_block_structure",
        "Timeline item IDs must be unique.",
      );
    if (node.type === "Table" && node.presentation && node.columns.length < 2)
      return fail(
        `${blockNodePath(view, node)}.columns`,
        "invalid_block_structure",
        "Table with comparison or cards presentation requires at least 2 columns.",
      );
    if (node.type === "Workflow") {
      const blank = !node.nodes.length && !node.edges.length;
      if (
        !((node.pendingData || node.failedData) && blank) &&
        (node.nodes.length < 2 || !node.edges.length || !validWorkflow(node))
      )
        return fail(
          blockNodePath(view, node),
          "invalid_workflow_graph",
          "Workflow must form a valid acyclic graph starting from a single trigger node unless pendingData or failedData is true with empty nodes and edges.",
        );
    }
    if ("items" in node && !node.items.length && !node.pendingData && !node.failedData)
      return fail(
        `${blockNodePath(view, node)}.items`,
        "empty_block_items",
        "Block items cannot be empty unless pendingData or failedData is true.",
      );
  }
  for (const [index, n] of view.blocks.entries()) {
    if (
      n.type === "Section" &&
      n.layout === "tabs" &&
      ((!streaming && n.children.length < 2) || n.children.some((child) => !child.title))
    )
      return fail(
        `ui.${index}.children`,
        "invalid_tabs_section",
        "A Section with layout 'tabs' requires at least 2 children and every child must have a title.",
      );
  }
  for (const [dIndex, data] of view.datasets.entries()) {
    if (data.periodRollup && !validPeriodRollup(view, data))
      return fail(
        `datasets.${dIndex}.periodRollup`,
        "invalid_period_rollup",
        "Dataset periodRollup references or derived column definitions are invalid.",
      );
    if (!unique(data.columns.map((c) => c.key)) || !unique(data.rows.map((r) => r.rowId)))
      return fail(
        `datasets.${dIndex}`,
        "duplicate_dataset_keys",
        "Dataset column keys and rowId values must be unique.",
      );
    if (
      data.columns.some(
        (c) => (c.additive !== undefined || c.format !== undefined) && c.type !== "number",
      )
    )
      return fail(
        `datasets.${dIndex}.columns`,
        "invalid_column_attributes",
        "Only columns with type 'number' may specify additive or format.",
      );
    for (const [rIndex, row] of data.rows.entries()) {
      if (Object.keys(row.values).length !== data.columns.length)
        return fail(
          `datasets.${dIndex}.rows.${rIndex}.values`,
          "row_column_mismatch",
          "Every dataset row must provide values matching the declared columns 1:1.",
        );
      for (const col of data.columns) {
        if (!Object.hasOwn(row.values, col.key))
          return fail(
            `datasets.${dIndex}.rows.${rIndex}.values`,
            "row_column_mismatch",
            "Every dataset row must contain every declared column key.",
          );
        const value = row.values[col.key];
        if (value === null) {
          if (!col.nullable)
            return fail(
              `datasets.${dIndex}.rows.${rIndex}.values`,
              "null_not_allowed",
              "Row contains null for a column declared with nullable: false.",
            );
          continue;
        }
        if (
          col.type === "date"
            ? typeof value !== "string" || !isViewDate(value)
            : typeof value !== col.type
        )
          return fail(
            `datasets.${dIndex}.rows.${rIndex}.values`,
            "invalid_cell_type",
            "Row cell value does not match the declared column type or YYYY-MM-DD date format.",
          );
      }
    }
  }
  for (const node of leaves) {
    if (!("datasetId" in node)) continue;
    const data = datasets.get(node.datasetId);
    if (!data)
      return fail(
        `${blockNodePath(view, node)}.datasetId`,
        "missing_dataset",
        "Block datasetId does not match any declared dataset.",
      );
    const basePath = blockNodePath(view, node);
    if (
      !validDataLeaf(node, data, datasets, leavesById, leaves, warnings, (subPath, code, message) =>
        fail(subPath ? `${basePath}.${subPath}` : basePath, code, message),
      )
    )
      return false;
  }
  const dimensions = view.controls.filter((item) => item.kind === "dimension");
  if (dimensions.length > 1)
    return fail(
      "controls",
      "invalid_dimension_control",
      "At most one dimension switcher control is allowed per view.",
    );
  for (const item of dimensions) {
    const cIndex = view.controls.indexOf(item);
    const target = datasets.get(item.datasetId);
    if (
      !target ||
      !unique(item.options.map((o) => o.datasetId)) ||
      item.options[0].datasetId !== item.datasetId
    )
      return fail(
        `controls.${cIndex}`,
        "invalid_dimension_control",
        "Dimension control must target a declared dataset, list it first in options, and use unique option datasetIds.",
      );
    const alternatives = new Set(item.options.slice(1).map((o) => o.datasetId));
    if (
      leaves.some(
        (n) =>
          ("datasetId" in n && alternatives.has(n.datasetId)) ||
          (n.type === "Chart" &&
            n.link &&
            (alternatives.has(n.link.datasetId) ||
              (n.datasetId === item.datasetId && n.link.datasetId !== item.datasetId) ||
              (n.link.datasetId === item.datasetId && n.datasetId !== item.datasetId))),
      ) ||
      view.controls.some(
        (c) =>
          c.kind === "filter" && localFilterTargets(c).some((t) => alternatives.has(t.datasetId)),
      )
    )
      return fail(
        `controls.${cIndex}.options`,
        "invalid_dimension_control",
        "Alternative dimension option datasets cannot be referenced directly by blocks, chart links, or filters.",
      );
    const targetColsJson = JSON.stringify(target.columns);
    const affectedLeaves = leaves.filter(
      (n)                                                 =>
        "datasetId" in n && n.datasetId === target.id,
    );
    const affectedFilters = view.controls.filter(
      (c)                                            =>
        c.kind === "filter" &&
        (reportFilterSources(c).some((t) => t.datasetId === target.id) || Boolean(c.queryOnApply)),
    );
    for (const option of item.options.slice(1)) {
      const alt = datasets.get(option.datasetId);
      if (!alt || JSON.stringify(alt.columns) !== targetColsJson)
        return fail(
          `controls.${cIndex}.options`,
          "invalid_dimension_control",
          "All dimension option datasets must share identical column schemas.",
        );
      const swapped          = { ...alt, id: target.id };
      const swappedDatasets = new Map(datasets).set(target.id, swapped);
      for (const node of affectedLeaves) {
        const basePath = blockNodePath(view, node);
        let detail                             ;
        if (
          !validDataLeaf(
            node,
            swapped,
            swappedDatasets,
            leavesById,
            leaves,
            warnings,
            (subPath, code, message) => {
              detail = {
                path: subPath ? `${basePath}.${subPath}` : basePath,
                code,
                message,
              };
              return false;
            },
          )
        )
          return fail(
            detail?.path ?? basePath,
            "invalid_dimension_control",
            detail?.message ?? "维度切换备选数据集未通过组件的数据约束校验。",
          );
      }
      for (const filter of affectedFilters) {
        if (
          validFilterControl(
            view.controls.flatMap((c) =>
              c.kind === "filter" && c.queryOnApply?.reports ? [c.queryOnApply.reports] : [],
            )[0],
            filter,
            swappedDatasets,
          ) !== true
        )
          return fail(
            `controls.${view.controls.indexOf(filter)}`,
            "invalid_dimension_control",
            "Alternative dimension option dataset failed filter control constraints.",
          );
      }
    }
  }
  const queriedDates = view.controls.flatMap((item) =>
    item.kind === "filter" && item.queryOnApply ? [item.queryOnApply] : [],
  );
  const reportFilterCount = view.controls.filter(
    (item) => item.kind === "filter" && item.reportTargets,
  ).length;
  if (reportFilterCount > 5)
    return fail("controls", "invalid_filter_control", "At most five filters may target reports.");
  const dateReports = queriedDates[0]?.reports;

  if (queriedDates.length > 1)
    return fail(
      "controls",
      "invalid_filter_control",
      "At most one filter control may specify queryOnApply.",
    );
  for (const [cIndex, item] of view.controls.entries()) {
    if (item.kind === "dimension") continue;
    if (item.kind === "filter") {
      const validation = validFilterControl(dateReports, item, datasets);
      if (validation !== true) {
        if (validation)
          return fail(
            `controls.${cIndex}.${validation.field}`,
            "invalid_filter_control",
            validation.message,
          );
        return fail(
          `controls.${cIndex}`,
          "invalid_filter_control",
          "Filter control dataset, column type, select cardinality, or dateRange configuration is invalid.",
        );
      }
    } else {
      if (
        (item.type === "select" && (!item.options || !unique(item.options))) ||
        (item.type !== "select" && item.options) ||
        ((item.min !== undefined || item.max !== undefined) && item.type !== "number") ||
        (item.min !== undefined && item.max !== undefined && item.min > item.max) ||
        (item.maxLength !== undefined && item.type !== "text")
      )
        return fail(
          `controls.${cIndex}`,
          "invalid_parameter_control",
          "Parameter control options, numeric min/max bounds, or maxLength do not match the parameter type.",
        );
    }
  }
  for (const [aIndex, item] of view.actions.entries()) {
    const table = item.tableId ? leavesById.get(item.tableId) : undefined;
    const validAction =
      (!item.tableId || (table?.type === "Table" && table.selection !== "none")) &&
      unique(item.parameterIds) &&
      item.parameterIds.every((pid) =>
        view.controls.some((c) => c.id === pid && c.kind === "parameter"),
      );
    if (!validAction)
      return fail(
        `actions.${aIndex}`,
        "invalid_action_reference",
        "Action tableId must reference a selectable Table and parameterIds must uniquely reference parameter controls.",
      );
  }
  return true;
}

function validPeriodRollup(view                 , target         ) {
  const rollup = target.periodRollup ;
  if (target.rows.length || !unique(rollup.groupBy)) return false;
  const date = view.controls.find((c) => c.id === rollup.dateFilterId);
  if (date?.kind !== "filter" || date.type !== "dateRange" || !date.requireDateRange) return false;
  const source = view.datasets.find((d) => d.id === date.datasetId);
  if (!source || source.periodRollup || localFilterColumns(date, source.id).length !== 1)
    return false;
  const sourceColumns = new Map(source.columns.map((c) => [c.key, c]));
  const targetColumns = new Map(target.columns.map((c) => [c.key, c]));
  const hasString = (key        ) => sourceColumns.get(key)?.type === "string";
  const hasMeasure = (key        ) => {
    const col = sourceColumns.get(key);
    return col?.type === "number" && col.additive === true;
  };
  const filters = rollup.filterIds ?? [];
  const isSourceSelect = (key        , col         ) => {
    const c = view.controls.find((c) => c.id === key);
    if (c?.kind !== "filter" || c.type !== "select") return false;
    const columns = localFilterColumns(c, source.id);
    return col ? !c.tagSeparator && columns.length === 1 && columns[0] === col : columns.length > 0;
  };
  if (!unique(filters) || filters.some((key) => !isSourceSelect(key))) return false;
  const { match, recordCount, label: labels, order } = rollup;
  if (
    match &&
    (!hasString(match.column) ||
      (match.overrideFilterId &&
        (match.exclude || !isSourceSelect(match.overrideFilterId, match.column))))
  )
    return false;
  if (
    match?.defaultOnlyColumns &&
    (!match.overrideFilterId || match.defaultOnlyColumns.some((key) => !hasMeasure(key)))
  )
    return false;
  if (recordCount && !hasMeasure(recordCount)) return false;
  if (rollup.retainGroups && !rollup.groupBy.length) return false;
  if (order && !targetColumns.has(order.column)) return false;
  if (
    labels &&
    (!hasString(labels.name) ||
      !hasString(labels.identifier) ||
      !rollup.groupBy.includes(labels.identifier) ||
      targetColumns.get(labels.key)?.type !== "string")
  )
    return false;

  const previous = rollup.previousColumns ?? {};
  const ratios = rollup.ratios ?? [];
  const scales = rollup.scaledColumns ?? [];
  const calculated = [
    ...Object.keys(previous),
    ...ratios.map(({ key }) => key),
    ...scales.map(({ key }) => key),
    ...(labels ? [labels.key] : []),
  ];
  if (
    !unique(calculated) ||
    calculated.some((k) => !targetColumns.has(k) || rollup.groupBy.includes(k))
  )
    return false;
  if (
    rollup.groupBy.some((key) => {
      const col = sourceColumns.get(key);
      return (
        !col ||
        col.nullable ||
        !["date", "string"].includes(col.type) ||
        targetColumns.get(key)?.type !== col.type
      );
    })
  )
    return false;
  if (
    Object.entries(previous).some(
      ([k, m]) => targetColumns.get(k)?.type !== "number" || !hasMeasure(m),
    ) ||
    scales.some(
      ({ key, column }) => targetColumns.get(key)?.type !== "number" || !hasMeasure(column),
    ) ||
    ratios.some(
      ({ key, numerator, denominator }) =>
        targetColumns.get(key)?.type !== "number" ||
        !hasMeasure(numerator) ||
        !hasMeasure(denominator),
    )
  )
    return false;
  return target.columns.every(
    (col) =>
      rollup.groupBy.includes(col.key) ||
      (col.nullable &&
        (calculated.includes(col.key) || (hasMeasure(col.key) && col.type === "number"))),
  );
}

function toLeafBlock({ _type, ...props }               )            {
  return { ...props, type: _type }             ;
}

const dictionaryFields = new Set([
  "previousColumns",
  "values",
  "comboTypes",
  "columnLabels",
  "badgeColumns",
]);
function diagnosticPath(path               ) {
  const parts                      = [];
  for (const part of path) {
    if (typeof part === "symbol") continue;
    parts.push(part);
    if (typeof part === "string" && dictionaryFields.has(part) && parts.length < path.length) {
      parts.push("*");
      break;
    }
  }
  return parts.join(".") || "$";
}

const SAFE_EXPECTED_TYPES = new Set([
  "string",
  "number",
  "int",
  "boolean",
  "array",
  "object",
  "record",
  "tuple",
  "null",
  "never",
]);

function safeLastPathField(path               )                     {
  for (let i = 0; i < path.length; i++) {
    const part = path[i];
    if (typeof part === "string" && dictionaryFields.has(part) && i + 1 < path.length) {
      return undefined;
    }
  }
  const last = path.at(-1);
  return typeof last === "string" && !dictionaryFields.has(last) ? last : undefined;
}

function formatStaticOptions(candidates           )           {
  return candidates
    .filter(
      (v)                                 =>
        typeof v === "string" || typeof v === "number" || typeof v === "boolean",
    )
    .slice(0, 30)
    .map((v) => JSON.stringify(v));
}

function staticZodIssueMessage(issue                  )         {
  const meta = issue                                      ;
  switch (issue.code          ) {
    case "invalid_type": {
      const expected = typeof meta.expected === "string" ? meta.expected : "";
      const expectedLabel = SAFE_EXPECTED_TYPES.has(expected) ? expected : "有效值";
      if (expected === "never") return "该字段在当前组件中禁止传入。";
      const isMissing =
        typeof issue.message === "string" && issue.message.endsWith("received undefined");
      const fieldName = safeLastPathField(issue.path);
      if (isMissing) {
        return fieldName
          ? `缺少必填字段「${fieldName}」，期望类型：${expectedLabel}。`
          : `缺少必填字段，期望类型：${expectedLabel}。`;
      }
      return SAFE_EXPECTED_TYPES.has(expected)
        ? `字段类型不匹配，期望 ${expected}。`
        : "字段类型与 Schema 要求不匹配。";
    }
    case "unrecognized_keys": {
      const keys = Array.isArray(meta.keys)
        ? meta.keys
            .filter((k)              => typeof k === "string" && k.length <= 120)
            .slice(0, 10)
        : [];
      return keys.length
        ? `存在未知字段：${keys.join("、")}（严格模式不允许未声明的字段）。`
        : "对象包含严格模式不允许的未知字段。";
    }
    case "invalid_union": {
      if (issue.path.at(-1) === "_type") {
        const nodes = issue.path.includes("children") ? reportNodeSchemas : reportComponentSchemas;
        return "请选择有效的组件 _type：" + Object.keys(nodes).join("、") + "。";
      }
      if (Array.isArray(meta.options) && meta.options.length) {
        const formatted = formatStaticOptions(meta.options);
        const discriminator =
          typeof meta.discriminator === "string" ? meta.discriminator : undefined;
        if (formatted.length) {
          return discriminator
            ? `字段「${discriminator}」取值无效或缺失，可选值：${formatted.join("、")}。`
            : `取值不匹配允许的联合选项：${formatted.join("、")}。`;
        }
      }
      if (issue.path.at(-1) === "options" && issue.path[0] === "ui") {
        return "select 的 options 必须为非空字符串数组（string[]）或 { label, value } 对象数组。";
      }
      if (issue.path.includes("rows") && issue.path.includes("values")) {
        return "单元格值必须为有限数字、字符串、布尔值或 null。";
      }
      return "取值不匹配任一允许的组件或联合结构。";
    }
    case "invalid_enum_value":
    case "invalid_value": {
      if (issue.path.length === 1 && issue.path[0] === "kind")
        return '根节点的 kind 必须为 "interactive"，数据来源请写在 sources 中。';
      if (issue.path[0] === "sources" && issue.path.length === 3 && issue.path[2] === "kind")
        return 'sources[].kind 必须为 "query"、"user" 或 "suggestion"。';
      const rawCandidates = Array.isArray(meta.values)
        ? meta.values
        : Array.isArray(meta.options)
          ? meta.options
          : [];
      const formatted = formatStaticOptions(rawCandidates);
      return formatted.length
        ? `取值不在允许的枚举范围内，可选值：${formatted.join("、")}。`
        : "取值不在允许的枚举或字面量候选范围内。";
    }
    case "too_small": {
      const min =
        typeof meta.minimum === "number" && Number.isFinite(meta.minimum) ? meta.minimum : null;
      if (min !== null) {
        const inclusive = meta.inclusive !== false;
        if (meta.origin === "array") return `数组元素不能少于 ${min} 个。`;
        if (meta.origin === "string") return `字符串长度不能少于 ${min} 个字符。`;
        if (meta.origin === "number" || meta.origin === "int")
          return `数值必须${inclusive ? "大于或等于" : "大于"} ${min}。`;
      }
      return "取值低于允许的最小限制。";
    }
    case "too_big": {
      const max =
        typeof meta.maximum === "number" && Number.isFinite(meta.maximum) ? meta.maximum : null;
      if (max !== null) {
        const inclusive = meta.inclusive !== false;
        if (meta.origin === "array") return `数组元素不能超过 ${max} 个。`;
        if (meta.origin === "string") return `字符串长度不能超过 ${max} 个字符。`;
        if (meta.origin === "number" || meta.origin === "int")
          return `数值必须${inclusive ? "小于或等于" : "小于"} ${max}。`;
      }
      return "取值超出允许的最大限制。";
    }
    case "invalid_format":
      return typeof meta.pattern === "string"
        ? `字符串格式不匹配要求（正则：${meta.pattern}）。`
        : "字符串格式不符合标识符、日期或协议格式要求。";
    case "not_multiple_of":
      return typeof meta.divisor === "number"
        ? `数值必须是 ${meta.divisor} 的整数倍。`
        : "数值不满足步长约束。";
    case "custom":
      return typeof issue.message === "string" && issue.message && issue.message !== "Invalid input"
        ? issue.message
        : "取值未通过自定义 Schema 校验（请检查标识符、日期、URL 安全性或字段规则）。";
    default:
      return "字段未通过 A2UI v3 Schema 校验。";
  }
}

export function parseInteractiveView(input         )              {
  return parseView(input, false);
}

export function parseStreamingView(input         )              {
  return parseView(input, true);
}

function parseView(input         , streaming         )              {
  try {
    const serialized = typeof input === "string" ? input : JSON.stringify(input);
    if (typeof serialized !== "string") return { ok: false, reason: "invalid" };
    if (new TextEncoder().encode(serialized).length > getInteractiveViewMaxBytes())
      return { ok: false, reason: "too_large" };
    const raw          = typeof input === "string" ? JSON.parse(input) : input;
    const parsed = (streaming ? streamingWireSchema : interactiveReportWireSchema).safeParse(raw);
    if (!parsed.success) {
      const issues                    = parsed.error.issues.slice(0, 6).map((issue) => ({
        path: diagnosticPath(issue.path),
        code: issue.code,
        message: staticZodIssueMessage(issue),
      }));
      return { ok: false, reason: "invalid", issues };
    }
    const { ui, ...envelope } = parsed.data;
    const view                  = {
      ...envelope,
      blocks: ui.map((node)        => {
        if (node._type === "Section") {
          const { _type: _, children, ...rest } = node;
          return { ...rest, type: "Section", children: children.map(toLeafBlock) };
        }
        return toLeafBlock(node);
      }),
    };
    const warnings = new Set        ();
    const issues                    = [];
    if (!validReferences(view, warnings, issues, streaming))
      return { ok: false, reason: "invalid_reference", ...(issues.length ? { issues } : {}) };
    return warnings.size > 0 ? { ok: true, view, warnings: [...warnings] } : { ok: true, view };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function isSqlLocalTimestamp(value         )                  {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?$/.test(value) &&
    isViewDate(value.slice(0, 10))
  );
}

export function queryProofWire(view                 ) {
  const { blocks, ...envelope } = view;
  const node = ({ type, ...props }           ) => ({ ...props, _type: type });
  return {
    ...envelope,
    ui: blocks.map((block) => {
      if (block.type !== "Section") return node(block);
      const { type, children, ...props } = block;
      return { ...props, _type: type, children: children.map(node) };
    }),
  };
}
