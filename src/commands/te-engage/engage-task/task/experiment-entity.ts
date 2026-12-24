import { CliValidationError } from '../../../../core/errors.js';

export const DEFAULT_CLIENT_ENTITY = '#client_user_id';

export function isClientChannel(value: unknown): boolean {
  return value === 3 || value === '3';
}

export function missingEntity(value: unknown): boolean {
  return value == null || (typeof value === 'string' && !value.trim());
}

export function validEntity(value: unknown): value is string {
  return typeof value === 'string' && value !== 'DIY' && /^[A-Za-z#][A-Za-z0-9_]{0,79}$/.test(value);
}

export function clientExperimentEntity(value: unknown, updating = false): string {
  const field = 'req.expConfig.expEntityId';
  if (missingEntity(value)) {
    if (!updating) return DEFAULT_CLIENT_ENTITY;
    throw new CliValidationError('The existing client experiment has no assignment entity.', {
      code: 'TASK_EXP_ENTITY_REQUIRED',
      location: { field },
      hint: 'Confirm the intended assignment and set req.expConfig.expEntityId explicitly, e.g. #client_user_id.',
    });
  }
  if (!validEntity(value)) {
    throw new CliValidationError('Invalid client experiment assignment entity.', {
      code: 'TASK_EXP_ENTITY_INVALID',
      location: { field },
      hint: 'Use #client_user_id, #account_id or a verified request parameter (1-80 characters, starting with a letter or #, followed by letters, digits or underscores). Do not use DIY or placeholders.',
    });
  }
  return value;
}
