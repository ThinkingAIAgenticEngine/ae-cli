import { readSandboxCliTokenEntry } from './config.js';
import { readExternalCliToken } from './external-cli-token.js';
import { usesManagedSandboxCredential } from './sandbox-runtime.js';

/** Reuse sandbox identity signals, including older runtimes without explicit environment markers. */
export function isSandboxExecutionContext(): boolean {
  return usesManagedSandboxCredential() || !!readSandboxCliTokenEntry();
}

/** Injected and session identities must not manage the host user's global Skills. */
export function canManageGlobalSkills(): boolean {
  return !readExternalCliToken() && !isSandboxExecutionContext();
}
