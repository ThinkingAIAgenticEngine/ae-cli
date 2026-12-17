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
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const PATCH_FORBIDDEN = new Set(["id", "_type", "children"]);
const STREAM_START = /^ {0,3}(`{3,}|~{3,})ae-ui-stream[ \t]*\r?\n?$/;
const ANY_FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n?$/;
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

function applyNode(state              , op     )          {
  const node = op.node;
  if (!isObj(node) || !isId(node.id) || typeof node._type !== "string" || !node._type) return false;
  const wire = node;
  const id = wire.id          ;
  takeExpectedSlots(state, wire);
  const parentId = op.parentId;
  if (parentId !== undefined) {
    if (!isId(parentId) || wire._type === "Section" || parentId === id) return false;
    const parent = state.ui.find((entry) => entry.id === parentId);
    if (parent && parent._type !== "Section") return false;
    detachNode(state, id, false, parentId);
    if (parent) {
      upsertById(childrenOf(parent), wire, op.afterId);
      return true;
    }
    const buffered = state.pendingChildrenByParent.get(parentId) ?? [];
    const index = buffered.findIndex((entry) => entry.node.id === id);
    if (index >= 0) buffered[index] = { node: wire, afterId: op.afterId };
    else buffered.push({ node: wire, afterId: op.afterId });
    state.pendingChildrenByParent.set(parentId, buffered);
    return true;
  }
  const existing = state.ui.find((entry) => entry.id === id);
  detachNode(state, id, true);
  if (wire._type === "Section") {
    if (!Array.isArray(wire.children))
      wire.children =
        existing?._type === "Section" && Array.isArray(existing.children) ? existing.children : [];
    const children = (wire.children             ).filter(isObj);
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
  return true;
}

function applyPatch(state              , op     )          {
  if (!isId(op.id) || !isObj(op.set)) return false;
  const target = findNode(state, op.id);
  if (!target) return false;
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
  return true;
}

function applyOp(state              , op     )          {
  switch (op.op) {
    case "init": {
      if (typeof op.title !== "string" || !op.title.trim()) return false;
      if (op.viewId !== undefined && (typeof op.viewId !== "string" || !VIEW_ID.test(op.viewId)))
        return false;
      if (op.summary !== undefined && typeof op.summary !== "string") return false;
      if (typeof op.viewId === "string") state.viewId = op.viewId;
      state.title = op.title;
      if (typeof op.summary === "string") state.summary = op.summary;
      return true;
    }
    case "dataset": {
      if (!isObj(op.dataset) || !isId(op.dataset.id)) return false;
      upsertById(state.datasets, op.dataset);
      return true;
    }
    case "dataset_rows": {
      if (!isId(op.datasetId) || !Array.isArray(op.rows)) return false;
      const dataset = state.datasets.find((entry) => entry.id === op.datasetId);
      if (!dataset) return false;
      const rows = op.rows;
      dataset.rows =
        op.append === true && Array.isArray(dataset.rows) ? [...dataset.rows, ...rows] : rows;
      return true;
    }
    case "source": {
      if (!isObj(op.source)) return false;
      const source = op.source;
      if (source.id === undefined) state.sources.push(source);
      else if (isId(source.id)) upsertById(state.sources, source);
      else return false;
      return true;
    }
    case "node":
      return applyNode(state, op);
    case "patch":
      return applyPatch(state, op);
    case "control": {
      if (!isObj(op.control) || !isId(op.control.id)) return false;
      upsertById(state.controls, op.control);
      return true;
    }
    case "action": {
      if (!isObj(op.action) || !isId(op.action.id)) return false;
      upsertById(state.actions, op.action);
      return true;
    }
    case "done":
      state.done = true;
      return true;
    default:
      return false;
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
)                                                    {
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
  const body = typeof jsonlBody === "string" ? jsonlBody : "";
  const segments = body.slice(0, MAX_BODY_LENGTH).split("\n");
  if (body.length > MAX_BODY_LENGTH) invalidLineCount++;
  const complete = options?.closed === true ? segments : segments.slice(0, -1);
  for (const segment of complete) {
    const line = segment.trim();
    if (!line) continue;
    let parsed         ;
    try {
      parsed = JSON.parse(line, (_key, value         ) => {
        if (typeof value === "number" && !Number.isFinite(value))
          throw new RangeError("数值超出范围");
        return value;
      });
    } catch {
      invalidLineCount++;
      continue;
    }
    if (!isObj(parsed) || typeof parsed.op !== "string" || !applyOp(state, parsed)) {
      invalidLineCount++;
      continue;
    }
    hasOps = true;
    revision++;
  }
  const rawDefinition      = {
    schemaVersion: 3,
    kind: "interactive",
    ...(state.title !== undefined ? { title: state.title } : {}),
    ...(state.summary !== undefined ? { summary: state.summary } : {}),
    sources: state.sources,
    datasets: state.datasets,
    controls: state.controls,
    ui: state.ui,
    actions: state.actions,
  };
  let orphanCount = 0;
  for (const buffered of state.pendingChildrenByParent.values()) orphanCount += buffered.length;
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

function maskDanglingRefs(preview     ) {
  const datasets = (preview.datasets         ) ?? [];
  const sources = (preview.sources         ) ?? [];
  const datasetIds = new Set(datasets.map((d) => d.id));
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
  const controls = ((preview.controls         ) ?? []).filter((control) => {
    if (typeof control.datasetId === "string" && !datasetIds.has(control.datasetId)) return false;
    if (Array.isArray(control.options) && control.kind === "dimension")
      return control.options.every((o) => isObj(o) && datasetIds.has(o.datasetId));
    return true;
  });
  preview.controls = controls;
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

/**
 * 生成流式中间帧的可渲染视图。只在克隆副本上补齐待读数据与布局占位，
 * rawDefinition 与最终提交校验保持不变。
 */
export function projectStreamingView(
  jsonlBody        ,
  options                       ,
)                            {
  const reduced = reduceUiStreamLines(jsonlBody, options);
  const raw = reduced.rawDefinition;
  if (typeof raw.title !== "string" || !raw.title.trim())
    return { ok: false, reason: "missing_title", done: reduced.done };
  if (!Array.isArray(raw.ui) || raw.ui.length < 1)
    return { ok: false, reason: "no_nodes", done: reduced.done };
  const preview = structuredClone(raw);
  const pendingDatasets = new Set        ();
  preview.datasets = (preview.datasets         ).map((dataset) => {
    const { query, ...rest } = dataset;
    const id = rest.id          ;
    const awaiting = query !== undefined || (!Array.isArray(rest.rows) && !rest.periodRollup);
    if (query !== undefined || !Array.isArray(rest.rows)) rest.rows = [];
    if (awaiting) pendingDatasets.add(id);
    return rest;
  });
  maskDanglingRefs(preview);
  if (!(preview.ui         ).length)
    return { ok: false, reason: "no_renderable_nodes", done: reduced.done };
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
  if (!parsed.ok) return { ok: false, reason: parsed.reason, done: reduced.done };
  const view = parsed.view;
  return {
    ok: true,
    viewId: reduced.viewId,
    revision: reduced.revision,
    done: reduced.done,
    rawDefinition: raw,
    view,
    expectedSlots: reduced.expectedSlots,
  };
}

export function finalizeStreamedDefinition(jsonlBody        )







                                  {
  const { reduced, orphanCount } = reduceWithOrphans(jsonlBody, { closed: true });
  if (!reduced.hasOps) return { ok: false, reason: "empty_stream" };
  if (reduced.invalidLineCount > 0) return { ok: false, reason: "invalid_lines" };
  if (orphanCount > 0) return { ok: false, reason: "orphan_children" };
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



function scanUiStreamFences(text        , isRunning          )            {
  let safeText = "";
  let found = false;
  let latest = { body: "", closed: false };
  let open                                                            ;
  let plain                                                                ;
  let skipUntil = -1;
  const lines = text.split(/(?<=\n)/);
  for (const [index, line] of lines.entries()) {
    if (index <= skipUntil) continue;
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
    const last = index === lines.length - 1 && !line.endsWith("\n");
    if (fence && isRunning && last && info && STREAM_LABEL.startsWith(info) && !plain) break;
    const bare = Boolean(fence) && !info;
    if (fence && bare && (!plain || plain.wrapper)) {
      let label = index + 1;
      while (label < lines.length && !lines[label].trim()) label++;
      const candidate = lines[label]?.trim() ?? "";
      if (candidate === STREAM_LABEL && label < lines.length - 1) {
        found = true;
        open = { char: fence[1][0], length: fence[1].length, body: "" };
        latest = { body: "", closed: false };
        skipUntil = label;
        continue;
      }
      if (isRunning && label >= lines.length - 1 && STREAM_LABEL.startsWith(candidate)) break;
    }
    if (fence && bare && plain && fence[1][0] === plain.char && fence[1].length >= plain.length) {
      plain = undefined;
      safeText += line;
      continue;
    }
    if (fence && !plain)
      plain = {
        char: fence[1][0],
        length: fence[1].length,
        wrapper: /^(?:markdown|md)$/i.test(info),
      };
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
