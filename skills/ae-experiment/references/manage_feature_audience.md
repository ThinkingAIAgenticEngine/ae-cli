# Manage Feature audience rules

Feature audience rules (定向规则) return a configured Feature value when their conditions match. Atlas evaluates whitelist rules first, then audience rules in creation order, then experiment rules. When a rule has both user conditions and request-parameter conditions, both must match.

## List

```sh
ae-cli experiment feature audience list -p 1 --feature-key checkout_color
```

The result contains `items` in match order and `total`. Each item includes the `rule_id`, `bucket_id`, `status`, and `value`, plus the conditions that apply. Use `definition_request` as the user condition input when editing. If `definition_status` is `UNAVAILABLE`, inspect the existing user conditions in the Feature UI before replacing them. For rules with a subscription, `subscription_status` is 101 (pending), 102 (ready), or 103 (failed). `published` indicates whether the prepared configuration was applied.

## Save and enable

```sh
ae-cli experiment feature audience save -p 1 --feature-key checkout_color \
  --bucket-id '#user_id' --value '"blue"' \
  --env-config '{"relation":1,"filts":[{"columnName":"plan","tableType":"11","calcuSymbol":"C00","ftv":["pro"]}]}' \
  --dry-run
```

Use a split subject from `ae-cli experiment bucket list`. Device ID is unsupported. Match `--value` to the Feature's type. Pass JSON strings as `--value '"blue"'`, numbers as `--value 42`, booleans as `--value false`, and structured JSON as `--value '{"color":"blue"}'`.

Supply one or both condition inputs.

- `--definition-request` uses the semantic condition format described in [Save an experiment](save_experiment.md). Use user properties, tags, or cohorts, including nested groups of those conditions. For an existing rule with event or behavior sequence conditions, replace them with supported conditions before editing the rule in the Feature UI. User conditions are computed in real time by default. For scheduled computation, use `--realtime false` and set `--cluster-refresh` in hours. To set a specific time, use `--cluster-refresh 24 --cluster-refresh-time HH:mm`.
- `--env-config` takes the request-parameter filter object described in [Manage experiment custom request parameters](manage_experiment_client_params.md). It uses the same filter shape and operators.

Omit `--dry-run` to save. Supply `--rule-id` to edit or retry a failed subscription. Each save replaces the rule configuration, so include all conditions and refresh settings to retain them. Save returns `rule_id`. A successful save may still be waiting for a subscription. Use `list` to check its status.

## Delete

```sh
ae-cli experiment feature audience batch-delete -p 1 --feature-key checkout_color \
  --rule-ids '["0001","0002"]' --yes
```

Each ID must belong to an audience rule on the selected Feature. Use `--dry-run` to preview the request.
