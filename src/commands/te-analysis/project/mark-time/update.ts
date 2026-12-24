import {
  compactInput,
  createAnalysisCapabilityCommand,
  optionalNumber,
  optionalString,
  projectIdFlag,
} from '../../capability-shared.js';
import { tagsFlag, updateTags } from './tags.js';

export const projectMarkTimeUpdate = createAnalysisCapabilityCommand({
  resource: 'project mark-time',
  command: 'update',
  capabilityId: 'project.mark_time.update',
  description: 'Update a date marker with both timestamp and content, or edit only tags.',
  flags: [
    projectIdFlag,
    { name: 'mark-time-id', type: 'number', required: true, desc: 'Date marker ID.' },
    { name: 'marked-at', type: 'string', required: false, desc: 'Marker timestamp, for example yyyy-MM-dd HH:mm.' },
    { name: 'zone-offset', type: 'number', required: false, desc: 'Marker time zone offset. When project time zones are enabled, fixed offsets are -12..14 and 99 preserves stored local time. Omit for the project default.' },
    { name: 'content', type: 'string', required: false, desc: 'Marker content, at most 200 characters.' },
    tagsFlag,
    { name: 'tag-mode', type: 'string', required: false, desc: 'append (default) or replace. Use replace with --tags [] to clear.' },
    { name: 'is-visible', type: 'number', required: false, desc: 'Whether the marker is visible. 1 visible, 0 hidden.' },
  ],
  risk: 'write',
  buildInput: (ctx) => compactInput({
    project_id: ctx.num('project-id'),
    mark_time_id: ctx.num('mark-time-id'),
    ...updateTags(ctx),
    marked_at: optionalString(ctx, 'marked-at'),
    zone_offset: optionalNumber(ctx, 'zone-offset'),
    content: optionalString(ctx, 'content'),
    is_visible: optionalNumber(ctx, 'is-visible'),
  }),
});
