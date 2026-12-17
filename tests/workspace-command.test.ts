import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import workspaceCommands, {
  pinPortalLink, setPortalSchedule,
  addWorkspaceMember,
  createWorkspace,
  getWorkspaceReadiness,
  showWorkspaceProvision,
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  setWorkspaceCapabilities,
  updateWorkspace,
  updateWorkspaceMember,
  readWorkspacePageData,
  listMetaSchemas,
  listProposalRecords,
  publishWorkspaceScript,
  listWorkspaceSecrets,
  applyWorkspaceManifest,
  createWorkspaceWebTask,
} from '../src/commands/workspace/index.ts';
import { currentAgentSpaceId, isAgentSpaceRuntime, assertLegacyWorkspaceCommand } from '../src/core/agent-space-context.ts';
import { clearCliToken } from '../src/core/cli-token.ts';
import type { RuntimeContext } from '../src/framework/types.ts';

const HOST = 'http://workspace.local';

function ctx(values: Record<string, unknown>): RuntimeContext {
  return {
    str: (name) => typeof values[name] === 'string' ? String(values[name]) : '',
    num: (name) => typeof values[name] === 'number' ? Number(values[name]) : 0,
    optionalNum: (name) => typeof values[name] === 'number' ? Number(values[name]) : undefined,
    has: (name) => Object.hasOwn(values, name),
    bool: (name) => values[name] === true,
    json: (name) => values[name],
    list: () => [],
    api: async () => { throw new Error('not used'); },
    communityReport: async () => { throw new Error('not used'); },
    localDataUpload: async () => { throw new Error('not used'); },
    querySql: async () => { throw new Error('not used'); },
    queryReportData: async () => { throw new Error('not used'); },
    token: async () => '', host: () => HOST, mcpUrl: () => undefined, service: () => 'workspace', out: async () => {},
  };
}

assert.deepEqual(
  workspaceCommands.map((command) => [command.resource, command.command].filter(Boolean).join(' ')),
  [
    'web task', 'web decide', 'web status', 'web extend', 'web search', 'web fetch',
    'meta list', 'meta get', 'meta upsert',
    'list', 'get', 'current', 'create', 'provision show', 'ready', 'update', 'delete', 'recover',
    'apply', 'script publish',
    'asset list', 'asset read', 'asset upload', 'asset download', 'asset mkdir', 'asset move',
    'asset delete', 'capability list', 'capability set', 'member list', 'member add',
    'member update', 'member transfer-owner', 'member remove', 'activity list',
    'portal schedule-get', 'portal schedule-set', 'portal pin-asset', 'portal pin-link',
    'page read-evidence', 'page check-evidence', 'page context', 'page schedule-get', 'page schedule-set', 'page publish-reference', 'page export-snapshot', 'page list', 'page get', 'page create', 'page update', 'page archive', 'page patch-card', 'page revisions', 'page confirm', 'page datasource-bind', 'page datasource-unbind', 'page datasource-run', 'page unarchive', 'page data', 'page scaffold', 'page clone', 'record list', 'record create', 'record update', 'record act', 'record export-confirmed', 'secret list', 'secret set', 'secret delete', 'view validate',
    'migration copy', 'migration show', 'migration retry', 'provision retry',
  ],
);
assert.equal(
  new Set(workspaceCommands.map((command) => `${command.resource ?? ''}/${command.command}`)).size,
  workspaceCommands.length,
);

const listPreview = listWorkspaces.dryRun!(ctx({ type: 'shared', status: 'ACTIVE', query: 'growth', limit: 20 }));
assert.equal(listPreview.url, `${HOST}/agent/api/cli/workspace/v1/agent-spaces?type=shared&status=ACTIVE&query=growth&limit=20`);
assert.throws(() => listWorkspaces.validate?.(ctx({ type: 'legacy' })), /must be one of/);

const getPreview = getWorkspace.dryRun!(ctx({ workspaceId: 'space-1' }));
assert.equal(getPreview.url, `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1`);
assert.equal(getPreview.params?.target_url, `${HOST}/agent/api/cli/workspace/v1/target?agentSpaceId=space-1`);

const capabilityContext = ctx({
  workspaceId: 'space-1', version: 0, capabilityType: 'skill', selectedIds: ['skill-1', 'skill-1', 'skill-2'],
});
setWorkspaceCapabilities.validate?.(capabilityContext);
const capabilityPreview = setWorkspaceCapabilities.dryRun!(capabilityContext);
assert.deepEqual(capabilityPreview.body, {
  revision: 0,
  capabilityType: 'skill',
  selectedIds: ['skill-1', 'skill-2'],
  operationSource: 'ae_cli',
});
assert.equal(setWorkspaceCapabilities.risk, 'high-risk-write');
assert.equal(deleteWorkspace.risk, 'high-risk-write');

const sharedRequest = {
  type: 'shared', name: 'Growth', ownerId: 'user-1', idempotencyKey: '26dc07fb-808e-42b6-8944-c7dab15adb7b',
};
createWorkspace.validate?.(ctx(sharedRequest));
assert.deepEqual(createWorkspace.dryRun!(ctx(sharedRequest)).body, {
  ...sharedRequest, description: undefined, operationSource: 'ae_cli',
});
assert.deepEqual(createWorkspace.dryRun!(ctx({ name: 'Research' })).body, {
  name: 'Research', description: undefined, type: 'personal', operationSource: 'ae_cli',
});
assert.equal(showWorkspaceProvision.risk, 'read');
assert.equal(getWorkspaceReadiness.risk, 'read');
assert.throws(() => createWorkspace.validate?.(ctx({ type: 'shared', name: 'Nope' })), /--owner-id/);

const updatePreview = updateWorkspace.dryRun!(ctx({ workspaceId: 'space-1', name: 'Renamed' }));
assert.deepEqual(updatePreview.body, {
  name: 'Renamed',
  operationSource: 'ae_cli',
});

const previewTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-cli-workspace-preview-'));
const previewScriptPath = path.join(previewTempDir, 'sample.py');
const previewScriptContent = 'print(\'{"columns":[],"rows":[]}\')\n';
fs.writeFileSync(previewScriptPath, previewScriptContent);
const previewScriptDigest = 'sha256:' + createHash('sha256').update(previewScriptContent).digest('hex');
const previewManifestPath = path.join(previewTempDir, 'manifest.yaml');
fs.writeFileSync(previewManifestPath, 'workspaceId: space-1\npages: []\n');

const previewInput: Record<string, Record<string, unknown>> = {
  apply: { workspaceId: 'space-1', manifest: '@' + previewManifestPath },
  'script publish': { workspaceId: 'space-1', file: '@' + previewScriptPath, overwrite: true },
  'portal schedule-get': { workspaceId: 'space-1' },
  'portal schedule-set': { workspaceId: 'space-1', enabled: false, cron: '0 9 * * *', snapshot: 'a'.repeat(64) },
  'portal pin-asset': { workspaceId: 'space-1', path: 'reports/sales.md', title: 'Sales' },
  'portal pin-link': { workspaceId: 'space-1', url: '/gaia/dashboard/12', title: 'Sales' },
  'migration copy': { sourceWorkspaceId: 'source', targetWorkspaceId: 'target', categories: ['things'] },
  'migration show': { taskId: 'task-1' },
  'migration retry': { taskId: 'task-1', requestId: 'request-1' },
  'provision retry': { taskId: 'task-1' },
  list: { type: 'personal', status: 'ACTIVE', limit: 20 },
  get: { workspaceId: 'space-1' },
  current: { workspaceId: 'space-1' },
  create: { type: 'personal', name: 'Research' },
  'provision show': { taskId: 'task-1' },
  ready: { workspaceId: 'space-1' },
  update: { workspaceId: 'space-1', name: 'Research' },
  delete: { workspaceId: 'space-1' },
  recover: { workspaceId: 'space-1' },
  'asset list': { workspaceId: 'space-1', path: 'reports' },
  'asset read': { workspaceId: 'space-1', path: 'reports/result.md' },
  'asset upload': { workspaceId: 'space-1', file: 'result.md', path: 'reports' },
  'asset download': { workspaceId: 'space-1', path: 'reports/result.bin', output: 'result.bin' },
  'asset mkdir': { workspaceId: 'space-1', path: 'reports', name: 'archive' },
  'asset move': { workspaceId: 'space-1', path: 'reports/result.md', destination: 'archive' },
  'asset delete': { workspaceId: 'space-1', path: 'reports/result.md' },
  'capability list': { workspaceId: 'space-1' },
  'capability set': { workspaceId: 'space-1', version: 0, capabilityType: 'skill', selectedIds: [] },
  'member list': { workspaceId: 'space-1', candidateQuery: 'Alex' },
  'member add': { workspaceId: 'space-1', userId: 'user-2', role: 'VIEWER' },
  'member update': { workspaceId: 'space-1', userId: 'user-2', role: 'VIEWER' },
  'member transfer-owner': { workspaceId: 'space-1', userId: 'user-2' },
  'member remove': { workspaceId: 'space-1', userId: 'user-2' },
  'secret list': { workspaceId: 'space-1' },
  'secret set': { workspaceId: 'space-1', key: 'A2UI_CALLBACK_TOKEN' },
  'secret delete': { workspaceId: 'space-1', key: 'A2UI_CALLBACK_TOKEN' },
  'record create': { workspaceId: 'space-1', sceneId: 'creative_ops', tableName: 'asset_reviews', bizKey: 'upstream-42', rowJson: { asset_name: 'a', action_type: 'review', reason: 'test' } },
  'record update': { workspaceId: 'space-1', sceneId: 'creative_ops', tableName: 'asset_reviews', recordId: 'r1', recordVersion: 2, rowJson: { reason: 'revised' } },
  'record act': { workspaceId: 'space-1', sceneId: 'creative_ops', tableName: 'asset_reviews', recordId: 'r1', recordVersion: 2, action: 'approve' },
  'record list': { workspaceId: 'space-1', sceneId: 'creative_ops', tableName: 'asset_reviews', status: 'pending' },
  'record export-confirmed': { workspaceId: 'space-1', pageId: 'page-a', output: 'confirmed-result.json' },
  'activity list': { workspaceId: 'space-1', limit: 8 },
};

const expectedPreviews: Record<string, { method: string; url: string; body?: unknown }> = {
  'web task': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'task',workspaceId:'[resolved]',input:'[redacted]'}},
  'web status': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'status',workspaceId:'[resolved]',input:'[redacted]'}},
  'web decide': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'decide',workspaceId:'[resolved]',input:'[redacted]'}},
  'web extend': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'extend',workspaceId:'[resolved]',input:'[redacted]'}},
  'web search': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'search',workspaceId:'[resolved]',input:'[redacted]'}},
  'web fetch': {method:'POST',url:HOST+'/agent/api/cli/workspace/v1/web',body:{action:'fetch',workspaceId:'[resolved]',input:'[redacted]'}},
  'portal schedule-get': { method: 'GET', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/portal/schedule' },
  'portal schedule-set': { method: 'PUT', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/portal/schedule', body: { enabled: false, cronExpression: '0 9 * * *', snapshot: 'a'.repeat(64) } },
  'portal pin-asset': { method: 'POST', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/portal/assets', body: { path: 'reports/sales.md', title: 'Sales' } },
  'portal pin-link': { method: 'POST', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/portal/links', body: { url: '[redacted]', title: 'Sales' } },
  'migration copy': { method: 'POST', url: `${HOST}/agent/api/cli/workspace/v1/migration/preflight`, body: { sourceWorkspaceId: 'source', targetWorkspaceId: 'target', categories: ['things'] } },
  'migration show': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/migration/tasks/task-1` },
  'migration retry': { method: 'POST', url: `${HOST}/agent/api/cli/workspace/v1/migration/tasks/task-1/retry`, body: { requestId: 'request-1' } },
  'provision retry': { method: 'POST', url: `${HOST}/agent/api/cli/workspace/v1/provision/tasks/task-1/retry`, body: {} },
  list: { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces?type=personal&status=ACTIVE&limit=20` },
  get: { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1` },
  current: { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/target?agentSpaceId=space-1` },
  'provision show': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/provision/tasks/task-1` },
  ready: { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/ready` },
  create: {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces`,
    body: { name: 'Research', description: undefined, type: 'personal', operationSource: 'ae_cli' },
  },
  update: {
    method: 'PATCH',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1`,
    body: { name: 'Research', operationSource: 'ae_cli' },
  },
  delete: { method: 'DELETE', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1` },
  recover: {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/recover`,
    body: { operationSource: 'ae_cli' },
  },
  apply: {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/apply`,
    body: { workspaceId: 'space-1', meta: [], scripts: [], pages: [] },
  },
  'script publish': {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/scripts/publish`,
    body: {
      scriptPath: 'scripts/sample.py',
      content: '[redacted]',
      overwrite: true,
      size: Buffer.byteLength(previewScriptContent),
      scriptDigest: previewScriptDigest,
    },
  },
  'asset list': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents?path=reports` },
  'asset read': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents/content?path=reports%2Fresult.md` },
  'asset upload': {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents/upload`,
    body: { file: path.resolve('result.md'), path: 'reports' },
  },
  'asset download': {
    method: 'GET',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents/download?path=reports%2Fresult.bin`,
    body: { output: path.resolve('result.bin'), overwrite: false },
  },
  'asset mkdir': {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents/mkdir`,
    body: { path: 'reports', name: 'archive' },
  },
  'asset move': {
    method: 'PATCH',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents`,
    body: { operation: 'move', path: 'reports/result.md', destination: 'archive' },
  },
  'asset delete': { method: 'DELETE', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/documents?path=reports%2Fresult.md` },
  'capability list': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/capabilities` },
  'capability set': {
    method: 'PUT',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/capabilities`,
    body: { revision: 0, capabilityType: 'skill', selectedIds: [], operationSource: 'ae_cli' },
  },
  'member list': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/members?candidateQuery=Alex` },
  'member add': {
    method: 'POST',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/members`,
    body: { userId: 'user-2', role: 'VIEWER', operationSource: 'ae_cli' },
  },
  'member update': {
    method: 'PATCH',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/members/user-2`,
    body: { role: 'VIEWER', operationSource: 'ae_cli' },
  },
  'member transfer-owner': {
    method: 'PATCH',
    url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/members/user-2`,
    body: { role: 'OWNER', operationSource: 'ae_cli' },
  },
  'member remove': { method: 'DELETE', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/members/user-2` },
  'secret list': { method: 'GET', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/secrets' },
  'secret set': { method: 'PUT', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/secrets', body: { key: 'A2UI_CALLBACK_TOKEN', value: '[redacted]' } },
  'secret delete': { method: 'DELETE', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/secrets?key=A2UI_CALLBACK_TOKEN' },
  'record create': { method: 'POST', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/records', body: { sceneId: 'creative_ops', tableName: 'asset_reviews', bizKey: '[redacted]', rowJson: '[redacted]' } },
  'record update': { method: 'PATCH', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/records/r1', body: { sceneId: 'creative_ops', tableName: 'asset_reviews', expectedVersion: 2, rowJson: '[redacted]' } },
  'record act': { method: 'POST', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/records/r1/act', body: { sceneId: 'creative_ops', tableName: 'asset_reviews', expectedVersion: 2, actionId: 'approve' } },
  'record list': { method: 'GET', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/records?sceneId=creative_ops&tableName=asset_reviews&status=pending' },
  'record export-confirmed': { method: 'GET', url: HOST + '/agent/api/cli/workspace/v1/agent-spaces/space-1/records/export-confirmed?pageId=page-a', body: { output: path.resolve('confirmed-result.json') } },
  'activity list': { method: 'GET', url: `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-1/activities?limit=8` },
};

for (const command of workspaceCommands.filter((item) => item.resource !== 'page' && item.resource !== 'meta' && item.usesAeHost !== false)) {
  const commandPath = [command.resource, command.command].filter(Boolean).join(' ');
  assert.ok(command.dryRun, `${commandPath} must expose a dry-run`);
  const preview = command.dryRun!(ctx(previewInput[commandPath]));
  const expected = expectedPreviews[commandPath];
  assert.equal(preview.method, expected.method, `${commandPath} method`);
  assert.equal(preview.url, expected.url, `${commandPath} url`);
  if (Object.prototype.hasOwnProperty.call(expected, 'body')) {
    assert.deepEqual(preview.body, expected.body, `${commandPath} body`);
  } else {
    assert.equal(preview.body, undefined, `${commandPath} must not send a body`);
  }
}

// Verify uniform --space alias across page data, meta, record, script, secret, apply, and web
{
  const unpinnedManifestPath = path.join(previewTempDir, 'unpinned-manifest.yaml');
  fs.writeFileSync(unpinnedManifestPath, 'pages: []\n');
  assert.match((readWorkspacePageData.dryRun!(ctx({ space: 'space-alias', pageId: 'p1' })) as any).url, /agentSpaceId=space-alias/);
  assert.match((listMetaSchemas.dryRun!(ctx({ space: 'space-alias' })) as any).url, /\/agent-spaces\/space-alias\/meta$/);
  assert.match((listProposalRecords.dryRun!(ctx({ space: 'space-alias', sceneId: 's', tableName: 't' })) as any).url, /\/agent-spaces\/space-alias\/records/);
  assert.match((publishWorkspaceScript.dryRun!(ctx({ space: 'space-alias', file: '@' + previewScriptPath })) as any).url, /\/agent-spaces\/space-alias\/scripts\/publish$/);
  assert.match((listWorkspaceSecrets.dryRun!(ctx({ space: 'space-alias' })) as any).url, /\/agent-spaces\/space-alias\/secrets$/);
  const applyAliasPreview = applyWorkspaceManifest.dryRun!(ctx({ space: 'space-alias', manifest: '@' + unpinnedManifestPath })) as any;
  assert.match(applyAliasPreview.url, /\/agent-spaces\/space-alias\/apply$/);
  assert.equal(applyAliasPreview.body.workspaceId, 'space-alias');
  createWorkspaceWebTask.validate!(ctx({ space: 'space-alias', intent: 'direct', topic: 'Public topic', queries: ['query one'] }));
  assert.throws(() => listMetaSchemas.dryRun!(ctx({ workspaceId: 'space-a', space: 'space-b' })), /same workspace/);
}

assert.throws(
  () => addWorkspaceMember.validate?.(ctx({ workspaceId: 'space-1', userId: 'user-2', role: 'OWNER' })),
  /must be one of/,
);
assert.throws(
  () => updateWorkspaceMember.validate?.(ctx({ workspaceId: 'space-1', userId: 'user-2', role: 'OWNER' })),
  /must be one of/,
);

assert.throws(() => setPortalSchedule.validate?.(ctx({ ...previewInput['portal schedule-set'], snapshot: 'bad' })), /snapshot/);
assert.throws(() => setPortalSchedule.validate?.(ctx({ cron: '0 9 * * *', snapshot: 'a'.repeat(64) })), /explicit/);
pinPortalLink.validate?.(ctx({ url: '/gaia/dashboard/12' }));
pinPortalLink.validate?.(ctx({ url: 'https://public.ae.example/gaia/dashboard/12' }));
for (const url of ['//other.invalid/#/panel/1', 'javascript:alert(1)', 'https://user@workspace.local/gaia', 'relative/path']) {
  assert.throws(() => pinPortalLink.validate?.(ctx({ url })), /root-relative product route/);
}

const originalFetch = globalThis.fetch;
const originalEnv = {
  HOME: process.env.HOME,
  SANDBOX_RUNTIME_ROOT: process.env.SANDBOX_RUNTIME_ROOT,
  TE_AGENT_CURRENT_AGENT_SPACE_ID: process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID,
  TE_AGENT_CONVERSATION_ID: process.env.TE_AGENT_CONVERSATION_ID,
  TE_CLAUDE_BASE_PATH: process.env.TE_CLAUDE_BASE_PATH,
};
try {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-cli-workspace-token-'));
  fs.mkdirSync(path.join(runtimeRoot, '.ae-config'), { recursive: true });
  fs.writeFileSync(path.join(runtimeRoot, '.ae-config', 'cli-token.json'), JSON.stringify({ url: HOST, token: 'cli_workspace' }));
  process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-cli-workspace-home-'));
  process.env.SANDBOX_RUNTIME_ROOT = runtimeRoot;
  delete process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID;
  delete process.env.TE_AGENT_CONVERSATION_ID;
  delete process.env.TE_CLAUDE_BASE_PATH;
  clearCliToken(HOST);

  const calls: Array<{ url: string; headers: Headers; method?: string; payload?: BodyInit | null }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).includes('/v1/ta/cli/token/renew')) {
      return new Response(JSON.stringify({ return_code: 0 }), { status: 200 });
    }
    calls.push({ url: String(input), headers: new Headers(init?.headers), method: init?.method, payload: init?.body });
    const body = String(input).includes('/v1/target?')
      ? { ok: true, data: { agentSpaceId: new URL(String(input)).searchParams.get('agentSpaceId') ?? 'space-resolved', spaceType: 'shared', role: 'MEMBER' } }
      : { ok: true, data: { item: { id: 'space-resolved', name: 'Growth' } } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;

  const result = await getWorkspace.execute(ctx({ conversationId: 'conversation-1' }));
  assert.deepEqual(result, { item: { id: 'space-resolved', name: 'Growth' } });
  assert.equal(calls[0].url, `${HOST}/agent/api/cli/workspace/v1/target?conversationId=conversation-1`);
  assert.equal(calls[1].url, `${HOST}/agent/api/cli/workspace/v1/agent-spaces/space-resolved`);
  assert.equal(calls[0].headers.get('cli-token'), 'cli_workspace');

  for (const command of workspaceCommands.filter(item => item.resource === 'portal')) {
    const key = 'portal ' + command.command;
    const input = previewInput[key];
    await command.execute(ctx(input));
    const call = calls.at(-1)!;
    assert.equal(call.url, expectedPreviews[key].url);
    assert.equal(call.headers.get('cli-token'), 'cli_workspace');
    // Root-relative links must NOT be rewritten against sandbox-internal ctx.host()
    const expected = key === 'portal pin-link'
      ? { url: '/gaia/dashboard/12', title: 'Sales' } : expectedPreviews[key].body;
    assert.deepEqual(call.payload ? JSON.parse(String(call.payload)) : undefined, expected);
  }

  // Full public URLs are forwarded verbatim without rewriting to ctx.host()
  await pinPortalLink.execute(ctx({ workspaceId: 'space-1', url: 'https://public.ae.example/gaia/report/9', title: 'Public Report' }));
  assert.deepEqual(JSON.parse(String(calls.at(-1)!.payload)), {
    url: 'https://public.ae.example/gaia/report/9',
    title: 'Public Report',
  });

  process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID = 'space-env';
  assert.equal(currentAgentSpaceId(), 'space-env');
  assert.equal(isAgentSpaceRuntime(), true);
  assert.throws(() => assertLegacyWorkspaceCommand('sync'), /legacy sandbox Workspace/);

  delete process.env.TE_AGENT_CURRENT_AGENT_SPACE_ID;
  const agentSpaceCwd = path.join(runtimeRoot, 'spaces', 'actived', 'space-cwd', '.conversations', 'conversation-1');
  fs.mkdirSync(agentSpaceCwd, { recursive: true });
  const previousCwd = process.cwd();
  try {
    process.chdir(agentSpaceCwd);
    assert.equal(currentAgentSpaceId(), 'space-cwd');
    assert.equal(isAgentSpaceRuntime(), true);
    assert.throws(() => assertLegacyWorkspaceCommand('model'), /legacy sandbox Workspace/);
  } finally {
    process.chdir(previousCwd);
  }
} finally {
  clearCliToken(HOST);
  fs.rmSync(previewTempDir, { recursive: true, force: true });
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

console.log('workspace command tests passed');
