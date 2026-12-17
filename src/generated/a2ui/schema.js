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
const formIdentifier = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .refine((value) => value !== "prototype" && !Object.hasOwn(Object.prototype, value));
const formField = z
  .object({
    key: formIdentifier,
    label,
    type: z.enum(["text", "textarea", "number", "date", "select"]),
    required: z.boolean().optional(),
    defaultValue: z.union([text, z.number().finite()]).optional(),
    options: z
      .array(
        z
          .string()
          .min(1)
          .max(4000)
          .refine((option) => !!option.trim()),
      )
      .min(1)
      .optional(),
    exclusiveMinimum: z.number().finite().optional(),
  })
  .strict()
  .refine((field) => {
    const { type, defaultValue, options, exclusiveMinimum } = field;
    if (type !== "number" && exclusiveMinimum !== undefined) return false;
    if (type === "select") {
      return (
        !!options &&
        unique(options) &&
        (defaultValue === undefined ||
          (typeof defaultValue === "string" && options.includes(defaultValue)))
      );
    }
    if (options !== undefined) return false;
    if (defaultValue === undefined) return true;
    if (type === "number")
      return (
        typeof defaultValue === "number" &&
        (exclusiveMinimum === undefined || defaultValue > exclusiveMinimum)
      );
    if (typeof defaultValue !== "string") return false;
    return type !== "date" || isViewDate(defaultValue);
  });
const recordForm = z
  .object({
    id,
    pendingData: z.never().optional(),
    failedData: z.never().optional(),
    title: label,
    sceneId: formIdentifier,
    tableName: formIdentifier,
    fields: z
      .array(formField)
      .min(1)
      .max(200)
      .refine((fields) => unique(fields.map((field) => field.key))),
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
  children: z.array(componentLeaf).min(1).max(29),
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
      .min(1)
      .max(10),
    datasets: z.array(dataset).default([]),
    controls: z.array(control).max(10).default([]),
    ui: z.array(componentNode).min(1).max(30),
    actions: z.array(action).max(3),
  })
  .strict();
const streamingWireSchema = interactiveReportWireSchema.extend({
  sources: z.array(interactiveReportWireSchema.shape.sources.element).max(10),
  ui: z
    .array(
      z.discriminatedUnion("_type", [
        ...componentLeaf.options,
        reportSectionNodeSchema.extend({ children: z.array(componentLeaf).max(29) }),
      ]),
    )
    .min(1)
    .max(30),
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

function validAnalysisChart(
  node                                       ,
  data         ,
  warnings              ,
)          {
  if (isAdvancedChart(node.chartType)) return validAdvancedChart(node, data);
  if (node.bounds || node.series.length !== 1 || node.annotations?.length) return false;
  const col = (key         ) => data.columns.find((c) => c.key === key);
  const key = node.series[0];
  if (
    node.chartType !== "funnel" &&
    node.chartType !== "retention" &&
    (node.definition || node.window)
  )
    return false;
  if (node.chartType === "retention" && node.window) return false;
  if (node.chartType === "scatter") {
    for (const field of [node.pointLabel?.column, node.pointColorBy]) {
      if (field && !["string", "date"].includes(col(field)?.type ?? "")) return false;
    }
    const size = node.bubbleSize;
    if (
      size &&
      (col(size)?.type !== "number" ||
        col(size)?.format === "percent" ||
        data.rows.some((row) => Number(row.values[size]) < 0))
    )
      return false;
    return !node.y && !node.statusColumn && !node.cohortSize && !node.definition && !node.window;
  }
  if (node.chartType === "funnel" || node.chartType === "ranking") {
    if (node.y || node.statusColumn || node.cohortSize) return false;
    if (node.chartType === "funnel") {
      if (!node.definition?.trim() || !node.window || col(key)?.format === "percent") return false;
      const values = data.rows.map((row) => row.values[key]);
      if (
        values.some((v) => v !== null && (typeof v !== "number" || v < 0 || !Number.isInteger(v)))
      )
        return false;
      const known = values.filter((v)              => typeof v === "number");
      if (known.some((v, i) => i > 0 && v > known[i - 1]))
        warnings?.add(`Funnel chart "${node.id}" has non-monotonic stage counts.`);
    }
    return true;
  }
  if (
    !node.y ||
    !["string", "date"].includes(col(node.y)?.type ?? "") ||
    data.rows.some((r) => r.values[node.y ] === null)
  )
    return false;
  if (
    new Set(data.rows.map((r) => r.values[node.x])).size *
      new Set(data.rows.map((r) => r.values[node.y ])).size >
    1000
  )
    return false;
  if (!unique(data.rows.map((r) => JSON.stringify([r.values[node.x], r.values[node.y ]]))))
    return false;
  if (node.chartType === "heatmap")
    return !node.statusColumn && !node.cohortSize && !node.definition && !node.window;
  if (
    col(key)?.format !== "percent" ||
    col(node.statusColumn)?.type !== "string" ||
    col(node.cohortSize)?.type !== "number" ||
    !node.definition?.trim()
  )
    return false;
  const sizes = new Map                ();
  for (const row of data.rows) {
    const value = row.values[key],
      status = row.values[node.statusColumn ],
      size = row.values[node.cohortSize ];
    if (typeof size !== "number" || size < 0 || !Number.isInteger(size)) return false;
    const cohort = String(row.values[node.x]);
    if (sizes.has(cohort) && sizes.get(cohort) !== size) return false;
    sizes.set(cohort, size);
    if (status === "observed") {
      if (size === 0 || typeof value !== "number" || value < 0 || value > 1) return false;
    } else if (
      !["pending", "no-cohort", "missing"].includes(String(status)) ||
      value !== null ||
      (status === "no-cohort") !== (size === 0)
    )
      return false;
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

export function reportFilterSources(control                                      ) {
  const sources = [{ datasetId: control.datasetId, column: control.column }];
  for (const target of control.reportTargets ?? []) {
    if (target.optionColumn)
      sources.push({ datasetId: target.datasetId, column: target.optionColumn });
  }
  return sources;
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

function validChartBlock(
  node                                       ,
  data         ,
  columns                     ,
  datasets                      ,
  leaves             ,
  warnings              ,
)          {
  const calendar = node.chartType === "calendar-heatmap";
  const rankTrend = node.chartType === "rank-trend";
  if (
    (calendar || rankTrend) &&
    (columns.get(node.x)?.type !== "date" ||
      data.periodRollup ||
      node.link ||
      node.annotations?.length ||
      (calendar &&
        (node.series.length !== 1 ||
          new Set(data.rows.map(({ values }) => String(values[node.x]).slice(0, 7))).size > 12)) ||
      (rankTrend &&
        (node.series.length > 4 ||
          node.unit ||
          !validRankWeeks(data.rows, node.x) ||
          node.series.some((key) => columns.get(key)?.format === "percent"))) ||
      data.rows.some(({ values }) =>
        node.series.some((key) => {
          const value = values[key];
          return (
            typeof value === "number" &&
            (calendar ? value < 0 : !Number.isSafeInteger(value) || value < 1)
          );
        }),
      ))
  )
    return false;
  if (node.rangeBand) {
    const { lower, upper } = node.rangeBand;
    const [actual] = node.series;
    const format = columns.get(actual)?.format ?? "number";
    if (
      node.chartType !== "line" ||
      node.series.length !== 1 ||
      columns.get(node.x)?.type !== "date" ||
      node.metricComparison ||
      data.periodRollup ||
      !unique([actual, lower, upper]) ||
      [lower, upper].some((key) => {
        const column = columns.get(key);
        return column?.type !== "number" || (column.format ?? "number") !== format;
      }) ||
      data.rows.some(({ values }) => {
        const low = values[lower];
        const high = values[upper];
        return typeof low === "number" && typeof high === "number" && low > high;
      })
    )
      return false;
  }
  if (
    node.chartType === "dumbbell" &&
    (node.series.length !== 2 || node.annotations?.length || node.link)
  )
    return false;
  if (node.chartType === "target-bar" && (node.series.length !== 2 || node.annotations?.length))
    return false;
  if (node.chartType === "dual-axis-combo") {
    const units = node.axisUnits;
    if (
      !units ||
      node.series.length !== 2 ||
      units[0].trim().toLowerCase() === units[1].trim().toLowerCase() ||
      node.unit ||
      node.annotations?.length ||
      node.series.some(
        (key, index) => (columns.get(key)?.format === "percent") !== (units[index] === "%"),
      )
    )
      return false;
  } else if (node.axisUnits) {
    return false;
  }
  if (node.chartType === "combo") {
    if (
      !node.lineSeries ||
      node.series.length > 4 ||
      node.lineSeries.length >= node.series.length ||
      !unique(node.lineSeries) ||
      node.lineSeries.some((key) => !node.series.includes(key))
    )
      return false;
  } else if (node.lineSeries) {
    return false;
  }
  if (
    node.horizontalBarValueLabel &&
    (node.chartType !== "horizontal-bar" ||
      node.horizontalBarDetails ||
      node.series.length !== 1 ||
      node.horizontalBarValueLabel.column === node.series[0] ||
      columns.get(node.horizontalBarValueLabel.column)?.type !== "number")
  )
    return false;
  if (node.chartType === "treemap" || node.chartType === "pareto") {
    const [series] = node.series;
    const column = columns.get(series);
    const known = data.rows.flatMap(({ values }) =>
      typeof values[series] === "number" ? [values[series]] : [],
    );
    if (
      node.series.length !== 1 ||
      column?.additive !== true ||
      column.format === "percent" ||
      node.annotations?.length ||
      known.some((value) => value < 0) ||
      (node.chartType === "treemap" && known.filter((value) => value > 0).length > 24) ||
      !Number.isFinite(known.reduce((sum, value) => sum + value, 0))
    )
      return false;
  }
  if (node.metricComparison) {
    const { options, defaults } = node.metricComparison;
    const ids = options.map((m) => m.id);
    if (
      node.chartType !== "line" ||
      node.link ||
      node.annotations?.length ||
      ids.includes(node.x) ||
      !unique(ids) ||
      !unique(defaults) ||
      defaults.some((key) => !ids.includes(key)) ||
      options.some((m) =>
        (m.operation === "value" ? [m.column] : [m.numerator, m.denominator]).some(
          (key) => columns.get(key)?.type !== "number",
        ),
      )
    )
      return false;
  }
  if (node.horizontalBarDetails) {
    const { thresholds, toneColumn, projectedColumn, labelColumn, valueLabel } =
      node.horizontalBarDetails;
    const [mKey] = node.series;
    if (
      node.chartType !== "horizontal-bar" ||
      data.periodRollup ||
      node.series.length !== 1 ||
      node.annotations?.length ||
      !unique((thresholds ?? []).map(({ value }) => value)) ||
      (valueLabel && columns.get(valueLabel.column)?.type !== "number") ||
      (toneColumn && columns.get(toneColumn)?.type !== "string") ||
      (labelColumn && columns.get(labelColumn)?.type !== "string") ||
      (projectedColumn &&
        (columns.get(projectedColumn)?.type !== "number" ||
          (columns.get(projectedColumn)?.format ?? "number") !==
            (columns.get(mKey)?.format ?? "number") ||
          projectedColumn === mKey)) ||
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
    )
      return false;
  }
  if (node.selectionKey && (node.chartType !== "scatter" || !node.link)) return false;
  if (
    (node.bubbleSize || node.referenceLines || node.pointLabel || node.pointColorBy) &&
    node.chartType !== "scatter"
  )
    return false;
  if (
    !isAnalysisChart(node.chartType) &&
    (node.bounds ||
      node.y ||
      node.statusColumn ||
      node.cohortSize ||
      node.definition ||
      node.window)
  )
    return false;
  if (isAnalysisChart(node.chartType) && !validAnalysisChart(node, data, warnings)) return false;
  const rightSet = node.rightSeries ? new Set(node.rightSeries) : undefined;
  const leftSeries = rightSet ? node.series.filter((key) => !rightSet.has(key)) : node.series;
  if (
    node.rightSeries &&
    (!CARTESIAN_COMBO_CHARTS.has(node.chartType) ||
      node.metricComparison ||
      !unique(node.rightSeries) ||
      node.rightSeries.some((key) => !node.series.includes(key)) ||
      leftSeries.length === 0)
  )
    return false;
  if (
    node.comboTypes &&
    (!CARTESIAN_COMBO_CHARTS.has(node.chartType) ||
      node.metricComparison ||
      Object.keys(node.comboTypes).some((key) => !node.series.includes(key)))
  )
    return false;
  if (node.markLines) {
    if (!MARK_LINE_CHARTS.has(node.chartType)) return false;
    const xCol = columns.get(node.x);
    for (const ml of node.markLines) {
      if (ml.kind === "value") {
        if (ml.yAxis === "right" && !node.rightSeries?.length) return false;
      } else if (
        !xCol ||
        (xCol.type !== "string" && (xCol.type !== "date" || !isViewDate(ml.category)))
      )
        return false;
    }
  }
  if (COMPOSITION_CHARTS.has(node.chartType)) {
    if (
      node.series.some(
        (key) => columns.get(key)?.additive !== true || columns.get(key)?.format === "percent",
      ) ||
      node.annotations?.length ||
      data.rows.some(
        (row) =>
          node.series.some(
            (key) => typeof row.values[key] !== "number" || Number(row.values[key]) < 0,
          ) || !Number.isFinite(node.series.reduce((sum, key) => sum + Number(row.values[key]), 0)),
      )
    )
      return false;
    if (node.chartType === "donut") {
      if (
        node.series.length !== 1 ||
        !Number.isFinite(
          data.rows.reduce((sum, row) => sum + Number(row.values[node.series[0]]), 0),
        )
      )
        return false;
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
  )
    return false;
  if (
    !(node.chartType === "scatter" ? ["number"] : ["date", "string"]).includes(
      columns.get(node.x)?.type ?? "",
    ) ||
    !unique(node.series) ||
    node.series.some((key) => columns.get(key)?.type !== "number")
  )
    return false;
  if (node.link) {
    if (
      node.chartType === "scatter" &&
      (!node.selectionKey ||
        !["string", "date"].includes(columns.get(node.selectionKey)?.type ?? "") ||
        data.rows.some((r) => r.values[node.selectionKey ] === null) ||
        !unique(data.rows.map((r) => String(r.values[node.selectionKey ]))))
    )
      return false;
    const target = datasets.get(node.link.datasetId);
    const targetCol = target?.columns.find((c) => c.key === node.link .column);
    if (
      !targetCol ||
      targetCol.type !== columns.get(node.selectionKey ?? node.x)?.type ||
      (node.link.datasetId === data.id && node.link.column !== (node.selectionKey ?? node.x)) ||
      !leaves.some((l) => l.type === "Table" && l.datasetId === node.link .datasetId)
    )
      return false;
  }
  if (
    node.annotations?.some(
      (a) =>
        !node.series.includes(a.series) ||
        typeof data.rows.find((row) => row.rowId === a.rowId)?.values[a.series] !== "number",
    )
  )
    return false;
  return !(
    (node.chartType !== "scatter" && data.rows.some((row) => row.values[node.x] === null)) ||
    (!NON_UNIQUE_X_CHARTS.has(node.chartType) &&
      !unique(data.rows.map((row) => String(row.values[node.x]))))
  );
}

function validDataLeaf(
  node                                           ,
  data         ,
  datasets                      ,
  leavesById                        ,
  leaves             ,
  warnings              ,
)          {
  if (data.periodRollup) {
    const [group, ...otherGroups] = data.periodRollup.groupBy;
    if (
      node.type === "Chart" &&
      (!["line", "horizontal-bar"].includes(node.chartType) ||
        group !== node.x ||
        otherGroups.length ||
        node.annotations?.length)
    )
      return false;
    if (node.type === "Table" && node.presentation) return false;
    if (node.type === "Metrics" && group) return false;
  }
  const columns = new Map(data.columns.map((col) => [col.key, col]));
  if (node.type === "Table") {
    const displayedColumns = new Set(node.columns);
    if (node.groupBy && (node.presentation || columns.get(node.groupBy)?.type !== "string"))
      return false;
    if (node.presentation === "articles") {
      const config = node.cardConfig;
      if (!config || node.selection !== "none") return false;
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
      )
        return false;
    } else if (node.cardConfig) return false;
    if (node.columnSettings && (node.presentation || node.columns.length < 2)) return false;
    if (
      displayedColumns.size !== node.columns.length ||
      node.columns.some((key) => !columns.has(key))
    )
      return false;
    if (
      node.columnLabels &&
      (node.presentation ||
        Object.keys(node.columnLabels).some((key) => !displayedColumns.has(key)))
    )
      return false;
    if (node.shareColumns) {
      if (node.presentation || !unique(node.shareColumns)) return false;
      for (const key of node.shareColumns) {
        const col = columns.get(key);
        if (!displayedColumns.has(key) || col?.type !== "number" || col.format === "percent")
          return false;
      }
    }
    if (
      node.badgeColumns &&
      Object.keys(node.badgeColumns).some((key) => !displayedColumns.has(key) || !columns.has(key))
    )
      return false;
    if (node.linkColumns && node.presentation) return false;
    if (node.linkColumns && !Array.isArray(node.linkColumns)) {
      if (
        Object.keys(node.linkColumns).some(
          (key) => !displayedColumns.has(key) || columns.get(key)?.type !== "string",
        )
      )
        return false;
    } else if (node.linkColumns) {
      if (!unique(node.linkColumns.map((item) => item.column))) return false;
      for (const item of node.linkColumns) {
        if (!displayedColumns.has(item.column) || columns.get(item.column)?.type !== "string")
          return false;
        if (
          item.labelColumn !== undefined &&
          (!columns.has(item.labelColumn) || item.labelColumn === item.column)
        )
          return false;
        if (
          data.rows.some((row) => {
            const value = row.values[item.column];
            return value !== null && (typeof value !== "string" || !isSafeHttpUrl(value));
          })
        )
          return false;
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
      )
        return false;
      const parentData = datasets.get(parent.datasetId);
      if (
        keys.some(
          ({ source, target }) =>
            parentData?.columns.find(({ key }) => key === source)?.type !== "string" ||
            columns.get(target)?.type !== "string",
        )
      )
        return false;
    }
    return true;
  }
  if (node.type === "Chart")
    return validChartBlock(node, data, columns, datasets, leaves, warnings);
  if (!unique(node.items.map((item) => item.id))) return false;
  if (
    node.items.some(
      (item) =>
        item.comparison &&
        (item.operation === "value" ||
          item.operation !== item.comparison.operation ||
          ("format" in item ? item.format : undefined) !==
            ("format" in item.comparison ? item.comparison.format : undefined)),
    )
  )
    return false;
  for (const item of node.items) {
    if (!item.sparkline) continue;
    const { date, column } = item.sparkline;
    const series = columns.get(column);
    const percent = "format" in item && item.format === "percent";
    if (
      data.periodRollup ||
      item.operation === "countRows" ||
      columns.get(date)?.type !== "date" ||
      series?.type !== "number" ||
      (series.format === "percent") !== percent ||
      (item.operation === "sum" && column !== item.column) ||
      data.rows.some(({ values }) => values[date] === null) ||
      !unique(data.rows.map(({ values }) => String(values[date])))
    )
      return false;
  }
  for (const item of node.items.flatMap((i) => (i.comparison ? [i, i.comparison] : [i]))) {
    if (item.operation === "value") {
      if (groupValue(item, data).status === "error") return false;
      continue;
    }
    const keys =
      item.operation === "sum"
        ? [item.column]
        : item.operation === "ratioOfSums"
          ? [item.numerator, item.denominator]
          : [];
    if (keys.some((k) => columns.get(k)?.type !== "number" || columns.get(k)?.additive !== true))
      return false;
  }
  return true;
}

function validFilterControl(
  dateReports                                              ,
  item                                      ,
  datasets                      ,
)          {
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
    if (col?.type !== columnType) return false;
  }
  if (item.type === "select") {
    const values = reportFilterSources(item).flatMap(({ datasetId, column }) =>
      datasets.get(datasetId) .rows.map((row) => row.values[column]),
    );
    if (
      new Set(item.tagSeparator ? values.flatMap(splitReportTags) : values).size >
      getInteractiveFilterMaxOptions()
    )
      return false;
  }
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
    nodes.length > 30 ||
    !unique(nodes.map((n) => n.id)) ||
    datasets.size !== view.datasets.length ||
    !unique(view.controls.map((c) => c.id)) ||
    !unique(view.actions.map((a) => a.id)) ||
    view.datasets.reduce((sum, d) => sum + d.rows.length, 0) > getInteractiveViewMaxRows()
  )
    return fail(
      "$",
      "invalid_collection_bounds",
      `IDs across blocks, datasets, controls, and actions must be unique within each collection, total UI nodes must not exceed 30, and total rows across all datasets must not exceed ${getInteractiveViewMaxRows()}.`,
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
        if (col.format === "percent" && (typeof value !== "number" || value < 0 || value > 1))
          return fail(
            `datasets.${dIndex}.rows.${rIndex}.values`,
            "invalid_percent_range",
            "Column with format 'percent' requires numeric ratio values between 0 and 1 inclusive.",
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
    if (!validDataLeaf(node, data, datasets, leavesById, leaves, warnings))
      return fail(
        blockNodePath(view, node),
        "invalid_data_binding",
        "Block columns, chart axes/series rules, or metric operations are incompatible with the referenced dataset.",
      );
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
      view.controls.some((c) => c.kind === "filter" && alternatives.has(c.datasetId))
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
        c.kind === "filter" && (c.datasetId === target.id || Boolean(c.queryOnApply)),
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
        if (!validDataLeaf(node, swapped, swappedDatasets, leavesById, leaves, warnings))
          return fail(
            blockNodePath(view, node),
            "invalid_dimension_control",
            "Alternative dimension option dataset failed block data constraints.",
          );
      }
      for (const filter of affectedFilters) {
        if (
          !validFilterControl(
            view.controls.flatMap((c) =>
              c.kind === "filter" && c.queryOnApply?.reports ? [c.queryOnApply.reports] : [],
            )[0],
            filter,
            swappedDatasets,
          )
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
      if (!validFilterControl(dateReports, item, datasets))
        return fail(
          `controls.${cIndex}`,
          "invalid_filter_control",
          "Filter control dataset, column type, select cardinality, or dateRange configuration is invalid.",
        );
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
  if (!source || source.periodRollup) return false;
  const sourceColumns = new Map(source.columns.map((c) => [c.key, c]));
  const targetColumns = new Map(target.columns.map((c) => [c.key, c]));
  const hasString = (key        ) => sourceColumns.get(key)?.type === "string";
  const hasMeasure = (key        ) => {
    const col = sourceColumns.get(key);
    return col?.type === "number" && col.additive === true;
  };
  const filters = rollup.filterIds ?? [];
  const isSourceSelect = (key        , col         ) =>
    view.controls.some(
      (c) =>
        c.id === key &&
        c.kind === "filter" &&
        c.type === "select" &&
        c.datasetId === source.id &&
        (!col || (!c.tagSeparator && c.column === col)),
    );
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
]);

function staticZodIssueMessage(issue                  )         {
  const meta = issue                                      ;
  switch (issue.code) {
    case "invalid_type": {
      const expected = typeof meta.expected === "string" ? meta.expected : "";
      return SAFE_EXPECTED_TYPES.has(expected)
        ? `Expected ${expected} value.`
        : "Value type does not match the schema.";
    }
    case "unrecognized_keys":
      return "Object contains unrecognized properties not allowed by the strict schema.";
    case "invalid_union":
      if (issue.path.at(-1) === "_type") {
        const nodes = issue.path.includes("children") ? reportNodeSchemas : reportComponentSchemas;
        return "Choose a component _type: " + Object.keys(nodes).join(", ") + ".";
      }
      return "Value does not match any allowed component or variant schema.";
    case "invalid_value":
      if (issue.path.length === 1 && issue.path[0] === "kind")
        return 'Use "kind":"interactive" on the page root. Data origins belong in sources.';
      if (issue.path[0] === "sources" && issue.path.length === 3 && issue.path[2] === "kind")
        return "Use the original signed query source, user for user-supplied data, or suggestion for an example. For pending data use datasets[].query.mapping.";
      return "Value is not one of the allowed enum or literal options.";
    case "too_small": {
      const min =
        typeof meta.minimum === "number" && Number.isFinite(meta.minimum) ? meta.minimum : null;
      if (min !== null) {
        if (meta.origin === "array") return `Array must contain at least ${min} item(s).`;
        if (meta.origin === "string") return `String length must be at least ${min} character(s).`;
        if (meta.origin === "number" || meta.origin === "int")
          return `Number must be greater than or equal to ${min}.`;
      }
      return "Value is below the minimum allowed threshold.";
    }
    case "too_big": {
      const max =
        typeof meta.maximum === "number" && Number.isFinite(meta.maximum) ? meta.maximum : null;
      if (max !== null) {
        if (meta.origin === "array") return `Array must contain at most ${max} item(s).`;
        if (meta.origin === "string") return `String length must be at most ${max} character(s).`;
        if (meta.origin === "number" || meta.origin === "int")
          return `Number must be less than or equal to ${max}.`;
      }
      return "Value exceeds the maximum allowed limit.";
    }
    case "invalid_format":
      return "String does not match the required identifier, date, or format pattern.";
    case "not_multiple_of":
      return "Number does not satisfy the required step constraint.";
    case "custom":
      return "Value failed a custom schema constraint (check identifier syntax, URL safety, or field rules).";
    default:
      return "Field failed A2UI v3 schema validation.";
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
