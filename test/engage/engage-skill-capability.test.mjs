import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

const ROOT = process.cwd();
const skill = readFileSync(path.join(ROOT, 'skills/ae-engage/SKILL.md'), 'utf8');
const touchLimitsRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/channel_touch_limits_list.md'),
  'utf8',
);
const versionListRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/version-list.md'),
  'utf8',
);
const flowUpdateRemarkRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/flow-update-remark.md'),
  'utf8',
);
const operationLogRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/operation-log-query.md'),
  'utf8',
);
const pushRecordQueryRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/push-record-query.md'),
  'utf8',
);
const taskSubmitApprovalRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/task-submit-approval.md'),
  'utf8',
);
const saveFlowRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/save-flow.md'),
  'utf8',
);
assert.match(saveFlowRef, /Prefer `realtime=1`/);
assert.match(saveFlowRef, /Use `realtime=0` for scheduled snapshots/);
assert.match(saveFlowRef, /Preserve existing modes and refresh settings/);
assert.match(saveFlowRef, /Never switch modes to bypass a count limit/);
assert.match(saveFlowRef, /use `estimateAudiences: true` on preview/);
for (const nodeType of ['event_trigger', 'feature_judge', 'feature_split_flow']) {
  const template = saveFlowRef.split('#### `' + nodeType + '`')[1]?.split('\n#### ')[0];
  assert.match(template, /"realtime": 1/, nodeType);
}
const flowDetailRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/flow-detail.md'),
  'utf8',
);
const flowListRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/flow-list.md'),
  'utf8',
);
const channelListRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/channel-list.md'),
  'utf8',
);
const smsRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/infobip-sms.md'), 'utf8');
const channelDetailRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/channel-detail.md'),
  'utf8',
);
const channelUpdateConfigRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/channel-update-config.md'),
  'utf8',
);
const channelTestSendRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/channel-test-send.md'),
  'utf8',
);
const saveTaskRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/save-task.md'),
  'utf8',
);
const buildTaskSaveGuideRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/build-task-save-guide.md'),
  'utf8',
);
const inAppRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/in-app-message.md'), 'utf8');
const inAppExample = inAppRef.split('## Save a client-triggered task')[1].split('```js\n')[1].split('```')[0];
const message = JSON.parse(inAppRef.split('```json\n')[1].split('```')[0]);
message.data.image = { url: 'https://example.com/old.png', alt: 'Banner', action: { type: 'DISMISS' } };
const item = { key: 'inAppMessage', type: 'STRING', required: 1, value: JSON.stringify(message) };
const schema = { is_in_app_channel: true, example_content: JSON.stringify([item]) };
const guide = { data: { result: { field_rules: { channel_content_schema: schema } } } };
const imageUrl = 'https://example.com/new.png';
const content = runInNewContext(inAppExample + '\ncontent', { guide, imageUrl });
message.data.image.url = imageUrl;
assert.deepEqual(JSON.parse(content), [{ ...item, value: JSON.stringify(message) }]);
assert.match(skill, /references\/in-app-message\.md#save-a-client-triggered-task/);
assert.match(inAppRef, /triggerType=3.*triggerType=5/);
const experimentSkill = readFileSync(path.join(ROOT, 'skills/ae-experiment/SKILL.md'), 'utf8');
const addChannelRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/add-channel.md'),
  'utf8',
);
const activityTaskRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/activity-task.md'),
  'utf8',
);
const activityTopicRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/activity-topic.md'),
  'utf8',
);
const activityApprovalRef = readFileSync(
  path.join(ROOT, 'skills/ae-engage/references/activity-approval.md'),
  'utf8',
);

const touchLimitsCommand =
  'ae-cli engage-setting channel-touch-limits list --project-id <project_id>';
const versionListCommand =
  'ae-cli engage-flow version list --project-id <project-id> --flow-id <flow-id>';
const flowUpdateRemarkCommand =
  'ae-cli engage-flow flow update-remark --project-id <project-id> --flow-uuid <flow-uuid> --flow-version-desc <remark>';

assert.match(channelTestSendRef, /1\. \*\*Use the default test URL\.\*\*[\s\S]*?2\. \*\*Use the URL configured for the project[^*]*\*\*[\s\S]*?3\. \*\*Enter a custom test URL\.\*\*/);
assert.match(channelTestSendRef, /https:\/\/www\.example\.com/);
assert.match(channelTestSendRef, /may update that user's subscription status/);
assert.match(channelTestSendRef, /copy the test `--content-list` and replace only the `href`/);
assert.match(channelTestSendRef, /Keep `\{\{unsubscribe_url\}\}` in the original task and canvas templates/);
assert.match(channelTestSendRef, /EMAIL_CHANNEL_TEST_MOCK_UNSUPPORTED/);
assert.match(buildTaskSaveGuideRef, /engage-setting channel get[\s\S]*Parse `data\.item\.config` as JSON[\s\S]*`paramsList`/);
assert.match(buildTaskSaveGuideRef, /frequencyLimitsDefault`[\s\S]*without a frequency cap\.[\s\S]*before previewing or saving/);
assert.match(skill, /4\. If the user requests a frequency cap, set `controlConfig\.frequencyLimits`[\s\S]*?6\. `ae-cli engage-task task save/);
assert.match(saveTaskRef, /"ruleType": "TASK", "maxTimes": 1/);
assert.match(saveTaskRef, /meta\.task_saved[\s\S]*data\.result\.errors/);
assert.ok(skill.includes('references/save-task.md#preflight-and-recovery'));
// Copying a preflight example must never run a write, even if the shell continues on error.
const taskExamples = [...skill.matchAll(/```bash\n([\s\S]*?)```/g)]
  .map(([, block]) => block.split('\n').filter(line => line.startsWith('ae-cli ')));
const saveExample = 'ae-cli engage-task task save --project-id 1 --req "$TASK_REQ"';
for (const command of [saveExample + ' --validate', saveExample]) {
  assert.deepEqual(taskExamples.filter(lines => lines.includes(command)), [[command]]);
}
assert.match(skill, /data\.valid=true[\s\S]*preview-only[\s\S]*authorized/);
assert.match(saveTaskRef, /Email and client[\s\S]*controlGroupSkipPush=true[\s\S]*contentList/);
assert.ok(buildTaskSaveGuideRef.includes('save-task.md#preflight-and-recovery'));
assert.match(buildTaskSaveGuideRef, /targetClusterType=2` with `clusterKey`[\s\S]*targetClusterType=1` with `definitionRequest`/);
assert.match(buildTaskSaveGuideRef, /Never add a separate `config` item/);
assert.match(saveTaskRef, /Never copy `config\.value` into `body\.config`/);
const recovery = saveTaskRef.split('### Preflight and recovery')[1]?.split('## 2.')[0];
assert.match(recovery, /TASK_LEGACY_QP_FORBIDDEN[\s\S]*targetConfig\.qp[\s\S]*Never drop a filter/);
assert.match(saveTaskRef, /expGroupType=1[\s\S]*enableExp=true[\s\S]*controlGroupSkipPush=true/);
assert.match(saveTaskRef, /content: null[\s\S]*key\/type\/value/);
assert.ok(skill.includes('references/save-task.md#content-replacement-and-validation'));
assert.match(saveTaskRef, /omit `channelConfig\.groupContentList` to inherit[\s\S]*null list as omitted[\s\S]*replaces the entire list/);
assert.match(saveTaskRef, /every submitted group[\s\S]*Each language[\s\S]*JSON array/);
assert.match(saveTaskRef, /INVALID_CLIENT_CONTENT_JSON[\s\S]*Do not wrap[\s\S]*rewrite `inAppMessage\.value`[\s\S]*in-app-message\.md/);
assert.match(recovery, /Correct your own generated parameters automatically only when[\s\S]*Recheck the corrected request/);
assert.match(recovery, /same error recurs,[\s\S]*stop[\s\S]*preview-only request, stop after preflight/);
assert.match(recovery, /several clusters match[\s\S]*ask the user[\s\S]*Do not\s+switch channels, audiences, triggers, dates or message content/);
assert.match(recovery, /meta\.task_saved=false[\s\S]*data\.result\.valid=false[\s\S]*stop writing/);
assert.match(recovery, /Older versions may omit[\s\S]*task get[\s\S]*Do not save again/);
assert.match(recovery, /timeout[\s\S]*do not repeat the write[\s\S]*matching name alone is insufficient/);
assert.match(recovery, /by attempt[\s\S]*local reproduction[\s\S]*generic error does not establish/);
assert.match(activityTaskRef, /`groupId: 0`/);
for (const routingSkill of [skill, experimentSkill]) {
  assert.match(routingSkill, /engage-task task save.*expConfig/);
  assert.match(routingSkill, /ab_split_flow/);
  assert.match(routingSkill, /Atlas/);
  assert.match(routingSkill, /ask [^\n]* before/);
}

assert.match(skill, /engage-setting\.channel-touch-limits\.list/);
assert.match(skill, /references\/channel_touch_limits_list\.md/);
assert.match(skill, /references\/operation-log-query\.md/);
assert.match(skill, /references\/version-list\.md/);
assert.match(skill, /references\/flow-update-remark\.md/);
assert.match(skill, /references\/segment-list-query\.md/);
assert.match(skill, /references\/group-list\.md/);
assert.match(skill, /references\/task-delete\.md/);
assert.ok(skill.includes(touchLimitsCommand));
assert.ok(skill.includes('ae-cli engage-flow version list'));
assert.ok(skill.includes('ae-cli engage-flow flow update-remark'));
assert.ok(skill.includes('ae-cli engage-flow operation-log query'));
assert.ok(skill.includes('ae-cli engage-task segment-list query'));
assert.ok(skill.includes('ae-cli engage-task group list'));
assert.doesNotMatch(skill, /ae-cli engage-flow test run/);
assert.ok(skill.includes('ae-cli engage-task task submit-approval'));
assert.ok(skill.includes('ae-cli engage-activity approval submit'));
assert.doesNotMatch(skill, /references\/test-run\.md/);
assert.match(skill, /references\/task-submit-approval\.md/);
assert.match(taskSubmitApprovalRef, /REQUEST_TASK_ID_NOT_ALLOWED/);
assert.match(taskSubmitApprovalRef, /Never put `taskId` or `task_id` inside `--request`/);
assert.doesNotMatch(skill, /ae-cli capability/);
assert.doesNotMatch(skill, /Temporarily disabled engage-task commands/);

assert.match(touchLimitsRef, /^# engage-setting channel-touch-limits list$/m);
assert.match(
  touchLimitsRef,
  /Capability id: `engage-setting\.channel-touch-limits\.list` · Domain: `engage`/,
);
assert.ok(touchLimitsRef.includes(touchLimitsCommand));
assert.ok(touchLimitsRef.includes(`${touchLimitsCommand} --dry-run`));
assert.match(touchLimitsRef, /`--project-id` \/ `-p`/);
assert.doesNotMatch(touchLimitsRef, /ae-cli capability|--input/);
assert.doesNotMatch(touchLimitsRef, /## Request Body|```json/);

assert.match(versionListRef, /^# engage-flow version list$/m);
assert.ok(versionListRef.includes(versionListCommand));
assert.match(versionListRef, /`--project-id`/);
assert.match(versionListRef, /`--flow-id`/);

assert.match(flowUpdateRemarkRef, /^# engage-flow flow update-remark$/m);
assert.match(
  flowUpdateRemarkRef,
  /Capability id: `engage-flow\.version\.update-remark` · Domain: `engage`/,
);
assert.ok(flowUpdateRemarkRef.includes(flowUpdateRemarkCommand));
assert.match(flowUpdateRemarkRef, /`--project-id`/);
assert.match(flowUpdateRemarkRef, /`--flow-uuid`/);
assert.match(flowUpdateRemarkRef, /`--flow-version-desc`/);

assert.match(operationLogRef, /engage-flow operation-log query/);
assert.match(pushRecordQueryRef, /`scheduled` \| `actual_trigger_num` \| `trigger_num`/);
assert.match(pushRecordQueryRef, /`triggered` \| `actual_push_num` \| `push_success_num`/);
assert.match(pushRecordQueryRef, /`3` \| `Sent`/);
assert.match(pushRecordQueryRef, /Top-level user-time-zone task instances use a separate status enum/);
assert.match(pushRecordQueryRef, /`0` \| `Sending`/);
assert.match(pushRecordQueryRef, /never returns an internal[\s\S]*`hermes\.\*` localization key/);

// Migrated Capability boundaries keep outer input/output snake_case and nested DTO input camelCase.
assert.match(skill, /outer Capability input and all Capability response keys use snake_case/);
assert.match(skill, /Nested business DTOs passed through `--req` or `--payload` keep their documented native camelCase fields/);
assert.match(skill, /data\.result\.result\.flow_uuid/);
assert.match(saveFlowRef, /data\.result\.draft_version/);
assert.match(saveFlowRef, /data\.flow\.node_list/);
assert.match(saveFlowRef, /parse `data\.item\.config` as a JSON string, and use its `paramsList`/);
assert.match(saveFlowRef, /channel_status = 2/);
assert.doesNotMatch(saveFlowRef, /data\.config\.paramsList|channel_status\s*=\s*0|channelStatus\s*=\s*2/);
assert.match(flowDetailRef, /data\.flow\.node_list\[\]\.type/);
assert.match(flowDetailRef, /data\.flow\.mapping_status/);
assert.doesNotMatch(flowDetailRef, /### `(?:mappingStatus|nodeList|channelStatus)`/);
assert.match(flowListRef, /data\.items\[\]\.flow_id/);
assert.match(channelListRef, /data\.items\[\]\.channel_status/);
const channelSelectionLink = 'channel-list.md#select-a-channel-for-a-task-or-flow';
assert.ok(skill.includes(`references/${channelSelectionLink}`));
assert.ok(saveTaskRef.includes(channelSelectionLink));
assert.ok(saveFlowRef.includes(channelSelectionLink));
assert.match(channelListRef, /^## Select a channel for a task or flow$/m);
assert.match(channelListRef, /without provider or\s+status filters/);
assert.match(channelListRef, /If the lookup fails, explain the actual error/);
assert.match(channelListRef, /Only save a draft if the user requested one/);
assert.match(channelDetailRef, /data\.item\.channel_status/);
assert.match(channelDetailRef, /Parse `data\.item\.config` as a JSON string.*`paramsList`/);
assert.doesNotMatch(channelDetailRef, /### `channelStatus`/);
assert.match(skill, /references\/add-channel\.md#c-aws-ses-email-channel/);
assert.match(skill, /Missing or unverified AWS SES authorization.*wait for them to open it/);
assert.match(skill, /references\/infobip-sms\.md#when-infobip-authorization-is-needed/);
assert.match(smsRef, /INFOBIP_AUTHORIZATION_REQUIRED.*empty `data\.items`.*clickable link/s);
assert.ok(smsRef.includes('<AE_HOST>/#/hermes/setting/taskSet?currentProjectId=<project_id>&tab=sms'));
assert.match(smsRef, /Never ask the user for an API key or authorization ID/);
const smsSelectionLink = 'infobip-sms.md#choose-a-channel-and-answer-the-user';
const savedSmsTestLink = 'infobip-sms.md#test-saved-sms-content';
assert.ok(skill.includes(`references/${smsSelectionLink}`));
assert.ok(skill.includes(`references/${savedSmsTestLink}`));
assert.match(skill, /Never reject SMS based on `market=KR` alone/);
for (const ref of [
  channelListRef, channelDetailRef, channelUpdateConfigRef, channelTestSendRef, saveTaskRef, saveFlowRef,
]) {
  assert.ok(ref.includes(`(${smsSelectionLink})`), ref.split('\n')[0]);
}
assert.match(smsRef, /^## Choose a channel and answer the user$/m);
for (const ref of [channelListRef, saveTaskRef, saveFlowRef, buildTaskSaveGuideRef]) {
  assert.match(ref, /For SMS edits, keep the .*channel .*unless the user requests a change/, ref.split('\n')[0]);
}
const savedSmsTest = smsRef.split('## Test saved SMS content')[1]?.split('\n## ')[0];
assert.match(savedSmsTest, /with the saved channel/);
assert.match(savedSmsTest, /Do not list channels, ask the user to choose a sender or switch to a channel test/);
assert.match(savedSmsTest, /unavailable or the recipient is incompatible.*stop/);
assert.ok(addChannelRef.includes('infobip-sms.md#choose-an-authorization-and-phone-property'));
assert.match(addChannelRef, /Do not ask for a recipient number or title during setup/);
assert.match(smsRef, /Channel creation needs neither a recipient number nor a title/);
assert.match(smsRef, /`messageType=SMS`.*international.*\+12025550100.*even with `market=KR`.*provider coverage/);
assert.match(smsRef, /`messageType=LMS`.*\+82.*`title`.*non-Korean.*offer SMS.*Ask before switching/);
assert.match(smsRef, /`channel_status=1`.*Reuse the only enabled match.*recall.*marketing/);
assert.match(smsRef, /`channel_status=2`.*offer to enable.*Wait for authorization/);
assert.match(smsRef, /check \[channel get\].*explain what is missing/s);
assert.match(smsRef, /choose by\s+sender name or channel name/);
assert.match(smsRef, /no SMS channel.*SMS settings URL.*Check authorization separately/s);
assert.match(smsRef, /internal fields\s+.*out of routine replies/);
assert.match(smsRef, /Only explain `market` when asked.*backward compatibility/s);
assert.match(smsRef, /Preserve the server's error\s+code and message.*Older servers may enforce `market`/);
assert.match(smsRef, /push_succeeded=false.*sends nothing/);
assert.match(smsRef, /Only send a real test when explicitly requested.*does not confirm delivery/);
assert.match(skill, /Create an AWS SES email channel.*required.*emailType.*MARKETING.*TRANSACTIONAL/);
assert.match(skill, /Test an AWS SES email channel.*plain-text connection test.*marketing or transactional/);
assert.match(channelListRef, /--provider-list '\["aws_ses_email"\]'/);
assert.match(channelDetailRef, /`7`: `EMAIL`/);
assert.match(channelUpdateConfigRef, /For a name-only edit, omit `--config`/);
assert.match(channelUpdateConfigRef, /--enable-touch-event "\$CURRENT_ENABLE_TOUCH_EVENT" --validate/);
assert.match(channelTestSendRef, /"key":"subject","type":"STRING"/);
assert.match(channelTestSendRef, /"key":"body","type":"TEXT"/);
assert.match(channelTestSendRef, /For marketing and transactional channel connection tests/);
assert.match(channelTestSendRef, /`body_link_required`.*Channel Settings > Send Test/);
const channelTestExample = channelTestSendRef.match(/--content-list '(\[.*This is a channel connection test.*\])'/);
assert.ok(channelTestExample, 'Missing AWS SES plain-text test-send example');
const channelTestBody = JSON.parse(channelTestExample[1]).find(entry => entry.key === 'body');
assert.equal(channelTestBody.config, undefined);
assert.equal(channelTestBody.value, 'This is a channel connection test.');
assert.match(saveTaskRef, /data\.result\.operation_mode/);
assert.match(saveTaskRef, /build-task-save-guide\.md#email-content-fallback/);
assert.match(buildTaskSaveGuideRef, /use `paramsList` in that config\s+to verify the `subject` \(`STRING`\) and `body` \(`TEXT`\) definitions/i);
const marketingFooterLink = 'save-task.md#marketing-unsubscribe-footer';
assert.ok(skill.includes(`references/${marketingFooterLink}`));
assert.ok(buildTaskSaveGuideRef.includes(marketingFooterLink));
assert.ok(saveFlowRef.split('#### `email_push`')[1]?.split('\n#### ')[0].includes(marketingFooterLink));
const marketingFooterGuide = saveTaskRef.split('##### Marketing unsubscribe footer')[1]?.split('\n### ')[0];
assert.ok(marketingFooterGuide, 'Missing marketing unsubscribe footer guide');
assert.match(marketingFooterGuide, /href="\{\{unsubscribe_url\}\}"/);
assert.ok(skill.includes('references/marketing-email.md'));
assert.ok(marketingFooterGuide.includes('(marketing-email.md)'));
assert.ok(buildTaskSaveGuideRef.includes('(marketing-email.md)'));
assert.ok(saveFlowRef.split('#### `email_push`')[1]?.split('\n#### ')[0].includes('(marketing-email.md)'));
const marketingAudienceLink = 'save-task.md#marketing-email-draft-audience';
assert.ok(skill.includes(`references/${marketingAudienceLink}`));
assert.ok(channelListRef.includes(marketingAudienceLink));
assert.ok(saveFlowRef.includes(marketingAudienceLink));
assert.ok(buildTaskSaveGuideRef.includes(marketingAudienceLink));
const marketingAudienceGuide = saveTaskRef.split('##### Marketing email draft audience')[1]?.split('\n### ')[0];
assert.match(marketingAudienceGuide ?? '', /Save the requested task or Flow draft[\s\S]*even if the project has no separate marketing opt-in field, value, or segment/);
assert.match(marketingAudienceGuide, /only when the user requests an opt-in audience filter/);
assert.match(marketingAudienceGuide, /Hermes filters recipients with an applicable unsubscribe record at marketing email delivery/);
assert.match(saveTaskRef, /Hermes assigns the outer `--project-id` to `req\.projectId`/);
assert.match(saveTaskRef, /`aggregation`: `count`, `sum`, or `distinct_count`/);
assert.match(saveTaskRef, /`operator`: `gt`, `gte`, or `eq`/);
assert.match(saveTaskRef, /"type": "object_group"/);
assert.match(saveTaskRef, /`any_satisfy`, `none_satisfy`, and `all_satisfy`/);
assert.match(saveTaskRef, /experiment main-goal event filters must not use[\s\S]*`datetime`/);
assert.match(saveTaskRef, /`touch_cycle_num` and[\s\S]*`touch_cycle_num_unit`/);
assert.match(saveTaskRef, /Verified A\/B Task Template/);
assert.match(saveTaskRef, /group tuple[\s\S]*must be identical/);
assert.match(skill, /expConfig\.expEntityId="#client_user_id"[\s\S]*task get` again before submitting/);
assert.match(buildTaskSaveGuideRef, /req_template\.exp_config\.exp_entity_id[\s\S]*draft\.taskId/);
assert.match(taskSubmitApprovalRef, /task get`[\s\S]*exp_config\.exp_entity_id[\s\S]*Stop before submission/);
assert.match(saveTaskRef, /#account_id[\s\S]*valid account ID[\s\S]*80 characters/);
assert.match(saveTaskRef, /exp_config\.percentage_in_layer[\s\S]*stop before approval/);
const clientExample = JSON.parse(saveTaskRef.split('#### Client A/B draft example')[1].split('```json')[1].split('```')[0]);
assert.equal(clientExample.channelConfig.channelType, 3);
assert.equal(clientExample.expConfig.enableExp, true);
assert.equal(clientExample.expConfig.expEntityId, '#client_user_id');
assert.equal(clientExample.expConfig.percentageInLayer, 100);
assert.deepEqual(clientExample.expConfig.expGroupList.map(group => group.percentageInExperiment), [50, 50]);
assert.deepEqual(clientExample.channelConfig.groupContentList.map(({ contentList, ...tuple }) => {
  assert.ok(JSON.parse(contentList[0].content)[0].value);
  return tuple;
}), clientExample.expConfig.expGroupList);
assert.match(buildTaskSaveGuideRef, /filterPropertySelectTypes/);
assert.match(buildTaskSaveGuideRef, /`datetime` is excluded/);
assert.match(buildTaskSaveGuideRef, /`requiredMainGoalFields` and[\s\S]*`touchCycleRule`/);
assert.match(buildTaskSaveGuideRef, /`exp_config\.exp_group_list` and `group_content_list`/);
assert.match(saveTaskRef, /Trigger envelope matrix/);
assert.match(saveTaskRef, /`eventTriggerType=2`[\s\S]*`eventDefinition`/);
assert.match(saveTaskRef, /Always omit it from Capability requests/);
assert.match(skill, /pass[\s\S]*`eventTriggerType` to `build-save-guide`/);
assert.match(skill, /ordered events use sequence-step envelopes/);
assert.match(skill, /experiment main-goal event[\s\S]*`select_type` is `datetime`/);
assert.match(skill, /`clientConfig\.clientQp` is server-authored and must be omitted/);
assert.match(skill, /Never send `targetClusterQp`/);
assert.match(skill, /Each audience `event` and `behavior_sequence` must include[\s\S]*`time_range`/);
assert.match(saveFlowRef, /Never send `targetClusterQp`/);
assert.match(saveFlowRef, /Every `event` and[\s\S]*`behavior_sequence`[\s\S]*`time_range`/);
assert.match(
  buildTaskSaveGuideRef,
  /Every custom-audience `event` and `behavior_sequence` requires its own `time_range`/,
);
assert.match(addChannelRef, /created channel is under `data\.item`/);
assert.match(addChannelRef, /Hermes Capability handler/);
assert.doesNotMatch(addChannelRef, /projectId is injected into `req` by the CLI/);
assert.match(addChannelRef, /<AE_HOST>\/#\/hermes\/setting\/taskSet\?currentProjectId=<project_id>/);
assert.match(addChannelRef, /Apply this handoff in terminal and desktop agents, including agents with browser tools/);
assert.match(addChannelRef, /the user enters AWS credentials only in the AE web authorization form/);
assert.match(addChannelRef, /resolve that name with the lookup below before creating/);
assert.match(addChannelRef, /capability run engage-setting\.email_authorization\.list --input/);
assert.match(addChannelRef, /`provider_code`.*`region` and `remark`/);
assert.match(addChannelRef, /ae-cli analysis-meta property list.*--scope user/);
assert.match(addChannelRef, /`ae-cli interaction` is unavailable.*native question or selection tool/);
assert.match(addChannelRef, /`req\.config\.appAuthId` before serializing `req\.config`/);
assert.match(addChannelRef, /`emailType`.*Required\..*`MARKETING`.*`TRANSACTIONAL`/);
const emailCreateExample = addChannelRef.match(/--validate \\\n\s+--req '(\{"channelType":7[^']+\})'/);
assert.ok(emailCreateExample, 'Missing AWS SES email create validation example');
const emailCreateRequest = JSON.parse(emailCreateExample[1]);
assert.equal(emailCreateRequest.channelSubBizType, 'aws_ses_email');
assert.deepEqual(JSON.parse(emailCreateRequest.config), {
  schemaVersion: 1,
  providerCode: 'AWS_SES',
  appAuthId: 'EXAMPLE_AUTH_ID',
  fromAddress: 'sender@example.com',
  emailType: 'TRANSACTIONAL',
});

// ---- engage-setting capabilities: skill reference docs linked in SKILL.md ----
const expectedSettingReferenceLinks = [
  'references/channel_touch_limits_list.md',
  'references/channel-touch-limits-batch-update.md',
  'references/channel-touch-limits-toggle.md',
  'references/channel-touch-limits-save.md',
  'references/channel-update-config.md',
  'references/channel-test-send.md',
  'references/client-channel-test.md',
  'references/channel-list.md',
  'references/channel-detail.md',
  'references/add-channel.md',
  'references/update-channel-status.md',
  'references/delete-channel.md',
  'references/approval-approver-delete.md',
  'references/add-approver.md',
  'references/approver-list.md',
  'references/whitelist-list.md',
  'references/cancel-query-by-request-id.md',
  'references/cancel-query-run.md',
  'references/whitelist.md',
  'references/push-language.md',
  'references/client-param.md',
  'references/config-table.md',
  'references/preset-event.md',
  'references/common-metric.md',
];
for (const link of expectedSettingReferenceLinks) {
  assert.match(skill, new RegExp(link.replace(/\./g, '\\.')),
    `SKILL.md missing reference link: ${link}`);
}
const expectedSettingCapabilityIds = [
  'engage-setting\\.channel\\.update-config',
  'engage-setting\\.channel\\.test-send',
  'engage-setting\\.client_channel_test\\.\\{start,status,end\\}',
  'engage-setting\\.channel\\.list',
  'engage-setting\\.channel\\.get',
  'engage-setting\\.channel\\.create',
  'engage-setting\\.channel\\.update-status',
  'engage-setting\\.channel\\.delete',
  'engage-setting\\.channel-touch-limits\\.list',
  'engage-setting\\.channel-touch-limits\\.batch-update',
  'engage-setting\\.channel-touch-limits\\.toggle',
  'engage-setting\\.channel-touch-limits\\.save',
  'engage-setting\\.approval-approver\\.delete',
  'engage-setting\\.approval-approver\\.\\{add,list\\}',
  'engage-setting\\.whitelist\\.\\{list,add,update,delete,verify\\}',
  'engage-setting\\.query\\.cancel',
  'engage-query\\.query\\.cancel',
  'engage-setting\\.push-language\\.\\{get,set\\}',
  'engage-setting\\.client-param\\.\\{create,update,delete,list\\}',
  'engage-setting\\.config-table\\.\\{upload,save,list,query-data,update-data,delete\\}',
  'engage-setting\\.preset-event\\.\\{list,update\\}',
  'engage-setting\\.common-metric\\.\\{list,get,create,update,delete\\}',
];
for (const idPattern of expectedSettingCapabilityIds) {
  assert.match(skill, new RegExp(idPattern),
    `SKILL.md missing capability id: ${idPattern}`);
}
// Every new command must appear as a "<resource> <action>" token in the command-groups line.
const expectedSettingCommandTokens = [
  'channel update-config', 'channel test-send', 'client-channel-test start',
  'client-channel-test status', 'client-channel-test end', 'channel list', 'channel get',
  'channel create', 'channel update-status', 'channel delete',
  'channel-touch-limits list', 'channel-touch-limits batch-update',
  'channel-touch-limits toggle', 'channel-touch-limits save',
  'approval-approver add', 'approval-approver list', 'approval-approver delete',
  'whitelist list', 'whitelist add', 'whitelist update', 'whitelist delete', 'whitelist verify',
  'push-language get', 'push-language set',
  'client-param create', 'client-param update', 'client-param delete', 'client-param list',
  'config-table upload', 'config-table save', 'config-table list',
  'config-table query-data', 'config-table update-data', 'config-table delete',
  'preset-event list', 'preset-event update',
  'common-metric list', 'common-metric get',
  'common-metric create', 'common-metric update', 'common-metric delete',
];
for (const token of expectedSettingCommandTokens) {
  assert.ok(skill.includes(token),
    `SKILL.md missing command token: ${token}`);
}
// A sample of the new reference docs must exist and declare the capability id header.
const whitelistRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/whitelist.md'), 'utf8');
assert.match(whitelistRef, /engage-setting\.whitelist\.\{add,update,delete,verify\}/);
const configTableRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/config-table.md'), 'utf8');
assert.match(configTableRef, /engage-setting\.config-table\.\{upload,save,list,query-data,update-data,delete\}/);
const commonMetricRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/common-metric.md'), 'utf8');
assert.match(commonMetricRef, /engage-setting\.common-metric\.\{list,get,create,update,delete\}/);
assert.match(commonMetricRef, /analysis-meta event list/);
assert.match(commonMetricRef, /Rolling windows use `minute`, `hour`, or `day`/);
assert.match(commonMetricRef, /Natural windows use `day`, `week`, or `month`/);
assert.match(commonMetricRef, /`time_cycle_def`/);
assert.match(commonMetricRef, /`start_time` \/ `start_day`/);
assert.match(commonMetricRef, /omitting `--time-cycle-def` preserves the stored definition/);
assert.match(commonMetricRef, /--time-cycle-def null/);
assert.match(commonMetricRef, /opsEditSetting/);
assert.match(commonMetricRef, /`array_row`/);
assert.match(commonMetricRef, /`object_group`/);

// ---- 42 engage-scene L2 + 3 L3 report capabilities: skill reference docs linked in SKILL.md ----
const expectedSceneReferenceLinks = [
  'references/scene-config-item.md',
  'references/scene-config-param.md',
  'references/scene-config-group.md',
  'references/scene-preset-metric.md',
  'references/scene-config-metric.md',
  'references/scene-config-channel.md',
  'references/scene-strategy.md',
  'references/scene-template.md',
  'references/config-item-trigger-report.md',
  'references/config-item-analysis-report.md',
  'references/config-item-strategy-comparison.md',
];
for (const link of expectedSceneReferenceLinks) {
  assert.match(skill, new RegExp(link.replace(/\./g, '\\.')),
    `SKILL.md missing reference link: ${link}`);
}
// L3 config-report references must preserve JSON types in generated examples.
const configReportReferences = [
  'config-item-trigger-report.md',
  'config-item-analysis-report.md',
  'config-item-strategy-comparison.md',
];
for (const reference of configReportReferences) {
  const content = readFileSync(path.join(ROOT, 'skills/ae-engage/references', reference), 'utf8');
  assert.match(content, /\| `show_time_zone` \| number \| No \|/,
    `${reference} must document show_time_zone as a JSON number`);
  assert.match(content, /"show_time_zone":8/,
    `${reference} must include a numeric show_time_zone example`);
  assert.doesNotMatch(content, /"show_time_zone":"8"/,
    `${reference} must not quote show_time_zone in examples`);
}
const expectedSceneCapabilityIds = [
  'engage-scene\\.config-item\\.\\{list,get,create,update,delete\\}',
  'engage-scene\\.config-param\\.\\{list,batch-add,update,batch-delete\\}',
  'engage-scene\\.config-group\\.\\{list,batch-add,update,batch-delete\\}',
  'engage-scene\\.preset-metric\\.\\{get,set\\}',
  'engage-scene\\.config-metric\\.\\{list,get,batch-add,update-rule,batch-delete\\}',
  'engage-scene\\.config-channel\\.\\{list,get,create,update,update-status,delete,query-log\\}',
  'engage-scene\\.strategy\\.\\{list,get,create,update,log,predict,batch-copy,manage\\}',
  'engage-scene\\.template\\.\\{list,get,copy,create,update,update-status,delete\\}',
  'engage-scene\\.report\\.\\{config-item-trigger,config-item-analysis,strategy-comparison\\}',
];
for (const idPattern of expectedSceneCapabilityIds) {
  assert.match(skill, new RegExp(idPattern),
    `SKILL.md missing capability id: ${idPattern}`);
}
// Every scene command must appear as a "<resource> <action>" token in the command-groups line.
const expectedSceneCommandTokens = [
  'config-item list', 'config-item get', 'config-item create', 'config-item update', 'config-item delete',
  'config-param list', 'config-param batch-add', 'config-param update', 'config-param batch-delete',
  'config-group list', 'config-group batch-add', 'config-group update', 'config-group batch-delete',
  'preset-metric get', 'preset-metric set',
  'config-metric list', 'config-metric get', 'config-metric batch-add',
  'config-metric update-rule', 'config-metric batch-delete',
  'config-channel list', 'config-channel get', 'config-channel create',
  'config-channel update', 'config-channel update-status', 'config-channel delete',
  'config-channel query-log',
  'strategy list', 'strategy get', 'strategy create', 'strategy update', 'strategy log',
  'strategy predict', 'strategy batch-copy', 'strategy manage',
  'template list', 'template get', 'template copy', 'template create', 'template update',
  'template update-status', 'template delete',
];
assert.equal(expectedSceneCommandTokens.length, 42, 'expected 42 engage-scene command tokens');
for (const token of expectedSceneCommandTokens) {
  assert.ok(skill.includes(token),
    `SKILL.md missing command token: ${token}`);
}
// A sample of the new reference docs must exist and declare the capability id header.
const sceneStrategyRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/scene-strategy.md'), 'utf8');
assert.match(sceneStrategyRef, /engage-scene\.strategy\.\{list,get,create,update,log,predict,batch-copy,manage\}/);
const sceneTemplateRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/scene-template.md'), 'utf8');
assert.match(sceneTemplateRef, /engage-scene\.template\.\{list,get,copy,create,update,update-status,delete\}/);
const sceneConfigParamRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/scene-config-param.md'), 'utf8');
assert.match(sceneConfigParamRef, /engage-scene\.config-param\.\{list,batch-add,update,batch-delete\}/);

// ---- 28 engage-activity (运营活动) capabilities: skill reference docs linked in SKILL.md ----
const expectedActivityReferenceLinks = [
  'references/activity-activity.md',
  'references/activity-data-detail.md',
  'references/activity-approval.md',
  'references/activity-topic.md',
  'references/activity-activity-type.md',
  'references/activity-task.md',
];
for (const link of expectedActivityReferenceLinks) {
  assert.match(skill, new RegExp(link.replace(/\./g, '\\.')),
    `SKILL.md missing reference link: ${link}`);
}
const expectedActivityCapabilityIds = [
  'engage-activity\\.activity\\.\\{create,update,delete,list,get,pause,end,stats,info-list\\}',
  'engage-activity\\.activity-data\\.detail',
  'engage-activity\\.approval\\.\\{submit,approve,reject,cancel\\}',
  'engage-activity\\.topic\\.\\{create,update,remove-task,delete,get,copy\\}',
  'engage-activity\\.activity-type\\.\\{list,batch-add,update,batch-delete\\}',
  'engage-activity\\.task\\.\\{get,create,update,copy\\}',
];
for (const idPattern of expectedActivityCapabilityIds) {
  assert.match(skill, new RegExp(idPattern),
    `SKILL.md missing capability id: ${idPattern}`);
}
const expectedActivityCommandTokens = [
  'activity create', 'activity update', 'activity delete', 'activity list', 'activity get',
  'activity pause', 'activity end', 'activity stats', 'activity info-list',
  'approval submit', 'approval approve', 'approval reject', 'approval cancel',
  'topic create', 'topic update', 'topic remove-task', 'topic delete', 'topic get', 'topic copy',
  'activity-type list', 'activity-type batch-add', 'activity-type update', 'activity-type batch-delete',
  'task get', 'task create', 'task update', 'task copy',
];
assert.equal(expectedActivityCommandTokens.length, 27, 'expected 27 engage-activity command tokens');
for (const token of expectedActivityCommandTokens) {
  assert.ok(skill.includes(token),
    `SKILL.md missing command token: ${token}`);
}
assert.match(skill, /`triggerType` must be `0` \(schedule single\) or `1` \(schedule repeat\)/);
assert.match(skill, /Do not configure A\/B or horse-race experiments/);
assert.match(skill, /Topic tasks inherit schedule, timezone, channel, frequency limits/);
assert.match(activityTaskRef, /ACTIVITY_TRIGGER_TYPE_UNSUPPORTED/);
assert.match(activityTaskRef, /triggerTimeStrategy` to `fixed_time_zone/);
assert.match(activityTopicRef, /Manual \(`2`\) and every triggered type \(`3`-`6`\) are rejected/);
assert.match(activityTopicRef, /canonical task marker `targetClusterType=1`/);
assert.match(activityTopicRef, /TOPIC_TASK_OVERRIDE_UNSUPPORTED/);
assert.ok(skill.includes('references/activity-topic.md#task-level-exclusions'));
assert.match(activityTopicRef, /directly on `definitionRequest`[\s\S]*comparison `values`/);
assert.match(activityTopicRef, /### Task-level exclusions[\s\S]*exclude_filter[\s\S]*clusterOutFilters[\s\S]*TOPIC_TASK_AUDIENCE_EXCLUSION_UNSUPPORTED/);
assert.match(activityTopicRef, /every task in this topic[\s\S]*stop before saving/);
assert.match(activityTopicRef, /Never drop the exclusion[\s\S]*without authorization[\s\S]*topicDefinitionRequest\.exclude_filter/);
assert.match(activityTopicRef, /ACTIVITY_SCHEDULE_OUT_OF_RANGE/);
assert.match(activityApprovalRef, /ACTIVITY_TASK_COMPATIBILITY_VIOLATION/);
assert.match(activityApprovalRef, /load complete task details/);
const activityActivityRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/activity-activity.md'), 'utf8');
assert.match(activityActivityRef, /engage-activity\.activity\.\{create,update,delete,list,get,pause,end,stats,info-list\}/);
assert.match(activityActivityRef, /intentionally omits stored QP-bearing detail fields/);
assert.match(activityActivityRef, /task\s+or topic detail command/);
const activityDataDetailRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/activity-data-detail.md'), 'utf8');
assert.match(activityDataDetailRef, /engage-activity\.activity-data\.detail/);
assert.match(activityDataDetailRef, /source=topic_and_task/);
assert.match(activityDataDetailRef, /does not expose `view`/);

assert.match(flowDetailRef, /completion_indicators/);
assert.match(flowDetailRef, /current_flow_completion_indicators/);
assert.match(flowDetailRef, /semantic `event_definition`/);
assert.match(activityTopicRef, /engage-activity\.topic\.\{create,update,remove-task,delete,get,copy\}/);
assert.match(activityTaskRef, /engage-activity\.task\.\{get,create,update,copy\}/);

// ---- 4 engage-workbench (工作台) capabilities: skill reference docs linked in SKILL.md ----
const expectedWorkbenchReferenceLinks = [
  'references/workbench-workbench.md',
];
for (const link of expectedWorkbenchReferenceLinks) {
  assert.match(skill, new RegExp(link.replace(/\./g, '\\.')),
    `SKILL.md missing reference link: ${link}`);
}
const expectedWorkbenchCapabilityIds = [
  'engage-workbench\\.workbench\\.\\{list,add,update,delete\\}',
];
for (const idPattern of expectedWorkbenchCapabilityIds) {
  assert.match(skill, new RegExp(idPattern),
    `SKILL.md missing capability id: ${idPattern}`);
}
const expectedWorkbenchCommandTokens = [
  'workbench list', 'workbench add', 'workbench update', 'workbench delete',
];
assert.equal(expectedWorkbenchCommandTokens.length, 4, 'expected 4 engage-workbench command tokens');
for (const token of expectedWorkbenchCommandTokens) {
  assert.ok(skill.includes(token),
    `SKILL.md missing command token: ${token}`);
}
const workbenchRef = readFileSync(path.join(ROOT, 'skills/ae-engage/references/workbench-workbench.md'), 'utf8');
assert.match(workbenchRef, /engage-workbench\.workbench\.\{list,add,update,delete\}/);

const sharedTestLinks = 'email-test-unsubscribe.md';
assert.ok(skill.includes(`references/${sharedTestLinks}`));
assert.ok(channelTestSendRef.includes(`(${sharedTestLinks})`));
const testLinks = readFileSync(path.join(ROOT, 'skills/ae-engage/references', sharedTestLinks), 'utf8');
assert.match(testLinks, /1\. .*default test URL.*https:\/\/www\.example\.com[\s\S]*2\. .*configured for the project[\s\S]*3\. .*custom test URL/);
assert.match(testLinks, /Ask once per batch/);
assert.match(testLinks, /A\/B variants and languages/);
assert.match(testLinks, /unsubscribe button can still trigger a real unsubscribe/);
assert.match(testLinks, /Omit `--unsubscribe-test-url`/);
assert.match(testLinks, /Do not retry without the flag/);
for (const [reference, capability] of [
  ['task-test-send.md', 'engage-task.task.test_send'],
  ['flow-node-test-send.md', 'engage-flow.node.test_send'],
]) {
  assert.ok(skill.includes(`references/${reference}`));
  const sendTest = readFileSync(path.join(ROOT, 'skills/ae-engage/references', reference), 'utf8');
  assert.ok(sendTest.includes(capability));
  assert.ok(sendTest.includes(`(${savedSmsTestLink})`));
  assert.ok(!sendTest.includes(smsSelectionLink));
  assert.ok(sendTest.includes(`(${sharedTestLinks})`));
  assert.match(sendTest, /--unsubscribe-test-url/);
  assert.match(sendTest, /--dry-run/);
}

process.stdout.write('engage skill capability contract: OK\n');
