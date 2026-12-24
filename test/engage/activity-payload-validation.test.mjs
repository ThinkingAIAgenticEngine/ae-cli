import assert from 'node:assert/strict';
import {
  validateActivityTopicPayload,
  validateStandaloneActivityPayload,
} from '../../src/commands/te-engage/engage-activity/payload-validation.ts';

const contentGroups = [{
  contentList: [{ pushLanguageCode: 'default', content: '[]' }],
}];

assert.doesNotThrow(() => validateStandaloneActivityPayload({
  triggerType: 0,
  triggerTime: '2026-07-30 10:00',
  triggerTimeStrategy: 'fixed_time_zone',
  tzOffset: 8,
  expConfig: { enableExp: false },
  groupContentList: contentGroups,
}));

assert.throws(
  () => validateStandaloneActivityPayload({
    triggerType: 3,
    triggerTimeStrategy: 'fixed_time_zone',
    tzOffset: 8,
    expConfig: { enableExp: true, expType: 2 },
    groupContentList: [contentGroups[0], contentGroups[0]],
  }),
  (error) => error.code === 'ACTIVITY_TRIGGER_TYPE_UNSUPPORTED',
);

assert.throws(
  () => validateStandaloneActivityPayload({
    triggerType: 0,
    triggerTime: '2026-07-30 10:00',
    triggerTimeStrategy: 'fixed_time_zone',
    tzOffset: 8,
    expConfig: { enableExp: true, expType: 2 },
    groupContentList: contentGroups,
  }),
  (error) => error.code === 'ACTIVITY_EXPERIMENT_UNSUPPORTED',
);

assert.throws(
  () => validateActivityTopicPayload({
    triggerType: 0,
    triggerTime: '2026-07-30 10:00',
    tasks: [{
      taskName: 'task-1',
      clusterKey: 'cluster-1',
      groupContentList: contentGroups,
    }],
  }),
  (error) => error.code === 'TOPIC_TASK_OVERRIDE_UNSUPPORTED',
);

assert.doesNotThrow(() => validateActivityTopicPayload({
  triggerType: 0,
  triggerTime: '2026-07-30 10:00',
  modifyTaskList: [{
    taskId: '0001',
    taskName: 'task-1',
    targetClusterType: 1,
    groupContentList: contentGroups,
  }],
}));

assert.throws(
  () => validateActivityTopicPayload({
    triggerType: 0,
    triggerTime: '2026-07-30 10:00',
    modifyTaskList: [{
      taskId: '0001',
      taskName: 'task-1',
      targetClusterType: 2,
      groupContentList: contentGroups,
    }],
  }),
  (error) => error.code === 'TOPIC_TASK_OVERRIDE_UNSUPPORTED',
);

const eventGroup = (event) => ({
  relation: 'and',
  items: [{
    type: 'event', event, aggregation: 'count', operator: 'gte', value: 1,
    time_range: { mode: 'recent', unit: 'day', value: 7 },
  }],
});
const inclusion = { type: 'condition', conditions: eventGroup('visit') };
const exclusion = { ...inclusion, exclude_filter: eventGroup('purchase') };
const task = { taskName: 'task-1', definitionRequest: inclusion, groupContentList: contentGroups };
const topic = {
  triggerType: 0, triggerTime: '2030-07-30 10:00',
  targetClusterType: 1, topicDefinitionRequest: exclusion,
};

for (const list of ['tasks', 'addTaskList', 'modifyTaskList']) {
  // Property comparison values are opaque, even when their keys resemble audience filters.
  const comparison = {
    type: 'condition', conditions: { relation: 'and', items: [{
      type: 'user', field: 'preference', operator: 'eq',
      values: [{ exclude_filter: 'promo', clusterOutFilters: 'news', exclude: true }],
    }] },
  };
  const payload = { ...topic, [list]: [{ ...task, definitionRequest: comparison }, { ...task, taskName: 'task-2' }] };
  const original = structuredClone(payload);
  assert.doesNotThrow(() => validateActivityTopicPayload(payload));
  assert.deepEqual(payload, original);
  for (const definitionRequest of [
    exclusion,
    { clusterOutFilters: [{ type: 'cluster' }] },
    { ...inclusion, clusterOutFilters: [{ type: 'cluster' }] },
    { ...inclusion, totalOutCFilter: { type: 'cluster' } },
    { ...inclusion, exclude: eventGroup('purchase') },
    { ...inclusion, excludes: [eventGroup('purchase')] },
  ]) {
    payload[list][1].definitionRequest = definitionRequest;
    assert.throws(() => validateActivityTopicPayload(payload), {
      code: 'TOPIC_TASK_AUDIENCE_EXCLUSION_UNSUPPORTED',
      location: { field: `${list}[1].definitionRequest` },
      hint: /[Cc]onfirm.*every task.*topicDefinitionRequest\.exclude_filter/,
    });
    assert.deepEqual(payload.topicDefinitionRequest, original.topicDefinitionRequest);
    assert.equal(payload[list][1].definitionRequest, definitionRequest);
  }
}

assert.throws(() => validateActivityTopicPayload({
  ...topic, tasks: [{ ...task, definitionRequest: { ...inclusion, unexpectedField: true } }],
}), /Unsupported field payload\.tasks\[0\]\.definitionRequest\.unexpectedField/);
assert.doesNotThrow(() => validateStandaloneActivityPayload({
  triggerType: 0, triggerTime: topic.triggerTime, triggerTimeStrategy: 'fixed_time_zone', tzOffset: 8,
  definitionRequest: exclusion, groupContentList: contentGroups,
}));
