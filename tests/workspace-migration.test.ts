import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { after, before, test } from 'node:test';

const exec = promisify(execFile);
const task = 'a87de284-e122-4f02-b7e0-6881a4104972';
const plan = 'wcp1_' + '1'.repeat(64);
const keys = ['configuration', 'things', 'automations', 'assets'];
const source = ['--source-workspace-id', 'source'];
const scope = [...source, '--target-workspace-id', 'target', '--categories', '["things"]'];
const calls: Array<{ path: string; body: any; method: string | undefined }> = [];
let targets: object[] = [];
let stale = false;
let empty = false;
let overBudget = false;
let loseResponse = false;
let redirectTo: string | undefined;
let host: string;
const server = createServer(async (req, res) => {
  const path = req.url!.replace('/agent/api/cli/workspace/v1', '');
  if (path === '/v1/ta/cli/token/renew') {
    res.end(JSON.stringify({ return_code: 0 }));
    return;
  }
  if (!req.url?.startsWith('/agent/api/cli/workspace/v1/')) {
    res.writeHead(404).end();
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : undefined;
  calls.push({ path, body, method: req.method });
  if (req.headers['cli-token'] !== 'cli_migration_fixture') { res.writeHead(401).end(); return; }
  if (redirectTo) { res.writeHead(307, { location: redirectTo }).end(); return; }
  let data: unknown;
  if (path.startsWith('/migration/source-inventory?')) data = { sourceWorkspaceId: 'source', categories: {} };
  else if (path.startsWith('/migration/targets?')) data = { items: targets };
  else if (path === '/migration/preflight') {
    if (overBudget && body.categories.includes('things')) {
      res.writeHead(422).end(JSON.stringify({ ok: false, error: { type: 'validation', code: 'WORKSPACE_COPY_PREFLIGHT_LIMIT', message: 'Preflight limit reached.' } }));
      return;
    }
    const counts = Object.fromEntries(keys.map(k => {
      const n = !empty && body.categories.includes(k) ? 1 : 0;
      return [k, { copy: n, reuse: 0, pending: 0, skipped: 0, executable: n, reasons: {} }];
    }));
    const canSubmit = !empty && body.categories.length > 0;
    data = { planId: canSubmit ? plan : null, canSubmit, selectedCategories: body.categories,
      source: { id: 'source', name: 'Personal' }, target: { id: 'target', name: 'Shared' }, assetScan: { source: 'partial', target: 'ready' },
      categories: counts, visibility: { type: 'shared', activeMembers: 2, memoryNotice: '\u5171\u4eab' } };
  } else if (path === '/migration/tasks' && stale) {
    res.writeHead(409).end(JSON.stringify({ ok: false, error: { type: 'api', code: 'WORKSPACE_COPY_PLAN_CHANGED', message: 'Review again' } }));
    return;
  } else if (path === '/migration/tasks' && loseResponse) {
    res.destroy();
    return;
  } else if (path === '/agent-spaces' || path === '/provision/tasks/' + task + '/retry') {
    data = { space: { id: 'shared' }, task: { id: task } };
  } else if (path === '/provision/tasks/' + task) {
    data = { space: { id: 'shared' }, task: { id: task }, ready: false };
  }
  else data = { taskId: task, batchId: 'batch' };
  res.end(JSON.stringify({ ok: true, data }));
});
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  host = 'http://127.0.0.1:' + address.port;
});
after(() => server.close());

async function cli(args: string[], ttyKeys?: Array<[string, string]>, testHome?: string) {
  // Drive the real terminal renderer in a child process without depending on a platform PTY library.
  const preload = ttyKeys ? ['--import', 'data:text/javascript,' + encodeURIComponent(
    'const steps=' + JSON.stringify(ttyKeys) + ';' +
    'for(const s of [process.stdin,process.stdout,process.stderr]) Object.defineProperty(s,"isTTY",{value:true});' +
    'process.stdin.setRawMode=()=>{};const write=process.stderr.write.bind(process.stderr);' +
    'process.stderr.write=(s,...args)=>{if(steps.length&&String(s).includes(steps[0][0])){const [,key]=steps.shift();setImmediate(()=>process.stdin.emit("data",key))}return write(s,...args)};'
  )] : [];
  return exec(process.execPath, [...preload, '--import', 'tsx', 'src/index.ts', 'workspace', ...args, '--host', host], {
    env: { ...process.env, ...(testHome ? { HOME: testHome } : {}), AE_CLI_TOKEN: 'cli_migration_fixture', AE_CLI_TOKEN_HOST: host,
      AE_CLI_NO_COMPAT_CHECK: '1', AE_CLI_NO_UPDATE_CHECK: '1', TE_CLAUDE_BASE_PATH: '/agent' },
    timeout: 20_000,
  });
}
async function result(args: string[], keys?: Array<[string,string]>) {
  const { stdout } = await cli(args, keys);
  const envelope = JSON.parse(stdout);
  assert.equal(envelope.ok, true);
  return envelope.data;
}
const copy = ['migration', 'copy'];
const writes = () => calls.filter(c => c.path === '/migration/tasks');

test('discover targets without prompting; preview cannot submit without the original scope, plan and confirmation', async () => {
  const discovery = await result([...copy, ...source, '--no-input']);
  assert.equal(discovery.nextAction, 'provision_shared_workspace');
  assert.match(discovery.guidance, /workspace create --type shared/);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET']);
  targets = [{ id: 'target', name: 'Shared', accessRole: 'OWNER' }];
  assert.equal((await result([...copy, ...source])).nextAction, 'select_target');
  const reviewed = await result([...copy, ...scope, '--no-input']);
  assert.equal(reviewed.planId, plan);
  assert.match(reviewed.visibility.memoryNotice, /members and agents/);
  assert.match(reviewed.visibility.memoryNotice, /Copied Threads are readable by active members/);
  assert.match(reviewed.visibility.memoryNotice, /retain their selected collaborators/);
  empty = true;
  assert.equal((await result([...copy, ...scope])).canSubmit, false);
  empty = false;
  const before = calls.length;
  for (const flags of [[...scope, '--confirm'], [...scope, '--reviewed-plan-id', plan], [...source, '--reviewed-plan-id', plan, '--confirm'],
    [...source, '--categories', '["things","things"]'], [...source, '--categories', '["unknown"]']]) {
    await assert.rejects(cli([...copy, ...flags]), (error: any) => {
      assert.equal(JSON.parse(error.stderr).error.type, 'validation');
      assert.equal(error.stdout, '');
      return true;
    });
  }
  assert.equal(calls.length, before);
  assert.equal(writes().length, 0);
  const approved = [...copy, ...scope, '--reviewed-plan-id', plan, '--confirm', '--no-input'];
  for (let i = 0; i < 2; i++) assert.equal((await result(approved)).taskId, task);
  assert.deepEqual(writes().slice(-2).map(c => c.body), Array(2).fill({
    sourceWorkspaceId:'source', targetWorkspaceId:'target', categories:['things'], reviewedPlanId:plan, confirm:true,
  }));
  stale = true;
  const mark = calls.length;
  await assert.rejects(cli(approved), (error: any) => JSON.parse(error.stderr).error.code === 'WORKSPACE_COPY_PLAN_CHANGED');
  assert.equal(calls.length, mark+1);
  stale = false;
});

test('terminal selection re-previews edited categories before one approval, with cancellation at review', async () => {
  targets = [{ id: 'target', name: 'Shared', accessRole: 'OWNER' }];
  const mark = calls.length;
  const testHome = await mkdtemp(join(tmpdir(), 'workspace-cancel-'));
  try {
    const cancelled = await cli([...copy, ...scope], [['Review this batch', 'q']], testHome);
    assert.deepEqual(JSON.parse(cancelled.stdout).data, { cancelled: true });
    const dir = join(testHome, '.ae-cli', 'log');
    const logs = await Promise.all((await readdir(dir)).map(file => readFile(join(dir, file), 'utf8')));
    assert.match(logs.join('\n'), /Workspace copy preview cancelled\.$/m);
  } finally {
    await rm(testHome, { recursive: true, force: true });
  }
  assert.equal(calls.slice(mark).some(c => c.path === '/migration/tasks'), false);
  const choose = 'Select the categories to copy', review = 'Review this batch';
  const confirmed = await result([...copy, ...source], [
    ['Select a shared target','\r'], [choose,'a'], [choose,' '], [choose,'\r'],
    [review,'j'], [review,'\r'], [choose,'j'], [choose,' '], [choose,'\r'], [review,'k'], [review,'\r'],
  ]);
  assert.equal(confirmed.taskId, task);
  const requests = calls.slice(mark + 1);
  assert.deepEqual(requests.filter(c => c.path === '/migration/preflight').map(c => c.body.categories),
    [keys, ['configuration'], ['configuration','things']]);
  assert.equal(requests.filter(c => c.path === '/migration/tasks').length, 1);
  assert.deepEqual(requests.at(-1)?.body.categories, ['configuration','things']);
});

test('an oversized terminal preview can be narrowed and a lost submission replayed with its displayed plan', async () => {
  const mark = writes().length;
  overBudget = true;
  loseResponse = true;
  const choose = 'Select the categories to copy', review = 'Review this batch';
  let reviewedId = '';
  try {
    await assert.rejects(cli([...copy, ...source, '--target-workspace-id', 'target'], [
      [choose,'a'], [choose,' '], [choose,'\r'], [review,'k'], [review,'\r'],
    ]), (error: any) => {
      assert.match(error.stderr, /Select a smaller scope/);
      assert.match(error.stderr, /\bThreads\b/);
      assert.match(error.stderr, /only discovered objects/);
      assert.match(error.stderr, /"source": "partial"/);
      reviewedId = /"planId": "(wcp1_[a-f0-9]{64})"/.exec(error.stderr)?.[1] ?? '';
      return reviewedId === plan;
    });
  } finally {
    overBudget = false;
    loseResponse = false;
  }
  assert.equal((await result([...copy, ...source, '--target-workspace-id', 'target', '--categories', '["configuration"]',
    '--reviewed-plan-id', reviewedId, '--confirm', '--no-input'])).taskId, task);
  assert.deepEqual(writes().slice(mark).map(c => c.body), Array(2).fill({
    sourceWorkspaceId: 'source', targetWorkspaceId: 'target', categories: ['configuration'], reviewedPlanId: reviewedId, confirm: true,
  }));
});

test('task lookup, retry and shared creation use separate routes and stable caller-supplied keys', async () => {
  const mark = calls.length;
  await result(['migration','show','--task-id',task,'--after-batch','2','--limit','3']);
  await result(['migration','retry','--task-id',task,'--request-id',task]);
  await result(['create','--type','shared','--name','Team','--owner-id','owner','--idempotency-key',task]);
  assert.equal((await result(['provision','show','--task-id',task])).ready, false);
  assert.equal((await result(['provision','retry','--task-id',task])).task.id, task);
  assert.deepEqual(calls.slice(mark).map(c => [c.method,c.path,c.body]), [
    ['GET','/migration/tasks/'+task+'?afterBatch=2&limit=3',undefined],
    ['POST','/migration/tasks/'+task+'/retry',{requestId:task}],
    ['POST','/agent-spaces',{name:'Team',type:'shared',ownerId:'owner',idempotencyKey:task,operationSource:'ae_cli'}],
    ['GET','/provision/tasks/'+task,undefined], ['POST','/provision/tasks/'+task+'/retry',{}],
  ]);
});

test('shared creation cannot redirect a host-bound CLI token to another origin', async () => {
  let forwarded = 0;
  const other = createServer((_req, res) => { forwarded++; res.end(); });
  const directory = await mkdtemp(join(tmpdir(), 'workspace-credentials-'));
  try {
    other.listen(0, '127.0.0.1');
    await once(other, 'listening');
    const addr = other.address();
    assert.ok(addr && typeof addr !== 'string');
    redirectTo = 'http://127.0.0.1:' + addr.port;
    await writeFile(join(directory, 'cli-token.json'), JSON.stringify({ url: host, token: 'cli_migration_fixture' }));
    const env = { ...process.env, HOME: directory, TE_AGENT_CLI_CONFIG_DIR: directory,
      AE_CLI_NO_COMPAT_CHECK: '1', AE_CLI_NO_UPDATE_CHECK: '1', TE_CLAUDE_BASE_PATH: '/agent' };
    for (const name of ['AE_CLI_TOKEN', 'AE_CLI_TOKEN_HOST', 'AE_CLI_CREDENTIAL_FILE']) delete (env as NodeJS.ProcessEnv)[name];
    const mark = calls.length;
    await assert.rejects(exec(process.execPath, ['--import', 'tsx', 'src/index.ts', 'workspace', 'create', '--type', 'shared',
      '--name', 'Team', '--owner-id', 'owner', '--idempotency-key', task, '--host', host], { env, timeout: 20_000 }),
      (error: any) => JSON.parse(error.stderr).error.code === 'NETWORK_ERROR');
    assert.equal(calls.slice(mark).filter(call => call.path === '/agent-spaces').length, 1);
    assert.equal(forwarded, 0);
  } finally {
    redirectTo = undefined;
    other.close();
    await rm(directory, { recursive: true, force: true });
  }
});
