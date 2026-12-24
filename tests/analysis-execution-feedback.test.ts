import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CapabilityGatewayError } from '../src/core/capability-api.ts';
import { capabilityGatewayHint } from '../src/framework/runner.ts';

const adhoc = 'analysis.adhoc.run';
const csv = 'metadata.data_table.csv_write';
const gateway = [
  "import { runCommand } from './src/framework/runner.ts';",
  "import { setCliTokenManual } from './src/core/cli-token.ts';",
  "import { registerCapabilityGatewayRoute } from './src/core/capability-routing.ts';",
  "import { adhocRun } from './src/commands/te-analysis/adhoc/run.ts';",
  "import { dataTableCsvWrite } from './src/commands/metadata/data-table/csv-write.ts';",
  "const host = 'https://analysis-feedback.invalid';",
  "registerCapabilityGatewayRoute('metadata', { gatewayDomain: 'analysis' });",
  "setCliTokenManual('local-test-only', host);",
  "const { capability, opts, response, status } = JSON.parse(process.argv[1]);",
  "globalThis.fetch = async (url, init) => {",
  "  console.log(JSON.stringify({ url, input: JSON.parse(init.body).input }));",
  "  return new Response(JSON.stringify(response), { status });",
  "};",
  "await runCommand(capability === adhocRun.capabilityId ? adhocRun : dataTableCsvWrite, opts, { host, format: 'json' });",
].join('\n');

function failure(capability: string, error: object, meta: object, status = 200) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'analysis-feedback-'));
  try {
    const opts = capability === adhoc
      ? { projectId: 1, modelType: 'sql', definition: '{"sql":"SELECT 1"}' }
      : { projectId: 1, operation: 'create', inputFileId: 'ifile_' + '1'.repeat(32) };
    const arg = { capability, opts, response: { ok: false, error: { type: 'api', ...error }, meta }, status };
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', gateway, JSON.stringify(arg)], {
      encoding: 'utf8',
      env: { HOME: home, PATH: process.env.PATH, CI: '1', AE_CLI_NO_COMPAT_CHECK: '1' },
    });
    assert.equal(result.status, 1, result.stderr);
    const calls = result.stdout.trim().split('\n').filter(Boolean);
    assert.equal(calls.length, 1, result.stderr);
    const call = JSON.parse(calls[0]);
    assert.equal(call.url, 'https://analysis-feedback.invalid/api/cli/analysis/v1/capabilities/' + capability + '/execute');
    const receipt = JSON.parse(result.stderr.slice(result.stderr.indexOf('{')));
    assert.equal(receipt.ok, false);
    assert.equal(receipt.data, undefined);
    assert.doesNotMatch(result.stderr, /SELECT 1|ifile_1|local-test-only/);
    return { input: call.input, receipt };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test('failed SQL retains its dispatched ID, unchanged SQL and project defaults with no automatic retry', () => {
  const { input, receipt } = failure(adhoc, { code: 'QUERY_FAILED', message: 'Error executing query' }, { invocation_id: 'inv-a' }, 502);
  assert.match(input.request_id, /^cli_[0-9a-f]{32}$/);
  assert.deepEqual(input, { project_id: 1, model_type: 'sql', definition: { sql: 'SELECT 1' }, request_id: input.request_id });
  assert.equal(receipt.meta.request_id, input.request_id);
  assert.equal(receipt.meta.invocation_id, 'inv-a');
  assert.equal(receipt.meta.capability_id, adhoc);
  assert.equal(receipt.error.code, 'QUERY_FAILED');
  assert.match(receipt.error.hint, /request_id/);
  assert.match(receipt.error.hint, /query engine/i);
  assert.match(receipt.error.hint, /zero/i);
  assert.doesNotMatch(receipt.error.hint, /timezone|zone.offset/i);
});

test('gateway business failure preserves both trace fields and never returns an empty result', () => {
  const requestId = 'cli_' + 'a'.repeat(32);
  const message = 'Analysis query failed, request_id=' + requestId + ': Error executing query';
  const { receipt } = failure(adhoc, { code: 'QUERY_FAILED', message }, {
    capability_id: adhoc, request_id: requestId, invocation_id: 'inv-a',
  });
  assert.equal(receipt.error.message, message);
  assert.equal(receipt.meta.request_id, requestId);
  assert.equal(receipt.meta.invocation_id, 'inv-a');
  assert.match(receipt.error.hint, /query engine/i);
});

test('failed CSV writes keep the invocation ID and advise checking the write before any retry', () => {
  const { input, receipt } = failure(csv, { code: 'BACKEND_OPERATION_FAILED', message: 'Running fail.' }, {
    capability_id: csv, invocation_id: 'inv-b',
  });
  assert.equal(input.request_id, undefined);
  assert.equal(receipt.meta.request_id, undefined);
  assert.equal(receipt.meta.invocation_id, 'inv-b');
  assert.equal(receipt.error.message, 'Running fail.');
  assert.match(receipt.error.hint, /invocation_id/);
  assert.match(receipt.error.hint, /metadata data-table list --project-id/);
  assert.match(receipt.error.hint, /before retrying/i);
  assert.doesNotMatch(receipt.error.hint, /request_id/);
});

test('prefer a specific server hint and keep the server response ID separate from a client ID', () => {
  const meta = { capability_id: adhoc, invocation_id: 'inv-c', request_id: 'cli_' + 'f'.repeat(32) };
  const { receipt, input } = failure(adhoc, { code: 'QUERY_FAILED', message: 'Failed', hint: 'Inspect server status.' }, meta);
  assert.equal(receipt.error.hint, 'Inspect server status.');
  assert.equal(receipt.meta.request_id, meta.request_id);
  assert.equal(receipt.meta.client_request_id, input.request_id);
});

test('unrelated errors and validations never acquire an execution failure hint', () => {
  assert.equal(capabilityGatewayHint(new CapabilityGatewayError('Failed', 'QUERY_FAILED', 500, undefined, { capability_id: 'other' })), undefined);
  assert.equal(capabilityGatewayHint(new CapabilityGatewayError('Failed', 'INVALID_INPUT_FILE', 422, undefined, { capability_id: csv })), undefined);
});

function successfulCall(capability: string, opts: object, data: object) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'analysis-success-'));
  try {
    const args = {
      capability,
      opts,
      response: { ok: true, data, meta: { capability_id: capability, invocation_id: 'batch-a' } },
      status: 200,
    };
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', gateway, JSON.stringify(args)],
      {
        encoding: 'utf8',
        env: { HOME: home, PATH: process.env.PATH, CI: '1', AE_CLI_NO_COMPAT_CHECK: '1' },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const [request, ...lines] = result.stdout.trim().split('\n');
    return { input: JSON.parse(request).input, response: JSON.parse(lines.join('\n')) };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test('a successful append does not assert read visibility or start another write', () => {
  const accepted = {
    operation: 'incremental_update',
    data_table_id: 3,
    succeed_row_count: 1,
    failed_row_count: 0,
  };
  const { input, response } = successfulCall(
    csv,
    {
      projectId: 1,
      operation: 'incremental_update',
      dataTableId: 3,
      inputFileId: 'ifile_' + '1'.repeat(32),
    },
    accepted,
  );
  assert.equal(input.operation, accepted.operation);
  assert.equal(response.meta.invocation_id, 'batch-a');
  assert.equal(response.data.succeed_row_count, 1);
  assert.equal(response.data.read_visibility, 'unverified');
  assert.match(response.data.next_check, /business key/);
  assert.match(response.data.next_check, /--use-cache false/);
  assert.match(response.data.next_check, /do not repeat/i);
});

test('query clocks preserve stored local time, fixed offsets and unknown without assuming UTC', () => {
  for (const [offset, label] of [
    [99, 'Stored local time (no conversion)'],
    [8, 'UTC+08:00'],
    [-3, 'UTC-03:00'],
    [null, 'Unknown'],
  ]) {
    const { input, response } = successfulCall(
      adhoc,
      {
        projectId: 1,
        modelType: 'sql',
        definition: '{"sql":"SELECT 1"}',
        useCache: false,
      },
      { rows: [[1]], effective_zone_offset: offset },
    );
    assert.equal(input.use_cache, false);
    assert.equal(response.data.effective_zone_offset, offset);
    assert.equal(response.data.effective_zone_label, label);
  }
});
