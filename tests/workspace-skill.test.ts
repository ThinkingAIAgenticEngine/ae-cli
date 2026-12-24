import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';
import workspaceCommands from '../src/commands/workspace/index.ts';
import { validateEvidenceInput } from '../src/commands/workspace/page/evidence-input.ts';
import { formatOutput } from '../src/framework/output.ts';
import { parseInteractiveView } from '../src/generated/a2ui-validator.js';

const skill = fs.readFileSync(new URL('../skills/ae-workspace/SKILL.md', import.meta.url), 'utf8');
const reference = fs.readFileSync(new URL('../skills/ae-workspace/references/commands.md', import.meta.url), 'utf8');
const pageBuilderSkill = fs.readFileSync(new URL('../skills/ae-page-builder/SKILL.md', import.meta.url), 'utf8');
const pageBuilderI18n = YAML.parse(
  fs.readFileSync(new URL('../skills/ae-page-builder/i18n.yaml', import.meta.url), 'utf8'),
) as Record<string, { name?: string; description?: string }>;
const viewSpecRef = fs.readFileSync(new URL('../skills/ae-page-builder/references/view-spec.md', import.meta.url), 'utf8');
const pagesAndDatasourcesRef = fs.readFileSync(
  new URL('../skills/ae-page-builder/references/pages-and-datasources.md', import.meta.url),
  'utf8',
);
const microappRef = fs.readFileSync(
  new URL('../skills/ae-page-builder/references/microapp.md', import.meta.url),
  'utf8',
);
const spec = fs.readFileSync(new URL('../docs/specs/agent-space-workspace-cli.md', import.meta.url), 'utf8');

assert.match(skill, /^name: ae-workspace$/m);
assert.match(skill, /^version: 1\.17\.1$/m);
assert.match(skill, /AgentSpace\.id/);
assert.match(skill, /Never fall back to an account default/);
assert.match(skill, /Transition status: transitional/);
assert.match(skill, /Current transport: CLI-token REST under `\/api\/cli\/workspace\/v1`/);
assert.match(skill, /Gateway target: TBD/);

for (const locale of ['zh', 'en', 'ja', 'ko'] as const) {
  assert.ok(pageBuilderI18n[locale]?.name?.trim(), `ae-page-builder i18n.yaml missing ${locale}.name`);
  assert.ok(pageBuilderI18n[locale]?.description?.trim(), `ae-page-builder i18n.yaml missing ${locale}.description`);
}

assert.match(pageBuilderSkill, /^name: ae-page-builder$/m);
assert.match(pageBuilderSkill, /ae-cli workspace page create/);
for (const guide of [pageBuilderSkill, pagesAndDatasourcesRef, microappRef]) {
  assert.doesNotMatch(guide, /page create[^\n]*--page-key/);
}
assert.match(pageBuilderSkill, /ae-cli workspace page read-evidence/);
assert.match(pageBuilderSkill, /omit `pendingData` and `failedData`/i);
assert.match(pageBuilderSkill, /page create .*--ui @page.json/);
assert.doesNotMatch(
  pageBuilderSkill + pagesAndDatasourcesRef + microappRef + viewSpecRef,
  /--plan(?:-json)?\b|workspace page (?:build|compose|read-missing)\b|workspace web (?:task|decide|extend)\b|AE_EDIT|AE_WEB|recordEditQuestion|"\$SPACE_ID"|"\$PAGE_ID"|<\s*secret\.txt/,
);
assert.match(pageBuilderSkill, /auto-resolved/);
assert.match(pageBuilderSkill, /capabilities\.scriptPublish/);
assert.match(pageBuilderSkill, /ae-page-selection\/v1/);
for (const op of ['init', 'dataset', 'node', 'dataset_rows', 'source', 'control', 'action', 'patch', 'done']) {
  assert.match(pageBuilderSkill, new RegExp(`"op":"${op}"`), `ae-page-builder SKILL.md must document ae-ui-stream op "${op}"`);
}
assert.match(pageBuilderSkill, /node-first/i);
assert.match(pageBuilderSkill, /never scan `\/data\/app`/i);
assert.match(pageBuilderSkill, /For static demos, use `sources\[\]\.kind: "suggestion"` and never create real workspace Threads, tables, or schedules/);
assert.match(pageBuilderSkill, /2>&1/);
assert.match(pageBuilderSkill, /\| head/);
assert.match(pageBuilderSkill, /skip `workspace page list`/i);
assert.match(pageBuilderSkill, /Form.*showRecentRecords: false.*Table/i);
assert.match(microappRef, /showRecentRecords": false[\s\S]*Table/i);
assert.match(viewSpecRef, /showRecentRecords.*false/i);
assert.doesNotMatch(
  pageBuilderSkill + pagesAndDatasourcesRef + microappRef + viewSpecRef,
  /mutually exclusive|pick ONE per `\(sceneId, tableName\)`|Never put both `Form` and an editable `Table`/i,
);
assert.match(viewSpecRef, /seriesField/);
assert.match(viewSpecRef, /24 Values/);
for (const chart of ['combo', 'dual-axis-combo', 'target-bar', 'treemap', 'pareto', 'dumbbell', 'calendar-heatmap', 'rank-trend']) {
  assert.match(viewSpecRef, new RegExp(`"${chart}"`), `view-spec.md must document chartType "${chart}"`);
}
assert.match(pagesAndDatasourcesRef, /ae-cli workspace page patch\b/);
assert.doesNotMatch(pagesAndDatasourcesRef, /check-evidence/);
assert.match(pagesAndDatasourcesRef, /reuse:\s*\{\s*dataset,\s*source,\s*readAt,\s*watermark,\s*reuseProof\s*\}/);
assert.match(pagesAndDatasourcesRef, /patch-card[\s\S]*_type[\s\S]*datasetId/);
assert.match(viewSpecRef, /Omit `pendingData` and `failedData`/);
assert.match(viewSpecRef, /badgeColumns[^\n]+negative[^\n]+warning[^\n]+positive[^\n]+neutral/);
assert.match(pageBuilderSkill, /workspace meta upsert[\s\S]*initialRows[\s\S]*app-table/);
assert.match(pageBuilderSkill, /workspace member list[\s\S]*workspace member add[\s\S]*workspace member update/);
assert.match(pageBuilderSkill, /"op":"done"[\s\S]*close the fence[\s\S]*page create [^\n]*--from-stream/);
assert.match(viewSpecRef, /horizontal-bar/);
assert.match(viewSpecRef, /rightSeries/);
assert.match(viewSpecRef, /comboTypes/);
assert.match(viewSpecRef, /polarity/);
assert.match(pagesAndDatasourcesRef, /Saving a fixed page registers its asset with the same page permissions/);
assert.match(pagesAndDatasourcesRef, /ae-cli analysis report-data run[^\n]*--preview-rows 1/);

// Verify total ae-page-builder corpus stays concise (no regression back to 88 KB wall of text)
const totalPageBuilderBytes = Buffer.byteLength(
  pageBuilderSkill + viewSpecRef + pagesAndDatasourcesRef + microappRef,
  'utf8',
);
assert.ok(
  totalPageBuilderBytes < 34 * 1024,
  `ae-page-builder docs should remain concise (< 34 KiB), got ${totalPageBuilderBytes} bytes`,
);

// Verify the inline example JSONs in examples/ pass validator
for (const exampleFile of ['private-demo.json', 'record-form.json']) {
  const raw = JSON.parse(
    fs.readFileSync(new URL(`../skills/ae-page-builder/examples/${exampleFile}`, import.meta.url), 'utf8'),
  );
  assert.equal(parseInteractiveView(raw).ok, true, `examples/${exampleFile} must pass parseInteractiveView`);
}

const metaExample = microappRef.match(/```json\s*([\s\S]*?)\s*```/);
assert.ok(metaExample, 'The Meta reference must provide a copyable JSON definition');
const meta = JSON.parse(metaExample[1]);
assert.ok(meta.sceneId && meta.tableName && meta.title && meta.initialStatus);
assert.ok(meta.fields.length > 0 && meta.fields.every((field: Record<string, string>) => field.key && field.label && field.type));
assert.ok(meta.actions.some((action: { actionId: string; label: string; allowedRoles: string[]; fromStatuses: string[]; toStatus: string }) =>
  action.actionId && action.label && action.allowedRoles.length && action.fromStatuses.includes(meta.initialStatus) && action.toStatus));

const row = { rowId: 'record-1', values: { status: 'pending' } };
const payload = { version: 3, datasets: { proposals: { columns: [], rows: [row] } } };
for (const [command, value] of [['get', 3], ['data', [row]]] as const) {
  const expr = pagesAndDatasourcesRef.match(new RegExp(`^ae-cli workspace page ${command} [^\\n]+--jq '([^']+)'`, 'm'))?.[1];
  assert.ok(expr, `page ${command} must include a runnable --jq projection`);
  assert.deepEqual(JSON.parse(await formatOutput(payload, 'json', expr)).data, value);
}

// Ensure every registered workspace command is documented across ae-workspace + ae-page-builder references
const combinedDocs = [reference, pageBuilderSkill, viewSpecRef, pagesAndDatasourcesRef, microappRef].join('\n');
for (const command of workspaceCommands) {
  const commandPath = [command.resource, command.command].filter(Boolean).join(' ');
  assert.ok(
    combinedDocs.includes(`\`${commandPath}\``) || combinedDocs.includes(`\`ae-cli workspace ${commandPath}\``),
    `${commandPath} must be documented across ae-workspace or ae-page-builder`,
  );
}
assert.match(
  pagesAndDatasourcesRef,
  /^\|\s*`ae-cli workspace page archive`\s*\|[^|]+\|\s*high-risk-write\s*\|$/m,
  'Page archive documentation must expose high-risk-write',
);
assert.match(reference, /Uploads are capped at 50 MB/);
assert.match(reference, /refuse to replace an existing local file/);
assert.match(reference, /Ownership transfer is a distinct command/);
assert.match(spec, /implemented across the paired ae-cli and te-claude changes/);
assert.match(spec, /There is no implicit default-personal-space fallback/);
assert.match(spec, /Gateway target metadata is not yet available/);

// Moved or retired reference/example files must no longer exist in skills/ae-workspace/
for (const moved of ['a2ui-format.md', 'pages.md', 'refresh.md', 'records.md', 'publication.md', 'conversation-pages.md']) {
  assert.equal(
    fs.existsSync(new URL(`../skills/ae-workspace/references/${moved}`, import.meta.url)),
    false,
    `${moved} must be removed from skills/ae-workspace/references/`,
  );
}

// Strict separation & pure-English runtime skills
const workspaceSkillFiles = [
  '../skills/ae-workspace/SKILL.md',
  '../skills/ae-workspace/references/commands.md',
  '../skills/ae-workspace/references/conversation-data.md',
];
for (const file of workspaceSkillFiles) {
  const content = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.doesNotMatch(content, /ae-page-builder/i, `${file} must not mention ae-page-builder`);
  assert.doesNotMatch(content, /\p{Script=Han}/u, `${file} must be 100% pure English`);
  assert.doesNotMatch(content, /xinmei_ad_opt|proposalReview/, `${file} must not contain Xinmei or proposalReview`);
}

const pageBuilderFiles = [
  '../skills/ae-page-builder/SKILL.md',
  '../skills/ae-page-builder/references/view-spec.md',
  '../skills/ae-page-builder/references/pages-and-datasources.md',
  '../skills/ae-page-builder/references/microapp.md',
];
for (const file of pageBuilderFiles) {
  const content = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.ok(content.trim().length > 0, `${file} must be non-empty`);
  assert.doesNotMatch(content, /\p{Script=Han}/u, `${file} must be 100% pure English`);
  assert.doesNotMatch(content, /\bae-workspace\b/i, `${file} must not reference ae-workspace as a paired skill`);
  assert.doesNotMatch(content, /xinmei_ad_opt|proposalReview/, `${file} must not contain Xinmei or proposalReview`);
}

const inlineRead = pagesAndDatasourcesRef.match(/^ae-cli workspace page read-evidence --query-json '([^']+)'$/m);
assert.ok(inlineRead);
const sampleQuery = JSON.parse(inlineRead[1]);
assert.doesNotThrow(() => validateEvidenceInput(sampleQuery));
assert.equal(sampleQuery.mapping.ownerScope, undefined);
assert.throws(() =>
  validateEvidenceInput({
    ...sampleQuery,
    mapping: { ...sampleQuery.mapping, ownerScope: 'current_user' },
  }),
);

const inlineMapping = pagesAndDatasourcesRef.match(/--mapping '([^']+)'/);
assert.ok(inlineMapping, 'Datasource binding needs an inline CLI example');
const readOnly = JSON.parse(inlineMapping[1]);
assert.equal(readOnly.kind, 'app-table');
assert.equal(readOnly.recordMode, 'read');
assert.equal(readOnly.ownerScope, undefined);
assert.doesNotMatch(microappRef, /"read"\s*:|readableRoles/);

console.log('workspace skill tests passed');
