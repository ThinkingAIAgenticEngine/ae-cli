import {
  compactInput,
  createAnalysisCapabilityCommand,
  optionalJson,
  optionalJsonArray,
  optionalNumber,
  optionalString,
  optionalStringPreserveEmpty,
  payloadFlag,
  projectIdFlag,
  projectInput,
} from '../capability-shared.js';

export const dashboardUpdate = createAnalysisCapabilityCommand({
  resource: 'dashboard',
  command: 'update',
  capabilityId: 'analysis.dashboard.update',
  description: 'Update dashboard settings, create/update a dashboard note, save a dashboard-wide or personal default filter, or replace the dashboard-level business filter. Use --operation settings, note-upsert, default-filter, personal-default-filter, or business-filter.',
  flags: [
    projectIdFlag,
    { name: 'operation', type: 'string', required: true, desc: 'Update operation: settings, note-upsert, default-filter, personal-default-filter, or business-filter.' },
    { name: 'dashboard-id', type: 'number', required: false, desc: 'Dashboard ID. Required for note-upsert, default-filter, personal-default-filter, and single-dashboard settings updates.' },
    { name: 'dashboard-ids', type: 'json', required: false, desc: 'Dashboard ID array for batch settings updates.' },
    { name: 'dashboard-name', type: 'string', required: false, desc: 'Dashboard name for single rename.' },
    { name: 'zone-offset', type: 'number', required: false, desc: 'Fixed dashboard time zone offset in hours. For example, UTC+8 is 8 and UTC-5 is -5. Valid range: -12 to 14.' },
    { name: 'refresh-type', type: 'number', required: false, desc: 'Dashboard refresh type: 0 real-time, 1 scheduled.', min: 0, max: 1 },
    { name: 'dashboard-status', type: 'string', required: false, desc: 'Dashboard status: normal or freeze.' },
    { name: 'copy-note-id', type: 'number', required: false, desc: 'With note-upsert, copy a note from a readable board in this project with its style and dimensions. Omit note editing flags.' },
    { name: 'note-id', type: 'number', required: false, desc: 'Dashboard note ID. Omit to create a new note attached to the dashboard.' },
    { name: 'note-title', type: 'string', required: false, desc: 'Dashboard note title. Defaults to empty on create; omitted values are preserved on update.' },
    { name: 'description', type: 'string', required: false, desc: 'Dashboard note description. Defaults to empty on create; omitted values are preserved on update.' },
    { name: 'ui-config', type: 'string', required: false, desc: 'Note style only. Use dashboard-layout update for coordinates. Omitted note style is preserved on update. Retained as a deprecated no-op for settings.' },
    { name: 'filter-name', type: 'string', required: false, desc: 'Saved filter name. Required with --operation default-filter or personal-default-filter.' },
    { name: 'filter', type: 'json', required: false, desc: 'Saved filter in snake_case QP form: root junction_kind (and/or) and ta_filters array; SIMPLE conditions use filter_type="SIMPLE", column_name, table_type ("0" event, "1" user, "2" cluster/tag), select_type, calcu_symbol (C00 equals), and ftv. Do not use metadata table names or property_name/values. Common validates the QP format; ae-cli forwards it without local QP validation. Required with --operation default-filter, personal-default-filter, or business-filter. Pass {"junction_kind":"and","ta_filters":[]} to clear a business filter.' },
    payloadFlag,
  ],
  risk: 'write',
  validate: (ctx) => {
    const copy = optionalNumber(ctx, 'copy-note-id');
    if (copy === undefined) return;
    if (ctx.str('operation') !== 'note-upsert' || !Number.isSafeInteger(copy) || copy <= 0) {
      throw new Error('--copy-note-id requires note-upsert and a positive note ID.');
    }
    if (['note-id', 'note-title', 'description', 'ui-config'].some(name => ctx.has?.(name))) {
      throw new Error('Use --copy-note-id separately from note editing flags.');
    }
  },
  buildInput: (ctx) => compactInput({
    ...projectInput(ctx),
    operation: ctx.str('operation'),
    dashboard_id: optionalNumber(ctx, 'dashboard-id'),
    dashboard_ids: optionalJsonArray(ctx, 'dashboard-ids'),
    dashboard_name: optionalString(ctx, 'dashboard-name'),
    zone_offset: optionalNumber(ctx, 'zone-offset'),
    refresh_type: optionalNumber(ctx, 'refresh-type'),
    dashboard_status: optionalString(ctx, 'dashboard-status'),
    copy_note_id: optionalNumber(ctx, 'copy-note-id'),
    note_id: optionalNumber(ctx, 'note-id'),
    note_title: optionalStringPreserveEmpty(ctx, 'note-title'),
    description: optionalStringPreserveEmpty(ctx, 'description'),
    ui_config: optionalString(ctx, 'ui-config'),
    filter_name: optionalString(ctx, 'filter-name'),
    filter: optionalJson(ctx, 'filter'),
    payload: optionalJson(ctx, 'payload'),
  }),
});
