import type { TaskExecution, TaskHistory, SimilarTaskMatch, Workflow, WorkflowStep } from '../types/agent';
import { CONFIG } from '../utils/config';
import { WorkflowStorageService } from './workflowStorage';

/**
 * Service for managing task execution history
 * Stores task executions as JSON for learning and adaptation
 * 
 * NOTE: This service now primarily handles low-level task tracking.
 * For workflow-based execution, use WorkflowStorageService instead.
 */
export class TaskHistoryService {
  private static readonly STORAGE_KEY = CONFIG.STORAGE_KEYS.TASK_HISTORY;
  private static readonly MAX_HISTORY_SIZE = 500; // Reduced from 1000 since workflows handle most tracking
  private static readonly MIN_SIMILARITY_SCORE = 0.6; // Minimum similarity to consider a match

  /**
   * Record a task execution
   */
  static async recordTaskExecution(execution: TaskExecution): Promise<void> {
    try {
      const history = await this.getHistory();
      
      // Add the new execution
      history.executions.push(execution);
      history.lastUpdated = new Date();
      
      // Keep only the most recent executions
      if (history.executions.length > this.MAX_HISTORY_SIZE) {
        history.executions = history.executions
          .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
          .slice(0, this.MAX_HISTORY_SIZE);
      }
      
      await this.saveHistory(history);
      console.log(`[TaskHistory] Recorded task execution: ${execution.taskType} - ${execution.status}`);
      
      // Auto-create workflow from successful executions
      await this.autoCreateWorkflow(execution);
    } catch (error) {
      console.error('[TaskHistory] Error recording task execution:', error);
    }
  }

  /**
   * Search for similar successful tasks
   */
  static async findSimilarSuccessfulTasks(
    taskType: string,
    action: string,
    parameters: Record<string, any>,
    context: Record<string, any> = {}
  ): Promise<SimilarTaskMatch[]> {
    try {
      const history = await this.getHistory();
      
      // Filter to successful tasks of similar type
      const successfulTasks = history.executions.filter(
        (exec) => exec.status === 'SUCCESS' && exec.taskType === taskType
      );
      
      if (successfulTasks.length === 0) {
        return [];
      }
      
      // Calculate similarity scores
      const matches: SimilarTaskMatch[] = successfulTasks.map((task) => {
        const similarity = this.calculateSimilarity(
          { taskType, action, parameters, context },
          {
            taskType: task.taskType,
            action: task.action,
            parameters: task.parameters,
            context: task.context,
          }
        );
        
        return {
          task,
          similarityScore: similarity.score,
          matchingFields: similarity.matchingFields,
        };
      });
      
      // Sort by similarity score (highest first) and filter by minimum threshold
      return matches
        .filter((match) => match.similarityScore >= this.MIN_SIMILARITY_SCORE)
        .sort((a, b) => b.similarityScore - a.similarityScore)
        .slice(0, 5); // Return top 5 matches
    } catch (error) {
      console.error('[TaskHistory] Error finding similar tasks:', error);
      return [];
    }
  }

  /**
   * Get alternative methods that worked for a similar task
   */
  static async getAlternativeMethods(
    taskType: string,
    action: string,
    parameters: Record<string, any>
  ): Promise<string[]> {
    try {
      const matches = await this.findSimilarSuccessfulTasks(taskType, action, parameters);
      
      if (matches.length === 0) {
        return [];
      }
      
      // Collect all alternative methods that worked
      const alternatives = new Set<string>();
      
      for (const match of matches) {
        if (match.task.successfulMethod) {
          alternatives.add(match.task.successfulMethod);
        }
        if (match.task.alternativeMethods) {
          match.task.alternativeMethods.forEach((method) => alternatives.add(method));
        }
        
        // Extract methods from successful steps
        match.task.steps
          .filter((step) => step.status === 'SUCCESS')
          .forEach((step) => {
            if (step.selector) alternatives.add(`selector:${step.selector}`);
            if (step.xpath) alternatives.add(`xpath:${step.xpath}`);
            if (step.text) alternatives.add(`text:${step.text}`);
          });
      }
      
      return Array.from(alternatives);
    } catch (error) {
      console.error('[TaskHistory] Error getting alternative methods:', error);
      return [];
    }
  }

  /**
   * Calculate similarity between two task configurations
   */
  private static calculateSimilarity(
    current: { taskType: string; action: string; parameters: Record<string, any>; context: Record<string, any> },
    historical: { taskType: string; action: string; parameters: Record<string, any>; context: Record<string, any> }
  ): { score: number; matchingFields: string[] } {
    let score = 0;
    let totalWeight = 0;
    const matchingFields: string[] = [];
    
    // Task type match (weight: 30%)
    const typeWeight = 0.3;
    totalWeight += typeWeight;
    if (current.taskType === historical.taskType) {
      score += typeWeight;
      matchingFields.push('taskType');
    }
    
    // Action match (weight: 25%)
    const actionWeight = 0.25;
    totalWeight += actionWeight;
    if (current.action === historical.action) {
      score += actionWeight;
      matchingFields.push('action');
    }
    
    // Parameter similarity (weight: 30%)
    const paramWeight = 0.3;
    totalWeight += paramWeight;
    const paramSimilarity = this.calculateObjectSimilarity(current.parameters, historical.parameters);
    score += paramWeight * paramSimilarity;
    if (paramSimilarity > 0.5) {
      matchingFields.push('parameters');
    }
    
    // Context similarity (weight: 15%)
    const contextWeight = 0.15;
    totalWeight += contextWeight;
    const contextSimilarity = this.calculateObjectSimilarity(current.context, historical.context);
    score += contextWeight * contextSimilarity;
    if (contextSimilarity > 0.5) {
      matchingFields.push('context');
    }
    
    // Normalize score
    const normalizedScore = totalWeight > 0 ? score / totalWeight : 0;
    
    return { score: normalizedScore, matchingFields };
  }

  /**
   * Calculate similarity between two objects
   */
  private static calculateObjectSimilarity(obj1: Record<string, any>, obj2: Record<string, any>): number {
    if (Object.keys(obj1).length === 0 && Object.keys(obj2).length === 0) {
      return 1.0;
    }
    
    if (Object.keys(obj1).length === 0 || Object.keys(obj2).length === 0) {
      return 0.0;
    }
    
    const keys1 = new Set(Object.keys(obj1));
    const keys2 = new Set(Object.keys(obj2));
    const allKeys = new Set([...keys1, ...keys2]);
    
    let matches = 0;
    let total = 0;
    
    for (const key of allKeys) {
      total++;
      if (keys1.has(key) && keys2.has(key)) {
        const val1 = obj1[key];
        const val2 = obj2[key];
        
        if (typeof val1 === 'string' && typeof val2 === 'string') {
          // String similarity (simple contains check or exact match)
          if (val1 === val2) {
            matches += 1.0;
          } else if (val1.toLowerCase().includes(val2.toLowerCase()) || val2.toLowerCase().includes(val1.toLowerCase())) {
            matches += 0.5;
          }
        } else if (val1 === val2) {
          matches += 1.0;
        }
      }
    }
    
    return total > 0 ? matches / total : 0;
  }

  /**
   * Get task history
   */
  static async getHistory(): Promise<TaskHistory> {
    try {
      const result = await chrome.storage.local.get(this.STORAGE_KEY);
      const data = result[this.STORAGE_KEY];
      
      if (!data) {
        return {
          executions: [],
          lastUpdated: new Date(),
        };
      }
      
      // Convert date strings back to Date objects
      return {
        executions: (data.executions || []).map((exec: any) => ({
          ...exec,
          timestamp: new Date(exec.timestamp),
          steps: (exec.steps || []).map((step: any) => ({
            ...step,
            timestamp: new Date(step.timestamp),
          })),
        })),
        lastUpdated: new Date(data.lastUpdated || new Date()),
      };
    } catch (error) {
      console.error('[TaskHistory] Error getting history:', error);
      return {
        executions: [],
        lastUpdated: new Date(),
      };
    }
  }

  /**
   * Save task history
   */
  private static async saveHistory(history: TaskHistory): Promise<void> {
    try {
      await chrome.storage.local.set({
        [this.STORAGE_KEY]: history,
      });
    } catch (error) {
      console.error('[TaskHistory] Error saving history:', error);
      throw error;
    }
  }

  /**
   * Clear task history (for debugging/reset)
   */
  static async clearHistory(): Promise<void> {
    try {
      await chrome.storage.local.remove(this.STORAGE_KEY);
    } catch (error) {
      console.error('[TaskHistory] Error clearing history:', error);
      throw error;
    }
  }

  /**
   * Convert a successful task execution into a reusable workflow
   * This is called after a task completes successfully to save it as a workflow
   */
  static async convertToWorkflow(
    taskExecution: TaskExecution,
    name?: string,
    description?: string
  ): Promise<Workflow | null> {
    try {
      if (taskExecution.status !== 'SUCCESS') {
        console.warn('[TaskHistory] Cannot convert failed task to workflow');
        return null;
      }

      // Convert task steps to workflow steps
      const workflowSteps: WorkflowStep[] = taskExecution.steps.map((step, index) => ({
        stepNumber: index + 1,
        action: step.action,
        agentType: this.inferAgentType(step.action),
        selector: step.selector,
        xpath: step.xpath,
        text: step.text,
        parameters: {},
        retryOnFailure: true,
        maxRetries: 2,
        description: `${step.action} action`,
      }));

      // Determine workflow category
      const category = this.inferWorkflowCategory(taskExecution.taskType);
      
      // Determine agent type
      const agentType = this.inferWorkflowAgentType(workflowSteps);

      // Extract required parameters from task
      const requiredParameters = this.extractRequiredParameters(taskExecution);

      // Create workflow
      const workflow = await WorkflowStorageService.createWorkflowFromExecution(
        name || `${taskExecution.taskType} Workflow`,
        description || taskExecution.description,
        taskExecution.description,
        workflowSteps,
        category,
        agentType,
        requiredParameters,
        [taskExecution.taskType]
      );

      console.log(`[TaskHistory] Created workflow from task execution: ${workflow.name}`);
      return workflow;
    } catch (error) {
      console.error('[TaskHistory] Error converting task to workflow:', error);
      return null;
    }
  }

  /**
   * Infer agent type from action
   */
  private static inferAgentType(action: string): 'ZYPHER' | 'BROWSER_USE' {
    const zypherActions = ['CATEGORIZE', 'SUMMARIZE', 'DRAFT_REPLY', 'ANALYZE', 'GENERATE_BRIEF'];
    const actionUpper = action.toUpperCase();
    
    for (const zypherAction of zypherActions) {
      if (actionUpper.includes(zypherAction)) {
        return 'ZYPHER';
      }
    }
    
    return 'BROWSER_USE';
  }

  /**
   * Infer workflow category from task type
   */
  private static inferWorkflowCategory(taskType: string): Workflow['category'] {
    const taskUpper = taskType.toUpperCase();
    
    if (taskUpper.includes('MEETING')) return 'MEETING';
    if (taskUpper.includes('CATEGORIZE') || taskUpper.includes('PROCESS')) return 'EMAIL_PROCESSING';
    if (taskUpper.includes('LABEL') || taskUpper.includes('ARCHIVE') || taskUpper.includes('DELETE')) return 'EMAIL_MANAGEMENT';
    if (taskUpper.includes('SEND') || taskUpper.includes('REPLY') || taskUpper.includes('COMPOSE')) return 'EMAIL_ACTION';
    
    return 'CUSTOM';
  }

  /**
   * Infer workflow agent type from steps
   */
  private static inferWorkflowAgentType(steps: WorkflowStep[]): Workflow['agentType'] {
    const hasZypher = steps.some((s) => s.agentType === 'ZYPHER');
    const hasBrowserUse = steps.some((s) => s.agentType === 'BROWSER_USE');
    
    if (hasZypher && hasBrowserUse) return 'HYBRID';
    if (hasZypher) return 'ZYPHER';
    return 'BROWSER_USE';
  }

  /**
   * Extract required parameters from task execution
   */
  private static extractRequiredParameters(taskExecution: TaskExecution): string[] {
    const params = new Set<string>();
    
    // Common parameters based on task type
    const taskUpper = taskExecution.taskType.toUpperCase();
    
    if (taskUpper.includes('EMAIL')) {
      params.add('emailId');
    }
    
    if (taskUpper.includes('LABEL')) {
      params.add('label');
    }
    
    if (taskUpper.includes('REPLY') || taskUpper.includes('SEND')) {
      params.add('recipient');
      params.add('content');
    }
    
    if (taskUpper.includes('MEETING')) {
      params.add('attendees');
      params.add('date');
      params.add('time');
    }
    
    // Extract from parameters
    Object.keys(taskExecution.parameters).forEach((key) => {
      if (key !== 'maxCount' && key !== 'includeDetails') {
        params.add(key);
      }
    });
    
    return Array.from(params);
  }

  /**
   * Automatically create workflow from successful task if applicable
   * This is called after recording a task execution
   */
  static async autoCreateWorkflow(taskExecution: TaskExecution): Promise<void> {
    try {
      // Only auto-create workflows for successful, complex tasks
      if (
        taskExecution.status !== 'SUCCESS' ||
        taskExecution.steps.length < 2 || // Must have at least 2 steps
        taskExecution.executionTimeMs < 1000 // Must take at least 1 second
      ) {
        return;
      }

      // Check if a similar workflow already exists
      const existingMatch = await WorkflowStorageService.getBestWorkflow(
        taskExecution.description,
        taskExecution.parameters
      );
      
      if (existingMatch && existingMatch.matchScore > 0.8) {
        console.log('[TaskHistory] Similar workflow already exists, skipping auto-creation');
        return;
      }

      // Create the workflow
      await this.convertToWorkflow(taskExecution);
    } catch (error) {
      console.error('[TaskHistory] Error auto-creating workflow:', error);
    }
  }

  /**
   * Get statistics about task executions
   */
  static async getStatistics(): Promise<{
    totalExecutions: number;
    successRate: number;
    averageExecutionTime: number;
    mostCommonTasks: Array<{ taskType: string; count: number }>;
    mostCommonFailures: Array<{ taskType: string; error: string; count: number }>;
  }> {
    try {
      const history = await this.getHistory();
      const executions = history.executions;
      
      if (executions.length === 0) {
        return {
          totalExecutions: 0,
          successRate: 0,
          averageExecutionTime: 0,
          mostCommonTasks: [],
          mostCommonFailures: [],
        };
      }
      
      const successful = executions.filter((e) => e.status === 'SUCCESS').length;
      const successRate = successful / executions.length;
      
      const totalTime = executions.reduce((sum, e) => sum + e.executionTimeMs, 0);
      const averageExecutionTime = totalTime / executions.length;
      
      // Most common tasks
      const taskCounts = new Map<string, number>();
      executions.forEach((e) => {
        taskCounts.set(e.taskType, (taskCounts.get(e.taskType) || 0) + 1);
      });
      const mostCommonTasks = Array.from(taskCounts.entries())
        .map(([taskType, count]) => ({ taskType, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
      
      // Most common failures
      const failureCounts = new Map<string, number>();
      executions
        .filter((e) => e.status === 'FAILED' && e.error)
        .forEach((e) => {
          const key = `${e.taskType}:${e.error}`;
          failureCounts.set(key, (failureCounts.get(key) || 0) + 1);
        });
      const mostCommonFailures = Array.from(failureCounts.entries())
        .map(([key, count]) => {
          const [taskType, error] = key.split(':');
          return { taskType, error, count };
        })
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
      
      return {
        totalExecutions: executions.length,
        successRate,
        averageExecutionTime,
        mostCommonTasks,
        mostCommonFailures,
      };
    } catch (error) {
      console.error('[TaskHistory] Error getting statistics:', error);
      return {
        totalExecutions: 0,
        successRate: 0,
        averageExecutionTime: 0,
        mostCommonTasks: [],
        mostCommonFailures: [],
      };
    }
  }
}

