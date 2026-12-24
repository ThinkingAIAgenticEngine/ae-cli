/**
 * analysis report capability command unit tests
 *
 * Run: npx tsx tests/analysis-report-capability-command.test.ts
 */

import assert from 'node:assert/strict';
import type { RuntimeContext } from '../src/framework/types.ts';
import {
  clearCapabilityGatewayRoutesForTest,
  registerCapabilityGatewayRoute,
} from '../src/core/capability-routing.ts';
import { clearCliToken, setCliTokenManual } from '../src/core/cli-token.ts';
import { formatOutput } from '../src/framework/output.ts';
import { CapabilityGatewayError } from '../src/core/capability-api.ts';
import { reportCreate } from '../src/commands/te-analysis/report/create.ts';
import { reportUpdate } from '../src/commands/te-analysis/report/update.ts';
import { reportList } from '../src/commands/te-analysis/report/list.ts';
import { reportListExport } from '../src/commands/te-analysis/report/list-export.ts';
import { reportDataRun } from '../src/commands/te-analysis/report-data/run.ts';
import { reportDataExport } from '../src/commands/te-analysis/report-data/export.ts';
import { dashboardReportDataRun } from '../src/commands/te-analysis/dashboard-report-data/run.ts';
import { reportChangeLogGet } from '../src/commands/te-analysis/report-change-log/get.ts';
import { dashboardReportAdd } from '../src/commands/te-analysis/dashboard-report/add.ts';
import { biPanelCreate } from '../src/commands/te-analysis/bi-panel/create.ts';
import { biPanelUpdate } from '../src/commands/te-analysis/bi-panel/update.ts';
import { adhocRun } from '../src/commands/te-analysis/adhoc/run.ts';
import { adhocExport } from '../src/commands/te-analysis/adhoc/export.ts';
import { eventDetailRun } from '../src/commands/te-analysis/event-detail/run.ts';
import { eventDetailExport } from '../src/commands/te-analysis/event-detail/export.ts';
import { entityDetailRun } from '../src/commands/te-analysis/entity-detail/run.ts';
import { entityDetailExport } from '../src/commands/te-analysis/entity-detail/export.ts';
import { drilldownEventsRun } from '../src/commands/te-analysis/drilldown-events/run.ts';
import { drilldownEventsExport } from '../src/commands/te-analysis/drilldown-events/export.ts';
import { drilldownEntitiesRun } from '../src/commands/te-analysis/drilldown-entities/run.ts';
import { drilldownEntitiesExport } from '../src/commands/te-analysis/drilldown-entities/export.ts';
import { drilldownUserEventsRun } from '../src/commands/te-analysis/drilldown-user-events/run.ts';
import { drilldownUserEventsExport } from '../src/commands/te-analysis/drilldown-user-events/export.ts';
import { drilldownSessionDetailsRun } from '../src/commands/te-analysis/drilldown-session-details/run.ts';
import { queryCreateResultCluster } from '../src/commands/te-analysis/query/create-result-cluster.ts';
import { queryContextGet } from '../src/commands/te-analysis/query-context/get.ts';
import { filterValueList } from '../src/commands/te-analysis/filter-value/list.ts';
import { queryClusterList } from '../src/commands/te-analysis/query-cluster/list.ts';
import { runInspect } from '../src/commands/te-analysis/run/inspect.ts';
import { artifactDownload } from '../src/commands/te-analysis/artifact/download.ts';
import {
  AI_MODEL_TYPE_VALUES,
  REPORT_WRITE_MODEL_TYPE_VALUES,
} from '../src/commands/te-analysis/ai-models.ts';

let pass = 0;
let fail = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    pass += 1;
    process.stdout.write(`  ✓ ${name}\n`);
  } catch (err) {
    fail += 1;
    process.stdout.write(`  ✗ ${name}\n`);
    process.stdout.write(`    ${err instanceof Error ? err.message : String(err)}\n`);
  }
}

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    has: (name: string) => Object.hasOwn(values, name),
    str(name: string): string {
      const value = values[name];
      return value === undefined || value === null ? '' : String(value);
    },
    num(name: string): number {
      return Number(values[name]);
    },
    optionalNum(name: string): number | undefined {
      return values[name] === undefined ? undefined : Number(values[name]);
    },
    bool(name: string): boolean {
      return Boolean(values[name]);
    },
    json(name: string): unknown {
      const value = values[name];
      return typeof value === 'string' ? JSON.parse(value) : value;
    },
    api: async () => ({}),
    querySql: async () => ({}),
    queryReportData: async () => ({}),
    token: async () => 'token',
    host: () => 'https://ta.example.com',
    mcpUrl: () => undefined,
    service: () => 'analysis',
    out: () => undefined,
  };
}

async function dryBody(
  command: { dryRun?: (ctx: RuntimeContext) => unknown; flags?: Array<{ name: string }> },
  input: Record<string, unknown>,
): Promise<{ url: string; body: any; result: unknown }> {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-contract-test-token', host);
  let url = '';
  let body: any;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (request: any, init?: RequestInit) => {
    url = String(request);
    body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(JSON.stringify({ ok: true, data: { dry_run: true } }), { status: 200 });
  }) as typeof fetch;
  try {
    const result = await command.dryRun!(ctx(input));
    if (command.flags?.some((flag) => flag.name === 'request-id') && input['request-id'] === undefined) {
      assert.match(body.input.request_id, /^cli_[0-9a-f]{32}$/);
      delete body.input.request_id;
    }
    return { url, body, result };
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
}

process.stdout.write('\nanalysis report capability command tests\n');

await test('report list preserves the legacy payload and forwards explicit management scope', async () => {
  const legacy = await dryBody(reportList, { 'project-id': 1 });
  assert.deepEqual(legacy.body.input, { project_id: 1 });
  for (const value of [true, false]) {
    const scoped = await dryBody(reportList, { 'project-id': 1, 'manageable-only': value });
    assert.deepEqual(scoped.body.input, { project_id: 1, manageable_only: value });
  }
});

await test('BI panel v1 create and update expose only the supported shell contract', async () => {
  assert.equal(biPanelCreate.description, 'Create an empty BI dashboard shell without draft or release content.');
  assert.deepEqual(
    biPanelCreate.flags.map((flag) => [flag.name, flag.required]),
    [
      ['project-id', true],
      ['panel-name', true],
      ['space-id', false],
      ['folder-id', false],
    ],
  );

  const createDryRun = await dryBody(biPanelCreate, {
    'project-id': 1,
    'panel-name': 'Revenue',
    'space-id': 2,
    'folder-id': 3,
  });
  assert.deepEqual(createDryRun.body.input, {
    project_id: 1,
    panel_name: 'Revenue',
    space_id: 2,
    folder_id: 3,
  });

  assert.equal(biPanelUpdate.description, 'Rename a BI dashboard without changing draft or release content.');
  assert.deepEqual(
    biPanelUpdate.flags.map((flag) => [flag.name, flag.required]),
    [
      ['project-id', true],
      ['panel-name', true],
      ['panel-uuid', true],
    ],
  );

  const updateDryRun = await dryBody(biPanelUpdate, {
    'project-id': 1,
    'panel-uuid': 'panel-uuid',
    'panel-name': 'Renamed revenue',
  });
  assert.deepEqual(updateDryRun.body.input, {
    project_id: 1,
    panel_uuid: 'panel-uuid',
    panel_name: 'Renamed revenue',
  });
});

await test('report create maps AI QP definition to snake_case gateway input', async () => {
  const definition = {
    time_range: { mode: 'start_to_days_ago', start_time: '2026-12-10 00:00:00', end_days_ago: 7, end_clock: '23:59:59' },
    comparison_time_ranges: [
      { mode: 'previous_period', display_name: 'Previous period' },
      { mode: 'year_ago', display_name: 'Last year' },
    ],
    time_particle_size: 'day',
    metrics: [{ event: 'payment', aggregation: 'total_count' }],
  };
  const dryRun = await dryBody(reportCreate, {
    'project-id': 1,
    'report-name': 'Demo',
    'model-type': 'event',
    definition: JSON.stringify(definition),
    'report-desc': 'desc',
    'dashboard-ids': '[1001]',
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.report.create/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    report_name: 'Demo',
    model_type: 'event',
    definition,
    report_desc: 'desc',
    dashboard_ids: [1001],
  });
});

await test('report create defaults an omitted description to an empty string', async () => {
  const dryRun = await dryBody(reportCreate, {
    'project-id': 1,
    'report-name': 'Demo',
    'model-type': 'event',
    definition: '{"metrics":[]}',
  });

  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    report_name: 'Demo',
    model_type: 'event',
    definition: { metrics: [] },
    report_desc: '',
  });
});

for (const [name, description] of [
  ['an explicit empty description', ''],
  ['a normal description', 'Description'],
  ['the literal null string', 'null'],
  ['the literal undefined string', 'undefined'],
] as const) {
  await test(`report create preserves ${name}`, async () => {
    const dryRun = await dryBody(reportCreate, {
      'project-id': 1,
      'report-name': 'Demo',
      'model-type': 'event',
      definition: '{"metrics":[]}',
      'report-desc': description,
    });

    assert.deepEqual(dryRun.body.input, {
      project_id: 1,
      report_name: 'Demo',
      model_type: 'event',
      definition: { metrics: [] },
      report_desc: description,
    });
  });
}

await test('report create forwards user-confirmed metadata resolutions without changing the definition', async () => {
  const resolutions = {
    'request.metrics[0].event': {
      raw_value: '付费事件',
      resource_type: 'event',
      resource_key: 'payment',
    },
  };
  const dryRun = await dryBody(reportCreate, {
    'project-id': 1,
    'report-name': 'Demo',
    'model-type': 'event',
    definition: '{"metrics":[{"event":"付费事件"}]}',
    resolutions: JSON.stringify(resolutions),
  });

  assert.deepEqual(dryRun.body.input.definition, { metrics: [{ event: '付费事件' }] });
  assert.deepEqual(dryRun.body.input.resolutions, resolutions);
});

await test('report create rejects drift from a user-confirmed intent snapshot', () => {
  const snapshotFlag = reportCreate.flags.find((flag) => flag.name === 'intent-snapshot');
  assert.match(snapshotFlag?.desc ?? '', /user-confirmed/i);

  assert.throws(
    () => reportCreate.validate!(ctx({
      'project-id': 1,
      'report-name': 'Demo',
      'model-type': 'event',
      definition: '{"metrics":[{"event":"refund"}]}',
      'intent-snapshot': JSON.stringify({
        schema_version: 1,
        requirement: 'Count payment events.',
        model_type: 'event',
        definition: { metrics: [{ event: 'payment' }] },
      }),
    })),
    (error: any) => {
      assert.equal(error.code, 'DEFINITION_INTENT_MISMATCH');
      assert.match(error.message, /definition/i);
      return true;
    },
  );
});

await test('matching intent snapshot is not sent to Gateway and emits audit evidence', async () => {
  const definition = { metrics: [{ event: 'payment' }] };
  const dryRun = await dryBody(reportCreate, {
    'project-id': 1,
    'report-name': 'Demo',
    'model-type': 'event',
    definition: JSON.stringify(definition),
    'intent-snapshot': JSON.stringify({
      schema_version: 1,
      requirement: 'Count payment events.',
      model_type: 'event',
      definition,
    }),
  });

  assert.equal(Object.prototype.hasOwnProperty.call(dryRun.body.input, 'intent_snapshot'), false);
  const envelope = JSON.parse(await formatOutput(dryRun.result, 'json'));
  assert.deepEqual(envelope.meta.intent_consistency, {
    checked: true,
    matched: true,
    schema_version: 1,
    snapshot_sha256: envelope.meta.intent_consistency.snapshot_sha256,
  });
  assert.match(envelope.meta.intent_consistency.snapshot_sha256, /^[0-9a-f]{64}$/);
});

await test('every AI-facing definition command exposes the same intent snapshot guard', () => {
  const modelCommands = [reportCreate, reportUpdate, adhocRun, adhocExport];
  for (const command of modelCommands) {
    const snapshotFlag = command.flags.find((flag) => flag.name === 'intent-snapshot');
    assert.ok(snapshotFlag);
    assert.match(snapshotFlag.desc, /model_type/);
    assert.throws(
      () => command.validate!(ctx({
        'report-name': 'Demo',
        'model-type': 'event',
        definition: '{"metrics":[{"event":"refund"}]}',
        'intent-snapshot': JSON.stringify({
          schema_version: 1,
          requirement: 'Count payment events.',
          model_type: 'event',
          definition: { metrics: [{ event: 'payment' }] },
        }),
      })),
      (error: any) => error.code === 'DEFINITION_INTENT_MISMATCH',
      `${command.resource} ${command.command} must reject definition drift`,
    );
  }

  const detailCommands = [eventDetailRun, eventDetailExport, entityDetailRun, entityDetailExport];
  for (const command of detailCommands) {
    const snapshotFlag = command.flags.find((flag) => flag.name === 'intent-snapshot');
    assert.ok(snapshotFlag);
    assert.doesNotMatch(snapshotFlag.desc, /model_type/);
    assert.doesNotMatch(snapshotFlag.desc, /model-type/);
    assert.match(snapshotFlag.desc, /final definition/);
    assert.throws(
      () => command.validate!(ctx({
        definition: '{"event":"refund"}',
        'intent-snapshot': JSON.stringify({
          schema_version: 1,
          requirement: 'Return payment event detail.',
          definition: { event: 'payment' },
        }),
      })),
      (error: any) => error.code === 'DEFINITION_INTENT_MISMATCH',
      `${command.resource} ${command.command} must reject definition drift`,
    );
  }
});

await test('intent drift fails before every gateway lifecycle request and absent snapshots add no evidence', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => { requests++; throw new Error('unexpected dispatch'); }) as typeof fetch;
  try {
    for (const operation of ['validateInput', 'dryRun', 'execute'] as const) {
      await assert.rejects(adhocRun[operation]!(ctx({
        'project-id': 1,
        'model-type': 'event',
        definition: '{"metrics":[{"event":"refund"}]}',
        'intent-snapshot': JSON.stringify({
          schema_version: 1, requirement: 'Count payment events.', model_type: 'event',
          definition: { metrics: [{ event: 'payment' }] },
        }),
      })), (error: any) => error.code === 'DEFINITION_INTENT_MISMATCH');
    }
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const noSnapshot = await dryBody(adhocRun, {
    'project-id': 1, 'model-type': 'event', definition: '{"metrics":[{"event":"payment"}]}',
  });
  assert.equal(JSON.parse(await formatOutput(noSnapshot.result, 'json')).meta?.intent_consistency, undefined);
});

await test('report create rejects metadata resolutions for tag reports before dispatch', () => {
  const resolutionsFlag = reportCreate.flags.find((flag) => flag.name === 'resolutions');
  assert.match(resolutionsFlag?.desc ?? '', /not supported with --model-type tag/);
  assert.throws(
    () => reportCreate.validate!(ctx({
      'project-id': 1,
      'report-name': 'Tag report',
      'model-type': 'tag',
      definition: '{"tag":{"tag_name":"vip_users"}}',
      resolutions: '{"request.tag.tag_name":{"raw_value":"VIP","resource_type":"tag","resource_key":"1"}}',
    })),
    /--resolutions is not supported with --model-type tag/,
  );
});

await test('report update validates definition requires model type', () => {
  assert.throws(
    () => reportUpdate.validate!(ctx({
      'project-id': 1,
      'report-id': 1001,
      'report-version': 2,
      definition: '{}',
    })),
    /--model-type is required/,
  );
});

await test('report update rejects resolutions without an unchanged definition', () => {
  assert.throws(
    () => reportUpdate.validate!(ctx({
      'project-id': 1,
      'report-id': 1001,
      'report-version': 2,
      'report-name': 'Demo',
      resolutions: '{"request.metrics[0].event":{"raw_value":"付费事件","resource_type":"event","resource_key":"payment"}}',
    })),
    /--resolutions requires --definition/,
  );
});

await test('report update rejects metadata resolutions for tag reports before dispatch', () => {
  assert.throws(
    () => reportUpdate.validate!(ctx({
      'project-id': 1,
      'report-id': 1001,
      'report-version': 2,
      'model-type': 'tag',
      definition: '{"tag":{"tag_name":"vip_users"}}',
      resolutions: '{"request.tag.tag_name":{"raw_value":"VIP","resource_type":"tag","resource_key":"1"}}',
    })),
    /--resolutions is not supported with --model-type tag/,
  );
});

await test('report update distinguishes clearing a description from leaving it unchanged', async () => {
  const base = { 'project-id': 1, 'report-id': 1001, 'report-version': 2 };
  const cleared = await dryBody(reportUpdate, { ...base, 'report-desc': '' });
  assert.deepEqual(cleared.body.input, {
    project_id: 1,
    report_id: 1001,
    version: 2,
    report_desc: '',
  });
  const renamed = await dryBody(reportUpdate, { ...base, 'report-name': 'Renamed' });
  assert.deepEqual(renamed.body.input, {
    project_id: 1,
    report_id: 1001,
    version: 2,
    report_name: 'Renamed',
  });
});

await test('report update rejects empty update payload', () => {
  assert.throws(
    () => reportUpdate.validate!(ctx({
      'project-id': 1,
      'report-id': 1001,
      'report-version': 2,
    })),
    /At least one/,
  );
});

await test('report list exposes strict page bounds and semantic model filters', async () => {
  const limit = reportList.flags.find((flag) => flag.name === 'limit');
  assert.equal(limit?.min, 1);
  assert.equal(limit?.max, 200);
  assert.match(limit?.desc ?? '', /Default: 50, max: 200/);
  assert.ok(reportList.flags.some((flag) => flag.name === 'queries'));
  assert.equal(reportList.flags.some((flag) => flag.name === 'query'), false);

  const dryRun = await dryBody(reportList, {
    'project-id': 1,
    queries: '["增长","留存"]',
    'model-types': '["event","sql"]',
    limit: 50,
    offset: 100,
  });
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    queries: ['增长', '留存'],
    model_types: ['event', 'sql'],
    limit: 50,
    offset: 100,
  });
});

await test('report list export forwards semantic model filters', async () => {
  const dryRun = await dryBody(reportListExport, {
    'project-id': 1,
    queries: '["增长","留存"]',
    'model-types': '["tag","revenue"]',
    'artifact-format': 'jsonl',
  });
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    queries: ['增长', '留存'],
    model_types: ['tag', 'revenue'],
    format: 'jsonl',
  });
});

await test('report-data run sends non-SQL AI-facing overrides without SQL params', async () => {
  const dryRun = await dryBody(reportDataRun, {
    'project-id': 1,
    'report-ids': '[1001]',
    filters: '{"relation":"and","items":[{"field":{"name":"country","type":"user_property"},"operator":"eq","values":["US"]}]}',
    'group-by': '[{"field":{"name":"country","type":"user_property"}}]',
    'request-id': 'cli_0123456789abcdef0123456789abcdef',
    'timeout-seconds': 60,
  });

  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    report_ids: [1001],
    request_id: 'cli_0123456789abcdef0123456789abcdef',
    filters: {
      relation: 'and',
      items: [
        { field: { name: 'country', type: 'user_property' }, operator: 'eq', values: ['US'] },
      ],
    },
    group_by: [
      { field: { name: 'country', type: 'user_property' } },
    ],
    timeout_seconds: 60,
  });
});

await test('report-data run sends SQL params separately from generic model overrides', async () => {
  const dryRun = await dryBody(reportDataRun, {
    'project-id': 1,
    'report-ids': '[1001]',
    'sql-params': '[{"name":"platform","value":"ios"},{"name":"part_date","start_time":"2026-07-01 00:00:00","end_time":"2026-07-09 23:59:59"}]',
  });

  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    report_ids: [1001],
    sql_params: [
      { name: 'platform', value: 'ios' },
      { name: 'part_date', start_time: '2026-07-01 00:00:00', end_time: '2026-07-09 23:59:59' },
    ],
  });
});

await test('analysis data consumers forward one explicit physical cluster route', async () => {
  const reportDryRun = await dryBody(reportDataRun, {
    'project-id': 1,
    'report-ids': '[1001]',
    'cluster-query-scope': 'SLAVE',
    'slave-cluster-id': 'jp',
  });
  assert.equal(reportDryRun.body.input.cluster_query_scope, 'SLAVE');
  assert.equal(reportDryRun.body.input.slave_cluster_id, 'jp');

  const dashboardDryRun = await dryBody(dashboardReportDataRun, {
    'project-id': 1,
    'dashboard-id': 2001,
    'cluster-query-scope': 'GLOBAL',
  });
  assert.equal(dashboardDryRun.body.input.cluster_query_scope, 'GLOBAL');
  assert.equal(dashboardDryRun.body.input.slave_cluster_id, undefined);

  const adhocDryRun = await dryBody(adhocRun, {
    'project-id': 1,
    'model-type': 'event',
    definition: '{"metrics":[]}',
    'cluster-query-scope': 'SLAVE',
    'slave-cluster-id': 'jp',
  });
  assert.equal(adhocDryRun.body.input.cluster_query_scope, 'SLAVE');
  assert.equal(adhocDryRun.body.input.slave_cluster_id, 'jp');
});

await test('analysis data consumers reject ambiguous physical cluster routes locally', () => {
  for (const command of [reportDataRun, dashboardReportDataRun, adhocRun]) {
    assert.throws(
      () => command.validate!(ctx({
        'cluster-query-scope': 'SLAVE',
      })),
      /--slave-cluster-id is required/,
    );
    assert.throws(
      () => command.validate!(ctx({
        'cluster-query-scope': 'GLOBAL',
        'slave-cluster-id': 'jp',
      })),
      /--slave-cluster-id is allowed only/,
    );
  }
});

await test('analysis lookup commands use gateway capabilities and snake_case input', async () => {
  const filterValues = await dryBody(filterValueList, {
    'project-id': 1,
    'property-name': 'country',
    'table-type': 'event',
    'event-name': 'payment',
    'search-prefix': 'J',
    'cluster-date-policy': 'LATEST',
  });
  assert.match(filterValues.url, /analysis\.filter_value\.list\/dry-run$/);
  assert.deepEqual(filterValues.body.input, {
    project_id: 1,
    property_name: 'country',
    table_type: 'event',
    event_name: 'payment',
    search_prefix: 'J',
    cluster_date_policy: 'LATEST',
  });

  const queryClusters = await dryBody(queryClusterList, {
    'project-id': 1,
  });
  assert.match(queryClusters.url, /analysis\.query_cluster\.list\/dry-run$/);
  assert.deepEqual(queryClusters.body.input, { project_id: 1 });
});

await test('filter-value help defines LATEST as a computed tag or cluster snapshot', () => {
  const policy = filterValueList.flags.find((flag) => flag.name === 'cluster-date-policy')?.desc ?? '';

  assert.match(policy, /user tag\/cluster/i);
  assert.match(policy, /latest available computed result snapshot/i);
  assert.match(policy, /not a tag definition or configuration release/i);
});

await test('report-data command help describes AI-facing overrides and SQL value-only params', () => {
  const flagDesc = (name: string) => reportDataRun.flags.find((flag) => flag.name === name)?.desc ?? '';

  assert.match(flagDesc('filters'), /AI-facing/);
  assert.match(flagDesc('filters'), /SQL-only requests reject/);
  assert.match(flagDesc('filters'), /mixed batches warn/);
  assert.match(flagDesc('group-by'), /--time-granularity/);
  assert.match(flagDesc('sql-params'), /SQL reports only/);
  assert.match(flagDesc('sql-params'), /analysis report get/);
  assert.match(flagDesc('sql-params'), /every definition.params/);
  assert.match(flagDesc('sql-params'), /options\[\]\.name/);
  assert.match(flagDesc('sql-params'), /never send options\[\]\.value/i);
  assert.match(flagDesc('sql-params'), /Do not send definition fields/);
  assert.match(flagDesc('sql-params'), /paramType/);
  assert.match(reportDataRun.description, /Mixed-model batches continue/);
});

await test('report-data selector runtime error explains the option-name contract without retrying', async () => {
  clearCapabilityGatewayRoutesForTest();
  registerCapabilityGatewayRoute('analysis', { gatewayDomain: 'analysis' });
  const host = 'https://ta.example.com';
  setCliTokenManual('analysis-contract-test-token', host);
  const requestedUrls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (request: any) => {
    requestedUrls.push(String(request));
    return new Response(JSON.stringify({
      ok: false,
      error: {
        code: 'INVALID_REPORT_DEFINITION',
        message: 'checkSqlViewParam [Selector:selector3] error: selectorName invalid',
      },
    }), { status: 200 });
  }) as typeof fetch;
  try {
    await assert.rejects(
      () => reportDataRun.execute(ctx({
        'project-id': 196,
        'report-ids': '[13270558]',
        'sql-params': '[{"name":"selector3","value":" "}]',
      })),
      (error: unknown) => {
        assert.ok(error instanceof CapabilityGatewayError);
        assert.equal(error.code, 'INVALID_REPORT_DEFINITION');
        assert.match(error.hint ?? '', /options\[\]\.name/);
        assert.match(error.hint ?? '', /Do not pass options\[\]\.value/i);
        assert.match(error.hint ?? '', /do not guess or automatically rewrite/i);
        return true;
      },
    );
    assert.equal(
      requestedUrls.filter((url) => url.includes('/capabilities/analysis.report_data.run/execute')).length,
      1,
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearCliToken(host);
  }
});

await test('preview rows help publishes the path per-level node exception', () => {
  const previewRows = adhocRun.flags.find((flag) => flag.name === 'preview-rows')!;
  assert.match(previewRows.desc, /path results/i);
  assert.match(previewRows.desc, /per path level/i);
  assert.match(previewRows.desc, /more/i);
});

await test('report-data export maps artifact-format to format and omits inline limit', async () => {
  const dryRun = await dryBody(reportDataExport, {
    'project-id': 1,
    'report-ids': '[1001]',
    'artifact-format': 'jsonl',
    'timeout-seconds': 3600,
  });

  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    report_ids: [1001],
    timeout_seconds: 3600,
    format: 'jsonl',
  });
});

await test('management commands map exact capability ids and snake_case ids', async () => {
  assert.deepEqual(
    (await dryBody(reportChangeLogGet, {
      'project-id': 1,
      'report-id': 1001,
      'history-version': 3,
    })).body.input,
    { project_id: 1, report_id: 1001, version: 3 },
  );
  assert.deepEqual(
    (await dryBody(dashboardReportAdd, {
      'project-id': 1,
      'dashboard-id': 2001,
      'report-ids': '[1001,1002]',
    })).body.input,
    { project_id: 1, dashboard_id: 2001, report_ids: [1001, 1002] },
  );
});

await test('adhoc funnel preflight reports every step-filter shape error together without leaking values', () => {
  const definition = {
    funnel: { steps: [{ event: 'payment', filters: [{ field: { name: 'private-business-field', type: 'event_property' }, operator: 'eq', values: [true] }] }] },
  };
  for (const command of [adhocRun, adhocExport]) {
    assert.throws(() => command.preflight!(ctx({ 'project-id': 1, 'model-type': 'funnel', definition })), (error: any) => {
      assert.equal(error.code, 'INVALID_ANALYSIS_DEFINITION');
      assert.match(error.message, /definition\.funnel\.steps\[0\]\.filters\[0\].*event_property_name/);
      assert.match(error.message, /values.*string/);
      assert.doesNotMatch(error.message, /private-business-field/);
      assert.match(error.hint, /all.*together/i);
      return true;
    });
  }
});

await test('adhoc run maps AI-facing SQL definition and model type to gateway input', async () => {
  const sql = 'SELECT "#user_id", "$part_event" FROM hive.ta.v_event_1 WHERE "$part_date" = \'2026-07-15\' LIMIT 10';
  const dryRun = await dryBody(adhocRun, {
    'project-id': 1,
    'model-type': 'sql',
    definition: JSON.stringify({ sql }),
    'request-id': 'cli_0123456789abcdef0123456789abcdef',
    'timeout-seconds': 60,
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.adhoc.run/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    model_type: 'sql',
    definition: { sql },
    request_id: 'cli_0123456789abcdef0123456789abcdef',
    timeout_seconds: 60,
  });
});

await test('adhoc timezone help documents project requirements and preserves existing request mapping', async () => {
  const input = {
    'project-id': 1,
    'model-type': 'sql',
    definition: { sql: 'SELECT 1' },
  };
  for (const command of [adhocRun, adhocExport]) {
    const flag = command.flags.find(({ name }) => name === 'zone-offset');
    assert.equal(flag?.required, false);
    assert.equal(flag?.default, undefined);
    assert.match(flag?.desc ?? '', /require project timezone conversion and a configured offset/i);

    const omitted = await dryBody(command, input);
    assert.equal(Object.hasOwn(omitted.body.input, 'zone_offset'), false);
    for (const offset of [0, 8, 99]) {
      const explicit = await dryBody(command, { ...input, 'zone-offset': offset });
      assert.equal(explicit.body.input.zone_offset, offset);
    }
  }
});

await test('adhoc forwards corrected ordered funnel filters unchanged and keeps existence filters valid', async () => {
  const definition = {
    time_range: { mode: 'custom', start_time: '2026-08-20 00:00:00', end_time: '2026-09-01 23:59:59' },
    funnel: { steps: [
      { event: 'register' },
      { event: 'login', filters: [{ event_property_name: 'channel', operator: 'exists' }] },
      { event: 'payment', filters: [{ event_property_name: 'is_first_pay', operator: 'eq', values: ['true'] }] },
    ], window: { value: 7, unit: 'day' } },
  };
  const original = JSON.stringify(definition);
  for (const command of [adhocRun, adhocExport]) {
    const dryRun = await dryBody(command, { 'project-id': 1, 'model-type': 'funnel', definition, 'zone-offset': 99 });
    assert.deepEqual(dryRun.body.input.definition, definition);
    assert.equal(dryRun.body.input.zone_offset, 99);
  }
  assert.equal(JSON.stringify(definition), original);
});

for (const eventOnly of [false, true]) {
  await test(`AI definition commands preserve ${eventOnly ? 'event-only' : 'generic'} list filters and text operators`, async () => {
    const listField = eventOnly
      ? { event_property_name: 'actions' }
      : { field: { name: 'action_list', type: 'tag' } };
    const filters = [
      { ...listField, operator: 'array_contains', values: ['share'] },
      { ...listField, operator: 'array_not_contains', values: ['task'] },
      ...['eq', 'neq', 'contains', 'not_contains', 'regex', 'not_regex'].map((element_operator) => ({
        ...listField, operator: 'array_element_match', element_position: -1, element_operator, values: ['task'],
      })),
      ...['exists', 'not_exists'].map((element_operator) => ({
        ...listField, operator: 'array_element_match', element_position: 1, element_operator,
      })),
      { ...listField, operator: 'exists' },
      { ...listField, operator: 'not_exists' },
      ...['contains', 'not_contains'].map((operator) => ({
        ...(eventOnly ? { event_property_name: 'action_name' } : { field: { name: 'action_name', type: 'user_property' } }),
        operator, values: ['share'],
      })),
    ];
    const modelType = eventOnly ? 'funnel' : 'event';
    const definition = {
      time_range: { mode: 'previous', unit: 'day', value: 7 },
      ...(eventOnly
        ? { funnel: { steps: [{ event: 'login', filters }, { event: 'share' }], window: { value: 7, unit: 'day' } } }
        : { metrics: [{ event: 'login', aggregation: 'user_count' }], filters }),
    };
    const original = JSON.stringify(definition);
    for (const command of [reportCreate, reportUpdate, adhocRun, adhocExport]) {
      const input = {
        'project-id': 1,
        'report-name': 'List filters',
        'report-id': 1001,
        'report-version': 2,
        'model-type': modelType,
        definition: command === reportCreate || command === adhocRun ? original : definition,
      };
      command.preflight?.(ctx(input));
      const dryRun = await dryBody(command, input);
      assert.deepEqual(dryRun.body.input.definition, definition);
      assert.equal(dryRun.body.input.model_type, modelType);
    }
    assert.equal(JSON.stringify(definition), original);
  });
}

await test('funnel compound filters preserve nested event-only leaves in run and export', async () => {
  const leaf = { event_property_name: 'channel', operator: 'eq', values: ['app'] };
  const definition = {
    time_range: { mode: 'previous', unit: 'day', value: 7 },
    funnel: { steps: [{ event: 'login' }, { event: 'pay', filters: [{ relation: 'or', items: [leaf, { relation: 'and', items: [leaf] }] }] }] },
  };
  for (const command of [adhocRun, adhocExport]) {
    command.preflight!(ctx({ 'project-id': 1, 'model-type': 'funnel', definition }));
    assert.deepEqual((await dryBody(command, { 'project-id': 1, 'model-type': 'funnel', definition })).body.input.definition, definition);
    const invalid = { funnel: { steps: [{ event: 'pay', filters: [{ items: [{ items: [leaf], values: ['private-value'] }, { items: [] }] }] }] } };
    assert.throws(() => command.preflight!(ctx({ 'project-id': 1, 'model-type': 'funnel', definition: invalid })), (error: any) => {
      assert.match(error.message, /filters\[0\]\.items\[0\].*compound/);
      assert.match(error.message, /filters\[0\]\.items\[1\]\.items.*non-empty/);
      assert.doesNotMatch(error.message, /private-value/);
      return true;
    });
  }
});

await test('adhoc preserves event display_name for hosts that support it instead of silently stripping fields', async () => {
  const definition = { metrics: [{ event: 'payment', aggregation: 'sum', property: 'pay_amount', display_name: 'Revenue' }] };
  const dryRun = await dryBody(adhocRun, { 'project-id': 1, 'model-type': 'event', definition });
  assert.deepEqual(dryRun.body.input.definition, definition);
});

await test('adhoc run forwards deterministic metadata resolutions', async () => {
  const resolutions = {
    'request.metrics[0].event': {
      raw_value: '付费事件',
      resource_type: 'event',
      resource_key: 'payment',
    },
  };
  const dryRun = await dryBody(adhocRun, {
    'project-id': 1,
    'model-type': 'event',
    definition: '{"metrics":[{"event":"付费事件"}]}',
    resolutions: JSON.stringify(resolutions),
  });

  assert.deepEqual(dryRun.body.input.resolutions, resolutions);
});

await test('adhoc export maps artifact-format to format and omits inline limit', async () => {
  const dryRun = await dryBody(adhocExport, {
    'project-id': 1,
    'model-type': 'sql',
    definition: '{"sql":"select * from events"}',
    'artifact-format': 'csv',
    'timeout-seconds': 3600,
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.adhoc.export/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    model_type: 'sql',
    definition: { sql: 'select * from events' },
    format: 'csv',
    timeout_seconds: 3600,
  });
});

await test('event-detail run sends AI-facing definition to gateway', async () => {
  const definition = {
    event: 'login',
    time_range: {
      mode: 'absolute',
      start_time: '2026-07-01 00:00:00',
      end_time: '2026-07-01 23:59:59',
    },
    filters: {
      relation: 'and',
      items: [
        { field: { name: 'country', type: 'user_property' }, operator: 'eq', values: ['US'] },
      ],
    },
    properties: ['#event_time', { name: 'country', type: 'user_property' }],
    sort: [{ field: '#event_time', order: 'desc' }],
  };
  const dryRun = await dryBody(eventDetailRun, {
    'project-id': 1,
    definition: JSON.stringify(definition),
    'request-id': 'cli_0123456789abcdef0123456789abcdef',
    'use-cache': true,
    'zone-offset': 8,
    'timeout-seconds': 60,
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.event_detail.run/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    definition,
    request_id: 'cli_0123456789abcdef0123456789abcdef',
    use_cache: true,
    zone_offset: 8,
    timeout_seconds: 60,
  });
});

await test('event-detail export accepts jsonl artifact format', async () => {
  const definition = {
    event: 'login',
    time_range: { mode: 'relative', relative_date_range: '0-7' },
  };
  const dryRun = await dryBody(eventDetailExport, {
    'project-id': 1,
    definition: JSON.stringify(definition),
    'artifact-format': 'jsonl',
    'timeout-seconds': 3600,
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.event_detail.export/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    definition,
    format: 'jsonl',
    timeout_seconds: 3600,
  });
});

await test('entity-detail run sends cohort definition to gateway', async () => {
  const definition = {
    entity: 'user',
    cohort: {
      relation: 'and',
      items: [
        {
          field: { name: 'level', type: 'user_property' },
          operator: 'gte',
          values: [1],
        },
      ],
    },
    properties: ['#user_id', { name: 'country', type: 'user_property' }],
    sort: [{ field: '#user_id', order: 'asc' }],
  };
  const dryRun = await dryBody(entityDetailRun, {
    'project-id': 1,
    definition: JSON.stringify(definition),
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.entity_detail.run/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    definition,
  });
});

await test('entity-detail export accepts jsonl artifact format', async () => {
  const definition = {
    entity: { id: 123 },
    cohort: {
      relation: 'and',
      items: [
        {
          field: { name: 'level', type: 'user_property' },
          operator: 'gte',
          values: [1],
        },
      ],
    },
  };
  const dryRun = await dryBody(entityDetailExport, {
    'project-id': 1,
    definition: JSON.stringify(definition),
    'artifact-format': 'jsonl',
  });

  assert.equal(
    dryRun.url,
    'https://ta.example.com/api/cli/analysis/v1/capabilities/analysis.entity_detail.export/dry-run',
  );
  assert.deepEqual(dryRun.body.input, {
    project_id: 1,
    definition,
    format: 'jsonl',
  });
});

await test('run inspect and artifact download use the configured analysis gateway route', () => {
  assert.deepEqual(
    runInspect.dryRun!(ctx({
      'run-id': 'run_0123456789abcdef0123456789abcdef',
    })),
    {
      method: 'GET',
      url: 'https://ta.example.com/api/cli/analysis/v1/runs/run_0123456789abcdef0123456789abcdef',
    },
  );

  assert.deepEqual(
    artifactDownload.dryRun!(ctx({
      'run-id': 'run_0123456789abcdef0123456789abcdef',
      'artifact-id': 'artifact_0123456789abcdef0123456789abcdef',
      output: '/tmp/result.jsonl.gz',
    })),
    {
      method: 'GET',
      url: 'https://ta.example.com/api/cli/analysis/v1/runs/run_0123456789abcdef0123456789abcdef/artifacts/artifact_0123456789abcdef0123456789abcdef/download',
      output_path: '/tmp/result.jsonl.gz',
    },
  );
});

await test('adhoc exposes 13 AI models and report write exposes 13 plus tag', () => {
  const modelTypeDesc = adhocRun.flags.find((flag) => flag.name === 'model-type')?.desc ?? '';
  const definitionDesc = adhocRun.flags.find((flag) => flag.name === 'definition')?.desc ?? '';
  const reportCreateModelTypeDesc = reportCreate.flags.find((flag) => flag.name === 'model-type')?.desc ?? '';
  const reportUpdateDefinitionDesc = reportUpdate.flags.find((flag) => flag.name === 'definition')?.desc ?? '';

  assert.equal(AI_MODEL_TYPE_VALUES.length, 13);
  assert.equal(new Set(AI_MODEL_TYPE_VALUES).size, 13);
  assert.deepEqual([...AI_MODEL_TYPE_VALUES], [
    'event',
    'retention',
    'funnel',
    'distribution',
    'attribution',
    'interval',
    'path',
    'prop_analysis',
    'sql',
    'session',
    'heat_map',
    'rank_list',
    'revenue',
  ]);
  assert.match(modelTypeDesc, /event/);
  assert.match(modelTypeDesc, /revenue/);
  assert.match(modelTypeDesc, /13 total/);
  assert.match(modelTypeDesc, /10 common/);
  assert.match(modelTypeDesc, /session \(session analysis\)/);
  assert.match(modelTypeDesc, /3 scenario models/);
  assert.match(modelTypeDesc, /not ad-hoc model_type values/);
  assert.doesNotMatch(modelTypeDesc, /generic schema-defined scenario/);
  assert.match(modelTypeDesc, /sql/);
  assert.match(definitionDesc, /\{"sql":"select/);
  assert.match(definitionDesc, /params/);
  assert.match(definitionDesc, /Text:name/);
  assert.match(definitionDesc, /cluster_date_policy accepts LATEST \(default\), AUTO/);
  assert.match(definitionDesc, /each analysis date/);
  assert.match(definitionDesc, /global filters support user_property, cluster, and tag only/);
  assert.match(definitionDesc, /event_property is not supported/);
  assert.match(definitionDesc, /session_interval must be a positive integer/);
  assert.match(definitionDesc, /session_unit accepts second \(1\.\.3600\), minute \(1\.\.1440\), hour \(1\.\.168\), or day \(1\.\.180\)/);
  assert.equal(REPORT_WRITE_MODEL_TYPE_VALUES.length, 14);
  assert.deepEqual([...REPORT_WRITE_MODEL_TYPE_VALUES], [
    ...AI_MODEL_TYPE_VALUES,
    'tag',
  ]);
  assert.match(reportCreateModelTypeDesc, /13 total/);
  assert.match(reportCreateModelTypeDesc, /tag for saved tag report data/);
  assert.doesNotMatch(reportCreateModelTypeDesc, /history_tag/);
  assert.doesNotMatch(reportCreateModelTypeDesc, /generic schema-defined scenario/);
  assert.match(reportUpdateDefinitionDesc, /Text:name/);
  assert.match(reportUpdateDefinitionDesc, /funnel\.steps\[\]\.display_name/);
  assert.match(reportUpdateDefinitionDesc, /report get returns it/);
  assert.match(reportUpdateDefinitionDesc, /report create\/update preserves it/);
  assert.match(reportUpdateDefinitionDesc, /one compound group level only/);
  assert.match(reportUpdateDefinitionDesc, /Historical deeper trees remain readable/);
  assert.match(reportUpdateDefinitionDesc, /model_type=tag/);
  assert.match(reportUpdateDefinitionDesc, /tag_name/);
});

await test('query follow-up commands use context ids instead of raw QP', async () => {
  assert.deepEqual(
    (await dryBody(queryContextGet, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      source: '{"report_id":10}',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      source: { report_id: 10 },
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownEventsRun, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      source: '{"report_id":10}',
      coordinate: '{"date":"2026-07-01","group_values":["Beijing"],"metric_index":0}',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      source: { report_id: 10 },
      coordinate: { date: '2026-07-01', group_values: ['Beijing'], metric_index: 0 },
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownEventsExport, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      source: '{"report_id":10}',
      coordinate: '{"date":"2026-07-01","group_values":["Beijing"],"metric_index":0}',
      'artifact-format': 'csv',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      source: { report_id: 10 },
      coordinate: { date: '2026-07-01', group_values: ['Beijing'], metric_index: 0 },
      format: 'csv',
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownEntitiesRun, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      coordinate: '{"cohort_date":"2026-07-01","group_values":[],"period_index":1,"population":"retained"}',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      coordinate: { cohort_date: '2026-07-01', group_values: [], period_index: 1, population: 'retained' },
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownSessionDetailsRun, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      coordinate: '{"date":"2026-08-30","group_values":["add_to_cart"]}',
      'preview-rows': 100,
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      coordinate: { date: '2026-08-30', group_values: ['add_to_cart'] },
      preview_rows: 100,
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownUserEventsRun, {
      'project-id': 1,
      'drilldown-context-id': 'drill_0123456789abcdef0123456789abcdef',
      'user-id': 'u1',
    })).body.input,
    {
      project_id: 1,
      drilldown_context_id: 'drill_0123456789abcdef0123456789abcdef',
      user_id: 'u1',
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownEntitiesExport, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      source: '{"report_id":10}',
      coordinate: '{"date":"2026-07-01","group_values":[],"step":2,"population":"completed"}',
      'artifact-format': 'csv',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      source: { report_id: 10 },
      coordinate: { date: '2026-07-01', group_values: [], step: 2, population: 'completed' },
      format: 'csv',
    },
  );
  assert.deepEqual(
    (await dryBody(drilldownUserEventsExport, {
      'project-id': 1,
      'drilldown-context-id': 'drill_0123456789abcdef0123456789abcdef',
      'user-id': 'u1',
      'artifact-format': 'csv',
    })).body.input,
    {
      project_id: 1,
      drilldown_context_id: 'drill_0123456789abcdef0123456789abcdef',
      user_id: 'u1',
      format: 'csv',
    },
  );
  assert.deepEqual(
    (await dryBody(queryCreateResultCluster, {
      'project-id': 1,
      'query-context-id': 'ctx_0123456789abcdef0123456789abcdef',
      source: '{"report_id":10}',
      coordinate: '{"date":"2026-07-01","group_values":["Beijing"],"metric_index":1}',
      'cluster-name': 'ai_saved_users',
      'display-name': 'AI saved users',
    })).body.input,
    {
      project_id: 1,
      query_context_id: 'ctx_0123456789abcdef0123456789abcdef',
      source: { report_id: 10 },
      coordinate: { date: '2026-07-01', group_values: ['Beijing'], metric_index: 1 },
      cluster_name: 'ai_saved_users',
      display_name: 'AI saved users',
    },
  );
});

await test('user event drilldown run and export accept exactly one identity and preserve the account string', async () => {
  const context = {
    'project-id': 1,
    'drilldown-context-id': 'drill_0123456789abcdef0123456789abcdef',
  };
  const accountId = ' 00001-PlayFab ';
  for (const command of [drilldownUserEventsRun, drilldownUserEventsExport]) {
    const { body } = await dryBody(command, { ...context, 'account-id': accountId });
    assert.equal(body.input.account_id, accountId);
    assert.equal('user_id' in body.input, false);
    await assert.rejects(dryBody(command, context), /Pass one of --user-id or --account-id/);
    await assert.rejects(
      dryBody(command, { ...context, 'user-id': 'u1', 'account-id': accountId }),
      /Pass only one of --user-id or --account-id/,
    );
    for (const invalidAccountId of ['', ' ']) {
      await assert.rejects(
        dryBody(command, { ...context, 'account-id': invalidAccountId }),
        /--account-id must not be blank/,
      );
    }
  }
});

await test('analysis result run commands do not expose pagination offsets', () => {
  assert.equal(adhocRun.flags.some((flag) => flag.name === 'offset'), false);
  assert.equal(drilldownEventsRun.flags.some((flag) => flag.name === 'offset'), false);
  assert.equal(drilldownEventsExport.flags.some((flag) => flag.name === 'limit'), false);
  assert.equal(drilldownEventsExport.flags.some((flag) => flag.name === 'offset'), false);
  assert.equal(drilldownEntitiesRun.flags.some((flag) => flag.name === 'offset'), false);
  assert.equal(drilldownEntitiesExport.flags.some((flag) => flag.name === 'limit'), false);
  assert.equal(drilldownEntitiesExport.flags.some((flag) => flag.name === 'offset'), false);
  assert.equal(drilldownUserEventsRun.flags.some((flag) => flag.name === 'page-num'), false);
  assert.equal(drilldownUserEventsRun.flags.some((flag) => flag.name === 'page-size'), false);
  assert.equal(drilldownUserEventsExport.flags.some((flag) => flag.name === 'limit'), false);
  assert.equal(drilldownUserEventsExport.flags.some((flag) => flag.name === 'page-num'), false);
  assert.equal(drilldownUserEventsExport.flags.some((flag) => flag.name === 'page-size'), false);
});

process.stdout.write(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
