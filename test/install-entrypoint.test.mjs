import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import spawn from 'cross-spawn';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'ae-cli.js');
const invoke = (bin, args) => spawnSync(process.execPath, [bin, ...args], {
  encoding: 'utf8', env: { ...process.env, AE_CLI_NO_COMPAT_CHECK: '1' }, timeout: 30_000,
});

test('built package bin exposes install and retains root-level JSON report fields', () => {
  const help = invoke(bin, ['install', '--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.doesNotMatch(help.stdout, /--agent/);
  assert.match(help.stdout, /native Windows/);
  assert.doesNotMatch(help.stdout, /use WSL/);
  const dry = invoke(bin, ['install', '--dry-run', '--format', 'json']);
  assert.equal(dry.status, 0, dry.stderr);
  const body = JSON.parse(dry.stdout);
  assert.equal(body.ok, true);
  assert.equal(body.cli.package, '@tant/ae-cli');
  assert.equal(typeof body.cli.version, 'string');
  assert.ok(body.cli.path === null || typeof body.cli.path === 'string');
  assert.equal(body.cli.verified, false);
  assert.match(body.skills.directory, /\.agents[\\/]skills$/);
  assert.equal(typeof body.skills.expected_count, 'number');
  assert.equal(typeof body.skills.installed_count, 'number');
  assert.ok(Array.isArray(body.skills.missing));
  assert.ok(body.skills.source === null || typeof body.skills.source === 'string');
  assert.equal(typeof body.skills.version, 'string');
  assert.ok(Array.isArray(body.skills.failures));
  assert.ok(Array.isArray(body.skills.attempts));
  assert.ok(body.auth.host === null || typeof body.auth.host === 'string');
  assert.ok(body.auth.authenticated === null || typeof body.auth.authenticated === 'boolean');
  assert.ok(Array.isArray(body.next_steps));
  assert.ok(Array.isArray(body.commands) && body.commands.length > 0);
  assert.ok(body.commands.every(command => typeof command === 'string' && command.length > 0));
  assert.equal(body.dry_run, true);
});

test('install and update expose the same CLI-only option and preview a CLI-only plan', () => {
  for (const command of ['install', 'update']) {
    const help = invoke(bin, [command, '--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /--skip-skills\s+Skip installing bundled Skills\./);
    assert.match(help.stdout, /--with-skills\b/);
    const target = command === 'update' ? ['--target', '6.0.9900'] : [];
    const dry = invoke(bin, [command, ...target, '--skip-skills', '--dry-run', '--format', 'json']);
    assert.equal(dry.status, 0, dry.stderr);
    const body = JSON.parse(dry.stdout);
    assert.equal(body.ok, true);
    const plan = command === 'update' ? body.data : body;
    assert.equal(plan.commands.length, 1);
    assert.match(plan.commands[0], /^npm install -g @tant\/ae-cli@/);
    if (command === 'update') assert.deepEqual(plan.skillsSources, []);
  }
});

async function installationRegistry(t) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ae-install-registry-')));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'package');
  const bundled = path.join(source, 'skills', 'ae-analysis');
  fs.mkdirSync(bundled, { recursive: true });
  fs.mkdirSync(path.join(source, 'bin'));
  const { name, version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const upgrade = '6.0.9900';
  const archive = new Map();
  const manifest = { name, bin: { 'ae-cli': 'bin/ae-cli.js' } };
  for (const target of [version, upgrade]) {
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ ...manifest, version: target }));
    fs.writeFileSync(path.join(source, 'bin', 'ae-cli.js'), `#!/usr/bin/env node\nconsole.log(${JSON.stringify(target)});\n`);
    fs.writeFileSync(path.join(bundled, 'SKILL.md'), `---\nname: ae-analysis\ndescription: Install fixture\n---\nRelease ${target}\n`);
    const packed = spawn.sync('npm', ['pack', '--json', '--ignore-scripts'], { cwd: source, encoding: 'utf8', timeout: 30_000 });
    assert.equal(packed.status, 0, packed.stderr);
    const [{ filename, integrity }] = JSON.parse(packed.stdout);
    archive.set(target, { contents: fs.readFileSync(path.join(source, filename)), integrity });
    fs.unlinkSync(path.join(source, filename));
  }
  const server = http.createServer((request, response) => {
    if (decodeURIComponent(request.url) === `/${name}`) {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ name, versions: Object.fromEntries([...archive].map(([target, { integrity }]) => [target, {
        ...manifest, version: target, dist: { tarball: `${registry}/${target}.tgz`, integrity },
      }])) }));
      return;
    }
    const release = archive.get(request.url.slice(1, -4));
    if (request.url.endsWith('.tgz') && release) response.end(release.contents);
    else response.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const registry = `http://127.0.0.1:${server.address().port}`;
  const userConfig = path.join(directory, 'npmrc');
  fs.writeFileSync(userConfig, `${name.split('/')[0]}:registry=${registry}\n`);
  return { directory, version, upgrade, userConfig };
}

function installationEnvironment(registry, label, overrides = {}) {
  const home = path.join(registry.directory, label);
  fs.mkdirSync(home);
  const prefix = path.join(home, 'npm-prefix');
  const prefixBin = process.platform === 'win32' ? prefix : path.join(prefix, 'bin');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)));
  for (const key of ['AE_CLI_TOKEN', 'AE_CLI_TOKEN_HOST', 'AE_CLI_TOKEN_FILE', 'TE_AGENT_CLI_CONFIG_DIR', 'SANDBOX_RUNTIME_ROOT']) {
    delete env[key];
  }
  Object.assign(env, {
    HOME: home, USERPROFILE: home, AE_CLI_NO_COMPAT_CHECK: '1', PATH: `${prefixBin}${path.delimiter}${process.env.PATH ?? ''}`,
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_STATE_HOME: path.join(home, '.state'),
    CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    VIBE_HOME: path.join(home, '.vibe'), HERMES_HOME: path.join(home, '.hermes'), AUTOHAND_HOME: path.join(home, '.autohand'),
    APPDATA: path.join(home, 'appdata'), FLATPAK_XDG_CONFIG_HOME: path.join(home, 'flatpak'),
    npm_config_prefix: prefix, npm_config_cache: path.join(home, 'npm-cache'), npm_config_userconfig: registry.userConfig,
    npm_config_globalconfig: path.join(home, 'empty-global-npmrc'), npm_config_fetch_retries: '0',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_ignore_scripts: 'true', npm_config_noproxy: '127.0.0.1',
    ...overrides,
  });
  const localSkills = path.join(home, '.agents', 'skills');
  const custom = path.join(localSkills, 'user-skill', 'SKILL.md');
  fs.mkdirSync(path.dirname(custom), { recursive: true });
  fs.writeFileSync(custom, 'User-maintained Skill\n');
  const run = (command, ...args) => new Promise((resolve, reject) => {
    execFile(process.execPath, [bin, command, ...args, '--format', 'json'], { cwd: home, env, timeout: 30_000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`${command} failed: ${stdout || stderr || error.message}`, { cause: error }));
        else resolve(stdout);
      });
  }).then(stdout => JSON.parse(stdout));
  const official = path.join(localSkills, 'ae-analysis', 'SKILL.md');
  const config = path.join(home, '.ae-cli');
  const preference = path.join(config, 'managed-skills-disabled');
  return { custom, official, config, preference, prefix, run };
}

function assertVerifiedInstall(report, version, skillsStatus, action = 'installed') {
  assert.equal(report.ok, true);
  assert.equal(report.cli.verified, true);
  assert.equal(report.cli.action, action);
  assert.equal(report.cli.version, version);
  assert.equal(report.skills.status, skillsStatus);
  assert.equal(report.skills.installed_count, skillsStatus === 'success' ? 1 : 0);
  if (skillsStatus === 'skipped') {
    assert.equal(report.skills.source, null);
    assert.equal(report.skills.expected_count, 0);
    assert.deepEqual(report.skills.attempts, []);
  }
}

function cacheHostTarget(config, host, localVersion, expectedVersion) {
  fs.writeFileSync(path.join(config, 'compat-check.json'), JSON.stringify({ hosts: { [host]: {
    host, localVersion, expectedVersion, clusterVersion: '6.0', lastFetchedAt: new Date().toISOString(),
  } } }));
}

test('install and update respect the managed Skill preference and per-command flags', async t => {
  const registry = await installationRegistry(t);

  await t.test('install and update use the bundled Skills by default', async () => {
    const f = installationEnvironment(registry, 'default');
    const result = await f.run('install');
    assertVerifiedInstall(result, registry.version, 'success');
    assert.ok(fs.readFileSync(f.official, 'utf8').endsWith(`Release ${registry.version}\n`));
    const update = await f.run('update', '--target', registry.upgrade);
    assert.equal(update.ok, true);
    assert.equal(update.data.skillsSource, 'local');
    assertVerifiedInstall(update.data.installation, registry.upgrade, 'success');
    assert.ok(fs.readFileSync(f.official, 'utf8').endsWith(`Release ${registry.upgrade}\n`));
    assert.equal(fs.readFileSync(f.custom, 'utf8'), 'User-maintained Skill\n');
    assert.equal(fs.existsSync(f.preference), false);
  });

  await t.test('install saves the opt-out and --with-skills restores managed installation', async () => {
    const f = installationEnvironment(registry, 'skip-install');
    const result = await f.run('install', '--skip-skills');
    assertVerifiedInstall(result, registry.version, 'skipped');
    assert.equal(fs.existsSync(f.preference), true);
    assertVerifiedInstall(await f.run('install'), registry.version, 'skipped', 'skipped');
    const host = 'https://opted-out-update.invalid';
    cacheHostTarget(f.config, host, registry.version, registry.upgrade);
    const update = await f.run('update', '--host', host);
    assertVerifiedInstall(update.data.installation, registry.upgrade, 'skipped');
    assert.deepEqual(update.data.skillsSources, []);
    assert.equal(update.data.commands.length, 1);
    assert.equal(fs.existsSync(f.official), false);
    assert.equal(fs.existsSync(path.join(f.config, 'business-skills.json')), false);
    assert.equal(fs.existsSync(path.join(f.config, 'business-skill-context.json')), false);

    const preview = await f.run('install', '--with-skills', '--dry-run');
    assert.equal(preview.ok, true);
    assert.equal(preview.commands.length, 2);
    assert.match(preview.commands[1], / install --with-skills$/);
    assert.equal(fs.existsSync(f.preference), true);
    assert.equal(fs.readFileSync(f.custom, 'utf8'), 'User-maintained Skill\n');

    // An unowned copy with the bundled name prevents restoration and must survive the attempt.
    fs.mkdirSync(path.dirname(f.official));
    fs.writeFileSync(f.official, 'Independently maintained analysis Skill\n');
    await assert.rejects(f.run('install', '--with-skills'), error => error.cause?.code === 1);
    assert.equal(fs.existsSync(f.preference), true);
    assert.equal(fs.readFileSync(f.official, 'utf8'), 'Independently maintained analysis Skill\n');
    fs.rmSync(path.dirname(f.official), { recursive: true });

    assertVerifiedInstall(await f.run('install', '--with-skills'), registry.version, 'success', 'skipped');
    assert.equal(fs.existsSync(f.preference), false);
    assert.ok(fs.readFileSync(f.official, 'utf8').endsWith(`Release ${registry.version}\n`));
    const afterRestore = await f.run('update', '--target', registry.upgrade);
    assertVerifiedInstall(afterRestore.data.installation, registry.upgrade, 'success');
    assert.ok(fs.readFileSync(f.official, 'utf8').endsWith(`Release ${registry.upgrade}\n`));
  });

  await t.test('previews and conflicting flags do not save a preference or install the package', async () => {
    const f = installationEnvironment(registry, 'preview-install');
    for (const command of ['install', 'update']) {
      const target = command === 'update' ? ['--target', registry.upgrade] : [];
      assert.equal((await f.run(command, ...target, '--skip-skills', '--dry-run')).ok, true);
      await assert.rejects(f.run(command, ...target, '--skip-skills', '--with-skills'),
        error => error.cause?.code === 1 && /cannot be used with option '--with-skills'/.test(error.message));
    }
    assert.equal(fs.existsSync(f.preference), false);
    assert.equal(fs.existsSync(f.prefix), false);
  });

  await t.test('a failed CLI-only installation does not save a preference', async () => {
    const f = installationEnvironment(registry, 'failed-install', { npm_config_bin_links: 'false' });
    await assert.rejects(f.run('install', '--skip-skills'), error => error.cause?.code === 1);
    assert.equal(fs.existsSync(f.preference), false);
    assert.equal(fs.existsSync(f.official), false);
  });

  await t.test('a concurrent Skill writer prevents saving the preference until retry', async () => {
    const f = installationEnvironment(registry, 'busy-preference');
    fs.mkdirSync(f.config);
    const lock = path.join(f.config, 'business-skills.lock');
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
    await assert.rejects(f.run('install', '--skip-skills'), error =>
      error.cause?.code === 1 && /"stage": "skill_preference"/.test(error.message));
    assert.equal(fs.existsSync(f.preference), false);
    assert.equal(fs.existsSync(f.official), false);
    fs.unlinkSync(lock);

    assertVerifiedInstall(await f.run('install', '--skip-skills'), registry.version, 'skipped', 'skipped');
    assert.equal(fs.existsSync(f.preference), true);
    assert.equal(fs.readFileSync(f.custom, 'utf8'), 'User-maintained Skill\n');
  });

  await t.test('sandbox installation does not save a local preference', async () => {
    const f = installationEnvironment(registry, 'sandbox-install', { SANDBOX_RUNTIME_ROOT: path.join(registry.directory, 'sandbox') });
    assertVerifiedInstall(await f.run('install', '--skip-skills'), registry.version, 'skipped');
    assert.equal(fs.existsSync(f.preference), false);
    assert.equal(fs.existsSync(f.official), false);
  });

  await t.test('host-bound update saves and clears the opt-out even when the requested CLI is already installed', async () => {
    const f = installationEnvironment(registry, 'skip-update');
    const installed = await f.run('install');
    assertVerifiedInstall(installed, registry.version, 'success');
    const host = 'https://update-fixture.invalid';
    cacheHostTarget(f.config, host, registry.version, registry.version);
    const syncState = path.join(f.config, 'version-sync.json');
    fs.writeFileSync(syncState, JSON.stringify({ hosts: { [host]: { target: registry.version, pendingSkills: true } } }));
    const retainedFiles = [f.official, f.custom, syncState, path.join(f.config, 'business-skills.json'),
      path.join(f.config, 'business-skill-context.json')];
    const original = retainedFiles.map(file => fs.readFileSync(file));

    // A matching package version still requires executable verification before persisting the opt-out.
    const executable = installed.cli.entrypoint;
    const executableContents = fs.readFileSync(executable);
    fs.writeFileSync(executable, '#!/usr/bin/env node\nconsole.log("0.0.0");\n');
    await assert.rejects(f.run('update', '--host', host, '--skip-skills'),
      error => error.cause?.code === 1 && /"stage": "package_validation"/.test(error.message));
    assert.equal(fs.existsSync(f.preference), false);
    fs.writeFileSync(executable, executableContents);

    const skip = await f.run('update', '--host', host, '--skip-skills');
    assert.equal(skip.ok, true);
    assert.equal(skip.data.skillsSource, null);
    assert.deepEqual(skip.data.skillsSources, []);
    assertVerifiedInstall(skip.data.installation, registry.version, 'skipped', 'skipped');
    assert.equal(fs.existsSync(f.preference), true);
    assert.deepEqual(retainedFiles.map(file => fs.readFileSync(file)), original);

    cacheHostTarget(f.config, host, registry.version, registry.upgrade);
    const upgrade = await f.run('update', '--host', host);
    assertVerifiedInstall(upgrade.data.installation, registry.upgrade, 'skipped');
    assert.deepEqual(retainedFiles.map(file => fs.readFileSync(file)), original);

    const preview = await f.run('update', '--host', host, '--with-skills', '--dry-run');
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.data.skillsSources, ['installed-package']);
    assert.equal(preview.data.commands.length, 2);
    assert.match(preview.data.commands[1], / install --with-skills$/);
    assert.deepEqual(retainedFiles.map(file => fs.readFileSync(file)), original);
    assert.equal(fs.existsSync(f.preference), true);

    fs.appendFileSync(f.official, '\nUser customization\n');
    const modified = fs.readFileSync(f.official);
    await assert.rejects(f.run('update', '--host', host, '--with-skills'),
      error => error.cause?.code === 1 && /"stage": "skills_local"/.test(error.message));
    assert.equal(fs.existsSync(f.preference), true);
    assert.deepEqual(fs.readFileSync(f.official), modified);
    fs.writeFileSync(f.official, original[0]);

    const restore = await f.run('update', '--host', host, '--with-skills');
    assertVerifiedInstall(restore.data.installation, registry.upgrade, 'success', 'skipped');
    assert.equal(restore.data.skillsSource, 'local');
    assert.equal(fs.existsSync(f.preference), false);
    assert.ok(fs.readFileSync(f.official, 'utf8').endsWith(`Release ${registry.upgrade}\n`));
    assert.deepEqual(fs.readFileSync(f.custom), original[1]);
  });
});

test('npm pack includes installer chunks, Skills and the public npx package-name entry', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-public-entry-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  for (const file of ['bin', 'dist', 'skills', 'package.json', 'cli-installation-guide.md']) {
    fs.cpSync(path.join(root, file), path.join(temp, file), { recursive: true });
  }
  // Model the actual public conversion without running it in the user's checkout.
  const pkg = JSON.parse(fs.readFileSync(path.join(temp, 'package.json'), 'utf8'));
  pkg.name = '@thinkingai/ae-cli';
  fs.writeFileSync(path.join(temp, 'package.json'), JSON.stringify(pkg));
  fs.rmSync(path.join(temp, 'skills', 'ae-page-context'), { recursive: true, force: true });
  const packed = spawn.sync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: temp, encoding: 'utf8', timeout: 30_000,
  });
  assert.equal(packed.status, 0, packed.stderr);
  const files = new Set(JSON.parse(packed.stdout)[0].files.map(file => file.path));
  assert.ok(files.has('bin/ae-cli.js'));
  assert.ok(files.has('bin/ai-monitor.js'));
  assert.ok(files.has('dist/index.js'));
  assert.ok(files.has('dist/ai-monitor.js'));
  assert.ok(files.has('cli-installation-guide.md'));
  assert.ok(files.has('skills/ae-agent/SKILL.md'));
  assert.ok(files.has('skills/ae-onboarding/SKILL.md'));
  assert.equal(files.has('skills/ae-page-context/SKILL.md'), false);
  // npx selects the bin matching the unscoped package name, forwarding "install" unchanged.
  const inferredBin = pkg.name.replace(/^@[^/]+\//, '');
  assert.equal(inferredBin, 'ae-cli');
  assert.equal(pkg.bin[inferredBin], 'bin/ae-cli.js');
  assert.equal(pkg.bin['ai-monitor'], 'bin/ai-monitor.js');
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), 'junction');
  const entry = path.join(temp, pkg.bin[inferredBin]);
  const result = invoke(entry, ['install', '--dry-run', '--format', 'json']);
  assert.equal(result.status, 0, result.stderr);
  const body = JSON.parse(result.stdout);
  assert.equal(body.cli.package, '@thinkingai/ae-cli');
  assert.ok(Array.isArray(body.commands) && body.commands.length > 0);
  assert.ok(body.commands.every(command => typeof command === 'string' && command.length > 0));
  assert.ok(body.commands.some(command => /npm install -g @thinkingai\/ae-cli@/.test(command)));
  assert.doesNotMatch(body.commands.join(' '), /skills@.* add|#v/);
});
