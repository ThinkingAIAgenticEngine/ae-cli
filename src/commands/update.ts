import { Command } from 'commander';
import { peekCliToken } from '../core/cli-token.js';
import { getActiveHost } from '../core/config.js';
import { fetchCliConfig, getCachedCompatForHost, isCompatCacheStale } from '../core/compat-check.js';
import { missingAeHostHint } from '../core/host-guidance.js';
import {
  buildVersionInstallPlan,
  friendlyVersionSyncFailure,
  installVersion,
  recordVersionSyncResult,
  shouldSkipInstallationSkills,
} from '../core/version-sync.js';
import { printError, printOutput } from '../framework/output.js';
import { getLocalCliPackageInfo } from '../core/package-info.js';
import { exactVersion, installHost } from '../core/install-process.js';
import { rememberBusinessConfig } from '../core/business-config.js';
import type { InstallationOptions } from '../core/installation.js';
import { addSkillManagementOptions, getSkillManagementChoice, type SkillManagementFlags } from './skill-management-options.js';

const HOST_OPTION_DESC = 'Override active AE host URL (e.g., https://ta.thinkingdata.cn)';

type UpdateOptions = SkillManagementFlags & {
  host?: string;
  target?: string;
};

type UpdatePlan = {
  target: string;
  host?: string;
  commands: string[];
  skillsSources: Array<'installed-package'>;
};

export function registerUpdate(program: Command): void {
  const update = program
    .command('update')
    .description('Install the ae-cli and Skills version required by the current AE host')
    .option('--host <url>', HOST_OPTION_DESC)
    .option('--target <version>', 'Install a specific ae-cli version instead of reading the active host');
  addSkillManagementOptions(update)
    .action(async (opts: UpdateOptions) => {
      try {
        const target = await resolveTargetVersion(program, opts);
        if (!target) return;

        const host = resolveUpdateHost(program, opts);
        const skillManagement = getSkillManagementChoice(opts);
        if (program.opts().dryRun) {
          const skipSkills = shouldSkipInstallationSkills({ skillManagement });
          const plan = buildUpdatePlan(target, host, skipSkills ? 'skip' : skillManagement);
          await printOutput({ action: 'update', dryRun: true, ...plan }, program.opts().format || 'json', program.opts().jq);
          return;
        }

        const result = installVersion(target, {
          packageName: getLocalCliPackageInfo().name,
          skillManagement,
          progress: (message) => process.stderr.write(`${message}\n`),
        });
        if (host) {
          recordVersionSyncResult(host, target, result);
        }
        if (!result.ok) {
          const preferenceFailed = result.stage === 'skill_preference';
          const message = preferenceFailed
            ? `ae-cli ${target} was verified, but the local Skill preference could not be saved.`
            : result.skillsPending
              ? `ae-cli ${target} was installed, but Skills synchronization failed.`
              : `Could not install ae-cli ${target}.`;
          const retry = skillManagement || result.skipSkills ? 'Retry the same command.' : 'Retry with ae-cli update.';
          printError(
            'config',
            message,
            preferenceFailed ? result.message : `${result.message} ${friendlyVersionSyncFailure(result)} ${retry}`,
            'AE_CLI_UPDATE_FAILED',
            {
              target,
              stage: result.stage,
              cause: result.cause,
              skillsPending: result.skillsPending,
              installation: result.report,
            },
          );
          process.exitCode = 1;
          return;
        }
        await printOutput(
          {
            action: 'update',
            dryRun: false,
            ...buildUpdatePlan(target, host, result.skipSkills ? 'skip' : skillManagement),
            skillsSource: result.skillsSource,
            installation: result.report,
          },
          program.opts().format || 'json',
          program.opts().jq,
        );
      } catch {
        failUpdate('Could not prepare the update.', 'Use a valid --host and an exact --target version.');
      }
    });
}

async function resolveTargetVersion(program: Command, opts: UpdateOptions): Promise<string | null> {
  if (opts.target) {
    return validateTarget(opts.target);
  }

  const host = resolveUpdateHost(program, opts);
  if (!host) {
    failUpdate('No AE host configured.', missingAeHostHint('Alternatively, pass --target <version>.'));
    return null;
  }

  const token = peekCliToken(host);
  if (token) {
    const remote = await fetchCliConfig(host, token);
    if (remote) rememberBusinessConfig(host, token, remote.businesses);
    if (remote?.aeCliVersion) {
      return validateTarget(remote.aeCliVersion);
    }
  }

  const cached = getCachedCompatForHost(host);
  if (cached?.expectedVersion && !isCompatCacheStale(cached)) {
    return validateTarget(cached.expectedVersion);
  }

  if (!token) {
    failUpdate(
      'Could not determine the ae-cli version required by this host.',
      'Run: ae-cli auth login --host <url>, or pass --target <version>.',
    );
    return null;
  }

  failUpdate(
    'Could not determine the ae-cli version required by this host.',
    'Check the AE host connection and login, then retry. To install a known version, pass --target <version>.',
    'AE_CLI_UPDATE_CONFIG_UNAVAILABLE',
  );
  return null;
}

function validateTarget(version: string): string | null {
  try { return exactVersion(version); }
  catch {
    failUpdate('Invalid target version.', 'Expected an exact version like 6.0.49 or 6.1.9.');
    return null;
  }
}

function resolveUpdateHost(program: Command, opts: UpdateOptions): string | undefined {
  const raw = opts.host || program.opts().host || getActiveHost();
  return installHost(raw) ?? undefined;
}

function buildUpdatePlan(target: string, host: string | undefined, skillManagement?: InstallationOptions['skillManagement']): UpdatePlan {
  const installPlan = buildVersionInstallPlan(target, '<npm-root>', getLocalCliPackageInfo().name, skillManagement);
  return {
    target: installPlan.target,
    ...(host ? { host } : {}),
    commands: installPlan.commands,
    skillsSources: installPlan.skillsSources,
  };
}

function failUpdate(message: string, hint: string, code?: string): void {
  printError('config', message, hint, code);
  process.exitCode = 1;
}
