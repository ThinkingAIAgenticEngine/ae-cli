import type { Command as CommanderCommand } from 'commander';
import { registerCommands } from './register.js';
import type { Command } from './types.js';

const LOADERS = {
  'te-analysis': () => loadDomain('domain te-analysis', () => import('../commands/te-analysis/index.js')),
  'te-engage': () => loadDomain('domain te-engage', () => import('../commands/te-engage/index.js')),
  'te-experiment': () => loadDomain('domain te-experiment', () => import('../commands/te-experiment/index.js')),
  'te-community': () => loadDomain('domain te-community', () => import('../commands/te-community/index.js')),
  'te-dataops': () => loadDomain('domain te-dataops', () => import('../commands/te-dataops/index.js')),
  'te-kb': () => loadDomain('domain te-kb', () => import('../commands/te-kb/index.js')),
  'te-team': () => loadDomain('domain te-team', () => import('../commands/te-team/index.js')),
  'te-agent': () => loadDomain('domain te-agent', () => import('../commands/te-agent/index.js')),
  memory: () => loadDomain('domain memory', () => import('../commands/memory/index.js')),
  automation: () => loadDomain('domain automation', () => import('../commands/automation/index.js')),
  things: () => loadDomain('domain things', () => import('../commands/things/index.js')),
  workspace: () => loadDomain('domain workspace', () => import('../commands/workspace/index.js')),
  'te-system': () => loadDomain('domain te-system', () => import('../commands/te-system/index.js')),
  metadata: () => loadDomain('domain metadata', () => import('../commands/metadata/index.js')),
  'personal-semantic-preference': () =>
    loadDomain('domain personal-semantic-preference', () => import('../commands/personal-semantic-preference/index.js')),
  'project-semantic': () => loadDomain('domain project-semantic', () => import('../commands/project-semantic/index.js')),
  'data-integration': () => loadDomain('domain data-integration', () => import('../commands/data-integration/index.js')),
  context: () => loadDomain('domain context', () => import('../commands/context/index.js')),
  'ai-monitor': () => loadDomain('domain ai-monitor', () => import('../commands/ai-monitor/index.js')),
  evaluation: () => loadDomain('domain evaluation', () => import('../commands/evaluation/index.js')),
  'reg:auth': () => loadRegistrar('auth commands', async () => (await import('../commands/auth.js')).registerAuth),
  'reg:config': () => loadRegistrar('config commands', async () => (await import('../commands/config.js')).registerConfig),
  'reg:capability': () =>
    loadRegistrar('capability commands', async () => (await import('../commands/capability/index.js')).registerCapability),
  'reg:sync': () => loadRegistrar('sync commands', async () => (await import('../commands/sync/index.js')).registerSync),
  'reg:model': () => loadRegistrar('model commands', async () => (await import('../commands/model/index.js')).registerModel),
  'reg:update': () => loadRegistrar('update commands', async () => (await import('../commands/update.js')).registerUpdate),
  'reg:install': () => loadRegistrar('install commands', async () => (await import('../commands/install.js')).registerInstall),
  'reg:tracking': () =>
    loadRegistrar('tracking commands', async () => (await import('../commands/tracking/index.js')).registerTracking),
} as const satisfies Record<string, () => Promise<LoadedInstaller>>;

export type LoaderId = keyof typeof LOADERS;

export const ALL_LOADER_IDS = Object.keys(LOADERS) as readonly LoaderId[];

type LoadedInstaller =
  | { kind: 'domain'; commands: Command[] }
  | { kind: 'registrar'; register: (program: CommanderCommand) => void }
  | { kind: 'empty' };

// Map every top-level command/service name to the loader(s) that populate it.
// Shared top-level names ('tracking', 'system') include both contributing loaders.
export const TOP_LEVEL_COMMAND_LOADERS: Record<string, readonly LoaderId[]> = {
  'analysis-meta': ['te-analysis'],
  analysis: ['te-analysis'],
  'analysis-governance': ['te-analysis'],
  project: ['te-analysis'],
  tracking: ['te-analysis', 'reg:tracking'],
  system: ['te-analysis', 'te-system'],
  'engage-flow': ['te-engage'],
  'engage-task': ['te-engage'],
  'engage-setting': ['te-engage'],
  'engage-scene': ['te-engage'],
  'engage-activity': ['te-engage'],
  'engage-workbench': ['te-engage'],
  'engage-query': ['te-engage'],
  experiment: ['te-experiment'],
  community: ['te-community'],
  dataops_datatable: ['te-dataops'],
  dataops_flow: ['te-dataops'],
  dataops_integration: ['te-dataops'],
  dataops_operations: ['te-dataops'],
  dataops_repo: ['te-dataops'],
  dataops_ide: ['te-dataops'],
  kb: ['te-kb'],
  team: ['te-team'],
  agent: ['te-agent'],
  memory: ['memory'],
  automation: ['automation'],
  things: ['things'],
  workspace: ['workspace'],
  metadata: ['metadata'],
  'personal-semantic-preference': ['personal-semantic-preference'],
  'project-semantic': ['project-semantic'],
  'data-integration': ['data-integration'],
  context: ['context'],
  'ai-monitor': ['ai-monitor'],
  evaluation: ['evaluation'],
  auth: ['reg:auth'],
  config: ['reg:config'],
  capability: [
    'te-analysis',
    'te-engage',
    'te-experiment',
    'te-community',
    'metadata',
    'personal-semantic-preference',
    'project-semantic',
    'ai-monitor',
    'reg:capability',
  ],
  sync: ['reg:sync'],
  model: ['reg:model'],
  update: ['reg:update'],
  install: ['reg:install'],
};

// Exclude -h and --help so root help loads all commands even when a command name follows.
const ROOT_BOOLEAN_FLAGS = new Set([
  '--validate',
  '--dry-run',
  '--yes',
  '--no-update-check',
  '-V',
  '--version',
]);

const ROOT_VALUE_OPTIONS = new Set([
  '--host',
  '--cli-token-file',
  '--mcp-url',
  '--format',
  '--jq',
  '--agent-context',
]);

/**
 * Log a failed lazy import to stderr (stdout stays reserved for the JSON
 * envelope) so a domain or registrar that fails to load is visible instead of
 * surfacing as a bare "unknown command".
 */
function warnLoadFailure(label: string, err: unknown): void {
  const reason = err instanceof Error ? err.message : String(err);
  process.stderr.write(`warning: failed to load ${label}: ${reason}\n`);
}

export function optionConsumesValue(token: string): boolean {
  if (token.includes('=')) {
    return false;
  }
  return ROOT_VALUE_OPTIONS.has(token);
}

/**
 * Resolve the target top-level command from CLI argv (excluding node & script).
 * Returns undefined when routing should fall back to loading all domains
 * (e.g., root help, empty args, `--`, or an unknown flag before any command).
 */
export function resolveTargetTopLevelCommand(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') {
      return undefined;
    }
    if (token.startsWith('-')) {
      if (optionConsumesValue(token)) {
        if (args[i + 1] === undefined) return undefined;
        i += 1;
        continue;
      }
      const eqIndex = token.indexOf('=');
      if (eqIndex > 0 && ROOT_VALUE_OPTIONS.has(token.slice(0, eqIndex))) {
        continue;
      }
      if (ROOT_BOOLEAN_FLAGS.has(token)) {
        continue;
      }
      return undefined;
    }
    if (token === 'help') {
      const next = args[i + 1];
      return next && !next.startsWith('-') ? next : undefined;
    }
    return token;
  }
  return undefined;
}

async function loadDomain(label: string, importer: () => Promise<{ default: Command[] }>): Promise<LoadedInstaller> {
  try {
    const mod = await importer();
    return { kind: 'domain', commands: mod.default };
  } catch (err) {
    warnLoadFailure(label, err);
    return { kind: 'empty' };
  }
}

async function loadRegistrar(
  label: string,
  importer: () => Promise<(program: CommanderCommand) => void>,
): Promise<LoadedInstaller> {
  try {
    const register = await importer();
    return { kind: 'registrar', register };
  } catch (err) {
    warnLoadFailure(label, err);
    return { kind: 'empty' };
  }
}

export async function registerRequestedCommands(
  program: CommanderCommand,
  args: readonly string[],
  loaderIdsOverride?: readonly LoaderId[],
): Promise<readonly LoaderId[]> {
  const target = loaderIdsOverride ? undefined : resolveTargetTopLevelCommand(args);
  const mappedIds = target && Object.hasOwn(TOP_LEVEL_COMMAND_LOADERS, target)
    ? TOP_LEVEL_COMMAND_LOADERS[target]
    : undefined;
  const selectedIds = loaderIdsOverride ?? mappedIds ?? ALL_LOADER_IDS;

  const loaded = await Promise.all(selectedIds.map((id) => LOADERS[id]()));

  let pendingDomainCommands: Command[] = [];
  const flushDomainCommands = () => {
    if (pendingDomainCommands.length > 0) {
      registerCommands(program, pendingDomainCommands);
      pendingDomainCommands = [];
    }
  };

  for (const item of loaded) {
    if (item.kind === 'domain') {
      pendingDomainCommands.push(...item.commands);
    } else if (item.kind === 'registrar') {
      flushDomainCommands();
      item.register(program);
    }
  }
  flushDomainCommands();

  return selectedIds;
}
