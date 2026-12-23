/**
 * Helper utilities for integrating fallback strategies with existing code
 */

import type { ZypherAgent } from '../agents/zypherAgent';
import type { BrowserUseAgent } from '../agents/browserUseAgent';

/**
 * Wrapper to execute BrowserUseAgent actions with ZypherAgent fallback
 * 
 * Example:
 * ```typescript
 * const result = await executeWithFallback(
 *   zypherAgent,
 *   'apply-label-123',
 *   async () => await browserAgent.applyLabel(emailId, label),
 *   { action: 'APPLY_LABEL', parameters: { emailId, label } }
 * );
 * ```
 */
export async function executeWithFallback<T>(
  zypherAgent: ZypherAgent,
  taskId: string,
  taskFn: () => Promise<T>,
  context: { action: string; parameters: any }
): Promise<T> {
  return await zypherAgent.executeTaskWithFallback(taskId, taskFn, context);
}

/**
 * Wrapper for applying labels with automatic fallback
 */
export async function applyLabelWithFallback(
  zypherAgent: ZypherAgent,
  browserAgent: BrowserUseAgent,
  emailId: string,
  label: string
): Promise<boolean> {
  return await executeWithFallback(
    zypherAgent,
    `apply-label-${emailId}-${Date.now()}`,
    async () => await browserAgent.applyLabel(emailId, label),
    {
      action: 'APPLY_LABEL',
      parameters: { emailId, label }
    }
  );
}

/**
 * Wrapper for marking emails as read with automatic fallback
 */
export async function markAsReadWithFallback(
  zypherAgent: ZypherAgent,
  browserAgent: BrowserUseAgent,
  emailId: string
): Promise<boolean> {
  return await executeWithFallback(
    zypherAgent,
    `mark-read-${emailId}-${Date.now()}`,
    async () => await browserAgent.markAsRead(emailId),
    {
      action: 'MARK_READ',
      parameters: { emailId }
    }
  );
}

/**
 * Wrapper for archiving emails with automatic fallback
 */
export async function archiveEmailWithFallback(
  zypherAgent: ZypherAgent,
  browserAgent: BrowserUseAgent,
  emailId: string
): Promise<boolean> {
  return await executeWithFallback(
    zypherAgent,
    `archive-${emailId}-${Date.now()}`,
    async () => await browserAgent.archiveEmail(emailId),
    {
      action: 'ARCHIVE',
      parameters: { emailId }
    }
  );
}

/**
 * Wrapper for deleting emails with automatic fallback
 */
export async function deleteEmailWithFallback(
  zypherAgent: ZypherAgent,
  browserAgent: BrowserUseAgent,
  emailId: string
): Promise<boolean> {
  return await executeWithFallback(
    zypherAgent,
    `delete-${emailId}-${Date.now()}`,
    async () => await browserAgent.deleteEmail(emailId),
    {
      action: 'DELETE',
      parameters: { emailId }
    }
  );
}

/**
 * Batch operation with fallback - applies an action to multiple items
 * If any individual action fails multiple times, uses fallback strategies
 */
export async function executeBatchWithFallback<T, R>(
  zypherAgent: ZypherAgent,
  items: T[],
  actionFn: (item: T) => Promise<R>,
  getContext: (item: T, index: number) => { action: string; parameters: any }
): Promise<{ results: R[]; failures: Array<{ item: T; error: string }> }> {
  const results: R[] = [];
  const failures: Array<{ item: T; error: string }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const context = getContext(item, i);
    const taskId = `batch-${context.action}-${i}-${Date.now()}`;

    try {
      const result = await zypherAgent.executeTaskWithFallback(
        taskId,
        async () => await actionFn(item),
        context
      );
      results.push(result);
    } catch (error) {
      failures.push({
        item,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return { results, failures };
}

/**
 * Check if a specific task is currently stuck
 * Useful for UI indicators or logging
 */
export function isTaskStuck(
  zypherAgent: ZypherAgent,
  taskId: string
): boolean {
  return zypherAgent.isTaskStuck(taskId);
}

/**
 * Get retry information for a task
 * Useful for debugging and logging
 */
export function getTaskRetryInfo(
  zypherAgent: ZypherAgent,
  taskId: string
) {
  return zypherAgent.getRetryInfo(taskId);
}

/**
 * Clear retry tracking for a task
 * Useful after manual intervention or when starting fresh
 */
export function clearTaskRetries(
  zypherAgent: ZypherAgent,
  taskId: string
): void {
  zypherAgent.clearRetryTracking(taskId);
}
