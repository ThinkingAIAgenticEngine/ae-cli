

export const advancedChartTypes = ["histogram", "boxplot", "waterfall", "path"]         ;
export const isAdvancedChart = (type        ) =>
  (advancedChartTypes                     ).includes(type);

export function pathLayers(
  rows       ,
  source        ,
  target        ,
)                             {
  const nodes = new Set(rows.flatMap((r) => [String(r.values[source]), String(r.values[target])]));
  const incoming = new Map([...nodes].map((n) => [n, 0]));
  const outgoing = new Map([...nodes].map((n) => [n, []            ]));
  for (const r of rows) {
    const a = String(r.values[source]),
      b = String(r.values[target]);
    incoming.set(b, incoming.get(b)  + 1);
    outgoing.get(a) .push(b);
  }
  const queue = [...nodes].filter((n) => incoming.get(n) === 0),
    layers = new Map(queue.map((n) => [n, 0]));
  let visited = 0;
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    visited++;
    for (const next of outgoing.get(n) ) {
      layers.set(next, Math.max(layers.get(next) ?? 0, layers.get(n)  + 1));
      incoming.set(next, incoming.get(next)  - 1);
      if (incoming.get(next) === 0) queue.push(next);
    }
  }
  return visited === nodes.size ? layers : null;
}
export function validAdvancedChart(chart       , data         )          {
  if (
    chart.series.length !== 1 ||
    chart.annotations?.length ||
    chart.selectionKey ||
    chart.cohortSize ||
    chart.definition ||
    chart.window
  )
    return false;
  const numeric = (k         ) => data.columns.some((c) => c.key === k && c.type === "number");
  const value = chart.series[0];
  if (
    ["histogram", "path"].includes(chart.chartType) &&
    data.columns.find((c) => c.key === value)?.format === "percent"
  )
    return false;
  if (chart.chartType === "path") {
    if (
      chart.bounds ||
      chart.statusColumn ||
      chart.link ||
      !chart.y ||
      !data.columns.some((c) => c.key === chart.y && c.type === "string")
    )
      return false;
    if (
      data.rows.length > 60 ||
      data.rows.some(
        (r) =>
          typeof r.values[chart.x] !== "string" ||
          typeof r.values[chart.y ] !== "string" ||
          typeof r.values[value] !== "number" ||
          Number(r.values[value]) < 0 ||
          !Number.isSafeInteger(r.values[value]),
      )
    )
      return false;
    if (
      new Set(data.rows.map((r) => JSON.stringify([r.values[chart.x], r.values[chart.y ]])))
        .size !== data.rows.length
    )
      return false;
    const layers = pathLayers(data.rows, chart.x, chart.y);
    return !!layers && layers.size <= 20 && Math.max(0, ...layers.values()) <= 7;
  }
  if (chart.y || data.rows.length > 60) return false;
  if (chart.chartType === "waterfall") {
    if (
      chart.bounds ||
      !chart.statusColumn ||
      !data.columns.some((c) => c.key === chart.statusColumn && c.type === "string")
    )
      return false;
    if (data.rows.some((r) => !["delta", "total"].includes(String(r.values[chart.statusColumn ]))))
      return false;
    return waterfallRows(data.rows, chart).every((r) => r.end === null || Number.isFinite(r.end));
  }
  if (
    chart.statusColumn ||
    !chart.bounds ||
    !numeric(chart.bounds.lower) ||
    !numeric(chart.bounds.upper)
  )
    return false;
  const { lower, upper, q1, q3 } = chart.bounds;
  if (chart.chartType === "histogram") {
    if (
      q1 ||
      q3 ||
      new Set([lower, upper].map((k) => data.columns.find((c) => c.key === k)?.format ?? "number"))
        .size !== 1
    )
      return false;
    let previous = -Infinity;
    const first = data.rows[0];
    const binWidth = first ? Number(first.values[upper]) - Number(first.values[lower]) : 0;
    for (const row of data.rows) {
      const lo = row.values[lower],
        hi = row.values[upper],
        v = row.values[value];
      if (
        typeof lo !== "number" ||
        typeof hi !== "number" ||
        lo >= hi ||
        lo < previous ||
        (previous !== -Infinity && Math.abs(lo - previous) > Math.abs(binWidth) * 1e-9) ||
        Math.abs(hi - lo - binWidth) > Math.abs(binWidth) * 1e-9 ||
        !Number.isFinite(hi - lo) ||
        (v !== null && (typeof v !== "number" || v < 0 || !Number.isSafeInteger(v)))
      )
        return false;
      previous = hi;
    }
    return true;
  }
  if (!numeric(q1) || !numeric(q3) || new Set([lower, q1, value, q3, upper]).size !== 5)
    return false;
  if (
    new Set(
      [lower, q1, value, q3, upper].map(
        (k) => data.columns.find((c) => c.key === k)?.format ?? "number",
      ),
    ).size !== 1
  )
    return false;
  return data.rows.every((row) => {
    const values = [lower, q1 , value, q3 , upper].map((k) => row.values[k]);
    return (
      values.every((v) => v === null) ||
      values.every((v, i) => typeof v === "number" && (i === 0 || v >= Number(values[i - 1])))
    );
  });
}
export function waterfallRows(rows       , chart       ) {
  let total                = 0;
  return rows.map((row) => {
    const value = row.values[chart.series[0]],
      isTotal = row.values[chart.statusColumn ] === "total";
    const start = isTotal ? 0 : total;
    total =
      typeof value !== "number" ? null : isTotal ? value : total === null ? null : total + value;
    return { row, start, end: total, value, isTotal };
  });
}
