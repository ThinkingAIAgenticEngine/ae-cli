import { Command } from 'commander';
import { resolveHost } from '../core/auth.js';
import { normalizeUrl } from '../core/url-utils.js';
import { loadConfig, saveConfig, getFallbackCliToken, requireSandboxCliCredential } from '../core/config.js';
import { SANDBOX_RECONNECT_HINT, usesManagedSandboxCredential } from '../core/sandbox-runtime.js';
import { printOutput, printError } from '../framework/output.js';
import {
  clearCliTokenCache,
  mintCliToken,
  validateCliTokenOnServer,
  CliTokenValidationUnavailableError,
  type CliTokenValidationResult,
} from '../core/cli-token.js';
import { runHostCompatCheck } from '../core/compat-check.js';
import { invalidateBusinessSkillSynchronization, refreshEnvironmentAfterLogin } from '../core/environment-refresh.js';
import { environmentRefreshOutput } from './environment-output.js';
import { getLocalCliPackageInfo } from '../core/package-info.js';
import { logger } from '../core/logger.js';
import { PermissionError } from '../core/errors.js';
import { missingAeHostGuidance, missingAeHostHint } from '../core/host-guidance.js';
import { MultiselectCancelled, promptSingleSelect } from '../core/multiselect.js';
import { ExternalCliTokenError, readExternalCliToken, type ExternalCliToken } from '../core/external-cli-token.js';
import {
  runDeviceFlow,
  pollDeviceFlow,
  buildVerificationUrl,
  DeviceFlowUnsupportedError,
  type DeviceTokenResponse,
} from '../core/device-auth.js';
import { authorizeLoginDevice, resolveDeviceSessionRoute, resolveLegacyLoginBase } from '../core/login-device-flow.js';
import {
  activateCredential,
  assertCredentialsReadable,
  clearAllCredentials,
  getActiveCredential,
  listCredentials,
  removeActiveCredential,
  saveCredential,
  saveCredentialAfterLogin,
  updateCredentialMetadata,
  SecureStoreAuthError,
  CredentialStoreUnreadableError,
  type CredentialAccount,
  type StoredCredential,
} from '../core/secure-store.js';

const HOST_OPTION_DESC = 'Override active AE host URL (e.g., https://ta.thinkingdata.cn)';

type AuthHostOpts = { host?: string };

function shellArgument(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

type SetTokenOpts = AuthHostOpts & {
  add?: boolean;
  tokenStdin?: boolean;
};

type AccountSelectionItem = {
  value: string;
  label: string;
};

function getExplicitAuthHostOverride(program: Command, opts: AuthHostOpts): string | undefined {
  return opts.host || program.opts().host;
}

function resolveAuthHost(program: Command, opts: AuthHostOpts): string {
  return resolveHost(getExplicitAuthHostOverride(program, opts));
}

type ValidationState = {
  trusted: boolean;
  details: CliTokenValidationResult;
};

class CliCredentialSaveError extends Error {
  readonly code = 'CLI_CREDENTIAL_SAVE_FAILED';

  constructor(readonly hint: string) {
    super('AE authorization succeeded, but the CLI credential could not be saved locally.');
  }
}

async function validateWithLegacyFallback(
  host: string,
  cliToken: string,
  options: { allowLegacyTrust: boolean; signal?: AbortSignal },
): Promise<ValidationState> {
  const validate = async () => ({ trusted: false, details: await validateCliTokenOnServer(host, cliToken, options.signal) });
  try {
    return await validate();
  } catch (first) {
    // A transient proxy 404 can look like an old cluster. Require two matching legacy responses.
    if (!(first instanceof CliTokenValidationUnavailableError) || !first.legacySignal) throw first;
    logger.warn(`${first.message}; retrying validation once`);
    try {
      return await validate();
    } catch (second) {
      if (options.allowLegacyTrust && second instanceof CliTokenValidationUnavailableError
          && second.legacySignal === first.legacySignal) {
        logger.warn(`${second.message}; trusting the CLI token for compatibility`);
        return { trusted: true, details: {} };
      }
      throw second;
    }
  }
}

function printValidationUnavailable(error: CliTokenValidationUnavailableError): void {
  printError('auth', error.message, 'Retry when the CLI token validation service is available.', 'CLI_TOKEN_VALIDATION_UNAVAILABLE');
}

function injectedCredentialOptions(external: ExternalCliToken | undefined) {
  if (!external) return { allowLegacyTrust: false, invalidHint: SANDBOX_RECONNECT_HINT };
  if (external.taskContext) {
    return { allowLegacyTrust: false, invalidHint: 'Ask the runtime to refresh the managed execution credential before retrying.' };
  }
  return { allowLegacyTrust: true, invalidHint: 'Replace the external CLI token with a valid token for this host.' };
}

async function validateExistingCliToken(
  host: string,
  cliToken: string,
  options: { invalidHint?: string; allowLegacyTrust: boolean },
): Promise<ValidationState | undefined> {
  try {
    return await validateWithLegacyFallback(host, cliToken, options);
  } catch (error) {
    if (error instanceof CliTokenValidationUnavailableError) {
      printValidationUnavailable(error);
    } else if (error instanceof PermissionError) {
      printError('permission', error.message, error.hint, error.code);
    } else if (error instanceof SecureStoreAuthError) {
      printError('auth', error.message, options.invalidHint ?? `Run ae-cli auth login --host ${host} to reauthorize.`);
    } else {
      throw error;
    }
    process.exitCode = 1;
  }
}

async function readCliTokenFromStdin(): Promise<string> {
  let value = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) value += chunk;
  return value.trim();
}

export function promptHiddenCliToken(): Promise<string> {
  const stdin = process.stdin;
  const stderr = process.stderr;
  if (!stdin.isTTY || !stderr.isTTY) {
    return Promise.reject(new Error(
      'Interactive CLI token input requires a TTY. Pipe the token and add --token-stdin.',
    ));
  }

  return new Promise<string>((resolve, reject) => {
    let value = '';
    let settled = false;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stderr.write('CLI token: ');

    function cleanup() {
      if (settled) return;
      settled = true;
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stderr.write('\n');
    }

    function onData(chunk: string) {
      for (const key of chunk) {
        if (key === '\r' || key === '\n') {
          cleanup();
          resolve(value.trim());
          return;
        }
        if (key === '\x03' || key === '\x1B') {
          cleanup();
          reject(new Error('CLI token input cancelled.'));
          return;
        }
        if (key === '\x04') {
          cleanup();
          resolve(value.trim());
          return;
        }
        if (key === '\x7F' || key === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (key >= ' ') value += key;
      }
    }

    stdin.on('data', onData);
  });
}

/** After a successful login with an explicit --host, make that host the active one. */
export function activateHostAfterLogin(host: string, explicitHostOverride?: string): void {
  invalidateBusinessSkillSynchronization();
  if (!explicitHostOverride) return;
  const normalized = normalizeUrl(host);
  const config = loadConfig();
  if (!config.hosts[normalized]) config.hosts[normalized] = { label: normalized };
  config.activeHost = normalized;
  saveConfig(config);
  logger.info(`Active host set to ${normalized} after login`);
}

function accountOutput(account: CredentialAccount) {
  return {
    open_id: account.openId,
    login_name: account.loginName,
    user_name: account.userName,
  };
}

function credentialOutput(credential: StoredCredential, active: boolean) {
  return {
    credential_id: credential.id,
    active,
    ...(credential.account ? { account: accountOutput(credential.account) } : {}),
    cli_token: {
      ...(credential.cliTokenExpiresAt ? { expires_at: credential.cliTokenExpiresAt } : {}),
      ...(credential.lastRenewedOn ? { last_renewed_on: credential.lastRenewedOn } : {}),
    },
  };
}

export function buildAccountSelectionItems(
  credentials: StoredCredential[],
  activeCredentialId?: string,
): AccountSelectionItem[] {
  return credentials
    .filter((credential): credential is StoredCredential & { account: CredentialAccount } => Boolean(credential.account))
    .sort((left, right) => Number(right.id === activeCredentialId) - Number(left.id === activeCredentialId))
    .map((credential) => {
      const account = credential.account;
      const displayName = account.userName && account.userName !== account.loginName
        ? `${account.loginName} (${account.userName})`
        : account.loginName;
      const active = credential.id === activeCredentialId ? ' [active]' : '';
      return {
        value: account.openId,
        label: `${displayName} · ${account.openId}${active}`,
      };
    });
}

async function switchActiveAccount(
  program: Command,
  opts: AuthHostOpts & { account?: string },
): Promise<void> {
  const host = resolveAuthHost(program, opts);
  if (!host) {
    printError('config', 'No AE host configured.', missingAeHostHint());
    process.exitCode = 1;
    return;
  }

  let account = opts.account;
  if (!account) {
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
      printError(
        'validation',
        'Interactive account selection requires a TTY.',
        `Run: ae-cli auth list --host ${host}, then ae-cli auth use --host ${host} --account <login-name-or-open-id>`,
      );
      process.exitCode = 1;
      return;
    }

    const active = getActiveCredential(host);
    const items = buildAccountSelectionItems(listCredentials(host), active?.id);
    if (items.length === 0) {
      printError(
        'auth',
        `No stored accounts with identity metadata for ${host}.`,
        `Upgrade the AE server if needed, then run: ae-cli auth login --host ${host}`,
      );
      process.exitCode = 1;
      return;
    }

    try {
      account = await promptSingleSelect({
        title: `Select an account for ${host} (up/down: move, enter: select, q: cancel)`,
        items,
      });
    } catch (error) {
      if (error instanceof MultiselectCancelled) return;
      throw error;
    }
  }

  try {
    invalidateBusinessSkillSynchronization();
    const selected = activateCredential(host, account);
    clearCliTokenCache(host);
    const environment = await refreshEnvironmentAfterLogin(host);
    await printOutput({
      host,
      active: true,
      account: accountOutput(selected.account!),
      ...(environment ? { environment: environmentRefreshOutput(program, environment) } : {}),
    }, program.opts().format || 'json');
  } catch (error: any) {
    if (error instanceof CredentialStoreUnreadableError) throw error;
    printError('auth', error.message);
    process.exitCode = 1;
  }
}

/** Exchange the one-time login access token, then persist only the resulting CLI token. */
export async function persistDeviceTokens(
  host: string,
  tokens: DeviceTokenResponse,
  options: { add?: boolean; signal?: AbortSignal; checkCompatibility?: boolean; recoverUnreadableCredentials?: boolean } = {},
): Promise<StoredCredential> {
  const recoverUnreadable = options.recoverUnreadableCredentials && !options.add;
  if (!recoverUnreadable) assertCredentialsReadable(host);
  const cliToken = await mintCliToken(host, tokens.access_token, options.signal);
  let validation: CliTokenValidationResult;
  try {
    validation = (await validateWithLegacyFallback(host, cliToken, { allowLegacyTrust: true, signal: options.signal })).details;
  } catch (error) {
    clearCliTokenCache(host);
    options.signal?.throwIfAborted();
    throw error;
  }
  let saved: StoredCredential;
  try {
    invalidateBusinessSkillSynchronization();
    const credential = {
      cliToken,
      ...(validation.account ? { account: validation.account } : {}),
      ...(validation.cliTokenExpiresAt ? { cliTokenExpiresAt: validation.cliTokenExpiresAt } : {}),
    };
    saved = recoverUnreadable
      ? saveCredentialAfterLogin(host, credential)
      : saveCredential(host, credential, options);
  } catch (error) {
    if (error instanceof SecureStoreAuthError) throw error;
    const hint = error instanceof CredentialStoreUnreadableError && error.reason === 'recovery'
      ? 'Wait for the credential writer or recovery to finish, then retry auth login.'
      : 'Check access to the AE CLI credential directory and the machine identifier, then retry auth login.';
    throw new CliCredentialSaveError(hint);
  } finally {
    clearCliTokenCache(host);
  }
  if (options.checkCompatibility !== false) await runHostCompatCheck(getLocalCliPackageInfo(), host);
  return saved;
}

export async function persistManualCliToken(
  host: string,
  cliToken: string,
  options: { add?: boolean } = {},
): Promise<StoredCredential> {
  assertCredentialsReadable(host);
  const validation = await validateCliTokenOnServer(host, cliToken);
  let saved: StoredCredential;
  try {
    invalidateBusinessSkillSynchronization();
    saved = saveCredential(host, {
      cliToken,
      ...(validation.account ? { account: validation.account } : {}),
      ...(validation.cliTokenExpiresAt ? { cliTokenExpiresAt: validation.cliTokenExpiresAt } : {}),
    }, options);
  } catch (error) {
    clearCliTokenCache(host);
    throw error;
  }
  clearCliTokenCache(host);
  await runHostCompatCheck(getLocalCliPackageInfo(), host);
  return saved;
}

function loginSummary(host: string, credential: StoredCredential) {
  return {
    authenticated: true,
    host,
    ...(credential.account ? { account: accountOutput(credential.account) } : {}),
  };
}

function manualTokenSummary(host: string, credential: StoredCredential) {
  return {
    authenticated: true,
    host,
    source: 'manual-cli-token',
    ...(credential.account ? { account: accountOutput(credential.account) } : {}),
    cli_token: {
      status: 'valid',
      ...(credential.cliTokenExpiresAt ? { expires_at: credential.cliTokenExpiresAt } : {}),
    },
  };
}

export function resolveLoginTeClaudeBase(host: string): string {
  return resolveLegacyLoginBase(host);
}

export function registerAuth(program: Command): void {
  const auth = program
    .command('auth')
    .description('Manage authentication or switch the active account interactively')
    .hook('preAction', (_command, actionCommand) => {
      const name = actionCommand.name();
      const options = actionCommand.opts<AuthHostOpts & { add?: boolean }>();
      if (['auth', 'login', 'set-token', 'use', 'logout'].includes(name) && readExternalCliToken()) {
        throw new ExternalCliTokenError(
          'Stored-account changes are unavailable while an external CLI token is selected.',
          'EXTERNAL_CLI_TOKEN_ACTIVE',
        );
      }
      if (name !== 'status' && usesManagedSandboxCredential()) {
        throw new ExternalCliTokenError(
          'AE Agent manages this sandbox identity. Personal accounts are unavailable here.',
          'SANDBOX_CLI_MANAGED',
          'Run ae-cli auth status to check the sandbox identity. Use a local terminal to manage personal accounts.',
        );
      }
      if (name === 'set-token' || (name === 'login' && options.add)) {
        const host = resolveAuthHost(program, options);
        if (host) assertCredentialsReadable(host);
      }
    })
    .action(async () => {
      await switchActiveAccount(program, {});
    });

  auth
    .command('login')
    .description("Reauthorize AE and replace this host's saved credentials. Use --add to keep existing accounts")
    .option('--host <url>', HOST_OPTION_DESC)
    .option('--add', 'Add another account for the host and keep existing accounts')
    .option('--no-browser', 'Do not auto-open the browser; only print the authorization URL')
    .option('--no-wait', 'Print device authorization data and exit; resume with --device-code')
    .option('--device-code <code>', 'Resume a split-flow login with the given device code')
    .action(async (opts: { host?: string; add?: boolean; browser: boolean; wait: boolean; deviceCode?: string }) => {
      const explicitHost = getExplicitAuthHostOverride(program, opts);
      const host = resolveAuthHost(program, opts);
      if (!host) {
        printError('config', 'No AE host configured.', missingAeHostHint());
        process.exit(1);
      }

      const noBrowser = !opts.browser;
      const format = program.opts().format || 'json';
      const emit = (message: string) => process.stderr.write(`[ae-cli] ${message}\n`);

      try {
        const session = opts.deviceCode
          ? { ...resolveDeviceSessionRoute(host, opts.deviceCode), authorization: undefined }
          : await authorizeLoginDevice(host);
        const authResp = session.authorization;
        if (authResp && opts.wait === false) {
          const config = loadConfig();
          if (!config.hosts[host]) {
            config.hosts[host] = { label: host };
            if (!config.activeHost) config.activeHost = host;
            try {
              saveConfig(config);
              emit(`Config saved for ${host}`);
            } catch {
              emit('The AE host could not be saved in the local configuration. Use --host when resuming authorization.');
            }
          }
          const addFlag = opts.add ? ' --add' : '';
          await printOutput({
            device_code: authResp.device_code,
            user_code: authResp.user_code,
            verification_url: buildVerificationUrl(session.baseUrl, authResp.user_code, session.protocol),
            interval: authResp.interval,
            expires_in: authResp.expires_in,
            next: `Open verification_url in a browser to authorize, then run: ae-cli auth login${addFlag} --host ${shellArgument(host)} --device-code ${shellArgument(authResp.device_code)}`,
          }, format);
          return;
        }

        const tokens = opts.deviceCode
          ? await pollDeviceFlow(session.baseUrl, opts.deviceCode, { protocol: session.protocol }, emit)
          : await runDeviceFlow(session.baseUrl, { noBrowser, protocol: session.protocol, authorization: authResp }, emit);
        const saved = await persistDeviceTokens(host, tokens, { add: opts.add, recoverUnreadableCredentials: true });
        activateHostAfterLogin(host, explicitHost);
        const environment = await refreshEnvironmentAfterLogin(host);
        emit('Login successful! CLI token saved securely.');
        await printOutput({ ...loginSummary(host, saved), ...(environment ? { environment: environmentRefreshOutput(program, environment) } : {}) }, format);
      } catch (error: any) {
        if (error instanceof CredentialStoreUnreadableError) throw error;
        if (error instanceof CliTokenValidationUnavailableError) {
          printValidationUnavailable(error);
          process.exitCode = 1;
          return;
        }
        if (error instanceof CliCredentialSaveError) {
          printError('config', error.message, error.hint, error.code);
          process.exitCode = 1;
          return;
        }
        if (error instanceof DeviceFlowUnsupportedError) {
          printError('auth', error.message, 'Upgrade the AE server to a version that supports device login.');
          process.exit(1);
        }
        if (error instanceof PermissionError) {
          printError('permission', error.message, error.hint, error.code);
          process.exit(1);
        }
        printError('auth', error.message);
        process.exit(1);
      }
    });

  auth
    .command('set-token')
    .description('Validate and securely store a CLI token copied from External Access Management')
    .option('--host <url>', HOST_OPTION_DESC)
    .option('--token-stdin', 'Read the CLI token from stdin instead of prompting')
    .option('--add', 'Add another account for the host and keep existing accounts')
    .action(async (opts: SetTokenOpts) => {
      const explicitHost = getExplicitAuthHostOverride(program, opts);
      const host = resolveAuthHost(program, opts);
      if (!host) {
        printError('config', 'No AE host configured.', missingAeHostHint());
        process.exitCode = 1;
        return;
      }

      let cliToken: string;
      try {
        cliToken = opts.tokenStdin
          ? await readCliTokenFromStdin()
          : await promptHiddenCliToken();
      } catch (error: any) {
        printError('validation', error.message);
        process.exitCode = 1;
        return;
      }

      if (!/^cli_\S+$/.test(cliToken)) {
        printError(
          'validation',
          'Invalid CLI token format.',
          'Copy a current CLI token from External Access Management; the value must start with cli_.',
        );
        process.exitCode = 1;
        return;
      }

      try {
        const saved = await persistManualCliToken(host, cliToken, { add: opts.add });
        activateHostAfterLogin(host, explicitHost);
        const environment = await refreshEnvironmentAfterLogin(host);
        process.stderr.write(`[ae-cli] CLI token verified and saved securely for ${host}\n`);
        await printOutput({ ...manualTokenSummary(host, saved), ...(environment ? { environment: environmentRefreshOutput(program, environment) } : {}) }, program.opts().format || 'json');
      } catch (error: any) {
        if (error instanceof CredentialStoreUnreadableError) throw error;
        if (error instanceof PermissionError) {
          printError('permission', error.message, error.hint, error.code);
        } else if (error instanceof SecureStoreAuthError) {
          printError(
            'auth',
            error.message,
            'Copy a current CLI token from External Access Management and try again.',
          );
        } else if (error instanceof CliTokenValidationUnavailableError) {
          printError(
            'api',
            error.message,
            'Verify the AE host and deployment, then retry. The token was not saved.',
          );
        } else {
          printError('api', error.message);
        }
        process.exitCode = 1;
      }
    });

  auth
    .command('status')
    .description('Show the active CLI-token authentication status for a host')
    .option('--host <url>', HOST_OPTION_DESC)
    .action(async (opts: AuthHostOpts) => {
      const host = resolveAuthHost(program, opts);
      if (!host) {
        await printOutput({
          authenticated: false,
          host: '(none)',
          hint: missingAeHostHint(),
          next_steps: missingAeHostGuidance(),
        }, program.opts().format || 'json');
        return;
      }

      const external = readExternalCliToken(host);
      if (external || usesManagedSandboxCredential()) {
        const token = external?.token ?? requireSandboxCliCredential(host).token;
        const state = await validateExistingCliToken(host, token, injectedCredentialOptions(external));
        if (!state) return;
        await printOutput({
          authenticated: true,
          host,
          source: external?.source ?? 'sandbox-cli-token',
          cli_token: {
            status: state.trusted ? 'trusted' : 'valid',
            ...(state.details.cliTokenExpiresAt ? { expires_at: state.details.cliTokenExpiresAt } : {}),
          },
          ...(state.details.account ? { account: accountOutput(state.details.account) } : {}),
        }, program.opts().format || 'json');
        return;
      }

      let active: StoredCredential | null;
      try {
        active = getActiveCredential(host);
      } catch (error) {
        if (!(error instanceof CredentialStoreUnreadableError)) throw error;
        const hint = error.reason === 'invalid'
          ? `Run ae-cli auth login --host ${host} to reauthorize. The CLI backs up unreadable credentials when saving the new login.`
          : error.hint;
        printError('config', error.message, hint, error.code, undefined, { details: { reason: error.reason } });
        process.exitCode = 1;
        return;
      }
      if (active) {
        // Account and expiry metadata come from a previous successful /validate call.
        const state = await validateExistingCliToken(host, active.cliToken, {
          allowLegacyTrust: !active.account && !active.cliTokenExpiresAt,
        });
        if (!state) return;
        if (state.details.account || state.details.cliTokenExpiresAt) {
          updateCredentialMetadata(host, active.cliToken, state.details);
        }
        const current = getActiveCredential(host) ?? active;
        await printOutput({
          authenticated: true,
          host,
          source: 'secure-store',
          cli_token: {
            status: state.trusted ? 'trusted' : 'valid',
            ...(current.cliTokenExpiresAt ? { expires_at: current.cliTokenExpiresAt } : {}),
            ...(current.lastRenewedOn ? { last_renewed_on: current.lastRenewedOn } : {}),
          },
          ...(current.account ? { account: accountOutput(current.account) } : {}),
        }, program.opts().format || 'json');
        return;
      }

      const fallback = getFallbackCliToken(host);
      if (fallback) {
        const state = await validateExistingCliToken(host, fallback, { allowLegacyTrust: true });
        if (!state) return;
        await printOutput({
          authenticated: true,
          host,
          source: 'sandbox-cli-token',
          cli_token: {
            status: state.trusted ? 'trusted' : 'valid',
            ...(state.details.cliTokenExpiresAt ? { expires_at: state.details.cliTokenExpiresAt } : {}),
          },
          ...(state.details.account ? { account: accountOutput(state.details.account) } : {}),
        }, program.opts().format || 'json');
        return;
      }

      await printOutput({ authenticated: false, host, source: 'none' }, program.opts().format || 'json');
    });

  auth
    .command('list')
    .description('List stored accounts for one host (does not call the server)')
    .option('--host <url>', HOST_OPTION_DESC)
    .action(async (opts: AuthHostOpts) => {
      const host = resolveAuthHost(program, opts);
      if (!host) {
        printError('config', 'No AE host configured.', missingAeHostHint());
        process.exit(1);
      }
      const active = getActiveCredential(host);
      const credentials = listCredentials(host);
      await printOutput({
        host,
        accounts: credentials.map((credential) => credentialOutput(credential, credential.id === active?.id)),
      }, program.opts().format || 'json');
    });

  auth
    .command('use')
    .description('Switch the active account for a host; omit --account to choose interactively')
    .option('--account <login-name-or-open-id>', 'Login name or open_id returned by auth list')
    .option('--host <url>', HOST_OPTION_DESC)
    .action(async (opts: AuthHostOpts & { account?: string }) => {
      await switchActiveAccount(program, opts);
    });

  auth
    .command('logout')
    .description('Remove the active account, or all accounts with --all')
    .option('--host <url>', HOST_OPTION_DESC)
    .option('--all', 'Remove all accounts stored for this host')
    .action(async (opts: AuthHostOpts & { all?: boolean }) => {
      const host = resolveAuthHost(program, opts);
      if (!host) {
        printError('config', 'No AE host configured.', missingAeHostHint());
        process.exit(1);
      }
      clearCliTokenCache(host);
      invalidateBusinessSkillSynchronization();
      if (opts.all) {
        clearAllCredentials(host);
        await printOutput({ cleared: true, all: true, host }, program.opts().format || 'json');
        return;
      }
      const result = removeActiveCredential(host);
      const environment = result.active ? await refreshEnvironmentAfterLogin(host) : undefined;
      await printOutput({
        cleared: !!result.removed,
        all: false,
        host,
        remaining_accounts: listCredentials(host).length,
        ...(result.active?.account ? { active_account: accountOutput(result.active.account) } : {}),
        ...(environment ? { environment: environmentRefreshOutput(program, environment) } : {}),
      }, program.opts().format || 'json');
    });
}
