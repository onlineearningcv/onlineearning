import assert from 'node:assert/strict';
import test from 'node:test';
import type { TaskDefinition } from '../src/types';
import {
  getVisibleUserTasks,
  LEGACY_REMOVED_DEFAULT_TASK_IDS,
  normalizeTaskDefinition,
  selectWorkspaceTask,
  UPCOMING_FACEBOOK_TASK,
} from '../src/utils/taskSync';
import { createInitialState } from '../src/store/portalStore';

const SAMPLE_TASKS: TaskDefinition[] = [
  {
    id: 'TASK-GMAIL-1',
    code: 'smart_gmail',
    title: 'Fresh Gmail Account Creation',
    category: 'Micro-Task',
    rewardLabel: '₹14–₹35',
    minReward: 14,
    maxReward: 35,
    shortDesc: 'Create fresh Gmail',
    active: true,
    steps: ['Copy details', 'Submit email'],
  },
  {
    id: 'TASK-SURVEY-1',
    code: 'survey_link',
    title: 'Customer Feedback Survey #1',
    category: 'Survey',
    rewardLabel: '₹20',
    minReward: 20,
    maxReward: 20,
    shortDesc: 'Complete survey 1',
    instructions: 'Open form A and paste completion code.',
    actionUrl: 'https://onlineearning.cv/survey-a',
    active: true,
    steps: ['Open form', 'Submit code'],
  },
  {
    id: 'TASK-SURVEY-2',
    code: 'survey_link',
    title: 'Product Research Survey #2',
    category: 'Survey',
    rewardLabel: '₹30',
    minReward: 30,
    maxReward: 30,
    shortDesc: 'Complete survey 2',
    instructions: 'Open form B and attach confirmation.',
    actionUrl: 'https://onlineearning.cv/survey-b',
    requiresScreenshot: true,
    active: true,
    steps: ['Fill form B', 'Upload screenshot'],
  },
  {
    id: 'TASK-IMAGE-PAUSED',
    code: 'image_task',
    title: 'Paused Screenshot Offer',
    category: 'Proof Task',
    rewardLabel: '₹25',
    minReward: 25,
    maxReward: 25,
    shortDesc: 'Should remain hidden while paused',
    active: false,
    steps: ['Upload image'],
  },
];

test('getVisibleUserTasks hides paused and inactive tasks strictly', () => {
  const visible = getVisibleUserTasks(SAMPLE_TASKS);
  assert.equal(visible.length, 3);
  assert.equal(
    visible.some((t) => t.id === 'TASK-IMAGE-PAUSED'),
    false,
    'Paused tasks must never leak into user-facing list'
  );
});

test('selectWorkspaceTask resolves multiple surveys distinctly by id', () => {
  const visible = getVisibleUserTasks(SAMPLE_TASKS);
  const first = selectWorkspaceTask(visible, 'TASK-SURVEY-1', 'survey_link');
  const second = selectWorkspaceTask(visible, 'TASK-SURVEY-2', 'survey_link');
  assert.equal(first?.id, 'TASK-SURVEY-1');
  assert.equal(second?.id, 'TASK-SURVEY-2');
  assert.notEqual(first?.title, second?.title);
});

test('selectWorkspaceTask falls back cleanly when active task is paused or removed', () => {
  const initialVisible = getVisibleUserTasks(SAMPLE_TASKS);
  // Suppose Admin pauses TASK-SURVEY-2
  const updated = getVisibleUserTasks(
    SAMPLE_TASKS.map((t) => (t.id === 'TASK-SURVEY-2' ? { ...t, active: false } : t))
  );
  const fallback = selectWorkspaceTask(updated, 'TASK-SURVEY-2', 'survey_link');
  assert.equal(fallback?.id, 'TASK-SURVEY-1');
  assert.equal(selectWorkspaceTask([], 'TASK-SURVEY-1'), null);
  assert.equal(initialVisible.length, 3);
});

test('normalizeTaskDefinition sanitizes configurable fields cleanly', () => {
  const normalized = normalizeTaskDefinition(
    {
      id: '',
      code: 'survey_link',
      title: '  Multi-Step Survey  ',
      category: ' ',
      rewardLabel: '',
      minReward: 25,
      maxReward: 15, // less than min should clamp up
      shortDesc: ' Quick description ',
      instructions: ' Follow step 1 ',
      actionUrl: ' https://onlineearning.cv/s ',
      proofLabel: ' Survey Code ',
      requiresScreenshot: true,
      active: true,
      steps: [],
    },
    'Line 1\n\n  Line 2  '
  );
  assert.ok(normalized.id.startsWith('TASK-'));
  assert.equal(normalized.title, 'Multi-Step Survey');
  assert.equal(normalized.category, 'Micro-Task');
  assert.equal(normalized.minReward, 25);
  assert.equal(normalized.maxReward, 25);
  assert.equal(normalized.rewardLabel, '₹25');
  assert.deepEqual(normalized.steps, ['Line 1', 'Line 2']);
  assert.equal(normalized.requiresScreenshot, true);
});

test('Default task catalog retains ONLY Email & WhatsApp Share tasks and surfaces Facebook Upcoming ₹5–₹9', () => {
  const defaults = createInitialState().tasks;
  assert.deepEqual(
    defaults.map((t) => t.code),
    ['smart_gmail', 'whatsapp_share']
  );

  // Legacy default docs should be filtered out automatically before/after Firestore cleanup
  const mixedWithLegacy: TaskDefinition[] = [
    ...defaults,
    {
      id: 'task_special',
      code: 'special_login',
      title: 'Legacy Special',
      category: 'Daily',
      rewardLabel: '₹200',
      minReward: 2,
      maxReward: 200,
      shortDesc: 'Old',
      active: true,
      steps: [],
    },
    {
      id: 'task_tg',
      code: 'telegram_join',
      title: 'Legacy TG',
      category: 'Community',
      rewardLabel: '₹10',
      minReward: 10,
      maxReward: 10,
      shortDesc: 'Old',
      active: true,
      steps: [],
    },
  ];
  const visible = getVisibleUserTasks(mixedWithLegacy);
  assert.equal(visible.length, 2);
  assert.ok(LEGACY_REMOVED_DEFAULT_TASK_IDS.has('task_special'));
  assert.ok(LEGACY_REMOVED_DEFAULT_TASK_IDS.has('task_image'));
  assert.equal(UPCOMING_FACEBOOK_TASK.statusLabel, 'Coming Soon');
  assert.match(UPCOMING_FACEBOOK_TASK.title, /Facebook Account Creation/i);
  assert.match(UPCOMING_FACEBOOK_TASK.rewardText, /₹5.*₹9/);
});
