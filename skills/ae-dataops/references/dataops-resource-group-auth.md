---
name: dataops-resource-group-auth
version: 1.0.0
description: "Manage DataOps data-authorization resource groups (explicit IN table lists or full-string REGEX patterns in PRODUCT/IDE schemas) and incrementally grant or revoke table read access to other DataOps spaces and analytics projects. Trigger keywords: resource group, table authorization, grant table to project, grant table to space, share table, revoke table permission, data auth."
metadata:
  requires:
    bins: ["ae-cli"]
---

# DataOps Resource Groups and Space/Project Table Authorization

> **Prerequisites:** Read [`ae-dataops/SKILL.md`](../SKILL.md) for general rules. Use [`dataops-table.md`](dataops-table.md) (`+publish_entity`) to publish `DEV` tables to `PRODUCT` when needed.

## Scope, Permissions, and Safety Boundaries

- **Authorizable schemas (`PRODUCT` and `IDE` only)**:
  - `--schemaType` defaults to `PRODUCT` (`ws_<space>_product`) and optionally accepts `IDE` (`ws_<space>_ide`).
  - **`DEV` tables cannot be added to resource groups** (`--schemaType DEV` is rejected). To share a newly created `DEV` table, either publish it to `PRODUCT` first (`dataops_datatable +publish_entity`) or pre-register its future `PRODUCT` name (see `missingTables` below).
- **Permissions**:
  - Read commands require `dwDataAuthView` (or `dwDataAuthEdit` / `dwAdmin`) in `spaceCode`.
  - Write commands require `dwDataAuthEdit` (or `dwAdmin`) in `spaceCode`. Missing permission returns `error.type="permission"` (`code: "-10"`).
- **Built-in vs Custom resource groups**:
  - Each space has 3 visible `BUILD_IN` resource groups (`<space>_space_all`, `<space>_product_all`, `<space>_ide_all`). Built-in groups **can** be granted or revoked via `+grant_resource_group` / `+revoke_resource_group`, but **cannot** be renamed, edited, or deleted.
  - Custom groups (`CUSTOM`, default limit 50 per space) use **either** `IN` (explicit table list, max 50 tables across `PRODUCT` + `IDE`) **or** `REGEX` (full-string `java.util.regex.Pattern.matches` expressions, max 10 patterns, automatically excluding recycled tables). `IN` and `REGEX` cannot be mixed in one group, and removing the last remaining table or regex rule is blocked.
- **Choosing `IN` vs `REGEX`**:
  - **Default to `IN` (`--tables`)** whenever the user names specific tables. Non-existent tables do **not** fail creation/addition (supporting pre-publication setup), and the response includes `missingTables` so you can warn the user or check if `+publish_entity` is still needed.
  - **Use `REGEX` (`--regexes`) only** when the user explicitly wants dynamic prefix/pattern sharing (e.g. `ads_finance_.*`) or needs >50 tables. Always run `+preview_resource_group_rules` first, and never create a custom `.*` group when built-in `<space>_product_all` / `<space>_ide_all` already covers the whole schema.
- **Incremental, idempotent grants & revokes**:
  - `+grant_resource_group` and `+revoke_resource_group` take numeric `--projectIds` (for analytics projects; the server validates and maps `projectId -> appId` automatically) and/or `--targetSpaceCodes` (other DataOps spaces; never the current `spaceCode` itself).
  - Grants merge incrementally without touching existing subjects on the group, and automatically re-enable a strategy if it was previously disabled (`DISABLED`) in the Web UI.
- **High-risk confirmation gate**:
  - `+remove_resource_group_tables`, `+remove_resource_group_regexes`, `+revoke_resource_group`, and `+delete_resource_group` are `high-risk-write`. Always run `--dry-run` first (executes a server semantic `PREVIEW` returning `affectedSpaces` / `affectedProjects`), confirm with the user, and pass `--yes` only after confirmation.

---

## Step 1: Discover Tables, Eligible Subjects, and Existing Resource Groups (read-only)

```bash
# List authorizable PRODUCT/IDE tables in the space
ae-cli dataops_repo +list_auth_tables --spaceCode "${spaceCode}" \
  --schemaType PRODUCT --keyword "orders"

# List eligible target spaces (targetSpaceCode) and analytics projects (projectId, appId, projectName)
ae-cli dataops_repo +list_auth_subjects --spaceCode "${spaceCode}"

# List existing BUILD_IN and CUSTOM resource groups (optionally filter by granted projectId or targetSpaceCode)
ae-cli dataops_repo +list_resource_groups --spaceCode "${spaceCode}"

# Inspect one resource group's tables/missingTables, regexes, and granted spaces/projects
ae-cli dataops_repo +get_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}"
```

---

## Step 2: Create or Update a Custom Resource Group (`IN` or `REGEX`)

```bash
# Create an explicit-table (IN) resource group in PRODUCT schema
ae-cli dataops_repo +create_resource_group --spaceCode "${spaceCode}" \
  --resourceName "finance_mart_tables" \
  --remark "Shared finance mart tables" \
  --schemaType PRODUCT \
  --tables "dws_fin_daily,ads_fin_summary"

# Incrementally add more tables to an existing IN resource group
ae-cli dataops_repo +add_resource_group_tables --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" \
  --schemaType PRODUCT \
  --tables "ads_fin_monthly"

# Preview full-string regex matches before creating or updating a REGEX resource group
ae-cli dataops_repo +preview_resource_group_rules --spaceCode "${spaceCode}" \
  --schemaType PRODUCT --regexes "ads_finance_.*"

# Create a REGEX resource group after verifying matchedTables
ae-cli dataops_repo +create_resource_group --spaceCode "${spaceCode}" \
  --resourceName "finance_ads_prefix" \
  --schemaType PRODUCT \
  --regexes "ads_finance_.*"

# Update name or remark (pass --remark "" to clear remark)
ae-cli dataops_repo +update_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --remark "Updated owner note"
```

Inspect `missingTables` in `IN` write responses—if a table appears in `missingTables` unexpectedly, verify spelling or check whether it only exists in `DEV` and still needs `dataops_datatable +publish_entity`.

---

## Step 3: Grant Resource Group Access to Spaces and/or Projects

```bash
# Grant a resource group to analytics projects (by numeric projectId) and/or other DataOps spaces
ae-cli dataops_repo +grant_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" \
  --projectIds "101,102" \
  --targetSpaceCodes "space_downstream"
```

Read back with `+get_resource_group --spaceCode "${spaceCode}" --resourceCode "${resourceCode}"` to verify `grantedProjects` and `grantedSpaces` show `status: "ACTIVE"`.

---

## Step 4: Remove Rules, Revoke Access, or Delete a Resource Group (`high-risk-write`)

```bash
# 1) Remove tables from an IN resource group: semantic preview first, then --yes after confirmation
ae-cli dataops_repo +remove_resource_group_tables --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --tables "dws_fin_daily" --dry-run
ae-cli dataops_repo +remove_resource_group_tables --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --tables "dws_fin_daily" --yes

# 2) Remove regex patterns from a REGEX resource group: semantic preview first, then --yes
ae-cli dataops_repo +remove_resource_group_regexes --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --regexes "ads_legacy_.*" --dry-run
ae-cli dataops_repo +remove_resource_group_regexes --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --regexes "ads_legacy_.*" --yes

# 3) Revoke access from specific projects/spaces: semantic preview first, then --yes
ae-cli dataops_repo +revoke_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --projectIds "102" --dry-run
ae-cli dataops_repo +revoke_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --projectIds "102" --yes

# 4) Delete a custom resource group (cascades bound strategies): semantic preview first, then --yes
ae-cli dataops_repo +delete_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --dry-run
ae-cli dataops_repo +delete_resource_group --spaceCode "${spaceCode}" \
  --resourceCode "${resourceCode}" --yes
```

---

## Command Quick Reference

| Command | Purpose | Risk | Key Flags |
|---------|---------|------|-----------|
| `ae-cli dataops_repo +list_auth_tables` | List authorizable `PRODUCT`/`IDE` tables in space | read | `--spaceCode` `[--schemaType]` `[--keyword]` `[--pageNum]` `[--pageSize]` |
| `ae-cli dataops_repo +list_auth_subjects` | List eligible target spaces and analytics projects (`projectId`) | read | `--spaceCode` `[--subjectType]` `[--keyword]` |
| `ae-cli dataops_repo +list_resource_groups` | List visible `BUILD_IN` and `CUSTOM` resource groups | read | `--spaceCode` `[--resourceType]` `[--conditionType]` `[--keyword]` `[--targetSpaceCode]` `[--projectId]` |
| `ae-cli dataops_repo +get_resource_group` | Inspect resource group rules, `missingTables`, and bound subjects | read | `--spaceCode` `--resourceCode` |
| `ae-cli dataops_repo +preview_resource_group_rules` | Preview physical tables matched by `--tables` or `--regexes` | read | `--spaceCode` `[--schemaType]` `--tables \| --regexes` |
| `ae-cli dataops_repo +create_resource_group` | Create a custom `IN` or `REGEX` resource group | write | `--spaceCode` `--resourceName` `[--remark]` `[--schemaType]` `--tables \| --regexes` |
| `ae-cli dataops_repo +update_resource_group` | Update custom resource group name and/or remark | write | `--spaceCode` `--resourceCode` `[--resourceName]` `[--remark]` |
| `ae-cli dataops_repo +add_resource_group_tables` | Incrementally add tables to a custom `IN` resource group | write | `--spaceCode` `--resourceCode` `[--schemaType]` `--tables` |
| `ae-cli dataops_repo +remove_resource_group_tables` | Remove tables from a custom `IN` resource group | high-risk-write | `--spaceCode` `--resourceCode` `[--schemaType]` `--tables` `--yes` |
| `ae-cli dataops_repo +add_resource_group_regexes` | Incrementally add full-string regex patterns to a `REGEX` group | write | `--spaceCode` `--resourceCode` `[--schemaType]` `--regexes` |
| `ae-cli dataops_repo +remove_resource_group_regexes` | Remove regex patterns from a `REGEX` resource group | high-risk-write | `--spaceCode` `--resourceCode` `[--schemaType]` `--regexes` `--yes` |
| `ae-cli dataops_repo +delete_resource_group` | Delete a custom resource group and cascade bound strategies | high-risk-write | `--spaceCode` `--resourceCode` `--yes` |
| `ae-cli dataops_repo +grant_resource_group` | Incrementally grant group read access to spaces and/or projects | write | `--spaceCode` `--resourceCode` `[--targetSpaceCodes]` `[--projectIds]` |
| `ae-cli dataops_repo +revoke_resource_group` | Revoke group read access from spaces and/or projects | high-risk-write | `--spaceCode` `--resourceCode` `[--targetSpaceCodes]` `[--projectIds]` `--yes` |

## Transport Status

Transition status: transitional

Owning module: gaia-mcp repo (data-auth)

Current transport: DataOps CLI REST

Covered repo tools: `repo_list_auth_tables`, `repo_list_auth_subjects`, `repo_list_resource_groups`, `repo_get_resource_group`, `repo_preview_resource_group_rules`, `repo_create_resource_group`, `repo_update_resource_group`, `repo_add_resource_group_tables`, `repo_remove_resource_group_tables`, `repo_add_resource_group_regexes`, `repo_remove_resource_group_regexes`, `repo_delete_resource_group`, `repo_grant_resource_group`, and `repo_revoke_resource_group`

Gateway target: TBD after DataOps data-auth Gateway schema review

Review after: 2026-12-28

Exit condition: Migrate or remove these commands after equivalent Capability Gateway actions are available.
