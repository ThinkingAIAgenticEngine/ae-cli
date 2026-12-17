import type { Flag, RuntimeContext } from '../../../framework/types.js';
import { CliValidationError } from '../../../core/errors.js';
import { readNonEmptyString, readPositiveInteger } from '../capability-shared.js';

export const projectFlag: Flag = {
  name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.',
};
export const nameFlag: Flag = {
  name: 'column-name', type: 'string', required: true, desc: 'Experiment request parameter name.',
};
export const editableFlags: Flag[] = [
  { name: 'column-desc', type: 'string', desc: 'Display name. Pass an empty string to clear it.' },
  { name: 'column-remark', type: 'string', desc: 'Remark. Pass an empty string to clear it.' },
  { name: 'alternative-val', type: 'json', desc: 'Manual options for varchar as a JSON string array. Pass [] to clear.' },
];

export function parameterInput(ctx: RuntimeContext) {
  return { project_id: readPositiveInteger(ctx, 'project-id'), column_name: readNonEmptyString(ctx, 'column-name') };
}

export function editableInput(ctx: RuntimeContext): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const name of ['column-desc', 'column-remark']) {
    const value = ctx.str(name);
    if (ctx.has?.(name) ?? value !== '') input[name.replaceAll('-', '_')] = value;
  }
  const alternatives = ctx.json('alternative-val');
  if (ctx.has?.('alternative-val') ?? alternatives !== undefined) {
    if (!Array.isArray(alternatives)
        || !alternatives.every((value) => typeof value === 'string' && value.trim() && !value.includes(','))) {
      throw new CliValidationError('Flag --alternative-val must be a JSON array of non-blank strings without commas');
    }
    input.alternative_val = alternatives;
  }
  return input;
}
