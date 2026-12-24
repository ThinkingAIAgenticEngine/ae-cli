import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

test('built local view command works with no valid credentials and unreachable host, including stdin', () => {
  const entry = path.resolve('dist/index.js');
  const file = path.resolve('skills/ae-workspace/examples/page-v3.json');
  const env = { ...process.env, AE_CLI_TOKEN: 'invalid-token', AE_CLI_TOKEN_HOST: 'http://127.0.0.1:1' };
  const args = ['--format', 'json', 'workspace', 'view', 'validate'];
  const output = execFileSync(process.execPath, [entry, ...args, '--ui', '@' + file], { env, encoding: 'utf8', timeout: 10000 });
  const parsedOutput = JSON.parse(output).data;
  assert.equal(parsedOutput.valid, true);
  assert.equal(parsedOutput.schemaVersion, 3);
  assert.deepEqual(parsedOutput.warnings, []);
  assert.equal(parsedOutput.report.schemaVersion, 3);
  const invalid = spawnSync(process.execPath, [entry, ...args, '--stdin', 'true'], { env, input: '{"schemaVersion":3}', encoding: 'utf8', timeout: 10000 });
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stderr || invalid.stdout).error.type, 'validation');
  assert.ok(!invalid.stdout.includes('invalid-token'));
});

test('local validation sends no compatibility or feature-configuration requests', async () => {
  const { createServer } = await import('node:http');
  const { promisify } = await import('node:util');
  const { execFile } = await import('node:child_process');
  let requests = 0;
  const server = createServer((_req, res) => { requests += 1; res.end('{}'); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const env = { ...process.env, AE_CLI_TOKEN: 'cli_test', AE_CLI_TOKEN_HOST: host };
    const result = await promisify(execFile)(process.execPath, [path.resolve('dist/index.js'), '--host', host, 'workspace', 'view', 'validate', '--ui', '@' + path.resolve('skills/ae-workspace/examples/page-v3.json')], { env });
    assert.equal(JSON.parse(result.stdout).data.valid, true);
    assert.equal(requests, 0);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
