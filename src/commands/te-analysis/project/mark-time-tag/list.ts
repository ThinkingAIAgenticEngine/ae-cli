import {
  compactInput,
  createAnalysisCapabilityCommand,
  limitFlag,
  offsetFlag,
  optionalNumber,
  projectIdFlag,
} from '../../capability-shared.js';

export const projectMarkTimeTagList = createAnalysisCapabilityCommand({
  resource: 'project mark-time-tag',
  command: 'list',
  capabilityId: 'project.mark_time_tag.list',
  description: 'List tags in use on project date markers with their colors and marker counts.',
  flags: [projectIdFlag, limitFlag, offsetFlag],
  risk: 'read',
  buildInput: (ctx) => compactInput({
    project_id: ctx.num('project-id'),
    limit: optionalNumber(ctx, 'limit'),
    offset: optionalNumber(ctx, 'offset'),
  }),
});
