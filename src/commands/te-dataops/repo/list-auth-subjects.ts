import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  optionalKeyword,
  optionalSubjectType,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_list_auth_subjects';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  return {
    spaceCode: requireSpaceCode(ctx),
    subjectType: optionalSubjectType(ctx),
    keyword: optionalKeyword(ctx),
  };
}

export const listAuthSubjects: Command = {
  service: 'dataops_repo',
  command: '+list_auth_subjects',
  description: 'List spaces (targetSpaceCode, excluding the current space) and analytics projects (projectId, appId, projectName) eligible to receive resource group grants from this space. Requires dwDataAuthView.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'subjectType', type: 'string', desc: 'Optional subject type filter: PROJECT or DW_SPACE' },
    { name: 'keyword', type: 'string', desc: 'Optional keyword matching space/project name, code, or projectId' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
