import { CliValidationError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';

export const MAX_RESOURCE_GROUP_TABLES = 50;
export const MAX_RESOURCE_GROUP_REGEXES = 10;
export const MAX_RESOURCE_NAME_LENGTH = 80;
export const MAX_REMARK_LENGTH = 255;

export function requireSpaceCode(ctx: RuntimeContext): string {
  return requireNonBlankString(ctx.str('spaceCode'), 'spaceCode');
}

export function requireResourceCode(ctx: RuntimeContext): string {
  return requireNonBlankString(ctx.str('resourceCode'), 'resourceCode');
}

export function requireResourceName(ctx: RuntimeContext): string {
  const trimmed = requireNonBlankString(ctx.str('resourceName'), 'resourceName');
  if (trimmed.length > MAX_RESOURCE_NAME_LENGTH) {
    throw new CliValidationError(`--resourceName must be 1-${MAX_RESOURCE_NAME_LENGTH} characters.`);
  }
  return trimmed;
}

export function optionalResourceName(ctx: RuntimeContext): string | undefined {
  if (ctx.has && !ctx.has('resourceName')) {
    return undefined;
  }
  const raw = ctx.str('resourceName');
  if (raw === undefined || raw === '') {
    if (ctx.has?.('resourceName')) {
      throw new CliValidationError(`--resourceName must be 1-${MAX_RESOURCE_NAME_LENGTH} non-whitespace characters.`);
    }
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_RESOURCE_NAME_LENGTH) {
    throw new CliValidationError(`--resourceName must be 1-${MAX_RESOURCE_NAME_LENGTH} non-whitespace characters.`);
  }
  return trimmed;
}

export function optionalRemark(ctx: RuntimeContext, allowEmptyClear = false): string | undefined {
  if (ctx.has && !ctx.has('remark')) {
    return undefined;
  }
  const raw = ctx.str('remark');
  if (raw === undefined) {
    return undefined;
  }
  if (raw === '') {
    return allowEmptyClear ? '' : undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_REMARK_LENGTH) {
    throw new CliValidationError(`--remark must be at most ${MAX_REMARK_LENGTH} characters.`);
  }
  return trimmed;
}

export function optionalAuthorizableSchema(ctx: RuntimeContext): 'PRODUCT' | 'IDE' | undefined {
  const raw = ctx.str('schemaType');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const upper = raw.trim().toUpperCase();
  if (upper === 'DEV') {
    throw new CliValidationError(
      'DEV schema tables cannot be added to resource groups; publish the table to PRODUCT first. Allowed --schemaType values: PRODUCT, IDE.',
    );
  }
  if (upper !== 'PRODUCT' && upper !== 'IDE') {
    throw new CliValidationError('Invalid --schemaType: allowed values are PRODUCT or IDE.');
  }
  return upper;
}

export function optionalSubjectType(ctx: RuntimeContext): 'PROJECT' | 'DW_SPACE' | undefined {
  const raw = ctx.str('subjectType');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const upper = raw.trim().toUpperCase();
  if (upper === 'PROJECT') {
    return 'PROJECT';
  }
  if (upper === 'DW_SPACE' || upper === 'SPACE') {
    return 'DW_SPACE';
  }
  throw new CliValidationError('Invalid --subjectType: allowed values are PROJECT or DW_SPACE.');
}

export function optionalResourceType(ctx: RuntimeContext): 'BUILD_IN' | 'CUSTOM' | undefined {
  const raw = ctx.str('resourceType');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const upper = raw.trim().toUpperCase();
  if (upper !== 'BUILD_IN' && upper !== 'CUSTOM') {
    throw new CliValidationError('Invalid --resourceType: allowed values are BUILD_IN or CUSTOM.');
  }
  return upper;
}

export function optionalConditionType(ctx: RuntimeContext): 'IN' | 'REGEX' | undefined {
  const raw = ctx.str('conditionType');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const upper = raw.trim().toUpperCase();
  if (upper !== 'IN' && upper !== 'REGEX') {
    throw new CliValidationError('Invalid --conditionType: allowed values are IN or REGEX.');
  }
  return upper;
}

export function optionalKeyword(ctx: RuntimeContext): string | undefined {
  const raw = ctx.str('keyword');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed || undefined;
}

export function optionalTargetSpaceFilter(ctx: RuntimeContext, currentSpaceCode: string): string | undefined {
  const raw = ctx.str('targetSpaceCode');
  if (raw === undefined || raw === '') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new CliValidationError('--targetSpaceCode must not be blank.');
  }
  if (trimmed === currentSpaceCode) {
    throw new CliValidationError(`--targetSpaceCode cannot be the current space itself ('${currentSpaceCode}').`);
  }
  return trimmed;
}

export function optionalBoundedInt(
  ctx: RuntimeContext,
  flagName: string,
  min: number,
  max: number,
): number | undefined {
  const value = ctx.optionalNum(flagName);
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new CliValidationError(`--${flagName} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

export function optionalPositiveProjectId(ctx: RuntimeContext, flagName = 'projectId'): number | undefined {
  const value = ctx.optionalNum(flagName);
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new CliValidationError(`--${flagName} must be a positive integer.`);
  }
  return value;
}

export function parseTableListFlag(ctx: RuntimeContext, required: boolean, enforceMax = true): string[] | undefined {
  const items = parseStringArrayOrCsvFlag(ctx, 'tables');
  if (!items) {
    if (required) {
      throw new CliValidationError('--tables is required and must contain at least one table name.');
    }
    return undefined;
  }
  for (const table of items) {
    if (/\s/.test(table)) {
      throw new CliValidationError(`Invalid table name '${table}': table names must not contain whitespace.`);
    }
  }
  if (enforceMax && items.length > MAX_RESOURCE_GROUP_TABLES) {
    throw new CliValidationError(
      `--tables supports at most ${MAX_RESOURCE_GROUP_TABLES} tables per resource group; use --regexes for larger prefix-based sets.`,
    );
  }
  return items;
}

export function parseRegexListFlag(ctx: RuntimeContext, required: boolean, enforceMax = true): string[] | undefined {
  const items = parseJsonOrRepeatStringFlag(ctx, 'regexes');
  if (!items) {
    if (required) {
      throw new CliValidationError('--regexes is required and must contain at least one regex pattern.');
    }
    return undefined;
  }
  for (const pattern of items) {
    try {
      new RegExp(pattern);
    } catch {
      throw new CliValidationError(`Invalid regular expression in --regexes: '${pattern}'.`);
    }
  }
  if (enforceMax && items.length > MAX_RESOURCE_GROUP_REGEXES) {
    throw new CliValidationError(`--regexes supports at most ${MAX_RESOURCE_GROUP_REGEXES} patterns per resource group.`);
  }
  return items;
}

export function requireExclusiveTablesOrRegexes(ctx: RuntimeContext): {
  tables?: string[];
  regexes?: string[];
} {
  const tables = parseTableListFlag(ctx, false, true);
  const regexes = parseRegexListFlag(ctx, false, true);
  if ((tables !== undefined) === (regexes !== undefined)) {
    throw new CliValidationError('Pass exactly one of --tables (IN mode) or --regexes (REGEX mode).');
  }
  return { tables, regexes };
}

export function requireGrantOrRevokeTargets(
  ctx: RuntimeContext,
  currentSpaceCode: string,
): {
  targetSpaceCodes?: string[];
  projectIds?: number[];
} {
  const targetSpaceCodes = parseStringArrayOrCsvFlag(ctx, 'targetSpaceCodes');
  if (targetSpaceCodes) {
    for (const target of targetSpaceCodes) {
      if (target === currentSpaceCode) {
        throw new CliValidationError(
          `--targetSpaceCodes cannot include the current space itself ('${currentSpaceCode}').`,
        );
      }
    }
  }
  const projectIds = parseProjectIdListFlag(ctx, 'projectIds');
  if (!targetSpaceCodes && !projectIds) {
    throw new CliValidationError('Pass at least one target via --targetSpaceCodes and/or --projectIds.');
  }
  return { targetSpaceCodes, projectIds };
}

function parseStringArrayOrCsvFlag(ctx: RuntimeContext, flagName: string): string[] | undefined {
  const raw = readRawFlagValue(ctx, flagName);
  if (raw === undefined) {
    return undefined;
  }
  const expanded: unknown[] = [];
  const rawEntries = Array.isArray(raw) ? raw : [raw];
  for (const entry of rawEntries) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) {
        throw new CliValidationError(`--${flagName} must not contain blank values.`);
      }
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (!Array.isArray(parsed)) {
            throw new CliValidationError(`--${flagName} JSON value must be an array of strings.`);
          }
          expanded.push(...parsed);
        } catch (err) {
          if (err instanceof CliValidationError) throw err;
          throw new CliValidationError(`--${flagName} contains invalid JSON array syntax.`);
        }
      } else {
        expanded.push(...trimmed.split(',').map((item) => item.trim()));
      }
    } else {
      expanded.push(entry);
    }
  }
  return deduplicateNonBlankStrings(expanded, flagName);
}

function parseJsonOrRepeatStringFlag(ctx: RuntimeContext, flagName: string): string[] | undefined {
  const raw = readRawFlagValue(ctx, flagName);
  if (raw === undefined) {
    return undefined;
  }
  const expanded: unknown[] = [];
  const rawEntries = Array.isArray(raw) ? raw : [raw];
  for (const entry of rawEntries) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) {
        throw new CliValidationError(`--${flagName} must not contain blank values.`);
      }
      if (trimmed.startsWith('[')) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          // Single regex starting with '[' character class (e.g. "[a-z]+_orders") is treated literally.
          parsed = undefined;
        }
        if (Array.isArray(parsed)) {
          expanded.push(...parsed);
        } else {
          expanded.push(trimmed);
        }
      } else {
        expanded.push(trimmed);
      }
    } else {
      expanded.push(entry);
    }
  }
  return deduplicateNonBlankStrings(expanded, flagName);
}

function parseProjectIdListFlag(ctx: RuntimeContext, flagName: string): number[] | undefined {
  const raw = readRawFlagValue(ctx, flagName);
  if (raw === undefined) {
    return undefined;
  }
  const expanded: unknown[] = [];
  const rawEntries = Array.isArray(raw) ? raw : [raw];
  for (const entry of rawEntries) {
    if (typeof entry === 'number') {
      expanded.push(entry);
    } else if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) {
        throw new CliValidationError(`--${flagName} must not contain blank values.`);
      }
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (!Array.isArray(parsed)) {
            throw new CliValidationError(`--${flagName} JSON value must be an array of positive integers.`);
          }
          expanded.push(...parsed);
        } catch (err) {
          if (err instanceof CliValidationError) throw err;
          throw new CliValidationError(`--${flagName} contains invalid JSON array syntax.`);
        }
      } else {
        expanded.push(...trimmed.split(',').map((item) => item.trim()));
      }
    } else {
      expanded.push(entry);
    }
  }

  if (expanded.length === 0) {
    throw new CliValidationError(`--${flagName} must contain at least one positive integer.`);
  }
  const unique = new Set<number>();
  for (const item of expanded) {
    if (item === '' || item === null || item === undefined || typeof item === 'boolean') {
      throw new CliValidationError(`--${flagName} must contain positive integers only.`);
    }
    const num = typeof item === 'number' ? item : Number(String(item).trim());
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new CliValidationError(`--${flagName} must contain positive integers only; got '${String(item)}'.`);
    }
    unique.add(num);
  }
  return Array.from(unique);
}

function deduplicateNonBlankStrings(parts: unknown[], flagName: string): string[] {
  if (parts.length === 0) {
    throw new CliValidationError(`--${flagName} must contain at least one non-empty item.`);
  }
  const unique = new Set<string>();
  for (const item of parts) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new CliValidationError(`--${flagName} must contain non-empty strings only.`);
    }
    unique.add(item.trim());
  }
  return Array.from(unique);
}

function readRawFlagValue(ctx: RuntimeContext, flagName: string): unknown {
  if (typeof ctx.list === 'function') {
    const listVal = ctx.list(flagName);
    return Array.isArray(listVal) && listVal.length > 0 ? listVal : undefined;
  }
  if (ctx.has && !ctx.has(flagName)) {
    return undefined;
  }
  const strVal = ctx.str(flagName);
  if (strVal === undefined || strVal === '') {
    return undefined;
  }
  return strVal;
}

function requireNonBlankString(raw: string | undefined, flagName: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new CliValidationError(`--${flagName} is required and must not be blank.`);
  }
  return trimmed;
}
