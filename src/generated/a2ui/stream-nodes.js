import { parseStreamingView } from "./schema.js";


/*
 * ae-ui-stream 节点流协议：围栏内每行一个 JSON 操作，按到达顺序归并为 A2UI v3 定义。
 * 本模块会被导出为 CLI 离线校验器，只允许依赖 zod 与 ./schema，禁止引入宿主模块。
 * 归并结果 rawDefinition 保持模型声明原样（含 datasets[].query），供 CLI 提交；
 * 流式预览只在克隆副本上补齐占位，不放宽最终提交校验。
 */
















































const STREAM_LABEL = "ae-ui-stream";
const DEFAULT_VIEW_ID = "stream";
const VIEW_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_BODY_LENGTH = 2_000_000;
const MAX_DIAGNOSTICS = 5;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const PATCH_FORBIDDEN = new Set(["id", "_type", "children"]);
const STREAM_START = /^ {0,3}(`{3,}|~{3,})ae-ui-stream[ \t]*\r?\n?$/;
const ANY_FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n?$/;
const STREAM_COMPAT_FENCE_INFO = /^(?:json|jsonl|ndjson|text|txt)$/i;
const STREAM_OP_NAMES = new Set([
  "init",
  "source",
  "dataset",
  "dataset_rows",
  "control",
  "parameter_binding",
  "action",
  "node",
  "patch",
  "done",
]);
const STREAM_INIT_PARTIAL = /^\{\s*"op"\s*:\s*"init"\b/;
const STREAM_OP_PREFIX_PARTIAL = /^\{\s*"op"\s*:\s*(?:"(?:i|in|ini|init)?)?$/;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9_-]*)\}\}/g;
const ELLIPSIS = "…";

function isObj(value         )               {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value         )                  {
  return typeof value === "string" && value.length > 0 && !UNSAFE_KEYS.has(value);
}

function validSlots(value         )                  {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6;
}

function upsertById(list       , item     , afterId          ) {
  const index = list.findIndex((entry) => entry.id === item.id);
  if (index >= 0) {
    list[index] = item;
    return;
  }
  const after = typeof afterId === "string" ? list.findIndex((entry) => entry.id === afterId) : -1;
  if (after >= 0) list.splice(after + 1, 0, item);
  else list.push(item);
}
















function childrenOf(section     )        {
  if (!Array.isArray(section.children)) section.children = [];
  return section.children         ;
}

function detachNode(state              , id        , keepTopLevel         , keepParent         ) {
  if (!keepTopLevel) state.ui = state.ui.filter((node) => node.id !== id);
  for (const node of state.ui) {
    if (node._type !== "Section" || node.id === keepParent) continue;
    const children = childrenOf(node);
    const index = children.findIndex((child) => child.id === id);
    if (index >= 0) children.splice(index, 1);
  }
  for (const [parent, buffered] of state.pendingChildrenByParent) {
    if (parent === keepParent) continue;
    const next = buffered.filter((entry) => entry.node.id !== id);
    if (next.length !== buffered.length) state.pendingChildrenByParent.set(parent, next);
  }
}

function findNode(state              , id        )                  {
  for (const node of state.ui) {
    if (node.id === id) return node;
    if (node._type === "Section") {
      const child = childrenOf(node).find((entry) => entry.id === id);
      if (child) return child;
    }
  }
  for (const buffered of state.pendingChildrenByParent.values()) {
    const entry = buffered.find((item) => item.node.id === id);
    if (entry) return entry.node;
  }
  return undefined;
}

function takeExpectedSlots(state              , node     ) {
  if (!Object.hasOwn(node, "expectedSlots")) return;
  const slots = node.expectedSlots;
  delete node.expectedSlots;
  if (node._type === "Section" && validSlots(slots)) state.expectedSlots[node.id          ] = slots;
}

function applyNode(state              , op     )                {
  const node = op.node;
  if (!isObj(node)) return 'node: missing "node" object';
  if (!isId(node.id)) return 'node: missing valid "node.id"';
  if (typeof node._type !== "string" || !node._type) return 'node: missing "node._type"';
  const wire = node;
  const id = wire.id          ;
  takeExpectedSlots(state, wire);
  const parentId = op.parentId;
  if (parentId !== undefined) {
    if (!isId(parentId)) return 'node: invalid "parentId"';
    if (wire._type === "Section") return 'node: Section cannot have "parentId"';
    if (parentId === id) return 'node: "parentId" cannot equal "node.id"';
    const parent = state.ui.find((entry) => entry.id === parentId);
    if (parent && parent._type !== "Section") return `node: parent "${parentId}" is not a Section`;
    detachNode(state, id, false, parentId);
    if (parent) {
      upsertById(childrenOf(parent), wire, op.afterId);
      return null;
    }
    const buffered = state.pendingChildrenByParent.get(parentId) ?? [];
    const index = buffered.findIndex((entry) => entry.node.id === id);
    if (index >= 0) buffered[index] = { node: wire, afterId: op.afterId };
    else buffered.push({ node: wire, afterId: op.afterId });
    state.pendingChildrenByParent.set(parentId, buffered);
    return null;
  }
  const existing = state.ui.find((entry) => entry.id === id);
  detachNode(state, id, true);
  if (wire._type === "Section") {
    if (!Array.isArray(wire.children))
      wire.children =
        existing?._type === "Section" && Array.isArray(existing.children) ? existing.children : [];
    const seenChildIds = new Set        ();
    const children        = [];
    for (const entry of [...(wire.children             )]) {
      if (!isObj(entry) || !isId(entry.id) || entry._type === "Section") continue;
      if (seenChildIds.has(entry.id)) continue;
      seenChildIds.add(entry.id);
      detachNode(state, entry.id, false);
      children.push(entry);
    }
    wire.children = children;
    const orphans = state.pendingChildrenByParent.get(id);
    if (orphans) {
      for (const orphan of orphans) upsertById(children, orphan.node, orphan.afterId);
      state.pendingChildrenByParent.delete(id);
    }
  } else if (existing?._type === "Section") {
    state.pendingChildrenByParent.set(
      id,
      childrenOf(existing).map((child) => ({ node: child })),
    );
    delete state.expectedSlots[id];
  }
  upsertById(state.ui, wire, op.afterId);
  return null;
}

function applyPatch(state              , op     )                {
  if (!isId(op.id) || !isObj(op.set)) return 'patch: missing valid "id" or "set" object';
  const target = findNode(state, op.id);
  if (!target) return `patch: unknown node "${op.id}"`;
  for (const [key, value] of Object.entries(op.set)) {
    if (PATCH_FORBIDDEN.has(key) || UNSAFE_KEYS.has(key)) continue;
    if (key === "expectedSlots") {
      if (target._type !== "Section") continue;
      if (validSlots(value)) state.expectedSlots[op.id] = value;
      else if (value === null) delete state.expectedSlots[op.id];
      continue;
    }
    if (value === null) delete target[key];
    else target[key] = value;
  }
  return null;
}

function upsertParameterBinding(state              , binding     )                {
  if (!isId(binding.controlId) || !isId(binding.targetKey) || !isId(binding.paramName))
    return 'parameter_binding: require valid "controlId", "targetKey", and "paramName"';
  if (Object.keys(binding).some((k) => k !== "controlId" && k !== "targetKey" && k !== "paramName"))
    return "parameter_binding: unexpected extra keys";
  const list = state.parameterBindings ?? (state.parameterBindings = []);
  const index = list.findIndex(
    (entry) =>
      entry.controlId === binding.controlId &&
      entry.targetKey === binding.targetKey &&
      entry.paramName === binding.paramName,
  );
  if (index >= 0) list[index] = binding;
  else list.push(binding);
  return null;
}

function applyOp(state              , op     )                {
  switch (op.op) {
    case "init": {
      if (typeof op.title !== "string" || !op.title.trim())
        return 'init: missing non-empty "title"';
      if (op.viewId !== undefined && (typeof op.viewId !== "string" || !VIEW_ID.test(op.viewId)))
        return 'init: invalid "viewId"';
      if (op.summary !== undefined && typeof op.summary !== "string")
        return 'init: "summary" must be a string';
      if (op.parameterBindings !== undefined) {
        if (!Array.isArray(op.parameterBindings) || !op.parameterBindings.every(isObj))
          return 'init: "parameterBindings" must be an array of objects';
        state.parameterBindings = [];
        for (const item of op.parameterBindings) {
          const err = upsertParameterBinding(state, item);
          if (err) return `init.${err}`;
        }
      }
      if (typeof op.viewId === "string") state.viewId = op.viewId;
      state.title = op.title;
      if (typeof op.summary === "string") state.summary = op.summary;
      return null;
    }
    case "dataset": {
      if (!isObj(op.dataset) || !isId(op.dataset.id)) return 'dataset: missing valid "dataset.id"';
      upsertById(state.datasets, op.dataset);
      return null;
    }
    case "dataset_rows": {
      if (!isId(op.datasetId) || !Array.isArray(op.rows))
        return 'dataset_rows: missing valid "datasetId" or "rows" array';
      const dataset = state.datasets.find((entry) => entry.id === op.datasetId);
      if (!dataset) return `dataset_rows: unknown dataset "${op.datasetId}"`;
      const rows = op.rows;
      dataset.rows =
        op.append === true && Array.isArray(dataset.rows) ? [...dataset.rows, ...rows] : rows;
      return null;
    }
    case "source": {
      if (!isObj(op.source)) return 'source: missing "source" object';
      const source = op.source;
      if (source.id === undefined) state.sources.push(source);
      else if (isId(source.id)) upsertById(state.sources, source);
      else return 'source: invalid "source.id"';
      return null;
    }
    case "node":
      return applyNode(state, op);
    case "patch":
      return applyPatch(state, op);
    case "control": {
      if (!isObj(op.control) || !isId(op.control.id)) return 'control: missing valid "control.id"';
      upsertById(state.controls, op.control);
      return null;
    }
    case "parameter_binding": {
      if (!isObj(op.binding)) return 'parameter_binding: missing "binding" object';
      return upsertParameterBinding(state, op.binding);
    }
    case "action": {
      if (!isObj(op.action) || !isId(op.action.id)) return 'action: missing valid "action.id"';
      upsertById(state.actions, op.action);
      return null;
    }
    case "done":
      state.done = true;
      return null;
    default:
      return `unknown op "${String(op.op).slice(0, 32)}"`;
  }
}

/**
 * 归并 JSONL 操作。流式中（closed 非 true）只处理以换行结束的完整行，
 * 末尾半行不计入非法行；围栏闭合后才解析末尾无换行的最后一行。
 */
export function reduceUiStreamLines(
  jsonlBody        ,
  options                       ,
)                  {
  return reduceWithOrphans(jsonlBody, options).reduced;
}

function reduceWithOrphans(
  jsonlBody        ,
  options                       ,
)




  {
  const state               = {
    viewId: DEFAULT_VIEW_ID,
    datasets: [],
    sources: [],
    controls: [],
    actions: [],
    ui: [],
    pendingChildrenByParent: new Map(),
    expectedSlots: {},
    done: false,
  };
  let hasOps = false;
  let invalidLineCount = 0;
  let revision = 0;
  const invalidLines                      = [];
  const recordInvalid = (line        , reason        ) => {
    invalidLineCount++;
    if (invalidLines.length < MAX_DIAGNOSTICS) invalidLines.push({ line, reason });
  };
  const body = typeof jsonlBody === "string" ? jsonlBody : "";
  const segments = body.slice(0, MAX_BODY_LENGTH).split("\n");
  const complete = options?.closed === true ? segments : segments.slice(0, -1);
  for (let index = 0; index < complete.length; index++) {
    const line = complete[index].trim();
    if (!line) continue;
    const lineNumber = index + 1;
    let parsed         ;
    try {
      parsed = JSON.parse(line, (_key, value         ) => {
        if (typeof value === "number" && !Number.isFinite(value))
          throw new RangeError("数值超出范围");
        return value;
      });
    } catch (error) {
      recordInvalid(
        lineNumber,
        error instanceof RangeError ? "invalid JSON: non-finite number" : "invalid JSON",
      );
      continue;
    }
    if (!isObj(parsed)) {
      recordInvalid(lineNumber, "expected JSON object");
      continue;
    }
    if (typeof parsed.op !== "string" || !parsed.op) {
      recordInvalid(lineNumber, "missing op");
      continue;
    }
    const opError = applyOp(state, parsed);
    if (opError) {
      recordInvalid(lineNumber, opError);
      continue;
    }
    hasOps = true;
    revision++;
  }
  if (body.length > MAX_BODY_LENGTH)
    recordInvalid(complete.length || 1, "exceeds max stream length");
  const rawDefinition      = {
    schemaVersion: 3,
    kind: "interactive",
    ...(state.title !== undefined ? { title: state.title } : {}),
    ...(state.summary !== undefined ? { summary: state.summary } : {}),
    ...(state.parameterBindings !== undefined
      ? { parameterBindings: state.parameterBindings }
      : {}),
    sources: state.sources,
    datasets: state.datasets,
    controls: state.controls,
    ui: state.ui,
    actions: state.actions,
  };
  let orphanCount = 0;
  const orphanChildren                      = [];
  for (const [parentId, buffered] of state.pendingChildrenByParent) {
    orphanCount += buffered.length;
    for (const entry of buffered) {
      if (orphanChildren.length >= MAX_DIAGNOSTICS) break;
      orphanChildren.push({ id: String(entry.node.id), parentId });
    }
  }
  return {
    reduced: {
      hasOps,
      invalidLineCount,
      viewId: state.viewId,
      revision,
      done: state.done,
      rawDefinition,
      expectedSlots: { ...state.expectedSlots },
    },
    orphanCount,
    invalidLines,
    orphanChildren,
  };
}

function leavesOf(ui       )        {
  return ui.flatMap((node) =>
    node._type === "Section" && Array.isArray(node.children)
      ? (node.children             ).filter(isObj)
      : [node],
  );
}

function mapLeaves(ui       , fn                           )        {
  const out        = [];
  for (const node of ui) {
    if (node._type === "Section") {
      const children = Array.isArray(node.children) ? (node.children             ) : [];
      out.push({
        ...node,
        children: children.filter(isObj).flatMap((child) => {
          const next = fn(child);
          return next ? [next] : [];
        }),
      });
      continue;
    }
    const next = fn(node);
    if (next) out.push(next);
  }
  return out;
}

function maskDanglingRefs(preview     , openStream         , pendingDatasets             ) {
  const datasets = (preview.datasets         ) ?? [];
  const rawControls = (preview.controls         ) ?? [];
  const datasetIds = new Set(datasets.map((d) => d.id));
  const controls = rawControls.filter((control) => {
    if (typeof control.datasetId === "string" && !datasetIds.has(control.datasetId)) return false;
    if (
      Array.isArray(control.additionalTargets) &&
      control.additionalTargets.some((t) => isObj(t) && !datasetIds.has(t.datasetId))
    )
      return false;
    if (Array.isArray(control.options) && control.kind === "dimension")
      return control.options.every((o) => isObj(o) && datasetIds.has(o.datasetId));
    return true;
  });
  preview.controls = controls;
  if (openStream) {
    for (const dataset of datasets) {
      if (!isObj(dataset.periodRollup)) continue;
      const dateFilterId = dataset.periodRollup.dateFilterId;
      const dateControl = controls.find(
        (c) =>
          c.id === dateFilterId &&
          c.kind === "filter" &&
          c.type === "dateRange" &&
          c.requireDateRange === true,
      );
      const sourceDataset =
        typeof dateControl?.datasetId === "string"
          ? datasets.find((d) => d.id === dateControl.datasetId)
          : undefined;
      const { filterIds, match } = dataset.periodRollup;
      const dependencies = Array.isArray(filterIds) ? [...filterIds] : [];
      if (isObj(match) && match.overrideFilterId) dependencies.push(match.overrideFilterId);
      if (
        !sourceDataset ||
        isObj(sourceDataset.periodRollup) ||
        dependencies.some((id) => !controls.some((c) => c.id === id))
      ) {
        delete dataset.periodRollup;
        if (!Array.isArray(dataset.rows)) dataset.rows = [];
        if (typeof dataset.id === "string") pendingDatasets.add(dataset.id);
      }
    }
  }
  const datasetsById = new Map(datasets.map((d) => [d.id, d]));
  let ui = mapLeaves(preview.ui         , (leaf) =>
    typeof leaf.datasetId === "string" && !datasetIds.has(leaf.datasetId) ? null : leaf,
  );
  const parents = new Set(
    leavesOf(ui)
      .filter((n) => n._type === "Table" && !n.detailOf)
      .map((n) => n.id),
  );
  ui = mapLeaves(ui, (leaf) =>
    leaf._type === "Table" && isObj(leaf.detailOf) && !parents.has(leaf.detailOf.tableId)
      ? null
      : leaf,
  );
  const leaves = leavesOf(ui);
  const byId = new Map(leaves.map((leaf) => [leaf.id, leaf]));
  let sources = (preview.sources         ) ?? [];
  if (openStream) {
    const maskedSources        = [];
    for (const source of sources) {
      const nextSource = { ...source };
      let keptDatasetIds                      ;
      if (Array.isArray(nextSource.datasetIds)) {
        const seen = new Set        ();
        keptDatasetIds = [];
        for (const dsId of nextSource.datasetIds) {
          if (typeof dsId === "string" && datasetIds.has(dsId) && !seen.has(dsId)) {
            seen.add(dsId);
            keptDatasetIds.push(dsId);
          }
        }
        if (nextSource.datasetIds.length > 0 && keptDatasetIds.length === 0) continue;
        nextSource.datasetIds = keptDatasetIds;
      }
      if (nextSource.reading && keptDatasetIds?.length !== 1) continue;
      if (nextSource.readIssue !== undefined) {
        const targetId = keptDatasetIds?.length === 1 ? keptDatasetIds[0] : undefined;
        const targetDataset = targetId ? datasetsById.get(targetId) : undefined;
        const targetLeaves = targetId ? leaves.filter((leaf) => leaf.datasetId === targetId) : [];
        const targetRowsEmpty =
          Array.isArray(targetDataset?.rows) && targetDataset.rows.length === 0;
        if (
          !targetId ||
          !targetRowsEmpty ||
          !targetLeaves.length ||
          !targetLeaves.every((leaf) => leaf.failedData === true)
        ) {
          continue;
        }
      }
      if (
        typeof nextSource.queryId === "string" &&
        nextSource.queryId.startsWith("ev1_") &&
        keptDatasetIds?.length
      ) {
        const hasPendingMetrics = leaves.some((leaf) => {
          if (leaf._type !== "Metrics" || typeof leaf.datasetId !== "string") return false;
          if (!keptDatasetIds .includes(leaf.datasetId)) return false;
          const ds = datasetsById.get(leaf.datasetId);
          const rows = Array.isArray(ds?.rows) ? (ds.rows         ) : [];
          if (rows.length === 0) return true;
          const items = Array.isArray(leaf.items) ? (leaf.items         ) : [];
          return items.some((item) => {
            if (!isObj(item) || item.operation !== "value" || !isObj(item.group)) return false;
            const entries = Object.entries(item.group);
            if (!entries.length) return false;
            return (
              rows.filter(
                (row) =>
                  isObj(row) &&
                  isObj(row.values) &&
                  entries.every(([k, v]) => (row.values       )[k] === v),
              ).length === 0
            );
          });
        });
        if (hasPendingMetrics) continue;
      }
      maskedSources.push(nextSource);
    }
    sources = maskedSources;
    preview.sources = sources;
  }
  const sourcesById = new Map(sources.filter((s) => isId(s.id)).map((s) => [s.id, s]));
  const tableDatasets = new Set(
    leaves.filter((leaf) => leaf._type === "Table").map((leaf) => leaf.datasetId),
  );
  ui = mapLeaves(ui, (leaf) => {
    const next = { ...leaf };
    if (next._type === "Text") {
      const refs = Array.isArray(next.metricRefs) ? next.metricRefs.filter(isObj) : [];
      const kept = refs.filter((ref) => {
        const target = byId.get(ref.blockId);
        return (
          target?._type === "Metrics" &&
          Array.isArray(target.items) &&
          target.items.some((item) => isObj(item) && item.id === ref.metricId)
        );
      });
      const resolved = new Set(kept.map((ref) => ref.metricId));
      if (typeof next.text === "string")
        next.text = next.text.replace(PLACEHOLDER, (token, metricId        ) =>
          resolved.has(metricId) ? token : ELLIPSIS,
        );
      if (kept.length) next.metricRefs = kept;
      else delete next.metricRefs;
      if (Array.isArray(next.evidence)) {
        const evidence = next.evidence.filter((ref) => {
          if (!isObj(ref)) return false;
          const source = sourcesById.get(ref.sourceId);
          if (!source) return false;
          if (ref.blockId === undefined) return true;
          const target = byId.get(ref.blockId);
          return (
            (target?._type === "Chart" || target?._type === "Table") &&
            Array.isArray(source.datasetIds) &&
            source.datasetIds.includes(target.datasetId)
          );
        });
        if (evidence.length) next.evidence = evidence;
        else delete next.evidence;
      }
    }
    if (next._type === "Chart" && isObj(next.link)) {
      const link = next.link;
      if (!datasetIds.has(link.datasetId) || !tableDatasets.has(link.datasetId)) {
        delete next.link;
        delete next.selectionKey;
      }
    }
    return next;
  });
  preview.ui = ui;
  const finalLeaves = new Map(leavesOf(ui).map((leaf) => [leaf.id, leaf]));
  preview.actions = ((preview.actions         ) ?? []).filter((action) => {
    if (action.tableId !== undefined && finalLeaves.get(action.tableId)?._type !== "Table")
      return false;
    return (
      !Array.isArray(action.parameterIds) ||
      action.parameterIds.every((pid) =>
        controls.some((c) => c.id === pid && c.kind === "parameter"),
      )
    );
  });
}

function markPending(ui       , pendingDatasets             )        {
  if (!pendingDatasets.size) return ui;
  const byId = new Map(leavesOf(ui).map((leaf) => [leaf.id, leaf]));
  const pending = (leaf     , path = new Set         ())          => {
    if (path.has(leaf.id)) return false;
    path.add(leaf.id);
    if (typeof leaf.datasetId === "string" && pendingDatasets.has(leaf.datasetId)) return true;
    const refs = [
      ...(isObj(leaf.detailOf) ? [leaf.detailOf.tableId] : []),
      ...(Array.isArray(leaf.metricRefs)
        ? leaf.metricRefs.filter(isObj).map((ref) => ref.blockId)
        : []),
    ];
    return refs.some((id) => {
      const target = byId.get(id);
      return target ? pending(target, path) : false;
    });
  };
  return mapLeaves(ui, (leaf) => {
    if (!pending(leaf)) return leaf;
    const { failedData: _failed, ...rest } = leaf;
    return { ...rest, pendingData: true };
  });
}

const STREAM_PROJECTION_CACHE_LIMIT = 16;
const streamingProjectionCache = new Map                                   ();

function completedStreamPrefix(jsonlBody        , closed         )         {
  if (closed) return `1:${jsonlBody}`;
  const lastNewline = jsonlBody.lastIndexOf("\n");
  return lastNewline >= 0 ? `0:${jsonlBody.slice(0, lastNewline + 1)}` : "0:";
}

/**
 * 生成流式中间帧的可渲染视图。只在克隆副本上补齐待读数据与布局占位，
 * rawDefinition 与最终提交校验保持不变。
 * 当流式尚未到达新换行符时直接命中缓存复用上一帧引用，避免每个 token O(N²) 重算。
 */
export function projectStreamingView(
  jsonlBody        ,
  options                       ,
)                            {
  const closed = Boolean(options?.closed);
  const cacheKey = completedStreamPrefix(jsonlBody, closed);
  const cached = streamingProjectionCache.get(cacheKey);
  if (cached) return cached;

  const storeCache = (result                           )                            => {
    streamingProjectionCache.delete(cacheKey);
    streamingProjectionCache.set(cacheKey, result);
    while (streamingProjectionCache.size > STREAM_PROJECTION_CACHE_LIMIT) {
      const oldest = streamingProjectionCache.keys().next().value;
      if (oldest === undefined) break;
      streamingProjectionCache.delete(oldest);
    }
    return result;
  };

  const reduced = reduceUiStreamLines(jsonlBody, options);
  const raw = reduced.rawDefinition;
  if (typeof raw.title !== "string" || !raw.title.trim())
    return storeCache({ ok: false, reason: "missing_title", done: reduced.done });
  const title = raw.title.trim();
  if (!Array.isArray(raw.ui) || raw.ui.length < 1)
    return storeCache({ ok: false, reason: "no_nodes", done: reduced.done, title });
  const preview = structuredClone(raw);
  delete preview.parameterBindings;
  const openStream = !closed && !reduced.done;
  const pendingDatasets = new Set        ();
  preview.datasets = (preview.datasets         ).map((dataset) => {
    const { query, ...rest } = dataset;
    const id = rest.id          ;
    const awaiting = query !== undefined || (!Array.isArray(rest.rows) && !rest.periodRollup);
    if (query !== undefined || !Array.isArray(rest.rows)) rest.rows = [];
    if (awaiting) pendingDatasets.add(id);
    return rest;
  });
  maskDanglingRefs(preview, openStream, pendingDatasets);
  if (!(preview.ui         ).length)
    return storeCache({ ok: false, reason: "no_renderable_nodes", done: reduced.done, title });
  for (const dataset of preview.datasets         ) {
    const rollup = dataset.periodRollup;
    if (!isObj(rollup)) continue;
    const date = (preview.controls         ).find((control) => control.id === rollup.dateFilterId);
    if (typeof date?.datasetId === "string" && pendingDatasets.has(date.datasetId))
      pendingDatasets.add(dataset.id          );
  }
  preview.ui = markPending(preview.ui         , pendingDatasets);
  for (const node of preview.ui         ) {
    if (node._type !== "Section" || node.layout !== "tabs") continue;
    for (const child of node.children         )
      if (typeof child.title !== "string" || !child.title.trim()) child.title = ELLIPSIS;
  }
  const parsed = parseStreamingView(preview);
  if (!parsed.ok)
    return storeCache({ ok: false, reason: parsed.reason, done: reduced.done, title });
  const view = parsed.view;
  return storeCache({
    ok: true,
    viewId: reduced.viewId,
    revision: reduced.revision,
    done: reduced.done,
    rawDefinition: raw,
    view,
    expectedSlots: reduced.expectedSlots,
  });
}

export function finalizeStreamedDefinition(jsonlBody        )                          {
  const { reduced, orphanCount, invalidLines, orphanChildren } = reduceWithOrphans(jsonlBody, {
    closed: true,
  });
  if (!reduced.hasOps)
    return {
      ok: false,
      reason: "empty_stream",
      ...(invalidLines.length ? { invalidLines } : {}),
    };
  if (reduced.invalidLineCount > 0)
    return {
      ok: false,
      reason: "invalid_lines",
      ...(invalidLines.length ? { invalidLines } : {}),
    };
  if (orphanCount > 0)
    return {
      ok: false,
      reason: "orphan_children",
      ...(orphanChildren.length ? { orphanChildren } : {}),
    };
  const raw = reduced.rawDefinition;
  if (typeof raw.title !== "string" || !raw.title.trim())
    return { ok: false, reason: "missing_title" };
  if (!Array.isArray(raw.ui) || !raw.ui.length) return { ok: false, reason: "no_nodes" };
  return {
    ok: true,
    viewId: reduced.viewId,
    revision: reduced.revision,
    done: reduced.done,
    definition: raw,
  };
}



function parseStreamOpName(trimmed        )                {
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (!isObj(parsed) || typeof parsed.op !== "string") return null;
    if (!STREAM_OP_NAMES.has(parsed.op)) return null;
    if (parsed.op === "init" && typeof parsed.title !== "string") return null;
    return parsed.op;
  } catch {
    return null;
  }
}

function isUiStreamInitLine(trimmed        , allowPartial         )          {
  if (parseStreamOpName(trimmed) === "init") return true;
  return allowPartial && STREAM_INIT_PARTIAL.test(trimmed);
}

export function hasUiStreamCandidate(text        )          {
  return text.includes(STREAM_LABEL) || /\{\s*"op"\s*:\s*"init"\b/.test(text);
}

function scanUiStreamFences(text        , isRunning          )            {
  let safeText = "";
  let found = false;
  let latest = { body: "", closed: false };
  let open                                                            ;
  let bareStream                              ;
  let plain                                                                ;
  let skipUntil = -1;
  const lines = text.split(/(?<=\n)/);
  for (const [index, line] of lines.entries()) {
    if (index <= skipUntil) continue;
    const last = index === lines.length - 1 && !line.endsWith("\n");
    if (open) {
      const closing = new RegExp(`^ {0,3}${open.char}{${open.length},}[ \\t]*\\r?\\n?$`);
      if (closing.test(line)) {
        latest = { body: open.body, closed: true };
        open = undefined;
        continue;
      }
      if (open.body.length <= MAX_BODY_LENGTH) open.body += line;
      latest = { body: open.body, closed: false };
      continue;
    }
    if (bareStream) {
      const trimmed = line.trim();
      if (!trimmed) {
        let next = index + 1;
        while (next < lines.length && !lines[next].trim()) next++;
        const nextTrimmed = lines[next]?.trim() ?? "";
        const nextIsLast = next === lines.length - 1 && !lines[next]?.endsWith("\n");
        if (
          next < lines.length &&
          (parseStreamOpName(nextTrimmed) !== null ||
            (isRunning && nextIsLast && nextTrimmed.startsWith("{")))
        ) {
          continue;
        }
        bareStream = undefined;
        safeText += line;
        continue;
      }
      const opName = parseStreamOpName(trimmed);
      if (opName !== null) {
        if (bareStream.body.length <= MAX_BODY_LENGTH) bareStream.body += line;
        if (opName === "done") {
          latest = { body: bareStream.body, closed: true };
          bareStream = undefined;
        } else {
          latest = { body: bareStream.body, closed: false };
        }
        continue;
      }
      if (isRunning && last && trimmed.startsWith("{")) {
        if (bareStream.body.length <= MAX_BODY_LENGTH) bareStream.body += line;
        latest = { body: bareStream.body, closed: false };
        continue;
      }
      bareStream = undefined;
    }
    if (!plain || plain.wrapper) {
      const start = STREAM_START.exec(line);
      if (start) {
        found = true;
        open = { char: start[1][0], length: start[1].length, body: "" };
        latest = { body: "", closed: false };
        continue;
      }
    }
    const fence = ANY_FENCE.exec(line);
    const info = fence?.[2].trim() ?? "";
    if (fence && isRunning && last && info && STREAM_LABEL.startsWith(info) && !plain) break;
    const bare = Boolean(fence) && !info;
    const compatFence = Boolean(fence) && (bare || STREAM_COMPAT_FENCE_INFO.test(info));
    if (compatFence && fence && (!plain || plain.wrapper)) {
      let label = index + 1;
      while (label < lines.length && !lines[label].trim()) label++;
      const candidate = lines[label]?.trim() ?? "";
      const candidateIsLast = label === lines.length - 1 && !lines[label]?.endsWith("\n");
      if (bare && candidate === STREAM_LABEL && label < lines.length - 1) {
        found = true;
        open = { char: fence[1][0], length: fence[1].length, body: "" };
        latest = { body: "", closed: false };
        skipUntil = label;
        continue;
      }
      if (
        label < lines.length &&
        isUiStreamInitLine(candidate, Boolean(isRunning && candidateIsLast))
      ) {
        found = true;
        open = { char: fence[1][0], length: fence[1].length, body: "" };
        latest = { body: "", closed: false };
        continue;
      }
      if (
        isRunning &&
        label >= lines.length - 1 &&
        ((bare && STREAM_LABEL.startsWith(candidate)) || STREAM_OP_PREFIX_PARTIAL.test(candidate))
      ) {
        break;
      }
    }
    if (fence && bare && plain && fence[1][0] === plain.char && fence[1].length >= plain.length) {
      plain = undefined;
      safeText += line;
      continue;
    }
    if (fence && !plain) {
      plain = {
        char: fence[1][0],
        length: fence[1].length,
        wrapper: /^(?:markdown|md)$/i.test(info),
      };
      safeText += line;
      continue;
    }
    if (!plain) {
      const trimmed = line.trim();
      if (isUiStreamInitLine(trimmed, Boolean(isRunning && last))) {
        found = true;
        bareStream = { body: line };
        latest = { body: line, closed: false };
        continue;
      }
      if (isRunning && last && STREAM_OP_PREFIX_PARTIAL.test(trimmed)) break;
    }
    safeText += line;
  }
  if (found)
    safeText = safeText.replace(
      /^ {0,3}(`{3,}|~{3,})(?:markdown|md)?[ \t]*\r?\n\s*\1[ \t]*(?:\r?\n|$)/gm,
      "",
    );
  if (found && open)
    safeText = safeText.replace(/(?:^|\n) {0,3}(?:`{3,}|~{3,})(?:markdown|md)[ \t]*\r?\n?\s*$/, "");
  return { found, body: latest.body, closed: latest.closed, safeText };
}

export function extractLatestUiStreamFence(
  text        ,
  isRunning          ,
)                                {
  if (typeof text !== "string") return null;
  const scan = scanUiStreamFences(text, isRunning);
  return scan.found ? { body: scan.body, closed: scan.closed, safeText: scan.safeText } : null;
}

export function stripUiStreamFences(text        , isRunning          )         {
  if (typeof text !== "string") return text;
  const scan = scanUiStreamFences(text, isRunning);
  return scan.found || isRunning ? scan.safeText : text;
}
