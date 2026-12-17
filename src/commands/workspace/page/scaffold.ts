import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { optional, requireSafeId, safeIdPattern, WORKSPACE_SERVICE } from '../shared.js';
import { newExportPath, writeNewExport } from '../export-file.js';

const TEMPLATES = ['overview', 'comparison', 'drilldown', 'trend', 'review'] as const;
type ScaffoldTemplate = (typeof TEMPLATES)[number];

const DEFAULT_TITLES: Record<ScaffoldTemplate, string> = {
  overview: 'Performance Overview',
  comparison: 'Segment Comparison',
  drilldown: 'Summary & Drilldown',
  trend: 'Daily Trend Analysis',
  review: 'Record Review & Approval',
};

const col = (key: string, label: string, type: 'string' | 'date' | 'number', additive = false) =>
  additive
    ? { key, label, type, nullable: false, additive: true, format: 'number' }
    : { key, label, type, nullable: false };

const v3Envelope = (
  title: string,
  spec: {
    sources: Array<Record<string, unknown>>;
    datasets: Array<{ id: string; columns: Array<Record<string, unknown>> }>;
    controls?: Array<Record<string, unknown>>;
    ui: Array<Record<string, unknown>>;
  },
) => ({
  schemaVersion: 3,
  kind: 'interactive',
  title,
  sources: spec.sources,
  datasets: spec.datasets.map((d) => ({ ...d, rows: [] })),
  controls: spec.controls ?? [],
  ui: spec.ui,
  actions: [],
});

const pack = (ui: Record<string, unknown>, datasourceStubs: Array<Record<string, unknown>>) => ({
  ui,
  datasourceStub: datasourceStubs[0],
  datasourceStubs,
});

function buildScaffold(
  template: ScaffoldTemplate,
  titleOverride: string | undefined,
  locator?: { sceneId: string; tableName: string },
) {
  const title = titleOverride?.trim() || DEFAULT_TITLES[template];
  if (title.length > 120) throw new CliValidationError('--title must be 1 to 120 characters.');

  if (template === 'overview') {
    return pack(
      v3Envelope(title, {
        sources: [{ kind: 'user', description: 'Overview metrics and breakdown data' }],
        datasets: [{
          id: 'overview_data',
          columns: [col('date', 'Date', 'date'), col('segment', 'Segment', 'string'), col('spend', 'Spend', 'number', true), col('conversions', 'Conversions', 'number', true)],
        }],
        controls: [{ id: 'date_filter', kind: 'filter', type: 'dateRange', label: 'Date Range', datasetId: 'overview_data', column: 'date' }],
        ui: [
          { id: 'kpi_metrics', _type: 'Metrics', title: 'Key Metrics', datasetId: 'overview_data', items: [
            { id: 'total_spend', label: 'Total Spend', operation: 'sum', column: 'spend', format: 'number' },
            { id: 'total_conversions', label: 'Total Conversions', operation: 'sum', column: 'conversions', format: 'number' },
          ] },
          { id: 'overview_trend', _type: 'Chart', title: 'Daily Trend', datasetId: 'overview_data', chartType: 'line', x: 'date', series: ['spend', 'conversions'] },
          { id: 'overview_table', _type: 'Table', title: 'Segment Breakdown', datasetId: 'overview_data', columns: ['date', 'segment', 'spend', 'conversions'] },
        ],
      }),
      [{
        key: 'overview_source', datasetId: 'overview_data', kind: 'ae-report', projectId: 1,
        mapping: { reportId: 1, datasetId: 'overview_data', scope: 'detail', titles: ['Date', 'Segment', 'Spend', 'Conversions'], columns: { date: 0, segment: 1, spend: 2, conversions: 3 }, keyColumns: ['date', 'segment'] },
      }],
    );
  }

  if (template === 'comparison') {
    return pack(
      v3Envelope(title, {
        sources: [{ kind: 'user', description: 'Comparison breakdown dataset' }],
        datasets: [{
          id: 'comparison_data',
          columns: [col('segment', 'Segment', 'string'), col('metric_value', 'Value', 'number', true), col('baseline_value', 'Baseline', 'number', true)],
        }],
        ui: [
          { id: 'comparison_kpis', _type: 'Metrics', title: 'Comparison Totals', datasetId: 'comparison_data', items: [
            { id: 'current_total', label: 'Current Total', operation: 'sum', column: 'metric_value', format: 'number' },
            { id: 'baseline_total', label: 'Baseline Total', operation: 'sum', column: 'baseline_value', format: 'number' },
          ] },
          { id: 'comparison_chart', _type: 'Chart', title: 'Segment Comparison', datasetId: 'comparison_data', chartType: 'bar', x: 'segment', series: ['metric_value', 'baseline_value'] },
          { id: 'comparison_table', _type: 'Table', title: 'Comparison Details', datasetId: 'comparison_data', columns: ['segment', 'metric_value', 'baseline_value'] },
        ],
      }),
      [{ key: 'comparison_source', datasetId: 'comparison_data', kind: 'warehouse-sql', projectId: 1, sql: 'SELECT segment, metric_value, baseline_value FROM analytics_summary LIMIT 500' }],
    );
  }

  if (template === 'drilldown') {
    return pack(
      v3Envelope(title, {
        sources: [{ kind: 'user', description: 'Summary and linked detail datasets' }],
        datasets: [
          { id: 'summary_data', columns: [col('entity_id', 'Entity ID', 'string'), col('entity_name', 'Entity Name', 'string'), col('total_value', 'Total Value', 'number', true)] },
          { id: 'detail_data', columns: [col('entity_id', 'Entity ID', 'string'), col('item_name', 'Detail Item', 'string'), col('item_value', 'Item Value', 'number', true)] },
        ],
        ui: [
          { id: 'summary_kpis', _type: 'Metrics', title: 'Summary Totals', datasetId: 'summary_data', items: [
            { id: 'entity_count', label: 'Entities', operation: 'countRows' },
            { id: 'sum_total', label: 'Total Value', operation: 'sum', column: 'total_value', format: 'number' },
          ] },
          { id: 'summary_table', _type: 'Table', title: 'Summary Entities', datasetId: 'summary_data', columns: ['entity_id', 'entity_name', 'total_value'], selection: 'single' },
          { id: 'detail_table', _type: 'Table', title: 'Linked Details', datasetId: 'detail_data', columns: ['entity_id', 'item_name', 'item_value'], detailOf: { tableId: 'summary_table', keys: [{ source: 'entity_id', target: 'entity_id' }] } },
        ],
      }),
      [
        { key: 'summary_source', datasetId: 'summary_data', kind: 'shell', scriptPath: 'scripts/fetch-summary.py', mode: 'snapshot' },
        { key: 'detail_source', datasetId: 'detail_data', kind: 'shell', scriptPath: 'scripts/fetch-detail.py', mode: 'snapshot' },
      ],
    );
  }

  if (template === 'trend') {
    return pack(
      v3Envelope(title, {
        sources: [{ kind: 'user', description: 'Time-series trend dataset' }],
        datasets: [{ id: 'trend_data', columns: [col('dt', 'Date', 'date'), col('primary_metric', 'Primary Metric', 'number', true)] }],
        controls: [{ id: 'dt_range', kind: 'filter', type: 'dateRange', label: 'Date Range', datasetId: 'trend_data', column: 'dt' }],
        ui: [
          { id: 'trend_metrics', _type: 'Metrics', title: 'Period Summary', datasetId: 'trend_data', items: [
            { id: 'period_sum', label: 'Total', operation: 'sum', column: 'primary_metric', format: 'number' },
            { id: 'day_count', label: 'Days', operation: 'countRows' },
          ] },
          { id: 'trend_chart', _type: 'Chart', title: 'Time Series Trend', datasetId: 'trend_data', chartType: 'line', x: 'dt', series: ['primary_metric'] },
          { id: 'trend_table', _type: 'Table', title: 'Daily Breakdown', datasetId: 'trend_data', columns: ['dt', 'primary_metric'] },
        ],
      }),
      [{
        key: 'trend_source', datasetId: 'trend_data', kind: 'ae-report', projectId: 1,
        mapping: { reportId: 1, datasetId: 'trend_data', scope: 'detail', titles: ['Date', 'Primary Metric'], columns: { dt: 0, primary_metric: 1 }, keyColumns: ['dt'] },
      }],
    );
  }

  const { sceneId, tableName } = locator!;
  return pack(
    v3Envelope(title, {
      sources: [{ kind: 'user', description: 'Authorized logical table records' }],
      datasets: [{
        id: 'review_records',
        columns: [col('record_key', 'Record', 'string'), col('status', 'Status', 'string'), col('reason', 'Reason', 'string')],
      }],
      ui: [{
        id: 'review_table',
        _type: 'Table',
        title: 'Pending Review Records',
        datasetId: 'review_records',
        columns: ['record_key', 'status', 'reason'],
        selection: 'multiple',
      }],
    }),
    [{
      key: 'review_source',
      datasetId: 'review_records',
      kind: 'app-table',
      sceneId,
      tableName,
    }],
  );
}

function buildScaffoldResult(ctx: RuntimeContext) {
  const rawTemplate = ctx.str('template').trim();
  if (!TEMPLATES.includes(rawTemplate as ScaffoldTemplate)) {
    throw new CliValidationError(`--template must be one of: ${TEMPLATES.join(', ')}.`);
  }
  const template = rawTemplate as ScaffoldTemplate;
  const rawScene = optional(ctx, 'sceneId');
  const rawTable = optional(ctx, 'tableName');
  let locator: { sceneId: string; tableName: string } | undefined;
  if (template === 'review') {
    if (!rawScene || !rawTable) {
      throw new CliValidationError('--template review requires explicit --scene-id and --table-name.');
    }
    locator = {
      sceneId: requireSafeId(rawScene, 'scene-id'),
      tableName: requireSafeId(rawTable, 'table-name'),
    };
  } else {
    if (rawScene !== undefined) requireSafeId(rawScene, 'scene-id');
    if (rawTable !== undefined) requireSafeId(rawTable, 'table-name');
  }
  const { ui, datasourceStub, datasourceStubs } = buildScaffold(template, optional(ctx, 'title'), locator);
  const rawOutput = optional(ctx, 'output');
  const outputPath = rawOutput ? newExportPath(rawOutput) : undefined;
  return { template, ui, datasourceStub, datasourceStubs, outputPath };
}

export const scaffoldWorkspacePage: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'page',
  command: 'scaffold',
  usesAeHost: false,
  risk: 'read',
  sensitiveOutput: true,
  description: 'Generate a local A2UI layout. Supply verified rows or a query for each dataset before creating the page.',
  flags: [
    { name: 'template', type: 'string', required: true, desc: 'Template kind: overview, comparison, drilldown, trend, or review' },
    { name: 'title', type: 'string', maxLength: 120, desc: 'Optional page title, 1 to 120 characters' },
    { name: 'scene-id', type: 'string', pattern: safeIdPattern, desc: 'Logical scene identifier; required for --template review' },
    { name: 'table-name', type: 'string', pattern: safeIdPattern, desc: 'Logical table name; required for --template review' },
    { name: 'output', type: 'string', minLength: 1, desc: 'Optional new local JSON file path to write the generated v3 layout' },
  ],
  validate: (ctx) => {
    buildScaffoldResult(ctx);
  },
  dryRun: async (ctx) => {
    const { template, ui, datasourceStub, datasourceStubs, outputPath } = buildScaffoldResult(ctx);
    return { template, ui, datasourceStub, datasourceStubs, ...(outputPath ? { output: outputPath } : {}) };
  },
  execute: async (ctx) => {
    const { template, ui, datasourceStub, datasourceStubs, outputPath } = buildScaffoldResult(ctx);
    if (outputPath) {
      writeNewExport(outputPath, Buffer.from(`${JSON.stringify(ui, null, 2)}\n`, 'utf8'));
      return { template, saved: true, path: outputPath, ui, datasourceStub, datasourceStubs };
    }
    return { template, ui, datasourceStub, datasourceStubs };
  },
};
