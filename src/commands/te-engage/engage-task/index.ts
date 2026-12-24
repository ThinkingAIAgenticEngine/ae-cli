import type { Command } from '../../../framework/types.js';
import { channelRefStats } from './channel-ref/stats.js';
import { dataDetailQuery } from './data-detail/query.js';
import { taskEffectQuery } from './effect/query.js';
import { groupCreate } from './group/create.js';
import { groupDelete } from './group/delete.js';
import { groupList } from './group/list.js';
import { groupUpdate } from './group/update.js';
import { taskIndicatorUserExport } from './indicator-user/export.js';
import { taskIndicatorUserRun } from './indicator-user/run.js';
import { taskIndicatorUserSql } from './indicator-user/sql.js';
import { metricList } from './metric/list.js';
import { metricUpdate } from './metric/update.js';
import { operationLogQuery } from './operation-log/query.js';
import { pushRecordQuery } from './push-record/query.js';
import { raceRelease } from './race/release.js';
import { segmentListGet } from './segment-list/get.js';
import { segmentListQuery } from './segment-list/query.js';
import { segmentListRename } from './segment-list/rename.js';
import { segmentListSetVisibility } from './segment-list/set-visibility.js';
import { taskDelete } from './task/delete.js';
import { taskModifyGroup } from './task/modify-group.js';
import { taskSubmitApproval } from './task/submit-approval.js';
import { taskBuildSaveGuide } from './task/build-save-guide.js';
import { taskGet } from './task/get.js';
import { taskList } from './task/list.js';
import { taskManage } from './task/manage.js';
import { taskSave } from './task/save.js';
import { taskStats } from './task/stats.js';
import { taskTestSend } from './task/test-send.js';
import { taskUserDetailExport } from './user-detail/export.js';

const commands: Command[] = [
  taskList,
  taskGet,
  taskStats,
  taskBuildSaveGuide,
  taskSave,
  taskTestSend,
  taskManage,
  taskEffectQuery,
  dataDetailQuery,
  channelRefStats,
  groupCreate,
  groupDelete,
  groupList,
  groupUpdate,
  taskIndicatorUserSql,
  taskIndicatorUserRun,
  taskIndicatorUserExport,
  metricList,
  metricUpdate,
  operationLogQuery,
  pushRecordQuery,
  raceRelease,
  segmentListGet,
  segmentListQuery,
  segmentListRename,
  segmentListSetVisibility,
  taskDelete,
  taskModifyGroup,
  taskSubmitApproval,
  taskUserDetailExport,
];

export { channelRefStats } from './channel-ref/stats.js';
export { dataDetailQuery } from './data-detail/query.js';
export { taskEffectQuery } from './effect/query.js';
export { groupCreate } from './group/create.js';
export { groupDelete } from './group/delete.js';
export { groupList } from './group/list.js';
export { groupUpdate } from './group/update.js';
export { taskIndicatorUserExport } from './indicator-user/export.js';
export { taskIndicatorUserRun } from './indicator-user/run.js';
export { taskIndicatorUserSql } from './indicator-user/sql.js';
export { metricList } from './metric/list.js';
export { metricUpdate } from './metric/update.js';
export { operationLogQuery } from './operation-log/query.js';
export { pushRecordQuery } from './push-record/query.js';
export { raceRelease } from './race/release.js';
export { segmentListGet } from './segment-list/get.js';
export { segmentListQuery } from './segment-list/query.js';
export { segmentListRename } from './segment-list/rename.js';
export { segmentListSetVisibility } from './segment-list/set-visibility.js';
export { taskDelete } from './task/delete.js';
export { taskModifyGroup } from './task/modify-group.js';
export { taskSubmitApproval } from './task/submit-approval.js';
export { taskBuildSaveGuide } from './task/build-save-guide.js';
export { taskGet } from './task/get.js';
export { taskList } from './task/list.js';
export { taskManage } from './task/manage.js';
export { taskSave } from './task/save.js';
export { taskStats } from './task/stats.js';
export { taskTestSend } from './task/test-send.js';
export { taskUserDetailExport } from './user-detail/export.js';

export default commands;
