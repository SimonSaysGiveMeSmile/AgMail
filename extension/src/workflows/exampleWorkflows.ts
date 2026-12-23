import type { Workflow } from '../types/agent';

/**
 * Example Workflows
 * These demonstrate how to create workflows for common tasks
 */

/**
 * Example 1: Send Email Workflow
 * A hybrid workflow that uses both agents
 */
export const sendEmailWorkflow: Workflow = {
  id: 'workflow_send_email_001',
  name: 'Send Email',
  description: 'Compose and send an email to a recipient',
  
  intentPatterns: [
    'send email to {recipient}',
    'send mail to {recipient}',
    'compose email to {recipient}',
    'email {recipient}',
  ],
  
  keywords: ['send', 'email', 'compose', 'mail', 'recipient'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'CLICK',
      agentType: 'BROWSER_USE',
      selector: 'div[role="button"][gh="cm"]', // Gmail compose button
      description: 'Click compose button',
      retryOnFailure: true,
      maxRetries: 2,
      waitForElement: true,
      waitTimeMs: 1000,
    },
    {
      stepNumber: 2,
      action: 'TYPE',
      agentType: 'BROWSER_USE',
      selector: 'input[aria-label="To"]',
      text: '{recipient}',
      description: 'Enter recipient email',
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 3,
      action: 'TYPE',
      agentType: 'BROWSER_USE',
      selector: 'input[name="subjectbox"]',
      text: '{subject}',
      description: 'Enter email subject',
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 4,
      action: 'TYPE',
      agentType: 'BROWSER_USE',
      selector: 'div[aria-label="Message Body"]',
      text: '{content}',
      description: 'Enter email content',
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 5,
      action: 'CLICK',
      agentType: 'BROWSER_USE',
      selector: 'div[role="button"][aria-label*="Send"]',
      description: 'Click send button',
      retryOnFailure: true,
      maxRetries: 2,
    },
  ],
  
  category: 'EMAIL_ACTION',
  agentType: 'BROWSER_USE',
  
  requiredParameters: ['recipient', 'subject', 'content'],
  optionalParameters: ['cc', 'bcc'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['email', 'send', 'compose', 'communication'],
};

/**
 * Example 2: Categorize and Label Emails Workflow
 * A hybrid workflow combining AI categorization with browser actions
 */
export const categorizeAndLabelWorkflow: Workflow = {
  id: 'workflow_categorize_label_001',
  name: 'Categorize and Label Emails',
  description: 'Extract emails, categorize them with AI, and apply labels',
  
  intentPatterns: [
    'categorize emails',
    'organize emails',
    'label my emails',
    'sort emails by category',
  ],
  
  keywords: ['categorize', 'organize', 'label', 'sort', 'emails'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'EXTRACT_EMAILS',
      agentType: 'BROWSER_USE',
      description: 'Extract emails from inbox',
      parameters: { maxCount: 50 },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 2,
      action: 'CATEGORIZE',
      agentType: 'ZYPHER',
      description: 'Categorize emails using AI',
      retryOnFailure: true,
      maxRetries: 1,
    },
    {
      stepNumber: 3,
      action: 'APPLY_LABEL',
      agentType: 'BROWSER_USE',
      description: 'Apply category labels to emails',
      parameters: { label: '{category}' },
      retryOnFailure: true,
      maxRetries: 2,
    },
  ],
  
  category: 'EMAIL_PROCESSING',
  agentType: 'HYBRID',
  
  requiredParameters: [],
  optionalParameters: ['maxCount', 'categories'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['categorize', 'organize', 'label', 'ai', 'automation'],
};

/**
 * Example 3: Archive Old Emails Workflow
 * A simple BrowserUse workflow
 */
export const archiveOldEmailsWorkflow: Workflow = {
  id: 'workflow_archive_old_001',
  name: 'Archive Old Emails',
  description: 'Archive emails older than a specified date',
  
  intentPatterns: [
    'archive old emails',
    'archive emails older than {date}',
    'clean up old emails',
  ],
  
  keywords: ['archive', 'old', 'emails', 'cleanup', 'organize'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'EXTRACT_EMAILS',
      agentType: 'BROWSER_USE',
      description: 'Extract all emails',
      parameters: { maxCount: 100 },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 2,
      action: 'ARCHIVE',
      agentType: 'BROWSER_USE',
      description: 'Archive each old email',
      parameters: { emailId: '{emailId}' },
      retryOnFailure: true,
      maxRetries: 2,
    },
  ],
  
  category: 'EMAIL_MANAGEMENT',
  agentType: 'BROWSER_USE',
  
  requiredParameters: ['cutoffDate'],
  optionalParameters: ['maxCount'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['archive', 'cleanup', 'management', 'automation'],
};

/**
 * Example 4: Generate Daily Brief Workflow
 * A Zypher-only workflow for AI analysis
 */
export const dailyBriefWorkflow: Workflow = {
  id: 'workflow_daily_brief_001',
  name: 'Generate Daily Email Brief',
  description: 'Extract and analyze emails to create a daily brief',
  
  intentPatterns: [
    'generate daily brief',
    'create email summary',
    'summarize my emails',
    'daily email report',
  ],
  
  keywords: ['brief', 'summary', 'daily', 'report', 'analyze'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'EXTRACT_EMAILS',
      agentType: 'BROWSER_USE',
      description: 'Extract recent emails',
      parameters: { maxCount: 50 },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 2,
      action: 'CATEGORIZE',
      agentType: 'ZYPHER',
      description: 'Categorize extracted emails',
      retryOnFailure: true,
      maxRetries: 1,
    },
    {
      stepNumber: 3,
      action: 'GENERATE_BRIEF',
      agentType: 'ZYPHER',
      description: 'Generate daily brief from categorized emails',
      retryOnFailure: true,
      maxRetries: 1,
    },
  ],
  
  category: 'EMAIL_PROCESSING',
  agentType: 'HYBRID',
  
  requiredParameters: [],
  optionalParameters: ['maxCount', 'dateRange'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['brief', 'summary', 'daily', 'ai', 'analysis'],
};

/**
 * Example 5: Auto-Reply to Specific Sender Workflow
 * A hybrid workflow with AI-generated replies
 */
export const autoReplyWorkflow: Workflow = {
  id: 'workflow_auto_reply_001',
  name: 'Auto-Reply to Sender',
  description: 'Automatically draft and send a reply to emails from a specific sender',
  
  intentPatterns: [
    'auto reply to {sender}',
    'reply to emails from {sender}',
    'respond to {sender}',
  ],
  
  keywords: ['reply', 'respond', 'auto', 'sender', 'email'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'GET_EMAIL_DETAILS',
      agentType: 'BROWSER_USE',
      description: 'Get email details',
      parameters: { emailId: '{emailId}' },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 2,
      action: 'DRAFT_REPLY',
      agentType: 'ZYPHER',
      description: 'Generate reply using AI',
      parameters: { tone: 'PROFESSIONAL' },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 3,
      action: 'CLICK',
      agentType: 'BROWSER_USE',
      selector: 'div[role="button"][aria-label*="Reply"]',
      description: 'Click reply button',
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 4,
      action: 'TYPE',
      agentType: 'BROWSER_USE',
      selector: 'div[aria-label="Message Body"]',
      text: '{step_2_output.content}',
      description: 'Type the AI-generated reply',
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 5,
      action: 'CLICK',
      agentType: 'BROWSER_USE',
      selector: 'div[role="button"][aria-label*="Send"]',
      description: 'Send the reply',
      retryOnFailure: true,
      maxRetries: 2,
    },
  ],
  
  category: 'EMAIL_ACTION',
  agentType: 'HYBRID',
  
  requiredParameters: ['emailId'],
  optionalParameters: ['tone', 'context'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['reply', 'auto', 'ai', 'communication', 'automation'],
};

/**
 * Example 6: Scan Mailbox and Store as JSON Workflow
 * Scans entire mailbox and stores emails as JSON files
 */
export const scanMailboxWorkflow: Workflow = {
  id: 'workflow_scan_mailbox_001',
  name: 'Scan Mailbox and Store as JSON',
  description: 'Scan through entire mailbox (or specified mailbox) and store emails as JSON files',
  
  intentPatterns: [
    'scan my mailbox',
    'scan mailbox',
    'scan my inbox',
    'scan inbox',
    'scan {mailbox}',
    'export my emails',
    'backup my emails',
  ],
  
  keywords: ['scan', 'mailbox', 'inbox', 'export', 'backup', 'store', 'json'],
  
  steps: [
    {
      stepNumber: 1,
      action: 'EXTRACT_EMAILS',
      agentType: 'BROWSER_USE',
      description: 'Extract emails from mailbox',
      parameters: { 
        maxCount: 1000, // Large number to get all emails
        includeDetails: true,
      },
      retryOnFailure: true,
      maxRetries: 2,
    },
    {
      stepNumber: 2,
      action: 'CATEGORIZE',
      agentType: 'ZYPHER',
      description: 'Categorize extracted emails with AI',
      retryOnFailure: true,
      maxRetries: 1,
    },
    {
      stepNumber: 3,
      action: 'SAVE_MAILBOX_SCAN',
      agentType: 'BROWSER_USE',
      description: 'Save emails as JSON files in storage',
      parameters: {
        mailbox: '{mailbox}',
      },
      retryOnFailure: true,
      maxRetries: 1,
    },
  ],
  
  category: 'EMAIL_PROCESSING',
  agentType: 'HYBRID',
  
  requiredParameters: [],
  optionalParameters: ['mailbox', 'maxCount'],
  
  usageCount: 0,
  successCount: 0,
  failureCount: 0,
  averageExecutionTimeMs: 0,
  createdAt: new Date(),
  
  version: 1,
  tags: ['scan', 'mailbox', 'export', 'backup', 'json', 'storage'],
};

/**
 * Get all example workflows
 */
export function getAllExampleWorkflows(): Workflow[] {
  return [
    sendEmailWorkflow,
    categorizeAndLabelWorkflow,
    archiveOldEmailsWorkflow,
    dailyBriefWorkflow,
    autoReplyWorkflow,
    scanMailboxWorkflow,
  ];
}

/**
 * Load example workflows into storage
 * Use this to initialize the system with pre-built workflows
 */
export async function loadExampleWorkflows(): Promise<void> {
  const { WorkflowStorageService } = await import('./workflowStorage');
  
  const workflows = getAllExampleWorkflows();
  
  for (const workflow of workflows) {
    await WorkflowStorageService.saveWorkflow(workflow);
  }
  
  console.log(`[ExampleWorkflows] Loaded ${workflows.length} example workflows`);
}
