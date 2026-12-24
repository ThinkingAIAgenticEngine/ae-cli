import { createEngageTaskCapabilityCommand } from '../../shared.js';
import { readOptionalString } from '../../utils.js';

/** Manages a task lifecycle action. */
export const taskManage = createEngageTaskCapabilityCommand({
  resource: 'task', command: 'manage', capabilityId: 'engage-task.task.manage', description: 'Manage a task lifecycle action.',
  flags: [{ name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'task-id', type: 'string', required: true, desc: 'Engagement task ID.' },
    { name: 'action', type: 'string', required: true, desc: 'send, pause, end, approve, deny, or cancel.' },
    { name: 'reason', type: 'string', required: false, desc: 'Review reason.' },
    { name: 'confirm-end-on-approval', type: 'boolean', required: false,
      desc: 'Confirm an approve action will end the task after its send window has passed.' }],
  risk: 'write',
  validate: (ctx) => {
    if (ctx.bool('confirm-end-on-approval') && ctx.str('action') !== 'approve') {
      throw new Error('--confirm-end-on-approval is only valid with --action approve.');
    }
  },
  buildInput: (ctx) => ({ project_id: ctx.num('project-id'), task_id: ctx.str('task-id'), action: ctx.str('action'),
    ...(readOptionalString(ctx, 'reason') !== undefined && { reason: readOptionalString(ctx, 'reason') }),
    ...(ctx.bool('confirm-end-on-approval') && { confirm_end_on_approval: true }) }),
});
