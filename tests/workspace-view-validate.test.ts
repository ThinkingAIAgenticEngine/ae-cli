import { parseInteractiveView } from "../src/generated/a2ui-validator.js";
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateWorkspaceView } from '../src/commands/workspace/view/index.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

test('view validation is local and checks semantic references without mutating input', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'view-validate-'));
  const input = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  const file = path.join(directory, 'view.json');
  const ctx = { str: (key: string) => key === 'ui' ? '@' + file : '', bool: () => false } as RuntimeContext;
  try {
    fs.writeFileSync(file, JSON.stringify(input));
    assert.equal(validateWorkspaceView.usesAeHost, false);
    const validated = await validateWorkspaceView.execute(ctx) as any;
    assert.equal(validated.valid, true);
    assert.equal(validated.schemaVersion, 3);
    assert.deepEqual(validated.warnings, []);
    const manifest = JSON.parse(fs.readFileSync(new URL('../src/generated/a2ui-validator.source.json', import.meta.url), 'utf8'));
    assert.deepEqual(validated.validatorSource, { sha256: manifest.sha256 });
    assert.equal(validated.report.schemaVersion, 3);
    assert.equal(validated.report.title, input.title);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), input);
    const invalid = { ...input, unknown: true };
    fs.writeFileSync(file, JSON.stringify(invalid));
    const fresh = { ...ctx };
    assert.throws(() => validateWorkspaceView.validate!(fresh), /invalid/);
    const invalidText = { ...input, ui: [{ id: 'label', _type: 'Text', text: { private: 'sensitive-fixture' } }] };
    fs.writeFileSync(file, JSON.stringify(invalidText));
    assert.throws(() => validateWorkspaceView.validate!({ ...ctx }), error => {
      const issue = error as { code?: string; hint?: string; location?: { field: string } };
      assert.equal(issue.code, 'A2UI_VIEW_INVALID');
      assert.match(issue.location?.field ?? '', /ui.*0.*text/);
      assert.match(issue.hint ?? '', /invalid_type/);
      assert.match(issue.hint ?? '', /: .+/);
      assert.doesNotMatch(issue.hint ?? '', /sensitive-fixture/);
      return true;
    });
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('parseInteractiveView rejects removed proposalReview and productByAccount extensions', () => {
  const dataset = { id: 'proposals', columns: ['account', 'reason'].map(key => ({ key, label: key, type: 'string', nullable: false })),
    rows: [{ rowId: 'rec_a', values: { account: 'demo', reason: 'review' } }] };
  const baseView = {
    schemaVersion: 3, kind: 'interactive', draft: true, title: 'Review',
    sources: [{ kind: 'suggestion', title: 'Proposal', description: 'Authorized records' }], datasets: [dataset], actions: [],
    ui: [{ _type: 'Table', id: 'review', title: 'Proposal records', datasetId: dataset.id, columns: ['account', 'reason'] }],
  };
  assert.equal(parseInteractiveView(baseView).ok, true);
  assert.equal(
    parseInteractiveView({
      ...baseView,
      proposalReview: { sceneId: 'creative_ops', tableName: 'asset_reviews', datasetId: dataset.id },
    }).ok,
    false,
  );
  assert.equal(
    parseInteractiveView({
      ...baseView,
      productByAccount: { datasetId: dataset.id },
    }).ok,
    false,
  );
});

test('view validate surfaces non-fatal warnings from parseInteractiveView', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'view-warnings-'));
  const file = path.join(directory, 'donut-warn.json');
  const viewWithDonutWarning = {
    schemaVersion: 3,
    kind: 'interactive',
    title: 'Donut Warning Check',
    sources: [{ kind: 'user', description: 'Six slices trigger non-fatal warning' }],
    datasets: [{
      id: 'slices',
      columns: [
        { key: 'channel', label: 'Channel', type: 'string', nullable: false },
        { key: 'spend', label: 'Spend', type: 'number', nullable: false, additive: true, format: 'number' },
      ],
      rows: [1, 2, 3, 4, 5, 6].map((i) => ({ rowId: `r${i}`, values: { channel: `C${i}`, spend: i * 10 } })),
    }],
    controls: [],
    ui: [{ id: 'donut_chart', _type: 'Chart', title: 'Channel Mix', datasetId: 'slices', chartType: 'donut', x: 'channel', series: ['spend'] }],
    actions: [],
  };
  const ctx = { str: (key: string) => (key === 'ui' ? '@' + file : ''), bool: () => false } as RuntimeContext;
  try {
    fs.writeFileSync(file, JSON.stringify(viewWithDonutWarning));
    const result = await validateWorkspaceView.execute(ctx) as any;
    assert.equal(result.valid, true);
    assert.equal(result.schemaVersion, 3);
    assert.ok(Array.isArray(result.warnings) && result.warnings.length > 0, 'Expected non-fatal warnings');
    assert.equal(result.report.schemaVersion, 3);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('selectable tables accept the optional literal true for hideSelectionSummary', () => {
  const table = { _type: 'Table', id: 'accounts', title: 'Accounts', datasetId: 'accounts',
    columns: ['account'], selection: 'single' };
  const view = { schemaVersion: 3, kind: 'interactive', title: 'Account details',
    sources: [{ kind: 'user', description: 'Account list' }],
    datasets: [{ id: 'accounts', columns: [{ key: 'account', label: 'Account', type: 'string', nullable: false }],
      rows: [{ rowId: 'first', values: { account: 'demo' } }] }], ui: [table], actions: [] };
  assert.equal(parseInteractiveView(view).ok, true);
  assert.equal(parseInteractiveView({ ...view, ui: [{ ...table, hideSelectionSummary: true }] }).ok, true);
  for (const invalid of [false, 'true', null]) {
    assert.equal(parseInteractiveView({ ...view, ui: [{ ...table, hideSelectionSummary: invalid }] }).ok, false);
  }
});

const validEv1Id = `ev1_${'a'.repeat(24)}_${'b'.repeat(16)}_${'C'.repeat(43)}`;

async function execValidate(payload: unknown) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'view-static-evidence-'));
  const file = path.join(directory, 'view.json');
  const ctx = { str: (key: string) => (key === 'ui' ? '@' + file : ''), bool: () => false } as RuntimeContext;
  try {
    fs.writeFileSync(file, JSON.stringify(payload));
    return await validateWorkspaceView.execute(ctx) as any;
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('the generated periodRollup contract accepts user-defined ratios and rejects unknown measures', async () => {
  const measure = (key: string) => ({ key, label: key, type: 'number', nullable: false, additive: true });
  const team = { key: 'team', label: 'Team', type: 'string', nullable: false };
  const view = (denominator: string) => ({
    schemaVersion: 3, kind: 'interactive', title: 'Service levels', actions: [],
    sources: [{ kind: 'suggestion', description: 'Illustrative service data' }],
    datasets: [
      {
        id: 'daily',
        columns: [{ key: 'date', label: 'Day', type: 'date', nullable: false }, team, measure('done'), measure('total')],
        rows: [{ rowId: 'a', values: { date: '2026-12-10', team: 'East', done: 1, total: 2 } }],
      },
      {
        id: 'levels', columns: [team, { key: 'rate', label: 'Ratio', type: 'number', nullable: true }], rows: [],
        periodRollup: { dateFilterId: 'period', groupBy: ['team'], ratios: [{ key: 'rate', numerator: 'done', denominator }] },
      },
    ],
    controls: [{ id: 'period', kind: 'filter', type: 'dateRange', label: 'Period', datasetId: 'daily',
      column: 'date', requireDateRange: true, defaultDateRange: { preset: 'last7CompleteDays', timeZone: 'UTC' } }],
    ui: [{ id: 'table', _type: 'Table', title: 'By team', datasetId: 'levels', columns: ['team', 'rate'] }],
  });
  const valid = view('total');
  const result = await execValidate(valid);
  assert.deepEqual(result.report.datasets[1].periodRollup, valid.datasets[1].periodRollup);
  await assert.rejects(execValidate(view('unknown')), /invalid/i);
});

test('view validate performs schema validation without blocking static numeric text, headings, or sample rows', async () => {
  const staticQueryView = {
    schemaVersion: 3,
    kind: 'interactive',
    title: '买家统计 99 人',
    summary: '共发现 5 条待办',
    sources: [{ id: 'src_1', kind: 'query', queryId: validEv1Id, datasetIds: ['items'], description: 'Warehouse query' }],
    datasets: [
      {
        id: 'items',
        columns: [
          { key: 'product', label: 'Product', type: 'string', nullable: false },
          { key: 'buyers', label: 'Buyers', type: 'number', nullable: false, additive: true },
        ],
        rows: [{ rowId: 'r1', values: { product: 'Model 17', buyers: 99 } }],
      },
    ],
    controls: [],
    ui: [
      {
        _type: 'Metrics',
        id: 'kpi',
        datasetId: 'items',
        items: [{ id: 'total_buyers', label: 'Total', operation: 'sum', column: 'buyers' }],
      },
      {
        _type: 'Text',
        id: 'intro',
        text: '共有 5 条待办记录，买家 99 位，引用“任意总结文本”。',
        evidence: [{ sourceId: 'src_1' }],
      },
    ],
    actions: [],
  };
  assert.equal((await execValidate(staticQueryView)).valid, true);

  for (const field of ['accountMap', 'creativePerformance', 'materialMix'] as const) {
    await assert.rejects(
      () => execValidate({ ...staticQueryView, [field]: {} }),
      (error: any) => error.code === 'A2UI_VIEW_INVALID',
    );
  }
});

test('view validate allows honest kind="suggestion" illustrative sample views with arbitrary titles and fixed numbers', async () => {
  const sampleTodo = {
    schemaVersion: 3,
    kind: 'interactive',
    title: '本周随机待办事项',
    sources: [{ kind: 'suggestion', description: 'AI generated random todo items' }],
    datasets: [
      {
        id: 'todos',
        columns: [{ key: 'task', label: 'Task', type: 'string', nullable: false }],
        rows: [
          { rowId: 'todo_1', values: { task: 'Review Q4 metrics' } },
          { rowId: 'todo_2', values: { task: 'Prepare weekly sync' } },
        ],
      },
    ],
    controls: [],
    ui: [
      { _type: 'Table', id: 'todo_tbl', title: 'Todos', datasetId: 'todos', columns: ['task'] },
      { _type: 'Text', id: 'note', text: '本次生成了 5 条随机示例待办。' },
    ],
    actions: [],
  };
  const result = await execValidate(sampleTodo);
  assert.equal(result.valid, true);
});

test('view distinguishes ordinary remarks from explicit excerpts on a specific source', () => {
  const input = {
    schemaVersion: 3, kind: 'interactive', title: 'Review', controls: [], actions: [],
    sources: [{ id: 'src', kind: 'query', description: 'Interview', datasetIds: ['items'] }],
    datasets: [{ id: 'items', columns: [{ key: 'note', type: 'string', label: 'Note', nullable: false }],
      rows: [{ rowId: 'one', values: { note: 'short wait' } }] }],
  };
  const check = (quotes?: string[]) => parseInteractiveView({ ...input, ui: [
    { id: 'card', _type: 'Table', datasetId: 'items', title: 'Records', columns: ['note'] },
    { id: 'claim', _type: 'Text', text: 'The “Note” column says short wait.',
      evidence: [{ sourceId: 'src', blockId: 'card', ...(quotes ? { quotes } : {}) }] },
  ] });
  assert.equal(check().ok, true);
  assert.equal(check(['short wait']).ok, true);
  assert.equal(check(['   ']).ok, false);
  assert.equal(check([]).ok, false);
});

test('same definition works from the skill, error paths distinguish root, source, and UI nodes', async () => {
  const skill = fs.readFileSync(new URL('../skills/ae-page-builder/SKILL.md', import.meta.url), 'utf8');
  const base = JSON.parse(skill.split('```json\n')[1].split('\n```')[0]);
  const context = (ui: unknown) => ({ str: (key: string) => key === 'ui' ? JSON.stringify(ui) : '', bool: () => false }) as RuntimeContext;
  assert.equal((await validateWorkspaceView.execute(context(base)) as any).valid, true);
  const query = JSON.parse(skill.split('```json\n')[2].split('\n```')[0]);
  assert.equal((await validateWorkspaceView.execute(context(query)) as any).valid, true);
  for (const [change, field, expected] of [
    [{ kind: 'private-input' }, 'kind', 'interactive'],
    [{ sources: [{...base.sources[0], kind:'private-input'}] }, 'sources.0.kind', 'suggestion'],
    [{ ui: [{...base.ui[0], _type:'private-input'}] }, 'ui.0._type', 'Table'],
  ] as const) {
    assert.throws(() => validateWorkspaceView.validate!(context({...base,...change})), (error: any) => {
      assert.equal(error.location?.field,field);
      assert.ok(error.hint?.includes(expected),error.hint);
      assert.ok(!error.hint?.includes('private-input'));
      return true;
    });
  }
});

test('stdin waits for the producer before reading the first page bytes', { timeout: 15000 }, async () => {
  const input = fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url));
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import { readPageJson } from './src/commands/workspace/page/shared.ts';
    process.stdout.write('ready');
    const page = readPageJson({ bool: key => key === 'stdin', str: () => '' }, 'ui');
    if (page.schemaVersion !== 3) process.exitCode = 1;
  `], { cwd: new URL('..', import.meta.url), stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  try {
    for await (const chunk of child.stdout) {
      assert.equal(chunk.toString(), 'ready');
      child.stdin.end(input);
    }
    assert.equal((await closed)[0], 0);
  } finally {
    if (child.exitCode === null) child.kill();
  }
});

test('standard tables can label a visible string column as a per-row link', () => {
  const dataset = { id: 'articles', columns: [
    { key: 'articleUrl', type: 'string', label: 'Source', nullable: true },
    { key: 'views', type: 'number', label: 'Views', nullable: false },
  ], rows: [
    { rowId: 'first', values: { articleUrl: 'https://example.org/first', views: 2 } },
    { rowId: 'second', values: { articleUrl: null, views: 1 } },
  ] };
  const table = { id: 'news', _type: 'Table', title: 'News', datasetId: dataset.id,
    columns: ['views', 'articleUrl'], linkColumns: { articleUrl: 'Read original' } };
  const valid = (fields: Record<string, unknown>) => parseInteractiveView({
    schemaVersion: 3, kind: 'interactive', title: 'News', sources: [{ kind: 'user', description: 'Articles' }],
    datasets: [dataset], ui: [{ ...table, ...fields }], actions: [],
  }).ok;
  assert.equal(valid({}), true);
  assert.equal(valid({ columns: ['views'] }), false);
  assert.equal(valid({ linkColumns: { views: 'Read original' } }), false);
  assert.equal(valid({ presentation: 'cards' }), false);
});

test('selection mode is optional and applies only to categorical filters', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  const dataset = { id: 'scope', columns: [{ key: 'line', type: 'string', label: 'Line', nullable: false }],
    rows: [{ rowId: 'one', values: { line: 'North' } }] };
  const filter = { id: 'lineChoice', kind: 'filter', type: 'select', label: 'Line', datasetId: 'scope', column: 'line' };
  const validate = (fields: Record<string, unknown>) => parseInteractiveView({ ...sample, datasets: [dataset], controls: [{ ...filter, ...fields }] }).ok;
  for (const fields of [{}, { selectionMode: 'single' }, { selectionMode: 'multiple' }]) assert.equal(validate(fields), true);
  for (const fields of [{ selectionMode: 'unknown' }, { type: 'text', selectionMode: 'multiple' }]) assert.equal(validate(fields), false);
});

test('offline validation accepts a 21-column daily balance chart with 18 accounts and a total', () => {
  const accounts = Array.from({ length: 18 }, (_, index) => 'account' + (index + 1));
  const series = ['total', ...accounts];
  const columns = [
    { key: 'period', label: 'Period', type: 'string', nullable: false },
    { key: 'day', label: 'Day', type: 'date', nullable: false },
    ...series.map(key => ({ key, label: key, type: 'number', nullable: false })),
  ];
  const rows = Array.from({ length: 14 }, (_, index) => {
    const day = '2026-12-' + String(index + 1).padStart(2, '0');
    const amounts = accounts.map((_, account) => 100 + account + index);
    return { rowId: 'day' + index, values: {
      period: '2026-12-08To2026-12-14', day, total: amounts.reduce((sum, n) => sum + n, 0),
      ...Object.fromEntries(accounts.map((key, i) => [key, amounts[i]])),
    } };
  });
  const datasetId = 'balances';
  const chart = { _type: 'Chart', id: 'trend', title: 'Daily balances', datasetId, chartType: 'line', x: 'day', series };
  const view = {
    schemaVersion: 3, kind: 'interactive', title: 'Balances', actions: [],
    sources: [{ kind: 'user', description: 'Daily balances for 18 accounts' }],
    datasets: [{ id: datasetId, columns, rows }], ui: [chart],
    controls: [{ id: 'dates', kind: 'filter', type: 'dateRange', label: 'Period', datasetId,
      column: 'period', requireDateRange: true, defaultDateRange: { preset: 'last7CompleteDays', timeZone: 'UTC' },
      queryOnApply: { zoneOffset: 0, reports: [{ datasetId, column: 'period', scope: 'total' }] } }],
  };
  assert.equal(parseInteractiveView(view).ok, true);
  assert.equal(parseInteractiveView({ ...view, ui: [{ ...chart, series: [...series, 'day'] }] }).ok, false);
  const points = rows.flatMap(({ rowId }) => series.map(key => ({ rowId, series: key, label: key })));
  const annotated = (count: number) => ({ ...view, ui: [{ ...chart, annotations: points.slice(0, count) }] });
  assert.equal(parseInteractiveView(annotated(20)).ok, true);
  assert.equal(parseInteractiveView(annotated(21)).ok, false);
});

test('wide tables still require nonempty, unique columns from their dataset', () => {
  const keys = Array.from({ length: 32 }, (_, i) => 'metric' + i);
  const columns = keys.map(key => ({ key, label: key, type: 'number', nullable: false, additive: true }));
  const dataset = { id: 'metrics', columns,
    rows: [{ rowId: 'first', values: Object.fromEntries(keys.map((key, i) => [key, i])) }] };
  const table = { _type: 'Table', id: 'details', title: 'Details', datasetId: dataset.id, columns: keys };
  const valid = (fields: Record<string, unknown>) => parseInteractiveView({
    schemaVersion: 3, kind: 'interactive', title: 'Metrics', actions: [],
    sources: [{ kind: 'user', description: 'Metrics' }], datasets: [dataset], ui: [{ ...table, ...fields }],
  }).ok;
  assert.equal(valid({}), true);
  assert.equal(valid({ shareColumns: keys }), true);
  assert.equal(valid({ shareColumns: [] }), false);
  assert.equal(valid({ shareColumns: [...keys, keys[0]] }), false);
  assert.equal(valid({ columns: keys.slice(1), shareColumns: keys }), false);
  assert.equal(valid({ columns: [] }), false);
  assert.equal(valid({ columns: [...keys, keys[0]] }), false);
  assert.equal(valid({ columns: [...keys, 'unknown'] }), false);
});

test('offline validation limits UTF-8 bytes, rows per dataset and distinct select values independently', async (t) => {
  const keys = ['AGENT_INTERACTIVE_UI_MAX_ROWS', 'AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS', 'AGENT_INTERACTIVE_UI_MAX_BYTES'];
  for (const key of keys) {
    const saved = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (saved === undefined) delete process.env[key];
      else process.env[key] = saved;
    });
  }

  const sample = JSON.parse(fs.readFileSync(new URL('../skills/ae-workspace/examples/page-v3.json', import.meta.url), 'utf8'));
  const filter = { id: 'countryChoice', kind: 'filter', type: 'select', label: 'Country', datasetId: 'geo', column: 'country' };
  const dataset = (id: string, count: number, distinct = count) => ({
    id, columns: [{ key: 'country', label: 'Country', type: 'string', nullable: false }],
    rows: Array.from({ length: count }, (_, i) => ({ rowId: 'r' + i, values: { country: 'c' + (i % distinct) } })),
  });
  const validate = (count: number, distinct = count) =>
    parseInteractiveView({ ...sample, datasets: [dataset('geo', count, distinct)], controls: [filter] }).ok;

  const boundary = JSON.stringify(sample).padEnd(10 * 1024 * 1024);
  assert.equal(parseInteractiveView(boundary).ok, true);
  assert.deepEqual(parseInteractiveView(boundary + ' '), { ok: false, reason: 'too_large' });
  process.env.AGENT_INTERACTIVE_UI_MAX_BYTES = String(boundary.length + 1);
  assert.equal(parseInteractiveView(boundary + ' ').ok, true);
  process.env.AGENT_INTERACTIVE_UI_MAX_BYTES = 'invalid';
  assert.deepEqual(parseInteractiveView(boundary + ' '), { ok: false, reason: 'too_large' });

  assert.equal(validate(153), true);
  assert.equal(validate(1000), true);
  assert.equal(validate(10000, 2), true);
  assert.equal(validate(10001, 2), false);

  const multi = (count: number) => ({ ...sample, datasets: [dataset('geo', 1000), dataset('other', count)] });
  const result = await execValidate(multi(1000));
  assert.deepEqual(result.report.datasets.map((d: { rows: unknown[] }) => d.rows.length), [1000, 1000]);
  await assert.rejects(execValidate(multi(10001)), {
    code: 'A2UI_VIEW_INVALID', location: { field: 'datasets.1.rows' },
  });

  process.env.AGENT_INTERACTIVE_UI_MAX_ROWS = '3000';
  assert.equal(validate(3000, 1000), true);
  assert.equal(validate(3001, 2), false);
  assert.equal(validate(1001), false);
  process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS = '1001';
  assert.equal(validate(1001), true);

  process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS = '2';
  assert.equal(validate(4, 2), true);
  assert.equal(validate(4, 3), false);
  process.env.AGENT_INTERACTIVE_UI_MAX_ROWS = '3';
  assert.equal(validate(3, 2), true);
  assert.equal(validate(4, 2), false);

  process.env.AGENT_INTERACTIVE_UI_MAX_ROWS = '0';
  process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS = 'invalid';
  assert.equal(validate(1000), true);
  assert.equal(validate(10000, 2), true);
  assert.equal(validate(10001, 2), false);
});

for (const skill of ['ae-workspace','ae-page-builder']) test(skill+' record forms accept logical table bindings and reject custom endpoints', () => {
  const form = JSON.parse(fs.readFileSync(new URL('../skills/'+skill+'/examples/record-form.json', import.meta.url), 'utf8'));
  assert.equal(parseInteractiveView(form).ok, true);
  form.ui[0].url = '/custom-submit';
  assert.equal(parseInteractiveView(form).ok, false);
});

const articleColumns = ['headline', 'publisher', 'published', 'industry', 'topics', 'url'];
const articleData = {
  id: 'news',
  columns: articleColumns.map(key => ({ key, label: key, type: 'string', nullable: key === 'url' })),
  rows: [{ rowId: 'first', values: {
    headline: 'Market update', publisher: 'Daily', published: '2026-12-10',
    industry: 'Games, Media', topics: 'RPG\uFF0C MMORPG', url: 'https://example.org/news',
  } }],
};
const articleConfig = {
  title: 'headline', source: 'publisher', time: 'published',
  tags: [{ column: 'industry', color: 'purple' }, { column: 'topics', color: 'green' }],
  link: { column: 'url', label: 'Read original' },
};
const newsTable = {
  _type: 'Table', id: 'newsList', title: 'Articles', datasetId: articleData.id,
  columns: articleColumns, selection: 'none',
};
const articleTable = { ...newsTable, presentation: 'articles', cardConfig: articleConfig };
const newsView = {
  schemaVersion: 3, kind: 'interactive', title: 'News', sources: [{ kind: 'user', description: 'Articles' }],
  datasets: [articleData], ui: [articleTable], actions: [],
};

test('article cards map a row to a headline, source, time, optional tags and a link', () => {
  assert.equal(parseInteractiveView(newsView).ok, true);
  const guide = fs.readFileSync(new URL('../skills/ae-page-builder/references/view-spec.md', import.meta.url), 'utf8');
  const example = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].find(([, json]) => json.includes('"cardConfig"'));
  assert.ok(example);
  assert.equal(parseInteractiveView({ ...newsView, ...JSON.parse(example[1]) }).ok, true);
  for (const count of [0, 1, 2]) {
    const tags = articleConfig.tags.slice(0, count);
    const columns = ['url', 'headline', 'publisher', 'published', ...tags.map(tag => tag.column)];
    const table = { ...articleTable, columns, cardConfig: { ...articleConfig, tags } };
    assert.equal(parseInteractiveView({ ...newsView, ui: [table] }).ok, true);
  }
  const columns = articleData.columns.map(col => col.key === 'published' ? { ...col, type: 'date' } : col);
  assert.equal(parseInteractiveView({ ...newsView, datasets: [{ ...articleData, columns }] }).ok, true);
});

test('article cards reject incomplete, duplicate and mistyped field mappings', () => {
  const valid = (fields: Record<string, unknown>) =>
    parseInteractiveView({ ...newsView, ui: [{ ...articleTable, ...fields }] }).ok;
  for (const fields of [
    { selection: 'single' }, { selection: 'multiple' }, { cardConfig: undefined },
    { columns: articleColumns.slice(1) }, { columns: [...articleColumns, 'headline'] },
    { linkColumns: { url: 'Original' } }, { columnLabels: { headline: 'Title' } },
    { presentation: 'cards' }, { presentation: undefined },
  ]) assert.equal(valid(fields), false, JSON.stringify(fields));
  for (const change of [
    { title: 'missing' }, { title: 'publisher' }, { tags: undefined }, { tags: [] },
    { tags: [articleConfig.tags[0], { column: 'topics', color: 'red' }] },
    { link: { column: 'url', label: '' } }, { link: { column: 'url', label: 'Open', href: '/custom' } },
  ]) assert.equal(valid({ cardConfig: { ...articleConfig, ...change } }), false, JSON.stringify(change));
  assert.equal(valid({
    columns: articleColumns.slice(1),
    cardConfig: { ...articleConfig, title: 'publisher' },
  }), false);
  const extra = { key: 'other', label: 'Other', type: 'string', nullable: true };
  const withExtra = { ...newsView, datasets: [{ ...articleData, columns: [...articleData.columns, extra], rows: [] }] };
  const table = { ...articleTable, columns: [...articleColumns, extra.key] };
  assert.equal(parseInteractiveView(withExtra).ok, true);
  assert.equal(parseInteractiveView({ ...withExtra, ui: [table] }).ok, false);
  const tags = [...articleConfig.tags, { column: extra.key, color: 'green' }];
  assert.equal(parseInteractiveView({ ...withExtra, ui: [{ ...table, cardConfig: { ...articleConfig, tags } }] }).ok, false);
  for (const key of articleColumns) {
    const columns = articleData.columns.map(col => col.key === key ? { ...col, type: 'number' } : col);
    assert.equal(parseInteractiveView({ ...newsView, datasets: [{ ...articleData, columns, rows: [] }] }).ok, false, key);
  }
});

test('plain tables and cards remain available while article cards cannot render proposal reviews', () => {
  const plain = { ...newsView, ui: [newsTable] };
  assert.equal(parseInteractiveView(plain).ok, true);
  assert.equal(parseInteractiveView({ ...plain, ui: [{ ...newsTable, presentation: 'cards' }] }).ok, true);
  const review = { ...plain, draft: true, proposalReview: {
    sceneId: 'xinmei_ad_opt', tableName: 'optimization_proposals', datasetId: articleData.id,
  } };
  assert.equal(parseInteractiveView(review).ok, false);
  assert.equal(parseInteractiveView({ ...review, ui: [articleTable] }).ok, false);
  const otherFeed = { ...articleTable, id: 'extraFeed', datasetId: 'extra' };
  assert.equal(parseInteractiveView({
    ...review,
    datasets: [articleData, { ...articleData, id: 'extra' }],
    ui: [newsTable, otherFeed],
  }).ok, false);
});

test('local string selects can split comma-separated tags in single and multiple selection modes', () => {
  const filter = { id: 'industryFilter', kind: 'filter', type: 'select', label: 'Industry',
    datasetId: articleData.id, column: 'industry', tagSeparator: ',' };
  const plain = { ...newsView, ui: [newsTable] };
  const valid = (fields: Record<string, unknown>) =>
    parseInteractiveView({ ...plain, controls: [{ ...filter, ...fields }] }).ok;
  assert.equal(valid({}), true);
  for (const selectionMode of ['single', 'multiple']) {
    for (const presentation of [undefined, 'dropdown', 'inline', 'auto', 'segmented']) {
      assert.equal(valid({ selectionMode, presentation }), true);
    }
  }
  assert.equal(valid({ type: 'text', tagSeparator: undefined, presentation: 'dropdown' }), false);
  for (const fields of [{ type: 'text' }, { tagSeparator: '|' }]) assert.equal(valid(fields), false);
  const tags = Array.from({ length: 101 }, (_, i) => 'tag' + i);
  const byCount = (count: number) => {
    const values = { ...articleData.rows[0].values, industry: tags.slice(0, count).join('\uFF0C ') };
    const rows = [{ rowId: 'first', values }];
    return parseInteractiveView({ ...plain, datasets: [{ ...articleData, rows }], controls: [filter] }).ok;
  };
  const previous = process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS;
  try {
    delete process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS;
    assert.equal(byCount(101), true);
    process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS = '100';
    assert.equal(byCount(100), true);
    assert.equal(byCount(101), false);
  } finally {
    if (previous === undefined) delete process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS;
    else process.env.AGENT_INTERACTIVE_UI_MAX_FILTER_OPTIONS = previous;
  }

  const { _type, ...rest } = newsTable;
  const { tagSeparator, ...ordinary } = filter;
  const legacy = { schemaVersion: 2, kind: 'interactive', title: plain.title, sources: plain.sources,
    datasets: plain.datasets, controls: [ordinary], actions: [], blocks: [{ ...rest, type: _type }] };
  assert.equal(parseInteractiveView(legacy).ok, false);
  assert.equal(parseInteractiveView({ ...legacy, controls: [filter] }).ok, false);

  const query = {
    id: 'dates', kind: 'filter', type: 'dateRange', label: 'Published', datasetId: articleData.id,
    column: 'published', requireDateRange: true,
    defaultDateRange: { preset: 'last7CompleteDays', timeZone: 'UTC' },
    queryOnApply: { zoneOffset: 0, reports: [{ datasetId: articleData.id, column: 'published', scope: 'detail' }] },
  };
  const remote = { ...ordinary, reportTargets: [{ datasetId: articleData.id, property: 'industry' }] };
  assert.equal(parseInteractiveView({ ...plain, controls: [query, remote] }).ok, true);
  assert.equal(parseInteractiveView({ ...plain, controls: [query, { ...remote, tagSeparator }] }).ok, false);
});

test('the Skill metric examples pass the actual validator, and countRows rejects format', () => {
  const doc = fs.readFileSync(
    new URL('../skills/ae-page-builder/references/view-spec.md', import.meta.url),
    'utf8',
  );
  const items = Array.from(
    doc.matchAll(
      /\x60(\{"id":"[^"]+","label":"[^"]+","operation":"(?:countRows|sum|ratioOfSums)"[^}]*\})\x60/g,
    ),
    (m) => JSON.parse(m[1]),
  );
  assert.deepEqual(
    items.map((item) => item.operation),
    ['countRows', 'sum', 'ratioOfSums'],
  );
  const view = {
    schemaVersion: 3,
    kind: 'interactive',
    title: 'Coverage',
    sources: [{ kind: 'suggestion', datasetIds: ['results'], description: 'Hypothetical example' }],
    datasets: [
      {
        id: 'results',
        columns: ['n', 'total'].map((key) => ({
          key,
          type: 'number',
          label: key,
          nullable: false,
          additive: true,
        })),
        rows: [{ rowId: 'a', values: { n: 2, total: 8 } }],
      },
    ],
    ui: [{ id: 'cards', _type: 'Metrics', datasetId: 'results', items }],
    actions: [],
  };
  const checked = parseInteractiveView(view);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  items[0].format = 'number';
  assert.equal(parseInteractiveView(view).ok, false);
});

test('view validate checks every local filter target for JSON and streaming input', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'view-local-targets-'));
  const file = path.join(dir, 'input.json');
  const validate = (input: unknown) => {
    fs.writeFileSync(file, typeof input === 'string' ? input : JSON.stringify(input));
    return validateWorkspaceView.execute({ str: (key: string) => key === 'ui' ? '@' + file : '', bool: () => false } as RuntimeContext);
  };
  try {
    const datasets = ['orders', 'returns'].map((id, index) => ({
      id, columns: [{ key: index ? 'receiver' : 'sender', label: 'Name', type: 'string', nullable: false }], rows: [],
    }));
    const filter = { id: 'person', label: 'Contact', kind: 'filter', type: 'select', datasetId: 'orders',
      column: 'sender', additionalTargets: [{ datasetId: 'returns', column: 'receiver' }] };
    const page = { schemaVersion: 3, kind: 'interactive', title: 'History', sources: [{ id: 'demo', kind: 'suggestion', description: 'Example' }],
      datasets, controls: [filter], actions: [], ui: datasets.map(d => ({ _type: 'Table', id: d.id + 'Table', title: d.id, datasetId: d.id, columns: [d.columns[0].key] })) };
    const result = await validate(page) as {report: {controls: unknown[]}};
    assert.deepEqual(result.report.controls, [filter]);
    const stream = [{ op: 'init', title: page.title, viewId: 'history' }, { op: 'source', source: page.sources[0] },
      { op: 'control', control: filter }, ...datasets.map(dataset => ({ op: 'dataset', dataset })),
      ...page.ui.map(node => ({ op: 'node', node })), { op: 'done' }].map(op => JSON.stringify(op)).join('\n');
    const streamed = await validate('```ae-ui-stream\n' + stream + '\n```') as {report: {controls: unknown[]}};
    assert.deepEqual(streamed.report.controls, [filter]);
    const parameterBindings = [{controlId: 'person', targetKey: 'sql', paramName: 'contact'}];
    await assert.rejects(async () => validate({ ...page, parameterBindings }), /person.*parameterBindings/);
    filter.additionalTargets[0].column = 'absent';
    await assert.rejects(async () => validate(page), {
      code: 'A2UI_VIEW_INVALID', location: { field: 'controls.0.additionalTargets.0' },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
