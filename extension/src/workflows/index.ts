/**
 * Workflow Management System
 * 
 * This module provides a complete workflow storage and execution system for agents.
 * Workflows are reusable task sequences stored as JSON that can be:
 * - Automatically created from successful task executions
 * - Searched and matched based on user intent
 * - Executed by both Zypher and BrowserUse agents
 * - Tracked and improved through usage statistics
 */

export { WorkflowStorageService } from './workflowStorage';
export { WorkflowExecutor } from './workflowExecutor';
export { TaskHistoryService } from './taskHistory';
export { StorageService } from './storage';

// Re-export workflow types for convenience
export type {
  Workflow,
  WorkflowStep,
  WorkflowExecution,
  WorkflowStepResult,
  WorkflowMatch,
  TaskExecution,
  TaskHistory,
  SimilarTaskMatch,
} from '../types/agent';
