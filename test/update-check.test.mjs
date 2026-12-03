import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startLoopbackHttp } from '../tests/fixtures/loopback-http.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.join(__dirname, '../src/core/update-check.ts');
const compatPath = path.join(__dirname, '../src/core/version-compat.ts');

const {
  isNewer,
  shouldSkipUpdateCheck,
} = await import(distPath);
const {
  formatCompatNotice,
} = await import(compatPath);

const updateArgs = ['--import', 'tsx', 'src/index.ts', '--no-update-check', '--dry-run', '--format', 'json', 'update'];

function updateEnv(home) {
  const env = { ...process.env, HOME: home, AE_CLI_NO_COMPAT_CHECK: '1' };
  for (const key of ['AE_CLI_TOKEN', 'AE_CLI_TOKEN_HOST', 'AE_CLI_TOKEN_FILE', 'TE_AGENT_CLI_CONFIG_DIR', 'SANDBOX_RUNTIME_ROOT']) {
    delete env[key];
  }
  return env;
}

test('isNewer detects newer patch version', () => {
  assert.equal(isNewer('1.0.24', '1.0.23'), true);
});

test('isNewer rejects same version', () => {
  assert.equal(isNewer('1.0.23', '1.0.23'), false);
});

test('isNewer rejects older version', () => {
  assert.equal(isNewer('1.0.22', '1.0.23'), false);
});

test('isNewer handles prerelease core segment', () => {
  assert.equal(isNewer('2.0.0', '1.9.9-rc.1'), true);
});

test('shouldSkipUpdateCheck respects --no-update-check', () => {
  assert.equal(shouldSkipUpdateCheck(['node', 'ae-cli', '--no-update-check', 'kb', '+grep']), true);
});

test('shouldSkipUpdateCheck respects --version', () => {
  assert.equal(shouldSkipUpdateCheck(['node', 'ae-cli', '--version']), true);
});

test('shouldSkipUpdateCheck allows a subcommand --version value', () => {
  assert.equal(
    shouldSkipUpdateCheck(['node', 'ae-cli', 'agent', '+edit-skill', '--version', '2.2']),
    false,
  );
});

test('shouldSkipUpdateCheck allows normal commands', () => {
  assert.equal(shouldSkipUpdateCheck(['node', 'ae-cli', 'kb', '+grep']), false);
});

test('update dry-run retains its public envelope and typed plan fields', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-update-plan-'));
  let result;
  try {
    result = spawnSync(
      process.execPath,
      [...updateArgs, '--target', '6.0.34', '--host', 'https://plan-contract.invalid'],
      { encoding: 'utf8', env: updateEnv(home), timeout: 30_000 },
    );
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  assert.equal(result.status, 0, result.stderr);
  const body = JSON.parse(result.stdout);
  assert.equal(body.ok, true);
  assert.ok(body.data && typeof body.data === 'object' && !Array.isArray(body.data));
  assert.equal(body.data.action, 'update');
  assert.equal(body.data.dryRun, true);
  assert.equal(body.data.target, '6.0.34');
  assert.equal(body.data.host, 'https://plan-contract.invalid');
  assert.ok(Array.isArray(body.data.commands) && body.data.commands.length > 0);
  assert.ok(body.data.commands.every(command => typeof command === 'string' && command.length > 0));
  assert.ok(body.data.commands.some(command => /npm install -g @tant\/ae-cli@6\.0\.34/.test(command)));
  assert.doesNotMatch(body.data.commands.join(' '), /skills@.* add|#v/);
  assert.ok(Array.isArray(body.data.skillsSources));
  assert.ok(body.data.skillsSources.every(source => typeof source === 'string'));
  assert.ok(body.data.skillsSources.includes('installed-package'));
  assert.equal(body.data.skillsSources.includes('github-fallback'), false);
});

test('update dry-run prefers a live version and falls back to a fresh cache for the host', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-update-config-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const requests = [];
  let status = 503;
  let versions = {};
  const { host, close } = await startLoopbackHttp((_, request) => {
    requests.push({ url: request.url, token: request.headers['cli-token'] });
    return Response.json({ data: { versions } }, { status });
  });
  t.after(close);
  const configDir = path.join(home, '.ae-cli');
  fs.mkdirSync(configDir);
  const writeCache = (lastFetchedAt, cachedHost = host) => {
    fs.writeFileSync(path.join(configDir, 'compat-check.json'), JSON.stringify({
      hosts: {
        [cachedHost]: {
          host: cachedHost,
          localVersion: '6.0.65',
          expectedVersion: '6.0.56',
          clusterVersion: '6.0',
          lastFetchedAt,
        },
      },
    }));
  };
  writeCache('2000-01-01T00:00:00.000Z');

  const token = 'cli_update_test_fixture';
  const unauthenticatedEnv = updateEnv(home);
  const authenticatedEnv = { ...unauthenticatedEnv, AE_CLI_TOKEN: token, AE_CLI_TOKEN_HOST: host };
  const run = (env = authenticatedEnv) => new Promise(resolve => {
    execFile(process.execPath, [...updateArgs, '--host', host], { encoding: 'utf8', env, timeout: 30_000 },
      (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stdout, stderr }));
  });
  const assertConfigError = async () => {
    const result = await run();
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.equal(result.stdout, '');
    const failure = JSON.parse(result.stderr);
    assert.equal(failure.ok, false);
    assert.equal(failure.error.type, 'config');
    assert.equal(failure.error.code, 'AE_CLI_UPDATE_CONFIG_UNAVAILABLE');
  };
  const assertTarget = (result, target) => {
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.ok, true);
    assert.equal(plan.data.action, 'update');
    assert.equal(plan.data.target, target);
  };

  await t.test('HTTP failure does not use an expired cache', assertConfigError);
  await t.test('HTTP failure uses a fresh cached target', async () => {
    writeCache(new Date().toISOString());
    assertTarget(await run(), '6.0.56');
  });
  status = 200;
  await t.test('missing live version uses a fresh cached target', async () => {
    assertTarget(await run(), '6.0.56');
  });
  await t.test('no token uses a fresh cached target without querying the host', async () => {
    const requestCount = requests.length;
    assertTarget(await run(unauthenticatedEnv), '6.0.56');
    assert.equal(requests.length, requestCount);
  });
  await t.test('an exact live version overrides a fresh cached target', async () => {
    versions = { aeCliVersion: '6.0.60' };
    assertTarget(await run(), '6.0.60');
  });
  await t.test('missing live version does not use a cache with an invalid timestamp', async () => {
    versions = {};
    writeCache('invalid timestamp');
    await assertConfigError();
  });
  await t.test('a fresh cache for another host does not bypass login guidance', async () => {
    writeCache(new Date().toISOString(), 'https://another-host.invalid');
    const result = await run(unauthenticatedEnv);
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.equal(result.stdout, '');
    assert.match(JSON.parse(result.stderr).error.hint, /ae-cli auth login/);
  });
  assert.deepEqual(requests, Array.from({ length: 5 }, () => ({ url: '/v1/ta/cli/config', token })));
});

test('host compat notice only recommends the unified update command', () => {
  const notice = formatCompatNotice({
    kind: 'local_newer',
    local: '6.1.6',
    expected: '6.0.33',
    line: '6.0',
  });
  assert.match(notice, /Run: ae-cli update/);
  assert.doesNotMatch(notice, /npm i -g/);
  assert.doesNotMatch(notice, /npx skills add/);
});
