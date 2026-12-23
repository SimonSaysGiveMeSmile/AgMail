import type {
  Workflow,
  WorkflowExecution,
  WorkflowStep,
  WorkflowStepResult,
} from '../types/agent';
import { WorkflowStorageService } from './workflowStorage';
import { StorageService } from '../utils/storage';
import type { CategorizedEmail } from '../types/email';

/**
 * Workflow Executor Service
 * Executes workflows using appropriate agents (Zypher or BrowserUse)
 */
export class WorkflowExecutor {
  private zypherAgent: any;
  private browserUseAgent: any;

  constructor(zypherAgent?: any, browserUseAgent?: any) {
    this.zypherAgent = zypherAgent;
    this.browserUseAgent = browserUseAgent;
  }

  /**
   * Set agent instances
   */
  setAgents(zypherAgent: any, browserUseAgent: any): void {
    this.zypherAgent = zypherAgent;
    this.browserUseAgent = browserUseAgent;
  }

  /**
   * Execute a workflow
   */
  async executeWorkflow(
    workflow: Workflow,
    parameters: Record<string, any>,
    userIntent: string
  ): Promise<WorkflowExecution> {
    const executionId = `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const startTime = new Date();
    
    console.log(`[WorkflowExecutor] Starting execution of workflow: ${workflow.name}`);
    console.log(`[WorkflowExecutor] Parameters:`, parameters);
    
    const execution: WorkflowExecution = {
      id: executionId,
      workflowId: workflow.id,
      workflowName: workflow.name,
      userIntent,
      parameters,
      status: 'IN_PROGRESS',
      startTime,
      completedSteps: 0,
      totalSteps: workflow.steps.length,
      stepResults: [],
      successRate: 0,
    };

    try {
      // Validate required parameters
      const missingParams = workflow.requiredParameters.filter(
        (param) => !(param in parameters)
      );
      
      if (missingParams.length > 0) {
        throw new Error(`Missing required parameters: ${missingParams.join(', ')}`);
      }

      // Execute each step
      for (const step of workflow.steps) {
        const stepResult = await this.executeStep(step, parameters, execution);
        execution.stepResults.push(stepResult);
        
        if (stepResult.status === 'SUCCESS') {
          execution.completedSteps++;
        } else if (stepResult.status === 'FAILED' && !step.retryOnFailure) {
          // If step failed and no retry, stop execution
          console.error(`[WorkflowExecutor] Step ${step.stepNumber} failed, stopping execution`);
          break;
        }
      }

      // Calculate success rate
      execution.successRate = execution.completedSteps / execution.totalSteps;
      
      // Determine final status
      if (execution.completedSteps === execution.totalSteps) {
        execution.status = 'COMPLETED';
      } else if (execution.completedSteps > 0) {
        execution.status = 'PARTIALLY_COMPLETED';
      } else {
        execution.status = 'FAILED';
      }

      // Get final result from last successful step
      const lastSuccessfulStep = execution.stepResults
        .reverse()
        .find((s) => s.status === 'SUCCESS');
      
      if (lastSuccessfulStep) {
        execution.result = lastSuccessfulStep.output;
      }

    } catch (error) {
      console.error('[WorkflowExecutor] Workflow execution error:', error);
      execution.status = 'FAILED';
      execution.error = error instanceof Error ? error.message : String(error);
    } finally {
      // Record completion time
      execution.endTime = new Date();
      execution.executionTimeMs = execution.endTime.getTime() - startTime.getTime();
      
      // Save execution to storage
      await WorkflowStorageService.recordExecution(execution);
      
      console.log(`[WorkflowExecutor] Workflow execution ${execution.status}: ${workflow.name}`);
      console.log(`[WorkflowExecutor] Completed ${execution.completedSteps}/${execution.totalSteps} steps in ${execution.executionTimeMs}ms`);
    }

    return execution;
  }

  /**
   * Execute a single workflow step
   */
  private async executeStep(
    step: WorkflowStep,
    parameters: Record<string, any>,
    execution: WorkflowExecution
  ): Promise<WorkflowStepResult> {
    const startTime = Date.now();
    let retryCount = 0;
    const maxRetries = step.maxRetries || 2;
    
    console.log(`[WorkflowExecutor] Executing step ${step.stepNumber}: ${step.action} (${step.agentType})`);

    let result: WorkflowStepResult = {
      stepNumber: step.stepNumber,
      status: 'FAILED',
      error: 'Not executed',
      executionTimeMs: 0,
      timestamp: new Date(),
      retryCount: 0,
    };

    // Retry loop
    while (retryCount <= maxRetries) {
      try {
        // Replace parameter placeholders in step
        const resolvedStep = this.resolveStepParameters(step, parameters);
        
        // Execute based on agent type
        let output: any;
        
        if (step.agentType === 'ZYPHER') {
          output = await this.executeZypherStep(resolvedStep, parameters);
        } else if (step.agentType === 'BROWSER_USE') {
          output = await this.executeBrowserUseStep(resolvedStep, parameters);
        } else {
          throw new Error(`Unknown agent type: ${step.agentType}`);
        }

        // Success!
        result = {
          stepNumber: step.stepNumber,
          status: 'SUCCESS',
          output,
          executionTimeMs: Date.now() - startTime,
          timestamp: new Date(),
          retryCount,
        };
        
        // Store output for next steps
        parameters[`step_${step.stepNumber}_output`] = output;
        
        console.log(`[WorkflowExecutor] Step ${step.stepNumber} completed successfully`);
        break;

      } catch (error) {
        console.error(`[WorkflowExecutor] Step ${step.stepNumber} failed (attempt ${retryCount + 1}/${maxRetries + 1}):`, error);
        
        retryCount++;
        
        if (retryCount > maxRetries) {
          // Max retries reached
          if (step.fallbackStep) {
            console.log(`[WorkflowExecutor] Using fallback step for step ${step.stepNumber}`);
            return await this.executeStep(step.fallbackStep, parameters, execution);
          }
          
          result = {
            stepNumber: step.stepNumber,
            status: 'FAILED',
            error: error instanceof Error ? error.message : String(error),
            executionTimeMs: Date.now() - startTime,
            timestamp: new Date(),
            retryCount,
          };
        } else if (step.retryOnFailure) {
          // Wait before retry
          await new Promise((resolve) => setTimeout(resolve, 1000 * retryCount));
        } else {
          // No retry, fail immediately
          result = {
            stepNumber: step.stepNumber,
            status: 'FAILED',
            error: error instanceof Error ? error.message : String(error),
            executionTimeMs: Date.now() - startTime,
            timestamp: new Date(),
            retryCount,
          };
          break;
        }
      }
    }

    return result;
  }

  /**
   * Resolve parameter placeholders in step
   */
  private resolveStepParameters(
    step: WorkflowStep,
    parameters: Record<string, any>
  ): WorkflowStep {
    const resolved = { ...step };
    
    // Helper function to replace placeholders in string
    const replacePlaceholders = (text: string): string => {
      return text.replace(/\{([^}]+)\}/g, (match, paramName) => {
        if (paramName in parameters) {
          return String(parameters[paramName]);
        }
        return match; // Keep placeholder if parameter not found
      });
    };
    
    // Replace in common fields
    if (resolved.text) {
      resolved.text = replacePlaceholders(resolved.text);
    }
    
    if (resolved.selector) {
      resolved.selector = replacePlaceholders(resolved.selector);
    }
    
    if (resolved.xpath) {
      resolved.xpath = replacePlaceholders(resolved.xpath);
    }
    
    if (resolved.prompt) {
      resolved.prompt = replacePlaceholders(resolved.prompt);
    }
    
    // Replace in parameters object
    if (resolved.parameters) {
      resolved.parameters = JSON.parse(
        replacePlaceholders(JSON.stringify(resolved.parameters))
      );
    }
    
    return resolved;
  }

  /**
   * Execute a Zypher agent step
   */
  private async executeZypherStep(
    step: WorkflowStep,
    parameters: Record<string, any>
  ): Promise<any> {
    if (!this.zypherAgent) {
      throw new Error('Zypher agent not initialized');
    }

    // Map common actions to Zypher methods
    switch (step.action.toUpperCase()) {
      case 'CATEGORIZE':
      case 'CATEGORIZE_EMAIL':
        // Check for emails from previous step output or parameters
        let emailsToCategorize: any[] = [];
        
        if (parameters.step_1_output?.emails) {
          emailsToCategorize = parameters.step_1_output.emails;
        } else if (parameters.emails) {
          emailsToCategorize = Array.isArray(parameters.emails) ? parameters.emails : [parameters.emails];
        } else if (parameters.email) {
          emailsToCategorize = [parameters.email];
        } else {
          throw new Error('Email(s) parameter required for categorization');
        }

        // Categorize emails (handles both single and multiple)
        if (emailsToCategorize.length === 1) {
          const categorized = await this.zypherAgent.categorizeEmail(emailsToCategorize[0]);
          return { categorized: [categorized], emails: [categorized] };
        } else {
          const categorized = await this.zypherAgent.categorizeEmails(emailsToCategorize);
          return { categorized, emails: categorized };
        }

      case 'DRAFT_REPLY':
      case 'COMPOSE_REPLY':
        if (parameters.email) {
          const tone = parameters.tone || 'PROFESSIONAL';
          const context = parameters.context;
          return await this.zypherAgent.draftReply(parameters.email, tone, context);
        }
        throw new Error('Email parameter required for draft reply');

      case 'SUMMARIZE':
      case 'BUILD_THREAD_SUMMARY':
        if (parameters.emails) {
          return await this.zypherAgent.buildThreadSummary(parameters.emails);
        }
        throw new Error('Emails parameter required for summarization');

      case 'GENERATE_BRIEF':
      case 'DAILY_BRIEF':
        if (parameters.emails) {
          return await this.zypherAgent.generateDailyBrief(parameters.emails);
        }
        throw new Error('Emails parameter required for daily brief');

      case 'ANALYZE':
      case 'CUSTOM_ANALYSIS':
        // For custom prompts
        if (step.prompt) {
          // Use the underlying Claude client if available
          const message = await this.zypherAgent.client.messages.create({
            model: 'claude-sonnet-4-5-20250929',
            max_tokens: 2048,
            messages: [{ role: 'user', content: step.prompt }],
          });
          const response = message.content[0];
          return response.type === 'text' ? response.text : null;
        }
        throw new Error('Prompt required for custom analysis');

      default:
        throw new Error(`Unknown Zypher action: ${step.action}`);
    }
  }

  /**
   * Execute a BrowserUse agent step
   */
  private async executeBrowserUseStep(
    step: WorkflowStep,
    parameters: Record<string, any>
  ): Promise<any> {
    if (!this.browserUseAgent) {
      throw new Error('BrowserUse agent not initialized');
    }

    // Map common actions to BrowserUse methods
    switch (step.action.toUpperCase()) {
      case 'EXTRACT_EMAILS':
        const maxCount = step.parameters?.maxCount || parameters.maxCount || 50;
        const includeDetails = step.parameters?.includeDetails || parameters.includeDetails || false;
        
        // Use processEmailsSequentially if details are needed, otherwise use extractEmails
        let emails;
        if (includeDetails && this.browserUseAgent.processEmailsSequentially) {
          emails = await this.browserUseAgent.processEmailsSequentially(maxCount, includeDetails);
        } else {
          emails = await this.browserUseAgent.extractEmails(maxCount);
        }
        
        return { emails, count: emails.length };

      case 'GET_EMAIL_DETAILS':
        if (parameters.emailId) {
          return await this.browserUseAgent.getEmailDetails(parameters.emailId);
        }
        throw new Error('Email ID required for getting details');

      case 'MARK_READ':
      case 'MARK_AS_READ':
        if (parameters.emailId) {
          return await this.browserUseAgent.markAsRead(parameters.emailId);
        }
        throw new Error('Email ID required for marking as read');

      case 'APPLY_LABEL':
        if (parameters.emailId && (parameters.label || step.parameters?.label)) {
          const label = parameters.label || step.parameters?.label;
          return await this.browserUseAgent.applyLabel(parameters.emailId, label);
        }
        throw new Error('Email ID and label required for applying label');

      case 'ARCHIVE':
      case 'ARCHIVE_EMAIL':
        if (parameters.emailId) {
          return await this.browserUseAgent.archiveEmail(parameters.emailId);
        }
        throw new Error('Email ID required for archiving');

      case 'DELETE':
      case 'DELETE_EMAIL':
        if (parameters.emailId) {
          return await this.browserUseAgent.deleteEmail(parameters.emailId);
        }
        throw new Error('Email ID required for deleting');

      case 'CLICK':
        // Generic browser action via content script
        if (step.selector || step.xpath) {
          return await this.sendBrowserAction('CLICK', {
            selector: step.selector,
            xpath: step.xpath,
          });
        }
        throw new Error('Selector or XPath required for click action');

      case 'TYPE':
      case 'INPUT':
        if ((step.selector || step.xpath) && step.text) {
          return await this.sendBrowserAction('TYPE', {
            selector: step.selector,
            xpath: step.xpath,
            text: step.text,
          });
        }
        throw new Error('Selector/XPath and text required for type action');

      case 'WAIT':
        const waitTime = step.waitTimeMs || step.parameters?.waitTimeMs || 1000;
        await new Promise((resolve) => setTimeout(resolve, waitTime));
        return { success: true, waited: waitTime };

      case 'SAVE_MAILBOX_SCAN':
        // Get emails from previous step output or parameters
        let emailsToSave: CategorizedEmail[] = [];
        
        // Priority: Get categorized emails from step 2 (CATEGORIZE step)
        if (parameters.step_2_output?.categorized) {
          emailsToSave = parameters.step_2_output.categorized;
        } else if (parameters.step_2_output?.emails) {
          emailsToSave = parameters.step_2_output.emails;
        } else if (parameters.step_1_output?.emails) {
          // Fallback to raw emails from step 1 if step 2 didn't categorize
          emailsToSave = parameters.step_1_output.emails as CategorizedEmail[];
        } else if (parameters.emails) {
          emailsToSave = Array.isArray(parameters.emails) ? parameters.emails : [parameters.emails];
        } else {
          throw new Error('No emails found to save. Ensure EXTRACT_EMAILS and CATEGORIZE steps completed successfully.');
        }

        // Get mailbox name from parameters or step parameters
        const mailbox = step.parameters?.mailbox || parameters.mailbox || 'inbox';
        
        // Save mailbox scan
        const saveResult = await StorageService.saveMailboxScan(emailsToSave, {
          mailbox,
          scanDate: new Date(),
          totalEmails: emailsToSave.length,
        });

        return {
          success: true,
          savedCount: saveResult.savedCount,
          scanId: saveResult.fileKeys[saveResult.fileKeys.length - 1],
          fileName: `mailbox-scan-${mailbox}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        };

      default:
        throw new Error(`Unknown BrowserUse action: ${step.action}`);
    }
  }

  /**
   * Send browser action to content script
   */
  private async sendBrowserAction(
    action: string,
    params: Record<string, any>
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          reject(new Error('No active tab found'));
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action, ...params },
          (response) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (response?.success) {
              resolve(response);
            } else {
              reject(new Error(response?.error || 'Browser action failed'));
            }
          }
        );
      });
    });
  }

  /**
   * Execute workflow by ID
   */
  async executeWorkflowById(
    workflowId: string,
    parameters: Record<string, any>,
    userIntent: string
  ): Promise<WorkflowExecution> {
    const workflow = await WorkflowStorageService.getWorkflow(workflowId);
    
    if (!workflow) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }
    
    return await this.executeWorkflow(workflow, parameters, userIntent);
  }

  /**
   * Find and execute best matching workflow
   */
  async findAndExecuteWorkflow(
    userIntent: string,
    parameters: Record<string, any> = {}
  ): Promise<WorkflowExecution | null> {
    console.log(`[WorkflowExecutor] Searching for workflow matching: "${userIntent}"`);
    
    // Search for matching workflows
    const match = await WorkflowStorageService.getBestWorkflow(userIntent, parameters);
    
    if (!match) {
      console.log('[WorkflowExecutor] No matching workflow found');
      return null;
    }
    
    if (!match.requiredParametersMet) {
      console.warn(
        `[WorkflowExecutor] Found workflow "${match.workflow.name}" but missing parameters:`,
        match.missingParameters
      );
      return null;
    }
    
    console.log(
      `[WorkflowExecutor] Found matching workflow: "${match.workflow.name}" (score: ${match.matchScore.toFixed(2)})`
    );
    
    // Execute the workflow
    return await this.executeWorkflow(match.workflow, parameters, userIntent);
  }
}
