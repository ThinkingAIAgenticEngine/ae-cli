import { conflictingLocalFilterId, parseInteractiveView } from '../../../generated/a2ui-validator.js';
import { invalidViewError } from '../view/validation-error.js';
import { CliValidationError } from '../../../core/errors.js';
import { validateParameterBindings, type ParameterBinding } from './shared.js';
import {
  type Obj,
  object,
  key,
  only,
  validateEvidenceInput,
  evidenceDigest,
} from './evidence-input.js';

type QueryBlock = {
  id: string;
  query: Obj;
  mapping: Obj;
  pendingId: string;
};

type PreparedPlan = {
  page: Obj;
  layout: Obj[];
  initialDatasets: Map<string, Obj>;
  sources: Obj[];
  blocks: QueryBlock[];
  parameterBindings?: ParameterBinding[];
};

const ALLOWED_QUERY_KEYS = ['mapping', 'params', 'window', 'fresh', 'sourceIds'];

function parseDeclarativePage(input: Obj): PreparedPlan {
  const { datasets, sources = [], ui, parameterBindings: rawBindings, ...page } = input;
  if (
    !Array.isArray(datasets) ||
    !datasets.every(object) ||
    !Array.isArray(sources) ||
    !sources.every(object) ||
    !Array.isArray(ui) ||
    !ui.every(object)
  ) {
    throw new CliValidationError('Supply A2UI v3 components, source references and datasets.');
  }

  const parameterBindings =
    rawBindings !== undefined
      ? validateParameterBindings(rawBindings, 'ui.parameterBindings')
      : undefined;

  const initialDatasets = new Map<string, Obj>();
  const blocks: QueryBlock[] = [];

  for (let index = 0; index < datasets.length; index += 1) {
    const entry = datasets[index];
    const { query: operation, ...dataset } = entry;
    const id = dataset.id;
    if (!key(id) || initialDatasets.has(id)) {
      throw new CliValidationError(
        `Invalid datasets[${index}].id: supply a unique identifier matching /^[a-zA-Z][a-zA-Z0-9_-]{0,119}$/.`,
      );
    }
    if (operation === undefined) {
      if (!Array.isArray(dataset.rows)) {
        throw new CliValidationError(
          `Invalid datasets[${index}] ("${id}"): supply either "rows" (array) or "query" (object with mapping).`,
        );
      }
      initialDatasets.set(id, dataset);
      continue;
    }
    if (!object(operation) || !only(operation, ALLOWED_QUERY_KEYS)) {
      throw new CliValidationError(
        `Invalid datasets[${index}].query ("${id}"): must be an object containing only ${ALLOWED_QUERY_KEYS.join(', ')}.`,
      );
    }
    if (!only(dataset, ['id', 'columns'])) {
      const extra = Object.keys(dataset).filter((k) => k !== 'id' && k !== 'columns');
      throw new CliValidationError(
        `Invalid datasets[${index}] ("${id}"): queried dataset cannot also define ${extra.join(', ')} (omit "rows" when "query" is present).`,
      );
    }
    if (
      sources.some((source) => Array.isArray(source.datasetIds) && source.datasetIds.includes(id))
    ) {
      throw new CliValidationError(
        `Invalid datasets[${index}] ("${id}"): queried datasets register their source automatically; remove "${id}" from sources[].datasetIds.`,
      );
    }
    const query: Obj = { ...operation, dataset };
    const mapping = validateEvidenceInput(query, { requireShellExistingPage: false });
    initialDatasets.set(id, { ...dataset, rows: [] });
    blocks.push({ id, query, mapping, pendingId: 'pending_' + evidenceDigest(query) });
  }

  if (blocks.length + sources.length > 10) {
    throw new CliValidationError('A page supports at most ten sources.');
  }

  return {
    page,
    layout: ui,
    initialDatasets,
    sources,
    blocks,
    ...(parameterBindings !== undefined ? { parameterBindings } : {}),
  };
}

function collectReferencedDatasets(layout: Obj[], referenced: Set<unknown>): void {
  for (const node of layout) {
    if (node._type === 'Section' && Array.isArray(node.children) && node.children.every(object)) {
      collectReferencedDatasets(node.children, referenced);
      continue;
    }
    if (typeof node.datasetId === 'string') referenced.add(node.datasetId);
  }
}

function buildValidationSkeleton(plan: PreparedPlan): Obj {
  const referenced = new Set<unknown>();
  collectReferencedDatasets(plan.layout, referenced);
  if (plan.blocks.some((b) => !referenced.has(b.id))) {
    throw new CliValidationError('Every queried dataset needs a visible block in the page layout.');
  }
  return {
    ...plan.page,
    datasets: Array.from(plan.initialDatasets.values()),
    sources: [
      ...plan.sources,
      ...plan.blocks.map((b) => ({
        id: b.pendingId,
        kind: 'query',
        description: b.id,
        datasetIds: [b.id],
      })),
    ],
    ui: plan.layout,
  };
}

function hasManualLoadingState(node: unknown): boolean {
  return (
    object(node) &&
    (Object.hasOwn(node, 'pendingData') ||
      Object.hasOwn(node, 'failedData') ||
      (node._type === 'Section' &&
        Array.isArray(node.children) &&
        node.children.some(hasManualLoadingState)))
  );
}

/**
 * Strip optional top-level parameterBindings before running strict A2UI v3 validation.
 * The caller forwards parameterBindings in the request body so the server persists it into queryBindingJson.
 */
export function extractParameterBindings(input: Obj): {
  ui: Obj;
  parameterBindings?: ParameterBinding[];
} {
  if (!Object.hasOwn(input, 'parameterBindings') || input.parameterBindings === undefined) {
    return { ui: input };
  }
  const { parameterBindings: rawBindings, ...ui } = input;
  const parameterBindings = validateParameterBindings(rawBindings, 'ui.parameterBindings');
  const conflict = conflictingLocalFilterId(ui.controls, parameterBindings);
  if (conflict) throw new CliValidationError(`Local filter ${conflict} cannot also use parameterBindings.`);
  return { ui, parameterBindings };
}

/**
 * Offline skeleton precheck for declarative A2UI v3 definitions.
 * When datasets contain `query`, validates each query and runs parseInteractiveView
 * against a temporary skeleton (rows: []) while the caller sends the original `ui` with `query` intact.
 */
export function preparePageDefinition(input: Obj) {
  if (Array.isArray(input.ui) && input.ui.some(hasManualLoadingState)) {
    throw new CliValidationError(
      'Omit pendingData and failedData. Declare a dataset query for each source to be resolved by the server.',
    );
  }
  if (!Array.isArray(input.datasets)) return;
  const hasQuery = input.datasets.some((d) => object(d) && d.query !== undefined);
  if (!hasQuery) {
    for (const d of input.datasets) {
      if (object(d) && !Array.isArray(d.rows)) {
        throw new CliValidationError(
          'A dataset without a query requires verified rows, including [] for an empty result.',
        );
      }
    }
    return;
  }
  const plan = parseDeclarativePage(input);
  const skeleton = buildValidationSkeleton(plan);
  const parsed = parseInteractiveView(skeleton);
  if (!parsed.ok) throw invalidViewError('Invalid page definition.', parsed);
  return { plan, skeleton, parsed, parameterBindings: plan.parameterBindings };
}

/** Summarize dataset readiness from a committed A2UI v3 view without counting placeholder blocks. */
export function dataReceipt(input: Obj) {
  const unavailable = new Set<unknown>();
  const unresolvedBlocks: string[] = [];
  let hasFailure = false;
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
  const results = Array.isArray(input.datasets)
    ? input.datasets.filter(object).flatMap((d) => {
        if (unavailable.has(d.id) || !Array.isArray(d.rows)) return [];
        return [{ datasetId: d.id, rows: d.rows.length }];
      })
    : [];
  const incomplete = unresolvedBlocks.length > 0 || hasFailure;
  const unknown = sources.some((s) => s.readIssue === 'unconfirmed');
  let dataStatus = results.length && results.every((r) => r.rows === 0) ? 'empty' : 'ready';
  if (incomplete) {
    dataStatus = hasAvailable ? 'partial' : hasFailure ? 'failed' : 'skeleton';
    if (unknown) dataStatus = 'unconfirmed';
  }
  return {
    dataStatus,
    complete: !incomplete,
    results,
    ...(unresolvedBlocks.length ? { unresolvedBlocks } : {}),
  };
}
