














export function linkedDateReports(control                              )                           {
  return (
    control?.queryOnApply?.reports ??
    control?.queryOnApply?.totalDatasets?.map((datasetId) => ({
      datasetId,
      column: control.column,
      scope: "total"         ,
    }))
  );
}

export function linkedReportForDataset(view                 , datasetId        ) {
  const date = view.controls.find((control) => control.kind === "filter" && control.queryOnApply);
  return date?.kind === "filter"
    ? linkedDateReports(date)?.find((report) => report.datasetId === datasetId)
    : undefined;
}
