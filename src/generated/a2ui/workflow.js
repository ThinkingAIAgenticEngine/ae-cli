
import { leafBlocks } from "./schema.js";





export function workflowRanks(flow               )                             {
  const ids = new Set(flow.nodes.map((node) => node.id));
  if (ids.size !== flow.nodes.length) return null;
  const incoming = new Map(flow.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(flow.nodes.map((node) => [node.id, []            ]));
  const pairs = new Set        ();
  for (const edge of flow.edges) {
    const pair = `${edge.from}:${edge.to}`;
    if (!ids.has(edge.from) || !ids.has(edge.to) || pairs.has(pair)) return null;
    pairs.add(pair);
    incoming.set(edge.to, incoming.get(edge.to)  + 1);
    outgoing.get(edge.from) .push(edge.to);
  }
  const queue = flow.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  if (queue.length !== 1 || flow.nodes.find((n) => n.id === queue[0])?.kind !== "trigger")
    return null;
  const ranks = new Map                ([[queue[0], 0]]);
  let visited = 0;
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    visited++;
    for (const next of outgoing.get(id) ) {
      ranks.set(next, Math.max(ranks.get(next) ?? 0, ranks.get(id)  + 1));
      incoming.set(next, incoming.get(next)  - 1);
      if (!incoming.get(next)) queue.push(next);
    }
  }
  return visited === flow.nodes.length ? ranks : null;
}
export function validWorkflow(flow               )          {
  if (!workflowRanks(flow) || flow.nodes.filter((n) => n.kind === "trigger").length !== 1)
    return false;
  return flow.nodes.every((node) => {
    const edges = flow.edges.filter((edge) => edge.from === node.id);
    if (node.kind === "end") return edges.length === 0;
    if (node.kind === "condition")
      return (
        edges.length >= 2 &&
        edges.every((e) => Boolean(e.label?.trim())) &&
        new Set(edges.map((e) => e.label)).size === edges.length
      );
    return edges.length === 1;
  });
}

export const NODE_WIDTH = 224;
export const NODE_HEIGHT = 104;
export function layoutWorkflow(flow               , availableWidth        ) {
  const ranks = workflowRanks(flow) ;
  const horizontal =
    flow.nodes.length <= 4 &&
    flow.nodes.every((node) => node.kind !== "condition") &&
    availableWidth >= flow.nodes.length * 304 - 48;
  const levels = new Map                        ();
  for (const node of flow.nodes) {
    const rank = ranks.get(node.id) ;
    levels.set(rank, [...(levels.get(rank) ?? []), node]);
  }
  const lanes = Math.max(...[...levels.values()].map((level) => level.length));
  const width = horizontal ? flow.nodes.length * 304 - 48 : lanes * 280 - 24;
  const height = horizontal ? 136 : levels.size * 192 - 56;
  const positions = new Map(
    flow.nodes.map((node) => {
      const rank = ranks.get(node.id) ;
      const level = levels.get(rank) ;
      return [
        node.id,
        horizontal
          ? { x: 16 + rank * 304, y: 16 }
          : {
              x: 16 + (width - 32 - level.length * 280 + 56) / 2 + level.indexOf(node) * 280,
              y: 16 + rank * 192,
            },
      ];
    }),
  );
  const longEdges = flow.edges.filter((edge) => ranks.get(edge.to)  - ranks.get(edge.from)  > 1);
  return {
    width: width + longEdges.length * 80,
    height,
    horizontal,
    positions,
    bypassLanes: new Map(
      longEdges.map((edge, index) => [`${edge.from}:${edge.to}`, width + 40 + index * 80]),
    ),
  };
}

export function buildWorkflowDraft(
  view                 ,
  flowId        ,
  nodeId        ,
  intent        ,
)              {
  const flow = leafBlocks(view).find((block) => block.id === flowId);
  if (flow?.type !== "Workflow") return { ok: false, reason: "invalid_action" };
  const node = flow.nodes.find((node) => node.id === nodeId);
  if (!node) return { ok: false, reason: "invalid_selection" };
  return {
    ok: true,
    text: [
      intent,
      view.title,
      flow.title,
      node.title,
      node.summary,
      ...node.details.map((detail) => `${detail.label}: ${detail.value}`),
      ...flow.edges
        .filter((edge) => edge.from === nodeId)
        .map(
          (edge) =>
            `${edge.label ?? "→"} → ${flow.nodes.find((next) => next.id === edge.to) .title}`,
        ),
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
