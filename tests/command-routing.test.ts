import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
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
  assert.match(rootHelp.stdout, /ae-cli/);
  assert.match(rootHelp.stdout, /analysis/);
  assert.match(rootHelp.stdout, /workspace/);
});
