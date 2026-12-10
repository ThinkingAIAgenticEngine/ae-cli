import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parse as parseCsv } from 'csv-parse/sync';
import JSZip from 'jszip';
import { CliValidationError } from '../src/core/errors.ts';
import { parseJsonRequest, stringifyJsonRequest } from '../src/core/json-utils.ts';
import { tagMemberExportSelection } from '../src/commands/te-analysis/user/tag-member-export.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const directory = mkdtempSync(join(tmpdir(), 'tag-member-batch-'));
const repository = fileURLToPath(new URL('..', import.meta.url));
const execute = promisify(execFile);
const namesFile = join(directory, 'tag names.json');
const filtersFile = join(directory, 'tag filters.json');
const selectedNames = ['vip', 'tier', 'vip'];
const numericFilters = '{"vip":{"relation":"AND","items":[{"field":"tag_value","operator":"in","values":[80,80.5,9007199254740993,-9007199254740995]},{"field":"country","operator":"eq","values":["9007199254740993"]}]}}';
const filters = { vip: { relation: 'AND', items: [
  { field: 'country', operator: 'eq', values: ["C'N\\南\n"] },
  { field: 'tag_value', operator: 'gte', values: [80] },
] } };
writeFileSync(namesFile, JSON.stringify(selectedNames));
writeFileSync(filtersFile, JSON.stringify(filters));

function context(values: Record<string, unknown>): RuntimeContext {
  return {
    has: (name: string) => Object.hasOwn(values, name),
    str: (name: string) => values[name] === undefined ? '' : String(values[name]),
  } as RuntimeContext;
}

function selection(values: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(tagMemberExportSelection(context(values))));
}

test('single tag preserves exact names and the legacy payload', () => {
  for (const name of ['vip', ' legacy_name ', 'a"b\\c/中文']) {
    assert.deepEqual(selection({ 'tag-name': name }), { tag_name: name });
  }
});

test('batch input deduplicates exact names in order and preserves special characters', () => {
  const names = ['vip', 'VIP', 'vip', ' spaced ', 'a"b\\c/中文'];
  assert.deepEqual(selection({ 'tag-names': JSON.stringify(names) }), {
    tag_names: ['vip', 'VIP', ' spaced ', 'a"b\\c/中文'],
  });
});

test('both JSON flags read UTF-8 @files with spaces and preserve values', () => {
  assert.deepEqual(selection({ 'tag-names': `@${namesFile}`, 'tag-filters': `@${filtersFile}` }), {
    tag_names: ['vip', 'tier'], tag_filters: filters,
  });
  for (const value of ['', '{}', JSON.stringify(filters), `@${filtersFile}`]) {
    assert.throws(() => selection({ 'tag-name': 'vip', 'tag-filters': value }), /requires --tag-names/);
  }
});

test('selection rejects missing, conflicting, explicit empty, malformed and wrong-type input', () => {
  const invalid: Record<string, unknown>[] = [
    {}, { 'tag-name': '' }, { 'tag-name': ' \t' },
    { 'tag-name': 'vip', 'tag-names': '["tier"]' },
    { 'tag-name': 'vip', 'tag-names': '' },
    ...['', ' ', '[', 'null', '{}', '"vip"', '1', 'true', '[]', '[""]', '["  "]', '[1]', '[null]', '["vip",false]']
      .map((value) => ({ 'tag-names': value })),
  ];
  for (const values of invalid) assert.throws(() => tagMemberExportSelection(context(values)), CliValidationError);
});

test('tag filters reject wrong maps, unselected names and empty or non-object entries', () => {
  for (const value of ['', '[', 'null', '[]', '1', '"vip"', '{"other":{"operator":"eq"}}',
    '{"vip":{}}', '{"vip":null}', '{"vip":[]}', '{"vip":"country=1"}']) {
    assert.throws(() => tagMemberExportSelection(context({ 'tag-names': '["vip"]', 'tag-filters': value })), CliValidationError);
  }
  assert.deepEqual(selection({ 'tag-names': '["vip"]', 'tag-filters': '{}' }), {
    tag_names: ['vip'], tag_filters: {},
  });
});

test('batch options reject empty or invalid dates and malformed property arrays without changing single-tag behavior', () => {
  for (const date of ['', ' ', '2026/12/04', '2026-2-04', '2026-02-30', '2026-13-01', '2026-12-04T00:00:00']) {
    assert.throws(() => selection({ 'tag-names': '["vip"]', 'snapshot-date': date }), CliValidationError);
  }
  for (const properties of ['', ' ', '[', 'null', '{}', '"country"', '[1]', '[9007199254740993]', '[""]', '[" "]',
    JSON.stringify(Array.from({ length: 51 }, (_, index) => `prop${index}`))]) {
    assert.throws(() => selection({ 'tag-names': '["vip"]', 'property-names': properties }), CliValidationError);
  }
  assert.doesNotThrow(() => selection({ 'tag-names': '["vip"]', 'snapshot-date': '2024-02-29', 'property-names': '[]' }));
  assert.doesNotThrow(() => selection({ 'tag-name': 'vip', 'snapshot-date': '', 'property-names': '' }));
});

test('JSON file errors and the 1 MiB byte cap fail locally without echoing content', () => {
  const oversized = join(directory, 'oversized.json');
  const malformed = join(directory, 'malformed.json');
  const empty = join(directory, 'empty.json');
  writeFileSync(oversized, Buffer.alloc(1024 * 1024 + 1, 32));
  writeFileSync(malformed, '{private_input');
  writeFileSync(empty, '');
  for (const value of ['@', `@${directory}`, `@${join(directory, 'absent.json')}`, `@${oversized}`, `@${malformed}`, `@${empty}`]) {
    assert.throws(() => tagMemberExportSelection(context({ 'tag-names': value })), (error) => {
      assert.ok(error instanceof CliValidationError);
      assert.doesNotMatch(error.message, /private_input/);
      return true;
    });
  }
  assert.throws(() => tagMemberExportSelection(context({ 'tag-names': `['${'南'.repeat(360_000)}']` })), /1 MiB/);
  assert.throws(() => tagMemberExportSelection(context({ 'tag-names': '["vip"]', 'tag-filters': `@${oversized}` })), /1 MiB/);
  const boundary = join(directory, 'boundary.json');
  writeFileSync(boundary, '["vip"]' + ' '.repeat(1024 * 1024 - 7));
  assert.deepEqual(tagMemberExportSelection(context({ 'tag-names': `@${boundary}` })), { tag_names: ['vip'] });
});

test('filter numbers retain ordinary JSON types and exact unsafe integer wire tokens', () => {
  const input = tagMemberExportSelection(context({ 'tag-names': '["vip"]', 'tag-filters': numericFilters }));
  const parsed = input.tag_filters as any;
  assert.deepEqual(parsed.vip.items[0].values, [80, 80.5, 9007199254740993n, -9007199254740995n]);
  assert.equal(parsed.vip.items[1].values[0], '9007199254740993');
  assert.equal(stringifyJsonRequest(input.tag_filters), numericFilters);
});

test('prototype-related names are preserved as strings and forbidden object keys fail explicitly', () => {
  assert.deepEqual(selection({ 'tag-names': '["constructor","__proto__","prototype"]' }), {
    tag_names: ['constructor', '__proto__', 'prototype'],
  });
  for (const name of ['constructor', '__proto__']) {
    assert.throws(() => tagMemberExportSelection(context({
      'tag-names': JSON.stringify([name]),
      'tag-filters': `{"${name}":{"field":"tag_value","operator":"eq","values":[1]}}`,
    })), (error) => error instanceof CliValidationError && error.code === 'UNSUPPORTED_JSON_KEY');
  }
  assert.deepEqual(selection({ 'tag-names': '["prototype"]',
    'tag-filters': '{"prototype":{"field":"tag_value","operator":"eq","values":[1]}}' }).tag_filters, {
    prototype: { field: 'tag_value', operator: 'eq', values: [1] },
  });
  assert.equal((Object.prototype as any).polluted, undefined);
});

const invalidNamesFile = join(directory, 'invalid UTF-8 names.json');
const invalidFiltersFile = join(directory, 'invalid UTF-8 filters.json');
writeFileSync(invalidNamesFile, Buffer.concat([Buffer.from('["tag'), Buffer.from([0xc3, 0x28]), Buffer.from('"]')]));
writeFileSync(invalidFiltersFile, Buffer.concat([Buffer.from('{"vip":{"field":"country","operator":"eq","values":["'),
  Buffer.from([0xff]), Buffer.from('"]}}')]));
const bomNamesFile = join(directory, 'BOM names.json');
const bomFiltersFile = join(directory, 'BOM filters.json');
writeFileSync(bomNamesFile, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('["vip"]')]));
writeFileSync(bomFiltersFile, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(numericFilters)]));

test('invalid UTF-8 cannot silently change tags or filter values, and UTF-8 BOM is supported', () => {
  assert.throws(() => selection({ 'tag-names': `@${invalidNamesFile}` }), /valid UTF-8/);
  assert.throws(() => selection({ 'tag-names': '["vip"]', 'tag-filters': `@${invalidFiltersFile}` }), /valid UTF-8/);
  const input = tagMemberExportSelection(context({ 'tag-names': `@${bomNamesFile}`, 'tag-filters': `@${bomFiltersFile}` }));
  assert.deepEqual(input.tag_names, ['vip']);
  assert.equal(stringifyJsonRequest(input.tag_filters), numericFilters);
});

let host = '';
let payload: Buffer;
let submitted: Record<string, any>[] = [];
let rawSubmissions: string[] = [];
let inspected = 0;
let downloaded = 0;
let rejectSubmission = false;
const token = 'cli_tag_member_batch_fixture';
const server = createServer(async (request, response) => {
  const path = new URL(request.url!, 'http://localhost').pathname;
  response.setHeader('content-type', 'application/json');
  if (path.endsWith('/capabilities/analysis.user_tag_member.export/execute')
    || path.endsWith('/capabilities/analysis.user_tag_member.export/validate')
    || path.endsWith('/capabilities/analysis.user_tag_member.export/dry-run')) {
    assert.equal(request.headers['cli-token'], token);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');
    rawSubmissions.push(body);
    submitted.push(parseJsonRequest(body).input);
    if (rejectSubmission) {
      response.statusCode = 400;
      response.end(JSON.stringify({ ok: false, error: { code: 'UNSUPPORTED_INPUT_FIELD', message: 'tag_names is not supported' } }));
      return;
    }
    response.end(JSON.stringify({ ok: true, data: {
      run_id: 'run_batch', artifact_id: 'artifact_batch', status: 'RUNNING', artifact_status: 'RUNNING',
      format: submitted.at(-1)?.tag_names ? 'zip' : 'csv', compression: submitted.at(-1)?.tag_names ? null : 'gzip',
    } }));
  } else if (path.endsWith('/runs/run_batch')) {
    inspected++;
    response.end(JSON.stringify({ ok: true, data: {
      run_id: 'run_batch', artifact_id: 'artifact_batch', status: 'SUCCEEDED', artifact_status: 'COMPLETED',
    } }));
  } else if (path.endsWith('/runs/run_batch/artifacts/artifact_batch/download')) {
    downloaded++;
    response.setHeader('content-type', 'application/octet-stream');
    response.end(payload);
  } else if (path === '/v1/ta/cli/config') {
    response.end(JSON.stringify({ data: { versions: { clusterVersion: '6.0', aeCliVersion: '6.0.66' }, businesses: {} } }));
  } else if (path.includes('/cli/token/renew')) {
    response.end(JSON.stringify({ return_code: 0 }));
  } else {
    response.statusCode = 404;
    response.end(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'Unexpected fixture request' } }));
  }
});

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  host = `http://127.0.0.1:${address.port}`;
  const config = join(directory, 'home', '.ae-cli');
  mkdirSync(config, { recursive: true });
  const key = `${host}#${createHash('sha256').update(token).digest('hex')}`;
  writeFileSync(join(config, 'business-config.json'), JSON.stringify({ entries: { [key]: { businesses: {}, fetchedAt: Date.now() } } }));
  writeFileSync(join(config, 'feature-config.json'), JSON.stringify({ entries: { [key]: { enabled: false, available: true, fetchedAt: Date.now() } } }));
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  rmSync(directory, { recursive: true, force: true });
});

async function cli(args: string[]) {
  const env = { ...process.env, HOME: join(directory, 'home'), AE_CLI_TOKEN: token, AE_CLI_TOKEN_HOST: host,
    AE_CLI_NO_COMPAT_CHECK: '1', TA_CLI_CONTEXT_FILE: join(directory, 'absent-context.json') };
  delete env.AE_CLI_TOKEN_FILE;
  delete env.TE_AGENT_CLI_CONFIG_DIR;
  try {
    const result = await execute(process.execPath, ['--import', 'tsx', 'src/index.ts', '--host', host, ...args], {
      cwd: repository, env, timeout: 20_000, maxBuffer: 2 * 1024 * 1024,
    });
    return { ...result, code: 0 };
  } catch (error: any) {
    if (typeof error.code !== 'number') throw error;
    return { stdout: String(error.stdout), stderr: String(error.stderr), code: error.code };
  }
}

const exportArgs = ['analysis', 'user-tag-member', 'export', '--project-id', '5'];

test('real CLI help advertises XOR, @files and ZIP without changing artifact-format choices', async () => {
  const result = await cli(['analysis', 'user-tag-member', 'export', '--help']);
  assert.equal(result.code, 0, result.stderr);
  for (const text of ['--tag-name', '--tag-names', '--tag-filters', '@<path>', 'ZIP', 'jsonl or csv']) assert.ok(result.stdout.includes(text));
});

test('real CLI rejects invalid selection and JSON files before capability dispatch', async () => {
  submitted = [];
  for (const args of [[], ['--tag-name', ''], ['--tag-names', ''], ['--tag-names', '['],
    ['--tag-names', `@${directory}`], ['--tag-name', 'vip', '--tag-names', '["tier"]'],
    ['--tag-names', '["vip"]', '--snapshot-date', ''],
    ['--tag-names', '["vip"]', '--snapshot-date', '2026-02-30'],
    ['--tag-names', '["vip"]', '--property-names', ''],
    ['--tag-names', '["vip"]', '--property-names', '[1]'],
    ['--tag-name', 'vip', '--tag-filters', ''],
    ['--tag-name', 'vip', '--tag-filters', '{}'],
    ['--tag-name', 'vip', '--tag-filters', JSON.stringify(filters)],
    ['--tag-names', `@${invalidNamesFile}`],
    ['--tag-names', '["vip"]', '--tag-filters', `@${invalidFiltersFile}`],
    ['--tag-names', '["constructor"]', '--tag-filters', '{"constructor":{"field":"tag_value","operator":"eq","values":[1]}}']]) {
    const result = await cli([...exportArgs, ...args]);
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, /validation/);
  }
  assert.deepEqual(submitted, []);
});

test('real gateway execute, validate and dry-run retain unsafe numeric wire precision from BOM files and inline JSON', async () => {
  for (const mode of ['', '--validate', '--dry-run']) {
    submitted = []; rawSubmissions = [];
    const result = await cli([...(mode ? [mode] : []), ...exportArgs, '--tag-names', `@${bomNamesFile}`,
      '--tag-filters', mode === '--validate' ? numericFilters : `@${bomFiltersFile}`]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(submitted.length, 1);
    assert.deepEqual(submitted[0].tag_filters.vip.items[0].values, [80, 80.5, 9007199254740993n, -9007199254740995n]);
    assert.equal(submitted[0].tag_filters.vip.items[1].values[0], '9007199254740993');
    assert.match(rawSubmissions[0], /"values":\[80,80\.5,9007199254740993,-9007199254740995\]/);
    assert.match(rawSubmissions[0], /"values":\["9007199254740993"\]/);
  }
});

test('real CLI sends deduplicated tag_names and tag_filters through validate and dry-run', async () => {
  for (const mode of ['--validate', '--dry-run']) {
    submitted = [];
    const result = await cli([mode, ...exportArgs, '--tag-names', `@${namesFile}`, '--tag-filters', `@${filtersFile}`, '--artifact-format', 'csv']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(submitted.length, 1);
    const { request_id, ...input } = submitted[0];
    assert.match(request_id, /^cli_[a-f0-9]{32}$/);
    assert.deepEqual(JSON.parse(stringifyJsonRequest(input)), { project_id: 5, tag_names: ['vip', 'tier'], tag_filters: filters, format: 'csv' });
  }
});

test('real CLI sends inline filter values without recording them in local logs', async () => {
  const filterValue = 'private-tag-filter-fixture-value';
  const inlineFilters = { vip: { field: 'account_id', operator: 'eq', values: [filterValue] } };
  submitted = [];
  const result = await cli(['--validate', ...exportArgs, '--tag-names', '["vip"]', '--tag-filters', JSON.stringify(inlineFilters)]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(submitted.length, 1);
  assert.deepEqual(JSON.parse(stringifyJsonRequest(submitted[0].tag_filters)), inlineFilters);
  const logDirectory = join(directory, 'home', '.ae-cli', 'log');
  const logs = readdirSync(logDirectory).map((file) => readFileSync(join(logDirectory, file), 'utf8')).join('\n');
  assert.match(logs, /--tagFilters=\*\*\*/);
  assert.ok(!logs.includes(filterValue), 'the inline filter value must be omitted from local logs');
});

test('real CLI streams the ZIP artifact unchanged and resumes the same run without resubmission', async () => {
  const zip = new JSZip();
  zip.file('vip.csv', 'account_id,tag_value\n1001,VIP\n');
  payload = await zip.generateAsync({ type: 'nodebuffer' });
  submitted = []; inspected = 0; downloaded = 0;
  const output = join(directory, 'members.zip');
  const result = await cli([...exportArgs, '--tag-names', `@${namesFile}`, '--artifact-format', 'csv', '--output', output]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(readFileSync(output), payload);
  assert.equal(submitted.length, 1);
  assert.equal(inspected, 1);
  assert.equal(downloaded, 1);
  assert.deepEqual(readdirSync(directory).filter((name) => name.includes('.part-')), []);
  const resumed = join(directory, 'resumed.zip');
  const resume = await cli(['analysis', 'run', 'wait', '--run-id', 'run_batch', '--output', resumed]);
  assert.equal(resume.code, 0, resume.stderr);
  assert.deepEqual(readFileSync(resumed), payload);
  assert.equal(submitted.length, 1);
  const conflict = await cli([...exportArgs, '--tag-names', '["vip"]', '--output', output]);
  assert.equal(conflict.code, 1);
  assert.equal(submitted.length, 1);
});

test('legacy single export and submit-only calls retain their payload and lifecycle', async () => {
  payload = gzipSync('account_id,tag_value\n1001,VIP\n');
  submitted = []; inspected = 0; downloaded = 0;
  const result = await cli([...exportArgs, '--tag-name', 'vip', '--artifact-format', 'csv', '--snapshot-date', '', '--property-names', '']);
  assert.equal(result.code, 0, result.stderr);
  const { request_id, ...input } = submitted[0];
  assert.deepEqual(input, { project_id: 5, tag_name: 'vip', format: 'csv' });
  assert.match(request_id, /^cli_[a-f0-9]{32}$/);
  assert.equal(inspected, 0);
  assert.equal(downloaded, 0);
  const output = join(directory, 'legacy.csv.gz');
  const attached = await cli([...exportArgs, '--tag-name', 'vip', '--artifact-format', 'csv', '--output', output]);
  assert.equal(attached.code, 0, attached.stderr);
  assert.deepEqual(readFileSync(output), payload);
});

test('unsupported backend input fails without retrying a broader export', async () => {
  submitted = []; rejectSubmission = true;
  try {
    const result = await cli([...exportArgs, '--tag-names', '["vip"]', '--tag-filters', numericFilters]);
    assert.equal(result.code, 1);
    assert.equal(submitted.length, 1);
    assert.equal(stringifyJsonRequest(submitted[0].tag_filters), numericFilters);
  } finally { rejectSubmission = false; }
});

test('real native Java ZIP artifacts survive CLI download and match native single-tag rows', {
  skip: !process.env.TAG_MEMBER_FIXTURE_DIR || !process.env.TAG_MEMBER_NATIVE_GZIP_DIR,
}, async () => {
  const fixtures = process.env.TAG_MEMBER_FIXTURE_DIR!;
  const baseline = process.env.TAG_MEMBER_NATIVE_GZIP_DIR!;
  const expected = JSON.parse(readFileSync(join(fixtures, 'compare.json'), 'utf8'));
  const nativeCsv = gunzipSync(readFileSync(join(baseline, 'tag-members.csv.gz'))).toString('utf8');
  const nativeCsvRows: string[][] = parseCsv(nativeCsv.replace(/^\uFEFF+/, '')).slice(1);
  const nativeJsonRows = gunzipSync(readFileSync(join(baseline, 'tag-members.jsonl.gz'))).toString('utf8')
    .trim().split('\n').map((line) => JSON.parse(line)).filter((record) => record.type === 'row').map((record) => record.data);
  const multiset = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
  const outputRoot = join(process.env.QA_VALIDATION_DIR ?? directory, 'downloads');
  mkdirSync(outputRoot, { recursive: true });
  const results: Record<string, unknown> = {};
  for (const format of ['csv', 'jsonl']) {
    const file = `tag-members-${format}.zip`;
    payload = readFileSync(join(fixtures, file));
    submitted = [];
    const output = join(outputRoot, file);
    const result = await cli([...exportArgs, '--tag-names', '["spend_level","device_risk","empty"]',
      '--artifact-format', format, '--output', output]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].format, format);
    const downloadedBytes = readFileSync(output);
    const sha256 = createHash('sha256').update(downloadedBytes).digest('hex');
    assert.equal(sha256, expected[file].sha256);
    assert.deepEqual(downloadedBytes, payload);
    assert.equal(downloadedBytes.subarray(0, 2).toString('ascii'), 'PK');
    const zip = await JSZip.loadAsync(downloadedBytes, { checkCRC32: true });
    assert.deepEqual(Object.keys(zip.files).sort(), Object.keys(expected[file].members).sort());
    const members: Record<string, unknown> = {};
    let matchedNativeRows = false;
    for (const [name, count] of Object.entries(expected[file].members)) {
      const text = await zip.file(name)!.async('string');
      let rows: any[];
      if (format === 'csv') {
        assert.ok(text.startsWith('\uFEFF'), 'CSV members keep one native BOM');
        assert.ok(!text.startsWith('\uFEFF\uFEFF'), 'CSV members do not copy the legacy double BOM');
        rows = parseCsv(text.replace(/^\uFEFF/, '')).slice(1);
        if (count === nativeCsvRows.length) {
          assert.deepEqual(multiset(rows), multiset(nativeCsvRows));
          matchedNativeRows = true;
        }
      } else {
        assert.ok(!text.startsWith('\uFEFF'));
        rows = text.trim().split('\n').map((line) => JSON.parse(line))
          .filter((record) => record.type === 'row').map((record) => record.data);
        if (count === nativeJsonRows.length) {
          assert.deepEqual(multiset(rows), multiset(nativeJsonRows));
          matchedNativeRows = true;
        }
      }
      assert.equal(rows.length, count);
      members[name] = { rows: rows.length, bom_count: format === 'csv' ? 1 : 0 };
    }
    assert.ok(matchedNativeRows, 'One selected tag matches the real native single-tag export');
    results[file] = { sha256, output, members, native_single_tag_rows_matched: true, outer_bom: false };
  }
  writeFileSync(join(outputRoot, 'verification.json'), JSON.stringify({
    passed: true, native_csv_bom_count: nativeCsv.match(/^\uFEFF*/)?.[0].length ?? 0, artifacts: results,
  }, null, 2));
});

test('external ZIP download probe verifies one real CLI submission and byte-exact artifact download', {
  skip: !process.env.TAG_MEMBER_DOWNLOAD_ARTIFACT || !process.env.TAG_MEMBER_DOWNLOAD_TAGS_FILE,
}, async () => {
  const source = process.env.TAG_MEMBER_DOWNLOAD_ARTIFACT!;
  const namesFile = process.env.TAG_MEMBER_DOWNLOAD_TAGS_FILE!;
  const output = process.env.TAG_MEMBER_DOWNLOAD_OUTPUT
    ?? join(process.env.QA_VALIDATION_DIR ?? directory, 'downloads', basename(source));
  const format = process.env.TAG_MEMBER_DOWNLOAD_FORMAT ?? 'csv';
  const expectedNames = [...new Set(JSON.parse(readFileSync(namesFile, 'utf8')))];
  payload = readFileSync(source);
  submitted = [];
  mkdirSync(dirname(output), { recursive: true });
  const filterArgs = process.env.TAG_MEMBER_DOWNLOAD_FILTERS_FILE
    ? ['--tag-filters', `@${process.env.TAG_MEMBER_DOWNLOAD_FILTERS_FILE}`] : [];
  const result = await cli([...exportArgs, '--tag-names', `@${namesFile}`, ...filterArgs,
    '--artifact-format', format, '--output', output]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0].tag_names, expectedNames);
  assert.equal(submitted[0].format, format);
  const downloadedBytes = readFileSync(output);
  assert.deepEqual(downloadedBytes, payload);
  assert.equal(downloadedBytes.subarray(0, 2).toString('ascii'), 'PK');
  const zip = await JSZip.loadAsync(downloadedBytes, { checkCRC32: true });
  writeFileSync(`${output}.probe.json`, JSON.stringify({
    passed: true, output, bytes: downloadedBytes.length, selected_tags: expectedNames.length,
    execute_calls: submitted.length, entries: Object.keys(zip.files),
    sha256: createHash('sha256').update(downloadedBytes).digest('hex'),
  }, null, 2));
});
