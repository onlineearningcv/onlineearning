import type { TaskDefinition } from '../types';

/**
 * Return strictly active tasks for user-facing Web/Mobile workspaces.
 * Paused (`active === false`) or removed tasks are never surfaced to users
 * or silently re-injected from defaults.
 */
export function getVisibleUserTasks(allTasks: TaskDefinition[]): TaskDefinition[] {
  return (allTasks || []).filter((t) => t.active !== false);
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
