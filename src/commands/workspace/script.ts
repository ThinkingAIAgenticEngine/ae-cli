import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { CliValidationError } from '../../core/errors.js';
import type { Command, RuntimeContext } from '../../framework/types.js';
import { postWorkspaceApi } from './client.js';
import { fetchPageSessionContext } from './page/shared.js';
import { pageReceipt } from './page/receipt.js';
import { optional, readBoundedRegularText, targetDryRun, WORKSPACE_SERVICE } from './shared.js';
import { resolveWorkspaceTarget, workspaceResourcePath, workspaceTargetFlags } from './target.js';

export const MAX_SCRIPT_BYTES = 1024 * 1024;
const idRegex = /^[A-Za-z0-9_-]{1,191}$/;
const standardScriptFileRegex = /^[^.][^/]*\.(?:py|mjs|cjs|js|sh)$/;
const secretKeyRegex = /^[A-Z][A-Z0-9_]{0,63}$/;
const sha256DigestRegex = /^sha256:[0-9a-f]{64}$/;
const SCRIPT_EXT_INTERPRETERS: Record<string, readonly string[]> = {
  '.py': ['python3'],
  '.js': ['node'],
  '.mjs': ['node'],
  '.cjs': ['node'],
  '.sh': ['bash', 'sh'],
};
const ALLOWED_WEBHOOK_CALLBACK_KEYS = new Set(['kind', 'urlSecretKey', 'tokenSecretKey', 'headers', 'timeoutMs']);
const ALLOWED_SHELL_CALLBACK_KEYS = new Set(['kind', 'scriptPath', 'scriptDigest', 'secretKeys', 'inputPaths', 'interpreter']);

export function assertStandardScriptFileName(fileName: string, label = 'Script filename'): void {
  if (/\.codemode\.js$/i.test(fileName)) {
    throw new CliValidationError(`${label} cannot end with .codemode.js; use .py, .js, .mjs, .cjs, or .sh.`);
  }
  if (!standardScriptFileRegex.test(fileName)) {
    throw new CliValidationError(`${label} must end with .py, .js, .mjs, .cjs, or .sh and cannot start with a dot.`);
  }
}

export function validateWorkspaceRelativePath(rawPath: unknown, label: string): string {
  if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath !== rawPath.trim() || rawPath.startsWith('/')) {
    throw new CliValidationError(`${label} must be a safe workspace-relative path up to 500 characters.`);
  }
  if (
    rawPath.length > 500 ||
    /[\\:\x00-\x1f\x7f]/.test(rawPath) ||
    rawPath.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new CliValidationError(`${label} must be a safe workspace-relative path up to 500 characters.`);
  }
  return rawPath;
}

export function validateStandardScriptPath(rawPath: unknown, label: string): string {
  const safePath = validateWorkspaceRelativePath(rawPath, label);
  const fileName = safePath.slice(safePath.lastIndexOf('/') + 1);
  assertStandardScriptFileName(fileName, label);
  return safePath;
}

export function validateScriptInterpreter(interpreter: unknown, scriptPath: string, label: string): void {
  if (interpreter === undefined) return;
  const dotIdx = scriptPath.lastIndexOf('.');
  const ext = dotIdx >= 0 ? scriptPath.slice(dotIdx) : '';
  const allowed = SCRIPT_EXT_INTERPRETERS[ext];
  if (typeof interpreter !== 'string' || !allowed || !allowed.includes(interpreter)) {
    throw new CliValidationError(
      `${label} "${String(interpreter)}" is incompatible with ${ext || 'script'} files; expected ${allowed?.join(' or ') ?? 'a supported interpreter'}.`,
    );
  }
}

export function validateSecretKeyName(value: unknown, label: string): void {
  if (
    typeof value === 'string' &&
    (/^https?:\/\//i.test(value.trim()) || /:\/\//.test(value) || /^bearer\s+/i.test(value.trim()))
  ) {
    throw new CliValidationError(
      `${label} must reference a secret key name matching ^[A-Z][A-Z0-9_]{0,63}$, not a plaintext URL or token.`,
    );
  }
  if (typeof value !== 'string' || !secretKeyRegex.test(value)) {
    throw new CliValidationError(`${label} must match ^[A-Z][A-Z0-9_]{0,63}$.`);
  }
}

export function validateActionCallback(
  callback: unknown,
  label: string,
  options?: { allowPendingDigestFor?: ReadonlySet<string> },
): void {
  if (callback === undefined) return;
  if (!callback || typeof callback !== 'object' || Array.isArray(callback)) {
    throw new CliValidationError(`${label} must be an object.`);
  }
  const cb = callback as Record<string, unknown>;
  if (cb.kind === 'webhook') {
    if ('url' in cb && cb.url !== undefined) {
      throw new CliValidationError(`${label} must use urlSecretKey instead of plaintext url.`);
    }
    if ('token' in cb && cb.token !== undefined) {
      throw new CliValidationError(`${label} must use tokenSecretKey instead of plaintext token.`);
    }
    for (const key of Object.keys(cb)) {
      if (!ALLOWED_WEBHOOK_CALLBACK_KEYS.has(key)) {
        throw new CliValidationError(`Unsupported field "${key}" in ${label} webhook callback.`);
      }
    }
    if (cb.urlSecretKey !== undefined) {
      validateSecretKeyName(cb.urlSecretKey, `${label}.urlSecretKey`);
    }
    if (cb.tokenSecretKey !== undefined) {
      validateSecretKeyName(cb.tokenSecretKey, `${label}.tokenSecretKey`);
    }
    if (typeof cb.urlSecretKey === 'string' && typeof cb.tokenSecretKey === 'string' && cb.urlSecretKey === cb.tokenSecretKey) {
      throw new CliValidationError(`${label}.tokenSecretKey must differ from urlSecretKey.`);
    }
    if (cb.headers !== undefined) {
      if (!cb.headers || typeof cb.headers !== 'object' || Array.isArray(cb.headers)) {
        throw new CliValidationError(`${label}.headers must be a string map.`);
      }
      for (const [hk, hv] of Object.entries(cb.headers as Record<string, unknown>)) {
        if (!hk.trim() || /[\r\n]/.test(hk) || typeof hv !== 'string' || /[\r\n]/.test(hv)) {
          throw new CliValidationError(`${label}.headers must map non-empty header names to string values without CR/LF characters.`);
        }
      }
    }
    if (cb.timeoutMs !== undefined) {
      if (typeof cb.timeoutMs !== 'number' || !Number.isInteger(cb.timeoutMs) || cb.timeoutMs < 1000 || cb.timeoutMs > 30000) {
        throw new CliValidationError(`${label}.timeoutMs must be an integer between 1000 and 30000.`);
      }
    }
    return;
  }
  if (cb.kind !== undefined && cb.kind !== 'shell') {
    throw new CliValidationError(`${label}.kind must be "webhook" or "shell".`);
  }
  for (const key of Object.keys(cb)) {
    if (!ALLOWED_SHELL_CALLBACK_KEYS.has(key)) {
      throw new CliValidationError(`Unsupported field "${key}" in ${label} shell callback.`);
    }
  }
  const scriptPath = validateStandardScriptPath(cb.scriptPath, `${label}.scriptPath`);
  if (cb.scriptDigest === undefined) {
    if (!options?.allowPendingDigestFor?.has(scriptPath)) {
      throw new CliValidationError(`${label}.scriptDigest must match ^sha256:[0-9a-f]{64}$.`);
    }
  } else if (typeof cb.scriptDigest !== 'string' || !sha256DigestRegex.test(cb.scriptDigest)) {
    throw new CliValidationError(`${label}.scriptDigest must match ^sha256:[0-9a-f]{64}$.`);
  }
  if (cb.secretKeys !== undefined) {
    if (!Array.isArray(cb.secretKeys)) {
      throw new CliValidationError(`${label}.secretKeys must be an array.`);
    }
    cb.secretKeys.forEach((key, idx) => validateSecretKeyName(key, `${label}.secretKeys[${idx}]`));
  }
  if (cb.inputPaths !== undefined) {
    if (!Array.isArray(cb.inputPaths)) {
      throw new CliValidationError(`${label}.inputPaths must be an array.`);
    }
    cb.inputPaths.forEach((p, idx) => validateWorkspaceRelativePath(p, `${label}.inputPaths[${idx}]`));
  }
  validateScriptInterpreter(cb.interpreter, scriptPath, `${label}.interpreter`);
}

export function normalizeScriptPath(rawPath: string): string {
  return validateStandardScriptPath(rawPath.trim().replace(/^\/+/, ''), 'Script destination path');
}

export function readValidatedScriptFile(
  rawFilePath: string,
  destinationPath?: string,
): { scriptPath: string; content: string; size: number; scriptDigest: string } {
  const trimmed = rawFilePath.trim();
  if (!trimmed) throw new CliValidationError('--file must point to a local .py, .js, .mjs, .cjs, or .sh script file.');
  const localPath = resolve(trimmed.startsWith('@') ? trimmed.slice(1) : trimmed);
  const localName = basename(localPath);
  const content = readBoundedRegularText(localPath, MAX_SCRIPT_BYTES, '--file', {
    empty: 'Script file must not be empty.',
    tooLarge: 'Script file exceeds the 1 MiB limit.',
    unreadable: '--file must be a readable regular UTF-8 script file (.py, .js, .mjs, .cjs, or .sh).',
  });
  const bytes = Buffer.from(content, 'utf8');

  let targetPath: string;
  if (destinationPath && destinationPath.trim()) {
    const dest = destinationPath.trim();
    targetPath = dest.endsWith('/') ? `${dest}${localName}` : dest;
  } else {
    targetPath = `scripts/${localName}`;
  }
  const scriptPath = normalizeScriptPath(targetPath);
  const scriptDigest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  return { scriptPath, content, size: bytes.byteLength, scriptDigest };
}

function buildPublishPayload(ctx: RuntimeContext) {
  const script = readValidatedScriptFile(ctx.str('file'), optional(ctx, 'destinationPath'));
  const pageId = optional(ctx, 'pageId');
  if (pageId !== undefined && !idRegex.test(pageId)) {
    throw new CliValidationError('--page-id must match ^[A-Za-z0-9_-]{1,191}$.');
  }
  const inputPaths=ctx.has?.('inputPaths')?ctx.json('inputPaths'):undefined;
  if(inputPaths!==undefined){
    if(!Array.isArray(inputPaths)|| inputPaths.length>8||new Set(inputPaths).size!==inputPaths.length)
       throw new CliValidationError('--input-paths expects up to eight unique workspace files.');
    inputPaths.forEach((p,i)=>validateWorkspaceRelativePath(p,'--input-paths['+i+']'));
  }
  const hasOverwrite = ctx.has?.('overwrite');
  const overwrite = hasOverwrite ? ctx.bool('overwrite') : undefined;
  return {
    script,
    body: {
      scriptPath: script.scriptPath,
      content: script.content,
      ...(inputPaths!==undefined?{inputPaths}:{}),
      ...(ctx.bool('preview') ? { preview: true } : {}),
      ...(overwrite !== undefined ? { overwrite } : {}),
      ...(pageId !== undefined ? { pageId } : {}),
    },
  };
}

// Preflight the active runtime before sending script content or writing a
// manifest. Space type and ownership alone cannot prove scripts can run.
export async function requireScriptRuntime(ctx: RuntimeContext, spaceId: string) {
  const login = await fetchPageSessionContext(ctx, spaceId);
  if (login.capabilities?.scriptPublish !== true) {
    throw new CliValidationError(
      'Scripts are unavailable for this account and workspace. No script was published. Check the available data sources before choosing a different input.',
      { code: 'SCRIPT_RUNTIME_UNAVAILABLE' },
    );
  }
}

export const publishWorkspaceScript: Command = {
  service: WORKSPACE_SERVICE,
  resource: 'script',
  command: 'publish',
  risk: 'write',
  sensitiveOutput: true,
  description: 'Publish a standard script (.py, .js, .mjs, .cjs, or .sh) and return its verified scriptPath and scriptDigest',
  flags: [
    ...workspaceTargetFlags,
    { name: 'file', type: 'string', required: true, desc: 'Local script file path (.py, .js, .mjs, .cjs, or .sh, optionally prefixed with @), at most 1 MiB' },
    { name: 'destination-path', type: 'string', maxLength: 500, desc: 'Workspace-relative target script path; defaults to scripts/<filename>' },
    { name:'input-paths',type:'json',sensitive:true,desc:'JSON array of up to eight workspace-relative input files checked with the runtime before publication.' },
    { name: 'preview', type: 'boolean', desc: 'Ask the server to list visible pages affected by a new script version without writing' },
    { name: 'overwrite', type: 'boolean', desc: 'Authorize a new script version at an existing logical destination' },
    { name: 'page-id', type: 'string', pattern: '^[A-Za-z0-9_-]{1,191}$', desc: 'Optional saved page ID whose matching shell bindings should move to this script version' },
  ],
  validate: (ctx) => {
    buildPublishPayload(ctx);
  },
  dryRun: (ctx) => {
    const { script, body } = buildPublishPayload(ctx);
    return targetDryRun(ctx, 'POST', '/scripts/publish', {
      ...body,
      content: '[redacted]',
      size: script.size,
      scriptDigest: script.scriptDigest,
    });
  },
  execute: async (ctx) => {
    const { body } = buildPublishPayload(ctx);
    const target = await resolveWorkspaceTarget(ctx);
    await requireScriptRuntime(ctx, target.agentSpaceId);
    const result = await postWorkspaceApi<{
      requestId?: string;
      page?: { pageId: string; version: number; changed: boolean };
    }>(ctx, workspaceResourcePath(target.agentSpaceId, '/scripts/publish'), body);
    const page = result?.page;
    if (body.preview || !page || page.pageId !== body.pageId || !Number.isSafeInteger(page.version) || page.version < 1) return result;
    return { ...result, pageReceipt: pageReceipt(target.agentSpaceId, [
      { pageId: page.pageId, version: page.version, action: page.changed ? 'bound' : 'unchanged' },
    ], result.requestId) };
  },
};
