import assert from 'node:assert/strict';
import { commonMetricCreate } from '../../src/commands/te-engage/engage-setting/common-metric/create.ts';
import { commonMetricUpdate } from '../../src/commands/te-engage/engage-setting/common-metric/update.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { channelTouchLimitsList } from '../../src/commands/te-engage/engage-setting/channel-touch-limits/list.ts';
import { channelList } from '../../src/commands/te-engage/engage-setting/channel/list.ts';
import { channelCreate } from '../../src/commands/te-engage/engage-setting/channel/create.ts';
import { infobipAuthorizationList, smsSubscriptionGet, smsSubscriptionUpdate } from '../../src/commands/te-engage/engage-setting/index.ts';
import { taskSave } from '../../src/commands/te-engage/engage-task/task/save.ts';
import { taskBuildSaveGuide } from '../../src/commands/te-engage/engage-task/task/build-save-guide.ts';
import { nodeConfigValidate } from '../../src/commands/te-engage/engage-flow/node-config/validate.ts';
import { flowSave } from '../../src/commands/te-engage/engage-flow/flow/save.ts';
import { taskUserDetailExport } from '../../src/commands/te-engage/engage-task/user-detail/export.ts';
import { channelGet } from '../../src/commands/te-engage/engage-setting/channel/get.ts';
import { channelUpdateConfig } from '../../src/commands/te-engage/engage-setting/channel/update-config.ts';
import { channelTestSend } from '../../src/commands/te-engage/engage-setting/channel/test-send.ts';
import { clientChannelTestStart } from '../../src/commands/te-engage/engage-setting/client-channel-test/start.ts';
import { clientChannelTestStatus } from '../../src/commands/te-engage/engage-setting/client-channel-test/status.ts';
import { clientChannelTestEnd } from '../../src/commands/te-engage/engage-setting/client-channel-test/end.ts';
import { approvalApproverAdd } from '../../src/commands/te-engage/engage-setting/approval-approver/add.ts';
import { flowUpdateRemark } from '../../src/commands/te-engage/engage-flow/flow/update-remark.ts';
import { nodeTestSend } from '../../src/commands/te-engage/engage-flow/node/test-send.ts';
import { taskTestSend } from '../../src/commands/te-engage/engage-task/task/test-send.ts';
import { flowDelete } from '../../src/commands/te-engage/engage-flow/flow/delete.ts';
import { flowList } from '../../src/commands/te-engage/engage-flow/flow/list.ts';
import { operationLogQuery } from '../../src/commands/te-engage/engage-flow/operation-log/query.ts';
import { testRun } from '../../src/commands/te-engage/engage-flow/test/run.ts';
import { operationLogQuery as taskOperationLogQuery } from '../../src/commands/te-engage/engage-task/operation-log/query.ts';
import { segmentListQuery } from '../../src/commands/te-engage/engage-task/segment-list/query.ts';
import { taskDelete } from '../../src/commands/te-engage/engage-task/task/delete.ts';
import { taskList } from '../../src/commands/te-engage/engage-task/task/list.ts';
import { taskManage } from '../../src/commands/te-engage/engage-task/task/manage.ts';
import { taskSubmitApproval } from '../../src/commands/te-engage/engage-task/task/submit-approval.ts';
import { groupList } from '../../src/commands/te-engage/engage-task/group/list.ts';
import { clientParamUpdate } from '../../src/commands/te-engage/engage-setting/client-param/update.ts';
import { taskCreate as activityTaskCreate } from '../../src/commands/te-engage/engage-activity/task/create.ts';
import { taskUpdate as activityTaskUpdate } from '../../src/commands/te-engage/engage-activity/task/update.ts';
import { topicCreate as activityTopicCreate } from '../../src/commands/te-engage/engage-activity/topic/create.ts';
import { capabilityGatewayHint } from '../../src/framework/runner.ts';
import { CapabilityGatewayError } from '../../src/core/capability-api.ts';
import { formatOutput, unwrapOutputData } from '../../src/framework/output.ts';
import {
  clearCapabilityGatewayRoutesForTest,
  registerCapabilityGatewayRoute,
} from '../../src/core/capability-routing.ts';
import { logger } from '../../src/core/logger.ts';

const ROOT = process.cwd();
const HOST = 'http://localhost';
const tokenDir = mkdtempSync(join(tmpdir(), 'ae-cli-engage-capability-'));
process.once('exit', () => rmSync(tokenDir, { recursive: true, force: true }));
function setTestHost(url) {
  writeFileSync(join(tokenDir, 'cli-token.json'), JSON.stringify({ url, token: 'cli_test_token' }));
}
setTestHost(HOST);
process.env.TE_AGENT_CLI_CONFIG_DIR = tokenDir;
delete process.env.AE_CLI_TOKEN;
delete process.env.AE_CLI_TOKEN_HOST;
delete process.env.AE_CLI_TOKEN_FILE;

clearCapabilityGatewayRoutesForTest();
registerCapabilityGatewayRoute('engage-flow', { gatewayDomain: 'engage' });
registerCapabilityGatewayRoute('engage-task', { gatewayDomain: 'engage' });
registerCapabilityGatewayRoute('engage-setting', { gatewayDomain: 'engage' });
registerCapabilityGatewayRoute('engage-scene', { gatewayDomain: 'engage' });
registerCapabilityGatewayRoute('engage-activity', { gatewayDomain: 'engage' });
registerCapabilityGatewayRoute('engage-workbench', { gatewayDomain: 'engage' });

function runCli(args) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'src/index.ts', '--host', HOST, '--no-update-check', ...args], {
    cwd: ROOT,
    encoding: 'utf-8',
  });
}

function camelCase(str) {
  return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function makeCtx(opts) {
  return {
    has(name) {
      return Object.hasOwn(opts, camelCase(name));
    },
    str(name) {
      return String(opts[camelCase(name)] ?? '');
    },
    num(name) {
      const val = opts[camelCase(name)];
      return val !== undefined ? Number(val) : 0;
    },
    optionalNum(name) {
      const val = opts[camelCase(name)];
      return val !== undefined && val !== null && val !== '' ? Number(val) : undefined;
    },
    bool(name) {
      return Boolean(opts[camelCase(name)]);
    },
    json(name) {
      const val = opts[camelCase(name)];
      if (val === undefined || val === null) return undefined;
      if (typeof val === 'object') return val;
      return JSON.parse(String(val));
    },
    host() {
      return HOST;
    },
    mcpUrl() {
      return undefined;
    },
    service() {
      return 'engage-flow';
    },
  };
}

async function captureCapabilityRequest(invoke, response) {
  let capturedUrl = '';
  let capturedBody;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (url, init) => {
    const requestUrl = String(url);
    if (new URL(requestUrl).pathname === '/v1/ta/cli/token/renew') {
      return Response.json({ return_code: 0 });
    }
    capturedUrl = requestUrl;
    capturedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
    // Command input assertions are independent of the invoking agent's context.
    delete capturedBody?.client_context;
    const payload = typeof response === 'function' ? response(capturedUrl, capturedBody) : response;
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  try {
    const result = await invoke();
    return { url: capturedUrl, body: capturedBody, result };
  } finally {
    globalThis.fetch = prevFetch;
  }
}

async function captureCapabilityDryRun(cmd, opts) {
  const data = { dry_run: true };
  const { url, body, result } = await captureCapabilityRequest(
    () => cmd.dryRun(makeCtx(opts)), { ok: true, data },
  );
  assert.equal(JSON.stringify(result), JSON.stringify(data));
  return { url, body };
}

// Preflight must preserve the caller's request, including legacy editor data and inherited fields.
{
  const help = runCli(['engage-task', 'task', 'save', '--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--validate or --dry-run/);
  assert.match(help.stdout, /body\.config/);
  assert.match(help.stdout, /meta\.task_saved/);
  assert.match(help.stdout, /omit groupContentList/);

  const email = { channelType: 7 };
  const rawItem = { key: 'subject', type: 'STRING', value: 'Hello' };
  const existing = { targetClusterType: 2, clusterKey: 'viewed_without_cart' };
  const custom = {
    targetClusterType: 1, clusterKey: 'leftover',
    definitionRequest: { type: 'condition', conditions: { relation: 'and', items: [{
      type: 'event', event: 'visit', aggregation: 'count', operator: 'gte', value: 1,
      time_range: { mode: 'recent', unit: 'day', value: 7 },
    }] } },
  };
  const contentList = [undefined, '{"editor":"yoopta","version":1}'].map((config, i) => ({
    pushLanguageCode: i ? 'en' : 'default',
    content: JSON.stringify([rawItem, { key: 'body', type: 'TEXT', value: 'Welcome', config }], null, 2),
  }));
  const inherited = { taskId: '0042', channelConfig: email };
  const skipDelivery = { enableExp: true, controlGroupSkipPush: true };
  const controlDraft = (channelType, entries) => ({
    channelConfig: { channelType, groupContentList: [{ expGroupType: 1, contentList: entries }] },
    expConfig: skipDelivery,
  });
  for (const req of [
    { channelConfig: { ...email, groupContentList: [{ contentList }] }, targetConfig: existing },
    { channelConfig: email, targetConfig: custom },
    { channelConfig: email, targetConfig: { ...existing, qp: null } },
    { taskId: '0042', channelConfig: { channelType: 3, groupContentList: null } },
    { taskId: '0042', channelConfig: { channelType: 3 } },
    { taskId: '0042', channelConfig: { channelType: '7', groupContentList: [{ contentList }] } },
    { taskId: '0042', baseInfo: { taskName: 'Rename only' } },
    { ...inherited, targetConfig: { targetClusterType: 1, clusterKey: 'leftover' } },
    { ...inherited, targetConfig: { targetClusterType: 2 } },
    { channelConfig: { groupContentList: [{ contentList: [rawItem] }] } },
    { channelConfig: { channelType: 8, groupContentList: [{ contentList: [rawItem] }] } },
    controlDraft(7, contentList),
    { ...controlDraft(3, [{ pushLanguageCode: 'default', content: JSON.stringify([rawItem]) }]),
      expConfig: { ...skipDelivery, expEntityId: '#client_user_id' } },
    controlDraft(8, []),
    { ...inherited, expConfig: skipDelivery },
    ...[3, '5'].map(triggerType => ({ channelConfig: { channelType: 3 }, triggerConfig: { triggerType } })),
  ]) {
    const original = structuredClone(req);
    const ctx = makeCtx({ projectId: 7, req });
    taskSave.validate(ctx);
    for (const method of ['validateInput', 'dryRun']) {
      const { body } = await captureCapabilityRequest(() => taskSave[method](ctx), { ok: true, data: {} });
      assert.deepEqual(body.input.req, original);
      assert.deepEqual(req, original);
    }
  }
  const malformed = { content: 'invalid' };
  const standalone = { content: '[{"key":"config"}]' };
  const control = { ...email, groupContentList: [{ expGroupType: '1', contentList: [rawItem] }] };
  for (const method of ['validateInput', 'dryRun']) {
    for (const [req, code] of [
      [{ taskId: '0042', channelConfig: { ...email, groupContentList: [] } }, 'TASK_CONTENT_REQUIRED'],
      [{ taskId: '0042', channelConfig: { channelType: 3, groupContentList: [{ contentList: [{ ...rawItem, content: null }] }] } },
        'TASK_CONTENT_MISPLACED'],
      [{ taskId: '0042', ...controlDraft('3', []) }, 'TASK_CONTENT_REQUIRED'],
      [{ taskId: '0042', ...controlDraft(7, undefined) }, 'TASK_CONTENT_REQUIRED'],
      [{ taskId: '0042', ...controlDraft(3, [{ content: null }]) }, 'INVALID_CLIENT_CONTENT_JSON'],
      [{ taskId: '0042', ...controlDraft(7, [{ content: null }]) }, 'INVALID_EMAIL_CONTENT_JSON'],
      ...['{}', 'null', '42', '"text"', '[', [rawItem]].map(content => [
        controlDraft(3, [{ content }]), 'INVALID_CLIENT_CONTENT_JSON',
      ]),
      [controlDraft(7, [rawItem]), 'TASK_CONTENT_MISPLACED'],
      [controlDraft('7', [standalone]), 'EMAIL_CONFIG_ITEM_INVALID'],
      [controlDraft('3', [{ ...rawItem, content: null }]), 'TASK_CONTENT_MISPLACED'],
      [controlDraft(7, [{ pushLanguageCode: 'default' }]), 'TASK_CONTENT_REQUIRED'],
      [controlDraft(3, [{ pushLanguageCode: 'default', content: '  ' }]), 'INVALID_CLIENT_CONTENT_JSON'],
      [controlDraft(7, []), 'TASK_CONTENT_REQUIRED'],
      [controlDraft(3, undefined), 'TASK_CONTENT_REQUIRED'],
      [controlDraft(7, [rawItem, malformed]), 'INVALID_EMAIL_CONTENT_JSON'],
      [{ channelConfig: control, expConfig: { controlGroupSkipPush: true } }, 'TASK_CONTENT_MISPLACED'],
      [{ channelConfig: control, expConfig: { enableExp: false, controlGroupSkipPush: true } }, 'TASK_CONTENT_MISPLACED'],
      [{ channelConfig: email, targetConfig: { ...custom, qp: {} } }, 'TASK_LEGACY_QP_FORBIDDEN'],
      [{ taskId: '0042', targetConfig: { qp: 'stored' } }, 'TASK_LEGACY_QP_FORBIDDEN'],
      [{ channelConfig: email, targetConfig: { targetClusterType: 1, clusterKey: 'key', qp: null } }, 'TASK_AUDIENCE_MISMATCH'],
      [{ channelConfig: { ...email, groupContentList: [{ contentList: [{ ...rawItem, content: null }] }] } }, 'INVALID_EMAIL_CONTENT_JSON'],
      [{ channelConfig: { channelType: '7' }, targetConfig: { ...existing, targetClusterType: '1' } }, 'TASK_AUDIENCE_MISMATCH'],
      [{ channelConfig: { channelType: 3 }, triggerConfig: { triggerType: 2 } }, 'TASK_TRIGGER_UNSUPPORTED'],
      [{ channelConfig: { ...email, groupContentList: [{ contentList: [rawItem] }] } }, 'TASK_CONTENT_MISPLACED'],
      [{ channelConfig: { ...email, groupContentList: [{ contentList: [standalone] }] } }, 'EMAIL_CONFIG_ITEM_INVALID'],
      [{ channelConfig: { ...email, groupContentList: [{ contentList: [standalone, malformed] }] } }, 'INVALID_EMAIL_CONTENT_JSON'],
    ]) {
      await assert.rejects(captureCapabilityRequest(() => taskSave[method](makeCtx({ req })), { ok: true, data: {} }), { code });
    }
  }
}

// Client content is a serialized parameter array, including for In-app messages.
{
  const items = [{ key: 'inAppMessage', type: 'STRING', value: JSON.stringify({ title: 'Private popup' }) }];
  const valid = JSON.stringify(items);
  const field = 'req.channelConfig.groupContentList[1].contentList[1].content';
  const request = (channelType, content) => ({
    channelConfig: { channelType, groupContentList: [
      { contentList: [{ pushLanguageCode: 'default', content: valid }] },
      { contentList: [{ pushLanguageCode: 'default', content: valid }, { pushLanguageCode: 'en', content }] },
    ] },
  });
  for (const method of ['validateInput', 'dryRun', 'execute']) {
    for (const content of [items, items[0], null, '', '[', '{}', JSON.stringify(valid)]) {
      const req = request(3, content);
      await assert.rejects(() => captureCapabilityRequest(
        () => taskSave[method](makeCtx({ projectId: 3, req })),
        () => assert.fail('Invalid client content must not reach the Gateway'),
      ), { code: 'INVALID_CLIENT_CONTENT_JSON', location: { field }, hint: /JSON\.stringify/ });
    }
    const req = request('3', valid);
    const { body } = await captureCapabilityRequest(
      () => taskSave[method](makeCtx({ projectId: 3, req })),
      { ok: true, data: { result: 'draft-id' } },
    );
    assert.deepEqual(body.input.req, req);
  }
}

// Reproduce 0422 with a synthetic client A/B draft from the old guide.
{
  const expGroupList = ['Control', 'Variant'].map((expGroupName, order) => ({
    expGroupName, order, expGroupType: order + 1, percentageInExperiment: 50,
  }));
  const channelConfig = {
    channelType: 3,
    groupContentList: expGroupList.map(group => ({
      ...group, contentList: [{ pushLanguageCode: 'default',
        content: JSON.stringify([{ key: 'title', type: 'STRING', value: group.expGroupName }]) }],
    })),
  };
  const expConfig = { enableExp: true, expType: 1, percentageInLayer: 100, expGroupList, controlGroupSkipPush: false };
  const draft = { channelConfig, expConfig };
  const edit = { ...draft, taskId: 'existing' };
  const saved = { channel_type: 3, exp_config: { exp_entity_id: '#account_id' } };
  const save = async (req, detail, method = 'dryRun') => {
    const calls = [];
    const { body } = await captureCapabilityRequest(
      () => taskSave[method](makeCtx({ projectId: 3, req })),
      (url, body) => {
        if (url.endsWith('engage-task.task.get/execute')) {
          calls.push('get');
          assert.deepEqual(body.input, { project_id: 3, task_id: String(req.taskId) });
          return { ok: true, data: { result: detail } };
        }
        calls.push('save');
        assert.ok(url.includes('engage-task.task.save/'));
        return { ok: true, data: { result: 'draft-id' } };
      },
    );
    assert.deepEqual(calls, detail ? ['get', 'save'] : ['save']);
    return body.input.req;
  };
  for (const method of ['validateInput', 'dryRun', 'execute']) {
    assert.deepEqual(await save(draft, undefined, method), {
      ...draft, expConfig: { ...expConfig, expEntityId: '#client_user_id' },
    });
    assert.equal(Object.hasOwn(expConfig, 'expEntityId'), false);
    assert.deepEqual(await save(edit, saved, method), {
      ...edit, expConfig: { ...expConfig, expEntityId: '#account_id' },
    });
  }
  for (const expEntityId of [null, '', '   ', '#account_id', 'request_id2', 'x'.repeat(80)]) {
    const req = { channelConfig, expConfig: { ...expConfig, expType: 2, expEntityId } };
    assert.equal((await save(req)).expConfig.expEntityId, expEntityId?.trim() || '#client_user_id');
  }
  const partial = { taskId: edit.taskId, expConfig: { enableExp: true, expEntityId: ' ' } };
  assert.equal((await save(partial, saved)).expConfig.expEntityId, '#account_id');
  const matching = { ...saved, task_id: edit.taskId, project_id: '3', channel_type: '3' };
  assert.equal((await save(partial, matching)).expConfig.expEntityId, '#account_id');
  assert.equal((await save({ ...partial, taskId: '42' }, {
    ...saved, task_id: 42, project_id: 3,
  })).expConfig.expEntityId, '#account_id');
  assert.equal((await save(edit, { exp_config: saved.exp_config })).expConfig.expEntityId, '#account_id');
  assert.deepEqual(await save(partial, { channel_type: 7 }), partial);
  assert.deepEqual(await save(partial, { ...matching, channel_type: '7' }), partial);
  for (const req of [
    { taskId: edit.taskId, baseInfo: { taskName: 'Rename' } },
    { ...edit, expConfig: { enableExp: false } },
    { ...edit, expConfig: { enableExp: true, expEntityId: 'existing_key' } },
    ...[1, 7, 8].map(channelType => ({ ...edit, channelConfig: { channelType } })),
  ]) assert.deepEqual(await save(req), req);

  const location = { field: 'req.expConfig.expEntityId' };
  for (const expEntityId of ['DIY', '<expEntityId>', 123, false, {}, '1key', 'a-b', 'a ', 'x'.repeat(81)]) {
    await assert.rejects(() => save({ channelConfig, expConfig: { ...expConfig, expEntityId } }),
      { code: 'TASK_EXP_ENTITY_INVALID', location });
  }
  const expectLookupFailure = async (req, method, response, code) => {
    const calls = [];
    await assert.rejects(() => captureCapabilityRequest(
      () => taskSave[method](makeCtx({ projectId: 3, req })),
      url => { calls.push(url); return response; },
    ), { code, ...(code.startsWith('TASK_EXP_ENTITY') && { location }) });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].endsWith('engage-task.task.get/execute'));
  };
  for (const [response, code] of [
    [{ ok: true, data: { result: { channel_type: 3, exp_config: { exp_entity_id: '' } } } }, 'TASK_EXP_ENTITY_REQUIRED'],
    [{ ok: true, data: { result: { channel_type: 3, exp_config: { exp_entity_id: 'DIY' } } } }, 'TASK_EXP_ENTITY_INVALID'],
    [{ ok: true, data: { result: null } }, 'TASK_DETAIL_INVALID'],
    [{ ok: true, data: { result: { exp_config: saved.exp_config } } }, 'TASK_DETAIL_INVALID'],
    [{ ok: false, error: { code: 'CAPABILITY_PERMISSION_DENIED', message: 'Read denied.' } }, 'CAPABILITY_PERMISSION_DENIED'],
  ]) {
    await expectLookupFailure(partial, 'execute', response, code);
  }
  for (const method of ['validateInput', 'dryRun', 'execute']) {
    for (const change of [
      { task_id: 'another' }, { project_id: 4 }, { task_id: [edit.taskId] }, { project_id: [3] },
      { task_id: null }, { project_id: null },
      ...[true, [3], {}, null, 0, -1, 3.5, '03', '3.0', ' 3 ', 'unknown'].map(channel_type => ({ channel_type })),
    ]) {
      const response = { ok: true, data: { result: { ...matching, ...change } } };
      await expectLookupFailure(partial, method, response, 'TASK_DETAIL_INVALID');
      await expectLookupFailure(edit, method, response, 'TASK_DETAIL_INVALID');
    }
  }
}

{
  const guide = {
    scenario: { mode: 'create', channel_type: 3, enable_exp: true },
    required_input: { exp_config: ['enableExp', 'expType'] },
    field_rules: { blocks: { exp_config: { rules: [] } } },
    handoff: {
      req_template: { exp_config: { enable_exp: true, exp_type: 1 } },
      self_check_list: ['Verify group content.'], blocking_placeholders: [], ready_to_submit: true,
    },
  };
  const build = async (draft, result = guide) => {
    const { result: response } = await captureCapabilityRequest(
      () => taskBuildSaveGuide.execute(makeCtx({ projectId: 3, req: { draft } })),
      { ok: true, data: { result } },
    );
    return structuredClone(unwrapOutputData(response).result);
  };
  const created = await build({});
  assert.deepEqual(created.required_input.exp_config, ['enableExp', 'expType', 'expEntityId']);
  assert.equal(created.handoff.req_template.exp_config.exp_entity_id, '#client_user_id');
  assert.match(created.handoff.self_check_list.at(-1), /expEntityId/);
  const rule = created.field_rules.blocks.exp_config.exp_entity_id;
  assert.equal(rule.default_on_create, '#client_user_id');
  assert.match(rule.account, /#account_id/);
  assert.match(rule.custom, /80/);
  const account = await build({ expConfig: { expEntityId: '#account_id' } });
  assert.equal(account.handoff.req_template.exp_config.exp_entity_id, '#account_id');
  assert.deepEqual(await build({}, account), account);
  const update = { ...guide, scenario: { ...guide.scenario, mode: 'update_draft' } };
  const unknown = await build({ taskId: 'old' }, update);
  assert.equal(unknown.handoff.ready_to_submit, false);
  assert.deepEqual(unknown.handoff.blocking_placeholders, ['expConfig.expEntityId']);
  assert.match(unknown.handoff.self_check_list.at(-1), /task get/);
  assert.notEqual(unknown.handoff.req_template.exp_config.exp_entity_id, '#client_user_id');
  const confirmed = await build({ taskId: 'old', expConfig: { expEntityId: 'custom_id' } }, update);
  assert.equal(confirmed.handoff.req_template.exp_config.exp_entity_id, 'custom_id');
  assert.equal((await build({ expConfig: { expEntityId: 'DIY' } })).handoff.ready_to_submit, false);
  for (const change of [{ channel_type: 1 }, { enable_exp: false }]) {
    const other = { ...guide, scenario: { ...guide.scenario, ...change } };
    assert.deepEqual(await build({}, other), other);
  }
}

{
  for (const [opts, expected] of [
    [{ taskId: 'existing' }, { task_id: 'existing' }],
    [{ request: { channelType: 3, expConfig: { enableExp: true } } },
      { request: { channelType: 3, expConfig: { enableExp: true, expEntityId: '#client_user_id' } } }],
    [{ request: { channel_type: 3, exp_config: { enable_exp: true, exp_entity_id: null } } },
      { request: { channel_type: 3, exp_config: { enable_exp: true, exp_entity_id: '#client_user_id' } } }],
    ...[
      { channel_type: 3, exp_config: { enable_exp: true, exp_entity_id: '#account_id' } },
      { channelType: 3, expConfig: { enableExp: true, expEntityId: 'custom_id' } },
      { channelType: 1, expConfig: { enableExp: true } },
      { channel_type: 3, exp_config: { enable_exp: false } },
    ].map(request => [{ request }, { request }]),
  ]) {
    const calls = [];
    const { body } = await captureCapabilityRequest(
      () => taskSubmitApproval.execute(makeCtx({ projectId: 3, ...opts })),
      url => { calls.push(url); return { ok: true, data: { task_id: 'draft' } }; },
    );
    assert.equal(calls.length, 1);
    assert.ok(calls[0].endsWith('engage-task.task.submit-approval/execute'));
    assert.deepEqual(body.input, { project_id: 3, ...expected });
  }
  await assert.rejects(() => captureCapabilityDryRun(taskSubmitApproval, {
    projectId: 3, request: { channel_type: 3, exp_config: { enable_exp: true, exp_entity_id: 'DIY' } },
  }), { code: 'TASK_EXP_ENTITY_INVALID' });
}

const linkChoices = /1\. Default test URL \(https:\/\/www\.example\.com\)\s+2\. Project-configured unsubscribe URL\s+3\. Custom test unsubscribe URL/;
const customLink = 'https://sender.example/unsubscribe?token=private-test-value&lang=en';
for (const [cmd, args, capability, options, source] of [
  [taskTestSend, ['engage-task', 'task'], 'engage-task.task.test_send',
    { taskId: 'task-a', expGroupId: 'group-b' }, { task_id: 'task-a', exp_group_id: 'group-b' }],
  [nodeTestSend, ['engage-flow', 'node'], 'engage-flow.node.test_send',
    { flowUuid: 'flow-a', nodeUuid: 'node-b' }, { flow_uuid: 'flow-a', node_uuid: 'node-b' }],
]) {
  const opts = {
    ...options, projectId: 1772, pushId: 'test@example.com', pushLanguageCode: 'en',
    userParamsList: [{ key: 'name', value: 'private-test-value' }],
  };
  const expected = {
    ...source, project_id: 1772, push_id: 'test@example.com', push_language_code: 'en',
    user_params_list: opts.userParamsList,
  };
  const smsCalls = [];
  const smsRecipient = '+12025550100';
  await captureCapabilityRequest(
    () => cmd.dryRun(makeCtx({ ...options, projectId: 1772, pushId: smsRecipient, pushLanguageCode: 'en' })),
    (url, body) => {
      smsCalls.push({ url, input: body.input });
      return { ok: true, data: { normalized_input: { recipient_count: 1 } } };
    },
  );
  assert.deepEqual(smsCalls, [{
    url: `${HOST}/api/cli/engage/v1/capabilities/${capability}/dry-run`,
    input: { ...source, project_id: 1772, push_id: smsRecipient, push_language_code: 'en' },
  }]);
  for (const [method, route] of [['validateInput', 'validate'], ['dryRun', 'dry-run'], ['execute', 'execute']]) {
    const data = route === 'execute' ? { push_succeeded: true } : { normalized_input: { recipient_count: 1 } };
    const request = await captureCapabilityRequest(() => cmd[method](makeCtx(opts)), { ok: true, data });
    assert.equal(request.url, `${HOST}/api/cli/engage/v1/capabilities/${capability}/${route}`);
    assert.deepEqual(request.body.input, expected);
    assert.equal(JSON.stringify(unwrapOutputData(request.result)), JSON.stringify(data));
    for (const unsubscribeTestUrl of ['https://www.example.com', customLink]) {
      const email = { ...options, projectId: 1772, pushId: opts.pushId, pushLanguageCode: 'en', unsubscribeTestUrl };
      const test = await captureCapabilityRequest(() => cmd[method](makeCtx(email)), { ok: true, data });
      assert.equal(test.url, request.url);
      assert.deepEqual(test.body.input, {
        ...source, project_id: 1772, push_id: opts.pushId, push_language_code: 'en', unsubscribe_test_url: unsubscribeTestUrl,
      });
      assert.equal(JSON.stringify(unwrapOutputData(test.result)), JSON.stringify(data));
    }
  }
  for (const unsubscribeTestUrl of [
    '', ' ', 'http://sender.example', 'https:///path', 'https://user:pass@sender.example',
    'https://@sender.example', 'https://sender.example:90000', customLink + '#', customLink + '\n',
    customLink + '%0d', customLink + '{{user.name}}', customLink + '%7B%25if',
    customLink + '$[user:name]', customLink + '$(name)', customLink + '${name}',
  ]) {
    assert.throws(() => cmd.preflight(makeCtx({ ...opts, unsubscribeTestUrl })), (error) =>
      error.code === 'TEST_SEND_INPUT_INVALID' && error.location?.field === 'unsubscribe_test_url'
        && !/sender\.example|private-test-value/.test(error.message));
  }
  assert.match(capabilityGatewayHint(new CapabilityGatewayError(
    `Invalid input for capability '${capability}': unknown field unsubscribe_test_url`,
    'INVALID_CAPABILITY_INPUT', 400, undefined, { capability_id: capability }, 'validation',
  )), /Upgrade Hermes.*Do not switch/);
  assert.equal(cmd.risk, 'write');
  assert.equal(cmd.flags.find((flag) => flag.name === 'unsubscribe-test-url').sensitive, true);
  assert.equal(cmd.flags.find((flag) => flag.name === 'push-id').sensitive, true);
  assert.equal(cmd.flags.find((flag) => flag.name === 'user-params-list').sensitive, true);
  const help = runCli([...args, 'test-send', '--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--push-id/);
  assert.match(help.stdout, /--unsubscribe-test-url/);
  assert.match(help.stdout, /channel saved on the (task|node).*cannot override the sender/);
  assert.match(help.stdout, linkChoices);
  assert.doesNotMatch(help.stdout, /--mock-push|--content-list|--unsubscribe-url/);
  assert.throws(
    () => cmd.preflight(makeCtx({ ...opts, userParamsList: [{ key: 'name', value: 'secret', column_name: 'other' }] })),
    (error) => error.code === 'TEST_SEND_INPUT_INVALID' && !error.message.includes('secret'),
  );
}

const touchLimitsDryRun = await captureCapabilityDryRun(channelTouchLimitsList, {
  projectId: 1,
});
assert.equal(
  touchLimitsDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel-touch-limits.list/dry-run`,
);
assert.deepEqual(touchLimitsDryRun.body, { input: { project_id: 1 } });

const channelListDryRun = await captureCapabilityDryRun(channelList, {
  projectId: 1,
  providerList: ['webhook'],
  channelStatus: 0,
});
assert.equal(
  channelListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.list/dry-run`,
);
assert.deepEqual(channelListDryRun.body, {
  input: { project_id: 1, provider_list: ['webhook'], channel_status: 0 },
});

const emailListPreview = await captureCapabilityDryRun(channelList, {
  projectId: 1, providerList: '["aws_ses_email"]', channelStatus: 2,
});
assert.deepEqual(emailListPreview.body.input, {
  project_id: 1, provider_list: ['aws_ses_email'], channel_status: 2,
});

const emailConfig = JSON.stringify({
  schemaVersion: 1,
  providerCode: 'AWS_SES',
  appAuthId: 'test-authorization',
  fromAddress: 'sender@example.com',
  emailType: 'TRANSACTIONAL',
});
const emailReq = {
  channelType: 7,
  channelSubBizType: 'aws_ses_email',
  channelName: 'Order email',
  pushIdType: 'user:email',
  enableTouchEvent: 0,
  touchEventSource: 'system',
  config: emailConfig,
};
const emailInput = { project_id: 1, req: emailReq };
assert.doesNotThrow(() => channelCreate.validate(makeCtx({ projectId: 1, req: emailReq })));

const emailCreateHelp = runCli(['engage-setting', 'channel', 'create', '--help']);
assert.equal(emailCreateHelp.status, 0);
assert.match(emailCreateHelp.stdout, /req\.config\.appAuthId/);
assert.match(emailCreateHelp.stdout, /required req\.config\.emailType to MARKETING or TRANSACTIONAL/);
for (const field of ['schemaVersion', 'providerCode', 'fromAddress']) {
  assert.match(emailCreateHelp.stdout, new RegExp(field));
}

const incompleteEmailReq = { ...emailReq, config: '{}' };
const incompleteEmailValidation = runCli([
  'engage-setting', 'channel', 'create', '--project-id', '3',
  '--req', JSON.stringify(incompleteEmailReq), '--validate',
]);
assert.equal(incompleteEmailValidation.status, 1);
assert.equal(incompleteEmailValidation.stdout, '');
const incompleteEmailError = JSON.parse(incompleteEmailValidation.stderr).error;
assert.equal(incompleteEmailError.type, 'validation');
assert.equal(incompleteEmailError.code, 'SETTING_INPUT_INVALID');
const reportedEmailFields = incompleteEmailError.message.match(/req\.config\.\w+/g);
assert.deepEqual(reportedEmailFields, ['req.config.schemaVersion', 'req.config.providerCode', 'req.config.fromAddress', 'req.config.emailType']);

for (const [field, value] of [
  ...[undefined, null, '', 'UNKNOWN'].map(value => ['emailType', value]),
  ...[123, false, {}, []].map(value => ['appAuthId', value]),
]) {
  const req = {
    ...emailReq,
    config: JSON.stringify({ ...JSON.parse(emailConfig), [field]: value }),
  };
  const ctx = makeCtx({ projectId: 3, req });
  for (const method of ['validateInput', 'dryRun', 'execute']) {
    const rejected = await captureCapabilityRequest(
      () => assert.rejects(() => channelCreate[method](ctx), {
        code: 'SETTING_INPUT_INVALID',
        message: new RegExp(`req\\.config\\.${field}`),
      }),
      () => assert.fail(`Invalid ${field} must be rejected before a Gateway request`),
    );
    assert.equal(rejected.url, '');
  }
}

const smsBase = HOST + '/api/cli/engage/v1/capabilities/';
const smsLookup = smsBase + 'engage_setting.infobip_authorization.list/execute';
const smsAuth = { app_auth_id: 'auth-1', app_auth_name: 'Primary', provider_code: 'INFOBIP', app_auth_status: 1 };
const smsConfig = { sender: '1234', senderType: 'NUMBER', messageType: 'SMS', purpose: 'MARKETING' };
const smsReq = {
  channelName: 'Updates', channelType: 8, channelSubBizType: 'infobip_sms', pushIdType: 'user:phone',
  config: JSON.stringify(smsConfig), enableTouchEvent: 0,
};
const smsCtx = makeCtx({ projectId: 3, req: smsReq });
for (const [field, values] of [
  ['channelName', [undefined, null, '  ', 42, 'a'.repeat(81)]],
  ['pushIdType', [undefined, '  ', 42]],
  ['enableTouchEvent', [undefined, null, true, '1', -1, 2]],
  ['config', [undefined, '  ', {}]],
]) {
  for (const value of values) {
    const ctx = makeCtx({ projectId: 3, req: { ...smsReq, [field]: value } });
    for (const method of ['validateInput', 'dryRun', 'execute']) {
      const rejected = await captureCapabilityRequest(
        () => assert.rejects(() => channelCreate[method](ctx), {
          code: 'SETTING_INPUT_INVALID', location: { field: 'req.' + field },
        }),
        () => assert.fail('Invalid SMS input must be rejected before authorization discovery'),
      );
      assert.equal(rejected.url, '');
    }
  }
}
const smsList = await captureCapabilityRequest(
  () => infobipAuthorizationList.execute(smsCtx), { ok: true, data: { items: [smsAuth] } },
);
assert.equal(smsList.url, smsLookup);
assert.deepEqual(smsList.body.input, { project_id: 3 });
for (const [host, projectId] of [[HOST, 3], ['https://example.com:8443/ae/', 42]]) {
  setTestHost(host);
  const ctx = { ...makeCtx({ projectId, req: smsReq }), host: () => host };
  const base = host.replace(/\/$/, '');
  for (const method of ['validateInput', 'dryRun', 'execute']) {
    const calls = [];
    await captureCapabilityRequest(
      () => assert.rejects(() => channelCreate[method](ctx), {
        code: 'INFOBIP_AUTHORIZATION_REQUIRED',
        message: 'No usable Infobip authorization is available.',
        hint: 'Connect Infobip in the AE web app under Channel Settings > SMS > Application Authorization. '
          + 'Enter the Infobip API key only in that form. After authorization is connected, retry.'
          + `\n${base}/#/hermes/setting/taskSet?currentProjectId=${projectId}&tab=sms`,
      }),
      (url, body) => {
        calls.push({ url, input: body.input });
        return { ok: true, data: { items: [] } };
      },
    );
    assert.deepEqual(calls, [{ url: smsLookup.replace(HOST, base), input: { project_id: projectId } }]);
  }
}
setTestHost(HOST);
for (const [gatewayCode, code] of [
  ['CAPABILITY_NOT_FOUND', 'INFOBIP_AUTHORIZATION_LOOKUP_UNAVAILABLE'],
  ['CAPABILITY_PERMISSION_DENIED', 'CAPABILITY_PERMISSION_DENIED'],
]) {
  const lookup = await captureCapabilityRequest(
    () => assert.rejects(() => channelCreate.execute(smsCtx), { code }),
    { ok: false, error: { code: gatewayCode, message: 'Authorization lookup failed.' } },
  );
  assert.equal(lookup.url, smsLookup);
}
for (const [items, code] of [
  [[smsAuth, { ...smsAuth, app_auth_id: 'auth-2' }], 'INFOBIP_AUTHORIZATION_AMBIGUOUS'],
  [[{ ...smsAuth, provider_code: 'AWS_SES' }], 'INVALID_INFOBIP_AUTHORIZATION_LIST'],
]) {
  const lookup = await captureCapabilityRequest(
    () => assert.rejects(() => channelCreate.execute(smsCtx), { code }), { ok: true, data: { items } },
  );
  assert.equal(lookup.url, smsLookup);
}
const smsCalls = [];
const prepared = await captureCapabilityRequest(() => channelCreate.dryRun(smsCtx), url => {
  smsCalls.push(url);
  return { ok: true, data: url === smsLookup ? { items: [smsAuth] } : { dry_run: true } };
});
assert.deepEqual(smsCalls, [smsLookup, smsBase + 'engage-setting.channel.create/dry-run']);
assert.deepEqual(JSON.parse(prepared.body.input.req.config), { ...smsConfig, appAuthId: 'auth-1' });
const explicitSms = { ...smsReq, config: prepared.body.input.req.config };
const lmsConfig = { ...smsConfig, messageType: 'LMS', appAuthId: 'auth-1' };
const lmsCreate = await captureCapabilityDryRun(channelCreate, {
  projectId: 3, req: { ...smsReq, config: JSON.stringify(lmsConfig) },
});
assert.deepEqual(JSON.parse(lmsCreate.body.input.req.config), lmsConfig);
assert.equal(lmsCreate.body.input.req.pushIdType, 'user:phone');
// A saved SMS channel can carry the legacy KR default even for US recipients.
const legacySmsConfig = JSON.stringify({ ...smsConfig, appAuthId: 'auth-1', market: 'KR' });
const savedSms = {
  channel_id: 'sms', channel_type: 8, channel_sub_biz_type: 'infobip_sms', channel_status: 1, config: legacySmsConfig,
};
const smsChannelList = await captureCapabilityRequest(
  () => channelList.execute(makeCtx({ projectId: 3, providerList: ['infobip_sms'] })),
  { ok: true, data: { items: [savedSms], total: 1 } },
);
assert.deepEqual(smsChannelList.body.input, { project_id: 3, provider_list: ['infobip_sms'] });
assert.deepEqual(JSON.parse(await formatOutput(smsChannelList.result, 'json')).data, { items: [savedSms], total: 1 });
const smsGet = await captureCapabilityRequest(
  () => channelGet.execute(makeCtx({ projectId: 3, channelId: savedSms.channel_id })),
  { ok: true, data: { item: savedSms } },
);
assert.deepEqual(smsGet.body.input, { project_id: 3, channel_id: 'sms' });
assert.deepEqual(JSON.parse(await formatOutput(smsGet.result, 'json')).data, { item: savedSms });
const oldSmsReq = { ...smsReq, config: legacySmsConfig };
const oldSmsCreate = await captureCapabilityDryRun(channelCreate, { projectId: 3, req: oldSmsReq });
assert.deepEqual(oldSmsCreate.body.input, { project_id: 3, req: oldSmsReq });
const oldSmsEdit = await captureCapabilityDryRun(channelUpdateConfig, {
  projectId: 3, channelId: 'disabled-sms', enableTouchEvent: 0, config: legacySmsConfig,
});
assert.deepEqual(oldSmsEdit.body.input, {
  project_id: 3, channel_id: 'disabled-sms', enable_touch_event: 0, config: legacySmsConfig,
});
const explicitCalls = [];
await captureCapabilityRequest(() => channelCreate.execute(makeCtx({ projectId: 3, req: explicitSms })), url => {
  explicitCalls.push(url);
  return { ok: true, data: { item: { channel_id: 'sms' } } };
});
assert.deepEqual(explicitCalls, [smsBase + 'engage-setting.channel.create/execute']);
for (const invalid of [{ sender: 'abc' }, { messageType: 'MMS' }, { appAuthId: 5 }, { accountRef: 'raw' }, { shortenUrl: 'true' }]) {
  const req = { ...smsReq, config: JSON.stringify({ ...smsConfig, ...invalid }) };
  await assert.rejects(() => channelCreate.validateInput(makeCtx({ projectId: 3, req })), { code: 'SETTING_INPUT_INVALID' });
}
for (const channelId of [undefined, 'sms']) {
  const view = await captureCapabilityRequest(
    () => smsSubscriptionGet.execute(makeCtx({ projectId: 3, channelId })), { ok: true, data: {} },
  );
  assert.equal(view.url, smsBase + 'engage_setting.sms_subscription.get/execute');
  assert.deepEqual(view.body.input, channelId ? { project_id: 3, channel_id: channelId } : { project_id: 3 });
}
const smsUpdate = { projectId: 3, revision: '0', unsubscribe: { methods: ['REPLY'], reply_keyword: 'STOP' } };
assert.equal(smsSubscriptionUpdate.risk, 'high-risk-write');
smsSubscriptionUpdate.validate(makeCtx(smsUpdate));
const previewRule = await captureCapabilityDryRun(smsSubscriptionUpdate, smsUpdate);
assert.equal(previewRule.url, smsBase + 'engage_setting.sms_subscription.update/dry-run');
assert.deepEqual(previewRule.body.input, { project_id: 3, revision: '0', unsubscribe: smsUpdate.unsubscribe });
for (const unsubscribe of [{ methods: ['URL'] }, { methods: ['PHONE', 'PHONE'], phone: '123' }, { methods: [], channel_id: 'sms' }]) {
  assert.throws(() => smsSubscriptionUpdate.validate(makeCtx({ ...smsUpdate, unsubscribe })), { code: 'SETTING_INPUT_INVALID' });
}
const conflict = new CapabilityGatewayError('Conflict', 'DATA_ALREADY_UPDATED', 409, undefined,
  { capability_id: 'engage_setting.sms_subscription.update' });
assert.match(capabilityGatewayHint(conflict), /sms-subscription get without --channel-id/);
const smsFields = [{ key: 'text', type: 'TEXT', value: ' Hello ' }];
const smsTrial = {
  projectId: 3, channelId: savedSms.channel_id, contentList: smsFields, pushId: '+12025550100', mockPush: true,
};
const smsPreview = { push_succeeded: false, sms_preview: { text: ' Hello ' } };
const trial = await captureCapabilityRequest(
  () => channelTestSend.execute(makeCtx(smsTrial)), { ok: true, data: smsPreview },
);
assert.equal(trial.url, smsBase + 'engage-setting.channel.test-send/execute');
assert.deepEqual(trial.body.input.content_list, smsFields);
assert.equal(trial.body.input.mock_push, true);
assert.equal(trial.body.input.push_id, smsTrial.pushId);
assert.deepEqual(JSON.parse(await formatOutput(trial.result, 'json')).data, smsPreview);
const oldHostError = { code: 'INVALID_CAPABILITY_REQUEST', message: 'Recipient rejected for market KR.' };
await captureCapabilityRequest(
  () => assert.rejects(() => channelTestSend.validateInput(makeCtx(smsTrial)), oldHostError),
  { ok: false, error: oldHostError },
);
const lmsFields = [{ key: 'title', type: 'TEXT', value: 'Welcome' }, ...smsFields];
const lmsTrial = await captureCapabilityDryRun(channelTestSend, {
  ...smsTrial, channelId: 'lms', pushId: '+821012345678', contentList: lmsFields,
});
assert.equal(lmsTrial.body.input.push_id, '+821012345678');
assert.deepEqual(lmsTrial.body.input.content_list, lmsFields);
for (const userStatus of ['sms_invalid_phone', 'sms_provider_blocked', 'sms_unsubscribed']) {
  const opts = { projectId: 3, taskId: 'task', taskInstanceId: 'instance', userStatus };
  taskUserDetailExport.validate(makeCtx(opts));
  const request = await captureCapabilityDryRun(taskUserDetailExport, opts);
  assert.equal(request.body.input.user_status, userStatus);
}

const missingEmailAuthReq = {
  ...emailReq, config: JSON.stringify({ ...JSON.parse(emailConfig), appAuthId: undefined }),
};
const emailAuthContext = makeCtx({ projectId: 3, req: missingEmailAuthReq });
const emailAuthLookup = `${HOST}/api/cli/engage/v1/capabilities/engage-setting.email_authorization.list/execute`;
const missingEmailAuth = await captureCapabilityRequest(
  () => assert.rejects(() => channelCreate.execute(emailAuthContext), {
    code: 'EMAIL_AUTHORIZATION_REQUIRED',
    hint: /For security, complete AWS SES authorization yourself.*currentProjectId=3$/s,
  }),
  { ok: true, data: { items: [] } },
);
assert.equal(missingEmailAuth.url, emailAuthLookup);
assert.deepEqual(missingEmailAuth.body, { input: { project_id: 3 } });

const authorization = { app_auth_id: 'project-3-ses', app_auth_name: 'Project SES' };
const createCalls = [];
const afterAuthorization = await captureCapabilityRequest(
  () => channelCreate.execute(emailAuthContext),
  (url) => {
    createCalls.push(url);
    if (url === emailAuthLookup) return { ok: true, data: { items: [authorization] } };
    return { ok: true, data: { item: { channel_id: 'email-3' } } };
  },
);
assert.deepEqual(createCalls, [
  emailAuthLookup,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.create/execute`,
]);
assert.deepEqual(afterAuthorization.body.input, {
  project_id: 3,
  req: { ...emailReq, config: afterAuthorization.body.input.req.config },
});
assert.deepEqual(JSON.parse(afterAuthorization.body.input.req.config), {
  ...JSON.parse(emailConfig), appAuthId: authorization.app_auth_id,
});
assert.equal(afterAuthorization.result.item.channel_id, 'email-3');

const createdChannel = {
  channel_id: afterAuthorization.result.item.channel_id,
  config: afterAuthorization.body.input.req.config,
};
const afterAuthorizationReadback = await captureCapabilityRequest(
  () => channelGet.execute(makeCtx({ projectId: 3, channelId: createdChannel.channel_id })),
  { ok: true, data: { item: createdChannel } },
);
assert.equal(afterAuthorizationReadback.url, `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.get/execute`);
assert.deepEqual(afterAuthorizationReadback.body, { input: { project_id: 3, channel_id: 'email-3' } });
assert.equal(JSON.parse(afterAuthorizationReadback.result.item.config).appAuthId, authorization.app_auth_id);

const multipleEmailAuth = await captureCapabilityRequest(
  () => assert.rejects(() => channelCreate.validateInput(makeCtx({
    projectId: 3, req: { ...missingEmailAuthReq, appAuthId: authorization.app_auth_id },
  })), {
    code: 'EMAIL_AUTHORIZATION_AMBIGUOUS',
    hint: /"Project SES".*"Secondary SES".*"provider_code":"AWS_SES".*"region":"ap-southeast-1".*"remark":"Orders".*req\.config\.appAuthId.*JSON string/,
  }),
  { ok: true, data: { items: [authorization, {
    app_auth_id: 'auth-2',
    app_auth_name: 'Secondary SES',
    provider_code: 'AWS_SES',
    region: 'ap-southeast-1',
    remark: 'Orders',
  }] } },
);
assert.equal(multipleEmailAuth.url, emailAuthLookup);

const unsupportedEmailAuth = await captureCapabilityRequest(
  () => assert.rejects(() => channelCreate.execute(emailAuthContext), {
    code: 'EMAIL_AUTHORIZATION_LOOKUP_UNAVAILABLE',
  }),
  { ok: false, error: { code: 'CAPABILITY_NOT_FOUND', message: 'Capability not found.' } },
);
assert.equal(unsupportedEmailAuth.url, emailAuthLookup);

const deniedEmailAuth = await captureCapabilityRequest(
  () => assert.rejects(() => channelCreate.execute(emailAuthContext), {
    code: 'CAPABILITY_PERMISSION_DENIED',
  }),
  { ok: false, error: { code: 'CAPABILITY_PERMISSION_DENIED', message: 'Authorization lookup denied.' } },
);
assert.equal(deniedEmailAuth.url, emailAuthLookup);

const emailCreatePreview = await captureCapabilityDryRun(channelCreate, {
  projectId: 1, req: JSON.stringify(emailReq),
});
assert.equal(emailCreatePreview.url, `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.create/dry-run`);
assert.deepEqual(emailCreatePreview.body, { input: emailInput });

const marketingConfig = { ...JSON.parse(emailConfig), appAuthId: undefined, emailType: 'MARKETING' };
const marketingCreatePreview = await captureCapabilityRequest(
  () => channelCreate.dryRun(makeCtx({ projectId: 3, req: { ...emailReq, config: JSON.stringify(marketingConfig) } })),
  url => url === emailAuthLookup
    ? { ok: true, data: { items: [authorization] } }
    : { ok: true, data: { dry_run: true } },
);
assert.equal(marketingCreatePreview.url, emailCreatePreview.url);
assert.deepEqual(JSON.parse(marketingCreatePreview.body.input.req.config), {
  ...marketingConfig, appAuthId: authorization.app_auth_id,
});

const selectedEmailValidation = await captureCapabilityRequest(
  () => channelCreate.validateInput(makeCtx({ projectId: 3, req: {
    ...emailReq,
    config: JSON.stringify({ ...JSON.parse(emailConfig), appAuthId: authorization.app_auth_id }),
  } })),
  (url) => {
    assert.equal(url, `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.create/validate`);
    return { ok: true, data: { valid: true } };
  },
);
assert.equal(selectedEmailValidation.body.input.project_id, 3);
assert.deepEqual(JSON.parse(selectedEmailValidation.body.input.req.config), {
  ...JSON.parse(emailConfig), appAuthId: authorization.app_auth_id,
});

const endpointOverride = 'AE_CLI_CAPABILITY_GATEWAY_DOMAIN_ENGAGE_SETTING';
const previousDomain = process.env[endpointOverride];
process.env[endpointOverride] = '';
try {
  const data = { valid: true, normalized_input: emailInput };
  const validation = await captureCapabilityRequest(
    () => channelCreate.validateInput(makeCtx({ projectId: 1, req: emailReq })),
    { ok: true, data },
  );
  assert.equal(validation.url, `${HOST}/api/cli/v1/capabilities/engage-setting.channel.create/validate`);
  assert.deepEqual(validation.body, { input: emailInput });
  assert.equal(JSON.stringify(validation.result), JSON.stringify(data));

  const invalidReq = { ...emailReq, channelType: 1 };
  const error = {
    type: 'validation',
    code: 'SETTING_INPUT_INVALID',
    message: 'req.channelType must be 7 when req.channelSubBizType is aws_ses_email.',
  };
  const rejection = await captureCapabilityRequest(
    () => assert.rejects(
      () => channelCreate.validateInput(makeCtx({ projectId: 1, req: invalidReq })),
      { name: 'CapabilityGatewayError', ...error },
    ),
    { ok: false, error },
  );
  assert.equal(rejection.url, validation.url);
  assert.deepEqual(rejection.body.input.req, invalidReq);
} finally {
  if (previousDomain === undefined) delete process.env[endpointOverride];
  else process.env[endpointOverride] = previousDomain;
}

for (const req of [
  { channelType: 1, channelSubBizType: 'webhook', config: '{"url":"https://example.com/webhook"}' },
  { channelType: 3, channelSubBizType: 'client', config: '{"url":"welcome"}' },
]) {
  assert.doesNotThrow(() => channelCreate.validate(makeCtx({ projectId: 1, req })));
  const preview = await captureCapabilityDryRun(channelCreate, { projectId: 1, req });
  assert.deepEqual(preview.body, { input: { project_id: 1, req } });
}

const emailDetail = {
  item: { channel_id: 'email-1', channel_type: 7, channel_sub_biz_type: 'aws_ses_email', config: emailConfig },
};
const emailGet = await captureCapabilityRequest(
  () => channelGet.execute(makeCtx({ projectId: 1, channelId: 'email-1' })),
  { ok: true, data: emailDetail },
);
assert.deepEqual(emailGet.body, { input: { project_id: 1, channel_id: 'email-1' } });
assert.equal(JSON.stringify(emailGet.result), JSON.stringify(emailDetail));

const emailEdit = await captureCapabilityDryRun(channelUpdateConfig, {
  projectId: 1, channelId: 'email-1', enableTouchEvent: 0, config: emailConfig,
});
assert.deepEqual(emailEdit.body.input, {
  project_id: 1, channel_id: 'email-1', enable_touch_event: 0, config: emailConfig,
});
const emailRename = await captureCapabilityDryRun(channelUpdateConfig, {
  projectId: 1, channelId: 'email-1', enableTouchEvent: 0, channelName: 'Order updates',
});
assert.deepEqual(emailRename.body.input, {
  project_id: 1, channel_id: 'email-1', enable_touch_event: 0, channel_name: 'Order updates',
});

const sendOptions = {
  projectId: 1,
  channelId: 'email-1',
  pushId: 'recipient@example.com',
  contentList: [
    { key: 'subject', type: 'STRING', value: 'Channel test' },
    { key: 'body', type: 'TEXT', value: 'Private test content' },
  ],
  userParamsList: [{ key: 'test', value: 'Private test parameter' }],
  mockPush: false,
};
const emailTest = await captureCapabilityRequest(
  () => channelTestSend.execute(makeCtx(sendOptions)),
  { ok: true, data: { push_succeeded: true } },
);
assert.equal(emailTest.url, `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.test-send/execute`);
assert.deepEqual(emailTest.body.input, {
  project_id: 1,
  channel_id: 'email-1',
  push_id: sendOptions.pushId,
  content_list: sendOptions.contentList,
  user_params_list: sendOptions.userParamsList,
  mock_push: false,
});
assert.equal(JSON.stringify(emailTest.result), JSON.stringify({ push_succeeded: true }));

const emailTestHelp = runCli(['engage-setting', 'channel', 'test-send', '--help']);
assert.equal(emailTestHelp.status, 0);
assert.match(emailTestHelp.stdout, /plain-text body \(TEXT\) for marketing or transactional email/);
assert.match(emailTestHelp.stdout, /For AWS SES, use --validate/);
assert.match(emailTestHelp.stdout, linkChoices);
assert.doesNotMatch(emailTestHelp.stdout, /--unsubscribe-test-url/);
for (const href of ['https://www.example.com', '{{unsubscribe_url}}', 'https://sender.example/unsubscribe']) {
  const contentList = [{ key: 'body', value: `<a href="${href}">Unsubscribe</a>` }];
  const preview = await captureCapabilityDryRun(channelTestSend, { ...sendOptions, contentList });
  assert.deepEqual(preview.body.input.content_list, contentList);
  assert.ok(!Object.hasOwn(preview.body.input, 'unsubscribe_test_url'));
}

const marketingLinkErrorMessage = 'Invalid capability request: body_link_required';
const marketingLinkHint = capabilityGatewayHint(new CapabilityGatewayError(
  marketingLinkErrorMessage, 'INVALID_CAPABILITY_REQUEST', 400, undefined,
  { capability_id: 'engage-setting.channel.test-send' }, 'validation',
));
assert.match(marketingLinkHint, /This Hermes environment still requires an HTML unsubscribe link/);
assert.match(marketingLinkHint, /Channel Settings > Send Test/);
assert.equal(capabilityGatewayHint(new CapabilityGatewayError(
  'The test email content could not be prepared.', 'EMAIL_TEST_CONTENT_INVALID', 500, undefined,
  { capability_id: 'engage-setting.channel.test-send' },
)), undefined);
assert.equal(capabilityGatewayHint(new CapabilityGatewayError(
  'Invalid capability request: unrelated_field', 'INVALID_CAPABILITY_REQUEST', 400, undefined,
  { capability_id: 'engage-setting.channel.test-send' }, 'validation',
)), undefined);

const originalLog = logger.info;
let sendLog;
try {
  logger.info = (message) => { sendLog = message; };
  for (const cmd of [taskTestSend, nodeTestSend]) {
    logger.command(cmd.command, { unsubscribeTestUrl: customLink },
      cmd.flags.filter((flag) => flag.sensitive).map((flag) => flag.name));
    assert.match(sendLog, /--unsubscribeTestUrl=\*\*\*/);
    assert.doesNotMatch(sendLog, /sender\.example|private-test-value/);
  }
  logger.command('engage-setting channel test-send', sendOptions,
    channelTestSend.flags.filter((flag) => flag.sensitive).map((flag) => flag.name));
} finally {
  logger.info = originalLog;
}
assert.match(sendLog, /--pushId=\*\*\* --contentList=\*\*\* --userParamsList=\*\*\*/);
assert.doesNotMatch(sendLog, /recipient@example\.com|Private test/);

const invalidEmailTest = runCli([
  'engage-setting', 'channel', 'test-send', '--project-id', '1', '--channel-id', 'email-1',
  '--push-id', sendOptions.pushId, '--content-list', '[Private test content',
]);
assert.equal(invalidEmailTest.status, 1);
assert.equal(invalidEmailTest.stdout, '');
assert.equal(JSON.parse(invalidEmailTest.stderr).error.type, 'validation');
assert.doesNotMatch(invalidEmailTest.stdout + invalidEmailTest.stderr, /Private test content|recipient@example\.com/);
for (const [command, action, opts, input] of [
  [clientChannelTestStart, 'start', { projectId: 1, channelId: 'client-1', deviceId: 'device-1' },
    { project_id: 1, channel_id: 'client-1', device_id: 'device-1', content_list: [] }],
  [clientChannelTestStatus, 'status', { projectId: 1, taskId: 'debug-1' },
    { project_id: 1, task_id: 'debug-1' }],
  [clientChannelTestEnd, 'end', { projectId: 1, taskId: 'debug-1' },
    { project_id: 1, task_id: 'debug-1' }],
]) {
  const dryRun = await captureCapabilityDryRun(command, opts);
  assert.equal(dryRun.url,
    `${HOST}/api/cli/engage/v1/capabilities/engage-setting.client_channel_test.${action}/dry-run`);
  assert.deepEqual(dryRun.body, { input });
}

const previousFetch = globalThis.fetch;
let clientTestPollCount = 0;
globalThis.fetch = async (url) => {
  const action = String(url).includes('.start/') ? 'start' : 'status';
  const data = action === 'start' ? { task_id: 'debug-1' }
    : (++clientTestPollCount === 1
      ? { step: 'pull', status: 'loading' }
      : { step: 'debug_result', status: 'success' });
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const result = unwrapOutputData(await clientChannelTestStart.execute(makeCtx({
    projectId: 1,
    channelId: 'client-1',
    deviceId: 'device-1',
    wait: true,
    timeoutSeconds: 3,
    pollIntervalSeconds: 1,
  })));
  assert.equal(result.task_id, 'debug-1');
  assert.equal(result.result.step, 'debug_result');
  assert.equal(result.result.status, 'success');
  assert.equal(result.wait_timed_out, false);
  assert.equal(clientTestPollCount, 2);
} finally {
  globalThis.fetch = previousFetch;
}

const inAppTestContent = [{ key: 'inAppMessage', type: 'STRING', value: '{"layout":"modal"}' }];
const inAppChannelTest = await captureCapabilityDryRun(channelTestSend, {
  projectId: 1, channelId: 'channel-1', deviceId: 'debug-device', contentList: inAppTestContent,
});
assert.equal(inAppChannelTest.url, `${HOST}/api/cli/engage/v1/capabilities/engage-setting.channel.test-send/dry-run`);
assert.deepEqual(inAppChannelTest.body.input, {
  project_id: 1, channel_id: 'channel-1', device_id: 'debug-device', content_list: inAppTestContent, mock_push: false,
});
const legacyChannelTest = await captureCapabilityDryRun(channelTestSend, {
  projectId: 1, channelId: 'channel-2', pushId: 'test-user', contentList: [{ key: 'title', value: 'Hello' }],
});
assert.equal(legacyChannelTest.body.input.push_id, 'test-user');
assert.equal('device_id' in legacyChannelTest.body.input, false);

const approverAddDryRun = await captureCapabilityDryRun(approvalApproverAdd, {
  projectId: 1,
  approvers: ['ou_1', 'ou_2'],
});
assert.equal(
  approverAddDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.approval-approver.add/dry-run`,
);
assert.deepEqual(approverAddDryRun.body, {
  input: { project_id: 1, approvers: ['ou_1', 'ou_2'] },
});

const removedSettingCommand = runCli(['engage', '+channel_list', '--help']);
assert.notEqual(removedSettingCommand.status, 0, 'legacy +channel_list must no longer be registered');

const opLogDryRun = await captureCapabilityDryRun(operationLogQuery, {
  projectId: 1,
  flowId: 'flow_id_123',
});
assert.equal(
  opLogDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-flow.operation-log.query/dry-run`,
);
assert.deepEqual(opLogDryRun.body, {
  input: { project_id: 1, flow_id: 'flow_id_123' },
});

const testRunDryRun = await captureCapabilityDryRun(testRun, {
  flowUuid: 'flow_uuid_123',
});
assert.equal(
  testRunDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-flow.test.run/dry-run`,
);
assert.deepEqual(testRunDryRun.body, {
  input: { flow_uuid: 'flow_uuid_123' },
});

const flowUpdateRemarkDryRun = await captureCapabilityDryRun(flowUpdateRemark, {
  projectId: 1,
  flowUuid: 'flow_uuid_123',
  flowVersionDesc: 'new remark',
});

const flowListDryRun = await captureCapabilityDryRun(flowList, { projectId: 1 });
assert.equal(
  flowListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-flow.flow.list/dry-run`,
);
assert.deepEqual(flowListDryRun.body, { input: { project_id: 1 } });

const flowDeleteDryRun = await captureCapabilityDryRun(flowDelete, {
  projectId: 1,
  flowUuidList: ['flow_uuid_123'],
});
assert.equal(
  flowDeleteDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-flow.flow.delete/dry-run`,
);
assert.deepEqual(flowDeleteDryRun.body, {
  input: { project_id: 1, flow_uuid_list: ['flow_uuid_123'] },
});
assert.equal(
  flowUpdateRemarkDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-flow.version.update-remark/dry-run`,
);
assert.deepEqual(flowUpdateRemarkDryRun.body, {
  input: { project_id: 1, flow_uuid: 'flow_uuid_123', flow_version_desc: 'new remark' },
});

const taskLogDryRun = await captureCapabilityDryRun(taskOperationLogQuery, {
  projectId: 1,
  taskId: 'task-1',
});
assert.equal(
  taskLogDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.operation-log.query/dry-run`,
);
assert.deepEqual(taskLogDryRun.body, {
  input: { project_id: 1, task_id: 'task-1' },
});

const taskListDryRun = await captureCapabilityDryRun(taskList, {
  projectId: 1,
  req: { pageNum: 1, pageSize: 20 },
});
assert.equal(
  taskListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.task.list/dry-run`,
);
assert.deepEqual(taskListDryRun.body, {
  input: { project_id: 1, req: { pageNum: 1, pageSize: 20 } },
});

const taskManageDryRun = await captureCapabilityDryRun(taskManage, {
  projectId: 1,
  taskId: 'task-1',
  action: 'pause',
  reason: 'maintenance',
});
assert.equal(
  taskManageDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.task.manage/dry-run`,
);
assert.deepEqual(taskManageDryRun.body, {
  input: { project_id: 1, task_id: 'task-1', action: 'pause', reason: 'maintenance' },
});

const migratedTaskHelp = runCli(['engage-task', 'task', 'list', '--help']);
assert.equal(migratedTaskHelp.status, 0, migratedTaskHelp.stderr || migratedTaskHelp.stdout);
assert.match(migratedTaskHelp.stdout, /--req <value>/);

const removedTaskCommand = runCli(['engage', '+task_list', '--help']);
assert.notEqual(removedTaskCommand.status, 0, 'legacy +task_list must no longer be registered');

const help = runCli(['engage-setting', 'channel-touch-limits', 'list', '--help']);
assert.equal(help.status, 0, help.stderr || help.stdout);
assert.match(help.stdout, /-p, --project-id <value>/);

const badChannelTestSendContent = runCli([
  '--dry-run',
  'engage-setting',
  'channel',
  'test-send',
  '--project-id',
  '1',
  '--channel-id',
  'channel-1',
  '--push-id',
  'recipient-1',
  '--content-list',
  '[{"pushLanguageCode":"default","content":"[]"}]',
]);
assert.notEqual(badChannelTestSendContent.status, 0);
const badChannelTestSendContentError = JSON.parse(badChannelTestSendContent.stderr);
assert.equal(badChannelTestSendContentError.error.type, 'validation');
assert.match(badChannelTestSendContentError.error.message, /expects direct key\/value entries/);
assert.match(badChannelTestSendContentError.error.hint, /\{"key":"obj","value":"\[\]"\}/);

const emptyCommonMetricDefinition = runCli([
  '--dry-run',
  'engage-setting',
  'common-metric',
  'update',
  '--project-id',
  '1',
  '--metric-type',
  '1',
  '--metric-name',
  'm1',
  '--metric-definition',
  '{}',
  '--metric-window-num',
  '1',
  '--metric-window-time-unit',
  'day',
  '--display-name',
  'M1',
]);
assert.notEqual(emptyCommonMetricDefinition.status, 0);
const emptyCommonMetricDefinitionError = JSON.parse(emptyCommonMetricDefinition.stderr);
assert.equal(emptyCommonMetricDefinitionError.error.type, 'validation');
assert.match(emptyCommonMetricDefinitionError.error.message, /--metric-definition.type must be event or formula/);

const invalidCommonMetricDefinition = runCli([
  '--dry-run',
  'engage-setting',
  'common-metric',
  'create',
  '--project-id',
  '1',
  '--metric-type',
  '1',
  '--metric-name',
  'm1',
  '--metric-definition',
  'event',
  '--metric-window-num',
  '1',
  '--metric-window-time-unit',
  'day',
  '--display-name',
  'M1',
]);
assert.notEqual(invalidCommonMetricDefinition.status, 0);
const invalidCommonMetricDefinitionError = JSON.parse(invalidCommonMetricDefinition.stderr);
assert.equal(invalidCommonMetricDefinitionError.error.type, 'validation');
assert.match(invalidCommonMetricDefinitionError.error.message, /Invalid JSON for --metric-definition/);

const invalidCommonMetricWindowUnit = runCli([
  '--dry-run',
  'engage-setting',
  'common-metric',
  'create',
  '--project-id',
  '1',
  '--metric-type',
  '1',
  '--metric-name',
  'm1',
  '--metric-definition',
  '{"type":"event","event":"purchase","aggregation":"total_count"}',
  '--metric-window-num',
  '1',
  '--metric-window-time-unit',
  'DAY',
  '--display-name',
  'M1',
]);
assert.notEqual(invalidCommonMetricWindowUnit.status, 0);
const invalidCommonMetricWindowUnitError = JSON.parse(invalidCommonMetricWindowUnit.stderr);
assert.equal(invalidCommonMetricWindowUnitError.error.type, 'validation');
assert.match(invalidCommonMetricWindowUnitError.error.message, /minute, hour, day/);

const metricOpts = {
  projectId: 1, metricType: 1, metricName: 'calendar_metric',
  metricDefinition: '{"type":"event","event":"purchase","aggregation":"total_count"}',
  metricWindowNum: 1, metricWindowTimeUnit: 'day', displayName: 'Calendar metric',
};
const naturalCycles = [
  ['day', { start_time: '00:00' }],
  ['day', { start_time: '06:30' }],
  ['week', { start_day: 1, start_time: '00:00' }],
  ['week', { start_day: 3, start_time: '06:30' }],
  ['month', { start_day: 1 }],
  ['month', { start_day: 28, start_time: '00:00' }],
];
for (const cmd of [commonMetricCreate, commonMetricUpdate]) {
  for (const [unit, cycle] of naturalCycles) {
    const opts = { ...metricOpts, metricWindowTimeUnit: unit, timeCycleDef: JSON.stringify(cycle) };
    cmd.validate(makeCtx(opts));
    const captured = await captureCapabilityDryRun(cmd, opts);
    assert.equal(captured.body.input.metric_window_time_unit, unit);
    assert.deepEqual(captured.body.input.time_cycle_def, cycle);
    assert.equal('timeCycleDef' in captured.body.input, false);
    assert.match(captured.url, new RegExp(`common-metric\\.${cmd.command}/dry-run$`));
  }
}
for (const cmd of [commonMetricCreate, commonMetricUpdate]) {
  const rolling = await captureCapabilityDryRun(cmd, metricOpts);
  assert.equal('time_cycle_def' in rolling.body.input, false);
}
const clearCycle = { ...metricOpts, timeCycleDef: 'null' };
commonMetricUpdate.validate(makeCtx(clearCycle));
assert.equal((await captureCapabilityDryRun(commonMetricUpdate, clearCycle)).body.input.time_cycle_def, null);
// An omitted update definition is resolved against the existing metric on the server.
commonMetricUpdate.validate(makeCtx({ ...metricOpts, metricWindowTimeUnit: 'week' }));
const preservedCycle = await captureCapabilityDryRun(commonMetricUpdate, { ...metricOpts, metricWindowTimeUnit: 'week' });
assert.equal('time_cycle_def' in preservedCycle.body.input, false);
const formulaOpts = { ...metricOpts, metricWindowTimeUnit: 'month', timeCycleDef: '{"start_day":15}',
  metricDefinition: JSON.stringify({ type: 'formula', expression: 'purchases/refunds', dependencies: [
    { type: 'event', key: 'purchases', event: 'purchase', aggregation: 'total_count' },
    { type: 'event', key: 'refunds', event: 'refund', aggregation: 'total_count' },
  ] }) };
commonMetricCreate.validate(makeCtx(formulaOpts));
assert.deepEqual((await captureCapabilityDryRun(commonMetricCreate, formulaOpts)).body.input.time_cycle_def, { start_day: 15 });

const invalidCycles = [
  ['create', 'week', undefined, 1], ['create', 'month', undefined, 1],
  ['update', 'week', 'null', 1], ['create', 'minute', '{"start_time":"00:00"}', 1],
  ['create', 'day', '{}', 1], ['create', 'day', '[]', 1],
  ['create', 'day', '{"startTime":"00:00"}', 1],
  ['create', 'day', '{"start_time":"24:00"}', 1],
  ['create', 'day', '{"start_time":"6:30"}', 1],
  ['create', 'day', '{"start_time":"00:00","start_day":1}', 1],
  ['create', 'day', '{"start_time":"00:00"}', 2],
  ['create', 'week', '{"start_day":8,"start_time":"00:00"}', 1],
  ['create', 'week', '{"start_day":1.5,"start_time":"00:00"}', 1],
  ['create', 'week', '{"start_day":"1","start_time":"00:00"}', 1],
  ['create', 'month', '{"start_day":29}', 1],
  ['create', 'month', '{"start_day":1,"start_time":"06:30"}', 1],
  ['create', 'day', undefined, 0], ['create', 'day', undefined, 1.5],
];
for (const [action, unit, cycle, num] of invalidCycles) {
  const args = ['--dry-run', 'engage-setting', 'common-metric', action,
    '--project-id', '1', '--metric-type', '1', '--metric-name', 'm1',
    '--metric-definition', metricOpts.metricDefinition, '--metric-window-num', String(num),
    '--metric-window-time-unit', unit, '--display-name', 'M1'];
  if (cycle !== undefined) args.push('--time-cycle-def', cycle);
  const result = runCli(args);
  assert.notEqual(result.status, 0, `${action}/${unit}/${cycle}/${num}`);
  assert.equal(JSON.parse(result.stderr).error.type, 'validation', result.stderr);
}

const invalidCommonMetricType = runCli([
  '--dry-run',
  'engage-setting',
  'common-metric',
  'create',
  '--project-id',
  '1',
  '--metric-type',
  '2',
  '--metric-name',
  'm1',
  '--metric-definition',
  '{"type":"event","event":"purchase","aggregation":"total_count"}',
  '--metric-window-num',
  '1',
  '--metric-window-time-unit',
  'day',
  '--display-name',
  'M1',
]);
assert.notEqual(invalidCommonMetricType.status, 0);
const invalidCommonMetricTypeError = JSON.parse(invalidCommonMetricType.stderr);
assert.equal(invalidCommonMetricTypeError.error.type, 'validation');
assert.match(invalidCommonMetricTypeError.error.message, /--metric-type must be 1/);

const configTableMissingUploadHint = capabilityGatewayHint(new CapabilityGatewayError(
  'No data to save, please upload again.',
  'UPLOAD_NOT_EXIST',
  400,
  undefined,
  { capability_id: 'engage-setting.config-table.save' },
));
assert.match(configTableMissingUploadHint, /config-table upload first/);
assert.match(configTableMissingUploadHint, /same --project-id and --request-id/);

const clientParamUpdateWithoutDesc = await captureCapabilityDryRun(clientParamUpdate, {
  projectId: 1,
  columnName: 'client_level',
});
assert.equal(clientParamUpdateWithoutDesc.body.input.column_desc, undefined);
assert.equal(clientParamUpdateWithoutDesc.body.input.column_type, undefined);
assert.equal(
  clientParamUpdateWithoutDesc.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.client-param.update/dry-run`,
);

const clientParamCreateDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-setting/client-param/create.ts')).clientParamCreate,
  { projectId: 1, columnName: 'client_level', columnType: 'varchar', columnDesc: 'Level' },
);
assert.equal(
  clientParamCreateDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.client-param.create/dry-run`,
);
assert.deepEqual(clientParamCreateDryRun.body, {
  input: {
    project_id: 1,
    column_name: 'client_level',
    column_type: 'varchar',
    column_desc: 'Level',
  },
});

const versionHelp = runCli(['engage-flow', 'version', 'list', '--help']);
assert.equal(versionHelp.status, 0, versionHelp.stderr || versionHelp.stdout);
assert.match(versionHelp.stdout, /-p, --project-id <value>/);
assert.match(versionHelp.stdout, /--flow-id <value>/);

const flowUpdateRemarkHelp = runCli(['engage-flow', 'flow', 'update-remark', '--help']);
assert.equal(flowUpdateRemarkHelp.status, 0, flowUpdateRemarkHelp.stderr || flowUpdateRemarkHelp.stdout);
assert.match(flowUpdateRemarkHelp.stdout, /-p, --project-id <value>/);
assert.match(flowUpdateRemarkHelp.stdout, /--flow-uuid <value>/);
assert.match(flowUpdateRemarkHelp.stdout, /--flow-version-desc <value>/);

const flowHelp = runCli(['engage-flow', '--help']);
assert.equal(flowHelp.status, 0, flowHelp.stderr || flowHelp.stdout);
assert.match(flowHelp.stdout, /version/);
assert.match(flowHelp.stdout, /operation-log/);
assert.doesNotMatch(flowHelp.stdout, /\btest\b/);

const opLogHelp = runCli(['engage-flow', 'operation-log', 'query', '--help']);
assert.equal(opLogHelp.status, 0, opLogHelp.stderr || opLogHelp.stdout);
assert.match(opLogHelp.stdout, /--flow-id <value>/);
assert.doesNotMatch(opLogHelp.stdout, /--flow-uuid <value>/);

const testRunHelp = runCli(['engage-flow', 'test', 'run', '--help']);
assert.notEqual(testRunHelp.status, 0, 'engage-flow test run temporarily disabled');

const taskLogHelp = runCli(['engage-task', 'operation-log', 'query', '--help']);
assert.equal(taskLogHelp.status, 0, taskLogHelp.stderr || taskLogHelp.stdout);
assert.match(taskLogHelp.stdout, /--task-id <value>/);

const segmentDryRun = await captureCapabilityDryRun(segmentListQuery, {
  projectId: 1,
  taskId: 'task-1',
});
assert.equal(
  segmentDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.segment-list.query/dry-run`,
);
assert.deepEqual(segmentDryRun.body, {
  input: { project_id: 1, task_id: 'task-1' },
});

const taskDeleteDryRun = await captureCapabilityDryRun(taskDelete, {
  projectId: 1,
  taskId: 'task-1',
});
assert.equal(
  taskDeleteDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.task.delete/dry-run`,
);

const legacyApproveDryRun = await captureCapabilityDryRun(taskManage, {
  projectId: 11, taskId: '9313', action: 'approve',
});
assert.deepEqual(legacyApproveDryRun.body.input, { project_id: 11, task_id: '9313', action: 'approve' });
const confirmedApproveDryRun = await captureCapabilityDryRun(taskManage, {
  projectId: 11, taskId: '9313', action: 'approve', confirmEndOnApproval: true,
});
assert.deepEqual(confirmedApproveDryRun.body.input, {
  project_id: 11, task_id: '9313', action: 'approve', confirm_end_on_approval: true,
});

const taskSubmitApprovalDryRun = await captureCapabilityDryRun(taskSubmitApproval, {
  projectId: 1,
  taskId: 'task-1',
});
assert.equal(
  taskSubmitApprovalDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.task.submit-approval/dry-run`,
);
assert.deepEqual(taskSubmitApprovalDryRun.body, {
  input: { project_id: 1, task_id: 'task-1' },
});
assert.throws(
  () => taskSubmitApproval.validate(makeCtx({ projectId: 1 })),
  /Exactly one of --task-id or --request is required/,
);
assert.throws(
  () => taskSubmitApproval.validate(makeCtx({
    projectId: 1,
    taskId: 'task-1',
    request: { taskName: 'legacy' },
  })),
  /Exactly one of --task-id or --request is required/,
);

const groupListDryRun = await captureCapabilityDryRun(groupList, {
  projectId: 1,
});
assert.equal(
  groupListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-task.group.list/dry-run`,
);

const taskHelp = runCli(['engage-task', '--help']);
assert.equal(taskHelp.status, 0, taskHelp.stderr || taskHelp.stdout);
assert.match(taskHelp.stdout, /segment-list/);
assert.match(taskHelp.stdout, /task/);
assert.match(taskHelp.stdout, /group/);
assert.match(taskHelp.stdout, /metric/);
assert.match(taskHelp.stdout, /channel-ref/);
assert.match(taskHelp.stdout, /race/);

const enabledHelps = [
  ['engage-task', 'group', 'delete', '--help'],
  ['engage-task', 'segment-list', 'set-visibility', '--help'],
  ['engage-task', 'race', 'release', '--help'],
  ['engage-task', 'task', 'submit-approval', '--help'],
];
for (const args of enabledHelps) {
  const enabled = runCli(args);
  assert.equal(enabled.status, 0, `expected enabled: ${args.join(' ')} -> ${enabled.stderr || enabled.stdout}`);
}
const approvalSubmitHelp = runCli(['engage-activity', 'approval', 'submit', '--help']);
assert.equal(approvalSubmitHelp.status, 0,
  `expected enabled: engage-activity approval submit --help -> ${approvalSubmitHelp.stderr || approvalSubmitHelp.stdout}`);

const validActivityContent = [{
  contentList: [{ pushLanguageCode: 'default', content: '[]' }],
}];
const activityDraft = {
  activityId: 'activity-1',
  triggerType: 0,
  triggerTime: '2026-07-30 10:00',
  triggerTimeStrategy: 'fixed_time_zone',
  tzOffset: 8,
  expConfig: { enableExp: false },
  groupContentList: validActivityContent,
};
for (const payload of [activityDraft, { ...activityDraft, groupId: 0 }, { ...activityDraft, groupId: 123 }]) {
  const opts = { projectId: 1, payload };
  assert.doesNotThrow(() => activityTaskCreate.validate(makeCtx(opts)));
  const preview = await captureCapabilityDryRun(activityTaskCreate, opts);
  assert.deepEqual(preview.body.input.payload, payload);
}
const smsLanguage = { pushLanguageCode: 'default', content: JSON.stringify({ text: ' Hello ' }) };
const smsChannel = { channelType: 8, channelId: savedSms.channel_id, groupContentList: [{ contentList: [smsLanguage] }] };
const recallDraft = { baseInfo: { taskName: 'US recall' }, channelConfig: smsChannel };
const smsTask = await captureCapabilityDryRun(taskSave, { projectId: 3, req: recallDraft });
assert.deepEqual(smsTask.body.input.req, recallDraft);
const smsActivity = { projectId: 1, payload: { ...activityDraft, ...smsChannel } };
activityTaskCreate.validate(makeCtx(smsActivity));
assert.deepEqual((await captureCapabilityDryRun(activityTaskCreate, smsActivity)).body.input.payload, smsActivity.payload);
const nodeConfig = JSON.stringify({ channelId: 'sms', channelType: 8, contentList: [smsLanguage] });
const smsNode = await captureCapabilityDryRun(nodeConfigValidate, {
  projectId: 1, nodeType: 'sms_push', config: nodeConfig, operationMode: 'save_flow',
});
assert.equal(smsNode.body.input.config, nodeConfig);
assert.equal(smsNode.body.input.node_type, 'sms_push');
const legacyActivityCreate = await captureCapabilityRequest(
  () => activityTaskCreate.execute(makeCtx({ projectId: 1, payload: activityDraft })),
  { ok: true, data: { task_id: 'activity-task-1' } },
);
assert.equal(legacyActivityCreate.url, `${HOST}/api/cli/engage/v1/capabilities/engage-activity.task.create/execute`);
assert.deepEqual(legacyActivityCreate.body.input, { project_id: 1, payload: activityDraft });
assert.throws(
  () => activityTaskCreate.validate(makeCtx({
    payload: {
      triggerType: 3,
      triggerTimeStrategy: 'fixed_time_zone',
      tzOffset: 8,
      expConfig: { enableExp: true, expType: 2 },
      groupContentList: [validActivityContent[0], validActivityContent[0]],
    },
  })),
  (error) => error.code === 'ACTIVITY_TRIGGER_TYPE_UNSUPPORTED',
);
assert.throws(
  () => activityTaskCreate.validate(makeCtx({
    payload: {
      triggerType: 0,
      triggerTime: '2026-07-30 10:00',
      triggerTimeStrategy: 'fixed_time_zone',
      tzOffset: 8,
      expConfig: { enableExp: true, expType: 2 },
      groupContentList: validActivityContent,
    },
  })),
  (error) => error.code === 'ACTIVITY_EXPERIMENT_UNSUPPORTED',
);
assert.throws(
  () => activityTopicCreate.validate(makeCtx({
    payload: {
      triggerType: 0,
      triggerTime: '2026-07-30 10:00',
      tasks: [{
        taskName: 'task-1',
        clusterKey: 'cluster-1',
        groupContentList: validActivityContent,
      }],
    },
  })),
  (error) => error.code === 'TOPIC_TASK_OVERRIDE_UNSUPPORTED',
);

const settingHelp = runCli(['engage-setting', '--help']);
assert.equal(settingHelp.status, 0, settingHelp.stderr || settingHelp.stdout);
assert.match(settingHelp.stdout, /channel-touch-limits/);

// ---- 38 engage-setting capabilities: registration + help coverage ----
const engageSettingCommands = (await import('../../src/commands/te-engage/engage-setting/index.ts')).default;
const settingCapabilityIds = engageSettingCommands
  .map((cmd) => cmd.capabilityId)
  .filter((id) => typeof id === 'string' && id.startsWith('engage-setting.'));
const expectedSettingCapabilityIds = [
  'engage-setting.channel.update-config',
  'engage-setting.channel.test-send',
  'engage-setting.client_channel_test.start',
  'engage-setting.client_channel_test.status',
  'engage-setting.client_channel_test.end',
  'engage-setting.channel.list',
  'engage-setting.channel.get',
  'engage-setting.channel.create',
  'engage-setting.channel.update-status',
  'engage-setting.channel.delete',
  'engage-setting.channel-touch-limits.list',
  'engage-setting.channel-touch-limits.batch-update',
  'engage-setting.channel-touch-limits.toggle',
  'engage-setting.channel-touch-limits.save',
  'engage-setting.approval-approver.delete',
  'engage-setting.approval-approver.add',
  'engage-setting.approval-approver.list',
  'engage-setting.whitelist.list',
  'engage-setting.whitelist.add',
  'engage-setting.whitelist.update',
  'engage-setting.whitelist.delete',
  'engage-setting.whitelist.verify',
  'engage-setting.push-language.get',
  'engage-setting.push-language.set',
  'engage-setting.client-param.create',
  'engage-setting.client-param.update',
  'engage-setting.client-param.delete',
  'engage-setting.client-param.list',
  'engage-setting.config-table.upload',
  'engage-setting.config-table.save',
  'engage-setting.config-table.list',
  'engage-setting.config-table.query-data',
  'engage-setting.config-table.update-data',
  'engage-setting.config-table.delete',
  'engage-setting.preset-event.list',
  'engage-setting.preset-event.update',
  'engage-setting.common-metric.list',
  'engage-setting.common-metric.get',
  'engage-setting.common-metric.create',
  'engage-setting.common-metric.update',
  'engage-setting.common-metric.delete',
];
assert.equal(expectedSettingCapabilityIds.length, 41, 'expected 41 engage-setting capabilities');
const missingCapabilityIds = expectedSettingCapabilityIds.filter(
  (id) => !settingCapabilityIds.includes(id),
);
assert.equal(missingCapabilityIds.length, 0,
  `missing engage-setting capabilities: ${missingCapabilityIds.join(', ')}`);
assert.equal(settingCapabilityIds.length, 41,
  `expected exactly 41 engage-setting capabilities, got ${settingCapabilityIds.length}`);

// Each new command must surface in `engage-setting` help: resource in the top-level help,
// and each action under its resource subcommand help.
const settingHelpText = settingHelp.stdout;
const resourcesByCommand = new Map();
for (const cmd of engageSettingCommands) {
  if (!cmd.capabilityId || !cmd.capabilityId.startsWith('engage-setting.') || !cmd.resource) {
    continue;
  }
  if (!resourcesByCommand.has(cmd.resource)) {
    resourcesByCommand.set(cmd.resource, []);
  }
  resourcesByCommand.get(cmd.resource).push(cmd.command);
}
for (const resource of resourcesByCommand.keys()) {
  assert.ok(settingHelpText.includes(resource),
    `engage-setting --help missing resource: ${resource}`);
  const resourceHelp = runCli(['engage-setting', resource, '--help']);
  assert.equal(resourceHelp.status, 0,
    `engage-setting ${resource} --help -> ${resourceHelp.stderr || resourceHelp.stdout}`);
  for (const command of resourcesByCommand.get(resource)) {
    assert.ok(resourceHelp.stdout.includes(command),
      `engage-setting ${resource} --help missing command: ${command}`);
  }
}

// Sample a handful of new command --help screens to confirm flags render.
const settingFlagHelps = [
  ['engage-setting', 'whitelist', 'verify', '--help'],
  ['engage-setting', 'push-language', 'set', '--help'],
  ['engage-setting', 'client-param', 'create', '--help'],
  ['engage-setting', 'client-param', 'update', '--help'],
  ['engage-setting', 'config-table', 'upload', '--help'],
  ['engage-setting', 'preset-event', 'update', '--help'],
  ['engage-setting', 'common-metric', 'create', '--help'],
  ['engage-setting', 'common-metric', 'update', '--help'],
  ['engage-setting', 'approval-approver', 'delete', '--help'],
];
for (const args of settingFlagHelps) {
  const result = runCli(args);
  assert.equal(result.status, 0, `${args.join(' ')} -> ${result.stderr || result.stdout}`);
}

// Dry-run routing for a couple of new setting capabilities.
const whitelistVerifyDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-setting/whitelist/verify.ts')).whitelistVerify,
  { projectId: 1, propCode: '#account_id', columnType: 'string', whitelistPropList: '["v1"]' },
);
assert.equal(
  whitelistVerifyDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.whitelist.verify/dry-run`,
);
assert.deepEqual(whitelistVerifyDryRun.body, {
  input: {
    project_id: 1,
    prop_code: '#account_id',
    column_type: 'string',
    whitelist_prop_list: ['v1'],
  },
});

const pushLanguageGetDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-setting/push-language/get.ts')).pushLanguageGet,
  { projectId: 1 },
);
assert.equal(
  pushLanguageGetDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-setting.push-language.get/dry-run`,
);
assert.deepEqual(pushLanguageGetDryRun.body, { input: { project_id: 1 } });

// ---- 42 engage-scene (场景管理/配置中心) L2 capabilities: registration + help coverage ----
const engageSceneCommands = (await import('../../src/commands/te-engage/engage-scene/index.ts')).default;
const sceneCapabilityIds = engageSceneCommands
  .map((cmd) => cmd.capabilityId)
  .filter((id) => typeof id === 'string' && id.startsWith('engage-scene.'));
const expectedSceneCapabilityIds = [
  'engage-scene.config-item.list',
  'engage-scene.config-item.get',
  'engage-scene.config-item.create',
  'engage-scene.config-item.update',
  'engage-scene.config-item.delete',
  'engage-scene.config-param.list',
  'engage-scene.config-param.batch-add',
  'engage-scene.config-param.update',
  'engage-scene.config-param.batch-delete',
  'engage-scene.config-group.list',
  'engage-scene.config-group.batch-add',
  'engage-scene.config-group.update',
  'engage-scene.config-group.batch-delete',
  'engage-scene.preset-metric.get',
  'engage-scene.preset-metric.set',
  'engage-scene.config-metric.list',
  'engage-scene.config-metric.get',
  'engage-scene.config-metric.batch-add',
  'engage-scene.config-metric.update-rule',
  'engage-scene.config-metric.batch-delete',
  'engage-scene.config-channel.list',
  'engage-scene.config-channel.get',
  'engage-scene.config-channel.create',
  'engage-scene.config-channel.update',
  'engage-scene.config-channel.update-status',
  'engage-scene.config-channel.delete',
  'engage-scene.config-channel.query-log',
  'engage-scene.strategy.create',
  'engage-scene.strategy.get',
  'engage-scene.strategy.list',
  'engage-scene.strategy.manage',
  'engage-scene.strategy.update',
  'engage-scene.strategy.log',
  'engage-scene.strategy.predict',
  'engage-scene.strategy.batch-copy',
  'engage-scene.template.list',
  'engage-scene.template.copy',
  'engage-scene.template.get',
  'engage-scene.template.create',
  'engage-scene.template.update',
  'engage-scene.template.update-status',
  'engage-scene.template.delete',
];
assert.equal(expectedSceneCapabilityIds.length, 42, 'expected 42 engage-scene L2 capabilities');
const missingSceneCapabilityIds = expectedSceneCapabilityIds.filter(
  (id) => !sceneCapabilityIds.includes(id),
);
assert.equal(missingSceneCapabilityIds.length, 0,
  `missing engage-scene capabilities: ${missingSceneCapabilityIds.join(', ')}`);
assert.equal(sceneCapabilityIds.length, 42,
  `expected exactly 42 engage-scene L2 capabilities, got ${sceneCapabilityIds.length}`);

const sceneHelp = runCli(['engage-scene', '--help']);
assert.equal(sceneHelp.status, 0, sceneHelp.stderr || sceneHelp.stdout);
const sceneHelpText = sceneHelp.stdout;
const sceneResourcesByCommand = new Map();
for (const cmd of engageSceneCommands) {
  if (!cmd.capabilityId || !cmd.capabilityId.startsWith('engage-scene.') || !cmd.resource) {
    continue;
  }
  if (!sceneResourcesByCommand.has(cmd.resource)) {
    sceneResourcesByCommand.set(cmd.resource, []);
  }
  sceneResourcesByCommand.get(cmd.resource).push(cmd.command);
}
for (const resource of sceneResourcesByCommand.keys()) {
  assert.ok(sceneHelpText.includes(resource),
    `engage-scene --help missing resource: ${resource}`);
  const resourceHelp = runCli(['engage-scene', resource, '--help']);
  assert.equal(resourceHelp.status, 0,
    `engage-scene ${resource} --help -> ${resourceHelp.stderr || resourceHelp.stdout}`);
  for (const command of sceneResourcesByCommand.get(resource)) {
    assert.ok(resourceHelp.stdout.includes(command),
      `engage-scene ${resource} --help missing command: ${command}`);
  }
}

// Dry-run routing for a few engage-scene capabilities.
const configParamListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-scene/config-param/list.ts')).configParamList,
  { projectId: 1, configId: 'cfg-1' },
);
assert.equal(
  configParamListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-scene.config-param.list/dry-run`,
);
assert.deepEqual(configParamListDryRun.body, {
  input: { project_id: 1, config_id: 'cfg-1' },
});

const strategyLogDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-scene/strategy/log.ts')).strategyLog,
  { projectId: 1, strategyUuid: 'uuid-1' },
);
assert.equal(
  strategyLogDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-scene.strategy.log/dry-run`,
);
assert.deepEqual(strategyLogDryRun.body, {
  input: { project_id: 1, strategy_uuid: 'uuid-1' },
});

const templateListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-scene/template/list.ts')).templateList,
  { projectId: 1, configId: 'cfg-1' },
);
assert.equal(
  templateListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-scene.template.list/dry-run`,
);
assert.deepEqual(templateListDryRun.body, {
  input: { project_id: 1, config_id: 'cfg-1' },
});

const strategyListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-scene/strategy/list.ts')).strategyList,
  { projectId: 1, configId: 'cfg-1', strategyUuidList: ['uuid-1'] },
);
assert.equal(
  strategyListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-scene.strategy.list/dry-run`,
);
assert.deepEqual(strategyListDryRun.body, {
  input: { project_id: 1, config_id: 'cfg-1', strategy_uuid_list: ['uuid-1'] },
});

const configItemDeleteDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-scene/config-item/delete.ts')).configItemDelete,
  { projectId: 1, configId: 'cfg-1', openId: 'ou-1' },
);
assert.equal(
  configItemDeleteDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-scene.config-item.delete/dry-run`,
);
assert.deepEqual(configItemDeleteDryRun.body, {
  input: { project_id: 1, config_id: 'cfg-1', open_id: 'ou-1' },
});

const removedConfigCommand = runCli(['engage', '+config_item_list', '--help']);
assert.notEqual(removedConfigCommand.status, 0,
  'legacy +config_item_list must no longer be registered');

// ---- 26 engage-activity (运营活动) capabilities: registration + help coverage ----
const engageActivityCommands = (await import('../../src/commands/te-engage/engage-activity/index.ts')).default;
const activityCapabilityIds = engageActivityCommands
  .map((cmd) => cmd.capabilityId)
  .filter((id) => typeof id === 'string' && id.startsWith('engage-activity.'));
const expectedActivityCapabilityIds = [
  'engage-activity.activity.create',
  'engage-activity.activity.update',
  'engage-activity.activity.delete',
  'engage-activity.activity.list',
  'engage-activity.activity.get',
  'engage-activity.activity.pause',
  'engage-activity.activity.end',
  'engage-activity.activity.stats',
  'engage-activity.activity.info-list',
  'engage-activity.approval.submit',
  'engage-activity.approval.approve',
  'engage-activity.approval.reject',
  'engage-activity.approval.cancel',
  'engage-activity.topic.create',
  'engage-activity.topic.update',
  'engage-activity.topic.remove-task',
  'engage-activity.topic.delete',
  'engage-activity.topic.get',
  'engage-activity.topic.copy',
  'engage-activity.activity-type.list',
  'engage-activity.activity-type.batch-add',
  'engage-activity.activity-type.update',
  'engage-activity.activity-type.batch-delete',
  'engage-activity.task.get',
  'engage-activity.task.create',
  'engage-activity.task.update',
  'engage-activity.task.copy',
];
assert.equal(expectedActivityCapabilityIds.length, 27, 'expected 27 engage-activity capabilities');
const missingActivityCapabilityIds = expectedActivityCapabilityIds.filter(
  (id) => !activityCapabilityIds.includes(id),
);
assert.equal(missingActivityCapabilityIds.length, 0,
  `missing engage-activity capabilities: ${missingActivityCapabilityIds.join(', ')}`);
assert.equal(activityCapabilityIds.length, 27,
  `expected exactly 27 engage-activity capabilities, got ${activityCapabilityIds.length}`);

const activityHelp = runCli(['engage-activity', '--help']);
assert.equal(activityHelp.status, 0, activityHelp.stderr || activityHelp.stdout);
const activityHelpText = activityHelp.stdout;
const activityResourcesByCommand = new Map();
for (const cmd of engageActivityCommands) {
  if (!cmd.capabilityId || !cmd.capabilityId.startsWith('engage-activity.') || !cmd.resource) {
    continue;
  }
  if (!activityResourcesByCommand.has(cmd.resource)) {
    activityResourcesByCommand.set(cmd.resource, []);
  }
  activityResourcesByCommand.get(cmd.resource).push(cmd.command);
}
for (const resource of activityResourcesByCommand.keys()) {
  assert.ok(activityHelpText.includes(resource),
    `engage-activity --help missing resource: ${resource}`);
  const resourceHelp = runCli(['engage-activity', resource, '--help']);
  assert.equal(resourceHelp.status, 0,
    `engage-activity ${resource} --help -> ${resourceHelp.stderr || resourceHelp.stdout}`);
  for (const command of activityResourcesByCommand.get(resource)) {
    assert.ok(resourceHelp.stdout.includes(command),
      `engage-activity ${resource} --help missing command: ${command}`);
  }
}

// Dry-run routing for a few engage-activity capabilities.
const activityListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-activity/activity/list.ts')).activityList,
  { projectId: 1, page: 1, pageSize: 20 },
);
assert.equal(
  activityListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-activity.activity.list/dry-run`,
);
assert.deepEqual(activityListDryRun.body, {
  input: { project_id: 1, page: 1, page_size: 20 },
});

const activityGetDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-activity/activity/get.ts')).activityGet,
  { projectId: 1, activityId: 'act-1' },
);
assert.equal(
  activityGetDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-activity.activity.get/dry-run`,
);
assert.deepEqual(activityGetDryRun.body, {
  input: { project_id: 1, activity_id: 'act-1' },
});

const activityTypeListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-activity/activity-type/list.ts')).activityTypeList,
  { projectId: 1 },
);
assert.equal(
  activityTypeListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-activity.activity-type.list/dry-run`,
);
assert.deepEqual(activityTypeListDryRun.body, { input: { project_id: 1 } });

const taskGetDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-activity/task/get.ts')).taskGet,
  { projectId: 1, taskId: 'task-1' },
);
assert.equal(
  taskGetDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-activity.task.get/dry-run`,
);
assert.deepEqual(taskGetDryRun.body, {
  input: { project_id: 1, task_id: 'task-1' },
});

// ---- 4 engage-workbench (工作台) capabilities: registration + help coverage ----
const engageWorkbenchCommands = (await import('../../src/commands/te-engage/engage-workbench/index.ts')).default;
const workbenchCapabilityIds = engageWorkbenchCommands
  .map((cmd) => cmd.capabilityId)
  .filter((id) => typeof id === 'string' && id.startsWith('engage-workbench.'));
const expectedWorkbenchCapabilityIds = [
  'engage-workbench.workbench.list',
  'engage-workbench.workbench.add',
  'engage-workbench.workbench.update',
  'engage-workbench.workbench.delete',
];
assert.equal(expectedWorkbenchCapabilityIds.length, 4, 'expected 4 engage-workbench capabilities');
const missingWorkbenchCapabilityIds = expectedWorkbenchCapabilityIds.filter(
  (id) => !workbenchCapabilityIds.includes(id),
);
assert.equal(missingWorkbenchCapabilityIds.length, 0,
  `missing engage-workbench capabilities: ${missingWorkbenchCapabilityIds.join(', ')}`);
assert.equal(workbenchCapabilityIds.length, 4,
  `expected exactly 4 engage-workbench capabilities, got ${workbenchCapabilityIds.length}`);

const workbenchHelp = runCli(['engage-workbench', '--help']);
assert.equal(workbenchHelp.status, 0, workbenchHelp.stderr || workbenchHelp.stdout);
const workbenchHelpText = workbenchHelp.stdout;
const workbenchResourcesByCommand = new Map();
for (const cmd of engageWorkbenchCommands) {
  if (!cmd.capabilityId || !cmd.capabilityId.startsWith('engage-workbench.') || !cmd.resource) {
    continue;
  }
  if (!workbenchResourcesByCommand.has(cmd.resource)) {
    workbenchResourcesByCommand.set(cmd.resource, []);
  }
  workbenchResourcesByCommand.get(cmd.resource).push(cmd.command);
}
for (const resource of workbenchResourcesByCommand.keys()) {
  assert.ok(workbenchHelpText.includes(resource),
    `engage-workbench --help missing resource: ${resource}`);
  const resourceHelp = runCli(['engage-workbench', resource, '--help']);
  assert.equal(resourceHelp.status, 0,
    `engage-workbench ${resource} --help -> ${resourceHelp.stderr || resourceHelp.stdout}`);
  for (const command of workbenchResourcesByCommand.get(resource)) {
    assert.ok(resourceHelp.stdout.includes(command),
      `engage-workbench ${resource} --help missing command: ${command}`);
  }
}

// Dry-run routing for engage-workbench capabilities.
const workbenchListDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-workbench/workbench/list.ts')).workbenchList,
  { projectId: 1 },
);
assert.equal(
  workbenchListDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-workbench.workbench.list/dry-run`,
);
assert.deepEqual(workbenchListDryRun.body, { input: { project_id: 1 } });

const workbenchAddDryRun = await captureCapabilityDryRun(
  (await import('../../src/commands/te-engage/engage-workbench/workbench/add.ts')).workbenchAdd,
  { projectId: 1, metricType: 5, dateType: 8, orderId: 1 },
);
assert.equal(
  workbenchAddDryRun.url,
  `${HOST}/api/cli/engage/v1/capabilities/engage-workbench.workbench.add/dry-run`,
);
assert.deepEqual(workbenchAddDryRun.body, {
  input: { project_id: 1, metric_type: 5, date_type: 8, order_id: 1 },
});

// Goal calendar fields must survive the CLI capability boundary unchanged.
let goalReq;
for (const [unit, cycle] of [
  ['day', { startTime: '06:30' }],
  ['week', { startDay: 3, startTime: '06:30' }],
  ['month', { startDay: 15 }],
]) {
  const goal = { completionIndicatorType: 0, touch_cycle_num: 1,
    touch_cycle_num_unit: unit, timeCycleDef: cycle };
  goalReq = { controlConfig: { completionIndicatorDef: { completionIndicators: [goal] } } };
  assert.doesNotThrow(() => taskSave.validate(makeCtx({ projectId: 1, req: goalReq })));
  const captured = await captureCapabilityDryRun(taskSave, { projectId: 1, req: goalReq });
  assert.equal(captured.url,
    `${HOST}/api/cli/engage/v1/capabilities/engage-task.task.save/dry-run`);
  assert.deepEqual(captured.body.input.req, goalReq);
}
// Switch the last calendar goal back to a rolling window once.
const relativeGoal = goalReq.controlConfig.completionIndicatorDef.completionIndicators[0];
delete relativeGoal.timeCycleDef;
relativeGoal.touch_cycle_num_unit = 'day';
const relative = await captureCapabilityDryRun(taskSave, { projectId: 1, req: goalReq });
assert.deepEqual(relative.body.input.req, goalReq);
assert.equal('timeCycleDef' in relative.body.input.req.controlConfig
  .completionIndicatorDef.completionIndicators[0], false);

const taskFrequencyLimits = { enableFrequencyLimits: true, ruleList: [{ ruleType: 'TASK', maxTimes: 1 }] };
for (const frequencyLimits of [taskFrequencyLimits, JSON.stringify(taskFrequencyLimits),
  { enableFrequencyLimits: false, ruleList: [] }]) {
  const req = { taskId: '0042', baseInfo: { taskDesc: 'a'.repeat(60) },
    controlConfig: { frequencyLimits } };
  assert.doesNotThrow(() => taskSave.validate(makeCtx({ projectId: 1, req })));
  assert.deepEqual((await captureCapabilityDryRun(taskSave, { projectId: 1, req })).body.input.req, req);
}
for (const [frequencyLimits, field] of [
  ['{', ''],
  [{ enableFrequencyLimits: true, ruleList: [] }, '.ruleList'],
  [{ enableFrequencyLimits: true, ruleList: [{ ruleType: 1, maxTimes: 1 }] }, '.ruleList[0].ruleType'],
  [{ enableFrequencyLimits: true, ruleList: [{ ruleType: 'TASK', maxTimes: 101 }] }, '.ruleList[0].maxTimes'],
  [JSON.stringify({ enableFrequencyLimits: true, ruleList: [{ ruleType: 'TASK', maxTimes: 0 }] }), '.ruleList[0].maxTimes'],
]) {
  assert.throws(
    () => taskSave.validate(makeCtx({ req: { controlConfig: { frequencyLimits } } })),
    (error) => error.code === 'TASK_FREQUENCY_LIMITS_INVALID'
      && error.location.field === `req.controlConfig.frequencyLimits${field}`,
  );
}
const legacyActivityReq = { baseInfo: { activityId: 'activity-1' } };
const legacyActivityOpts = { projectId: 1, req: legacyActivityReq };
assert.doesNotThrow(() => taskSave.validate(makeCtx(legacyActivityOpts)));
assert.deepEqual((await captureCapabilityDryRun(taskSave, legacyActivityOpts)).body.input.req, legacyActivityReq);

const oversizedDescriptionReq = { baseInfo: { taskDesc: 'a'.repeat(61) } };
for (const mode of [[], ['--validate'], ['--dry-run']]) {
  const result = runCli([...mode, 'engage-task', 'task', 'save', '--project-id', '1',
    '--req', JSON.stringify(oversizedDescriptionReq)]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  const error = JSON.parse(result.stderr);
  assert.equal(error.error.code, 'TASK_DESCRIPTION_TOO_LONG');
  assert.equal(error.meta.location.field, 'req.baseInfo.taskDesc');
}

const testSendHelp = runCli(['engage-setting', 'channel', 'test-send', '--help']);
assert.equal(testSendHelp.status, 0, testSendHelp.stderr);
assert.match(testSendHelp.stdout, /1\. Default test URL[^\n]*\n\s*2\. Project-configured unsubscribe URL\n\s*3\. Custom test unsubscribe URL/);
assert.match(testSendHelp.stdout, /AWS SES channels may reject --mock-push/);
assert.match(testSendHelp.stdout, /--validate to check input without sending/);
assert.equal(channelTestSend.flags.find((flag) => flag.name === 'content-list').sensitive, true);
for (const href of ['https://www.example.com', '{{unsubscribe_url}}', 'https://sender.example/unsubscribe']) {
  const contentList = [{ key: 'body', value: `<a href="${href}">Unsubscribe</a>` }];
  const opts = { projectId: 1, channelId: 'email-1', pushId: 'tester@example.com', contentList };
  const preview = await captureCapabilityDryRun(channelTestSend, opts);
  assert.match(preview.url, /\/engage-setting\.channel\.test-send\/dry-run$/);
  assert.deepEqual(preview.body.input.content_list, contentList);
}

const { nodeConfigSchema } = await import('../../src/commands/te-engage/engage-flow/node-config/schema.ts');
const nodeSchemaHelp = runCli(['engage-flow', 'node-config', 'schema', '--help']);
assert.equal(nodeSchemaHelp.status, 0, nodeSchemaHelp.stderr);
assert.match(nodeSchemaHelp.stdout, /--node-type feature_split_flow/);
assert.match(nodeSchemaHelp.stdout, /--node-type ab_split_flow/);
assert.equal(nodeConfigSchema.flags.find((flag) => flag.name === 'node-type').required, true);

for (const cmd of [
  channelList, channelGet, channelTestSend, taskBuildSaveGuide, taskSave, taskTestSend,
  activityTaskCreate, activityTaskUpdate, flowSave, nodeConfigSchema, nodeConfigValidate, nodeTestSend,
]) {
  assert.match(cmd.helpText, /SMS accepts international phone numbers.*provider coverage/, cmd.capabilityId);
  assert.match(cmd.helpText, /LMS requires a South Korean number \(\+82\) and a title/, cmd.capabilityId);
}
for (const cmd of [channelList, channelGet]) {
  assert.match(cmd.helpText, /messageType.*market.*backward compatibility.*Do not infer SMS coverage/s);
}
assert.match(emailCreateHelp.stdout, /SMS channel creation does not require market/);
assert.match(emailCreateHelp.stdout, /LMS supports South Korean numbers \(\+82\) only/);
assert.match(emailCreateHelp.stdout, /Channel setup needs neither a recipient number nor a title/);
assert.match(emailCreateHelp.stdout, /Set title in the LMS message content/);
assert.doesNotMatch(emailCreateHelp.stdout, /LMS requires a South Korean number .* and a title/);
assert.match(channelUpdateConfig.helpText, /Preserve the existing market value/);
assert.match(testSendHelp.stdout, /--mock-push.*preview without sending.*push_succeeded=false/);

{
  const originalFetch = globalThis.fetch;
  const originalStderrWrite = process.stderr.write;
  let responseData;
  let requestedPath;
  let stderr = '';
  globalThis.fetch = async (url) => {
    requestedPath = new URL(String(url)).pathname;
    return new Response(JSON.stringify({ ok: true, data: responseData, meta: { invocation_id: 'inv-1' } }));
  };
  process.stderr.write = (message) => {
    stderr += message.toString();
    return true;
  };
  const runWithData = async (command, ctx, data) => {
    responseData = data;
    return JSON.parse(await formatOutput(await command.execute(ctx), 'json'));
  };
  try {
    const ctx = makeCtx({ projectId: 1, req: { taskId: '0042' } });
    const saved = await runWithData(taskSave, ctx, { result: '0042' });
    assert.match(requestedPath, /\/engage-task\.task\.save\/execute$/);
    assert.deepEqual(saved, { ok: true, data: { result: '0042' }, meta: { invocation_id: 'inv-1', task_saved: true } });
    assert.equal(stderr, '');

    const rejection = { result: { valid: false, code: -1008, errors: ['invalid rule'] } };
    const rejected = await runWithData(taskSave, ctx, rejection);
    assert.deepEqual(rejected, { ok: true, data: rejection, meta: { invocation_id: 'inv-1', task_saved: false } });
    assert.match(stderr, /Task save was rejected/);

    const unexpected = await runWithData(taskSave, ctx, { result: { valid: true } });
    assert.equal('task_saved' in unexpected.meta, false);

    const known = { schema: { query_node_type: 'ab_split_flow', node_spec: { type: 'ab_split_flow' } } };
    const knownOutput = await runWithData(nodeConfigSchema, makeCtx({ projectId: 1, nodeType: 'ab_split_flow' }), known);
    assert.deepEqual(knownOutput.data, known);
    const unknown = { schema: { query_node_type: 'branch_flow', node_spec: null,
      warning: 'unknown nodeType, call without nodeType to get full node_types' } };
    const unknownOutput = await runWithData(nodeConfigSchema, makeCtx({ projectId: 1, nodeType: 'branch_flow' }), unknown);
    assert.equal(unknownOutput.data.schema.node_spec, null);
    assert.equal(unknownOutput.data.schema.query_node_type, 'branch_flow');
    assert.match(unknownOutput.data.schema.warning, /explicit --node-type.*feature_split_flow.*ab_split_flow/);
  } finally {
    process.stderr.write = originalStderrWrite;
    globalThis.fetch = originalFetch;
  }
}

process.stdout.write('engage capability command contract: OK\n');
