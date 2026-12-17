import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { kbApi } from '../src/core/mcp-access.js';
import { readKbExecutionContext } from '../src/core/kb-read-context.js';

test('execution reads use only the pinned scoped credential and never follow redirects or retry common auth', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cli-context-'));
  const saved = { ...process.env };
  const originalFetch = globalThis.fetch;
  const file = path.join(root, 'context.json');
  const credential = {
    formatVersion: 1,
    required: true,
    executionRef: 'ask:one',
    readContextId: 'context-one',
    token: 'cli_kbr_' + 'a'.repeat(43),
    origin: 'https://example.test',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const ctx = { host: () => credential.origin, str: () => '' } as never;
  try {
    process.env.AE_KB_READ_CONTEXT_REQUIRED = '1';
    process.env.AE_KB_READ_CONTEXT_FILE = file;
    let requests = 0;
    globalThis.fetch = async (_url, init) => {
      requests++;
      assert.equal(new Headers(init?.headers).get('cli-token'), credential.token);
      assert.equal(new Headers(init?.headers).get('X-KB-Read-Context'), credential.readContextId);
      assert.equal(init?.redirect, 'error');
      return Response.json({ data: { pinned: true } });
    };
    await assert.rejects(
      kbApi(ctx, 'POST', '/agent/api/external/knowledge-bases/read'),
      /KB_READ_CONTEXT_REQUIRED/,
    );
    assert.equal(requests, 0);
    fs.writeFileSync(file, JSON.stringify(credential), { mode: 0o600 });
    assert.equal(
      (await kbApi(ctx, 'POST', '/agent/api/external/knowledge-bases/read')).pinned,
      true,
    );
    await assert.rejects(
      kbApi(
        { ...ctx, host: () => 'https://other.test' } as never,
        'POST',
        '/agent/api/external/knowledge-bases/read',
      ),
      /KB_READ_CONTEXT_MISMATCH/,
    );
    await assert.rejects(
      kbApi(
        { ...ctx, str: () => 'other-context' } as never,
        'POST',
        '/agent/api/external/knowledge-bases/read',
      ),
      /KB_READ_CONTEXT_MISMATCH/,
    );
    globalThis.fetch = async () => {
      requests++;
      return Response.json({ code: 'KB_READ_CONTEXT_EXPIRED' }, { status: 401 });
    };
    const before = requests;
    await assert.rejects(
      kbApi(
        ctx,
        'POST',
        '/agent/api/external/knowledge-bases/read',
        {},
        {},
        { retryUnauthorized: true },
      ),
      /KB_READ_CONTEXT_EXPIRED/,
    );
    assert.equal(requests, before + 1);
    fs.chmodSync(file, 0o644);
    assert.throws(() => readKbExecutionContext(), /KB_READ_CONTEXT_REQUIRED/);
    fs.chmodSync(file, 0o600);
    fs.writeFileSync(
      file,
      JSON.stringify({ ...credential, expiresAt: '2000-01-01T00:00:00.000Z' }),
    );
    assert.throws(() => readKbExecutionContext(), /KB_READ_CONTEXT_EXPIRED/);
    fs.unlinkSync(file);
    fs.writeFileSync(path.join(root, 'target'), JSON.stringify(credential), { mode: 0o600 });
    fs.symlinkSync(path.join(root, 'target'), file);
    assert.throws(() => readKbExecutionContext(), /KB_READ_CONTEXT_REQUIRED/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scoped CLI reads bypass fresh and expired disabled-business configuration and ordinary authentication', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cli-business-context-'));
  const requests: Array<{ path: string; token: unknown; readContext: unknown }> = [];
  const server = http.createServer((request, response) => {
    requests.push({
      path: request.url!,
      token: request.headers['cli-token'],
      readContext: request.headers['x-kb-read-context'],
    });
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ data: request.url === '/agent/api/external/knowledge-bases/list'
      ? { pinned: true }
      : { businesses: { agent: false } } }));
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const host = `http://127.0.0.1:${address.port}`;
    const token = 'cli_ordinary_business_identity';
    const credential = {
      formatVersion: 1,
      required: true,
      executionRef: 'ask:business-configuration',
      readContextId: 'business-context',
      token: 'cli_kbr_' + 'b'.repeat(43),
      origin: host,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const contextFile = path.join(root, 'context.json');
    fs.writeFileSync(contextFile, JSON.stringify(credential), { mode: 0o600 });
    const configDirectory = path.join(root, '.ae-cli');
    fs.mkdirSync(configDirectory);
    const businessFile = path.join(configDirectory, 'business-config.json');
    const key = `${host}#${crypto.createHash('sha256').update(token).digest('hex')}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: root,
      AE_CLI_TOKEN_HOST: host,
      AE_KB_READ_CONTEXT_REQUIRED: '1',
      AE_KB_READ_CONTEXT_FILE: contextFile,
    };
    delete env.AE_CLI_TOKEN_FILE;
    delete env.TE_AGENT_CLI_CONFIG_DIR;
    delete env.AE_CLI_NO_COMPAT_CHECK;
    delete env.SANDBOX_RUNTIME_ROOT;
    for (const [age, ordinaryToken] of [[0, token], [11 * 60 * 1000, token], [11 * 60 * 1000, '']] as const) {
      const snapshot = JSON.stringify({ entries: {
        [key]: { businesses: { agent: false }, fetchedAt: Date.now() - age },
      } });
      fs.writeFileSync(businessFile, snapshot);
      requests.length = 0;
      const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/index.ts', '--host', host, 'kb', '+list'], {
        cwd: fileURLToPath(new URL('..', import.meta.url)),
        env: { ...env, AE_CLI_TOKEN: ordinaryToken },
        timeout: 20_000,
      });
      assert.deepEqual(JSON.parse(result.stdout), { ok: true, data: { pinned: true } });
      assert.equal(result.stderr, '');
      assert.deepEqual(requests, [{
        path: '/agent/api/external/knowledge-bases/list',
        token: credential.token,
        readContext: credential.readContextId,
      }]);
      assert.equal(fs.readFileSync(businessFile, 'utf8'), snapshot);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('execution reads pass through allowlisted public KB error codes without leaking raw server text', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cli-error-codes-'));
  const saved = { ...process.env };
  const originalFetch = globalThis.fetch;
  const file = path.join(root, 'context.json');
  const credential = {
    formatVersion: 1,
    required: true,
    executionRef: 'agent:error-codes',
    readContextId: 'context-errors',
    token: 'cli_kbr_' + 'c'.repeat(43),
    origin: 'https://example.test',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const ctx = { host: () => credential.origin, str: () => '' } as never;
  const secretMessage = 'Internal path /data/kb/private/secret.md failed at stack frame';
  const secretHint = 'Private upstream hint with token details';

  try {
    fs.writeFileSync(file, JSON.stringify(credential), { mode: 0o600 });
    process.env.AE_KB_READ_CONTEXT_REQUIRED = '1';
    process.env.AE_KB_READ_CONTEXT_FILE = file;

    const allowlistedCases: Array<[string, number, string]> = [
      ['KB_READ_NOT_FOUND', 404, '/agent/api/external/knowledge-bases/index'],
      ['KB_READ_FORBIDDEN', 403, '/agent/api/external/knowledge-bases/read'],
      ['KB_NOT_PUBLISHED', 409, '/agent/api/external/knowledge-bases/index'],
      ['KB_FORMAL_VIEW_RECOVERING', 409, '/agent/api/external/knowledge-bases/grep'],
      ['KB_INITIALIZATION_IN_PROGRESS', 409, '/agent/api/external/knowledge-bases/list'],
      ['KB_RESOURCE_DELETED', 404, '/agent/api/external/knowledge-bases/read'],
      ['KB_RESOURCE_DELETED', 409, '/agent/api/external/knowledge-bases/list'],
      ['KB_READ_STORAGE_UNAVAILABLE', 503, '/agent/api/external/knowledge-bases/read'],
      ['KB_PUBLISHED_VIEW_INCONSISTENT', 500, '/agent/api/external/knowledge-bases/index'],
      ['KB_READ_PATH_INVALID', 400, '/agent/api/external/knowledge-bases/read'],
      ['KB_READ_FILE_NOT_FOUND', 404, '/agent/api/external/knowledge-bases/read'],
      ['KB_READ_FILE_TOO_LARGE', 413, '/agent/api/external/knowledge-bases/read'],
    ];

    for (const [expectedCode, status, endpoint] of allowlistedCases) {
      globalThis.fetch = async () =>
        Response.json(
          { error: secretMessage, message: secretMessage, hint: secretHint, code: expectedCode },
          { status },
        );
      await assert.rejects(
        kbApi(ctx, 'POST', endpoint),
        (error: any) => {
          assert.equal(error.code, expectedCode);
          assert.equal(error.message, expectedCode);
          assert.equal(error.httpStatus, status);
          assert.equal(error.hint, undefined);
          assert.doesNotMatch(`${error.message} ${error.hint ?? ''}`, /\/data\/kb|secret\.md|Private upstream/);
          return true;
        },
        `expected ${expectedCode} (${status}) on ${endpoint}`,
      );
    }

    // Legacy KB_READ_CONTEXT_* and KB_CANDIDATE_* prefix pass-through remains 100% compatible.
    const prefixCases: Array<[string, number]> = [
      ['KB_READ_CONTEXT_EXPIRED', 401],
      ['KB_READ_CONTEXT_MISMATCH', 409],
      ['KB_READ_CONTEXT_FORBIDDEN', 403],
      ['KB_READ_CONTEXT_STALE', 409],
      ['KB_READ_CONTEXT_FUTURE_CODE', 409],
      ['KB_CANDIDATE_NOT_READY', 409],
      ['KB_CANDIDATE_READ_BUSY', 429],
      ['KB_CANDIDATE_READ_LIMIT_EXCEEDED', 413],
      ['KB_CANDIDATE_FUTURE_CODE', 409],
    ];

    for (const [expectedCode, status] of prefixCases) {
      let requests = 0;
      globalThis.fetch = async () => {
        requests++;
        return Response.json(
          { error: secretMessage, hint: secretHint, code: expectedCode },
          { status },
        );
      };
      await assert.rejects(
        kbApi(
          ctx,
          'POST',
          '/agent/api/external/knowledge-bases/read',
          {},
          {},
          { retryUnauthorized: true },
        ),
        (error: any) => {
          assert.equal(error.code, expectedCode);
          assert.equal(error.message, expectedCode);
          assert.equal(error.httpStatus, status);
          assert.equal(error.hint, undefined);
          assert.doesNotMatch(`${error.message} ${error.hint ?? ''}`, /\/data\/kb|secret\.md|Private upstream/);
          return true;
        },
        `expected prefix code ${expectedCode} (${status})`,
      );
      assert.equal(requests, 1);
    }

    // Non-allowlisted, unknown, missing-code, or non-JSON failures fold strictly to KB_READ_CONTEXT_REQUEST_FAILED.
    const foldedCases: Array<{ label: string; response: () => Response; status: number }> = [
      {
        label: 'arbitrary custom KB_* code',
        status: 500,
        response: () =>
          Response.json(
            { error: secretMessage, hint: secretHint, code: 'KB_INTERNAL_SECRET' },
            { status: 500 },
          ),
      },
      {
        label: 'suffix smuggling on allowlisted code',
        status: 404,
        response: () =>
          Response.json(
            { error: secretMessage, code: 'KB_READ_NOT_FOUND_INTERNAL' },
            { status: 404 },
          ),
      },
      {
        label: 'management-domain KB code outside read allowlist',
        status: 403,
        response: () =>
          Response.json(
            { error: secretMessage, code: 'KB_OPERATION_FORBIDDEN' },
            { status: 403 },
          ),
      },
      {
        label: 'non-KB error code',
        status: 400,
        response: () =>
          Response.json(
            { error: secretMessage, code: 'INVALID_ARGUMENT' },
            { status: 400 },
          ),
      },
      {
        label: 'prototype property name as code',
        status: 400,
        response: () =>
          Response.json(
            { error: secretMessage, code: 'toString' },
            { status: 400 },
          ),
      },
      {
        label: 'missing code field',
        status: 500,
        response: () =>
          Response.json({ error: secretMessage, hint: secretHint }, { status: 500 }),
      },
      {
        label: 'non-JSON upstream error body',
        status: 502,
        response: () =>
          new Response(`<html>${secretMessage}</html>`, {
            status: 502,
            headers: { 'content-type': 'text/html' },
          }),
      },
      {
        label: 'empty error body',
        status: 503,
        response: () => new Response('', { status: 503 }),
      },
    ];

    for (const testCase of foldedCases) {
      globalThis.fetch = async () => testCase.response();
      await assert.rejects(
        kbApi(ctx, 'POST', '/agent/api/external/knowledge-bases/read'),
        (error: any) => {
          assert.equal(error.code, 'KB_READ_CONTEXT_REQUEST_FAILED');
          assert.equal(error.message, 'KB_READ_CONTEXT_REQUEST_FAILED');
          assert.equal(error.httpStatus, testCase.status);
          assert.equal(error.hint, undefined);
          assert.doesNotMatch(`${error.message} ${error.hint ?? ''}`, /\/data\/kb|secret\.md|Private upstream|KB_INTERNAL_SECRET/);
          return true;
        },
        `expected fallback for ${testCase.label}`,
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scoped CLI stderr envelope surfaces allowlisted KB error codes without raw server details', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cli-error-envelope-'));
  let responseBody: Record<string, unknown> = {};
  let responseStatus = 404;
  const secretMessage = 'Sensitive backend detail /var/lib/kb/internal.md';
  const server = http.createServer((_request, response) => {
    response.statusCode = responseStatus;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(responseBody));
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const host = `http://127.0.0.1:${address.port}`;
    const credential = {
      formatVersion: 1,
      required: true,
      executionRef: 'agent:envelope-check',
      readContextId: 'envelope-context',
      token: 'cli_kbr_' + 'd'.repeat(43),
      origin: host,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const contextFile = path.join(root, 'context.json');
    fs.writeFileSync(contextFile, JSON.stringify(credential), { mode: 0o600 });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: root,
      AE_KB_READ_CONTEXT_REQUIRED: '1',
      AE_KB_READ_CONTEXT_FILE: contextFile,
    };
    delete env.AE_CLI_TOKEN;
    delete env.AE_CLI_TOKEN_FILE;
    delete env.TE_AGENT_CLI_CONFIG_DIR;
    delete env.AE_CLI_NO_COMPAT_CHECK;
    delete env.SANDBOX_RUNTIME_ROOT;

    const cases: Array<[number, Record<string, unknown>, string]> = [
      [409, { error: secretMessage, code: 'KB_NOT_PUBLISHED' }, 'KB_NOT_PUBLISHED'],
      [500, { error: secretMessage, code: 'KB_INTERNAL_SECRET' }, 'KB_READ_CONTEXT_REQUEST_FAILED'],
    ];

    for (const [status, body, expectedCode] of cases) {
      responseStatus = status;
      responseBody = body;
      await assert.rejects(
        promisify(execFile)(
          process.execPath,
          ['--import', 'tsx', 'src/index.ts', '--host', host, 'kb', '+index'],
          {
            cwd: fileURLToPath(new URL('..', import.meta.url)),
            env,
            timeout: 20_000,
          },
        ),
        (err: any) => {
          assert.equal(err.code, 1);
          assert.equal(err.stdout, '');
          const envelope = JSON.parse(err.stderr);
          assert.deepEqual(envelope, {
            ok: false,
            error: {
              type: 'api',
              message: expectedCode,
              code: expectedCode,
            },
          });
          assert.doesNotMatch(err.stderr, /Sensitive backend detail|\/var\/lib\/kb|cli_kbr_/);
          return true;
        },
      );
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
