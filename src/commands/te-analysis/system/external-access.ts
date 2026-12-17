import { CliApiError, CliValidationError } from '../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { compactInput, createAnalysisCapabilityCommand, optionalString } from '../capability-shared.js';
import {
  companyId, companyIdFlag, expiryFlag, isNonnegativeInteger, MAX_INT32, memberOpenIds,
  openIdsFlag, responseRecord, tokenBatchSelection, tokenBatchSummary, tokenExpiry, ZONED_TIMESTAMP,
} from './external-access-shared.js';

const TOKEN_STATUSES = ['not_generated', 'active', 'expired'] as const;
const TOKEN_TYPES = ['cli', 'openapi', 'mcp'] as const;
type TokenStatus = (typeof TOKEN_STATUSES)[number];

const openIdFlag: Flag = {
  name: 'open-id', type: 'string', required: true, desc: 'Company member open ID.',
};
const typeFlag: Flag = {
  name: 'type', type: 'string', required: true, desc: 'Token type: cli, openapi, or mcp.',
};
const typesFlag: Flag = {
  name: 'types', type: 'json', required: true, desc: 'JSON array of token types: cli, openapi, or mcp.',
};
const enabledFlag: Flag = {
  name: 'enabled', type: 'boolean', required: true, desc: 'Whether CLI access is enabled (true or false).',
};
const pageFlag = {
  name: 'page', type: 'number', min: 1, max: MAX_INT32, desc: 'One-based page number. Default: 1.',
} satisfies Flag;
const pageSizeFlag = {
  name: 'page-size', type: 'number', min: 1, max: 200, desc: 'Number of results per page (1 to 200). Default: 20.',
} satisfies Flag;
const dailyLimitFlag = {
  name: 'daily-limit', type: 'number', min: 0, max: MAX_INT32,
  desc: 'Daily query limit. Zero blocks queries and is allowed for a single member only.',
} satisfies Flag;
const statusFlags: Flag[] = TOKEN_TYPES.map(type => ({
  name: type + '-status', type: 'string', desc: 'Filter ' + type.toUpperCase() + ' tokens by not_generated, active, or expired.',
}));

type ExternalAccessCommand = Omit<Parameters<typeof createAnalysisCapabilityCommand>[0],
  'resource' | 'command' | 'prepareExecuteInput' | 'buildInput' | 'flags'> & {
    flags?: Flag[];
    buildInput?: (ctx: RuntimeContext) => Record<string, unknown>;
  };

function externalAccessCommand({ flags = [], buildInput, ...config }: ExternalAccessCommand) {
  const [, resource, action] = config.capabilityId.split('.');
  const isMutation = config.risk === 'high-risk-write';
  return createAnalysisCapabilityCommand({
    ...config,
    resource: 'system ' + resource.replaceAll('_', '-'),
    command: action.replaceAll('_', '-'),
    helpText: isMutation ? 'Use --dry-run to review the operation and --yes for explicit non-interactive confirmation.' : undefined,
    flags: [companyIdFlag, ...flags],
    buildInput: ctx => ({ company_id: companyId(ctx), ...buildInput?.(ctx) }),
    prepareExecuteInput: isMutation ? (_ctx, input) => ({ ...input, yes: true }) : undefined,
  });
}

function openId(ctx: RuntimeContext): string {
  const id = ctx.str('open-id').trim();
  if (!id) throw new CliValidationError('--open-id must be a nonblank member open ID.');
  return id;
}

function isChoice<Choice extends string>(value: unknown, choices: readonly Choice[]): value is Choice {
  return typeof value === 'string' && choices.some(choice => choice === value);
}

function checkChoice<Choice extends string>(value: unknown, name: string, choices: readonly Choice[]): Choice {
  if (!isChoice(value, choices)) {
    throw new CliValidationError('--' + name + ' must be one of ' + choices.join(', ') + '.');
  }
  return value;
}

function optionalStatus(ctx: RuntimeContext, name: string): TokenStatus | undefined {
  const value = optionalString(ctx, name);
  return value === undefined ? undefined : checkChoice(value, name, TOKEN_STATUSES);
}

function tokenTypes(ctx: RuntimeContext) {
  const types: unknown = ctx.json('types');
  if (!Array.isArray(types) || types.length === 0 || new Set(types).size !== types.length
      || !types.every(type => isChoice(type, TOKEN_TYPES))) {
    throw new CliValidationError('--types must be a nonempty JSON array of distinct token types: cli, openapi, or mcp.');
  }
  return types;
}

function ipWhitelistInput(ctx: RuntimeContext) {
  const revision = ctx.optionalNum('revision');
  if (revision === undefined || !Number.isSafeInteger(revision) || revision < 0) {
    throw new CliValidationError('--revision must be the nonnegative integer returned by system ip-whitelist get.');
  }
  const enabled = ctx.bool('enabled');
  const entries: unknown = ctx.json('entries');
  if (!enabled) {
    if (entries !== undefined) throw new CliValidationError('Omit --entries when disabling. Saved entries are retained.');
    return { enabled, revision };
  }
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 1000
      || !entries.every((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)) {
    throw new CliValidationError('--entries must be a JSON array of 1 to 1000 IP addresses or CIDR networks.');
  }
  return { enabled, revision, entries: entries.map(entry => entry.trim()) };
}

function scopePaths(ctx: RuntimeContext): string[] {
  const paths: unknown = ctx.json('paths');
  if (!Array.isArray(paths) || new Set(paths).size !== paths.length
      || !paths.every((path): path is string => typeof path === 'string' && path.trim().length > 0)) {
    throw new CliValidationError('--paths must be a JSON array of distinct nonblank OpenAPI paths.');
  }
  return paths;
}

function integerFlag(ctx: RuntimeContext, flag: Flag & { min: number; max: number }): number | undefined {
  const value = ctx.optionalNum(flag.name);
  if (value !== undefined && (!Number.isInteger(value) || value < flag.min || value > flag.max)) {
    throw new CliValidationError('--' + flag.name + ' must be an integer between ' + flag.min + ' and ' + flag.max + '.');
  }
  return value;
}

function quotaInput(ctx: RuntimeContext) {
  const openIds = memberOpenIds(ctx);
  const limit = integerFlag(ctx, dailyLimitFlag);
  const hasUnlimited = ctx.str('unlimited') !== '';
  if ((limit !== undefined) === hasUnlimited || (hasUnlimited && !ctx.bool('unlimited'))) {
    throw new CliValidationError('Provide exactly one of --daily-limit or --unlimited.');
  }
  if (limit === 0 && openIds.length > 1) {
    throw new CliValidationError('--daily-limit 0 is allowed only for a single member.');
  }
  return { open_ids: openIds, daily_limit: limit ?? null };
}

function invalidListResponse() {
  return new CliApiError('Invalid external access list response from the server.', { code: 'INVALID_EXTERNAL_ACCESS_RESPONSE' });
}

function tokenStatusSummary(result: unknown) {
  const { status, expires_at } = responseRecord(result, invalidListResponse);
  if (!isChoice(status, TOKEN_STATUSES)) throw invalidListResponse();
  return {
    status,
    ...(typeof expires_at === 'string' && ZONED_TIMESTAMP.test(expires_at) ? { expires_at } : {}),
  };
}

function externalAccessListSummary(result: unknown) {
  const { items, total, page, page_size } = responseRecord(result, invalidListResponse);
  if (!Array.isArray(items) || ![total, page, page_size].every(isNonnegativeInteger)) {
    throw invalidListResponse();
  }
  return {
    items: items.map(item => {
      const { open_id, login_name, user_name, cli_enabled, cli_source, cli_token, openapi_token, mcp_token } =
        responseRecord(item, invalidListResponse);
      if (typeof open_id !== 'string' || typeof cli_enabled !== 'boolean'
          || (cli_source !== 'explicit' && cli_source !== 'default')) throw invalidListResponse();
      return {
        open_id,
        ...(typeof login_name === 'string' || login_name === null ? { login_name } : {}),
        ...(typeof user_name === 'string' || user_name === null ? { user_name } : {}),
        cli_enabled,
        cli_source,
        cli_token: tokenStatusSummary(cli_token),
        openapi_token: tokenStatusSummary(openapi_token),
        mcp_token: tokenStatusSummary(mcp_token),
      };
    }),
    total,
    page,
    page_size,
  };
}

export const systemExternalAccessCommands = [
  externalAccessCommand({
    capabilityId: 'system.external_access.list',
    description: 'List company members with external access settings and token statuses.',
    risk: 'read',
    flags: [
      { name: 'query', type: 'string', desc: 'Member search keyword.' },
      pageFlag,
      pageSizeFlag,
      ...statusFlags,
    ],
    buildInput: ctx => compactInput({
      query: optionalString(ctx, 'query'),
      page: integerFlag(ctx, pageFlag),
      page_size: integerFlag(ctx, pageSizeFlag),
      cli_status: optionalStatus(ctx, 'cli-status'),
      openapi_status: optionalStatus(ctx, 'openapi-status'),
      mcp_status: optionalStatus(ctx, 'mcp-status'),
    }),
    postProcess: externalAccessListSummary,
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_token.batch_generate',
    description: 'Generate CLI tokens for selected company members and report per-member results.',
    risk: 'high-risk-write',
    flags: [openIdsFlag, expiryFlag],
    buildInput: tokenBatchSelection,
    postProcess: result => tokenBatchSummary(result, () =>
      new CliApiError('Invalid CLI token response from the server.', { code: 'INVALID_CLI_TOKEN_RESPONSE' })),
  }),
  externalAccessCommand({
    capabilityId: 'system.external_token.expire',
    description: 'Immediately expire a company member external access token.',
    risk: 'high-risk-write',
    flags: [openIdFlag, typeFlag],
    buildInput: ctx => ({ open_id: openId(ctx), type: checkChoice(ctx.str('type'), 'type', TOKEN_TYPES) }),
  }),
  externalAccessCommand({
    capabilityId: 'system.external_token.set_expiry',
    description: 'Change the expiration of a company member CLI or OpenAPI token.',
    risk: 'high-risk-write',
    flags: [openIdFlag, { ...typeFlag, desc: 'Token type: cli or openapi.' }, expiryFlag],
    buildInput: ctx => ({
      open_id: openId(ctx),
      type: checkChoice(ctx.str('type'), 'type', ['cli', 'openapi']),
      expires_at: tokenExpiry(ctx),
    }),
  }),
  externalAccessCommand({
    capabilityId: 'system.external_token.batch_expire',
    description: 'Immediately expire selected external access token types for company members.',
    risk: 'high-risk-write',
    flags: [openIdsFlag, typesFlag],
    buildInput: ctx => ({ open_ids: memberOpenIds(ctx), types: tokenTypes(ctx) }),
  }),
  externalAccessCommand({
    capabilityId: 'system.external_token.batch_set_expiry',
    description: 'Change the expiration of selected external access token types for company members.',
    risk: 'high-risk-write',
    flags: [openIdsFlag, typesFlag, expiryFlag],
    buildInput: ctx => ({ open_ids: memberOpenIds(ctx), types: tokenTypes(ctx), expires_at: tokenExpiry(ctx) }),
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_access.get_default',
    description: 'Get the company default for member CLI access.',
    risk: 'read',
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_access.set_default',
    description: 'Set the company default for member CLI access.',
    risk: 'high-risk-write',
    flags: [enabledFlag],
    buildInput: ctx => ({ enabled: ctx.bool('enabled') }),
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_access.batch_update',
    description: 'Explicitly enable or disable CLI access for selected company members.',
    risk: 'high-risk-write',
    flags: [openIdsFlag, enabledFlag],
    buildInput: ctx => ({ open_ids: memberOpenIds(ctx), enabled: ctx.bool('enabled') }),
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_query_quota.get',
    description: 'Get a company member CLI query limit, usage, and reset time.',
    risk: 'read',
    flags: [openIdFlag],
    buildInput: ctx => ({ open_id: openId(ctx) }),
  }),
  externalAccessCommand({
    capabilityId: 'system.cli_query_quota.batch_set',
    description: 'Set the daily CLI query limit for selected company members.',
    risk: 'high-risk-write',
    flags: [
      openIdsFlag,
      dailyLimitFlag,
      { name: 'unlimited', type: 'boolean', desc: 'Remove the daily limit. Use instead of --daily-limit.' },
    ],
    buildInput: quotaInput,
  }),
  externalAccessCommand({
    capabilityId: 'system.ip_whitelist.get',
    description: 'Get the company CLI/MCP IP allowlist, revision, and the IP seen for this request. Requires Manage External Access.',
    risk: 'read',
  }),
  externalAccessCommand({
    capabilityId: 'system.ip_whitelist.update',
    description: 'Replace or disable the company CLI/MCP IP allowlist. Requires Manage External Access. Excluding your IP can block further CLI access.',
    risk: 'high-risk-write',
    flags: [
      { name: 'revision', type: 'number', required: true, min: 0, desc: 'Current revision from system ip-whitelist get.' },
      { name: 'enabled', type: 'boolean', required: true, desc: 'Use true to replace the list or false to disable it and retain saved entries.' },
      { name: 'entries', type: 'json', desc: 'Full JSON array of 1 to 1000 IPv4, IPv6 or CIDR entries. Required only when enabling.' },
    ],
    buildInput: ipWhitelistInput,
  }),
  externalAccessCommand({
    capabilityId: 'system.openapi_scope.get',
    description: 'Get available and selected OpenAPI endpoint paths for a company.',
    risk: 'read',
  }),
  externalAccessCommand({
    capabilityId: 'system.openapi_scope.update',
    description: 'Replace the OpenAPI endpoint paths selected for a company.',
    risk: 'high-risk-write',
    flags: [{ name: 'paths', type: 'json', required: true, desc: 'JSON array of exact OpenAPI paths. Use [] to select none.' }],
    buildInput: ctx => ({ paths: scopePaths(ctx) }),
  }),
];
