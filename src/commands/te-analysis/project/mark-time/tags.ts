import { CliValidationError } from '../../../../core/errors.js';
import type { Flag, RuntimeContext } from '../../../../framework/types.js';
import { optionalJson, optionalString } from '../../capability-shared.js';

export const tagsFlag: Flag = {
  name: 'tags', type: 'json', required: false,
  desc: 'JSON array of tag names. Up to 5 tags per marker and 24 UTF-16 units per name. Existing names reuse their colors.',
};

export function tagName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 24) {
    throw new CliValidationError('Expected a nonblank tag name of up to 24 UTF-16 units.', { code: 'INVALID_TAG_NAME' });
  }
  if (value === '__UNGROUPED__') {
    throw new CliValidationError('__UNGROUPED__ is reserved for untagged markers.', { code: 'INVALID_TAG_NAME' });
  }
  return value;
}

export function tagNames(ctx: RuntimeContext, flag: 'tags' | 'tag-names', allowEmpty: boolean): string[] | undefined {
  const names = optionalJson(ctx, flag);
  if (names === undefined && !ctx.has?.(flag)) return undefined;
  if (!Array.isArray(names) || (!allowEmpty && !names.length) || (flag === 'tags' && names.length > 5)) {
    throw new CliValidationError(`--${flag} requires a JSON array of tag names. Only replace can clear existing tags. A marker accepts at most 5 tags.`, { code: 'INVALID_TAGS' });
  }
  return names.map(tagName);
}

export function updateTags(ctx: RuntimeContext) {
  const mode = optionalString(ctx, 'tag-mode');
  const tags = tagNames(ctx, 'tags', mode === 'replace');
  if (mode !== undefined && (!tags || !['append', 'replace'].includes(mode))) {
    throw new CliValidationError('--tag-mode requires --tags and must be append or replace.', { code: 'INVALID_TAG_MODE' });
  }
  const markerEdit = ['marked-at', 'content', 'zone-offset', 'is-visible'].some(key => ctx.has?.(key) ?? ctx.str(key) !== '');
  if ((tags === undefined || markerEdit) && (!ctx.str('marked-at').trim() || !ctx.str('content').trim())) {
    throw new CliValidationError('Supply both --marked-at and --content for a full edit, or only --tags with optional --tag-mode.', { code: 'INCOMPLETE_MARKER_EDIT' });
  }
  return { tags, tag_mode: mode };
}
