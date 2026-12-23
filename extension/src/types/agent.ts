export interface AgentTask {
  id: string;
  type: 'CATEGORIZE' | 'SUMMARIZE' | 'DRAFT_REPLY' | 'GENERATE_BRIEF' | 'FILTER_SPAM';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  input: any;
  output?: any;
  error?: string;
  createdAt: Date;
  completedAt?: Date;
}

export interface AgentMemory {
  conversations: Map<string, ConversationMemory>;
  patterns: EmailPattern[];
  userFeedback: UserFeedback[];
}

export interface ConversationMemory {
  threadId: string;
  summary: string;
  keyPoints: string[];
  agreements: string[];
  nextSteps: string[];
  lastUpdated: Date;
}

export interface EmailPattern {
  type: 'SENDER' | 'SUBJECT' | 'CONTENT' | 'TIME';
  pattern: string;
  category: string;
  confidence: number;
  occurrences: number;
}

export interface UserFeedback {
  emailId: string;
  feedbackType: 'CATEGORY' | 'PRIORITY' | 'ACTION' | 'SPAM';
  original: string;
  corrected: string;
  timestamp: Date;
}

export interface ZypherTask {
  description: string;
  context: any;
  expectedOutput: string;
}

export interface BrowserUseTask {
  action: 'EXTRACT_EMAILS' | 'MARK_READ' | 'APPLY_LABEL' | 'ARCHIVE' | 'DELETE';
  parameters: any;
}

/**
 * Task execution history for learning and adaptation
 */
export interface TaskExecution {
  id: string;
  taskType: string; // e.g., 'CREATE_LABEL', 'REPLY_EMAIL', 'SETUP_MEETING', 'APPLY_LABEL', etc.
  description: string;
  action: string; // The specific action taken (e.g., 'click', 'type', 'extract')
  parameters: Record<string, any>; // Action parameters (selector, text, etc.)
  context: Record<string, any>; // Additional context (email provider, page state, etc.)
  status: 'SUCCESS' | 'FAILED';
  error?: string;
  attempts: number;
  alternativeMethods?: string[]; // Methods tried if primary failed
  successfulMethod?: string; // Which method eventually worked
  timestamp: Date;
  executionTimeMs: number;
  steps: TaskStep[];
}

export interface TaskStep {
  stepNumber: number;
  action: string;
  selector?: string;
  xpath?: string;
  text?: string;
  status: 'SUCCESS' | 'FAILED';
  error?: string;
  timestamp: Date;
  durationMs: number;
}

export interface TaskHistory {
  executions: TaskExecution[];
  lastUpdated: Date;
}

export interface SimilarTaskMatch {
  task: TaskExecution;
  similarityScore: number;
  matchingFields: string[];
}

/**
 * Workflow Definition - Reusable task sequences
 */
export interface Workflow {
  id: string;
  name: string;
  description: string;
  
  // Intent matching - used to detect when to use this workflow
  intentPatterns: string[]; // e.g., ["send mail to", "compose email", "email {recipient}"]
  keywords: string[]; // Keywords that trigger this workflow
  
  // Workflow steps - compatible with both agents
  steps: WorkflowStep[];
  
  // Metadata
  category: 'EMAIL_ACTION' | 'EMAIL_PROCESSING' | 'EMAIL_MANAGEMENT' | 'MEETING' | 'CUSTOM';
  agentType: 'ZYPHER' | 'BROWSER_USE' | 'HYBRID'; // Which agent(s) can execute this
  
  // Learning data
  usageCount: number;
  successCount: number;
  failureCount: number;
  averageExecutionTimeMs: number;
  lastUsed?: Date;
  createdAt: Date;
  
  // Execution context
  requiredParameters: string[]; // Parameters that must be provided at runtime
  optionalParameters?: string[];
  
  // Success criteria
  successConditions?: string[]; // Conditions that indicate success
  
  // Version control
  version: number;
  tags: string[];
}

/**
 * Workflow Step - Individual action in a workflow
 */
export interface WorkflowStep {
  stepNumber: number;
  action: string; // e.g., 'CLICK', 'TYPE', 'EXTRACT', 'ANALYZE', 'CATEGORIZE'
  agentType: 'ZYPHER' | 'BROWSER_USE'; // Which agent executes this step
  
  // For BrowserUse steps
  selector?: string;
  xpath?: string;
  text?: string;
  waitForElement?: boolean;
  waitTimeMs?: number;
  
  // For Zypher steps
  prompt?: string;
  expectedOutput?: string;
  
  // Common
  parameters?: Record<string, any>;
  retryOnFailure?: boolean;
  maxRetries?: number;
  fallbackStep?: WorkflowStep;
  
  description: string;
}

/**
 * Workflow Execution Instance
 */
export interface WorkflowExecution {
  id: string;
  workflowId: string;
  workflowName: string;
  userIntent: string;
  
  // Execution details
  parameters: Record<string, any>;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'PARTIALLY_COMPLETED';
  
  // Results
  startTime: Date;
  endTime?: Date;
  executionTimeMs?: number;
  completedSteps: number;
  totalSteps: number;
  stepResults: WorkflowStepResult[];
  
  // Output
  result?: any;
  error?: string;
  
  // Learning
  successRate: number; // For this execution (partial success possible)
}

/**
 * Result of a workflow step execution
 */
export interface WorkflowStepResult {
  stepNumber: number;
  status: 'SUCCESS' | 'FAILED' | 'SKIPPED';
  output?: any;
  error?: string;
  executionTimeMs: number;
  timestamp: Date;
  retryCount: number;
}

/**
 * Workflow Search Result
 */
export interface WorkflowMatch {
  workflow: Workflow;
  matchScore: number; // 0-1, how well the intent matches
  matchedPatterns: string[];
  requiredParametersMet: boolean;
  missingParameters?: string[];
}
