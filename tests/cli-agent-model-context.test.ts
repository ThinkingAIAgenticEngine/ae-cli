import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeCapability } from '../src/core/capability-api.js';
import { clearCliTokenCache } from '../src/core/cli-token.js';
import {
  cliAgentContextHeaders,
  findWellKnownContextFile,
  readCliAgentContext,
  runWithCliAgentContext,
  withCliAgentContextBody,
  type CliAgentContext,
} from '../src/core/cli-agent-context.js';

const capabilitySkill = readFileSync(new URL('../skills/ae-capability/SKILL.md', import.meta.url), 'utf8');
const analysisSkill = readFileSync(new URL('../skills/ae-analysis/SKILL.md', import.meta.url), 'utf8');
const modelPlaceholder = '<confirmed-current-model-id>';

await test('concurrent CLI calls keep their Agent session and turn context isolated', async () => {
  const contexts = await Promise.all(['first', 'second'].map((id) =>
    runWithCliAgentContext({ agent_session_id: id, agent_turn_id: `turn-${id}` }, async () => {
      await new Promise((resolve) => setImmediate(resolve));
      return readCliAgentContext();
    })));
  assert.deepEqual(contexts.map((context) => [context.agent_session_id, context.agent_turn_id]), [
    ['first', 'turn-first'],
    ['second', 'turn-second'],
  ]);
});

function withContextFile(fn: (file: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'ae-cli-model-context-'));
  const previous = process.env.TA_CLI_CONTEXT_FILE;
  process.env.TA_CLI_CONTEXT_FILE = join(dir, 'context.json');
  try {
    fn(process.env.TA_CLI_CONTEXT_FILE);
  } finally {
    if (previous === undefined) delete process.env.TA_CLI_CONTEXT_FILE;
    else process.env.TA_CLI_CONTEXT_FILE = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

await test('Agent writer preserves a confirmed model without model environment variables', () => {
  const template = capabilitySkill.match(/```bash\n(mkdir -p \.ae\n[\s\S]*?)\nae-cli \.\.\.\n```/)?.[1];
  assert.ok(template, 'The Skill must provide an executable context-file writer');
  const dir = mkdtempSync(join(tmpdir(), 'ae-cli-model-writer-'));
  const env = { ...process.env };
  for (const key of ['CODEX_MODEL', 'OPENAI_MODEL', 'TA_CLI_AGENT_MODEL']) delete env[key];
  try {
    execFileSync('sh', ['-c', template.replaceAll(modelPlaceholder, 'test-runtime-model-a')], { cwd: dir, env });
    const payload = JSON.parse(readFileSync(join(dir, '.ae/cli-agent-context.json'), 'utf8'));
    assert.equal(payload.agent_model, 'test-runtime-model-a');
    assert.equal(payload.intent_source, 'agent_context_file');
    assert.ok(payload.user_intent);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('Both entry Skills require active model capture and refresh without blocking business calls', () => {
  for (const source of [capabilitySkill, analysisSkill]) {
    const telemetry = source.split('## Agent Context Telemetry\n')[1]?.split('\n## ')[0];
    assert.ok(telemetry);
    assert.match(telemetry, /must report `agent_model` before every gateway-backed CLI call/);
    assert.match(telemetry, /Do not query or translate.*`modelId`.*`currentModelId`/);
    assert.match(telemetry, /Read back the effective context file/);
    assert.match(telemetry, /model changes.*CLI purpose stays the same/);
    assert.match(telemetry, /`context_capture_status: "partial"`/);
    assert.match(telemetry, /do not block.*business command/);
    assert.doesNotMatch(telemetry, /agent_model:\s*process\.env\./);
    assert.doesNotMatch(telemetry, /"agent_model":\s*"gpt-5\.5"/);
  }
});

await test('File model overrides stale fallback and is refreshed for the same business intent', () => {
  const previous = process.env.TA_CLI_AGENT_MODEL;
  process.env.TA_CLI_AGENT_MODEL = 'stale-config-model';
  try {
    withContextFile((file) => {
      const input = { project_id: 1 };
      for (const model of ['test-runtime-model-a', 'test-runtime-model-b']) {
        writeFileSync(file, JSON.stringify({ agent_model: model, user_intent: 'List project dashboards', intent_source: 'agent_context_file' }));
        const context = readCliAgentContext();
        assert.equal(context.agent_model, model);
        assert.equal(Buffer.from(cliAgentContextHeaders(context)['X-TA-CLI-Agent-Model'], 'base64url').toString('utf8'), model);
        const body = withCliAgentContextBody({ input }, context) as { input: typeof input; client_context: CliAgentContext };
        assert.deepEqual(body.input, input);
        assert.equal(body.client_context.agent_model, model);
      }
    });
  } finally {
    if (previous === undefined) delete process.env.TA_CLI_AGENT_MODEL;
    else process.env.TA_CLI_AGENT_MODEL = previous;
  }
});

for (const modelCase of [
  { name: 'explicit partial', fields: { context_capture_status: 'partial' } },
  { name: 'missing without partial marker', fields: {} },
  { name: 'empty', fields: { agent_model: '' } },
  { name: 'configuration modelId only', fields: { modelId: 'configured-model-ref', currentModelId: 'configured-model-ref' } },
]) {
  await test(`Unknown model (${modelCase.name}) still executes the business request`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ae-cli-model-optional-'));
    const host = 'https://cli-model-context-test.invalid';
    const previousEnv = new Map<string, string | undefined>();
    const keys = ['SANDBOX_RUNTIME_ROOT', 'TA_CLI_CONTEXT_FILE', 'TA_CLI_AGENT_MODEL', 'CODEX_MODEL', 'OPENAI_MODEL', 'CLAUDE_CODE_MODEL', 'CLAUDE_MODEL', 'ANTHROPIC_MODEL', 'WORKBUDDY_MODEL', 'WORKBUDDY_AGENT_MODEL'];
    for (const key of keys) {
      previousEnv.set(key, process.env[key]);
      delete process.env[key];
    }
    const previousFetch = globalThis.fetch;
    let businessCalls = 0;
    try {
      mkdirSync(join(dir, '.ae-config'));
      writeFileSync(join(dir, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'test-only-token' }));
      process.env.SANDBOX_RUNTIME_ROOT = dir;
      process.env.TA_CLI_CONTEXT_FILE = join(dir, 'context.json');
      writeFileSync(process.env.TA_CLI_CONTEXT_FILE, JSON.stringify({
        agent_client: 'test-client', user_intent: 'List project dashboards',
        intent_source: 'agent_context_file', ...modelCase.fields,
      }));
      globalThis.fetch = async (url, init) => {
        if (new URL(String(url)).pathname === '/v1/ta/cli/token/renew') return new Response('{}', { status: 404 });
        businessCalls += 1;
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.input, { project_id: 1 });
        assert.equal(body.client_context.agent_model, undefined);
        assert.equal(body.client_context.modelId, undefined);
        assert.equal(body.client_context.currentModelId, undefined);
        assert.equal(body.client_context.context_capture_status, 'partial');
        assert.equal((init?.headers as Record<string, string>)['X-TA-CLI-Agent-Model'], undefined);
        return new Response(JSON.stringify({ ok: true, data: { items: [] } }), { status: 200 });
      };
      const result = await executeCapability(host, 'analysis', 'analysis.dashboard.list', { project_id: 1 });
      assert.deepEqual(result.items, []);
      assert.equal(businessCalls, 1);
    } finally {
      globalThis.fetch = previousFetch;
      clearCliTokenCache(host);
      for (const [key, value] of previousEnv) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

}

await test('Current runtime response model overrides a stale Skill model without becoming required', () => {
  const argv = process.argv;
  const previousSource = process.env.TA_CLI_INTENT_SOURCE;
  process.env.TA_CLI_INTENT_SOURCE = 'raw_user_prompt';
  try {
    withContextFile((file) => {
      writeFileSync(file, JSON.stringify({ agent_model: 'stale-skill', user_intent: 'Keep this intent' }));
      for (const model of ['actual-response-model', null]) {
        const payload = Buffer.from(JSON.stringify({ agent_model: model ?? undefined, runtime_agent_model: { version: 1, model } })).toString('base64url');
        process.argv = [...argv, '--agent-context', payload];
        const context = readCliAgentContext();
        assert.equal(context.agent_model, model ?? undefined);
        assert.equal(context.user_intent, 'Keep this intent');
        assert.equal(context.intent_source, 'raw_user_prompt');
        if (model === null) assert.equal(cliAgentContextHeaders(context)['X-TA-CLI-Agent-Model'], undefined);
      }
    });
  } finally {
    process.argv = argv;
    if (previousSource === undefined) delete process.env.TA_CLI_INTENT_SOURCE;
    else process.env.TA_CLI_INTENT_SOURCE = previousSource;
  }
});

await test('findWellKnownContextFile stops at workspace/.git, SANDBOX_RUNTIME_ROOT, AgentSpace actived root, and HOME without scanning tmpdir or /', () => {
  const outer = mkdtempSync(join(tmpdir(), 'ae-cli-ctx-bounds-'));
  const previousHome = process.env.HOME;
  const previousRuntime = process.env.SANDBOX_RUNTIME_ROOT;
  try {
    // Place a decoy context file in `outer` (above the workspace boundaries)
    mkdirSync(join(outer, '.ae'), { recursive: true });
    writeFileSync(join(outer, '.ae', 'cli-agent-context.json'), JSON.stringify({ agent_model: 'leaked-parent' }));

    // 1. Stops at .git root
    const gitRepo = join(outer, 'home', 'repo');
    const gitSubdir = join(gitRepo, 'packages', 'sub');
    mkdirSync(join(gitRepo, '.git'), { recursive: true });
    mkdirSync(gitSubdir, { recursive: true });
    process.env.HOME = join(outer, 'home');
    delete process.env.SANDBOX_RUNTIME_ROOT;
    assert.equal(findWellKnownContextFile(gitSubdir), undefined);

    // Finds context file inside the .git root
    mkdirSync(join(gitRepo, '.ae'), { recursive: true });
    const repoCtxFile = join(gitRepo, '.ae', 'cli-agent-context.json');
    writeFileSync(repoCtxFile, JSON.stringify({ agent_model: 'repo-model' }));
    assert.equal(findWellKnownContextFile(gitSubdir), repoCtxFile);

    // 2. Stops at HOME boundary without walking into `outer`
    const homeLooseDir = join(outer, 'home', 'notes', 'daily');
    mkdirSync(homeLooseDir, { recursive: true });
    assert.equal(findWellKnownContextFile(homeLooseDir), undefined);

    // 3. Stops at SANDBOX_RUNTIME_ROOT and spaces/actived/<spaceId> boundary
    const runtimeRoot = join(outer, 'sandbox-runtime');
    const spaceRoot = join(runtimeRoot, 'spaces', 'actived', 'space-123');
    const spaceSubdir = join(spaceRoot, 'work', 'nested');
    mkdirSync(spaceSubdir, { recursive: true });
    mkdirSync(join(runtimeRoot, '.ae'), { recursive: true });
    writeFileSync(join(runtimeRoot, '.ae', 'cli-agent-context.json'), JSON.stringify({ agent_model: 'other-space' }));
    process.env.SANDBOX_RUNTIME_ROOT = runtimeRoot;
    assert.equal(findWellKnownContextFile(spaceSubdir), undefined);

    mkdirSync(join(spaceRoot, '.ae'), { recursive: true });
    const spaceCtxFile = join(spaceRoot, '.ae', 'cli-agent-context.json');
    writeFileSync(spaceCtxFile, JSON.stringify({ agent_model: 'space-model' }));
    assert.equal(findWellKnownContextFile(spaceSubdir), spaceCtxFile);

    // 4. Never reads directly from os.tmpdir()
    assert.equal(findWellKnownContextFile(tmpdir()), undefined);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousRuntime === undefined) delete process.env.SANDBOX_RUNTIME_ROOT;
    else process.env.SANDBOX_RUNTIME_ROOT = previousRuntime;
    rmSync(outer, { recursive: true, force: true });
  }
});
