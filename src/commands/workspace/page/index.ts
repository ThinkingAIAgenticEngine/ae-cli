import { pageContextCommand } from './context.js';
import { checkWorkspacePageEvidence } from './legacy.js';
import { readPageEvidence } from './query-evidence.js';
import { readWorkspacePageData } from './data.js';
import { bindPageSource, unbindPageSource, runPageSources } from './datasources.js';
import { publishWorkspacePageReference, exportWorkspacePageSnapshot } from './publication.js';
import type { Command } from '../../../framework/types.js';
import { getWorkspacePageSchedule, setWorkspacePageSchedule } from './schedule.js';
export { getWorkspacePageSchedule, setWorkspacePageSchedule };
import {
  listWorkspacePages,
  getWorkspacePage,
  createWorkspacePage,
  updateWorkspacePage,
  archiveWorkspacePage,
} from './legacy.js';
import { patchWorkspacePageCard } from './patch-card.js';
import { listWorkspacePageRevisions } from './revisions.js';
import { confirmWorkspacePage } from './confirm.js';
import { unarchiveWorkspacePage } from './unarchive.js';
import { scaffoldWorkspacePage } from './scaffold.js';
import { cloneWorkspacePage } from './clone.js';
export {
  readPageEvidence, checkWorkspacePageEvidence, pageContextCommand,
  publishWorkspacePageReference,
  exportWorkspacePageSnapshot,
  listWorkspacePages,
  getWorkspacePage,
  createWorkspacePage,
  updateWorkspacePage,
  archiveWorkspacePage,
  patchWorkspacePageCard,
  listWorkspacePageRevisions,
  confirmWorkspacePage, bindPageSource, unbindPageSource, runPageSources,
  unarchiveWorkspacePage, readWorkspacePageData,
  scaffoldWorkspacePage,
  cloneWorkspacePage,
};
export const workspacePageCommands: Command[] = [
  readPageEvidence, checkWorkspacePageEvidence, pageContextCommand,
  getWorkspacePageSchedule, setWorkspacePageSchedule,
  publishWorkspacePageReference,
  exportWorkspacePageSnapshot,
  listWorkspacePages,
  getWorkspacePage,
  createWorkspacePage,
  updateWorkspacePage,
  archiveWorkspacePage,
  patchWorkspacePageCard,
  listWorkspacePageRevisions,
  confirmWorkspacePage, bindPageSource, unbindPageSource, runPageSources,
  unarchiveWorkspacePage, readWorkspacePageData,
  scaffoldWorkspacePage,
  cloneWorkspacePage,
];
