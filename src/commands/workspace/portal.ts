import { CliValidationError } from '../../core/errors.js';
import type { Command, RuntimeContext } from '../../framework/types.js';
import { pageTargetFlags, pageTargetCall, pageTargetDryRun } from './page/shared.js';

const portal = { service: 'workspace', resource: 'portal', sensitiveOutput: true };
const schedule = '/portal/schedule';

export const getPortalSchedule: Command = {
  ...portal, command: 'schedule-get', risk: 'read',
  description: 'Read the portal refresh plan and its current snapshot for schedule-set',
  flags: [...pageTargetFlags],
  dryRun: ctx => pageTargetDryRun(ctx, 'GET', schedule),
  execute: ctx => pageTargetCall(ctx, 'GET', schedule),
};

function scheduleBody(ctx: RuntimeContext) {
  const snapshot = ctx.str('snapshot');
  const cronExpression = ctx.str('cron').trim();
  if (!/^[a-f0-9]{64}$/.test(snapshot)) throw new CliValidationError('--snapshot must be the digest returned by portal schedule-get.');
  if (!ctx.has?.('enabled')) throw new CliValidationError('--enabled true or false must be explicit.');
  if (!cronExpression || cronExpression.length > 100) throw new CliValidationError('--cron must contain 1 to 100 characters.');
  return { enabled: ctx.bool('enabled'), cronExpression, snapshot };
}

export const setPortalSchedule: Command = {
  ...portal, command: 'schedule-set', risk: 'high-risk-write',
  description: 'Set or pause portal refresh for eligible pages while preserving their individual schedules',
  flags: [...pageTargetFlags,
    { name: 'snapshot', type: 'string', required: true, desc: 'Snapshot returned by portal schedule-get; reread after a conflict' },
    { name: 'enabled', type: 'boolean', required: true, desc: 'Explicit true to enable or false to pause' },
    { name: 'cron', type: 'string', required: true, maxLength: 100, desc: 'Cron expression in the server time zone' }],
  validate: ctx => { scheduleBody(ctx); },
  dryRun: ctx => pageTargetDryRun(ctx, 'PUT', schedule, scheduleBody(ctx)),
  execute: ctx => pageTargetCall(ctx, 'PUT', schedule, scheduleBody(ctx)),
};

function assetBody(ctx: RuntimeContext) {
  const path = ctx.str('path'), title = ctx.str('title').trim();
  if (!path.trim() || path.length > 500 || !title || title.length > 120) throw new CliValidationError('Provide a workspace --path (up to 500 characters) and a --title (up to 120 characters).');
  const pageId = ctx.str('pageId'), assetId = ctx.str('assetId');
  return { path, title, ...(pageId && { pageId }), ...(assetId && { assetId }) };
}

export const pinPortalAsset: Command = {
  ...portal, command: 'pin-asset', risk: 'high-risk-write',
  description: 'Pin an existing space asset to the shared portal; pinning a native page can share it with the space',
  flags: [...pageTargetFlags,
    { name: 'path', type: 'string', required: true, maxLength: 500, desc: 'Exact path returned by workspace asset list' },
    { name: 'title', type: 'string', required: true, maxLength: 120, desc: 'Portal display title' },
    { name: 'page-id', type: 'string', desc: 'Native page ID when returned with the asset' },
    { name: 'asset-id', type: 'string', maxLength: 191, desc: 'Registered asset ID when known' }],
  validate: ctx => { assetBody(ctx); },
  dryRun: ctx => pageTargetDryRun(ctx, 'POST', '/portal/assets', assetBody(ctx)),
  execute: ctx => pageTargetCall(ctx, 'POST', '/portal/assets', assetBody(ctx)),
};

function linkBody(ctx: RuntimeContext) {
  const value = ctx.str('url'), title = ctx.str('title').trim();
  if (!value || value.length > 4000 || /[\u0000-\u0020\\]/.test(value)) {
    throw new CliValidationError('--url must be a root-relative product route (/...) or a valid HTTP(S) product page URL without credentials.');
  }
  if (/^\/(?!\/)/.test(value)) {
    try {
      new URL(value, 'https://portal.invalid');
      return { url: value, ...(title && { title }) };
    } catch {
      throw new CliValidationError('--url must be a root-relative product route (/...) or a valid HTTP(S) product page URL without credentials.');
    }
  }
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.href.length > 4000) {
      throw new Error();
    }
    return { url: url.href, ...(title && { title }) };
  } catch {
    throw new CliValidationError('--url must be a root-relative product route (/...) or a valid HTTP(S) product page URL without credentials.');
  }
}

export const pinPortalLink: Command = {
  ...portal, command: 'pin-link', risk: 'high-risk-write',
  description: 'Pin a product page link to the shared portal; the server validates the product route',
  flags: [...pageTargetFlags,
    { name: 'url', type: 'string', required: true, maxLength: 4000, desc: 'Root-relative product route (e.g. /gaia/...) or same-origin product page URL' },
    { name: 'title', type: 'string', maxLength: 120, desc: 'Optional portal display title' }],
  validate: ctx => { linkBody(ctx); },
  dryRun: ctx => pageTargetDryRun(ctx, 'POST', '/portal/links', { ...linkBody(ctx), url: '[redacted]' }),
  execute: ctx => pageTargetCall(ctx, 'POST', '/portal/links', linkBody(ctx)),
};
