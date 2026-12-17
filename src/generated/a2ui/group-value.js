


export function groupValue(
  metric                                         ,
  dataset         ,
)              {
  const field = dataset.columns.find((c) => c.key === metric.column);
  const dimensions = dataset.columns.filter((c) => Object.hasOwn(metric.group, c.key));
  if (
    !field ||
    field.type !== "number" ||
    dimensions.length === 0 ||
    dimensions.length !== Object.keys(metric.group).length ||
    dimensions.some(
      (c) => c === field || (c.type === "date" ? "string" : c.type) !== typeof metric.group[c.key],
    ) ||
    (metric.format ?? "number") !== (field.format ?? "number")
  )
    return { status: "error" };
  const matches = dataset.rows.filter((r) =>
    dimensions.every((c) => r.values[c.key] === metric.group[c.key]),
  );
  if (matches.length > 1) return { status: "error" };
  const value = matches[0]?.values[field.key];
  if (value == null) return { status: "missing" };
  return typeof value === "number" && Number.isFinite(value)
    ? { status: "value", value }
    : { status: "error" };
}
