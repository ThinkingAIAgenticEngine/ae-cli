import type { Command, RuntimeContext } from '../../../framework/types.js';
import { buildDataopsApiDryRun, callDataopsApi } from '../shared.js';

const toolName = 'integration_modify_datasource';

function optionalBool(ctx: RuntimeContext, name: string): boolean | undefined {
  const flagName = `--${name}`;
  const hasFlag = process.argv.some((arg) => arg === flagName || arg.startsWith(`${flagName}=`));
  if (!hasFlag) return undefined;
  const raw = ctx.str(name);
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function buildArgs(ctx: RuntimeContext) {
  return {
    spaceCode: ctx.str('spaceCode'),
    dataSourceName: ctx.str('dataSourceName'),
    dataSourceRemark: ctx.str('dataSourceRemark'),
    sharedConfig: optionalBool(ctx, 'sharedConfig'),
    envJsonList: ctx.str('envJsonList'),
  };
}

export const modifyDatasource: Command = {
  service: 'dataops_integration',
  command: '+modify_datasource',
  description: 'Modify a datasource. For separate connections, send both configs in [PROD, DEV] order even when changing only development. Omit sharedConfig and envJsonList to change only the remark. Connection changes may affect running sync solutions.',
  flags: [
    { name: 'spaceCode', type: 'string', required: true, desc: 'Space code' },
    { name: 'dataSourceName', type: 'string', required: true, desc: 'Datasource name' },
    { name: 'dataSourceRemark', type: 'string', required: false, desc: 'New remark (not passed means not modified)' },
    { name: 'sharedConfig', type: 'boolean', required: false, desc: 'Use true for one shared config or false for two configs in [PROD, DEV] order' },
    { name: 'envJsonList', type: 'string', required: false, desc: 'JSON array string with one shared config or two complete configs in [PROD, DEV] order, as in +add_datasource' },
  ],
  risk: 'write',
  dryRun: (ctx) => buildDataopsApiDryRun(ctx, toolName, buildArgs(ctx)),
  execute: async (ctx) => {
    return callDataopsApi(ctx, toolName, buildArgs(ctx));
  },
};
