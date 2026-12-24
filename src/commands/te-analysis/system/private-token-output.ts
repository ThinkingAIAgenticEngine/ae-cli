import { link, lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CliValidationError } from '../../../core/errors.js';
import { logger } from '../../../core/logger.js';

type Credential = 'OpenAPI' | 'CLI';

function outputError(error: unknown, kind: Credential): CliValidationError {
  if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
    return new CliValidationError('--output already exists. Choose a new file.', { code: 'OUTPUT_ALREADY_EXISTS' });
  }
  return new CliValidationError('Cannot write the ' + kind + ' token to --output.', { code: kind.toUpperCase() + '_TOKEN_OUTPUT_FAILED' });
}

export async function requireNewOutput(file: string, kind: Credential): Promise<void> {
  try {
    await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw outputError(error, kind);
  }
  throw outputError({ code: 'EEXIST' }, kind);
}

export async function writeToken(file: string, token: string, kind: Credential): Promise<void> {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(dirname(file), '.ae-' + kind.toLowerCase() + '-token-'));
    const temporary = join(directory, 'token');
    await writeFile(temporary, `${token}\n`, { mode: 0o600, flag: 'wx' });
    await link(temporary, file);
  } catch (error) {
    throw outputError(error, kind);
  } finally {
    if (directory) {
      await rm(directory, { recursive: true, force: true }).catch(() => {
        logger.warn('Could not remove the private token staging directory.');
      });
    }
  }
}
