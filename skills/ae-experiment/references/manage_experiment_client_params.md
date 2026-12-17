# Experiment custom request parameters

Use `experiment client-param` for Atlas project settings. Discover existing names and types before creating a parameter or using it in an experiment filter.

```bash
ae-cli experiment client-param list --project-id 1
ae-cli experiment client-param create --project-id 1 --column-name plan --column-type varchar --column-desc 'Plan' --alternative-val '["free","gold"]' --dry-run
ae-cli experiment client-param update --project-id 1 --column-name plan --column-remark 'Plan from the SDK request' --dry-run
ae-cli experiment client-param delete --project-id 1 --column-name plan --dry-run
```

Listing requires `experimentViewSetting` and `engage:read`. Writes require `experimentEditSetting` and `engage:write`. The project can have 30 custom parameters. The server derives the filter type from `varchar`, `bigint`, `double`, or `boolean`. Names and types are fixed after creation. `facts` and `dynamicCalculate` are reserved names.

Manual options are available for `varchar`. Pass `[]` to clear the options or `''` to clear a display name or remark. Omitted update fields keep their saved values. Confirm deletion before execution. If `data.success` is false, read `data.experiment_ids` for saved or pending experiments still using the parameter.

## Use a parameter in a Feature experiment

Use the saved parameter's `column_name`, `column_type`, and `select_type`. Provide the request filter in `targeting.envConfig` as a serialized JSON string. For example, append this `targeting` object to the native camelCase experiment save request, preserving the other audience fields from the current experiment when patching it.

```json
{
  "targeting": {
    "envConfig": "{\"relation\":1,\"filts\":[{\"tableType\":\"11\",\"columnName\":\"plan\",\"columnType\":\"varchar\",\"selectType\":\"string\",\"calcuSymbol\":\"C00\",\"ftv\":[\"gold\"]}]}"
  }
}
```

`C00` means equals. The SDK supplies the actual request value, for example `{"request_params":{"plan":"gold"}}`. See [saving a draft](save_experiment.md) for the surrounding request and approval workflow.
