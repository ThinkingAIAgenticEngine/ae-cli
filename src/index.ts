import { kbExecutionContextRequired, readKbExecutionContext } from "./core/kb-read-context.js";
import { Command as CommanderCommand, Option } from 'commander';
import { createRequire } from 'module';
import { constants as osConstants } from 'node:os';
import { registerCommands } from './framework/register.js';
import type { Command } from './framework/types.js';
import { runHostCompatCheck } from './core/compat-check.js';
import { resumeSyncedCommand } from './core/resume-command.js';
import { runFeatureConfigCheck } from './core/feature-config-check.js';
import { getLocalCliPackageInfo } from './core/package-info.js';
import { AE_CLI_SUPPORT_HELP } from './core/host-guidance.js';
import { registerTracking } from './commands/tracking/index.js';
import { parseProgram } from './framework/program-lifecycle.js';
import { printError } from './framework/output.js';
import { registerInstall } from './commands/install.js';
import { ExternalCliTokenError, readExternalCliToken, setExternalCliTokenFile } from './core/external-cli-token.js';
import { CliValidationError } from './core/errors.js';
import { configureBusinessCommands } from './framework/business-filter.js';
import { isOnboardingInvocation } from './core/onboarding/entrypoint.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');
const { version } = pkg;

const program = new CommanderCommand();

program
  .name('ae-cli')
  .version(version)
  .description('CLI tool for ThinkingAI (AE) analytics platform')
  .option('--host <url>', 'Override active AE host URL (e.g., https://ta.thinkingdata.cn)')
  .option('--cli-token-file <path>', 'Use a read-only JSON CLI token file containing url and token for this invocation')
  .option('--mcp-url <url>', 'Override MCP server URL (e.g., http://localhost/mcp/http/example)')
  .option('--format <format>', 'Output format: json | table', 'json')
  .option('--jq <expr>', 'jq 1.8 filter over command payload (via jq-wasm), applied before output envelope')
  .option(
    '--validate',
    'Optional: validate/normalize capability input only (gateway /validate). Use alone while fixing complex params/qp; do not stack with --dry-run',
    false,
  )
  .option(
    '--dry-run',
    'Optional: pre-execution preview without business logic (gateway /dry-run; other transports preview). Use alone to confirm a run; do not stack with --validate',
    false,
  )
  .option('--yes', 'Skip confirmation for high-risk write operations', false)
  .option('--no-update-check', 'Skip host compatibility checks', false)
  .addHelpText('after', AE_CLI_SUPPORT_HELP);

program.addOption(
  new Option('--agent-context <base64url-json>', 'Internal agent context payload for gateway telemetry')
    .hideHelp(),
);

// Import domain commands

/**
 * Log a failed lazy import to stderr (stdout stays reserved for the JSON
 * envelope) so a domain or registrar that fails to load is visible instead of
 * surfacing as a bare "unknown command".
 */
function warnLoadFailure(label: string, err: unknown): void {
  const reason = err instanceof Error ? err.message : String(err);
  process.stderr.write(`warning: failed to load ${label}: ${reason}\n`);
}

async function loadCommands(): Promise<Command[]> {
  const commands: Command[] = [];
  try {
    const teAnalysis = await import('./commands/te-analysis/index.js');
    commands.push(...teAnalysis.default);
  } catch (err) {
    warnLoadFailure('domain te-analysis', err);
  }
  try {
    const engage = await import('./commands/te-engage/index.js');
    commands.push(...engage.default);
  } catch (err) {
    warnLoadFailure('domain te-engage', err);
  }
  try {
    const experiment = await import('./commands/te-experiment/index.js');
    commands.push(...experiment.default);
  } catch (err) {
    warnLoadFailure('domain te-experiment', err);
  }
  try {
    const community = await import('./commands/te-community/index.js');
    commands.push(...community.default);
  } catch (err) {
    warnLoadFailure('domain te-community', err);
  }
  try {
    const dataops = await import('./commands/te-dataops/index.js');
    commands.push(...dataops.default);
  } catch (err) {
    warnLoadFailure('domain te-dataops', err);
  }
  try {
    const teKb = await import('./commands/te-kb/index.js');
    commands.push(...teKb.default);
  } catch (err) {
    warnLoadFailure('domain te-kb', err);
  }
  try {
    const teTeam = await import('./commands/te-team/index.js');
    commands.push(...teTeam.default);
  } catch (err) {
    warnLoadFailure('domain te-team', err);
  }
  try {
    const teAgent = await import('./commands/te-agent/index.js');
    commands.push(...teAgent.default);
  } catch (err) {
    warnLoadFailure('domain te-agent', err);
  }
  try {
    const memory = await import('./commands/memory/index.js');
    commands.push(...memory.default);
  } catch (err) {
    warnLoadFailure('domain memory', err);
  }
  const automation = await import('./commands/automation/index.js');
  commands.push(...automation.default);
  try {
    const things = await import('./commands/things/index.js');
    commands.push(...things.default);
  } catch (err) {
    warnLoadFailure('domain things', err);
  }
  try {
    const workspace = await import('./commands/workspace/index.js');
    commands.push(...workspace.default);
  } catch (err) {
    warnLoadFailure('domain workspace', err);
  }
  try {
    const teSystem = await import('./commands/te-system/index.js');
    commands.push(...teSystem.default);
  } catch (err) {
    warnLoadFailure('domain te-system', err);
  }
  try {
    const metadata = await import('./commands/metadata/index.js');
    commands.push(...metadata.default);
  } catch (err) {
    warnLoadFailure('domain metadata', err);
  }
  try {
    const personalSemanticPreference = await import('./commands/personal-semantic-preference/index.js');
    commands.push(...personalSemanticPreference.default);
  } catch (err) {
    warnLoadFailure('domain personal-semantic-preference', err);
  }
  try {
    const projectSemantic = await import('./commands/project-semantic/index.js');
    commands.push(...projectSemantic.default);
  } catch (err) {
    warnLoadFailure('domain project-semantic', err);
  }
  try {
    const dataIntegration = await import('./commands/data-integration/index.js');
    commands.push(...dataIntegration.default);
  } catch (err) {
    warnLoadFailure('domain data-integration', err);
  }
  try {
    const context = await import('./commands/context/index.js');
    commands.push(...context.default);
  } catch (err) {
    warnLoadFailure('domain context', err);
  }
  try {
    const aiMonitor = await import('./commands/ai-monitor/index.js');
    commands.push(...aiMonitor.default);
  } catch (err) {
    warnLoadFailure('domain ai-monitor', err);
  }
  try {
    const evaluation = await import('./commands/evaluation/index.js');
    commands.push(...evaluation.default);
  } catch (err) {
    warnLoadFailure('domain evaluation', err);
  }
  return commands;
}

// Register auth commands
async function registerAuthCommands(): Promise<void> {
  try {
    const { registerAuth } = await import('./commands/auth.js');
    registerAuth(program);
  } catch (err) {
    warnLoadFailure('auth commands', err);
  }
}

// Register config commands
async function registerConfigCommands(): Promise<void> {
  try {
    const { registerConfig } = await import('./commands/config.js');
    registerConfig(program);
  } catch (err) {
    warnLoadFailure('config commands', err);
  }
}

async function registerCapabilityCommands(): Promise<void> {
  try {
    const { registerCapability } = await import('./commands/capability/index.js');
    registerCapability(program);
  } catch (err) {
    warnLoadFailure('capability commands', err);
  }
}

// Register sync command (te-agent Skill / MCP push)
async function registerSyncCommand(): Promise<void> {
  try {
    const { registerSync } = await import('./commands/sync/index.js');
    registerSync(program);
  } catch (err) {
    warnLoadFailure('sync commands', err);
  }
}

// Register model command (te-agent settings.json model switch)
async function registerModelCommand(): Promise<void> {
  try {
    const { registerModel } = await import('./commands/model/index.js');
    registerModel(program);
  } catch (err) {
    warnLoadFailure('model commands', err);
  }
}

async function registerUpdateCommand(): Promise<void> {
  try {
    const { registerUpdate } = await import('./commands/update.js');
    registerUpdate(program);
  } catch (err) {
    warnLoadFailure('update commands', err);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'heari') {
    const { runHearI } = await import(new URL('../bin/heari.mjs', import.meta.url).href);
    process.exitCode = await runHearI(args.slice(1));
    return;
  }
  if (args.length === 1 && args[0] === '--runtime-capabilities') {
    process.stdout.write(JSON.stringify(require('../bin/runtime-capabilities.json')) + '\n');
    return;
  }
  const kbIndex = args.indexOf('kb');
  const executionQuery = kbExecutionContextRequired() && kbIndex >= 0 && ['+list', '+index', '+grep', '+read'].includes(args[kbIndex + 1]);
  if (executionQuery) readKbExecutionContext();
  const helpRequested = isHelpInvocation(args);
  const onboardingInvocation = isOnboardingInvocation(args);
  setExternalCliTokenFile(globalOptionValue(process.argv.slice(2), '--cli-token-file'));
  if (!executionQuery && !helpRequested && !onboardingInvocation && !process.argv.slice(2).some((arg) => ['--version', '-V'].includes(arg))) {
    readExternalCliToken(globalOptionValue(process.argv.slice(2), '--host'));
  }
  const pkgInfo = getLocalCliPackageInfo();
  const skipStartupChecks = shouldSkipStartupChecks(args);
  if (!executionQuery && !helpRequested && !onboardingInvocation && !skipStartupChecks) {
    const compat = await runHostCompatCheck(
      pkgInfo,
      globalOptionValue(process.argv.slice(2), '--host'),
    );
    if (compat.status === 'synced') {
      const resumed = await resumeSyncedCommand(compat.entrypoint);
      if (resumed.status === 'exited') {
        process.exitCode = resumed.code;
        return;
      }
      if (resumed.status === 'signaled') {
        process.exitCode = 128 + osConstants.signals[resumed.signal];
        process.kill(process.pid, resumed.signal);
        return;
      }
      const message =
        compat.direction === 'skills'
          ? `Skills synchronization for ae-cli ${compat.expected} succeeded, but the synchronized CLI could not be started. The requested command was not executed.`
          : `CLI and Skills synchronization from ${compat.current} to ${compat.expected} succeeded, but the synchronized CLI could not be started. The requested command was not executed.`;
      printError(
        'config',
        message,
        'Re-run the previous command to use the synchronized CLI and Skills.',
        'AE_CLI_VERSION_SYNCED',
        {
          current: compat.current,
          expected: compat.expected,
          cluster: compat.cluster,
          direction: compat.direction,
          versionSyncSucceeded: true,
          originalCommandExecuted: false,
          retryOriginalCommand: true,
        },
        { log: false },
      );
      process.exitCode = 1;
      return;
    }
  }
  if (!executionQuery && !helpRequested && !onboardingInvocation && !skipStartupChecks) {
    await runFeatureConfigCheck(globalOptionValue(args, '--host'));
  }

  const commands = await loadCommands();
  registerCommands(program, commands);
  await registerAuthCommands();
  await registerConfigCommands();
  await registerCapabilityCommands();
  await registerSyncCommand();
  await registerModelCommand();
  await registerUpdateCommand();
  program.command('heari').description('Run user research in a HearI workspace (Node.js 22+)');
  registerInstall(program);
  registerTracking(program);
  if (!executionQuery) configureBusinessCommands(program, { hostOverride: globalOptionValue(process.argv.slice(2), '--host') });
  rejectUnknownHelpCommandPath(program, process.argv.slice(2));
  await parseProgram(program);
}

function isHelpInvocation(args: string[]): boolean {
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) return true;
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--') return false;
    if (token.startsWith('-')) {
      if (optionConsumesValue(token)) index += 1;
      continue;
    }
    if (token === 'help') return true;
  }
  return false;
}

try {
  await main();
} catch (error) {
  if (!(error instanceof ExternalCliTokenError) && !(error instanceof CliValidationError)) throw error;
  printError(error instanceof ExternalCliTokenError ? 'config' : 'validation', error.message, error.hint, error.code);
  process.exitCode = 1;
}

function rejectUnknownHelpCommandPath(root: CommanderCommand, args: string[]): void {
  if (!args.includes('--help') && !args.includes('-h')) {
    return;
  }

  let current = root;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--' || token === '--help' || token === '-h') {
      return;
    }
    if (token.startsWith('-')) {
      if (optionConsumesValue(token)) {
        i += 1;
      }
      continue;
    }

    const child = current.commands.find((cmd) => cmd.name() === token || cmd.aliases().includes(token));
    if (child) {
      current = child;
      continue;
    }

    if (current.commands.length > 0) {
      process.stderr.write(`error: unknown command '${token}'\n`);
      process.exit(1);
    }
  }
}

function optionConsumesValue(token: string): boolean {
  if (token.includes('=')) {
    return false;
  }
  return token === '--host'
    || token === '--cli-token-file'
    || token === '--mcp-url'
    || token === '--format'
    || token === '--jq'
    || token === '--agent-context';
}

function globalOptionValue(args: string[], option: string): string | undefined {
  let value: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') break;
    if (optionConsumesValue(token)) {
      const next = args[i + 1];
      if (next === undefined) {
        throw new CliValidationError(`${token} requires a value.`, { code: 'MISSING_OPTION_VALUE' });
      }
      if (token === option) value = next;
      i += 1;
    } else if (token.startsWith(`${option}=`)) value = token.slice(option.length + 1);
  }
  return value;
}

function shouldSkipStartupChecks(args: string[]): boolean {
  let auth = false;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') return false;
    if (token.startsWith('-')) {
      if (optionConsumesValue(token)) {
        i += 1;
      }
      continue;
    }
    if (auth) return token === 'login'; // Login checks the environment after authorization and save.
    if (token !== 'auth') return token === 'update' || token === 'install';
    auth = true;
  }
  return false;
}
