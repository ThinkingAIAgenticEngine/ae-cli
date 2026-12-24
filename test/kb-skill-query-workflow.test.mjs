import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = readFileSync(path.join(ROOT, 'skills/ae-kb/SKILL.md'), 'utf8');
const discovery = readFileSync(path.join(ROOT, 'skills/ae-kb-discovery/SKILL.md'), 'utf8');
const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const readmeZh = readFileSync(path.join(ROOT, 'README.zh.md'), 'utf8');
const openSourceReadme = readFileSync(
  path.join(ROOT, 'open-source/README.opensource.md'),
  'utf8',
);
const openSourceReadmeZh = readFileSync(
  path.join(ROOT, 'open-source/README.opensource.zh.md'),
  'utf8',
);
const workflow = readFileSync(
  path.join(ROOT, 'skills/ae-kb/references/query-workflow.md'),
  'utf8',
);

function test(name, fn) {
  fn();
  console.log(`  OK: ${name}`);
}

function sectionBetween(source, startHeading, endHeading) {
  const start = source.indexOf(startHeading);
  const end = source.indexOf(endHeading, start + startHeading.length);
  assert.notEqual(start, -1, `${startHeading} not found`);
  assert.notEqual(end, -1, `${endHeading} not found`);
  assert.ok(end > start, `${endHeading} must appear after ${startHeading}`);
  return source.slice(start, end);
}

console.log('kb skill query workflow tests');

test('trusted explicit and preferred sources use separate discovery routes', () => {
  assert.match(discovery, /explicitly referenced[\s\S]*do not call `\+list`/);
  assert.match(discovery, /preferred candidates[\s\S]*call `\+list`/);
  assert.match(discovery, /Metadata never counts as answer evidence/);
  assert.match(discovery, /at most three distinct newly discovered knowledge bases/);
  assert.match(discovery, /multi-source `\+ask`/);
  assert.match(workflow, /Explicit references and preferred candidates do not consume that budget/);
  assert.match(workflow, /\+ask.*always pass `--sources` containing only the relevant authorized sources/);
  assert.match(skill, /trusted active-source context or `\+list` output/);
});

test('kb discovery prioritizes project_semantic for live project analysis while preserving global discovery', () => {
  assert.match(discovery, /optional `kbKind`/);
  assert.match(discovery, /Older servers may omit `kbKind`/);
  assert.match(discovery, /`kbKind: "project_semantic"`[\s\S]*`targetType: project`/);
  assert.match(discovery, /If the target project has no bound `project_semantic` KB, do not block/);
  assert.match(discovery, /Never substitute unrelated company-wide static archive KBs or daily-snapshot KBs for live project data queries/);
  assert.doesNotMatch(discovery, /unless[\s\S]{0,120}confirm (?:that )?the (?:requested )?module is untracked/);
  assert.match(
    discovery,
    /untracked or out of scope, report that boundary directly rather than expanding to other KBs to backfill numbers[\s\S]*explicitly direct you to that specific target/,
  );
  assert.match(
    discovery,
    /untracked or out of scope, state that boundary directly instead of searching other KBs for a proxy, unless those semantics explicitly point to a specific external source or project/,
  );
  assert.match(discovery, /preserve the full zero-manual-selection global auto-discovery and ranking workflow/);
});

test('main skill delegates query flow to the reference', () => {
  const explore = sectionBetween(
    skill,
    '### Explore Knowledge Base Pages',
    '### Remove One Source',
  );
  assert.match(explore, /references\/query-workflow\.md/);
  assert.match(explore, /same-page read windows/);
  assert.match(explore, /linked-page re-grep/);
  assert.match(explore, /outline-derived ranges/);
  assert.doesNotMatch(explore, /On a long page/);
});

test('+ask contract does not expose max-turns', () => {
  const ask = sectionBetween(skill, '### `+ask`', '### `+ask-status`');
  assert.doesNotMatch(ask, /max-turns|maxTurns/);
});

test('+ask documents the unified typed error envelope', () => {
  const ask = sectionBetween(skill, '### `+ask`', '### `+ask-status`');
  assert.match(ask, /error\.type.*api/);
  assert.match(ask, /error\.code/);
  assert.match(ask, /model_unavailable/);
  assert.match(ask, /retrieval_error/);
  assert.doesNotMatch(ask, /category|retryable|model_error|invalid_sources/);
});

test('+ask-status preserves failed execution code inside success data', () => {
  const status = sectionBetween(skill, '### `+ask-status`', '### `+list`');
  assert.match(status, /data\.error\.code/);
});

test('retrieval numeric ranges match the server contract', () => {
  const grep = sectionBetween(skill, '### `+grep`', '### `+read`');
  const read = sectionBetween(skill, '### `+read`', '### `+new`');
  assert.match(grep, /--top-k.*1-50/);
  assert.match(read, /--offset.*integer.*1-based|--offset.*1-based.*integer/);
  assert.match(read, /--limit.*1-2000/);
  assert.doesNotMatch(read, /1-10000/);
});

test('workflow chooses read windows by observable branch', () => {
  const locator = sectionBetween(
    workflow,
    '3. **Choose the section locator.**',
    '4. **Read the selected window.**',
  );
  assert.match(locator, /Section preview of a page group/);
  assert.match(workflow, /`sectionStartLine` \/ `sectionEndLine` are the section boundaries/);
  assert.match(workflow, /Use\s+them as the read window/);
  assert.match(workflow, /widen to the section boundary in one\s+more call/);
  assert.match(locator, /read the section range with/);
  assert.match(locator, /narrow the window under the section boundary/);
  assert.match(workflow, /enclosing heading-section\s+boundaries/);
  assert.match(workflow, /maximum boundary when choosing a\s+smaller window/);
  assert.match(locator, /`--offset sectionStartLine`/);
  assert.match(locator, /`--limit sectionEndLine - sectionStartLine \+ 1`/);
  assert.match(locator, /widen\s+once up to the section range/);
  assert.match(locator, /Do not crawl by shifting\s+offsets line by\s+line/);
  assert.match(locator, /Linked or related page/);
  assert.match(locator, /run `\+grep --paths '\["<new-page>"\]'`/);
  assert.match(locator, /No reliable range/);
  assert.match(locator, /call\s+`\+read --outline`/);
  assert.doesNotMatch(locator, /On a long page/);
});

test('workflow accepts bare read only after complete response evidence', () => {
  const locator = sectionBetween(
    workflow,
    '3. **Choose the section locator.**',
    '4. **Read the selected window.**',
  );
  assert.match(locator, /startLine: 1/);
  assert.match(locator, /endLine: totalLines/);
  assert.match(locator, /truncated: false/);
  assert.match(workflow, /do not\s+shell-truncate with `\| head`/);
});

test('known paths bypass redundant navigation within a stable retrieval context', () => {
  assert.match(workflow, /Known-page fast path/);
  assert.match(workflow, /same host, identity, KB and published revision/);
  assert.match(workflow, /links returned by `\+index`, `\+grep` or `\+read`/);
  assert.match(workflow, /do not repeat indexing or broad directory searches/);
  assert.match(workflow, /only read a domain, catalog or parent page when/);
  assert.match(workflow, /definitions, parameters and boundaries.*analysis handoff/s);
});

test('a known path does not waive retrieval for a new project analysis question', () => {
  assert.match(workflow, /For each new analysis question, reuse exact navigation where\s+applicable and make a fresh `\+grep` or content `\+read` against the current project's resolved KB/);
  assert.match(workflow, /Results from a previous question do not satisfy the automatic project KB preflight/);
  assert.match(workflow, /If no obvious page matches, search the closest valid paths returned by navigation/);
});

test('automatic project retrieval and general discovery have separate fallbacks', () => {
  const project = sectionBetween(workflow, '## Automatic project semantic KB retrieval', '## Other KB queries');
  const general = sectionBetween(workflow, '## Other KB queries', '## Retrieval steps');
  const steps = sectionBetween(workflow, '## Retrieval steps', '## Anti-pattern: same-page offset crawling');
  assert.match(project, /no valid retrieval path[\s\S]*no relevant hits[\s\S]*continue ordinary analysis/);
  assert.match(project, /Do not return to discovery or search another KB/);
  assert.match(steps, /For automatic project retrieval, reuse previously\s+read content only for the same question/);
  assert.match(general, /return to discovery for the next allowed candidate/);
  assert.doesNotMatch(steps, /return to discovery|go back to discovery/);
  const explore = sectionBetween(skill, '### Explore Knowledge Base Pages', '### Remove One Source');
  assert.match(explore, /automatic project semantic KB[\s\S]*project-target get[\s\S]*Other KB queries/);
});

test('short linked pages use a bounded read before optional section localization', () => {
  const locator = sectionBetween(
    workflow,
    '3. **Choose the section locator.**',
    '4. **Read the selected window.**',
  );
  assert.match(locator, /Short or unknown-length linked page/);
  assert.match(locator, /`--offset 1 --limit 200 --expand none`/);
  assert.match(locator, /startLine: 1.*endLine: totalLines.*truncated: false/s);
  assert.match(locator, /outline is not a prerequisite/);
  assert.match(locator, /If partial.*missing evidence.*same page/s);
  assert.match(locator, /Do not reuse a range from another page/);
  assert.match(workflow, /Independent, already identified pages may be read in parallel/);
});

test('workflow requires subquestion coverage before answering', () => {
  const assess = sectionBetween(
    workflow,
    '5. **Assess coverage, then answer or iterate.**',
    '## Anti-pattern: same-page offset crawling',
  );
  assert.match(assess, /Map the user's question into\s+subquestions/);
  assert.match(assess, /every answered subquestion is supported by read sections/);
  assert.match(assess, /not covered by the knowledge base/);
  assert.match(assess, /do not\s+attach a confident (?:value|fact)\s+from general knowledge/);
});

test('read coverage requires KB sources for knowledge facts while handing live data to analysis', () => {
  const readCoverage = sectionBetween(
    workflow,
    '**Read coverage:**',
    '5. **Assess coverage, then answer or iterate.**',
  ).replace(/\s+/g, ' ');
  assert.match(readCoverage, /for knowledge-only answers.*every answered subquestion.*sections actually read/i);
  assert.match(readCoverage, /For business data analysis.*definitions and boundaries.*hand off/i);
  assert.match(readCoverage, /live values do not need KB text as their source/i);
  assert.doesNotMatch(readCoverage, /until every subquestion of the user's question/i);
});

test('knowledge coverage gaps hand business data analysis back to analysis discovery', () => {
  const assess = sectionBetween(
    workflow,
    '5. **Assess coverage, then answer or iterate.**',
    '## Anti-pattern: same-page offset crawling',
  );
  assert.ok(
    /business data (?:analysis|task)|data question/i.test(assess) &&
      /ae-analysis/.test(assess),
    'The coverage assessment must distinguish business data analysis from knowledge-only answers and continue through ae-analysis.',
  );
  assert.ok(
    /retain|preserve|carry/i.test(assess) && /KB evidence|knowledge-base evidence|read evidence/i.test(assess),
    'An analysis handoff must retain read KB evidence and its limitations.',
  );
});

test('workflow treats catalog pages as navigation, not answer sources', () => {
  const steps = sectionBetween(
    workflow,
    '1. **Index the candidate.**',
    '3. **Choose the section locator.**',
  );
  // Two-tier navigation: root index routes at module level only; read catalog for detail paths when needed.
  assert.match(steps, /routes at module level only/);
  assert.match(steps, /module's catalog page\s+\(`wiki\/modules\/<module>\/catalog\.md`\)/);
  assert.match(steps, /catalog itself is\s+navigation, not an answer source/);
  // pageKind consumption: catalog hits yield detail-page paths rather than answer text
  assert.match(steps, /pageKind: "catalog"` marks a module directory page/);
  assert.match(steps, /add the\s+detail-page paths you see there to your read list/);
  assert.match(steps, /instead of reading the\s+catalog as an answer source/);
});

test('workflow enforces 200-line prefix coverage, 100-heading outline fallback, truncation termination, conflict reporting, and English purity', () => {
  const cjkOrFullwidth = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af\u3000-\u303f\uff00-\uffef]/u;
  assert.doesNotMatch(workflow, cjkOrFullwidth, 'query-workflow.md must stay pure English');
  assert.doesNotMatch(workflow, /leading-snapshot|leading snapshot|problem-domain entry/i);

  const locator = sectionBetween(
    workflow,
    '3. **Choose the section locator.**',
    '4. **Read the selected window.**',
  ).replace(/\s+/g, ' ');
  const readWindow = sectionBetween(
    workflow,
    '4. **Read the selected window.**',
    '5. **Assess coverage, then answer or iterate.**',
  ).replace(/\s+/g, ' ');
  const assess = sectionBetween(
    workflow,
    '5. **Assess coverage, then answer or iterate.**',
    '## Anti-pattern: same-page offset crawling',
  ).replace(/\s+/g, ' ');

  // Bounded 200-line prefix metadata checks + workspace analysis handoff
  assert.match(locator, /multi-source YAML frontmatter/i);
  assert.match(locator, /partialLine/);
  assert.match(locator, /legacy Host responses omitting `partialLine`.*`content` ends in `"…"`/i);
  assert.match(locator, /a bounded prefix is not proof of full coverage/i);
  assert.match(assess, /analysis-workflow\.md/);

  // --outline 100-heading cap and single-page +grep fallback
  assert.match(locator, /heading navigation only, never answer evidence/i);
  assert.match(locator, /100 headings/i);
  assert.match(locator, /single-page `\+grep`/i);

  // Distinguish multi-line window truncation (narrow at most once) vs oversized single physical line (> 60,000 chars, zero repeat)
  assert.match(readWindow, /60,000/);
  assert.match(readWindow, /`endLine > startLine`/);
  assert.match(readWindow, /legacy Host responses omitting `partialLine`.*`content` ending in `"…"`/i);
  assert.match(readWindow, /at most once/i);
  assert.match(readWindow, /`startLine === endLine`/);
  assert.match(readWindow, /`partialLine: true`/);
  assert.match(readWindow, /legacy Host `startLine === endLine`.*`content` ending in `"…"`/i);
  assert.match(readWindow, /never repeat `\+read` on the same `\(path, offset\)`/i);
  assert.match(readWindow, /evidence gap/i);

  // Four-way conflicts/discrepancies and legacy / read-only imported snapshot degradation
  assert.match(assess, /true conflict/i);
  assert.match(assess, /undetermined comparability/i);
  assert.match(assess, /documented supersession.*current effective value/i);
  assert.match(assess, /legacy knowledge bases and read-only imported snapshots/i);
  assert.match(assess, /zero `\+grep` hits for a conflict prefix/i);
});

test('source deletion discovers an exact source ID first and keeps legacy compatibility explicit', () => {
  const sourceFlow = sectionBetween(
    skill,
    '### List Sources',
    '### Delete a Knowledge Base',
  );
  assert.match(sourceFlow, /ae-cli kb \+list-sources --name/);
  assert.match(sourceFlow, /exact `id`/);
  assert.match(sourceFlow, /ae-cli kb \+rm-source[\s\S]*--id/);
  assert.match(sourceFlow, /legacy compatibility/i);
  assert.match(sourceFlow, /do not guess (?:a )?source ID/i);
  assert.match(sourceFlow, /high-risk-write/);
  assert.match(sourceFlow, /Transition status: transitional/);
});

test('English and Chinese READMEs document ID-first source deletion and the legacy flag', () => {
  for (const documentation of [
    readme,
    readmeZh,
    openSourceReadme,
    openSourceReadmeZh,
  ]) {
    assert.match(documentation, /ae-cli kb \+list-sources --name/);
    assert.match(documentation, /ae-cli kb \+rm-source[^\n]*--id/);
    assert.match(documentation, /--display-name/);
  }
  assert.match(readme, /legacy compatibility/i);
  assert.match(readmeZh, /兼容旧命令/);
});

test('ae-kb skill contract > documents compile and schema model references', () => {
  const management = sectionBetween(
    skill,
    '### Generate Schema and Compile',
    '### Check Knowledge Base Status',
  );
  assert.match(management, /ae-cli agent \+list-models/);
  assert.match(management, /model record `id`/);
  assert.match(management, /`modelId`/);
  assert.match(management, /`modelId::scope`/);
  assert.match(management, /ae-cli kb \+schema --name engineering-handbook --scope company\n/);
  assert.match(management, /ae-cli kb \+compile --name engineering-handbook --scope company --mode incremental\n/);
  assert.match(management, /By default, omit `--model`/);
  assert.match(management, /`\+compile` inherits .*?`TE_AGENT_CURRENT_MODEL_ID`/);
  assert.match(management, /`\+schema` uses the server default/);
  assert.match(management, /Preserve an explicit choice from the user or task configuration/);
  assert.match(management, /Never infer a model reference from the assistant's self-description/);
  assert.match(management, /`virtual:company-auto:v1`/);
  assert.doesNotMatch(management, /--model <model-ref>/);
  assert.doesNotMatch(management, /model display name/i);
});

test('ae-kb skill contract > documents read expansion and the 2000 line limit', () => {
  const read = sectionBetween(skill, '### `+read`', '### `+new`');
  assert.match(read, /--expand block\|none/);
  assert.match(read, /1-2000/);
  assert.doesNotMatch(read, /10000/);
  assert.match(workflow, /--expand block/);
  assert.match(workflow, /--expand none/);
});

test('ae-kb skill contract > documents optional exact scope for every name-based management command', () => {
  for (const command of [
    'add',
    'url',
    'schema',
    'compile',
    'status',
    'list-sources',
    'rm-source',
    'remove',
  ]) {
    assert.match(
      skill,
      new RegExp(`ae-cli kb \\+${command}[^\\n]*\\[--scope personal\\|company\\]`),
      `${command} must document optional personal/company scope`,
    );
  }
});

test('ae-kb skill contract > excludes the retired kb +query command', () => {
  for (const documentation of [
    skill,
    workflow,
    readme,
    readmeZh,
    openSourceReadme,
    openSourceReadmeZh,
  ]) {
    assert.doesNotMatch(documentation, /\bae-cli kb \+query\b/);
  }
});

console.log('All kb skill query workflow tests passed.');
