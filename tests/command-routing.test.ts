import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Command as CommanderCommand } from 'commander';
import {
  ALL_LOADER_IDS,
  TOP_LEVEL_COMMAND_LOADERS,
  registerRequestedCommands,
  resolveTargetTopLevelCommand,
} from '../src/framework/command-routing.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Exercise local CLI startup even when the test runner would skip compatibility checks in CI.
const ci = process.env.CI;
if (ci !== undefined) {
  delete process.env.CI;
  test.after(() => { process.env.CI = ci; });
}

function snapshotCommandTree(command: CommanderCommand): {
  name: string;
  options: string[];
  subcommands: ReturnType<typeof snapshotCommandTree>[];
} {
  return {
    name: command.name(),
    options: command.options.map((opt) => opt.flags).sort(),
    subcommands: [...command.commands]
      .sort((a, b) => a.name().localeCompare(b.name()))
      .map(snapshotCommandTree),
  };
}

test('TOP_LEVEL_COMMAND_LOADERS covers every top-level command and alias with matching subcommand trees', async () => {
  const fullProgram = new CommanderCommand();
  await registerRequestedCommands(fullProgram, [], ALL_LOADER_IDS);

  const mappedKeys = new Set<string>();
  for (const topCmd of fullProgram.commands) {
    const names = [topCmd.name(), ...topCmd.aliases()];
    for (const key of names) {
      mappedKeys.add(key);
      assert.ok(
        Object.hasOwn(TOP_LEVEL_COMMAND_LOADERS, key),
        `Missing TOP_LEVEL_COMMAND_LOADERS entry for top-level command '${key}'`,
      );
    }

    const singleProgram = new CommanderCommand();
    const selected = await registerRequestedCommands(singleProgram, [topCmd.name()]);
    assert.deepEqual(selected, TOP_LEVEL_COMMAND_LOADERS[topCmd.name()]);

    const routedCmd = singleProgram.commands.find((c) => c.name() === topCmd.name());
    assert.ok(routedCmd, `Single-route registration did not register '${topCmd.name()}'`);
    assert.deepEqual(
      snapshotCommandTree(routedCmd),
      snapshotCommandTree(topCmd),
      `Routed command tree diverged from full registration for '${topCmd.name()}'`,
    );
  }

  for (const configuredKey of Object.keys(TOP_LEVEL_COMMAND_LOADERS)) {
    assert.ok(
      mappedKeys.has(configuredKey),
      `Stale TOP_LEVEL_COMMAND_LOADERS entry '${configuredKey}' did not match any registered command`,
    );
  }

  // Shared top-level commands must preserve subcommands from both contributing loaders.
  const trackingProgram = new CommanderCommand();
  await registerRequestedCommands(trackingProgram, ['tracking']);
  const trackingCmd = trackingProgram.commands.find((c) => c.name() === 'tracking');
  assert.ok(trackingCmd);
  const trackingSubNames = new Set(trackingCmd.commands.map((c) => c.name()));
  for (const requiredSub of ['plan', 'code', 'wiki', 'lang']) {
    assert.ok(trackingSubNames.has(requiredSub), `Expected tracking subcommand '${requiredSub}'`);
  }
  assert.ok(trackingSubNames.size > 4, 'Expected analysis tracking subcommands alongside reg:tracking');

  const systemProgram = new CommanderCommand();
  await registerRequestedCommands(systemProgram, ['system']);
  const systemCmd = systemProgram.commands.find((c) => c.name() === 'system');
  assert.ok(systemCmd);
  assert.ok(systemCmd.commands.length >= 2, 'Expected combined te-analysis and te-system subcommands');
});

test('resolveTargetTopLevelCommand routes subcommand --help and help <cmd> without falling back to full scan', () => {
  assert.equal(resolveTargetTopLevelCommand(['workspace', 'view', '--help']), 'workspace');
  assert.equal(resolveTargetTopLevelCommand(['--host', 'https://example.com', 'workspace', '--help']), 'workspace');
  assert.equal(resolveTargetTopLevelCommand(['--host=https://example.com', '--no-update-check', 'kb', 'search', '-h']), 'kb');
  assert.equal(resolveTargetTopLevelCommand(['help', 'analysis']), 'analysis');
  assert.equal(resolveTargetTopLevelCommand(['help', 'workspace']), 'workspace');

  assert.equal(resolveTargetTopLevelCommand(['--help']), undefined);
  assert.equal(resolveTargetTopLevelCommand(['-h']), undefined);
  assert.equal(resolveTargetTopLevelCommand(['--help', 'metadata']), undefined);
  assert.equal(resolveTargetTopLevelCommand(['--format', 'json', '-h', 'analysis']), undefined);
  assert.equal(resolveTargetTopLevelCommand([]), undefined);
  assert.equal(resolveTargetTopLevelCommand(['help']), undefined);
  assert.equal(resolveTargetTopLevelCommand(['--', 'workspace']), undefined);
  assert.equal(resolveTargetTopLevelCommand(['--unknown-flag', 'workspace']), undefined);
});

test('built CLI starts with zero node_modules lookups for version, subcommand help, and root help', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-cli-zero-nm-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  for (const entry of ['bin', 'dist', 'package.json']) {
    fs.cpSync(path.join(root, entry), path.join(tempDir, entry), { recursive: true });
  }

  const binPath = path.join(tempDir, 'bin', 'ae-cli.js');
  const expectedVersion = JSON.parse(fs.readFileSync(path.join(tempDir, 'package.json'), 'utf8')).version;

  const run = (args: string[]) =>
    spawnSync(process.execPath, [binPath, ...args], {
      cwd: tempDir,
      encoding: 'utf8',
      env: { ...process.env, AE_CLI_NO_COMPAT_CHECK: '1', HOME: tempDir },
      timeout: 30_000,
    });

  const versionResult = run(['--version']);
  assert.equal(versionResult.status, 0, versionResult.stderr);
  assert.equal(versionResult.stdout.trim(), expectedVersion);

  const shortVersionResult = run(['-V']);
  assert.equal(shortVersionResult.status, 0, shortVersionResult.stderr);
  assert.equal(shortVersionResult.stdout.trim(), expectedVersion);

  const viewHelp = run(['workspace', 'view', '--help']);
  assert.equal(viewHelp.status, 0, viewHelp.stderr);
  assert.match(viewHelp.stdout, /validate/);

  const workspaceHelp = run(['workspace', '--help']);
  assert.equal(workspaceHelp.status, 0, workspaceHelp.stderr);
  assert.match(workspaceHelp.stdout, /workspace/);

  const rootHelp = run(['--help']);
  assert.equal(rootHelp.status, 0, rootHelp.stderr);
  for (const args of [['--help', 'metadata'], ['-h', 'analysis']]) {
    const result = run(args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, rootHelp.stdout);
  }
  assert.match(rootHelp.stdout, /ae-cli/);
  assert.match(rootHelp.stdout, /analysis/);
  assert.match(rootHelp.stdout, /workspace/);
});

test('built CLI resolves bundled undici dynamic import during startup compat check without node_modules', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-cli-bundled-undici-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  for (const entry of ['bin', 'dist', 'package.json']) {
    fs.cpSync(path.join(root, entry), path.join(tempDir, entry), { recursive: true });
  }

  const binPath = path.join(tempDir, 'bin', 'ae-cli.js');
  const expectedVersion = JSON.parse(fs.readFileSync(path.join(tempDir, 'package.json'), 'utf8')).version;
  const fixtureToken = 'cli_bundled_undici_fixture';
  const requests: Array<{ url?: string; token?: string | string[] }> = [];

  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, token: req.headers['cli-token'] });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: { versions: { clusterVersion: '6.1', aeCliVersion: expectedVersion } } }));
  });
  t.after(async () => {
    if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const host = `http://127.0.0.1:${address.port}`;

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: tempDir,
    USERPROFILE: tempDir,
  };
  for (const key of Object.keys(env)) {
    if (/^(AE_CLI_|TE_AGENT_|SANDBOX_)/.test(key)) {
      delete env[key];
    }
  }
  env.AE_CLI_TOKEN = fixtureToken;
  env.AE_CLI_TOKEN_HOST = host;

  const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [binPath, '--host', host, 'config', 'list'], {
      cwd: tempDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const guard = setTimeout(() => child.kill(), 15_000);
    child.once('error', (err) => {
      clearTimeout(guard);
      reject(err);
    });
    child.once('close', (code) => {
      clearTimeout(guard);
      resolve({ code, stdout, stderr });
    });
  });

  assert.equal(result.code, 0, `CLI exited with ${result.code}:\n${result.stdout}\n${result.stderr}`);
  assert.equal(requests.length, 1, 'Expected built CLI startup compat check to call /v1/ta/cli/config');
  assert.equal(requests[0].url, '/v1/ta/cli/config');
  assert.equal(requests[0].token, fixtureToken);

  const compatCacheFile = path.join(tempDir, '.ae-cli', 'compat-check.json');
  assert.equal(fs.existsSync(compatCacheFile), true, 'Expected compat-check.json to be written after bundled undici fetch');
  const compatStore = JSON.parse(fs.readFileSync(compatCacheFile, 'utf8'));
  assert.equal(compatStore.hosts[host]?.expectedVersion, expectedVersion);
  assert.equal(compatStore.hosts[host]?.clusterVersion, '6.1');
});
