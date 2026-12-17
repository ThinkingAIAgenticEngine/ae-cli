import { homedir } from 'node:os';
import { join } from 'node:path';
import fs from 'node:fs';

/** Linux AE sandbox runtime root; aligned with te-agent-sandbox ConfigService / env-persist. */
export const LINUX_SANDBOX_RUNTIME_ROOT = '/home/ta/te_agent_ta';

/** @deprecated Use getDefaultSandboxRuntimeRoot(); kept as the Linux sandbox path constant. */
export const DEFAULT_SANDBOX_RUNTIME_ROOT = LINUX_SANDBOX_RUNTIME_ROOT;

/**
 * Platform default for the sandbox runtime root (when SANDBOX_RUNTIME_ROOT is unset):
 * - linux: /home/ta/te_agent_ta (AE sandbox container layout)
 * - darwin: user home (~)
 * - win32: %USERPROFILE% (same as homedir())
 */
export function getDefaultSandboxRuntimeRoot(): string {
  if (process.platform === 'linux') {
    return LINUX_SANDBOX_RUNTIME_ROOT;
  }
  return homedir();
}

/**
 * Resolve the sandbox runtime root.
 * Priority: SANDBOX_RUNTIME_ROOT env > platform default from getDefaultSandboxRuntimeRoot().
 */
export function getSandboxRuntimeRoot(): string {
  return process.env.SANDBOX_RUNTIME_ROOT || getDefaultSandboxRuntimeRoot();
}

/** ae-cli sandbox config directory (cluster-info, cli-token, and related files). */
export function getSandboxAeConfigDir(): string {
  return join(getSandboxRuntimeRoot(), '.ae-config');
}

export function getSandboxCliTokenFilePath(): string {
  return join(getSandboxAeConfigDir(), 'cli-token.json');
}

export function getSandboxClusterInfoFilePath(): string {
  return join(getSandboxAeConfigDir(), 'cluster-info.json');
}

/**
 * True when running inside an AE agent sandbox (cluster-provisioned runtime).
 * Personal terminals / personal agents should return false so host compat-check runs.
 */
export function isAeSandboxRuntime(): boolean {
  return getAeSandboxDetectionReason() !== 'not_detected';
}

/** Keep the terminal isolated even while Agent is replacing a missing credential file. */
export function usesManagedSandboxCredential(): boolean {
  return process.env.TE_AGENT_CLI_CONFIG_DIR !== undefined
    || isAeSandboxRuntime()
    || (process.platform === 'linux' && fs.existsSync(getSandboxAeConfigDir()));
}

export const SANDBOX_RECONNECT_HINT = 'Reconnect the AE Agent sandbox to refresh its CLI credential.';

/** Describe the same runtime evidence used by source selection without exposing config contents. */
export function getAeSandboxDetectionReason(): 'runtime_root_env' | 'cli_token_file' | 'not_detected' {
  if (process.env.SANDBOX_RUNTIME_ROOT) {
    return 'runtime_root_env';
  }
  if (process.platform !== 'linux') {
    return 'not_detected';
  }
  try {
    if (fs.existsSync(getSandboxCliTokenFilePath())) {
      return 'cli_token_file';
    }
  } catch {
    // ignore
  }
  return 'not_detected';
}
