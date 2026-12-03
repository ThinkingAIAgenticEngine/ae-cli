import type { Command } from '../../../framework/types.js';

import { getFlowOverview } from './get-flow-overview.js';
import { listFlows } from './list-flows.js';
import { saveScheduleConfig } from './save-schedule-config.js';
import { executeFlow } from './execute-flow.js';
import { releaseFlow } from './release-flow.js';
import { previewReleaseFlow } from './preview-release-flow.js';
import { updateFlow } from './update-flow.js';
import { createFlow } from './create-flow.js';
import { getFlowParams } from './get-flow-params.js';
import { createFlowParam } from './create-flow-param.js';
import { updateFlowParam } from './update-flow-param.js';
import { deleteFlowParam } from './delete-flow-param.js';
import { addTaskRelation } from './add-task-relation.js';
import { createSqlTask } from './create-sql-task.js';
import { updateSqlTask } from './update-sql-task.js';
import { getSqlTask } from './get-sql-task.js';
import { createIntegrationTask } from './create-integration-task.js';
import { updateIntegrationTask } from './update-integration-task.js';
import { createWorkflowInstanceCheckTask } from './create-workflow-instance-check-task.js';
import { updateWorkflowInstanceCheckTask } from './update-workflow-instance-check-task.js';
import { createTaskInstanceCheckTask } from './create-task-instance-check-task.js';
import { updateTaskInstanceCheckTask } from './update-task-instance-check-task.js';
import { createPythonTask } from './create-python-task.js';
import { updatePythonTask } from './update-python-task.js';
import { getPythonTask } from './get-python-task.js';
import { listPythonVersions } from './list-python-versions.js';
import { listPythonPackageSources } from './list-python-package-sources.js';
import { listPythonDirectories } from './list-python-directories.js';
import { browsePythonDirectory } from './browse-python-directory.js';
import { listDevRunParams } from './list-dev-run-params.js';
import { runDevFlow } from './run-dev-flow.js';
import { listDevRuns } from './list-dev-runs.js';
import { getDevRun } from './get-dev-run.js';
import { stopDevRun } from './stop-dev-run.js';
import { deleteTask } from './delete-task.js';
import { listHighFrequencyReleaseFlows } from './list-high-frequency-release-flows.js';

const commands: Command[] = [
  getFlowOverview,
  listFlows,
  listHighFrequencyReleaseFlows,
  saveScheduleConfig,
  executeFlow,
  previewReleaseFlow,
  releaseFlow,
  updateFlow,
  createFlow,
  getFlowParams,
  createFlowParam,
  updateFlowParam,
  deleteFlowParam,
  updateSqlTask,
  updateIntegrationTask,
  updateWorkflowInstanceCheckTask,
  updateTaskInstanceCheckTask,
  updatePythonTask,
  addTaskRelation,
  createSqlTask,
  getSqlTask,
  createIntegrationTask,
  createWorkflowInstanceCheckTask,
  createTaskInstanceCheckTask,
  createPythonTask,
  getPythonTask,
  listPythonVersions,
  listPythonPackageSources,
  listPythonDirectories,
  browsePythonDirectory,
  listDevRunParams,
  runDevFlow,
  listDevRuns,
  getDevRun,
  stopDevRun,
  deleteTask,
];

export default commands;

export {
  getFlowParams,
  createFlowParam,
  updateFlowParam,
  deleteFlowParam,
  getSqlTask,
  createWorkflowInstanceCheckTask,
  updateWorkflowInstanceCheckTask,
  createTaskInstanceCheckTask,
  updateTaskInstanceCheckTask,
  createPythonTask,
  updatePythonTask,
  getPythonTask,
  listPythonVersions,
  listPythonPackageSources,
  listPythonDirectories,
  browsePythonDirectory,
  listDevRunParams,
  runDevFlow,
  listDevRuns,
  getDevRun,
  stopDevRun,
  deleteTask,
};
