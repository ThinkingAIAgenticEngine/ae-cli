import { TeAgentApiError } from '../../../core/te-agent-client.js';
import { pollReadEvidence, readUnconfirmed, retryHint } from './query-evidence.js';
import { parseInteractiveView } from '../../../generated/a2ui-validator.js';
import { invalidViewError } from '../view/validation-error.js';
import { CliValidationError, PermissionError } from '../../../core/errors.js';
import type { RuntimeContext } from '../../../framework/types.js';
import { patchWorkspaceApi } from '../client.js';
import { checkTarget, pageBrowserUrl } from './session.js';
import { pageReceipt } from './receipt.js';
import {
  type Obj,
  object,
  key,
  only,
  evidenceId,
  validateEvidenceInput,
  evidenceDigest,
  evidenceRequestId,
} from './evidence-input.js';

// Queries are local instructions only. Neither request parameters nor reuse proofs enter the stored view.
const webEvidenceColumns = [
  { key: 'webUrl', label: 'Web URL', type: 'string', nullable: false },
  { key: 'webExcerpt', label: 'Source excerpt', type: 'string', nullable: false },
];

function parse(input: Obj) {
  // A summary written before the first read cannot describe the actual result, even after success.
  const { datasets, sources = [], ui, summary: _prefilled, ...page } = input;
  if (
    !Array.isArray(datasets) ||
    !datasets.every(object) ||
    !Array.isArray(sources) ||
    !sources.every(object) ||
    !Array.isArray(ui) ||
    !ui.every(object)
  )
    throw new CliValidationError('Supply A2UI v3 components, source references and datasets.');
  const initialDatasets = new Map<string, Obj>();
  const blocks = datasets.flatMap((entry, index) => {
    const { query: operation, ...dataset } = entry;
    const id = dataset.id;
    const error = new CliValidationError(
      'Invalid datasets[' +
        index +
        ']. Supply a unique id, declared columns and either rows or one complete read-evidence query with matching mapping.datasetId.',
    );
    if (!key(id) || initialDatasets.has(id)) throw error;
    if (operation === undefined) {
      if (!Array.isArray(dataset.rows)) throw error;
      initialDatasets.set(id, dataset);
      return [];
    }
    if (
      !object(operation) ||
      !only(operation, ['mapping', 'fresh', 'params', 'window', 'reuse', 'basedOn']) ||
      !only(dataset, ['id', 'columns']) ||
      sources.some((source) => Array.isArray(source.datasetIds) && source.datasetIds.includes(id))
    )
      throw error;
    const query: Obj = { ...operation, dataset };
    const mapping = validateEvidenceInput(query);
    // These columns are supplied by the verifier. Do not submit them as extracted input.
    const shape =
      mapping.kind === 'web' && mapping.records && Array.isArray(dataset.columns)
        ? { ...dataset, columns: [...dataset.columns, ...webEvidenceColumns] }
        : dataset;
    initialDatasets.set(id, { ...shape, rows: [] });
    return [{ id, query, mapping, pendingId: 'pending_' + evidenceDigest(query) }];
  });
  if (blocks.length + sources.length > 10)
    throw new CliValidationError('A page supports at most ten sources.');
  return {
    page,
    layout: ui,
    initialDatasets,
    sources,
    blocks,
  };
}
type Block = ReturnType<typeof parse>['blocks'][number];
type Pair = { dataset: Obj; source: Obj };
type LoadState = 'pending' | 'failed';

// Preserve the component graph. A failed parent also blocks detail tables and
// narrative claims, even when the detail dataset itself has already arrived.
function layoutWithState(
  layout: Obj[], states: Map<unknown, LoadState | undefined>, datasets: Iterable<unknown>, controls: unknown,
  referenced?: Set<unknown>, blocks: Block[] = [],
) {
  for (const dataset of datasets) {
    if (!object(dataset) || !object(dataset.periodRollup) || !Array.isArray(controls)) continue;
    const { dateFilterId } = dataset.periodRollup;
    const date = controls.find((c) => object(c) && c.id === dateFilterId);
    if (date) states.set(dataset.id, states.get(date.datasetId));
  }
  const web = blocks.filter((b) => b.mapping.kind === 'web');
  const counted = new Set<unknown>();
  const nodes = new Map<unknown, Obj>();
  function index(node: Obj) {
    if (node._type === 'Section' && Array.isArray(node.children) && node.children.every(object)) {
      node.children.forEach(index);
      return;
    }
    if (typeof node.datasetId === 'string') referenced?.add(node.datasetId);
    if (
      node._type === 'Metrics' &&
      Array.isArray(node.items) &&
      node.items.some((m) => object(m) && m.operation === 'countRows')
    )
      counted.add(node.datasetId);
    nodes.set(node.id, node);
  }
  layout.forEach(index);
  function state(node: Obj, path = new Set<unknown>()): LoadState | undefined {
    if (path.has(node.id)) return; // Graph validity is enforced by the schema.
    path.add(node.id);
    let result = states.get(node.datasetId);
    const refs = [
      ...(object(node.detailOf) ? [node.detailOf.tableId] : []),
      ...(Array.isArray(node.metricRefs) ? node.metricRefs.filter(object).map((m) => m.blockId) : []),
    ];
    for (const id of refs) {
      const ref = nodes.get(id);
      if (!ref) continue;
      const parent = state(ref, path);
      if (parent === 'failed' || !result) result = parent;
    }
    return result;
  }
  function render(node: Obj): Obj {
    if (node._type === 'Section' && Array.isArray(node.children) && node.children.every(object))
      return { ...node, children: node.children.map(render) };
    // A pending source cannot substantiate a quote or a conclusion. Only restore the
    // original text and citations once every referenced document is ready.
    if (node._type === 'Text' && Array.isArray(node.evidence)) {
      const waiting = node.evidence.filter(object).flatMap((ref) =>
        web
          .filter((b) => b.mapping.key === ref.sourceId)
          .map((b) => states.get(b.id))
          .filter(Boolean),
      );
      if (waiting.length)
        return {
          id: node.id,
          _type: 'Text',
          text: '',
          ...(waiting.includes('failed') ? { failedData: true } : { pendingData: true }),
        };
    }
    // A text placeholder without dependencies has no receipt here that could resolve it.
    if (node._type === 'Text' && !node.metricRefs && !node.datasetId) return node;
    const { pendingData: _loading, failedData: _error, ...definition } = node;
    // Counting signed records requires a visible table with every source column.
    if (
      node._type === 'Table' &&
      counted.has(node.datasetId) &&
      Array.isArray(node.columns) &&
      web.some((b) => b.id === node.datasetId && b.mapping.records)
    ) {
      const keys = node.columns;
      definition.columns = [
        ...keys,
        ...webEvidenceColumns.map((c) => c.key).filter((k) => !keys.includes(k)),
      ];
    }
    switch (state(node)) {
      case 'failed':
        return { ...definition, failedData: true };
      case 'pending':
        return { ...definition, pendingData: true };
      default:
        return definition;
    }
  }
  return layout.map(render);
}

// A versioned edit may carry the previous page with only a failed dataset and
// its source replaced. Keep unresolved markers until a signed result arrives.
// The server independently validates signatures and access on every write.
export function reconcilePageData(input: Obj): Obj {
  const { ui, datasets, sources } = input;
  if (Array.isArray(datasets) && datasets.some((d) => object(d) && d.query !== undefined)) {
    throw new CliValidationError(
      'Use read-evidence for the missing dataset and replace its original source and rows before updating.',
    );
  }
  if (
    !Array.isArray(ui) ||
    !ui.every(object) ||
    !Array.isArray(datasets) ||
    !Array.isArray(sources) ||
    !sources.every(object)
  )
    return input;
  const direct = new Map<unknown, LoadState | undefined>();
  const detail = new Map<unknown, LoadState | undefined>();
  let hasStatus = false;
  const restored = new Set<unknown>();
  const queries = new Set<unknown>();
  for (const source of sources) {
    const ids = source.datasetIds;
    if (source.kind !== 'query' || !Array.isArray(ids)) continue;
    for (const id of ids) queries.add(id);
    if (
      evidenceId(source.queryId) &&
      ids.length === 1 &&
      datasets.some((d) => object(d) && d.id === ids[0] && Array.isArray(d.rows))
    ) {
      restored.add(ids[0]);
    }
  }
  function collect(node: Obj) {
    if (node._type === 'Section' && Array.isArray(node.children) && node.children.every(object))
      return node.children.forEach(collect);
    if (
      (node.failedData !== undefined && node.failedData !== true) ||
      (node.pendingData !== undefined && node.pendingData !== true) ||
      (node.failedData && node.pendingData)
    ) {
      throw new CliValidationError('A component cannot have invalid or conflicting data states.');
    }
    const status = node.failedData ? 'failed' : node.pendingData ? 'pending' : undefined;
    if (status) hasStatus = true;
    if (typeof node.datasetId !== 'string' || restored.has(node.datasetId)) return;
    // A new block without a status cannot clear a query failure without a receipt.
    if (!status && queries.has(node.datasetId)) return;
    const states = object(node.detailOf) ? detail : direct;
    if (!states.has(node.datasetId) || !status || states.get(node.datasetId) === 'pending')
      states.set(node.datasetId, status);
  }
  ui.forEach(collect);
  if (!hasStatus) return input;
  // A detail table can inherit a failure. Independent blocks report the dataset's own state.
  return { ...input, ui: layoutWithState(ui, new Map([...detail, ...direct]), datasets, input.controls) };
}

function view(plan: ReturnType<typeof parse>, completed: Map<string, Pair>, failures: ReadonlyMap<string, Failure>) {
  const referenced = new Set<unknown>();
  const states = new Map<unknown, LoadState>();
  for (const { id } of plan.blocks) {
    if (!completed.has(id)) states.set(id, failures.has(id) ? 'failed' : 'pending');
  }
  const ui = layoutWithState(plan.layout, states, plan.initialDatasets.values(), plan.page.controls, referenced, plan.blocks);
  if (plan.blocks.some((b) => !referenced.has(b.id)))
    throw new CliValidationError('Every queried dataset needs a visible block in the page layout.');
  return {
    ...plan.page,
    datasets: Array.from(plan.initialDatasets, ([id, dataset]) => completed.get(id)?.dataset ?? dataset),
    sources: [
      ...plan.sources,
      ...plan.blocks.map(
        (b) =>
          completed.get(b.id)?.source ?? {
            id: b.pendingId,
            kind: 'query',
            description: b.id,
            ...(failures.get(b.id)?.unconfirmed && { readIssue: 'unconfirmed' }),
            ...(failures.get(b.id)?.code === 'WORKSPACE_WEB_EVIDENCE_MISMATCH' && {
              readIssue: 'web_mismatch',
            }),
            datasetIds: [b.id],
          },
      ),
    ],
    ui,
  };
}

export function preparePageDefinition(input: Obj) {
  const manualLoading = (node: unknown): boolean =>
    object(node) &&
    (Object.hasOwn(node, 'pendingData') ||
      Object.hasOwn(node, 'failedData') ||
      (node._type === 'Section' && Array.isArray(node.children) && node.children.some(manualLoading)));
  if (Array.isArray(input.ui) && input.ui.some(manualLoading))
    throw new CliValidationError(
      'Omit pendingData and failedData. Declare a dataset query for each source still to be read.',
    );
  if (!Array.isArray(input.datasets)) return;
  if (input.datasets.every((d) => object(d) && d.query === undefined)) {
    for (const d of input.datasets)
      if (!Array.isArray(d.rows))
        throw new CliValidationError(
          'A dataset without a query requires verified rows, including [] for an empty result.',
        );
    return;
  }
  const plan = parse(input);
  const skeleton = view(plan, new Map(), new Map());
  const parsed = parseInteractiveView(skeleton);
  if (!parsed.ok) throw invalidViewError('Invalid page definition.', parsed);
  return { plan, skeleton, parsed };
}

async function readBlock(ctx: RuntimeContext, path: string, block: Block) {
  const reuseOnly = block.query.reuse !== undefined && !block.query.fresh;
  const body = {
    ...block.query,
    ...(reuseOnly ? { reuseOnly: true } : { requestId: evidenceRequestId(block.query) }),
  };
  const { dataset, source } = await pollReadEvidence(ctx, path + '/read-evidence', body);
  return { dataset, source };
}

type Failure = {
  stage: 'read' | 'reuse' | 'validation';
  message: string;
  requestId?: string;
  code?: string;
  unconfirmed?: boolean;
};

export function pageDataFailure(error: unknown, stage: 'read' | 'reuse'): Failure {
  if (error instanceof CliValidationError)
    return { stage: 'validation', message: [error.message, error.hint].filter(Boolean).join(' ') };
  if (error instanceof TeAgentApiError || error instanceof PermissionError) {
    const status = error instanceof PermissionError ? 403 : error.status;
    const unconfirmed = readUnconfirmed(status, error.code);
    const retry = retryHint(status, error.code);
    const hint = error.hint?.includes(retry) ? error.hint : [error.hint, retry].filter(Boolean).join(' ');
    return {
      stage,
      code: error.code,
      ...(object(error.details) &&
        typeof error.details.requestId === 'string' && { requestId: error.details.requestId }),
      ...(unconfirmed && { unconfirmed: true }),
      message: unconfirmed ? retry : [error.message, hint].join(' '),
    };
  }
  return { stage, message: retryHint(0), unconfirmed: true };
}

// A committed page and completed reads are separate outcomes. Never count placeholder rows.
export function dataReceipt(input: Obj, failures?: Map<string, Failure>) {
  const unavailable = new Set<unknown>();
  const unresolvedBlocks: string[] = [];
  let hasFailure = Boolean(failures?.size);
  let hasAvailable = false;
  function collect(block: unknown) {
    if (!object(block)) return;
    if (Array.isArray(block.children)) return block.children.forEach(collect);
    if (block.pendingData || block.failedData) {
      if (typeof block.id === 'string') unresolvedBlocks.push(block.id);
      if (block.datasetId) unavailable.add(block.datasetId);
      if (block.failedData) hasFailure = true;
    } else if (block.datasetId) hasAvailable = true;
  }
  if (Array.isArray(input.ui)) input.ui.forEach(collect);
  const sources = Array.isArray(input.sources) ? input.sources.filter(object) : [];
  let omitted = false;
  const results = Array.isArray(input.datasets)
    ? input.datasets.filter(object).flatMap((d) => {
        if (unavailable.has(d.id) || !Array.isArray(d.rows)) return [];
        const reading = sources.find((s) => Array.isArray(s.datasetIds) && s.datasetIds.includes(d.id))?.reading;
        const webProjection = object(reading) && reading.publicWeb && object(reading.webProjection)
          ? reading.webProjection : undefined;
        if (Array.isArray(webProjection?.omitted) && webProjection.omitted.length) omitted = true;
        return [{ datasetId: d.id, rows: d.rows.length, ...(webProjection && { webProjection }) }];
      })
    : [];
  const incomplete = unresolvedBlocks.length || hasFailure || omitted;
  const unknown = sources.some((s) => s.readIssue === 'unconfirmed');
  let dataStatus = results.length && results.every((r) => r.rows === 0) ? 'empty' : 'ready';
  if (incomplete) {
    dataStatus = hasAvailable ? 'partial' : hasFailure ? 'failed' : 'skeleton';
    if (unknown) dataStatus = 'unconfirmed';
  }
  return { dataStatus, complete: !incomplete, results, ...(unresolvedBlocks.length && { unresolvedBlocks }) };
}

function repairHint(pageId: string, version: number) {
  return (
    'Inspect page get --page-id ' +
    pageId +
    '. Keep successful blocks. Resolve only the missing original data, then page update --page-id ' +
    pageId +
    ' --version ' +
    version +
    ' --ui @page.json. Verify unresolved text and citations separately. Stop on version conflict. Never create a replacement.'
  );
}

// A single receipt can be verified before the first write. If anything else
// can render independently, publish it first and verify alongside other reads.
export async function prepareFirstWrite(
  ctx: RuntimeContext,
  path: string,
  { plan, skeleton }: NonNullable<ReturnType<typeof preparePageDefinition>>,
) {
  const completed = new Map<string, Pair>();
  const failures = new Map<string, Failure>();
  const [block] = plan.blocks;
  function isPending(node: Obj): boolean {
    if (node._type === 'Section' && Array.isArray(node.children) && node.children.every(object))
      return node.children.every(isPending);
    return node.pendingData === true;
  }
  if (plan.blocks.length > 1 || !block.query.reuse || !skeleton.ui.every(isPending)) {
    return { plan, completed, failures, ui: skeleton };
  }
  try {
    completed.set(block.id, await readBlock(ctx, path, block));
  } catch (error) {
    failures.set(block.id, pageDataFailure(error, 'reuse'));
  }
  const ui = view(plan, completed, failures);
  const parsed = parseInteractiveView(ui);
  if (!parsed.ok) throw invalidViewError('Cannot safely show the verified inputs.', parsed);
  return { plan, completed, failures, ui };
}

export async function fillCreatedPage(
  ctx: RuntimeContext,
  space: string,
  path: string,
  created: Obj,
  first: Awaited<ReturnType<typeof prepareFirstWrite>>,
  shareConsent: unknown,
) {
  const pageId = created.pageId;
  if (
    typeof pageId !== 'string' ||
    !pageId ||
    typeof created.version !== 'number' ||
    !Number.isSafeInteger(created.version) ||
    created.version < 1
  )
    throw new CliValidationError('Missing page identity or version. Inspect the page list before retrying.');
  let version: number = created.version;
  const browserUrl = pageBrowserUrl(ctx.host(), space, pageId, created.url);
  if (created.replayed === true || version !== 1)
    return {
      pageId,
      version,
      browserUrl,
      replayed: true,
      pageReceipt: pageReceipt(space, [{ pageId, version, action: 'replayed' }]),
      dataStatus: created.dataStatus ?? 'unconfirmed',
      complete: created.dataStatus === 'ready' || created.dataStatus === 'empty',
      next: 'Inspect the saved version before any further action. Do not recreate this page.',
    };
  const { plan, completed, failures } = first;
  // Start reads together. Only the single writer below owns the page version.
  const waiting = new Map(
    plan.blocks
      .filter((b) => !completed.has(b.id) && !failures.has(b.id))
      .map((b) => [
        b.id,
        readBlock(ctx, path, b)
          .then((pair) => ({ id: b.id, pair }))
          .catch((error: unknown) => ({
            id: b.id,
            error: pageDataFailure(error, b.query.reuse ? 'reuse' : 'read'),
          })),
      ]),
  );
  let committed = first.ui;
  while (waiting.size) {
    const item = await Promise.race(waiting.values());
    waiting.delete(item.id);
    if ('error' in item) {
      failures.set(item.id, item.error);
    } else {
      completed.set(item.id, item.pair);
    }
    let ui = view(plan, completed, failures);
    let validated = parseInteractiveView(ui);
    if (!validated.ok && completed.delete(item.id)) {
      const error = invalidViewError('Invalid result for this page: ' + validated.reason, validated);
      failures.set(item.id, pageDataFailure(error, 'read'));
      ui = view(plan, completed, failures);
      validated = parseInteractiveView(ui);
    }
    if (!validated.ok) throw invalidViewError('Cannot safely update the partial layout.', validated);
    const target = await checkTarget(ctx, space, { pageId, version }, 'created');
    let updated: Obj;
    try {
      updated = await patchWorkspaceApi<Obj>(ctx, path + '/' + encodeURIComponent(pageId), {
        version,
        ...(shareConsent !== undefined && { shareConsent }),
        ui,
        ...(target?.expectedReader && { expectedReader: target.expectedReader }),
      });
    } catch (error) {
      if (!(error instanceof TeAgentApiError)) throw error;
      throw new TeAgentApiError(
        error.message,
        error.status,
        error.code,
        error.body,
        error.errorType,
        repairHint(pageId, version),
        {
          ...(object(error.details) && error.details),
          pageId,
          sentVersion: version,
          dataStatus: 'unconfirmed',
        },
      );
    }
    if (updated.pageId !== pageId || updated.version !== version + 1)
      throw new CliValidationError(
        'Unexpected write receipt. Read the current version of ' + pageId + ' before continuing.',
      );
    committed = ui;
    target?.advance(updated);
    version++;
  }
  return {
    pageId,
    version,
    browserUrl,
    pageReceipt: pageReceipt(space, [{ pageId, version, action: 'created' }]),
    ...dataReceipt(committed, failures),
    ...(failures.size && { next: repairHint(pageId, version) }),
    failed: [...failures].map(([datasetId, detail]) => ({ datasetId, ...detail })),
  };
}
