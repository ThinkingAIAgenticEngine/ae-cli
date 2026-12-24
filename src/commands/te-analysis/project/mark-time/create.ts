import {
  compactInput,
  createAnalysisCapabilityCommand,
  optionalNumber,
  projectIdFlag,
} from '../../capability-shared.js';
import { tagNames, tagsFlag } from './tags.js';

export const projectMarkTimeCreate = createAnalysisCapabilityCommand({
  resource: 'project mark-time',
  command: 'create',
  capabilityId: 'project.mark_time.create',
  description: 'Create a project date marker.',
  flags: [
    projectIdFlag,
    { name: 'marked-at', type: 'string', required: true, desc: 'Marker timestamp, for example yyyy-MM-dd HH:mm.' },
    { name: 'zone-offset', type: 'number', required: false, desc: 'Marker time zone offset. When project time zones are enabled, fixed offsets are -12..14 and 99 preserves stored local time. Omit for the project default.' },
    { name: 'content', type: 'string', required: true, desc: 'Marker content, at most 200 characters.' },
    tagsFlag,
    { name: 'is-visible', type: 'number', required: false, desc: 'Whether the marker is visible. 1 visible, 0 hidden.' },
  ],
  risk: 'write',
  buildInput: (ctx) => compactInput({
    project_id: ctx.num('project-id'),
    tags: tagNames(ctx, 'tags', true),
    marked_at: ctx.str('marked-at'),
    zone_offset: optionalNumber(ctx, 'zone-offset'),
    content: ctx.str('content'),
    is_visible: optionalNumber(ctx, 'is-visible'),
  }),
});
