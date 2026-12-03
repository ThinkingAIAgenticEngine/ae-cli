import { executeCapabilityWithEnvelope } from '../../../../core/capability-api.js';
import { createEngageSettingCapabilityCommand } from '../../shared.js';
import { printError } from '../../../../framework/output.js';

const statusCapabilityId = 'engage-setting.client_channel_test.status';

function contentList(ctx: { json(name: string): unknown }): unknown[] {
  const value = ctx.json('content-list') ?? [];
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object'
    || Array.isArray(item) || Object.keys(item).length !== 2
    || typeof item.key !== 'string' || !item.key.trim()
    || typeof item.value !== 'string')) {
    printError('validation', '--content-list must contain only {"key":"...","value":"..."} entries.',
      'Use [] for a client channel with no template parameters.');
    process.exit(1);
  }
  return value;
}

/** Starts the Hermes client-channel Debug task; optional waiting polls the dedicated result capability. */
export const clientChannelTestStart = createEngageSettingCapabilityCommand({
  resource: 'client-channel-test',
  command: 'start',
  capabilityId: 'engage-setting.client_channel_test.start',
  description: 'Start a client-triggered channel send test for a registered Debug device.',
  flags: [
    { name: 'project-id', type: 'number', required: true, alias: 'p', desc: 'Numeric project ID.' },
    { name: 'channel-id', type: 'string', required: true, desc: 'Client-triggered channel ID.' },
    { name: 'device-id', type: 'string', required: true, desc: 'Registered Debug device ID.' },
    { name: 'content-list', type: 'json', desc: 'Channel template key/value entries; defaults to [] for channels without template parameters.' },
    { name: 'wait', type: 'boolean', desc: 'Poll the Debug result after starting; defaults to false.' },
    { name: 'timeout-seconds', type: 'number', min: 1, max: 3600, desc: 'Maximum wait time in seconds; default 120.' },
    { name: 'poll-interval-seconds', type: 'number', min: 1, max: 60, desc: 'Result polling interval in seconds; default 5.' },
  ],
  risk: 'write',
  validate: (ctx) => { contentList(ctx); },
  buildInput: (ctx) => ({
    project_id: ctx.num('project-id'),
    channel_id: ctx.str('channel-id'),
    device_id: ctx.str('device-id'),
    content_list: contentList(ctx),
  }),
  postProcess: async (data, input, ctx) => {
    if (!ctx.bool('wait')) return data;
    const taskId = (data as { task_id?: unknown })?.task_id;
    if (typeof taskId !== 'string' || !taskId) return data;
    const timeout = (ctx.optionalNum('timeout-seconds') ?? 120) * 1000;
    const interval = (ctx.optionalNum('poll-interval-seconds') ?? 5) * 1000;
    const deadline = Date.now() + timeout;
    let result: unknown;
    while (true) {
      result = (await executeCapabilityWithEnvelope(ctx.host(), 'engage', statusCapabilityId, {
        project_id: input.project_id,
        task_id: taskId,
      })).data;
      const state = (result as { status?: unknown })?.status;
      if (state === 'success' || state === 'fail' || state === 'timeout') {
        return { task_id: taskId, result, wait_timed_out: false };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { task_id: taskId, result, wait_timed_out: true };
      await new Promise((resolve) => setTimeout(resolve, Math.min(interval, remaining)));
    }
  },
});
