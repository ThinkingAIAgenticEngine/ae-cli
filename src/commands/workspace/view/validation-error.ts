import { CliValidationError } from '../../../core/errors.js';
export function invalidViewError(
  message: string,
  parsed: { issues?: { path: string; code: string; message?: string }[]; reason: string },
) {
  const issues = parsed.issues ?? [];
  return new CliValidationError(message, {
    code: 'A2UI_VIEW_INVALID',
    ...(issues.length
      ? {
          location: { field: issues[0].path },
          hint: issues
            .map((issue) => `${issue.path} (${issue.code})${issue.message ? `: ${issue.message}` : ''}`)
            .join(', '),
        }
      : {}),
  });
}
