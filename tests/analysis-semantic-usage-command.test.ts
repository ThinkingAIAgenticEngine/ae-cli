import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  analysisSemanticUsageInput,
  analysisSemanticUsageReport,
} from '../src/commands/te-analysis/semantic-usage/report.js';
import { CliValidationError } from '../src/core/errors.js';
import { readCliAgentContext } from '../src/core/cli-agent-context.js';
import { clearCliTokenCache } from '../src/core/cli-token.js';
import type { RuntimeContext } from '../src/framework/types.js';

function context(overrides: Record<string, unknown> = {}): RuntimeContext {
  const flags: Record<string, unknown> = {
    'project-id': 196, outcome: 'adopted', 'candidate-count': 3,
    'adopted-refs': ['project_personal:preference_12', 'project_entry:semantic_34'], ...overrides,
  };
  return {
    str: (key) => String(flags[key] ?? ''), bool: (key) => flags[key] === true,
    json: (key) => flags[key], optionalNum: (key) => flags[key] as number | undefined,
  } as RuntimeContext;
}

function withContextFile<T>(value: Record<string, string>, run: () => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'semantic-usage-'));
  const previous = process.env.TA_CLI_CONTEXT_FILE;
  process.env.TA_CLI_CONTEXT_FILE = join(dir, 'context.json');
  writeFileSync(process.env.TA_CLI_CONTEXT_FILE, JSON.stringify(value));
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.TA_CLI_CONTEXT_FILE;
    else process.env.TA_CLI_CONTEXT_FILE = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

const turnContext = { agent_session_id: 'session-1', agent_turn_id: 'turn-1', agent_model: 'test-model' };

await test('Semantic usage input follows the outcome contract', () => {
  withContextFile(turnContext, () => {
    assert.deepEqual(analysisSemanticUsageInput(context()), {
      project_id: 196, outcome: 'adopted', candidate_count: 3,
      adopted_refs: ['project_personal:preference_12', 'project_entry:semantic_34'],
    });
    assert.deepEqual(analysisSemanticUsageInput(context({ outcome: 'none_relevant', 'adopted-refs': undefined, reason: 'Different event.' })), {
      project_id: 196, outcome: 'none_relevant', candidate_count: 3, reason: 'Different event.',
    });
    assert.deepEqual(analysisSemanticUsageInput(context({ outcome: 'no_candidates', 'candidate-count': undefined, 'adopted-refs': undefined })), {
      project_id: 196, outcome: 'no_candidates',
    });
    assert.deepEqual(analysisSemanticUsageInput(context({ outcome: 'not_checked', 'candidate-count': undefined, 'adopted-refs': undefined })), {
      project_id: 196, outcome: 'not_checked',
    });
    assert.deepEqual(analysisSemanticUsageInput(context({ 'candidate-count': 2, 'adopted-refs': ['company_background', 'global_personal:preference_7'] })).adopted_refs,
      ['company_background', 'global_personal:preference_7']);
  });
});

await test('Semantic usage rejects inconsistent or malformed reports before transport', () => {
  withContextFile(turnContext, () => {
    const invalid: Array<[Record<string, unknown>, RegExp]> = [
      [{ 'adopted-refs': [] }, /at least one adopted-refs/],
      [{ 'candidate-count': undefined }, /candidate-count at least/],
      [{ 'candidate-count': 1 }, /candidate-count at least/],
      [{ outcome: 'none_relevant' }, /must not include adopted-refs/],
      [{ outcome: 'none_relevant', 'adopted-refs': undefined, 'candidate-count': 0 }, /at least 1/],
      [{ outcome: 'no_candidates', 'adopted-refs': undefined, 'candidate-count': 2 }, /0 or omitted/],
      [{ outcome: 'not_checked', 'adopted-refs': undefined }, /must omit candidate-count/],
      [{ outcome: 'hit' }, /outcome must be one of/],
      [{ 'project-id': undefined }, /positive integer/],
      [{ 'project-id': 1.5 }, /positive integer/],
      [{ 'candidate-count': -1 }, /integer from 0/],
      [{ 'adopted-refs': ['project_entry:34'] }, /adopted-refs item/],
      [{ 'adopted-refs': ['project_personal:semantic_1'] }, /adopted-refs item/],
      [{ 'adopted-refs': [34] }, /adopted-refs item/],
      [{ 'adopted-refs': 'project_entry:semantic_34' }, /JSON array/],
      [{ 'adopted-refs': ['project_entry:semantic_34', 'project_entry:semantic_34'] }, /must not repeat/],
      [{ reason: ' ' }, /nonblank/],
      [{ reason: 'x'.repeat(501) }, /up to 500/],
    ];
    for (const [overrides, message] of invalid) {
      assert.throws(() => analysisSemanticUsageInput(context(overrides)), (error: unknown) =>
        error instanceof CliValidationError && message.test(error.message), JSON.stringify(overrides));
    }
  });
  withContextFile({ agent_session_id: 'session-1' }, () => {
    assert.throws(() => analysisSemanticUsageInput(context()), /agent_turn_id/);
  });
});

await test('Interleaved workspace calls keep the caller identity and never report an unbound turn', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'semantic-usage-interleaved-'));
  const cwd = process.cwd();
  const keys = ['TA_CLI_CONTEXT_FILE', 'TA_CLI_AGENT_SESSION_ID', 'TA_CLI_AGENT_TURN_ID'];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    process.chdir(workspace);
    mkdirSync('.ae');
    const shared = join(workspace, '.ae/cli-agent-context.json');
    delete process.env.TA_CLI_CONTEXT_FILE;
    process.env.TA_CLI_AGENT_SESSION_ID = 'session-A';
    process.env.TA_CLI_AGENT_TURN_ID = 'turn-A';
    writeFileSync(shared, JSON.stringify({ agent_session_id: 'session-A', agent_turn_id: 'turn-A' }));
    assert.equal(readCliAgentContext().agent_turn_id, 'turn-A');
    for (const session of ['session-B', 'session-A']) {
      writeFileSync(shared, JSON.stringify({ agent_session_id: session, agent_turn_id: 'turn-B', user_intent: 'B only' }));
      const query = readCliAgentContext();
      assert.equal(query.agent_session_id, 'session-A');
      assert.equal(query.agent_turn_id, 'turn-A');
      assert.notEqual(query.user_intent, 'B only');
      assert.equal(analysisSemanticUsageInput(context()).outcome, 'adopted');
    }
    delete process.env.TA_CLI_AGENT_TURN_ID;
    assert.throws(() => analysisSemanticUsageInput(context()), /agent_turn_id/);
    process.env.TA_CLI_CONTEXT_FILE = join(workspace, 'private-A.json');
    writeFileSync(process.env.TA_CLI_CONTEXT_FILE, JSON.stringify({ agent_session_id: 'session-A', agent_turn_id: 'turn-A' }));
    assert.equal(readCliAgentContext().agent_turn_id, 'turn-A');
    assert.equal(analysisSemanticUsageInput(context()).outcome, 'adopted');
  } finally {
    process.chdir(cwd);
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(workspace, { recursive: true, force: true });
  }
});

await test('Semantic usage dry-run and execute reuse the Agent turn context', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'semantic-usage-transport-'));
  const host = 'https://semantic-usage-test.invalid';
  const envKeys = ['SANDBOX_RUNTIME_ROOT', 'TA_CLI_CONTEXT_FILE'];
  const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  const calls: string[] = [];
  try {
    mkdirSync(join(dir, '.ae-config'));
    writeFileSync(join(dir, '.ae-config/cli-token.json'), JSON.stringify({ url: host, token: 'test-only-token' }));
    process.env.SANDBOX_RUNTIME_ROOT = dir;
    process.env.TA_CLI_CONTEXT_FILE = join(dir, 'context.json');
    writeFileSync(process.env.TA_CLI_CONTEXT_FILE, JSON.stringify(turnContext));
    globalThis.fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/ta/cli/token/renew') return new Response('{}', { status: 404 });
      calls.push(path);
      const body = JSON.parse(String(init?.body));
      assert.ok(path.startsWith('/api/cli/analysis/v1/capabilities/analysis.semantic_usage.report/'));
      assert.equal(body.input.outcome, 'adopted');
      assert.equal(body.input.agent_turn_id, undefined);
      assert.equal(body.client_context.agent_session_id, 'session-1');
      assert.equal(body.client_context.agent_turn_id, 'turn-1');
      return new Response(JSON.stringify({ ok: true, data: { accepted: true, delivery: 'best_effort' } }), { status: 200 });
    };
    const ctx = { ...context(), host: () => host } as RuntimeContext;
    await analysisSemanticUsageReport.dryRun!(ctx);
    assert.ok(calls[0].endsWith('/dry-run'));
    await analysisSemanticUsageReport.execute(ctx);
    assert.ok(calls[1].endsWith('/execute'));
    assert.equal(calls.length, 2);
    assert.equal(analysisSemanticUsageReport.risk, 'write');
    assert.equal(analysisSemanticUsageReport.service, 'analysis');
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

await test('Skill reports semantic usage once per question and keeps it best effort', () => {
  const skill = readFileSync(new URL('../skills/ae-analysis/SKILL.md', import.meta.url), 'utf8');
  assert.match(skill, /ae-cli analysis semantic-usage report/);
  assert.match(skill, /once per answered analysis question/);
  assert.match(skill, /without retrying, blocking the answer or telling the user/);
  const reference = readFileSync(new URL('../skills/ae-analysis/references/semantic_usage_report.md', import.meta.url), 'utf8');
  assert.match(reference, /Never reuse the previous question's turn ID/);
  assert.match(reference, /the same ones that qualify for `--mark-used` or `mark_used:true`/);
  assert.match(reference, /skip it for this question/);
});
