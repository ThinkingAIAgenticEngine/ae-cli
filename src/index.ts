import { kbExecutionContextRequired, readKbExecutionContext } from "./core/kb-read-context.js";
import { Command as CommanderCommand, Option } from 'commander';
import { createRequire } from 'module';
import { constants as osConstants } from 'node:os';
import { runHostCompatCheck } from './core/compat-check.js';
import { resumeSyncedCommand } from './core/resume-command.js';
import { runFeatureConfigCheck } from './core/feature-config-check.js';
import { getLocalCliPackageInfo } from './core/package-info.js';
import { AE_CLI_SUPPORT_HELP } from './core/host-guidance.js';
import { parseProgram } from './framework/program-lifecycle.js';
import { printError } from './framework/output.js';
import { optionConsumesValue, registerRequestedCommands } from './framework/command-routing.js';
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

// Import domain commands via on-demand routing in ./framework/command-routing.ts.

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
  if (args.length === 1 && (args[0] === '--version' || args[0] === '-V')) {
    process.stdout.write(`${version}\n`);
    return;
  }
  const kbIndex = args.indexOf('kb');
  const executionQuery = kbExecutionContextRequired() && kbIndex >= 0 && ['+list', '+index', '+grep', '+read'].includes(args[kbIndex + 1]);
  if (executionQuery) readKbExecutionContext();
  const helpRequested = isHelpInvocation(args);
  const onboardingInvocation = isOnboardingInvocation(args);
  const offlinePageCommand = isOfflinePageCommand(args);
  setExternalCliTokenFile(globalOptionValue(process.argv.slice(2), '--cli-token-file'));
  if (!offlinePageCommand && !executionQuery && !helpRequested && !onboardingInvocation && !process.argv.slice(2).some((arg) => ['--version', '-V'].includes(arg))) {
    readExternalCliToken(globalOptionValue(process.argv.slice(2), '--host'));
  }
  const pkgInfo = getLocalCliPackageInfo();
  const skipStartupChecks = shouldSkipStartupChecks(args);
  if (!offlinePageCommand && !executionQuery && !helpRequested && !onboardingInvocation && !skipStartupChecks) {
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
      const synchronization = compat.direction === 'skills'
        ? `Skills synchronization for ae-cli ${compat.expected}`
        : `${compat.skillsSkipped ? 'CLI' : 'CLI and Skills'} synchronization from ${compat.current} to ${compat.expected}`;
      printError(
        'config',
        `${synchronization} succeeded, but the synchronized CLI could not be started. The requested command was not executed.`,
        `Re-run the previous command to use the synchronized ${compat.skillsSkipped ? 'CLI' : 'CLI and Skills'}.`,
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
  if (!offlinePageCommand && !executionQuery && !helpRequested && !onboardingInvocation && !skipStartupChecks) {
    await runFeatureConfigCheck(globalOptionValue(args, '--host'));
  }

  program.command('heari').description('Run user research in a HearI workspace (Node.js 22+)');
  await registerRequestedCommands(program, args);
  if (!offlinePageCommand && !executionQuery) configureBusinessCommands(program, { hostOverride: globalOptionValue(process.argv.slice(2), '--host') });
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


function isOfflinePageCommand(args: string[]): boolean {
  const route: string[] = [];
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--') break;
    if (token === '--dry-run') {
      dryRun = true;
    } else if (optionConsumesValue(token) || ['--query', '--workspace-id', '--conversation-id', '--space'].includes(token)) {
      i++;
    } else if (!token.startsWith('-') && route.length < 3) {
      route.push(token);
    }
  }
  const command = route.join(' ');
  return command === 'workspace view validate' || command === 'workspace page scaffold'
    || (command === 'workspace page read-evidence' && dryRun);
}
