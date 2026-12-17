import { createWorkspaceWebTask, decideWorkspaceWebTask, statusWorkspaceWeb, extendWorkspaceWebTask, searchWorkspaceWeb, fetchWorkspaceWeb } from './web/index.js';
export { createWorkspaceWebTask, decideWorkspaceWebTask, statusWorkspaceWeb, extendWorkspaceWebTask, searchWorkspaceWeb, fetchWorkspaceWeb };
import { getPortalSchedule, setPortalSchedule, pinPortalAsset, pinPortalLink } from './portal.js';
export { getPortalSchedule, setPortalSchedule, pinPortalAsset, pinPortalLink };
import { listMetaSchemas, getMetaSchema, upsertMetaSchema } from './meta.js';
export { listMetaSchemas, getMetaSchema, upsertMetaSchema };
import { publishWorkspaceScript } from './script.js';
export { publishWorkspaceScript };
import { applyWorkspaceManifest } from './apply.js';
export { applyWorkspaceManifest };
import { listWorkspaceSecrets, setWorkspaceSecret, deleteWorkspaceSecret } from './secrets.js';
export { listWorkspaceSecrets, setWorkspaceSecret, deleteWorkspaceSecret };
import { listProposalRecords, createProposalRecord, updateProposalRecord, actOnProposal, exportConfirmedRecords } from './records.js';
export { listProposalRecords, createProposalRecord, updateProposalRecord, actOnProposal, exportConfirmedRecords };
import { validateWorkspaceView } from './view/index.js';
import type { Command } from '../../framework/types.js';
import { listWorkspaces } from './list.js';
import { getWorkspace } from './get.js';
import { currentWorkspace } from './current.js';
import { createWorkspace } from './create.js';
import { getWorkspaceReadiness } from './provision.js';
import { updateWorkspace } from './update.js';
import { deleteWorkspace } from './delete.js';
import { recoverWorkspace } from './recover.js';
import { listWorkspaceAssets } from './asset/list.js';
import { readWorkspaceAsset } from './asset/read.js';
import { uploadWorkspaceAsset } from './asset/upload.js';
import { downloadWorkspaceAsset } from './asset/download.js';
import { mkdirWorkspaceAsset } from './asset/mkdir.js';
import { moveWorkspaceAsset } from './asset/move.js';
import { deleteWorkspaceAsset } from './asset/delete.js';
import { listWorkspaceCapabilities } from './capability/list.js';
import { setWorkspaceCapabilities } from './capability/set.js';
import { listWorkspaceMembers } from './member/list.js';
import { addWorkspaceMember } from './member/add.js';
import { updateWorkspaceMember } from './member/update.js';
import { transferWorkspaceOwner } from './member/transfer-owner.js';
import { removeWorkspaceMember } from './member/remove.js';
import { listWorkspaceActivities } from './activity/list.js';
import {
  readPageEvidence, pageContextCommand, checkWorkspacePageEvidence,
  getWorkspacePageSchedule, setWorkspacePageSchedule,
  publishWorkspacePageReference, exportWorkspacePageSnapshot,
  listWorkspacePages,
  getWorkspacePage,
  createWorkspacePage,
  updateWorkspacePage,
  archiveWorkspacePage,
  workspacePageCommands,
} from './page/index.js';

import { copyWorkspace } from './migration/copy.js';
import { showWorkspaceMigration, retryWorkspaceMigration, showWorkspaceProvision, retryWorkspaceProvision } from './tasks.js';

export {
  listWorkspaces,
  getWorkspace,
  currentWorkspace,
  createWorkspace,
  showWorkspaceProvision,
  getWorkspaceReadiness,
  updateWorkspace,
  deleteWorkspace,
  recoverWorkspace,
  listWorkspaceAssets,
  readWorkspaceAsset,
  uploadWorkspaceAsset,
  downloadWorkspaceAsset,
  mkdirWorkspaceAsset,
  moveWorkspaceAsset,
  deleteWorkspaceAsset,
  listWorkspaceCapabilities,
  setWorkspaceCapabilities,
  listWorkspaceMembers,
  addWorkspaceMember,
  updateWorkspaceMember,
  transferWorkspaceOwner,
  removeWorkspaceMember,
  listWorkspaceActivities,
  readPageEvidence, pageContextCommand, checkWorkspacePageEvidence,
  getWorkspacePageSchedule, setWorkspacePageSchedule,
  publishWorkspacePageReference, exportWorkspacePageSnapshot,
  listWorkspacePages,
  getWorkspacePage,
  createWorkspacePage,
  updateWorkspacePage,
  archiveWorkspacePage,
  copyWorkspace, showWorkspaceMigration, retryWorkspaceMigration, retryWorkspaceProvision,
};

const commands: Command[] = [
  createWorkspaceWebTask, decideWorkspaceWebTask, statusWorkspaceWeb, extendWorkspaceWebTask, searchWorkspaceWeb, fetchWorkspaceWeb,
  listMetaSchemas, getMetaSchema, upsertMetaSchema,
  listWorkspaces,
  getWorkspace,
  currentWorkspace,
  createWorkspace,
  showWorkspaceProvision,
  getWorkspaceReadiness,
  updateWorkspace,
  deleteWorkspace,
  recoverWorkspace,
  applyWorkspaceManifest,
  publishWorkspaceScript,
  listWorkspaceAssets,
  readWorkspaceAsset,
  uploadWorkspaceAsset,
  downloadWorkspaceAsset,
  mkdirWorkspaceAsset,
  moveWorkspaceAsset,
  deleteWorkspaceAsset,
  listWorkspaceCapabilities,
  setWorkspaceCapabilities,
  listWorkspaceMembers,
  addWorkspaceMember,
  updateWorkspaceMember,
  transferWorkspaceOwner,
  removeWorkspaceMember,
  listWorkspaceActivities,
  getPortalSchedule, setPortalSchedule, pinPortalAsset, pinPortalLink,
  ...workspacePageCommands,
  listProposalRecords, createProposalRecord, updateProposalRecord, actOnProposal, exportConfirmedRecords,
  listWorkspaceSecrets, setWorkspaceSecret, deleteWorkspaceSecret,
  validateWorkspaceView,
  copyWorkspace, showWorkspaceMigration, retryWorkspaceMigration, retryWorkspaceProvision,
];

export default commands;

export {
  patchWorkspacePageCard,
  listWorkspacePageRevisions,
  confirmWorkspacePage,
  readWorkspacePageData,
  bindPageSource,
  unbindPageSource,
  runPageSources,
  unarchiveWorkspacePage,
  scaffoldWorkspacePage,
  cloneWorkspacePage,
} from './page/index.js';

export { validateWorkspaceView };
