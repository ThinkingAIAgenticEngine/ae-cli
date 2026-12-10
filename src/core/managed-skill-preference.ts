import fs from 'node:fs';
import path from 'node:path';
import { getConfigDir } from './config.js';

const PREFERENCE_FILE = 'managed-skills-disabled';

export function isManagedSkillSyncDisabled(directory = getConfigDir()): boolean {
  return fs.existsSync(path.join(directory, PREFERENCE_FILE));
}

export function setManagedSkillSyncDisabled(disabled: boolean, directory = getConfigDir()): void {
  const file = path.join(directory, PREFERENCE_FILE);
  if (!disabled) {
    fs.rmSync(file, { force: true });
    return;
  }
  try {
    fs.closeSync(fs.openSync(file, 'ax', 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !isManagedSkillSyncDisabled(directory)) throw error;
  }
}
