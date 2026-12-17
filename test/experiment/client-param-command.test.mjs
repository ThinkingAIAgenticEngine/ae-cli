import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const configDir = mkdtempSync(join(tmpdir(), 'ae-experiment-client-param-'));
writeFileSync(join(configDir, 'cli-token.json'), JSON.stringify({ url: 'http://localhost', token: 'cli_test_token' }));
after(() => rmSync(configDir, { recursive: true, force: true }));

function invoke(args, endpoint, data) {
  const hook = 'data:text/javascript,' + encodeURIComponent(`
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname;
      const headers = { 'Content-Type': 'application/json' };
      if (path === '/v1/ta/cli/config') return new Response(JSON.stringify({data:{versions:{}}}), { headers });
      if (path !== ${JSON.stringify(endpoint)} || new Headers(init.headers).get('cli-token') !== 'cli_test_token') {
        throw new Error('Unexpected gateway or missing token: ' + path);
      }
      const input = JSON.parse(init.body).input;
      return new Response(JSON.stringify({ok:true, data:${JSON.stringify(data ?? null)} ?? input}), { headers });
    };
  `);
  return spawnSync(process.execPath, ['--import', 'tsx', '--import', hook, 'src/index.ts',
    '--no-update-check', 'experiment', ...args], {
    encoding: 'utf8', env: { ...process.env, CI: 'true', TE_AGENT_CLI_CONFIG_DIR: configDir },
  });
}

function endpoint(action, phase = 'execute') {
  return `/api/cli/engage/v1/capabilities/experiment.client_param.${action}/${phase}`;
}

test('experiment parameters use typed flags and the experiment gateway routes', () => {
  const name = ['-p', '1', '--column-name', 'plan'];
  const cases = [
    [['client-param', 'list', '-p', '1'], endpoint('list'), { project_id: 1 }],
    [['client-param', 'create', ...name, '--column-type', 'varchar', '--alternative-val', '["gold"]', '--dry-run'],
      endpoint('create', 'dry-run'), { project_id: 1, column_name: 'plan', column_type: 'varchar', alternative_val: ['gold'] }],
    [['client-param', 'update', ...name, '--column-desc', '', '--alternative-val', '[]'],
      endpoint('update'), { project_id: 1, column_name: 'plan', column_desc: '', alternative_val: [] }],
    [['client-param', 'update', ...name, '--column-remark', 'SDK plan'],
      endpoint('update'), { project_id: 1, column_name: 'plan', column_remark: 'SDK plan' }],
  ];
  for (const [args, route, input] of cases) {
    const result = invoke(args, route);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).data, input);
  }
});

test('delete requires confirmation and preserves blocking experiment IDs', () => {
  const args = ['client-param', 'delete', '-p', '1', '--column-name', 'plan'];
  const rejected = invoke(args, '/unexpected-write');
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /--yes/);

  const blocked = { success: false, experiment_ids: ['0042'] };
  const result = invoke([...args, '--yes'], endpoint('delete'), blocked);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data, blocked);
});

test('experiment save preserves the native request-parameter filter', () => {
  const envConfig = JSON.stringify({ relation: 1, filts: [
    { tableType: '11', columnName: 'plan', columnType: 'varchar', selectType: 'string', calcuSymbol: 'C00', ftv: ['gold'] },
  ] });
  const req = { expId: '0042', targeting: { envConfig } };
  const result = invoke(['experiment', 'save', '-p', '1', '--req', JSON.stringify(req), '--dry-run'],
    '/api/cli/engage/v1/capabilities/experiment.experiment.save/dry-run');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data, { project_id: 1, req });
});
