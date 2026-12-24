import type { Flag, RuntimeContext } from '../../../framework/types.js';
import {
  compactInput, createAnalysisCapabilityCommand, optionalBoolean, optionalJson, optionalNumber,
  optionalString, projectIdFlag, projectInput,
} from '../capability-shared.js';

const boardFlags: Flag[] = [
  projectIdFlag,
  { name: 'dashboard-id', type: 'number', required: true, desc: 'Analysis dashboard ID.' },
];
const editFlags: Flag[] = [
  ...boardFlags,
  { name: 'reports-version', type: 'number', required: true, desc: 'Current reports_version from dashboard-layout get.' },
  { name: 'preview', type: 'boolean', required: false, desc: 'Return the calculated layout and affected cards without saving.' },
];

function board(ctx: RuntimeContext) {
  const id = ctx.num('dashboard-id');
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('--dashboard-id must be a positive integer.');
  return { ...projectInput(ctx), dashboard_id: id };
}

function edit(ctx: RuntimeContext) {
  const version = ctx.num('reports-version');
  if (!Number.isSafeInteger(version) || version < 0 || version === Number.MAX_SAFE_INTEGER) {
    throw new Error('--reports-version must be a safely incrementable non-negative integer.');
  }
  return { ...board(ctx), reports_version: version, preview: optionalBoolean(ctx, 'preview') };
}

function cardId(id: unknown): string {
  if (typeof id !== 'string' || !/^(?:note_|tag_)?[1-9][0-9]*$/.test(id)) {
    throw new Error('Expected a card ID string from dashboard-layout get, e.g. "123", "note_4" or "tag_5".');
  }
  return id;
}

function validateChange(change: Record<string, unknown>, index: number, mode: string): string {
  const id = cardId(change?.id);
  const { x, y, from, new_row, add_tag, add_report } = change;
  const inserting = ['top', 'bottom', 'before', 'after'].includes(mode);
  if ((x === undefined) !== (y === undefined)) {
    throw new Error(`Card ${id} requires both x and y.`);
  }
  if (x !== undefined) {
    if (inserting) throw new Error(`Omit x and y for --mode ${mode}.`);
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)
      || x < 0 || x > 19 || y < 0 || y > 10000) {
      throw new Error(`Card ${id} requires integer x in 0..19 and y in 0..10000.`);
    }
  }
  if (mode === 'group' && (index === 0) !== (x !== undefined)) {
    throw new Error('Supply x and y only on the first card in group mode.');
  }
  for (const [key, value] of Object.entries({ new_row, add_tag, add_report })) {
    if (value !== undefined && typeof value !== 'boolean') throw new Error(`${key} must be a boolean.`);
  }
  if (new_row && !inserting) throw new Error('new_row requires top, bottom, before or after.');
  if (add_tag && !id.startsWith('tag_')) throw new Error('add_tag requires a tag card ID.');
  if ((add_report || from !== undefined) && !/^\d+$/.test(id)) throw new Error('add_report and from require a report card ID.');
  if (from !== undefined && !/^\d+$/.test(cardId(from))) throw new Error('from requires a source report card ID.');
  return id;
}

export const dashboardLayoutGet = createAnalysisCapabilityCommand({
  resource: 'dashboard-layout',
  command: 'get',
  capabilityId: 'analysis.dashboard_layout.get',
  description: 'Read all report, note and tag cards, saved or suggested grid boxes, allowed sizes and layout version.',
  flags: boardFlags,
  risk: 'read',
  buildInput: board,
});

export const dashboardLayoutUpdate = createAnalysisCapabilityCommand({
  resource: 'dashboard-layout',
  command: 'update',
  capabilityId: 'analysis.dashboard_layout.update',
  description: 'Preview or save a batch of card moves, resizes, presentation copies, insertions or missing grid entries.',
  flags: [
    ...editFlags,
    { name: 'mode', type: 'string', required: false, desc: 'patch (default, reject collisions), push, top, bottom, before, after, group or repair.' },
    { name: 'changes', type: 'json', required: false, desc: 'Ordered array of {id,x?,y?,frame_size?,w?,h?,new_row?,from?,add_report?,add_tag?}. IDs are strings. Use w/h for notes, frame_size for reports and tags. Omit for repair.' },
    { name: 'anchor', type: 'string', required: false, desc: 'Existing card ID for before or after insertion.' },
    { name: 'source-dashboard-id', type: 'number', required: false, desc: 'Board containing the report cards named by from. Defaults to this board.' },
  ],
  risk: 'write',
  buildInput: (ctx) => {
    const mode = optionalString(ctx, 'mode') ?? 'patch';
    if (!['patch', 'push', 'top', 'bottom', 'before', 'after', 'group', 'repair'].includes(mode)) {
      throw new Error('Invalid --mode for dashboard-layout update.');
    }
    const anchor = optionalString(ctx, 'anchor');
    if (['before', 'after'].includes(mode) !== (anchor !== undefined)) {
      throw new Error('Only before/after require --anchor.');
    }
    const input = optionalJson(ctx, 'changes');
    const changes = input === undefined ? [] : input;
    if (!Array.isArray(changes) || (mode === 'repair') !== (changes.length === 0)) {
      throw new Error('--changes must be a nonempty array except for repair, which accepts no changes.');
    }
    const ids = changes.map((change, index) => validateChange(change, index, mode));
    if (anchor !== undefined && ids.includes(anchor)) throw new Error('The --anchor card cannot be moved.');
    const source = optionalNumber(ctx, 'source-dashboard-id');
    if (source !== undefined && (!Number.isSafeInteger(source) || source <= 0 || !changes.some(c => c.from !== undefined))) {
      throw new Error('--source-dashboard-id requires a positive integer and at least one from card.');
    }
    if (new Set(ids).size !== ids.length) throw new Error('Duplicate card ID in --changes.');
    return compactInput({
      ...edit(ctx), mode, changes, anchor: anchor === undefined ? undefined : cardId(anchor),
      source_dashboard_id: source,
    });
  },
});

export const dashboardLayoutRemove = createAnalysisCapabilityCommand({
  resource: 'dashboard-layout',
  command: 'remove',
  capabilityId: 'analysis.dashboard_layout.remove',
  description: 'Detach reports or tags and delete selected dashboard notes. Compact remaining cards.',
  flags: [...editFlags, { name: 'card-ids', type: 'json', required: true, desc: 'Array of card ID strings. Removing a note deletes its content.' }],
  risk: 'high-risk-write',
  buildInput: (ctx) => {
    const ids = ctx.json('card-ids');
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) {
      throw new Error('--card-ids must be a nonempty array of unique card IDs.');
    }
    return compactInput({ ...edit(ctx), changes: ids.map(id => ({ id: cardId(id) })) });
  },
});

export default [dashboardLayoutGet, dashboardLayoutUpdate, dashboardLayoutRemove];
