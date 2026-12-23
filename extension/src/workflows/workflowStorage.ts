import type {
  Workflow,
  WorkflowExecution,
  WorkflowMatch,
  WorkflowStep,
} from '../types/agent';

/**
 * Unified Workflow Storage Service
 * Manages workflow storage, search, execution tracking, and learning
 */
export class WorkflowStorageService {
  private static readonly STORAGE_KEY_WORKFLOWS = 'himail_workflows';
  private static readonly STORAGE_KEY_EXECUTIONS = 'himail_workflow_executions';
  private static readonly MAX_EXECUTIONS = 500; // Keep last 500 executions
  private static readonly MIN_MATCH_SCORE = 0.6; // Minimum score to consider a workflow match

  // ==================== Workflow CRUD Operations ====================

  /**
   * Save a new workflow or update existing one
   */
  static async saveWorkflow(workflow: Workflow): Promise<void> {
    try {
      const workflows = await this.getAllWorkflows();
      
      // Check if workflow exists
      const existingIndex = workflows.findIndex((w) => w.id === workflow.id);
      
      if (existingIndex >= 0) {
        // Update existing workflow
        workflows[existingIndex] = workflow;
        console.log(`[WorkflowStorage] Updated workflow: ${workflow.name}`);
      } else {
        // Add new workflow
        workflows.push(workflow);
        console.log(`[WorkflowStorage] Created new workflow: ${workflow.name}`);
      }
      
      await this.saveAllWorkflows(workflows);
    } catch (error) {
      console.error('[WorkflowStorage] Error saving workflow:', error);
      throw error;
    }
  }

  /**
   * Get a workflow by ID
   */
  static async getWorkflow(workflowId: string): Promise<Workflow | null> {
    try {
      const workflows = await this.getAllWorkflows();
      return workflows.find((w) => w.id === workflowId) || null;
    } catch (error) {
      console.error('[WorkflowStorage] Error getting workflow:', error);
      return null;
    }
  }

  /**
   * Get all workflows
   */
  static async getAllWorkflows(): Promise<Workflow[]> {
    try {
      const result = await chrome.storage.local.get(this.STORAGE_KEY_WORKFLOWS);
      const data = result[this.STORAGE_KEY_WORKFLOWS];
      
      if (!data || !Array.isArray(data)) {
        return [];
      }
      
      // Convert date strings back to Date objects
      return data.map((workflow: any) => ({
        ...workflow,
        createdAt: new Date(workflow.createdAt),
        lastUsed: workflow.lastUsed ? new Date(workflow.lastUsed) : undefined,
      }));
    } catch (error) {
      console.error('[WorkflowStorage] Error getting workflows:', error);
      return [];
    }
  }

  /**
   * Delete a workflow
   */
  static async deleteWorkflow(workflowId: string): Promise<void> {
    try {
      const workflows = await this.getAllWorkflows();
      const filtered = workflows.filter((w) => w.id !== workflowId);
      await this.saveAllWorkflows(filtered);
      console.log(`[WorkflowStorage] Deleted workflow: ${workflowId}`);
    } catch (error) {
      console.error('[WorkflowStorage] Error deleting workflow:', error);
      throw error;
    }
  }

  /**
   * Save all workflows (internal)
   */
  private static async saveAllWorkflows(workflows: Workflow[]): Promise<void> {
    try {
      await chrome.storage.local.set({
        [this.STORAGE_KEY_WORKFLOWS]: workflows,
      });
    } catch (error) {
      console.error('[WorkflowStorage] Error saving workflows:', error);
      throw error;
    }
  }

  // ==================== Workflow Search & Matching ====================

  /**
   * Search for workflows that match the user's intent
   * Returns workflows sorted by match score (best first)
   */
  static async searchWorkflows(
    userIntent: string,
    providedParameters: Record<string, any> = {}
  ): Promise<WorkflowMatch[]> {
    try {
      const workflows = await this.getAllWorkflows();
      const matches: WorkflowMatch[] = [];
      
      const intentLower = userIntent.toLowerCase();
      
      for (const workflow of workflows) {
        const matchResult = this.calculateMatchScore(
          intentLower,
          workflow,
          providedParameters
        );
        
        if (matchResult.score >= this.MIN_MATCH_SCORE) {
          matches.push({
            workflow,
            matchScore: matchResult.score,
            matchedPatterns: matchResult.matchedPatterns,
            requiredParametersMet: matchResult.requiredParametersMet,
            missingParameters: matchResult.missingParameters,
          });
        }
      }
      
      // Sort by match score (highest first), then by success rate
      matches.sort((a, b) => {
        const scoreDiff = b.matchScore - a.matchScore;
        if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
        
        // If scores are similar, prefer workflows with higher success rate
        const aSuccessRate = a.workflow.usageCount > 0
          ? a.workflow.successCount / a.workflow.usageCount
          : 0;
        const bSuccessRate = b.workflow.usageCount > 0
          ? b.workflow.successCount / b.workflow.usageCount
          : 0;
        
        return bSuccessRate - aSuccessRate;
      });
      
      console.log(`[WorkflowStorage] Found ${matches.length} matching workflows for: "${userIntent}"`);
      return matches;
    } catch (error) {
      console.error('[WorkflowStorage] Error searching workflows:', error);
      return [];
    }
  }

  /**
   * Calculate how well a workflow matches the user intent
   */
  private static calculateMatchScore(
    intentLower: string,
    workflow: Workflow,
    providedParameters: Record<string, any>
  ): {
    score: number;
    matchedPatterns: string[];
    requiredParametersMet: boolean;
    missingParameters?: string[];
  } {
    let score = 0;
    const matchedPatterns: string[] = [];
    
    // 1. Check intent patterns (weight: 40%)
    const patternWeight = 0.4;
    let patternScore = 0;
    
    for (const pattern of workflow.intentPatterns) {
      const patternLower = pattern.toLowerCase();
      // Remove parameter placeholders like {recipient} for matching
      const patternRegex = patternLower.replace(/\{[^}]+\}/g, '.*');
      const regex = new RegExp(patternRegex);
      
      if (regex.test(intentLower) || intentLower.includes(patternLower.replace(/\{[^}]+\}/g, ''))) {
        patternScore = 1.0;
        matchedPatterns.push(pattern);
        break; // Full pattern match
      } else {
        // Partial match - check if key words from pattern exist
        const patternWords = patternLower.replace(/\{[^}]+\}/g, '').split(/\s+/).filter((w) => w.length > 2);
        const matchingWords = patternWords.filter((word) => intentLower.includes(word));
        const partialScore = matchingWords.length / Math.max(patternWords.length, 1);
        if (partialScore > patternScore) {
          patternScore = partialScore;
          if (partialScore > 0.5) {
            matchedPatterns.push(pattern);
          }
        }
      }
    }
    
    score += patternWeight * patternScore;
    
    // 2. Check keywords (weight: 30%)
    const keywordWeight = 0.3;
    let keywordScore = 0;
    
    if (workflow.keywords.length > 0) {
      const matchingKeywords = workflow.keywords.filter((keyword) =>
        intentLower.includes(keyword.toLowerCase())
      );
      keywordScore = matchingKeywords.length / workflow.keywords.length;
    }
    
    score += keywordWeight * keywordScore;
    
    // 3. Check workflow usage success rate (weight: 20%)
    const successWeight = 0.2;
    let successScore = 0;
    
    if (workflow.usageCount > 0) {
      successScore = workflow.successCount / workflow.usageCount;
    } else {
      successScore = 0.5; // Neutral score for untested workflows
    }
    
    score += successWeight * successScore;
    
    // 4. Check parameter availability (weight: 10%)
    const paramWeight = 0.1;
    const missingParams: string[] = [];
    let paramScore = 1.0;
    
    for (const param of workflow.requiredParameters) {
      if (!(param in providedParameters)) {
        missingParams.push(param);
      }
    }
    
    if (workflow.requiredParameters.length > 0) {
      const availableParams = workflow.requiredParameters.length - missingParams.length;
      paramScore = availableParams / workflow.requiredParameters.length;
    }
    
    score += paramWeight * paramScore;
    
    return {
      score: Math.min(score, 1.0),
      matchedPatterns,
      requiredParametersMet: missingParams.length === 0,
      missingParameters: missingParams.length > 0 ? missingParams : undefined,
    };
  }

  /**
   * Get best matching workflow for user intent
   */
  static async getBestWorkflow(
    userIntent: string,
    providedParameters: Record<string, any> = {}
  ): Promise<WorkflowMatch | null> {
    const matches = await this.searchWorkflows(userIntent, providedParameters);
    return matches.length > 0 ? matches[0] : null;
  }

  // ==================== Workflow Execution Tracking ====================

  /**
   * Record a workflow execution
   */
  static async recordExecution(execution: WorkflowExecution): Promise<void> {
    try {
      const executions = await this.getAllExecutions();
      
      // Add new execution
      executions.push(execution);
      
      // Keep only recent executions
      if (executions.length > this.MAX_EXECUTIONS) {
        executions.sort((a, b) => b.startTime.getTime() - a.startTime.getTime());
        executions.splice(this.MAX_EXECUTIONS);
      }
      
      await this.saveAllExecutions(executions);
      
      // Update workflow statistics
      await this.updateWorkflowStats(execution);
      
      console.log(`[WorkflowStorage] Recorded execution: ${execution.workflowName} - ${execution.status}`);
    } catch (error) {
      console.error('[WorkflowStorage] Error recording execution:', error);
    }
  }

  /**
   * Update workflow statistics after execution
   */
  private static async updateWorkflowStats(execution: WorkflowExecution): Promise<void> {
    try {
      const workflow = await this.getWorkflow(execution.workflowId);
      if (!workflow) return;
      
      // Update usage count
      workflow.usageCount++;
      
      // Update success/failure count
      if (execution.status === 'COMPLETED') {
        workflow.successCount++;
      } else if (execution.status === 'FAILED') {
        workflow.failureCount++;
      } else if (execution.status === 'PARTIALLY_COMPLETED') {
        // Count as partial success based on completion rate
        if (execution.successRate >= 0.7) {
          workflow.successCount++;
        } else {
          workflow.failureCount++;
        }
      }
      
      // Update average execution time
      if (execution.executionTimeMs) {
        const totalTime = workflow.averageExecutionTimeMs * (workflow.usageCount - 1);
        workflow.averageExecutionTimeMs = (totalTime + execution.executionTimeMs) / workflow.usageCount;
      }
      
      // Update last used
      workflow.lastUsed = execution.startTime;
      
      await this.saveWorkflow(workflow);
    } catch (error) {
      console.error('[WorkflowStorage] Error updating workflow stats:', error);
    }
  }

  /**
   * Get all workflow executions
   */
  static async getAllExecutions(): Promise<WorkflowExecution[]> {
    try {
      const result = await chrome.storage.local.get(this.STORAGE_KEY_EXECUTIONS);
      const data = result[this.STORAGE_KEY_EXECUTIONS];
      
      if (!data || !Array.isArray(data)) {
        return [];
      }
      
      // Convert date strings back to Date objects
      return data.map((exec: any) => ({
        ...exec,
        startTime: new Date(exec.startTime),
        endTime: exec.endTime ? new Date(exec.endTime) : undefined,
        stepResults: exec.stepResults.map((step: any) => ({
          ...step,
          timestamp: new Date(step.timestamp),
        })),
      }));
    } catch (error) {
      console.error('[WorkflowStorage] Error getting executions:', error);
      return [];
    }
  }

  /**
   * Save all executions (internal)
   */
  private static async saveAllExecutions(executions: WorkflowExecution[]): Promise<void> {
    try {
      await chrome.storage.local.set({
        [this.STORAGE_KEY_EXECUTIONS]: executions,
      });
    } catch (error) {
      console.error('[WorkflowStorage] Error saving executions:', error);
      throw error;
    }
  }

  /**
   * Get executions for a specific workflow
   */
  static async getWorkflowExecutions(workflowId: string): Promise<WorkflowExecution[]> {
    try {
      const executions = await this.getAllExecutions();
      return executions.filter((e) => e.workflowId === workflowId);
    } catch (error) {
      console.error('[WorkflowStorage] Error getting workflow executions:', error);
      return [];
    }
  }

  // ==================== Workflow Creation & Learning ====================

  /**
   * Create a new workflow from a successful task execution
   * This is called after the agent successfully completes a new task
   */
  static async createWorkflowFromExecution(
    name: string,
    description: string,
    userIntent: string,
    steps: WorkflowStep[],
    category: Workflow['category'],
    agentType: Workflow['agentType'],
    requiredParameters: string[],
    tags: string[] = []
  ): Promise<Workflow> {
    try {
      // Extract intent patterns from user intent
      const intentPatterns = this.extractIntentPatterns(userIntent);
      
      // Extract keywords
      const keywords = this.extractKeywords(userIntent, steps);
      
      const workflow: Workflow = {
        id: `workflow_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        name,
        description,
        intentPatterns,
        keywords,
        steps,
        category,
        agentType,
        usageCount: 0,
        successCount: 0,
        failureCount: 0,
        averageExecutionTimeMs: 0,
        createdAt: new Date(),
        requiredParameters,
        version: 1,
        tags,
      };
      
      await this.saveWorkflow(workflow);
      
      console.log(`[WorkflowStorage] Created new workflow: ${name}`);
      return workflow;
    } catch (error) {
      console.error('[WorkflowStorage] Error creating workflow:', error);
      throw error;
    }
  }

  /**
   * Extract intent patterns from user intent
   */
  private static extractIntentPatterns(userIntent: string): string[] {
    const patterns: string[] = [];
    
    // Add the original intent
    patterns.push(userIntent.toLowerCase());
    
    // Try to generalize by replacing specific values with placeholders
    // e.g., "send email to john@example.com" -> "send email to {recipient}"
    const emailRegex = /\b[\w.-]+@[\w.-]+\.\w+\b/g;
    const nameRegex = /\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/g;
    const dateRegex = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g;
    const timeRegex = /\b\d{1,2}:\d{2}\s*(am|pm)?\b/gi;
    
    let generalized = userIntent.toLowerCase();
    generalized = generalized.replace(emailRegex, '{email}');
    generalized = generalized.replace(nameRegex, '{name}');
    generalized = generalized.replace(dateRegex, '{date}');
    generalized = generalized.replace(timeRegex, '{time}');
    
    if (generalized !== userIntent.toLowerCase()) {
      patterns.push(generalized);
    }
    
    return patterns;
  }

  /**
   * Extract keywords from intent and steps
   */
  private static extractKeywords(userIntent: string, steps: WorkflowStep[]): string[] {
    const keywords = new Set<string>();
    
    // Extract from intent
    const intentWords = userIntent.toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 3 && !this.isCommonWord(word));
    
    intentWords.forEach((word) => keywords.add(word));
    
    // Extract from step actions
    steps.forEach((step) => {
      const action = step.action.toLowerCase().replace(/_/g, ' ');
      action.split(/\s+/).forEach((word) => {
        if (word.length > 3 && !this.isCommonWord(word)) {
          keywords.add(word);
        }
      });
    });
    
    return Array.from(keywords);
  }

  /**
   * Check if word is a common word to filter out
   */
  private static isCommonWord(word: string): boolean {
    const commonWords = ['the', 'this', 'that', 'with', 'from', 'have', 'been', 'were', 'said', 'what', 'when', 'where', 'which', 'will', 'would', 'could', 'should'];
    return commonWords.includes(word.toLowerCase());
  }

  // ==================== Statistics & Analytics ====================

  /**
   * Get workflow statistics
   */
  static async getStatistics(): Promise<{
    totalWorkflows: number;
    totalExecutions: number;
    averageSuccessRate: number;
    mostUsedWorkflows: Array<{ workflow: Workflow; usageCount: number }>;
    recentlyCreated: Workflow[];
    topPerforming: Array<{ workflow: Workflow; successRate: number }>;
  }> {
    try {
      const workflows = await this.getAllWorkflows();
      const executions = await this.getAllExecutions();
      
      if (workflows.length === 0) {
        return {
          totalWorkflows: 0,
          totalExecutions: 0,
          averageSuccessRate: 0,
          mostUsedWorkflows: [],
          recentlyCreated: [],
          topPerforming: [],
        };
      }
      
      // Calculate average success rate
      let totalSuccessRate = 0;
      let workflowsWithUsage = 0;
      
      workflows.forEach((w) => {
        if (w.usageCount > 0) {
          totalSuccessRate += w.successCount / w.usageCount;
          workflowsWithUsage++;
        }
      });
      
      const averageSuccessRate = workflowsWithUsage > 0 ? totalSuccessRate / workflowsWithUsage : 0;
      
      // Most used workflows
      const mostUsedWorkflows = workflows
        .filter((w) => w.usageCount > 0)
        .map((workflow) => ({ workflow, usageCount: workflow.usageCount }))
        .sort((a, b) => b.usageCount - a.usageCount)
        .slice(0, 5);
      
      // Recently created
      const recentlyCreated = [...workflows]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 5);
      
      // Top performing
      const topPerforming = workflows
        .filter((w) => w.usageCount > 2) // Must have at least 3 uses
        .map((workflow) => ({
          workflow,
          successRate: workflow.successCount / workflow.usageCount,
        }))
        .sort((a, b) => b.successRate - a.successRate)
        .slice(0, 5);
      
      return {
        totalWorkflows: workflows.length,
        totalExecutions: executions.length,
        averageSuccessRate,
        mostUsedWorkflows,
        recentlyCreated,
        topPerforming,
      };
    } catch (error) {
      console.error('[WorkflowStorage] Error getting statistics:', error);
      return {
        totalWorkflows: 0,
        totalExecutions: 0,
        averageSuccessRate: 0,
        mostUsedWorkflows: [],
        recentlyCreated: [],
        topPerforming: [],
      };
    }
  }

  // ==================== Utility Methods ====================

  /**
   * Clear all workflows (for debugging/reset)
   */
  static async clearAllWorkflows(): Promise<void> {
    try {
      await chrome.storage.local.remove(this.STORAGE_KEY_WORKFLOWS);
      console.log('[WorkflowStorage] Cleared all workflows');
    } catch (error) {
      console.error('[WorkflowStorage] Error clearing workflows:', error);
      throw error;
    }
  }

  /**
   * Clear all executions (for debugging/reset)
   */
  static async clearAllExecutions(): Promise<void> {
    try {
      await chrome.storage.local.remove(this.STORAGE_KEY_EXECUTIONS);
      console.log('[WorkflowStorage] Cleared all executions');
    } catch (error) {
      console.error('[WorkflowStorage] Error clearing executions:', error);
      throw error;
    }
  }

  /**
   * Export workflows as JSON
   */
  static async exportWorkflows(): Promise<string> {
    const workflows = await this.getAllWorkflows();
    return JSON.stringify(workflows, null, 2);
  }

  /**
   * Import workflows from JSON
   */
  static async importWorkflows(jsonData: string): Promise<number> {
    try {
      const imported = JSON.parse(jsonData) as Workflow[];
      
      if (!Array.isArray(imported)) {
        throw new Error('Invalid workflow data format');
      }
      
      // Validate and save each workflow
      for (const workflow of imported) {
        // Regenerate ID to avoid conflicts
        workflow.id = `workflow_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        workflow.createdAt = new Date();
        await this.saveWorkflow(workflow);
      }
      
      console.log(`[WorkflowStorage] Imported ${imported.length} workflows`);
      return imported.length;
    } catch (error) {
      console.error('[WorkflowStorage] Error importing workflows:', error);
      throw error;
    }
  }
}
