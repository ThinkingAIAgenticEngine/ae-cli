import { createAnalysisCapabilityCommand, projectIdFlag } from '../../capability-shared.js';
import { tagName } from '../mark-time/tags.js';

export const projectMarkTimeTagCreate = createAnalysisCapabilityCommand({
  resource: 'project mark-time-tag',
  command: 'create',
  capabilityId: 'project.mark_time_tag.create',
  description: 'Create or reuse a tag and attach it to an existing project date marker.',
  flags: [
    projectIdFlag,
    { name: 'mark-time-id', type: 'number', required: true, min: 1, desc: 'Target date marker ID.' },
    { name: 'name', type: 'string', required: true, desc: 'Tag name, up to 24 UTF-16 units.' },
  ],
  risk: 'write',
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    mark_time_id: ctx.num('mark-time-id'),
    name: tagName(ctx.str('name')),
  }),
});
