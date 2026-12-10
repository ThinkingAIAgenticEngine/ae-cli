import { Option, type Command } from 'commander';
import type { InstallationOptions } from '../core/installation.js';

export type SkillManagementFlags = { skipSkills?: boolean; withSkills?: boolean };

export function addSkillManagementOptions(command: Command): Command {
  return command
    .addOption(new Option('--skip-skills', 'Skip installing bundled Skills.').conflicts('withSkills'))
    .option('--with-skills', 'Restore managed installation of bundled Skills.');
}

export function getSkillManagementChoice(flags: SkillManagementFlags): InstallationOptions['skillManagement'] {
  if (flags.skipSkills) return 'skip';
  if (flags.withSkills) return 'manage';
  return undefined;
}
