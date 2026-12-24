import fs from 'fs';
import path from 'path';
import { createHash } from 'node:crypto';
import { getActiveHost, getConfigDir } from './config.js';
import { peekCliToken } from './cli-token.js';
import { usesManagedSandboxCredential } from './sandbox-runtime.js';
import { internalCallSourceHeaders } from './internal-call-source.js';
import { shouldSkipUpdateCheck } from './update-check.js';
import {
  evaluateCompat,
  formatCompatNotice,
  formatPinCommands,
  type CompatVerdict,
} from './version-compat.js';
import {
  autoSyncDirection,
  friendlyVersionSyncFailure,
  getPendingSkillsTarget,
  installVersion,
  isAutoSyncTargetEligible,
  isPublicAeCliPackage,
  isRegularCliVersion,
  recordVersionSyncResult,
  reserveAutoAttempt,
  type VersionSyncStage,
} from './version-sync.js';
import { normalizeUrl } from './url-utils.js';
import { rememberKbAutoDiscoveryFeature } from './feature-config.js';
import { externalCliTokenRequestOptions, readExternalCliToken } from './external-cli-token.js';
import { normalizeBusinesses, type BusinessStates } from './businesses.js';
import { rememberBusinessConfig } from './business-config.js';
import { canManageGlobalSkills } from './local-skill-context.js';
import { isManagedSkillSyncDisabled } from './managed-skill-preference.js';
import { isBusinessSkillContextCurrent, reserveBusinessSkillContext } from './business-skill-sync.js';
import { beginBusinessSkillRefresh, isBusinessSkillRefreshCurrent, syncRefreshedBusinessSkills } from './business-skill-refresh.js';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const NOTIFY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;
const CLI_CONFIG_PATH = '/v1/ta/cli/config';
const NATIVE_FETCH = globalThis.fetch;

export interface CompatHostCache {
  host: string;
  localVersion: string;
  expectedVersion: string;
  clusterVersion: string;
  lastFetchedAt: string;
  lastNotifiedAt?: string;
}

export interface CompatCheckStore {
  hosts: Record<string, CompatHostCache>;
}

export interface CompatPackageInfo {
  name: string;
  version: string;
}

export interface UpdateNotice {
  command: string;
  current: string;
  expected: string;
  cluster: string;
  reason: CompatVerdict['kind'] | 'skills_pending';
  state?: 'prompt_only' | 'auto_sync_failed' | 'skills_pending';
  stage?: VersionSyncStage;
  message: string;
}

export type HostCompatCheckResult =
  | { status: 'continue' }
  | {
      status: 'synced';
      current: string;
      expected: string;
      cluster: string;
      direction: 'upgrade' | 'downgrade' | 'switch' | 'skills';
      entrypoint?: string;
      skillsSkipped?: true;
    };

function cacheFilePath(): string {
  return path.join(getConfigDir(), 'compat-check.json');
}

function readStore(): CompatCheckStore {
  try {
    const file = cacheFilePath();
    if (!fs.existsSync(file)) return { hosts: {} };
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as CompatCheckStore;
    if (!raw || typeof raw !== 'object' || !raw.hosts) return { hosts: {} };
    return raw;
  } catch {
    return { hosts: {} };
  }
}

function writeStore(store: CompatCheckStore): void {
  try {
    const dir = getConfigDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(cacheFilePath(), JSON.stringify(store, null, 2));
  } catch {
    // ignore
  }
}

function hostKey(host: string): string {
  return normalizeUrl(host);
}

export function isCompatCacheStale(entry: CompatHostCache | undefined, now = Date.now()): boolean {
  if (typeof entry?.lastFetchedAt !== 'string') return true;
  const age = now - Date.parse(entry.lastFetchedAt);
  return !Number.isFinite(age) || age < 0 || age >= CHECK_INTERVAL_MS;
}

export function shouldNotifyCompat(entry: CompatHostCache | undefined, now = Date.now()): boolean {
  if (!entry?.lastNotifiedAt) return true;
  const age = now - new Date(entry.lastNotifiedAt).getTime();
  return age >= NOTIFY_INTERVAL_MS;
}

export function shouldSkipCompatCheck(argv: string[] = process.argv): boolean {
  if (process.env.AE_CLI_NO_COMPAT_CHECK === '1') return true;
  if (usesManagedSandboxCredential()) return true;
  return shouldSkipUpdateCheck(argv);
}

function rootCommand(argv: string[]): string | undefined {
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') return undefined;
    if (token.startsWith('-')) {
      if (
        !token.includes('=')
        && ['--host', '--cli-token-file', '--mcp-url', '--format', '--jq'].includes(token)
      ) {
        i += 1;
      }
      continue;
    }
    return token;
  }
  return undefined;
}

export function shouldSkipAutoSync(argv: string[] = process.argv): boolean {
  const command = rootCommand(argv);
  return command === 'update' || command === 'install' || command === 'auth' || command === 'config';
}

type CliConfigPayload = {
  businesses?: unknown;
  versions?: {
    clusterVersion?: string;
    aeCliVersion?: string;
    cluster_version?: string;
    ae_cli_version?: string;
  };
  features?: {
    projectSemanticKbAutoDiscovery?: boolean;
  };
};

export interface CliConfigResult {
  clusterVersion: string | null;
  aeCliVersion: string | null;
  projectSemanticKbAutoDiscovery?: boolean;
  businesses?: BusinessStates;
}

export async function fetchCliConfig(
  host: string,
  cliToken: string,
  signal?: AbortSignal,
): Promise<CliConfigResult | null> {
  const url = new URL(CLI_CONFIG_PATH, host.endsWith('/') ? host : `${host}/`);
  const external = readExternalCliToken(host)?.token === cliToken;
  if (!external) url.searchParams.set('cli-token', cliToken);
  const controller = new AbortController();
  let agent: { destroy(): Promise<void> } | undefined;
  let cleanup: Promise<void> | undefined;
  const destroy = (): Promise<void> => (agent ? (cleanup ??= agent.destroy().catch(() => {})) : Promise.resolve());
  const abort = () => { controller.abort(); void destroy(); };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timer = setTimeout(() => {
    controller.abort();
    void destroy();
  }, FETCH_TIMEOUT_MS);
  let resp: Response | undefined;
  try {
    let transportFetch = globalThis.fetch;
    if (transportFetch === NATIVE_FETCH) {
      // Abort alone may leave a TLS handshake alive until the default connection timeout.
      // Bundled CommonJS chunks expose module.exports on default rather than named exports.
      const undiciMod = await import('undici');
      const { Agent, fetch: undiciFetch } = undiciMod.default ?? undiciMod;
      agent = new Agent({ connect: { timeout: FETCH_TIMEOUT_MS } });
      transportFetch = undiciFetch as unknown as typeof globalThis.fetch;
    }
    const options = {
      ...(agent ? { dispatcher: agent } : {}),
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(external ? { 'cli-token': cliToken } : {}), ...internalCallSourceHeaders() },
      ...externalCliTokenRequestOptions(url.toString()),
      ...(signal ? { redirect: 'error' as const } : {}),
    };
    // Use the same Undici implementation for fetch and its dispatcher.
    resp = await transportFetch(url.toString(), options);
    if (!resp.ok) return null;
    const body = (await resp.json()) as { data?: CliConfigPayload } & CliConfigPayload;
    const data = body.data ?? body;
    const versions = data.versions;
    if (!versions) return null;
    const clusterVersion =
      versions.clusterVersion ?? versions.cluster_version ?? null;
    const aeCliVersion = versions.aeCliVersion ?? versions.ae_cli_version ?? null;
    return {
      clusterVersion: clusterVersion?.trim() || null,
      aeCliVersion: aeCliVersion?.trim() || null,
      ...(data.businesses && typeof data.businesses === 'object' && !Array.isArray(data.businesses)
        ? { businesses: normalizeBusinesses(data.businesses) }
        : {}),
      ...(typeof data.features?.projectSemanticKbAutoDiscovery === 'boolean'
        ? { projectSemanticKbAutoDiscovery: data.features.projectSemanticKbAutoDiscovery }
        : {}),
    };
  } catch {
    signal?.throwIfAborted();
    return null;
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(timer);
    // Start destroying our own connections before awaiting an unread response body.
    const destroyed = destroy();
    if (resp?.body && !resp.bodyUsed) await Promise.allSettled([resp.body.cancel(), destroyed]);
    else await destroyed;
  }
}

function printNotice(text: string): void {
  process.stderr.write(`${text}\n`);
}

/** True when stdout/stderr is not a TTY (Agent shells, pipes, CI capture). */
export function isNonInteractiveOutput(): boolean {
  return !process.stdout.isTTY || !process.stderr.isTTY;
}

/** Last computed host-compat notice for this process (JSON `_notice` / Agent stdout). */
let pendingHostCompatNotice: string | undefined;
let pendingUpdateNotice: UpdateNotice | undefined;

export function getPendingHostCompatNotice(): string | undefined {
  return pendingHostCompatNotice;
}

export function getPendingUpdateNotice(): UpdateNotice | undefined {
  return pendingUpdateNotice;
}

export function getCachedCompatForHost(host: string): CompatHostCache | undefined {
  return readStore().hosts[hostKey(host)];
}

/** Build pin hint lines when capability is missing (uses cache if present). */
export function formatCapabilityMissCompatHint(host?: string): string | undefined {
  if (shouldSkipCompatCheck()) return undefined;
  const active = host || getActiveHost();
  if (!active) {
    return (
      'This capability may be missing on the current private cluster. ' +
      'Update cluster components to the latest version, or pin this machine to the environment ae-cli version.'
    );
  }
  const cached = getCachedCompatForHost(active);
  if (cached?.expectedVersion) {
    const pins = formatPinCommands(cached.expectedVersion);
    if (pins.length > 0) {
      return [
        `Host may be older than this CLI (environment ae-cli ${cached.expectedVersion}, cluster ${cached.clusterVersion || '?'}).`,
        `Update cluster components to the latest version, or pin locally:`,
        ...pins.map((c) => `  ${c}`),
      ].join('\n');
    }
    return [
      `Host may be older than this CLI (environment ae-cli ${cached.expectedVersion}, cluster ${cached.clusterVersion || '?'}).`,
      `No public GitHub/npm release matches that environment version; update cluster components to the latest version instead of pinning.`,
    ].join('\n');
  }
  return (
    'This capability may be missing on the current private cluster. ' +
    'Update cluster components to the latest version, or pin this machine CLI + skills to the environment version ' +
    '(see ae-cli host compat notices after auth login).'
  );
}

function setUpdateNotice(
  pkg: CompatPackageInfo,
  expected: string,
  cluster: string,
  verdict: CompatVerdict,
  state: UpdateNotice['state'],
  stage?: VersionSyncStage,
  message?: string,
): void {
  pendingHostCompatNotice = undefined;
  pendingUpdateNotice = {
    command: 'ae-cli update',
    current: pkg.version,
    expected,
    cluster,
    reason:
      verdict.kind === 'ok' && state === 'skills_pending'
        ? 'skills_pending'
        : verdict.kind,
    state,
    ...(stage ? { stage } : {}),
    message:
      message
      ?? `Current ae-cli is ${pkg.version}; this host requires ${expected}. Run: ae-cli update`,
  };
}

async function refreshAndMaybeNotify(
  host: string,
  pkg: CompatPackageInfo,
  allowAutoSync: boolean,
  synchronizeSkills: boolean,
): Promise<HostCompatCheckResult> {
  const token = peekCliToken(host);
  if (!token) return { status: 'continue' };

  const store = readStore();
  const key = hostKey(host);
  const existing = store.hosts[key];
  const isCurrentLocalIdentity = (): boolean => {
    try {
      return canManageGlobalSkills()
        && normalizeUrl(getActiveHost()) === key
        && peekCliToken(host) === token;
    } catch { return false; }
  };

  let expected = existing?.expectedVersion;
  let cluster = existing?.clusterVersion;
  let fetchedAt = existing?.lastFetchedAt;

  if (isCompatCacheStale(existing)) {
    const checkLocalIdentity = isManagedSkillSyncDisabled() && isCurrentLocalIdentity();
    const refresh = beginBusinessSkillRefresh(host, token, synchronizeSkills && allowAutoSync);
    const remote = await fetchCliConfig(host, token);
    if (!isBusinessSkillRefreshCurrent(refresh) || (checkLocalIdentity && !isCurrentLocalIdentity())) {
      return { status: 'continue' };
    }
    if (remote) {
      rememberKbAutoDiscoveryFeature(host, token, remote.projectSemanticKbAutoDiscovery ?? false);
      rememberBusinessConfig(host, token, remote.businesses);
      syncRefreshedBusinessSkills(refresh, remote.businesses);
    }
    if (!remote?.aeCliVersion) {
      return { status: 'continue' };
    }
    expected = remote.aeCliVersion;
    cluster = remote.clusterVersion ?? '';
    fetchedAt = new Date().toISOString();
    store.hosts[key] = {
      host: key,
      localVersion: pkg.version,
      expectedVersion: expected,
      clusterVersion: cluster,
      lastFetchedAt: fetchedAt,
      lastNotifiedAt: existing?.lastNotifiedAt,
    };
    writeStore(store);
  }

  if (!expected) return { status: 'continue' };

  let verdict: CompatVerdict = evaluateCompat(pkg.version, expected, cluster);
  let pendingSkills = !isManagedSkillSyncDisabled() && getPendingSkillsTarget(host) === expected;
  if (verdict.kind === 'ok' && !pendingSkills) {
    pendingHostCompatNotice = undefined;
    pendingUpdateNotice = undefined;
    return { status: 'continue' };
  }

  let entry = store.hosts[key] ?? {
    host: key,
    localVersion: pkg.version,
    expectedVersion: expected,
    clusterVersion: cluster || '',
    lastFetchedAt: fetchedAt || new Date().toISOString(),
  };

  entry.localVersion = pkg.version;
  entry.expectedVersion = expected;
  entry.clusterVersion = cluster || entry.clusterVersion;

  const canAutoSync =
    allowAutoSync
    && isPublicAeCliPackage(pkg.name)
    && isRegularCliVersion(pkg.version)
    && isAutoSyncTargetEligible(expected);

  if (canAutoSync) {
    const localIdentity = isCurrentLocalIdentity();
    const context = localIdentity && !isManagedSkillSyncDisabled()
      ? { host, tokenFingerprint: createHash('sha256').update(token).digest('hex') }
      : undefined;
    // A newer refresh or identity change must supersede a slow confirmation.
    const generation = context ? reserveBusinessSkillContext(context) : undefined;
    // Never mutate a global installation from a cached target alone.
    const confirmed = await fetchCliConfig(host, token);
    const remainsCurrent = context && generation
      ? isBusinessSkillContextCurrent({ ...context, generation, isCurrentContext: isCurrentLocalIdentity })
      : !localIdentity || isCurrentLocalIdentity();
    if (!remainsCurrent) return { status: 'continue' };
    if (confirmed) {
      rememberKbAutoDiscoveryFeature(host, token, confirmed.projectSemanticKbAutoDiscovery ?? false);
      rememberBusinessConfig(host, token, confirmed.businesses);
      if (context && generation && synchronizeSkills) {
        syncRefreshedBusinessSkills({ ...context, generation, isCurrentContext: isCurrentLocalIdentity }, confirmed.businesses);
      }
    }
    if (confirmed?.aeCliVersion) {
      expected = confirmed.aeCliVersion;
      cluster = confirmed.clusterVersion ?? cluster ?? '';
      verdict = evaluateCompat(pkg.version, expected, cluster);
      pendingSkills = !isManagedSkillSyncDisabled() && getPendingSkillsTarget(host) === expected;
      entry = {
        ...entry,
        localVersion: pkg.version,
        expectedVersion: expected,
        clusterVersion: cluster || '',
        lastFetchedAt: new Date().toISOString(),
      };
      store.hosts[key] = entry;
      writeStore(store);

      if (verdict.kind === 'ok' && !pendingSkills) {
        pendingHostCompatNotice = undefined;
        pendingUpdateNotice = undefined;
        return { status: 'continue' };
      }

      if (isAutoSyncTargetEligible(expected)) {
        const attempt = reserveAutoAttempt(host, expected);
        if (attempt.allowed) {
          const direction =
            verdict.kind === 'ok' && pendingSkills
              ? 'skills'
              : autoSyncDirection(pkg.version, expected);
          const verb =
            direction === 'upgrade'
              ? 'upgrading'
              : direction === 'downgrade'
                ? 'downgrading'
                : direction === 'skills'
                  ? 'repairing'
                  : 'switching';
          const skillProgress = isManagedSkillSyncDisabled()
            ? 'global Skills will be preserved'
            : 'global Skills will be synchronized when this local context allows it';
          printNotice(
            `[ae-cli] Current version ${pkg.version}; this host requires ${expected}. `
            + `Automatically ${verb} the CLI installation; ${skillProgress}. Please wait...`,
          );
          const result = installVersion(expected, {
            skipCliInstall: verdict.kind === 'ok' && pendingSkills,
            progress: printNotice,
          });
          const globalSkillsSkipped = result.ok && result.report?.skills.status === 'skipped';
          if (globalSkillsSkipped && direction === 'skills') {
            if (!result.skipSkills) {
              printNotice('[ae-cli] Global Skills were not changed for this external-token or sandbox context. '
                + 'This command will continue; refresh Skills from a local signed-in environment.');
            }
            pendingHostCompatNotice = undefined;
            pendingUpdateNotice = undefined;
            return { status: 'continue' };
          }
          recordVersionSyncResult(host, expected, result);

          if (result.ok) {
            printNotice(globalSkillsSkipped
              ? `[ae-cli] CLI changed from ${pkg.version} to ${expected}; global Skills were preserved. Starting the original command with the synchronized CLI...`
              : `[ae-cli] Synchronized to ${expected}. Starting the original command with the synchronized CLI...`);
            pendingHostCompatNotice = undefined;
            pendingUpdateNotice = undefined;
            return {
              status: 'synced',
              current: pkg.version,
              expected,
              cluster: cluster || '',
              direction,
              entrypoint: result.report?.cli.verified ? result.report.cli.entrypoint ?? undefined : undefined,
              ...(result.skipSkills ? { skillsSkipped: true as const } : {}),
            };
          }

          const state = result.skillsPending ? 'skills_pending' : 'auto_sync_failed';
          const friendlyCause = friendlyVersionSyncFailure(result);
          const failure =
            result.skillsPending
              ? `CLI switched to ${expected}, but Skills synchronization failed. `
                + `${friendlyCause} This command will continue; run ae-cli update after access is restored.`
              : `${friendlyCause} This command will continue; run ae-cli update after fixing access.`;
          printNotice(`[ae-cli] ${failure}`);
          setUpdateNotice(pkg, expected, cluster || '', verdict, state, result.stage, failure);
          entry.lastNotifiedAt = new Date().toISOString();
          store.hosts[key] = entry;
          writeStore(store);
          return { status: 'continue' };
        }
      }
    }
  }

  if (pendingSkills && isManagedSkillSyncDisabled()) pendingSkills = false;
  const notice =
    verdict.kind === 'ok' && pendingSkills
      ? `[ae-cli] CLI ${expected} is installed, but its Skills are not synchronized.\n`
        + '         Run: ae-cli update'
      : formatCompatNotice(verdict);
  if (!notice) return { status: 'continue' };

  // Human and Agent-facing update hint: once per 24h for each host.
  const dueForTip = shouldNotifyCompat(entry);
  if (!dueForTip) {
    pendingHostCompatNotice = undefined;
    pendingUpdateNotice = undefined;
    store.hosts[key] = entry;
    writeStore(store);
    return { status: 'continue' };
  }

  setUpdateNotice(
    pkg,
    expected,
    cluster || '',
    verdict,
    pendingSkills ? 'skills_pending' : 'prompt_only',
    undefined,
    pendingSkills
      ? `Skills for ae-cli ${expected} are not synchronized. Run: ae-cli update`
      : undefined,
  );
  printNotice(notice);
  entry.lastNotifiedAt = new Date().toISOString();
  store.hosts[key] = entry;
  writeStore(store);
  return { status: 'continue' };
}

/**
 * Host compat check (personal terminal / personal agent only).
 * Sandbox runtimes skip entirely. Await so tips land before command stdout.
 */
export async function runHostCompatCheck(
  pkg: CompatPackageInfo,
  hostOverride?: string,
  argv: string[] = process.argv,
): Promise<HostCompatCheckResult> {
  pendingHostCompatNotice = undefined;
  pendingUpdateNotice = undefined;
  if (shouldSkipCompatCheck(argv)) return { status: 'continue' };
  const host = hostOverride || getActiveHost();
  if (!host) return { status: 'continue' };
  try {
    return await refreshAndMaybeNotify(host, pkg, !shouldSkipAutoSync(argv), !hostOverride);
  } catch {
    // never block CLI
    return { status: 'continue' };
  }
}

/** Fire-and-forget wrapper (e.g. post-login); prefer {@link runHostCompatCheck} at startup. */
export function notifyIfHostCompat(pkg: CompatPackageInfo, hostOverride?: string): void {
  void runHostCompatCheck(pkg, hostOverride);
}
