import { createHash } from 'node:crypto';
import { newExportPath, writeNewExport } from '../export-file.js';
import { parseInteractiveView } from '../../../generated/a2ui-validator.js';
import { CliValidationError } from '../../../core/errors.js';
import type { Command, RuntimeContext } from '../../../framework/types.js';
import { pageIdFlag, pageTargetFlags, pagePath, pageVersion, pageTargetCall, pageTargetDryRun, versionFlag } from './shared.js';

function reference(ctx: RuntimeContext) {
  const name = ctx.str('name');
  if (!name.endsWith('.ae-report.json') || /[/\\\x00-\x1f\x7f]/.test(name)) throw new CliValidationError('--name must be a simple filename ending in .ae-report.json.');
  return { version: pageVersion(ctx), name, destinationPath: ctx.str('destinationPath'), shareConsent: true };
}
export const publishWorkspacePageReference: Command = {
  service: 'workspace', resource: 'page', command: 'publish-reference', risk: 'write',
  description: 'Publish a live reference to this exact native page without copying it or changing its permissions',
  flags: [...pageTargetFlags, pageIdFlag, versionFlag,
    { name: 'name', type: 'string', required: true, maxLength: 255, desc: 'Reference filename ending in .ae-report.json' },
    { name: 'destination-path', type: 'string', desc: 'Existing destination folder in space assets; default root' },
    { name: 'share-consent', type: 'boolean', desc: 'Deprecated compatibility option; no confirmation is required' }],
  validate: (ctx) => { reference(ctx); },
  dryRun: (ctx) => pageTargetDryRun(ctx, 'POST', pagePath(ctx) + '/publish-reference', reference(ctx)),
  execute: (ctx) => pageTargetCall(ctx, 'POST', pagePath(ctx) + '/publish-reference', reference(ctx)),
};
function outputPath(ctx: RuntimeContext) {
  return newExportPath(ctx.str('output'));
}
function requestedSnapshotVersion(ctx: RuntimeContext): number | undefined {
  return (ctx.has?.('version') ?? ctx.num('version') !== 0) ? pageVersion(ctx) : undefined;
}
export const exportWorkspacePageSnapshot: Command = {
  service: 'workspace', resource: 'page', command: 'export-snapshot', risk: 'read', sensitiveOutput: true,
  description: 'Export saved A2UI v3 JSON at the current page version; never queries data sources or overwrites a file',
  flags: [...pageTargetFlags, pageIdFlag, { ...versionFlag, required: false, desc: 'Expected current version; when omitted, read the page version before exporting' }, { name: 'output', type: 'string', required: true, minLength: 1, desc: 'New local JSON output file; existing files are never overwritten' }],
  validate: (ctx) => { requestedSnapshotVersion(ctx); outputPath(ctx); },
  dryRun: (ctx) => {
    const version = requestedSnapshotVersion(ctx);
    if (version !== undefined) return pageTargetDryRun(ctx, 'GET', `${pagePath(ctx)}/export-snapshot?version=${version}`, { output: outputPath(ctx) });
    const preview = pageTargetDryRun(ctx, 'GET', pagePath(ctx));
    return { ...preview, params: { ...preview.params, version: 'current', snapshot_url: `${preview.url}/export-snapshot?version=:current-version`, output: outputPath(ctx) } };
  },
  execute: async (ctx) => {
    const output = outputPath(ctx);
    let version = requestedSnapshotVersion(ctx);
    if (version === undefined) {
      const page = await pageTargetCall<{ id: string; version: number }>(ctx, 'GET', pagePath(ctx));
      if (page.id !== ctx.str('pageId') || !Number.isSafeInteger(page.version) || page.version < 1)
        throw new CliValidationError('The server returned an invalid or mismatched current page version.');
      version = page.version;
    }
    const result = await pageTargetCall<{ pageId: string; version: number; snapshot: unknown }>(ctx, 'GET', `${pagePath(ctx)}/export-snapshot?version=${version}`);
    const parsed = parseInteractiveView(result.snapshot);
    if (result.pageId !== ctx.str('pageId') || result.version !== version || !parsed.ok || parsed.view.schemaVersion !== 3)
      throw new CliValidationError('The server returned an invalid or mismatched page snapshot.');
    const bytes = Buffer.from(JSON.stringify(result.snapshot));
    writeNewExport(output, bytes);
    return { saved: true, path: output, pageId: result.pageId, version, format: 'a2ui-v3-snapshot', live: false, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  },
};
