import fs from 'fs';
import path from 'path';
import os from 'node:os';
import { safeReadJsonFile } from './json-utils.js';
import { logger } from './logger.js';
import { normalizeUrl } from './url-utils.js';
import { getSandboxCliTokenFilePath, SANDBOX_RECONNECT_HINT, usesManagedSandboxCredential } from './sandbox-runtime.js';
import { ExternalCliTokenError, normalizeCliCredentialHost, readExternalCliToken } from './external-cli-token.js';

const CONFIG_DIR = path.join(process.env.HOME || os.homedir(), '.ae-cli');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export interface SandboxCliTokenEntry {
  url: string;
  token: string;
}

/** Candidate paths for sandbox-provisioned cli-token.json (read-only). */
function sandboxCliTokenCandidatePaths(): string[] {
  // An explicit execution context is exclusive, including when its file is missing.
  if (process.env.TE_AGENT_CLI_CONFIG_DIR !== undefined) {
    const directory = process.env.TE_AGENT_CLI_CONFIG_DIR;
    return path.isAbsolute(directory) ? [path.join(directory, 'cli-token.json')] : [];
  }
  const paths = [getSandboxCliTokenFilePath()];
  if (usesManagedSandboxCredential()) return paths;
  const homeFallback = path.join(process.env.HOME || os.homedir(), '.ae-config', 'cli-token.json');
  if (!paths.includes(homeFallback)) {
    paths.push(homeFallback);
  }
  return paths;
}

/**
 * Read sandbox-provisioned CLI token from disk.
 * The sandbox writes a pre-minted cli-token so ae-cli can authenticate without a user access token.
 */
export function readSandboxCliTokenEntry(host?: string): SandboxCliTokenEntry | null {
  for (const file of sandboxCliTokenCandidatePaths()) {
    if (!fs.existsSync(file)) continue;
    try {
      const data = safeReadJsonFile(file);
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const url = data.url;
        const token = data.token ?? data['cli-token'];
        if (typeof url === 'string' && url && typeof token === 'string' && token) {
          // Legacy terminals use opaque tokens. Isolated task credentials require a CLI token.
          if (data.blocked !== undefined || !/^[!-~]+$/.test(token)) return null;
          if (process.env.TE_AGENT_CLI_CONFIG_DIR !== undefined && !token.startsWith('cli_')) return null;
          const target = normalizeCliCredentialHost(url);
          if (host && normalizeCliCredentialHost(normalizeUrl(host)) !== target) return null;
          return { url: target, token };
        }
      }
    } catch {}
  }
  return null;
}

/**
 * Read the token mapping from sandbox-provisioned cli-token.json (read-only; ae-cli never writes it).
 */
export function forceMigrateFromFallback(): Record<string, string> | null {
  const entry = readSandboxCliTokenEntry();
  if (!entry) return null;
  return { [entry.url]: entry.token };
}

/** Never send an Agent-provisioned credential to a different host. */
export function getFallbackCliToken(hostUrl: string): string | null {
  return readSandboxCliTokenEntry(hostUrl)?.token ?? null;
}

export function requireSandboxCliCredential(host?: string): SandboxCliTokenEntry {
  const entry = readSandboxCliTokenEntry(host);
  if (!entry) {
    throw new ExternalCliTokenError(
      'The current sandbox session CLI credential is unavailable or does not match the requested host.',
      'SANDBOX_CLI_CREDENTIAL_UNAVAILABLE', SANDBOX_RECONNECT_HINT,
    );
  }
  return entry;
}

export interface HostEntry {
  label: string;
}

export interface ConfiguredHost {
  url: string;
  label: string;
  active: boolean;
}

export interface TeConfig {
  activeHost: string;  // Full URL, e.g. https://ta.thinkingdata.cn
  hosts: Record<string, HostEntry>;  // Keyed by full URL
}

function ensureDir(): void {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

function dedupeNormalizedHosts(config: TeConfig): TeConfig {
  const hosts: Record<string, HostEntry> = {};
  for (const [url, entry] of Object.entries(config.hosts)) {
    const key = normalizeUrl(url);
    if (!hosts[key]) {
      hosts[key] = entry;
    }
  }
  return {
    activeHost: config.activeHost ? normalizeUrl(config.activeHost) : '',
    hosts,
  };
}

function configNeedsNormalization(config: TeConfig): boolean {
  if (config.activeHost && normalizeUrl(config.activeHost) !== config.activeHost) return true;
  const keys = Object.keys(config.hosts);
  if (keys.some(url => normalizeUrl(url) !== url)) return true;
  return new Set(keys.map(normalizeUrl)).size !== keys.length;
}

export function loadConfig(): TeConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = safeReadJsonFile(CONFIG_FILE);
      // Migrate from old format (defaultHost without protocol)
      if (raw.defaultHost && !raw.activeHost) {
        const migrated = dedupeNormalizedHosts(migrateConfig(raw));
        saveConfig(migrated);
        return migrated;
      }
      const rawConfig = raw as TeConfig;
      if (configNeedsNormalization(rawConfig)) {
        const config = dedupeNormalizedHosts(rawConfig);
        saveConfig(config);
        return config;
      }
      return rawConfig;
    }
  } catch (err: any) {
    logger.error(`Error loading config: ${err.message}`);
    console.error(`Error loading config: ${err.message}`);
  }
  return { activeHost: '', hosts: {} };
}

function migrateConfig(old: any): TeConfig {
  const hosts: Record<string, HostEntry> = {};
  const oldHost = old.defaultHost as string;
  if (old.hosts) {
    for (const [key, val] of Object.entries(old.hosts)) {
      const url = normalizeUrl(key.startsWith('http') ? key : `https://${key}`);
      hosts[url] = val as HostEntry;
    }
  }
  const activeHost = normalizeUrl(oldHost.startsWith('http') ? oldHost : `https://${oldHost}`);
  if (!hosts[activeHost]) {
    hosts[activeHost] = { label: 'default' };
  }
  return { activeHost, hosts };
}

export function saveConfig(config: TeConfig): void {
  ensureDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  logger.info(`Config saved: activeHost=${config.activeHost}, hosts=${Object.keys(config.hosts).length}`);
}

export function getActiveHost(): string {
  const externalHost = readExternalCliToken()?.url;
  if (externalHost) return externalHost;
  if (usesManagedSandboxCredential()) return requireSandboxCliCredential().url;
  const sandboxHost = readSandboxCliTokenEntry()?.url;
  if (sandboxHost) return sandboxHost;
  const config = loadConfig();
  return config.activeHost || '';
}

export function setActiveHost(url: string): void {
  url = normalizeUrl(url);
  const config = loadConfig();
  if (!config.hosts[url]) {
    throw new Error(`Host ${url} is not in the configured hosts list. Add it first.`);
  }
  config.activeHost = url;
  saveConfig(config);
}

export function addHost(url: string, label: string): void {
  url = normalizeUrl(url);
  label = normalizeLabel(label);
  const config = loadConfig();
  assertUniqueHostLabel(config, label, url);
  config.hosts[url] = { label };
  if (!config.activeHost) {
    config.activeHost = url;
  }
  saveConfig(config);
}

export function updateHostLabel(url: string, label: string): void {
  url = normalizeUrl(url);
  label = normalizeLabel(label);
  const config = loadConfig();
  if (!config.hosts[url]) {
    throw new Error(`Host is not configured: ${url}`);
  }
  assertUniqueHostLabel(config, label, url);
  config.hosts[url].label = label;
  saveConfig(config);
}

function normalizeLabel(label: string): string {
  const normalized = label.trim();
  if (!normalized) {
    throw new Error('Label cannot be empty.');
  }
  return normalized;
}

function assertUniqueHostLabel(config: TeConfig, label: string, excludeUrl: string): void {
  const duplicate = Object.entries(config.hosts).find(([url, entry]) => url !== excludeUrl && entry.label === label);
  if (duplicate) {
    throw new Error(`Label already exists: ${label}. Rename the existing label first: ${duplicate[0]}`);
  }
}

export function removeHost(url: string): void {
  url = normalizeUrl(url);
  const config = loadConfig();
  delete config.hosts[url];
  if (config.activeHost === url) {
    const remaining = Object.keys(config.hosts);
    config.activeHost = remaining.length > 0 ? remaining[0] : '';
  }
  saveConfig(config);
}

export function listHosts(): ConfiguredHost[] {
  const config = loadConfig();
  return Object.entries(config.hosts).map(([url, entry]) => ({
    url,
    label: entry.label,
    active: url === config.activeHost,
  }));
}

export type HostSelectorResult =
  | { status: 'found'; host: ConfiguredHost }
  | { status: 'duplicate-label'; matches: ConfiguredHost[] }
  | { status: 'not-found'; hosts: ConfiguredHost[] };

export function resolveHostSelector(env: string): HostSelectorResult {
  const raw = env.trim();
  const selector = raw.startsWith('http://') || raw.startsWith('https://')
    ? normalizeUrl(raw)
    : raw;
  const hosts = listHosts();
  const byUrl = hosts.find(host => host.url === selector);
  if (byUrl) return { status: 'found', host: byUrl };

  const byLabel = hosts.filter(host => host.label === raw);
  if (byLabel.length === 1) return { status: 'found', host: byLabel[0] };
  if (byLabel.length > 1) return { status: 'duplicate-label', matches: byLabel };
  return { status: 'not-found', hosts };
}

export function getConfigDir(): string {
  return CONFIG_DIR;
}

/**
 * Extract hostname (with port) from a full URL for use in osascript Chrome tab matching.
 * e.g. "https://ta.thinkingdata.cn:8080" → "ta.thinkingdata.cn:8080"
 */
export function extractHostname(fullUrl: string): string {
  try {
    const u = new URL(fullUrl);
    return u.host;
  } catch {
    return fullUrl;
  }
}
