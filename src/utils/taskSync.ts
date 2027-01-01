import type { TaskDefinition } from '../types';

/**
 * Legacy pre-v2.0.2 default task IDs removed in favor of Email Task + WhatsApp Share Task ONLY.
 * Admin-created custom tasks (`TASK-...`) remain supported cleanly.
 */
export const LEGACY_REMOVED_DEFAULT_TASK_IDS = new Set([
  'task_special',
  'task_tg',
  'task_survey',
  'task_image',
]);

export interface UpcomingTaskPreview {
  id: string;
  badge: string;
  title: string;
  rewardText: string;
  statusLabel: string;
  description: string;
}

export const UPCOMING_FACEBOOK_TASK: UpcomingTaskPreview = {
  id: 'upcoming_facebook_account',
  badge: 'UPCOMING WORK',
  title: 'Facebook Account Creation',
  rewardText: 'Earn ₹5 – ₹9 / Facebook Account',
  statusLabel: 'Coming Soon',
  description:
    'This task (Facebook account creating) is coming soon! Once live, earn up to ₹5 to ₹9 per verified Facebook account.',
};

/**
 * Return strictly active tasks for user-facing Web/Mobile workspaces,
 * hiding paused tasks (`active === false`) and deprecated default tasks.
 */
export function getVisibleUserTasks(allTasks: TaskDefinition[]): TaskDefinition[] {
  return (allTasks || []).filter(
    (t) => t.active !== false && !LEGACY_REMOVED_DEFAULT_TASK_IDS.has(t.id)
  );
}

/**
 * Resolve which active task should be selected in the workspace.
 * Prefers exact `task.id` match so multiple Admin-created surveys or custom tasks
 * with the same `code` never collide on the first entry.
 */
export function selectWorkspaceTask(
  visibleTasks: TaskDefinition[],
  selectedTaskId?: string | null,
  fallbackCode?: TaskDefinition['code'] | null
): TaskDefinition | null {
  if (!visibleTasks || visibleTasks.length === 0) return null;
  if (selectedTaskId) {
    const byId = visibleTasks.find((t) => t.id === selectedTaskId);
    if (byId) return byId;
  }
  if (fallbackCode) {
    const byCode = visibleTasks.find((t) => t.code === fallbackCode);
    if (byCode) return byCode;
  }
  return visibleTasks[0];
}

/**
 * Sanitize and normalize an Admin task definition before persisting.
 */
export function normalizeTaskDefinition(
  draft: TaskDefinition,
  stepsText?: string
): TaskDefinition {
  const minReward = Math.max(0, Number(draft.minReward || 0));
  const maxReward = Math.max(minReward, Number(draft.maxReward || 0));
  const parsedSteps =
    typeof stepsText === 'string'
      ? stepsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      : (draft.steps || []).map((s) => s.trim()).filter(Boolean);

  const rewardLabel =
    draft.rewardLabel?.trim() ||
    (minReward === maxReward ? `₹${minReward}` : `₹${minReward}–₹${maxReward}`);

  return {
    ...draft,
    id: draft.id?.trim() || `TASK-${Date.now()}`,
    title: draft.title.trim(),
    category: draft.category?.trim() || 'Micro-Task',
    rewardLabel,
    minReward,
    maxReward,
    shortDesc: draft.shortDesc?.trim() || '',
    instructions: draft.instructions?.trim() || '',
    actionUrl: draft.actionUrl?.trim() || '',
    proofLabel: draft.proofLabel?.trim() || '',
    requiresScreenshot: Boolean(draft.requiresScreenshot),
    active: Boolean(draft.active),
    steps: parsedSteps,
  };
}
