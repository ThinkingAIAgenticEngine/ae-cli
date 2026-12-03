import type { Command } from '../../../framework/types.js';

import { listSpaces } from './list-spaces.js';
import { listAuthTables } from './list-auth-tables.js';
import { listAuthSubjects } from './list-auth-subjects.js';
import { listResourceGroups } from './list-resource-groups.js';
import { getResourceGroup } from './get-resource-group.js';
import { previewResourceGroupRules } from './preview-resource-group-rules.js';
import { createResourceGroup } from './create-resource-group.js';
import { updateResourceGroup } from './update-resource-group.js';
import { addResourceGroupTables } from './add-resource-group-tables.js';
import { removeResourceGroupTables } from './remove-resource-group-tables.js';
import { addResourceGroupRegexes } from './add-resource-group-regexes.js';
import { removeResourceGroupRegexes } from './remove-resource-group-regexes.js';
import { deleteResourceGroup } from './delete-resource-group.js';
import { grantResourceGroup } from './grant-resource-group.js';
import { revokeResourceGroup } from './revoke-resource-group.js';

const commands: Command[] = [
  listSpaces,
  listAuthTables,
  listAuthSubjects,
  listResourceGroups,
  getResourceGroup,
  previewResourceGroupRules,
  createResourceGroup,
  updateResourceGroup,
  addResourceGroupTables,
  removeResourceGroupTables,
  addResourceGroupRegexes,
  removeResourceGroupRegexes,
  deleteResourceGroup,
  grantResourceGroup,
  revokeResourceGroup,
];

export {
  listSpaces,
  listAuthTables,
  listAuthSubjects,
  listResourceGroups,
  getResourceGroup,
  previewResourceGroupRules,
  createResourceGroup,
  updateResourceGroup,
  addResourceGroupTables,
  removeResourceGroupTables,
  addResourceGroupRegexes,
  removeResourceGroupRegexes,
  deleteResourceGroup,
  grantResourceGroup,
  revokeResourceGroup,
};

export default commands;
