import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';
import {
  optionalBoundedInt,
  optionalConditionType,
  optionalKeyword,
  optionalPositiveProjectId,
  optionalResourceType,
  optionalTargetSpaceFilter,
  requireSpaceCode,
} from './data-auth-options.js';

const toolName = 'repo_list_resource_groups';

function buildArgs(ctx: RuntimeContext): Record<string, unknown> {
  const spaceCode = requireSpaceCode(ctx);
  return {
    spaceCode,
    resourceType: optionalResourceType(ctx),
    conditionType: optionalConditionType(ctx),
    keyword: optionalKeyword(ctx),
    targetSpaceCode: optionalTargetSpaceFilter(ctx, spaceCode),
    projectId: optionalPositiveProjectId(ctx, 'projectId'),
    pageNum: optionalBoundedInt(ctx, 'pageNum', 1, 10000),
    pageSize: optionalBoundedInt(ctx, 'pageSize', 1, 100),
  };
}

export const listResourceGroups: Command = {
  service: 'dataops_repo',
  command: '+list_resource_groups',
  description: 'List visible BUILD_IN and CUSTOM resource groups in a space with rule summaries and granted space/project counts. Requires dwDataAuthView.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'resourceType', type: 'string', desc: 'Optional resource type filter: BUILD_IN or CUSTOM' },
    { name: 'conditionType', type: 'string', desc: 'Optional condition type filter: IN or REGEX' },
    { name: 'keyword', type: 'string', desc: 'Optional keyword matching resource group name or remark' },
    { name: 'targetSpaceCode', type: 'string', desc: 'Optional target space code to list groups granted to that space' },
    { name: 'projectId', type: 'number', desc: 'Optional numeric projectId to list groups granted to that project' },
    { name: 'pageNum', type: 'number', desc: 'Page number >= 1 (default: 1)' },
    { name: 'pageSize', type: 'number', desc: 'Page size 1-100 (default: 20)' },
  ],
  risk: 'read',
  validate: (ctx) => {
    buildArgs(ctx);
  },
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => callDataopsApi(ctx, toolName, buildArgs(ctx)),
};
