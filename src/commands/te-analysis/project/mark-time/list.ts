import {
  compactInput,
  createAnalysisCapabilityCommand,
  fieldsFlag,
  limitFlag,
  offsetFlag,
  optionalJson,
  optionalNumber,
  optionalString,
  projectIdFlag,
  queryFlag,
} from '../../capability-shared.js';
import { tagNames } from './tags.js';

export const projectMarkTimeList = createAnalysisCapabilityCommand({
  resource: 'project mark-time',
  command: 'list',
  capabilityId: 'project.mark_time.list',
  description: 'List project date markers.',
  flags: [
    projectIdFlag,
    queryFlag,
    { name: 'tag-names', type: 'json', required: false, desc: 'Match any exact name in a nonempty JSON array, in addition to the content query.' },
    fieldsFlag,
    limitFlag,
    offsetFlag,
    { name: 'zone-offset', type: 'number', required: false, desc: 'Dashboard locked time zone offset.' },
  ],
  risk: 'read',
  buildInput: (ctx) => compactInput({
    project_id: ctx.num('project-id'),
    tag_names: tagNames(ctx, 'tag-names', false),
    query: optionalString(ctx, 'query'),
    fields: optionalJson(ctx, 'fields'),
    limit: optionalNumber(ctx, 'limit'),
    offset: optionalNumber(ctx, 'offset'),
    zone_offset: optionalNumber(ctx, 'zone-offset'),
  }),
});
