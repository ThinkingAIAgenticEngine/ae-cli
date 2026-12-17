import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

function verifySkill(pkg, name) {
  const directory = path.join(pkg, 'skills', name);
  const entry = path.join(directory, 'SKILL.md');
  const pending = [entry];
  const visited = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    const markdown = readFileSync(file, 'utf8');
    for (const [, link] of markdown.matchAll(/\]\(([^\s)#]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z][a-z\d+.-]*:/i.test(link)) continue;
      const target = path.resolve(path.dirname(file), decodeURIComponent(link));
      assert.ok(target.startsWith(directory + path.sep), `Link escapes installed skill: ${file} -> ${link}`);
      assert.ok(statSync(target).isFile(), `Missing skill reference: ${file} -> ${link}`);
      if (target.endsWith('.md')) pending.push(target);
    }
  }
  const version = readFileSync(entry, 'utf8').match(/^version: (.+)$/m)?.[1];
  assert.ok(version, `Missing ${name} version`);
  return { name, version, markdownFiles: visited.size };
}

const scratch = mkdtempSync(path.join(tmpdir(), 'ae-portal-package-'));
try {
  const [packed] = JSON.parse(execFileSync('npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', scratch], { cwd: root, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(scratch, packed.filename), '-C', scratch]);
  const pkg = path.join(scratch, 'package');
  const manifest = readJson(path.join(pkg, 'src/generated/a2ui-validator.source.json'));
  assert.equal(manifest.sourceRepository, 'te-ai/te-claude');
  assert.equal(manifest.sha256, hash(readFileSync(path.join(root, 'src/generated/a2ui-validator.js'))));
  for (const [file, digest] of Object.entries(manifest.modules))
    assert.equal(hash(readFileSync(path.join(root, 'src/generated/a2ui', file))), digest);
  assert.equal(manifest.zodVersion, readJson(path.join(root, 'package.json')).dependencies.zod);
  assert.ok(manifest.sources['src/lib/assistant-ui/interactive-ui/schema.ts']);

  const skills = ['ae-page-builder'].map(name => verifySkill(pkg, name));
  const packedAnalysisSkill = readFileSync(path.join(pkg, 'skills/ae-analysis/SKILL.md'), 'utf8');
  assert.equal(packedAnalysisSkill, readFileSync(path.join(root, 'skills/ae-analysis/SKILL.md'), 'utf8'));
  assert.match(packedAnalysisSkill, /workspace page read-evidence\b/i);
  assert.doesNotMatch(packedAnalysisSkill, /ae-page-builder|approved_public_lookup|workspace page (?!read-evidence(?=\s|`|$))|workspace web (?!(?:task|decide|search|fetch)(?=\s|`|$))/i);
  // Reuse installed dependencies. Execute only the packed CLI and its own bundled skills.
  symlinkSync(path.join(root, 'node_modules'), path.join(pkg, 'node_modules'), 'dir');
  const cli = path.join(pkg, readJson(path.join(pkg, 'package.json')).bin['ae-cli']);
  const run = (args, input) => execFileSync(process.execPath, [cli, ...args], {
    cwd: scratch, encoding: 'utf8', input, timeout: 30_000,
  });
  assert.equal(run(['--version']).trim(), packed.version);
  // Every public web action below runs from this archive against a loopback test host.
  execFileSync(process.execPath, ['--import', 'tsx', '--test', 'tests/workspace-web.test.ts'], {
    cwd: root, env: { ...process.env, AE_CLI_WEB_TEST_ENTRY: cli }, timeout: 120_000, stdio: 'pipe',
  });
  const evidenceExample = path.join(pkg, 'skills/ae-page-builder/examples/read-evidence-warehouse.json');
  const evidenceHelp = run(['workspace', 'page', 'read-evidence', '--help']);
  assert.match(evidenceHelp, /--query/);
  const evidencePreview = run(['workspace', 'page', 'read-evidence', '--workspace-id', 'fixture', '--host', 'http://127.0.0.1:1', '--query', '@' + evidenceExample, '--dry-run']);
  assert.match(evidencePreview, /pages\/read-evidence/);
  assert.match(evidencePreview, /checked_on/);
  const scaffold = JSON.parse(run(['workspace', 'page', 'scaffold', '--template', 'overview'])).data.ui;
  const validated = JSON.parse(run(['workspace', 'view', 'validate', '--stdin'], JSON.stringify(scaffold))).data;
  assert.equal(validated.valid, true);
  assert.equal(validated.validatorSource.sha256, manifest.sha256);
  const invalid = { ...scaffold, ui: [{ _type: 'Text', id: 'summary', text: { value: 'private-fixture' } }] };
  const rejected = spawnSync(process.execPath, [cli, 'workspace', 'view', 'validate', '--stdin'], {
    cwd: scratch, encoding: 'utf8', input: JSON.stringify(invalid), timeout: 30_000,
  });
  assert.equal(rejected.status, 1);
  assert.equal(JSON.parse(rejected.stderr).meta.location.field, 'ui.0.text');
  assert.doesNotMatch(rejected.stderr, /private-fixture/);
  console.log(JSON.stringify({ package: packed.id, integrity: packed.integrity, skills, packedExternalWebVerified: true, validatorSource: validated.validatorSource }, null, 2));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
