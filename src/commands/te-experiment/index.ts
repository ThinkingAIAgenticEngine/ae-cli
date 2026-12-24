import type { Command } from '../../framework/types.js';
import { approvalGet } from './approval/get.js';
import { approvalSubmit } from './approval/submit.js';
import { approvalApprove } from './approval/approve.js';
import { approvalReject } from './approval/reject.js';
import { approvalWithdraw } from './approval/withdraw.js';
import { approverList } from './approver/list.js';
import { approverAdd } from './approver/add.js';
import { approverDelete } from './approver/delete.js';
import { approverGetConfig } from './approver/get-config.js';
import { approverUpdateConfig } from './approver/update-config.js';
import { clientParamCreate } from './client-param/create.js';
import { clientParamDelete } from './client-param/delete.js';
import { clientParamList } from './client-param/list.js';
import { clientParamUpdate } from './client-param/update.js';
import { registerCapabilityGatewayRoute } from '../../core/capability-routing.js';
import { bucketList } from './bucket/list.js';
import { experimentBatchDelete } from './experiment/batch-delete.js';
import { experimentConflictCheck } from './experiment/conflict-check.js';
import { experimentGet } from './experiment/get.js';
import { experimentList } from './experiment/list.js';
import { experimentListArchived } from './experiment/list-archived.js';
import { experimentManage } from './experiment/manage.js';
import { experimentStartTest } from './experiment/start-test.js';
import { experimentStopTest } from './experiment/stop-test.js';
import { experimentReadyCheck } from './experiment/ready-check.js';
import { experimentSave } from './experiment/save.js';
import { experimentUpdateGroup } from './experiment/update-group.js';
import { experimentUpdateMetrics } from './experiment/update-metrics.js';
import { externalExperimentSaveSubmit } from './external-experiment/save-submit.js';
import { featureBatchDelete } from './feature/batch-delete.js';
import { featureGet } from './feature/get.js';
import { featureList } from './feature/list.js';
import { featureUpdateEnumValues } from './feature/update-enum-values.js';
import { featureUpdateFixedValue } from './feature/update-fixed-value.js';
import { featureResetFixedValue } from './feature/reset-fixed-value.js';
import { featureSave } from './feature/save.js';
import { featureUpdateStatus } from './feature/update-status.js';
import { featureVersionList } from './feature/version-list.js';
import { featureOperationLogQuery } from './feature/operation-log/query.js';
import { featureAudienceBatchDelete } from './feature-audience/batch-delete.js';
import { featureAudienceList } from './feature-audience/list.js';
import { featureAudienceSave } from './feature-audience/save.js';
import { featureWhitelistBatchDelete } from './feature-whitelist/batch-delete.js';
import { featureWhitelistList } from './feature-whitelist/list.js';
import { featureWhitelistSave } from './feature-whitelist/save.js';
import { featureWhitelistUpdateStatus } from './feature-whitelist/update-status.js';
import { metricDelete } from './metric/delete.js';
import { metricGet } from './metric/get.js';
import { metricList } from './metric/list.js';
import { metricSave } from './metric/save.js';
import { operationLogQuery } from './operation-log/query.js';
import { saveBuildGuide } from './save/build-guide.js';
import { saveValidate } from './save/validate.js';
import { reportMetricTrend } from './report/metric-trend.js';
import { reportSampleSize } from './report/sample-size.js';
import { reportSummary } from './report/summary.js';
import { trafficDomainList } from './traffic-domain/list.js';
import { trafficDomainCreate } from './traffic-domain/create.js';
import { trafficDomainUpdate } from './traffic-domain/update.js';
import { trafficDomainDelete } from './traffic-domain/delete.js';
import { trafficLayerBatchDelete } from './traffic-layer/batch-delete.js';
import { trafficLayerGet } from './traffic-layer/get.js';
import { trafficLayerList } from './traffic-layer/list.js';
import { trafficLayerSave } from './traffic-layer/save.js';

registerCapabilityGatewayRoute('experiment', { gatewayDomain: 'engage' });

const commands: Command[] = [
  approvalGet,
  approvalSubmit,
  approvalApprove,
  approvalReject,
  approvalWithdraw,
  approverList,
  approverAdd,
  approverDelete,
  approverGetConfig,
  approverUpdateConfig,
  clientParamList,
  clientParamCreate,
  clientParamUpdate,
  clientParamDelete,
  experimentSave,
  experimentList,
  experimentListArchived,
  experimentGet,
  experimentReadyCheck,
  experimentConflictCheck,
  experimentManage,
  experimentStartTest,
  experimentStopTest,
  experimentUpdateGroup,
  experimentUpdateMetrics,
  externalExperimentSaveSubmit,
  experimentBatchDelete,
  operationLogQuery,
  saveBuildGuide,
  saveValidate,
  trafficDomainList,
  trafficDomainCreate,
  trafficDomainUpdate,
  trafficDomainDelete,
  trafficLayerSave,
  trafficLayerGet,
  trafficLayerList,
  trafficLayerBatchDelete,
  reportSummary,
  reportSampleSize,
  reportMetricTrend,
  metricSave,
  metricGet,
  metricList,
  metricDelete,
  featureSave,
  featureUpdateStatus,
  featureUpdateEnumValues,
  featureUpdateFixedValue,
  featureResetFixedValue,
  featureGet,
  featureList,
  featureVersionList,
  featureOperationLogQuery,
  featureBatchDelete,
  featureWhitelistList,
  featureWhitelistSave,
  featureWhitelistUpdateStatus,
  featureWhitelistBatchDelete,
  featureAudienceList,
  featureAudienceSave,
  featureAudienceBatchDelete,
  bucketList,
];

export {
  approvalGet,
  approvalSubmit,
  approvalApprove,
  approvalReject,
  approvalWithdraw,
  approverList,
  approverAdd,
  approverDelete,
  approverGetConfig,
  approverUpdateConfig,
  clientParamList,
  clientParamCreate,
  clientParamUpdate,
  clientParamDelete,
  bucketList,
  experimentBatchDelete,
  experimentConflictCheck,
  experimentGet,
  experimentList,
  experimentListArchived,
  experimentManage,
  experimentStartTest,
  experimentStopTest,
  experimentReadyCheck,
  experimentSave,
  experimentUpdateGroup,
  experimentUpdateMetrics,
  externalExperimentSaveSubmit,
  featureAudienceBatchDelete,
  featureAudienceList,
  featureAudienceSave,
  featureBatchDelete,
  featureWhitelistBatchDelete,
  featureWhitelistList,
  featureWhitelistSave,
  featureWhitelistUpdateStatus,
  featureGet,
  featureList,
  featureSave,
  featureUpdateStatus,
  featureUpdateEnumValues,
  featureUpdateFixedValue,
  featureResetFixedValue,
  featureVersionList,
  featureOperationLogQuery,
  metricDelete,
  metricGet,
  metricList,
  metricSave,
  operationLogQuery,
  reportMetricTrend,
  reportSampleSize,
  reportSummary,
  saveBuildGuide,
  saveValidate,
  trafficDomainList,
  trafficDomainCreate,
  trafficDomainUpdate,
  trafficDomainDelete,
  trafficLayerBatchDelete,
  trafficLayerGet,
  trafficLayerList,
  trafficLayerSave,
};

export default commands;
