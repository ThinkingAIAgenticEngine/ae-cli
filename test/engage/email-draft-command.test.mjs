import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const host = 'https://engage-email.test';
const privateBody = '<p>Private email body</p><a href="{{unsubscribe_url}}">Unsubscribe</a>';
const items = [
  { key: 'subject', type: 'STRING', value: 'Welcome back' },
  { key: 'body', type: 'TEXT', config: '{"editor":"html","version":1}', value: privateBody },
];

const marketingSkill = new URL('../../skills/ae-engage/', import.meta.url);
const marketingGuide = readFileSync(new URL('references/marketing-email.md', marketingSkill), 'utf8');
const defaultCopy = Object.fromEntries(
  [...marketingGuide.matchAll(/^### (.+)\n[\s\S]*?```json\n([\s\S]+?)```/gm)]
    .map(([, scene, json]) => [scene, JSON.parse(json)]),
);

function renderMarketingEmail(copy) {
  return spawnSync(process.execPath, [fileURLToPath(new URL('scripts/render-marketing-email.mjs', marketingSkill))], {
    input: JSON.stringify({ language: 'zh-CN', signature: '产品团队', unsubscribeLabel: '取消订阅', ctaUrl: '', ...copy }),
    encoding: 'utf8', timeout: 5_000,
  });
}

function assertStyledDocument(html, language) {
  assert.ok(html.startsWith(`<!DOCTYPE html>\n<html lang="${language}">\n`));
  assert.match(html, /<head>[\s\S]*?<\/head>\s*<body\b/);
  assert.match(html, /<\/table>\s*<style>[\s\S]*?<\/style>\s*<\/body>\s*<\/html>\s*$/);
  assert.match(html, /<meta charset="UTF-8">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0">/);
  assert.equal(html.match(/<style\b/gi)?.length, 1);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.match(html, /\.email-card\s*\{[^}]*max-width:\s*600px;/);
  assert.match(html, /\.email-preheader\s*\{[^}]*display:\s*none\s*!important;/);
}

test('renders all six Skill scenarios with neutral copy and an inactive button when details are missing', () => {
  const headings = {
    'Welcome email': '欢迎加入！',
    'New-user onboarding': '开启你的第一步',
    'New-user benefit': '欢迎开启新人体验',
    'Win-back': '好久不见！',
    'Returning-user benefit': '好久不见，欢迎回来',
    'New-feature recommendation': '探索功能与内容',
  };
  assert.deepEqual(Object.keys(defaultCopy), Object.keys(headings));
  for (const [scene, copy] of Object.entries(defaultCopy)) {
    const result = renderMarketingEmail(copy);
    assert.equal(result.status, 0, result.stderr);
    const [subject, body] = JSON.parse(result.stdout);
    assert.equal(subject.value, copy.subject);
    assert.equal(body.type, 'TEXT');
    const config = JSON.parse(body.config);
    assert.equal(config.editor, 'html');
    assert.equal(config.version, 1);
    assert.equal(config.preheader, copy.preheader);
    assertStyledDocument(config.source, 'zh-CN');
    assertStyledDocument(body.value, 'zh-CN');
    assert.ok(config.source.includes(`<title>${copy.subject}</title>`));
    const preview = `<div data-hermes-email-preheader="true" class="email-preheader">${copy.preheader}</div>`;
    assert.ok(body.value.includes(`<body class="email-page">\n    ${preview}`));
    assert.equal(body.value.replace(`\n    ${preview}`, ''), config.source);
    assert.ok(body.value.includes(`>${headings[scene]}</h1>`));
    assert.ok(body.value.includes(`<span class="email-cta" aria-disabled="true">${copy.ctaLabel}</span>`));
    assert.equal(body.value.match(/<p class="email-paragraph">/g)?.length, copy.paragraphs.length);
    assert.match(body.value, /\.email-cta-cell\s*\{[^}]*background-color:\s*#4F46E5;/);
    assert.deepEqual([...body.value.matchAll(/href="([^"]*)"/g)].map(([, href]) => href), ['{{unsubscribe_url}}']);
    assert.equal(body.value.match(/data-hermes-email-preheader="true"/g)?.length, 1);
    assert.doesNotMatch(config.source, /data-hermes-email-preheader|\[\[[A-Z_]+\]\]|已上线|为你准备|已就绪/);
  }
});

test('renders localized brand copy and a verified CTA, and rejects unsafe URL schemes', () => {
  const copy = {
    ...defaultCopy['Welcome email'],
    subject: 'Welcome to Atlas & Co.',
    preheader: 'Set up <your first map> in Atlas & Co.',
    headline: 'Welcome to Atlas & Co.',
    paragraphs: ['Open Atlas & Co. to make your first map.', 'Import a saved route to get started.'],
    language: 'en', signature: 'Atlas & Co. team', unsubscribeLabel: 'Unsubscribe',
    ctaLabel: 'Create a map', ctaUrl: 'https://example.test/maps/new?locale=en&from=welcome', accentColor: '#E8CAFE',
  };
  const result = renderMarketingEmail(copy);
  assert.equal(result.status, 0, result.stderr);
  const [subject, body] = JSON.parse(result.stdout);
  assert.equal(subject.value, copy.subject);
  assertStyledDocument(body.value, 'en');
  assert.match(body.value, /<title>Welcome to Atlas &amp; Co\.<\/title>/);
  assert.match(body.value, /Set up &lt;your first map&gt; in Atlas &amp; Co\./);
  assert.match(body.value, /Atlas &amp; Co\. team/);
  assert.match(body.value, /\.email-cta-cell\s*\{[^}]*background-color:\s*#E8CAFE;/);
  assert.match(body.value, /\.email-cta\s*\{[^}]*color:\s*#000000;/);
  assert.match(body.value, /<a class="email-cta" href="https:\/\/example\.test\/maps\/new\?locale=en&amp;from=welcome">Create a map<\/a>/);
  assert.match(body.value, /href="\{\{unsubscribe_url\}\}"[^>]*>Unsubscribe<\/a>/);
  const invalid = renderMarketingEmail({ ...copy, ctaUrl: 'javascript:void(0)' });
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /CTA URL must be an absolute HTTP or HTTPS URL/);
});

function invoke(command, req, { args = [], responses = [] } = {}) {
  const preload = `
    import { logger } from ${JSON.stringify(new URL('../../src/core/logger.ts', import.meta.url).href)};
    const calls = [];
    const logs = [];
    const responses = ${JSON.stringify(responses)};
    logger.info = (message) => logs.push(message);
    logger.error = (message) => logs.push(message);
    process.on('exit', () => process.stderr.write('TEST_TRACE ' + JSON.stringify({ calls, logs }) + '\\n'));
    globalThis.fetch = async (url, init) => {
      const { origin, pathname } = new URL(url);
      if (pathname === '/v1/ta/cli/token/renew') return Response.json({ return_code: 0 });
      const body = JSON.parse(init.body);
      const response = responses[calls.length];
      calls.push({ origin, pathname, input: body.input, method: init.method });
      if (!response) return Response.json({ ok: false }, { status: 500 });
      return Response.json({ ok: true, ...response });
    };
  `;
  const result = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', `data:text/javascript,${encodeURIComponent(preload)}`,
    'src/index.ts', '--no-update-check', '--host', host, ...command, '-p', '7', '--req',
    typeof req === 'string' ? req : JSON.stringify(req), ...args,
  ], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, AE_CLI_TOKEN_HOST: host, AE_CLI_TOKEN: 'cli_test_token' },
  });
  assert.ifError(result.error);
  const parts = result.stderr.split('TEST_TRACE ');
  assert.equal(parts.length, 2, result.stderr);
  return { status: result.status, stdout: result.stdout, stderr: parts[0], ...JSON.parse(parts[1]) };
}

const taskCommand = ['engage-task', 'task', 'save'];
const flowCommand = ['engage-flow', 'flow', 'save'];
const taskInput = (content, channelType = 7) => ({
  taskId: 'draft-task',
  channelConfig: {
    channelType,
    groupContentList: [
      { expGroupName: 'Control', order: 1, contentList: [{ pushLanguageCode: 'default' }] },
      { expGroupName: 'Treatment', order: 2, contentList: [
        { pushLanguageCode: 'default', content: '[ { "key": "subject", "type": "STRING", "value": "Hello", "extension": 42 } ]' },
        { pushLanguageCode: 'en', content, extension: 'preserved' },
      ] },
    ],
  },
});
const contentPath = 'req.channelConfig.groupContentList[1].contentList[1].content';
const capabilityPath = (id, action = 'execute') => `/api/cli/engage/v1/capabilities/${id}/${action}`;

test('T01 forwards the original email JSON array string across prechecks and save', () => {
  const req = taskInput(JSON.stringify(items));
  for (const [flag, action] of [['--validate', 'validate'], ['--dry-run', 'dry-run'], [undefined, 'execute']]) {
    const data = { result: { valid: true } };
    const result = invoke(taskCommand, req, { args: flag ? [flag] : [], responses: [{ data }] });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, data });
    assert.deepEqual(result.calls, [{
      origin: host, method: 'POST', pathname: capabilityPath('engage-task.task.save', action),
      input: { project_id: 7, req },
    }]);
    assert.doesNotMatch(result.logs.join('\n'), /Private email body/);
    assert.match(result.logs.join('\n'), /--req=\*\*\*/);
  }
  const nonEmailReq = taskInput(items, 1);
  const result = invoke(taskCommand, nonEmailReq, { args: ['--validate'], responses: [{ data: {} }] });
  assert.deepEqual(result.calls[0].input.req, nonEmailReq);
});

test('T01 reports invalid email array syntax before dispatch and preserves the legacy save response', () => {
  const malformed = '[{"value":"Private email body"';
  for (const [flag, content] of [['--validate', malformed], ['--dry-run', malformed], ['--validate', '{}'], ['--validate', items]]) {
    const result = invoke(taskCommand, taskInput(content), { args: [flag] });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.deepEqual(result.calls, []);
    const envelope = JSON.parse(result.stderr);
    assert.equal(envelope.error.type, 'validation');
    assert.equal(envelope.error.code, 'INVALID_EMAIL_CONTENT_JSON');
    assert.ok(envelope.error.message.includes(contentPath));
    assert.match(envelope.error.hint, /JSON\.stringify/);
    assert.doesNotMatch(result.stderr + result.logs.join('\n'), /Private email body/);
  }

  const req = taskInput(malformed);
  const data = { result: { valid: false, errors: [{ path: `$.${contentPath.slice(4)}`, rule: 'invalid_json' }], code: -1008 } };
  const result = invoke(taskCommand, req, { responses: [{ data }] });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { ok: true, data, meta: { task_saved: false } });
  assert.match(result.stderr, /Task save was rejected/);
  assert.deepEqual(result.calls[0].input.req, req);
});

test('F02 forwards flow requests and Gateway results with request logging redacted', () => {
  const nodes = [{ id: 'mail', type: 'email_push', config: { contentList: items } }];
  const edges = [{ source: 'unconverted', target: 'mail', sourceBranchId: 'no' }];
  const previewReq = { operation: 'preview', draftId: 'existing-draft', expectedVersion: 1 };
  const token = 'private-confirm-token';
  for (const [req, response] of [
    [{ operation: 'build', flowUuid: 'original-flow', nodes, edges },
      { status: 'need_input', next_slot: { name: 'flowStructure' }, selected_mode: 'wizard' }],
    [{ operation: 'build', flowUuid: 'original-flow', flowName: 'Original', nodes, edges }, { status: 'ready_to_preview' }],
    [{ operation: 'build', flowName: 'New flow', nodes: [{ id: 'mail', type: 'message_push', config: { channelType: 7 } }] },
      { status: 'ready_to_preview' }],
    [{ operation: 'build', draftId: 'existing-draft', expectedVersion: 1, nodeConfigs: [{ nodeId: 'mail', config: {} }] },
      { status: 'need_input', next_slot: { name: 'flowStructure' } }],
    [previewReq, { status: 'previewed', selected_mode: 'structured', preview: { main_path: [] } }],
    [previewReq, { status: 'previewed', preview: { save_mode: 'update_draft', target_flow_uuid: 'original-flow' } }],
    [{ operation: 'commit', draftId: 'existing-draft', draftVersion: 2, confirmToken: token },
      { status: 'committed', result: { flow_uuid: 'original-flow' } }],
  ]) {
    const data = { result: response };
    const result = invoke(flowCommand, req, { responses: [{ data }] });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, data });
    assert.deepEqual(result.calls.map(call => call.input.req), [req]);
    assert.match(result.logs.join('\n'), /--req=\*\*\*/);
    assert.doesNotMatch(result.logs.join('\n'), /private-confirm-token|Private email body/);
  }
});

test('T02 forwards the Gateway email schema with a single guide request', () => {
  const command = ['engage-task', 'task', 'build-save-guide'];
  const req = { context: { channelType: 7, channelId: 'ses-transactional' } };
  const meta = { invocation_id: 'guide-invocation' };
  for (const schema of [{ available: false }, { available: true, valid_keys: ['subject', 'body'] }]) {
    const data = { result: { field_rules: { channel_content_schema: schema } } };
    const result = invoke(command, req, { responses: [{ data, meta }] });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, data, meta });
    assert.deepEqual(result.calls, [{
      origin: host, method: 'POST', pathname: capabilityPath('engage-task.task.build-save-guide'),
      input: { project_id: 7, req },
    }]);
  }
});
