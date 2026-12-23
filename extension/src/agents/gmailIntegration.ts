/**
 * Gmail Integration
 * Complete integration of Zypher planning, Gmail tool adapter, and browser automation
 * This demonstrates how to use all components together for Gmail task automation
 */

import { ZypherAgent } from './zypherAgent';
import { GmailToolAdapter } from './gmailToolAdapter';
import { GmailTaskPlanner } from './gmailTaskPlanner';
import { BrowserUseAgent } from './browserUseAgent';
import { AutomationAgent } from './automationAgent';
import type { TaskExecutionResult } from './gmailTaskPlanner';

/**
 * Complete Gmail Automation System
 * Combines Zypher planning with browser automation and Gmail tool concepts
 */
export class GmailIntegration {
  private zypherAgent: ZypherAgent;
  private gmailToolAdapter: GmailToolAdapter;
  private gmailTaskPlanner: GmailTaskPlanner;
  private browserUseAgent: BrowserUseAgent;
  private automationAgent: AutomationAgent;

  constructor(anthropicApiKey: string, anthropicBaseUrl?: string) {
    // Initialize agents
    this.zypherAgent = new ZypherAgent(anthropicApiKey, anthropicBaseUrl);
    this.browserUseAgent = new BrowserUseAgent();
    this.automationAgent = new AutomationAgent();

    // Initialize adapters
    this.gmailToolAdapter = new GmailToolAdapter(
      this.browserUseAgent,
      this.automationAgent
    );

    // Initialize planner
    this.gmailTaskPlanner = new GmailTaskPlanner(
      this.zypherAgent,
      this.gmailToolAdapter,
      this.automationAgent
    );
  }

  /**
   * Initialize all components
   */
  async initialize(): Promise<void> {
    await this.zypherAgent.initialize();
    await this.browserUseAgent.initialize();
    await this.automationAgent.initialize();
    console.log('[GmailIntegration] All components initialized');
  }

  /**
   * Execute a natural language Gmail task
   * This is the main entry point - just describe what you want to do
   */
  async executeTask(taskDescription: string): Promise<TaskExecutionResult> {
    console.log(`[GmailIntegration] Executing task: ${taskDescription}`);

    try {
      // Step 1: Plan the task using Zypher
      console.log('[GmailIntegration] Step 1: Planning task...');
      const plan = await this.gmailTaskPlanner.planTask(taskDescription);

      console.log(`[GmailIntegration] Plan created with ${plan.steps.length} steps:`);
      plan.steps.forEach(step => {
        console.log(`  ${step.stepNumber}. ${step.description} (${step.tool || step.action})`);
      });

      // Step 2: Execute the plan
      console.log('[GmailIntegration] Step 2: Executing plan...');
      const result = await this.gmailTaskPlanner.executePlan(plan);

      console.log(`[GmailIntegration] Task completed: ${result.success ? 'SUCCESS' : 'FAILED'}`);
      console.log(`[GmailIntegration] Steps completed: ${result.stepsCompleted}/${result.stepsTotal}`);

      if (result.errors && result.errors.length > 0) {
        console.error('[GmailIntegration] Errors:', result.errors);
      }

      return result;
    } catch (error) {
      console.error('[GmailIntegration] Error executing task:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : String(error),
        stepsCompleted: 0,
        stepsTotal: 0,
        errors: [error instanceof Error ? error.message : String(error)],
      };
    }
  }

  /**
   * Get unread emails (direct tool access)
   */
  async getUnreadEmails(limit: number = 5): Promise<any> {
    return await this.gmailToolAdapter.executeTool({
      tool: 'get_unread_emails',
      parameters: { limit },
    });
  }

  /**
   * Delete an email (direct tool access)
   */
  async deleteEmail(emailId: string, reason: string): Promise<any> {
    return await this.gmailToolAdapter.executeTool({
      tool: 'delete_email',
      parameters: { email_id: emailId, reason },
    });
  }

  /**
   * Organize an email (direct tool access)
   */
  async organizeEmail(
    emailId: string,
    category: string,
    priority: string,
    shouldStar: boolean = false,
    labels: string[] = []
  ): Promise<any> {
    return await this.gmailToolAdapter.executeTool({
      tool: 'organize_email',
      parameters: {
        email_id: emailId,
        category,
        priority,
        should_star: shouldStar,
        labels,
      },
    });
  }

  /**
   * Save email draft (direct tool access)
   */
  async saveDraft(
    subject: string,
    body: string,
    recipient: string,
    threadInfo?: any
  ): Promise<any> {
    return await this.gmailToolAdapter.executeTool({
      tool: 'save_email_draft',
      parameters: {
        subject,
        body,
        recipient,
        thread_info: threadInfo,
      },
    });
  }

  /**
   * Empty trash (direct tool access)
   */
  async emptyTrash(): Promise<any> {
    return await this.gmailToolAdapter.executeTool({
      tool: 'empty_gmail_trash',
      parameters: {},
    });
  }

  /**
   * Categorize emails using Zypher
   */
  async categorizeEmails(emails: any[]): Promise<any[]> {
    return await this.zypherAgent.categorizeEmails(emails);
  }

  /**
   * Example: Complete email processing workflow
   * Similar to the Python CrewAI workflow
   */
  async processEmailsWorkflow(limit: number = 5): Promise<{
    fetched: any[];
    categorized: any[];
    organized: any[];
    deleted: any[];
  }> {
    console.log('[GmailIntegration] Starting email processing workflow...');

    // Step 1: Get unread emails
    const fetchResult = await this.getUnreadEmails(limit);
    if (!fetchResult.success) {
      throw new Error('Failed to fetch emails');
    }
    const emails = fetchResult.data || [];

    console.log(`[GmailIntegration] Fetched ${emails.length} emails`);

    // Step 2: Categorize emails
    const categorized = await this.categorizeEmails(emails);
    console.log(`[GmailIntegration] Categorized ${categorized.length} emails`);

    // Step 3: Organize emails
    const organized: any[] = [];
    for (const email of categorized) {
      const orgResult = await this.organizeEmail(
        email.id,
        email.category || 'OTHER',
        email.priority || 'MEDIUM',
        email.shouldStar || false,
        email.labels || []
      );
      if (orgResult.success) {
        organized.push(orgResult.data);
      }
    }
    console.log(`[GmailIntegration] Organized ${organized.length} emails`);

    // Step 4: Delete low-priority emails
    const deleted: any[] = [];
    for (const email of categorized) {
      if (email.priority === 'LOW' && email.category === 'SPAM') {
        const delResult = await this.deleteEmail(email.id, 'Low priority spam');
        if (delResult.success) {
          deleted.push(delResult.data);
        }
      }
    }
    console.log(`[GmailIntegration] Deleted ${deleted.length} emails`);

    return {
      fetched: emails,
      categorized,
      organized,
      deleted,
    };
  }
}

/**
 * Example usage:
 * 
 * const gmail = new GmailIntegration(anthropicApiKey);
 * await gmail.initialize();
 * 
 * // Natural language task
 * await gmail.executeTask("Delete all spam emails from the last week");
 * 
 * // Or use direct tools
 * const emails = await gmail.getUnreadEmails(10);
 * await gmail.organizeEmail(emails[0].id, "PERSONAL", "HIGH", true, ["IMPORTANT"]);
 * 
 * // Or run complete workflow
 * const result = await gmail.processEmailsWorkflow(20);
 */
