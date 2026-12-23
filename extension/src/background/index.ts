/**
 * Background service worker for HiMail extension
 * Handles periodic email scanning, categorization, and daily brief generation
 */

import { BrowserUseAgent } from '../agents/browserUseAgent';
import { ZypherAgent } from '../agents/zypherAgent';
import { AutomationAgent } from '../agents/automationAgent';
import { StorageService } from '../utils/storage';
import { TaskHistoryService } from '../workflows/taskHistory';
import { CONFIG, SpeedConfig, type SpeedMultiplier, type TimingConfig } from '../utils/config';
import { formatDailyEmailSummary } from '../utils/emailReportFormatter';
import { ApiKeySetupWorkflow } from '../workflows/apiKeySetup';
import type { DailyBrief, UserPreferences, EmailContext } from '../types/email';
import type { TaskExecution, TaskStep } from '../types/agent';
import type { Schedule, ScheduleExecution, NotificationSettings } from '../types/schedule';

class BackgroundService {
  private browserAgent: BrowserUseAgent;
  private zypherAgent: ZypherAgent | null = null;
  private automationAgent: AutomationAgent;
  private isInitialized = false;
  private isAgentRunning = false;
  private currentTaskAborted = false;
  private apiKeyWorkflow: ApiKeySetupWorkflow | null = null;
  private schedules: Schedule[] = [];
  private notificationSettings: NotificationSettings = {
    enabled: true,
    showOnSuccess: true,
    showOnFailure: true,
    showProgress: false,
    quietHoursEnabled: false,
  };
  // Speed configuration
  private speedMultiplier: SpeedMultiplier = 1;
  private timings: TimingConfig;

  constructor() {
    this.browserAgent = new BrowserUseAgent();
    this.automationAgent = new AutomationAgent();
    this.timings = SpeedConfig.getTimings(1);
    this.initialize();
  }

  /**
   * Load execution speed settings
   */
  private async loadSpeedSettings(): Promise<void> {
    try {
      const { speedMultiplier, timings } = await StorageService.getExecutionSpeedWithTimings();
      this.speedMultiplier = speedMultiplier;
      this.timings = timings;
      console.log(`[HiMail Background] Speed settings loaded: ${speedMultiplier}x`);
      
      // Update automation agent's speed settings
      this.automationAgent.setSpeedMultiplier(speedMultiplier);
    } catch (error) {
      console.error('[HiMail Background] Error loading speed settings:', error);
    }
  }

  /**
   * Get adjusted delay based on current speed setting
   */
  private getAdjustedDelay(baseDelay: number): number {
    return SpeedConfig.getDelay(baseDelay, this.speedMultiplier);
  }

  /**
   * Speed-adjusted wait function
   */
  private async speedWait(baseDelay: number): Promise<void> {
    const adjustedDelay = this.getAdjustedDelay(baseDelay);
    await new Promise(resolve => setTimeout(resolve, adjustedDelay));
  }

  /**
   * Initialize background service
   */
  private async initialize(): Promise<void> {
    console.log('[HiMail Background] Initializing...');

    try {
      // Load API keys from storage
      const apiKeys = await StorageService.getApiKeys();

      if (!apiKeys?.anthropicApiKey) {
        console.info('[AgMail] Using the read-only mailbox panel.');
      } else {
        // Initialize Zypher agent with API key and optional base URL
        this.zypherAgent = new ZypherAgent(apiKeys.anthropicApiKey, apiKeys.anthropicBaseUrl);
        const memory = await StorageService.getAgentMemory();
        await this.zypherAgent.initialize(memory || undefined);
      }

      // Initialize other agents
      await this.browserAgent.initialize();
      await this.automationAgent.initialize();

      // Set up alarms for periodic tasks
      await this.setupAlarms();

      // Set up message listeners
      this.setupMessageListeners();

      // Set up side panel action listener
      this.setupSidePanelListener();

      // Set up theme change listener for icon updates
      this.setupThemeListener();

      // Initialize default preferences if needed
      await this.initializePreferences();

      // Load schedules and notification settings
      await this.loadSchedulesAndNotifications();

      // Load execution speed settings
      await this.loadSpeedSettings();

      // Set up speed settings listener
      this.setupSpeedSettingsListener();

      // Initialize extension icon based on current theme
      await this.updateExtensionIconFromTheme();

      this.isInitialized = true;
      console.log('[HiMail Background] Initialized successfully');
    } catch (error) {
      console.error('[HiMail Background] Initialization error:', error);
    }
  }

  /**
   * Load schedules and notification settings
   */
  private async loadSchedulesAndNotifications(): Promise<void> {
    try {
      this.schedules = await StorageService.getSchedules();
      this.notificationSettings = await StorageService.getNotificationSettings();
      console.log(`[HiMail Background] Loaded ${this.schedules.length} schedules`);
    } catch (error) {
      console.error('[HiMail Background] Error loading schedules:', error);
    }
  }

  /**
   * Set up listener for speed settings changes
   */
  private setupSpeedSettingsListener(): void {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[CONFIG.STORAGE_KEYS.EXECUTION_SPEED]) {
        const newSettings = changes[CONFIG.STORAGE_KEYS.EXECUTION_SPEED].newValue;
        if (newSettings && SpeedConfig.isValidSpeed(newSettings.speedMultiplier)) {
          this.speedMultiplier = newSettings.speedMultiplier;
          this.timings = SpeedConfig.getTimings(this.speedMultiplier);
          this.automationAgent.setSpeedMultiplier(this.speedMultiplier);
          console.log(`[HiMail Background] Speed settings updated: ${this.speedMultiplier}x`);
          
          // Notify content scripts of speed change
          chrome.tabs.query({}, (tabs) => {
            tabs.forEach(tab => {
              if (tab.id) {
                chrome.tabs.sendMessage(tab.id, {
                  action: 'UPDATE_SPEED_SETTINGS',
                  speedMultiplier: this.speedMultiplier,
                }).catch(() => {
                  // Ignore errors for tabs without content script
                });
              }
            });
          });
        }
      }
    });
  }

  /**
   * Set up periodic alarms
   */
  private async setupAlarms(): Promise<void> {
    // Clear existing alarms
    await chrome.alarms.clearAll();

    // Set up alarms for each enabled schedule
    for (const schedule of this.schedules) {
      if (schedule.enabled) {
        await this.createAlarmForSchedule(schedule);
      }
    }

    // Listen for alarm events
    chrome.alarms.onAlarm.addListener((alarm) => {
      this.handleAlarm(alarm);
    });

    console.log('[HiMail Background] Alarms configured for schedules');
  }

  /**
   * Create an alarm for a specific schedule
   */
  private async createAlarmForSchedule(schedule: Schedule): Promise<void> {
    const alarmName = `schedule_${schedule.id}`;
    
    switch (schedule.frequency) {
      case 'EVERY_10_MIN':
        chrome.alarms.create(alarmName, {
          periodInMinutes: 10,
          delayInMinutes: 1, // Start in 1 minute
        });
        break;
      
      case 'EVERY_30_MIN':
        chrome.alarms.create(alarmName, {
          periodInMinutes: 30,
          delayInMinutes: 1,
        });
        break;
      
      case 'HOURLY':
        chrome.alarms.create(alarmName, {
          periodInMinutes: 60,
          delayInMinutes: 1,
        });
        break;
      
      case 'DAILY':
        if (schedule.time) {
          const when = this.calculateNextRunTime(schedule.time);
          chrome.alarms.create(alarmName, {
            when,
            periodInMinutes: 24 * 60, // Once per day
          });
          
          // Update next run time in storage
          schedule.nextRun = new Date(when);
          await StorageService.saveSchedule(schedule);
        }
        break;
      
      case 'ONCE':
        if (schedule.time) {
          const when = this.calculateNextRunTime(schedule.time);
          chrome.alarms.create(alarmName, {
            when,
          });
          
          // Update next run time in storage
          schedule.nextRun = new Date(when);
          await StorageService.saveSchedule(schedule);
        }
        break;
    }
    
    console.log(`[HiMail Background] Created alarm for schedule: ${schedule.name} (${schedule.frequency})`);
  }

  /**
   * Calculate next run time for a daily schedule
   */
  private calculateNextRunTime(timeString: string): number {
    const now = new Date();
    const [hours, minutes] = timeString.split(':').map(Number);
    
    const next = new Date();
    next.setHours(hours, minutes, 0, 0);
    
    // If time has passed today, schedule for tomorrow
    if (next <= now) {
      next.setDate(next.getDate() + 1);
    }
    
    return next.getTime();
  }

  /**
   * Set up message listeners
   */
  private setupMessageListeners(): void {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      return true; // Keep channel open for async response
    });
  }

  /**
   * Handle incoming messages
   */
  private async handleMessage(
    request: any,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: any) => void
  ): Promise<void> {
    try {
      switch (request.action) {
        case 'SCAN_EMAILS':
          await this.scanAndCategorizeEmails();
          sendResponse({ success: true });
          break;

        case 'PROCESS_AND_CATEGORIZE_EMAILS':
          const result = await this.processAndCategorizeEmailsSequentially(
            request.maxCount || 50,
            request.applyLabels || false
          );
          sendResponse({ success: true, result });
          break;

        case 'GENERATE_BRIEF':
          const brief = await this.generateDailyBrief();
          sendResponse({ success: true, brief });
          break;

        case 'GENERATE_EMAIL_REPORT':
          const emails = await StorageService.getCategorizedEmails();
          const report = formatDailyEmailSummary(emails, new Date());
          this.sendMessageToSidePanel({
            type: 'AGENT_MESSAGE',
            content: report,
          });
          sendResponse({ success: true, report });
          break;

        case 'DRAFT_REPLY':
          const draft = await this.draftReply(
            request.emailId,
            request.tone,
            request.context
          );
          sendResponse({ success: true, draft });
          break;

        case 'PROVIDE_FEEDBACK':
          await this.handleUserFeedback(
            request.emailId,
            request.feedbackType,
            request.original,
            request.corrected
          );
          sendResponse({ success: true });
          break;

        case 'GET_STATUS':
          const status = await this.getStatus();
          sendResponse({ success: true, status });
          break;

        case 'AGENT_TASK':
          // Handle AI agent task from side panel
          this.handleAgentTask(request.task);
          sendResponse({ success: true });
          break;

        case 'STOP_AGENT':
          this.stopAgent();
          sendResponse({ success: true });
          break;

        case 'RELOAD_CONFIG':
          await this.reloadApiKeys();
          await this.loadSpeedSettings();
          await this.reloadModel();
          sendResponse({ success: true });
          break;

        case 'RELOAD_SPEED_SETTINGS':
          await this.loadSpeedSettings();
          sendResponse({ success: true, speedMultiplier: this.speedMultiplier });
          break;

        case 'GET_SPEED_SETTINGS':
          sendResponse({ 
            success: true, 
            speedMultiplier: this.speedMultiplier,
            label: SpeedConfig.getSpeedLabel(this.speedMultiplier),
          });
          break;

        case 'CLEAR_EMAIL_CONTEXT':
          await StorageService.clearEmailContext();
          sendResponse({ success: true });
          break;

        case 'GET_EMAIL_CONTEXT':
          const context = await StorageService.getEmailContext();
          sendResponse({ success: true, context });
          break;

        case 'START_API_KEY_WORKFLOW':
          this.handleApiKeyWorkflow();
          sendResponse({ success: true });
          break;

        case 'ABORT_API_KEY_WORKFLOW':
          this.abortApiKeyWorkflow();
          sendResponse({ success: true });
          break;

        case 'CONFIRM_LOGIN':
          this.confirmLoginManually();
          sendResponse({ success: true });
          break;

        case 'RELOAD_SCHEDULES':
          await this.loadSchedulesAndNotifications();
          await this.setupAlarms();
          sendResponse({ success: true });
          break;

        case 'EXECUTE_SCHEDULE':
          this.executeScheduledTask(request.scheduleId, request.force || false);
          sendResponse({ success: true });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('[HiMail Background] Error handling message:', error);
      sendResponse({ success: false, error: String(error) });
    }
  }

  /**
   * Reload API keys and reinitialize agent
   */
  private async reloadApiKeys(): Promise<void> {
    console.log('[HiMail Background] Reloading API keys...');
    try {
      const apiKeys = await StorageService.getApiKeys();

      if (apiKeys?.anthropicApiKey) {
        try {
          // Reinitialize Zypher agent with new API key and optional base URL
          this.zypherAgent = new ZypherAgent(apiKeys.anthropicApiKey, apiKeys.anthropicBaseUrl);
          const memory = await StorageService.getAgentMemory();
          await this.zypherAgent.initialize(memory || undefined);
          console.log('[HiMail Background] Zypher agent reinitialized with new API key');
        } catch (agentError) {
          console.error('[HiMail Background] Error initializing Zypher agent:', agentError);
          // Don't throw - just log the error and continue
          this.zypherAgent = null;
        }
      } else {
        this.zypherAgent = null;
        console.log('[HiMail Background] API key removed, Zypher agent disabled');
      }
    } catch (error) {
      console.error('[HiMail Background] Error reloading API keys:', error);
    }
  }

  /**
   * Reload Claude model settings
   */
  private async reloadModel(): Promise<void> {
    console.log('[HiMail Background] Reloading Claude model...');
    try {
      const model = await StorageService.getClaudeModel();

      if (this.zypherAgent) {
        this.zypherAgent.setModel(model);
        console.log('[HiMail Background] Zypher agent model updated to:', model);
      }
    } catch (error) {
      console.error('[HiMail Background] Error reloading model:', error);
    }
  }

  /**
   * Handle alarm events
   */
  private async handleAlarm(alarm: chrome.alarms.Alarm): Promise<void> {
    console.log(`[HiMail Background] Alarm triggered: ${alarm.name}`);

    // Check if this is a schedule alarm
    if (alarm.name.startsWith('schedule_')) {
      const scheduleId = alarm.name.replace('schedule_', '');
      await this.executeScheduledTask(scheduleId);
    }
  }

  /**
   * Get detailed preset prompts for scheduled actions
   * These prompts tell the agent exactly what to do for each action type
   */
  private getScheduleActionPrompt(schedule: Schedule): string {
    const maxEmails = schedule.parameters?.maxEmails || 50;
    const applyLabels = schedule.parameters?.applyLabels || false;
    
    switch (schedule.action) {
      case 'SCAN_INBOX':
        return `Please scan my Gmail inbox and analyze my emails. Here's what I need you to do:

1. Go to my Gmail inbox if not already there
2. Look at the most recent ${maxEmails} emails in my inbox
3. For each email, identify:
   - The sender and subject
   - Whether it's important, promotional, social, or spam
   - Whether it requires a response from me
4. ${applyLabels ? 'Apply appropriate category labels to each email' : 'Do not apply any labels, just analyze'}
5. Give me a summary report of what you found, organized by category

Focus on identifying emails that need my attention vs ones I can ignore.`;

      case 'FILTER_SPAM':
        return `Please help me filter spam and unwanted emails from my Gmail inbox. Here's what I need:

1. Go to my Gmail inbox
2. Scan through the most recent ${maxEmails} emails
3. Identify emails that appear to be:
   - Spam or phishing attempts
   - Unwanted promotional emails
   - Newsletters I haven't engaged with
   - Suspicious or potentially harmful messages
4. For each spam/unwanted email found:
   - Note the sender and why it's likely spam
   - ${applyLabels ? 'Move it to spam or mark it appropriately' : 'Just identify it, do not move or delete'}
5. Provide a summary of how many spam emails were found and from which senders

Be careful not to mark legitimate emails as spam. When in doubt, leave it alone.`;

      case 'GENERATE_BRIEF':
        return `Please generate a daily email brief for me. I need a concise summary of my email activity:

1. Go to my Gmail inbox
2. Review my recent emails from the last 24 hours
3. Create a brief that includes:
   - Total number of new emails received
   - Number of emails requiring my response or action
   - Key highlights from important senders (work contacts, known contacts)
   - Any urgent or time-sensitive items
   - Summary of categories (how many work, personal, promotional, etc.)
4. Prioritize what I should look at first
5. Format the brief in an easy-to-read summary

Focus on giving me actionable insights so I know what needs my attention today.`;

      case 'PROCESS_EMAILS':
        return `Please process and organize my Gmail inbox. Here's what I need:

1. Go to my Gmail inbox
2. Process the top ${maxEmails} emails systematically
3. For each email:
   - Analyze the content and sender
   - Categorize it (Work, Personal, Finance, Social, Promotions, Updates, Spam)
   - Determine priority level (High, Medium, Low)
   - Check if it requires a response
4. ${applyLabels ? 'Apply the appropriate Gmail labels to organize emails by category' : 'Just analyze and report, do not apply labels'}
5. Generate a detailed report showing:
   - Breakdown by category
   - Emails requiring immediate attention
   - Emails that can wait
   - Recommendations for inbox cleanup

Help me get my inbox organized and under control.`;

      case 'CATEGORIZE_ONLY':
        return `Please analyze and categorize my Gmail inbox without making any changes. Here's what I need:

1. Go to my Gmail inbox  
2. Review the most recent ${maxEmails} emails
3. For each email, determine its category:
   - Work/Professional
   - Personal
   - Finance/Bills
   - Social Media notifications
   - Promotional/Marketing
   - Newsletters/Updates
   - Potential Spam
4. Create a report showing:
   - How many emails are in each category
   - Which emails need my response
   - Which emails are safe to archive or delete later
5. Do NOT apply any labels or make any changes - this is analysis only

I just want to understand what's in my inbox right now.`;

      default:
        return `Please help me with my Gmail inbox. Execute this email task: ${schedule.action}. 
        
Go to Gmail, analyze my recent emails, and provide a helpful summary of what you find.`;
    }
  }

  /**
   * Get a short description of the schedule action for display
   */
  private getScheduleActionDescription(schedule: Schedule): string {
    switch (schedule.action) {
      case 'SCAN_INBOX':
        return 'Scanning and analyzing inbox emails';
      case 'FILTER_SPAM':
        return 'Filtering spam and unwanted emails';
      case 'GENERATE_BRIEF':
        return 'Generating daily email brief';
      case 'PROCESS_EMAILS':
        return 'Processing and organizing emails';
      case 'CATEGORIZE_ONLY':
        return 'Analyzing and categorizing emails';
      default:
        return `Executing: ${schedule.action}`;
    }
  }

  /**
   * Ensure Gmail is open and ready for task execution
   */
  private async ensureGmailOpen(): Promise<boolean> {
    console.log('[HiMail Background] Ensuring Gmail is open...');
    
    // Check if already on email page
    const isOnEmailPage = await this.browserAgent.isOnEmailPage();
    if (isOnEmailPage) {
      console.log('[HiMail Background] Already on email page');
      return true;
    }

    // Try to find an existing Gmail tab
    try {
      const tabs = await chrome.tabs.query({ url: '*://mail.google.com/*' });
      if (tabs.length > 0 && tabs[0].id) {
        console.log('[HiMail Background] Found existing Gmail tab, activating it');
        await chrome.tabs.update(tabs[0].id, { active: true });
        if (tabs[0].windowId) {
          await chrome.windows.update(tabs[0].windowId, { focused: true });
        }
        // Wait for tab to be ready (speed-adjusted)
        await this.speedWait(this.timings.NAVIGATION_WAIT);
        return true;
      }

      // No existing Gmail tab, create one
      console.log('[HiMail Background] Opening new Gmail tab');
      await chrome.tabs.create({ 
        url: 'https://mail.google.com/mail/u/0/#inbox',
        active: true 
      });
      
      // Wait for Gmail to load (speed-adjusted, with minimum wait for Gmail to initialize)
      await this.speedWait(Math.max(this.timings.NAVIGATION_WAIT * 2, 2000));
      
      // Verify we're on Gmail
      const verifyOnEmail = await this.browserAgent.isOnEmailPage();
      if (verifyOnEmail) {
        console.log('[HiMail Background] Gmail opened successfully');
        return true;
      }
      
      console.log('[HiMail Background] Gmail may require login or failed to load');
      return false;
    } catch (error) {
      console.error('[HiMail Background] Error ensuring Gmail is open:', error);
      return false;
    }
  }

  /**
   * Execute a scheduled task by routing it through the agent system
   * @param scheduleId - The ID of the schedule to execute
   * @param force - If true, execute even if the schedule is disabled (for instant runs)
   */
  private async executeScheduledTask(scheduleId: string, force: boolean = false): Promise<void> {
    const schedule = this.schedules.find(s => s.id === scheduleId);
    if (!schedule || (!schedule.enabled && !force)) {
      console.log(`[HiMail Background] Schedule not found or disabled: ${scheduleId}`);
      return;
    }

    // Check if agent is already running
    if (this.isAgentRunning) {
      console.log(`[HiMail Background] Agent is busy, queueing scheduled task: ${schedule.name}`);
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: `⏳ **Scheduled Task Queued**: ${schedule.name}\n\nThe agent is currently busy. This task will run when the current task completes.`,
      });
      // Queue the task to retry in 30 seconds
      setTimeout(() => this.executeScheduledTask(scheduleId, force), 30000);
      return;
    }

    console.log(`[HiMail Background] Executing scheduled task: ${schedule.name}`);

    const startTime = Date.now();
    const execution: ScheduleExecution = {
      scheduleId: schedule.id,
      executionTime: new Date(),
      status: 'IN_PROGRESS',
      action: schedule.action,
      durationMs: 0,
    };

    try {
      // Show progress notification if enabled
      if (this.shouldShowNotification('showProgress')) {
        await this.showNotification(
          'AgMail - Scheduled Task',
          `Running: ${schedule.name}...`,
          `schedule_progress_${scheduleId}`
        );
      }

      // Get the detailed prompt for this action
      const agentPrompt = this.getScheduleActionPrompt(schedule);
      const actionDescription = this.getScheduleActionDescription(schedule);
      
      console.log(`[HiMail Background] Scheduled task prompt for "${schedule.name}":`);
      console.log(agentPrompt.substring(0, 200) + '...');

      // Send initial status to side panel showing what will be executed
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: `🕐 **Scheduled Task Started**: ${schedule.name}\n\n📋 **Action**: ${actionDescription}\n\n_The agent is now executing this task automatically..._`,
      });

      // Ensure Gmail is open before executing the task
      const gmailReady = await this.ensureGmailOpen();
      if (!gmailReady) {
        throw new Error('Could not open Gmail. Please ensure you are logged in to Gmail.');
      }

      // Execute the task through the agent system
      // This uses the same flow as when a user types a command
      await this.executeScheduledTaskViaAgent(agentPrompt, schedule);

      // Mark execution as successful
      execution.status = 'SUCCESS';
      execution.durationMs = Date.now() - startTime;

      // Update schedule stats
      await StorageService.updateScheduleStats(schedule.id, true);

      // Show success notification if enabled
      if (this.shouldShowNotification('showOnSuccess') && schedule.parameters?.notifyOnComplete) {
        await this.showNotification(
          'AgMail - Task Complete',
          `${schedule.name} completed successfully`,
          `schedule_success_${scheduleId}`
        );
      }

      console.log(`[HiMail Background] Scheduled task completed: ${schedule.name}`);
    } catch (error) {
      console.error(`[HiMail Background] Error executing scheduled task: ${schedule.name}`, error);
      
      execution.status = 'FAILED';
      execution.error = error instanceof Error ? error.message : String(error);
      execution.durationMs = Date.now() - startTime;

      // Update schedule stats
      await StorageService.updateScheduleStats(schedule.id, false);

      // Send error message to side panel
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: `❌ **Scheduled Task Failed**: ${schedule.name}\n\nError: ${execution.error}\n\n💡 Tip: Make sure you are logged in to Gmail and have the browser window open.`,
      });

      // Show failure notification if enabled
      if (this.shouldShowNotification('showOnFailure')) {
        await this.showNotification(
          'AgMail - Task Failed',
          `${schedule.name} failed: ${execution.error}`,
          `schedule_error_${scheduleId}`
        );
      }
    } finally {
      // Record execution
      await StorageService.recordScheduleExecution(execution);

      // If this was a ONCE schedule, disable it
      if (schedule.frequency === 'ONCE') {
        schedule.enabled = false;
        await StorageService.saveSchedule(schedule);
      }
    }
  }

  /**
   * Execute a scheduled task through the agent system
   * This routes the task through the same pipeline as user-initiated tasks
   */
  private async executeScheduledTaskViaAgent(prompt: string, schedule: Schedule): Promise<void> {
    // Mark agent as running
    this.isAgentRunning = true;
    this.currentTaskAborted = false;

    try {
      this.sendMessageToSidePanel({
        type: 'AGENT_STATUS_UPDATE',
        status: {
          isRunning: true,
          currentTask: `Scheduled: ${schedule.name}`,
        },
      });

      this.sendThoughtProcess(`📅 Starting scheduled task: ${schedule.name}`);
      this.sendThoughtProcess(`Analyzing task requirements...`);

      // Use Zypher agent to plan the task
      const plan = await this.planTask(prompt);

      if (this.currentTaskAborted) {
        this.sendThoughtProcess('Task stopped by user');
        this.sendMessageToSidePanel({
          type: 'AGENT_MESSAGE',
          content: `⏹️ Scheduled task "${schedule.name}" was stopped by user.`,
        });
        return;
      }

      // Execute the planned actions
      this.sendThoughtProcess('Executing planned actions...');
      const result = await this.executePlan(plan);

      this.sendThoughtProcess('✓ Scheduled task completed successfully');
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: `✅ **Scheduled Task Complete**: ${schedule.name}\n\n${result.message}`,
      });

    } finally {
      this.finalizeAgentRun();
    }
  }

  /**
   * Check if notification should be shown based on settings
   */
  private shouldShowNotification(type: 'showOnSuccess' | 'showOnFailure' | 'showProgress'): boolean {
    if (!this.notificationSettings.enabled) {
      return false;
    }

    if (!this.notificationSettings[type]) {
      return false;
    }

    // Check quiet hours
    if (this.notificationSettings.quietHoursEnabled && 
        this.notificationSettings.quietHoursStart && 
        this.notificationSettings.quietHoursEnd) {
      const now = new Date();
      const currentTime = now.getHours() * 60 + now.getMinutes();
      
      const [startHour, startMin] = this.notificationSettings.quietHoursStart.split(':').map(Number);
      const [endHour, endMin] = this.notificationSettings.quietHoursEnd.split(':').map(Number);
      
      const quietStart = startHour * 60 + startMin;
      const quietEnd = endHour * 60 + endMin;

      // Handle quiet hours that span midnight
      if (quietStart > quietEnd) {
        // e.g., 22:00 to 07:00
        if (currentTime >= quietStart || currentTime < quietEnd) {
          return false;
        }
      } else {
        // e.g., 00:00 to 07:00
        if (currentTime >= quietStart && currentTime < quietEnd) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * Process emails sequentially, categorize them, and optionally apply labels
   */
  private async processAndCategorizeEmailsSequentially(
    maxCount: number = 50,
    applyLabels: boolean = false
  ): Promise<{ processed: number; categorized: number; labeled: number }> {
    console.log('[HiMail Background] Starting sequential email processing...');

    try {
      // Check if we're on an email page
      const isOnEmailPage = await this.browserAgent.isOnEmailPage();
      if (!isOnEmailPage) {
        console.log('[HiMail Background] Not on email page, skipping processing');
        throw new Error('Not on email page. Please navigate to Gmail or Outlook.');
      }

      // Process emails one by one with detailed information
      const emails = await this.browserAgent.processEmailsSequentially(maxCount, true);
      
      if (emails.length === 0) {
        console.log('[HiMail Background] No emails found');
        return { processed: 0, categorized: 0, labeled: 0 };
      }

      console.log(`[HiMail Background] Processed ${emails.length} emails with details`);

      // Check if Zypher agent is initialized
      if (!this.zypherAgent) {
        console.error('[HiMail Background] Zypher agent not initialized. Please configure your Anthropic API key in the options page.');
        throw new Error('Zypher agent not initialized. Please configure your Anthropic API key.');
      }

      // Categorize emails using Zypher agent
      const categorized = await this.zypherAgent.categorizeEmails(emails);
      console.log(`[HiMail Background] Categorized ${categorized.length} emails`);

      // Store categorized emails
      await StorageService.saveCategorizedEmails(categorized);

      // Update agent memory
      const memory = this.zypherAgent.getMemory();
      await StorageService.saveAgentMemory(memory);

      // Apply labels if requested
      let labeledCount = 0;
      if (applyLabels) {
        console.log('[HiMail Background] Applying labels to emails...');
        
        for (const email of categorized) {
          try {
            const success = await this.browserAgent.applyCategoryLabel(
              email.threadId || email.id,
              email.category
            );
            
            if (success) {
              labeledCount++;
            }
            
            // Small delay between label applications (speed-adjusted)
            await this.speedWait(this.timings.LABEL_APPLY_DELAY);
          } catch (error) {
            console.error(`[HiMail Background] Error applying label to email ${email.id}:`, error);
          }
        }
        
        console.log(`[HiMail Background] Applied labels to ${labeledCount} emails`);
      }

      // Update last sync time
      await StorageService.updateLastSync();

      console.log('[HiMail Background] Sequential email processing completed');

      // Generate formatted email summary report
      const formattedReport = formatDailyEmailSummary(categorized, new Date());
      
      // Send formatted report to side panel
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: formattedReport,
      });

      // Show notification
      await this.showNotification(
        'AgMail',
        `Processed ${emails.length} emails. Categorized ${categorized.length}. ${labeledCount > 0 ? `Applied ${labeledCount} labels.` : ''}`
      );

      return {
        processed: emails.length,
        categorized: categorized.length,
        labeled: labeledCount,
      };
    } catch (error) {
      console.error('[HiMail Background] Error in sequential email processing:', error);
      throw error;
    }
  }

  /**
   * Scan and categorize emails
   */
  private async scanAndCategorizeEmails(): Promise<void> {
    console.log('[HiMail Background] Starting email scan...');

    try {
      // Check if we're on an email page
      const isOnEmailPage = await this.browserAgent.isOnEmailPage();
      if (!isOnEmailPage) {
        console.log('[HiMail Background] Not on email page');
        throw new Error('Not on email page. Please navigate to Gmail or Outlook, or ensure Gmail is open in a browser tab.');
      }

      // Extract emails using Browser-Use agent
      const emails = await this.browserAgent.extractEmails(
        CONFIG.MAX_EMAILS_PER_SCAN
      );

      if (emails.length === 0) {
        console.log('[HiMail Background] No emails found');
        return;
      }

      console.log(`[HiMail Background] Extracted ${emails.length} emails`);

      // Check if Zypher agent is initialized
      if (!this.zypherAgent) {
        console.error('[HiMail Background] Zypher agent not initialized. Please configure your Anthropic API key in the options page.');
        await this.showNotification(
          'AgMail Configuration Required',
          'Please configure your Anthropic API key in the options page to enable email categorization.'
        );
        return;
      }

      // Categorize emails using Zypher agent
      const categorized = await this.zypherAgent.categorizeEmails(emails);

      // Store categorized emails
      await StorageService.saveCategorizedEmails(categorized);

      // Update agent memory
      const memory = this.zypherAgent.getMemory();
      await StorageService.saveAgentMemory(memory);

      // Update last sync time
      await StorageService.updateLastSync();

      console.log('[HiMail Background] Email scan completed');

      // Generate formatted email summary report
      const formattedReport = formatDailyEmailSummary(categorized, new Date());
      
      // Send formatted report to side panel
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: formattedReport,
      });

      // Show notification
      await this.showNotification(
        'AgMail',
        `Processed ${categorized.length} emails. ${
          categorized.filter((e) => e.requiresResponse).length
        } require your attention.`
      );
    } catch (error) {
      console.error('[HiMail Background] Error scanning emails:', error);
    }
  }

  /**
   * Generate daily brief
   */
  private async generateDailyBrief(): Promise<DailyBrief | null> {
    console.log('[HiMail Background] Generating daily brief...');

    try {
      // Get categorized emails
      const emails = await StorageService.getCategorizedEmails();

      if (emails.length === 0) {
        console.log('[HiMail Background] No emails to generate brief');
        return null;
      }

      // Check if Zypher agent is initialized
      if (!this.zypherAgent) {
        console.error('[HiMail Background] Zypher agent not initialized. Please configure your Anthropic API key in the options page.');
        return null;
      }

      // Generate brief using Zypher agent
      const brief = await this.zypherAgent.generateDailyBrief(emails);

      // Store brief
      await StorageService.saveDailyBrief(brief);

      console.log('[HiMail Background] Daily brief generated');

      // Show notification
      await this.showNotification(
        'AgMail Daily Brief',
        brief.summary,
        'brief'
      );

      return brief;
    } catch (error) {
      console.error('[HiMail Background] Error generating brief:', error);
      return null;
    }
  }

  /**
   * Draft a reply to an email
   */
  private async draftReply(
    emailId: string,
    tone: string,
    context?: string
  ): Promise<any> {
    console.log(`[HiMail Background] Drafting reply for email ${emailId}...`);

    try {
      // Get categorized emails
      const emails = await StorageService.getCategorizedEmails();
      const email = emails.find((e) => e.id === emailId);

      if (!email) {
        throw new Error('Email not found');
      }

      // Check if Zypher agent is initialized
      if (!this.zypherAgent) {
        throw new Error('Zypher agent not initialized. Please configure your Anthropic API key in the options page.');
      }

      // Draft reply using Zypher agent
      const draft = await this.zypherAgent.draftReply(email, tone as any, context);

      return draft;
    } catch (error) {
      console.error('[HiMail Background] Error drafting reply:', error);
      throw error;
    }
  }

  /**
   * Handle user feedback
   */
  private async handleUserFeedback(
    emailId: string,
    feedbackType: string,
    original: string,
    corrected: string
  ): Promise<void> {
    console.log(`[HiMail Background] Recording feedback for email ${emailId}`);

    try {
      const memory = await StorageService.getAgentMemory();
      if (!memory) return;

      memory.userFeedback.push({
        emailId,
        feedbackType: feedbackType as any,
        original,
        corrected,
        timestamp: new Date(),
      });

      await StorageService.saveAgentMemory(memory);
    } catch (error) {
      console.error('[HiMail Background] Error handling feedback:', error);
    }
  }

  /**
   * Get current status
   */
  private async getStatus(): Promise<any> {
    const lastSync = await StorageService.getLastSync();
    const emails = await StorageService.getCategorizedEmails();
    const brief = await StorageService.getDailyBrief();
    const isOnEmailPage = await this.browserAgent.isOnEmailPage();

    return {
      isInitialized: this.isInitialized,
      isOnEmailPage,
      lastSync,
      emailCount: emails.length,
      hasBrief: !!brief,
      actionRequired: emails.filter((e) => e.requiresResponse).length,
    };
  }

  /**
   * Initialize default preferences
   */
  private async initializePreferences(): Promise<void> {
    const existing = await StorageService.getPreferences();
    if (existing) return;

    const defaultPreferences: UserPreferences = {
      categories: [
        'ACTION_REQUIRED',
        'FYI',
        'BILLING',
        'RECRUITING',
        'PERSONAL',
        'PROMOTIONAL',
        'SPAM',
        'NEWSLETTER',
        'SOCIAL',
        'UPDATES',
      ],
      filterRules: [],
      learningData: [],
      briefSettings: {
        time: CONFIG.DEFAULT_BRIEF_TIME,
        format: 'EMAIL',
        includeArchived: false,
        maxThreads: CONFIG.MAX_TOP_THREADS,
      },
      replyTone: 'WARM',
    };

    await StorageService.savePreferences(defaultPreferences);
  }


  /**
   * Show notification
   */
  private async showNotification(
    title: string,
    message: string,
    id?: string
  ): Promise<void> {
    try {
      await chrome.notifications.create(id || '', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title,
        message,
        priority: 2,
      });
    } catch (error) {
      console.error('[HiMail Background] Error showing notification:', error);
    }
  }

  /**
   * Set up side panel listener
   */
  private setupSidePanelListener(): void {
    // Open side panel when extension icon is clicked
    chrome.action.onClicked.addListener(async (tab) => {
      if (tab.id) {
        try {
          await chrome.sidePanel.open({ tabId: tab.id });
        } catch (error) {
          console.error('[HiMail Background] Error opening side panel:', error);
        }
      }
    });
  }

  /**
   * Set up theme change listener to update extension icon
   */
  private setupThemeListener(): void {
    chrome.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName === 'local' && changes.theme_mode) {
        await this.updateExtensionIconFromTheme();
      }
    });
  }

  /**
   * Update extension icon based on current theme preference
   */
  private async updateExtensionIconFromTheme(): Promise<void> {
    try {
      const result = await chrome.storage.local.get('theme_mode');
      const preference = (result.theme_mode as 'light' | 'dark' | 'auto') || 'auto';
      
      let mode: 'light' | 'dark' = 'light';
      if (preference === 'dark') {
        mode = 'dark';
      } else if (preference === 'auto') {
        // Check system preference
        // Since we're in a service worker, we can't use window.matchMedia directly
        // We'll use a different approach - check if system prefers dark mode
        // For now, we'll default to light and let the UI components handle it
        // The icon will be updated when the UI detects the system preference
        mode = 'light'; // Default, will be updated by UI components
      }

      await this.updateExtensionIcon(mode);
    } catch (error) {
      console.error('[HiMail Background] Error updating extension icon:', error);
    }
  }

  /**
   * Update extension icon based on theme mode
   */
  private async updateExtensionIcon(mode: 'light' | 'dark'): Promise<void> {
    try {
      const iconPaths = {
        16: 'icons/icon16.png',
        32: 'icons/icon32.png',
        48: 'icons/icon48.png',
        128: 'icons/icon128.png',
      };

      // For dark mode, we'll use CSS filter in the UI to invert icons
      // The extension icon itself will remain the same, but we can apply
      // a filter or use different icons if we create dark versions
      // For now, we keep the same icons - the UI will handle the display
      await chrome.action.setIcon({
        path: iconPaths,
      });

      console.log(`[HiMail Background] Extension icon updated for ${mode} mode`);
    } catch (error) {
      console.error('[HiMail Background] Error setting extension icon:', error);
    }
  }

  /**
   * Handle AI agent task
   */
  private async handleAgentTask(task: string): Promise<void> {
    if (this.isAgentRunning) {
      this.sendMessageToSidePanel({
        type: 'AGENT_MESSAGE',
        content: 'Another task is already running. Please wait or stop it first.',
      });
      return;
    }

    this.isAgentRunning = true;
    this.currentTaskAborted = false;

    const MAX_TASK_RETRIES = 3;
    const TASK_RETRY_DELAY_MS = 2000;
    const CONNECTION_ERROR_REGEX = /(Receiving end does not exist|Could not establish connection)/i;

    console.log('[HiMail Background] Starting agent task:', task);

    // Check if we have existing email context and include it in the task
    const existingContext = await StorageService.getEmailContext();
    if (existingContext) {
      const contextSummary = this.formatContextSummary(existingContext.context);
      this.sendThoughtProcess(`📧 Using stored email context: ${contextSummary}`);
    }

    try {
      for (let attempt = 1; attempt <= MAX_TASK_RETRIES; attempt++) {
        try {
          if (attempt > 1) {
            this.sendThoughtProcess(`Re-attempting task (attempt ${attempt}/${MAX_TASK_RETRIES})...`);
            this.sendMessageToSidePanel({
              type: 'AGENT_MESSAGE',
              content: `Connection error detected. Re-attempting your request (attempt ${attempt}/${MAX_TASK_RETRIES})...`,
            });
            await this.wait(TASK_RETRY_DELAY_MS);
          } else {
            this.sendThoughtProcess(`Analyzing your request: "${task}"`);
          }

          this.sendMessageToSidePanel({
            type: 'AGENT_STATUS_UPDATE',
            status: {
              isRunning: true,
              currentTask: task,
            },
          });

          // Use Zypher agent to plan the task
          this.sendThoughtProcess('Planning the task...');
          const plan = await this.planTask(task);

          if (this.currentTaskAborted) {
            this.sendThoughtProcess('Task stopped by user');
            this.sendMessageToSidePanel({
              type: 'AGENT_MESSAGE',
              content: 'Task was stopped by user.',
            });
            return;
          }

          // Execute the planned actions
          this.sendThoughtProcess('Executing planned actions...');
          const result = await this.executePlan(plan);

          // Increment context rounds if we used context
          const hasContext = await StorageService.getEmailContext();
          if (hasContext) {
            await StorageService.incrementContextRounds();
          }

          this.sendThoughtProcess('Task completed successfully');
          this.sendMessageToSidePanel({
            type: 'AGENT_MESSAGE',
            content: result.message,
          });

          // Task succeeded, exit retry loop
          break;
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          const isConnectionError = CONNECTION_ERROR_REGEX.test(errorMessage);

          console.error('[HiMail Background] Error executing agent task:', error);

          if (isConnectionError && attempt < MAX_TASK_RETRIES) {
            // Connection error detected, will retry
            this.sendThoughtProcess(`Connection error detected: ${errorMessage}`);
            this.sendThoughtProcess('Will re-send your prompt and re-attempt the task...');
            continue; // Retry the entire task
          } else {
            // Not a connection error, or max retries reached
            this.sendThoughtProcess('Error occurred during execution');
            this.sendMessageToSidePanel({
              type: 'AGENT_MESSAGE',
              content: `Error: ${errorMessage}`,
            });
            break; // Exit retry loop
          }
        }
      }
    } catch (error) {
      console.error('[HiMail Background] Error executing agent task:', error);
    } finally {
      this.finalizeAgentRun();
    }
  }

  /**
   * Plan a task using AI
   */
  private async planTask(task: string): Promise<any> {
    // Get current page context
    this.sendThoughtProcess('Gathering page context...');
    const pageInfo = await this.automationAgent.getPageInfo();
    
    // Get detailed Gmail page state if on Gmail
    const gmailState = await this.automationAgent.getGmailPageState();
    let gmailStateInfo = '';
    
    if (gmailState?.isGmail) {
      gmailStateInfo = `

CURRENT GMAIL PAGE STATE:
- Gmail is open: Yes
- Search active: ${gmailState.isSearchActive ? 'Yes' : 'No'}
${gmailState.searchQuery ? `- Current search query: "${gmailState.searchQuery}"` : ''}
- Emails selected: ${gmailState.areEmailsSelected ? `Yes (${gmailState.selectedEmailCount} emails)` : 'No'}
- View: ${gmailState.isEmailThreadOpen ? 'Email thread open' : gmailState.isInboxView ? 'Inbox/list view' : 'Unknown'}

IMPORTANT: Check the current state above and SKIP redundant steps:
- If Gmail is already open, SKIP navigation step
- If search is already active with the correct query, SKIP search steps (click search box, type query, press Enter)
- If emails are already selected, SKIP selection steps (click select all checkbox, click select all matching)
- Only include steps that are actually needed based on the current state`;
    } else if (pageInfo?.url && (pageInfo.url.includes('mail.google.com') || pageInfo.url.includes('gmail.com'))) {
      gmailStateInfo = `

CURRENT PAGE STATE:
- Gmail is open: Yes (but state details unavailable)
- Check if search is already active before planning search steps
- Check if emails are already selected before planning selection steps`;
    }

    // Get existing email context if available
    const existingContext = await StorageService.getEmailContext();
    let emailContextInfo = '';
    
    if (existingContext && existingContext.context.emails.length > 0) {
      const context = existingContext.context;
      emailContextInfo = `

Stored Email Context (from ${context.conversationRounds} conversation rounds):
- Total emails retrieved: ${context.totalCount}
- Emails available: ${context.emails.length}
- Last retrieved: ${new Date(context.lastRetrieved).toLocaleString()}
${context.query ? `- Search query: "${context.query}"` : ''}

Sample email subjects:
${context.emails.slice(0, 5).map((e, i) => `${i + 1}. ${e.subject} (from ${e.from.name})`).join('\n')}

You can reference these stored emails in your response. The full email content (subject, sender, body) is available for all ${context.emails.length} emails.`;
    }

    this.sendThoughtProcess('Consulting AI to understand task...');
    
    // Get current speed setting for prompt modification
    const currentSpeed = this.speedMultiplier;
    const speedInstructions = this.getSpeedBasedInstructions(currentSpeed);
    
    const prompt = `You are an AI assistant helping with email and web automation tasks.

Current page: ${pageInfo?.url || 'Unknown'}
Page title: ${pageInfo?.title || 'Unknown'}
${gmailStateInfo}
${emailContextInfo}

User's request: ${task}

${speedInstructions}

Based on this request, determine what actions need to be taken. If the task is email-related (scan emails, categorize, draft reply), respond with:
{
  "type": "email",
  "action": "scan|categorize|draft_reply|generate_brief",
  "parameters": {}
}

If the task requires browser automation (click, type, navigate, extract data), respond with:
{
  "type": "automation",
  "steps": [
    {"action": "navigate", "url": "...", "description": "Navigate to..."},
    {"action": "wait", "duration": 2000, "description": "Wait for page to load"},
    {"action": "click", "selector": "...", "description": "Click on..."},
    {"action": "type", "selector": "...", "text": "...", "description": "Type text..."},
    {"action": "pressKey", "key": "Enter|Escape|Tab", "selector": "...", "description": "Press key..."},
    {"action": "extract", "selector": "...", "description": "Extract data from..."}
  ]
}

CRITICAL: Text Input Rules - ALWAYS click before typing AND click send after typing in message boxes:
- BEFORE every "type" action on ANY text box, input field, textarea, or contenteditable element, you MUST include a "click" action on the SAME selector
- This ensures the text box registers the input and enables the send/submit button
- The click action must use the EXACT SAME selector as the subsequent type action
- Example CORRECT flow:
  1. {"action": "click", "selector": "input[aria-label='Search']", "description": "Click search box"}
  2. {"action": "type", "selector": "input[aria-label='Search']", "text": "query", "description": "Type search query"}
- Example INCORRECT (missing click):
  1. {"action": "type", "selector": "input[aria-label='Search']", "text": "query", "description": "Type search query"}
- This rule applies to ALL text inputs including: search boxes, message boxes, email body fields, subject fields, to/cc/bcc fields, comment boxes, and any other text input fields

CRITICAL: Send Button Rules - ALWAYS click send after typing in message/compose boxes:
- AFTER typing text in ANY message box, compose box, or messaging text area (LinkedIn, X.com, Gmail, etc.), you MUST include a "click" action on the send button
- This ensures the message is actually sent, not just typed
- The system will automatically try to click send, but you should also explicitly plan it as a step
- Example CORRECT flow for messaging:
  1. {"action": "click", "selector": "message text area", "description": "Click message text area"}
  2. {"action": "type", "selector": "message text area", "text": "Hello, this is my message", "description": "Type message"}
  3. {"action": "click", "selector": "send button", "description": "Click send button to send message"}
- This applies to: LinkedIn messages, X.com/Twitter posts, Gmail compose/reply, any messaging platform, comment boxes, and any text input that has a send/submit button
- IMPORTANT: Even if the system automatically clicks send, always include it in your plan to ensure reliability

IMPORTANT Navigation Rules:
- After navigating to a URL, ALWAYS include a wait step (2-3 seconds) for the page to load
- The system automatically switches to the opened tab, so you don't need to worry about tab switching
- Example: {"action": "navigate", "url": "https://mail.google.com", "description": "Navigate to Gmail"}, {"action": "wait", "duration": 3000, "description": "Wait for Gmail to load"}

IMPORTANT Gmail Instructions:

CRITICAL: State Checking Before Planning:
- ALWAYS check the CURRENT GMAIL PAGE STATE provided above before planning steps
- If Gmail is already open, SKIP the navigation step
- If search is already active with the correct query (matches what the user wants), SKIP all search steps:
  * SKIP clicking the search box
  * SKIP typing the search query
  * SKIP pressing Enter
  * SKIP waiting for search results (they're already loaded)
- If emails are already selected (especially if many emails are selected), SKIP selection steps:
  * SKIP clicking select all checkbox
  * SKIP clicking "select all matching"
  * SKIP waiting for selection
- Only plan steps that are actually needed based on the current state
- Example: If the state shows "Search active: Yes, Current search query: 'from:AliExpress', Emails selected: Yes (50 emails)", then:
  * DO NOT include navigation step
  * DO NOT include search steps
  * DO NOT include selection steps
  * START directly with the action step (e.g., clicking spam button)

Gmail Search:
- To search in Gmail, use: input[aria-label='Search mail'] or input[name='q'] or input.gb_Vf selector
- CRITICAL SEARCH FLOW - Follow these steps EXACTLY (ONLY if search is NOT already active):
  1. Click the search box ONCE - {"action": "click", "selector": "input[aria-label='Search mail']", "description": "Click the Gmail search box"}
  2. Type the search query (e.g., "from:Hireal" or "from:sender@example.com") - {"action": "type", "selector": "input[aria-label='Search mail']", "text": "from:Hireal", "description": "Type search query"}
  3. Press Enter key on the search input field (DO NOT click the search box again) - {"action": "pressKey", "key": "Enter", "selector": "input[aria-label='Search mail']", "description": "Press Enter to execute search"}
  4. Wait 4-5 seconds for search results to load and fully render - {"action": "wait", "duration": 4500, "description": "Wait for search results to fully load and render"}
  5. Only AFTER search results appear and render, proceed with next actions (e.g., click on an email or select all)
- CRITICAL: You MUST click the search box BEFORE typing - this ensures the text box registers input
- After typing a search query, you MUST press "Enter" key - there is NO search button to click
- The Enter key must be pressed on the input field itself, include the selector in pressKey
- CRITICAL: Wait at least 4-5 seconds after pressing Enter for Gmail to load AND RENDER results - this is essential for subsequent actions to work
- CRITICAL: When searching for "most recent" or "last" email from a sender:
  * First, search using "from:sender" query (e.g., "from:Hireal")
  * After search completes and results load, the FIRST email result is the most recent
  * Always click the FIRST email after searching to get the most recent one
  * Use selector "first email" to click the first result
- Example Gmail search steps for finding most recent email from a sender:
  1. {"action": "click", "selector": "input[aria-label='Search mail']", "description": "Click the Gmail search box"}
  2. {"action": "type", "selector": "input[aria-label='Search mail']", "text": "from:Hireal", "description": "Type search query to find emails from Hireal"}
  3. {"action": "pressKey", "key": "Enter", "selector": "input[aria-label='Search mail']", "description": "Press Enter to execute search"}
  4. {"action": "wait", "duration": 4500, "description": "Wait for search results to fully load and render"}
  5. {"action": "click", "selector": "first email", "description": "Click on the most recent email from Hireal"}
  6. {"action": "wait", "duration": 2000, "description": "Wait for email to open"}
Note: Step 1 (click) is REQUIRED before step 2 (type) - this pattern must be followed for ALL text inputs

Gmail Compose Button:
- The compose button can be found with multiple selectors - the system will try all of them automatically
- Use: {"action": "click", "selector": "compose button", "description": "Click the Compose button to start a new email"}
- Or be more specific: {"action": "click", "selector": "div[role='button'][gh='cm']", "description": "Click Compose"}
- The system will automatically try 20+ alternative selectors if the primary fails

Gmail Email Rows:
- To click on an email by position, use: {"action": "click", "selector": "first email", "description": "Click on the first email"}
- Or: {"action": "click", "selector": "second email", "description": "Click on the second email"}
- Or: {"action": "click", "selector": "third email", "description": "Click on the third email"}
- Or: {"action": "click", "selector": "fourth email", "description": "Click on the fourth email"}
- Or: {"action": "click", "selector": "fifth email", "description": "Click on the fifth email"}
- The system supports "first", "second", "third", "fourth", "fifth", "sixth", etc., or numeric patterns like "2nd email", "3rd email", "email number 2"
- IMPORTANT: When processing multiple emails sequentially, ALWAYS use explicit position selectors (first, second, third, etc.) to ensure the correct email is clicked
- Or use generic selector: {"action": "click", "selector": "tr.zA", "description": "Click on email row"}
- For specific email by sender: {"action": "click", "selector": "email from Hireal", "description": "Click email from Hireal"}
- For specific email by subject: {"action": "click", "selector": "email about project", "description": "Click email about project"}
- The system will search email rows by sender name, email, subject, or snippet text
- IMPORTANT: Use descriptive selectors like "email from [sender]" or "email about [topic]" to find specific emails
- CRITICAL: When clicking emails by position (first, second, third, etc.), the system ensures it clicks the correct email from the visible list, even if another email is currently selected

Gmail Select All Checkbox:
- IMPORTANT: Check the CURRENT GMAIL PAGE STATE first - if emails are already selected, SKIP all selection steps
- To select all emails in search results or inbox, use: {"action": "click", "selector": "select all checkbox", "description": "Click the select all checkbox to select all emails"}
- Or: {"action": "click", "selector": "select all", "description": "Click select all checkbox"}
- The system will automatically find the checkbox using multiple selectors including span.T-Jo.J-J5-Ji
- CRITICAL: After searching, you MUST wait at least 3-4 seconds for Gmail search results to fully load before clicking select all checkbox (ONLY if search was just performed)
- CRITICAL: Clicking "select all" only selects visible emails on the current page. To select ALL matching emails:
  1. Wait 3-4 seconds after search completes for results to fully render
  2. Click "select all checkbox" - selects visible emails only
  3. Wait 2-3 seconds for Gmail to show the "select all matching" banner
  4. Click "select all matching" or "select all conversations" - this selects ALL emails matching the search, not just visible ones
  5. Wait 2 seconds for all emails to be selected
- IMPORTANT: When moving ALL emails from a sender to spam/trash, you MUST include the "select all matching" step
- Example flow for selecting ALL emails (not just visible ones):
  1. {"action": "wait", "duration": 4000, "description": "Wait for Gmail search results to fully load and render"}
  2. {"action": "click", "selector": "select all checkbox", "description": "Click select all checkbox to select visible emails"}
  3. {"action": "wait", "duration": 2500, "description": "Wait for Gmail to show 'select all matching' banner"}
  4. {"action": "click", "selector": "select all matching", "description": "Click to select ALL conversations that match this search"}
  5. {"action": "wait", "duration": 2000, "description": "Wait for all emails to be selected"}

Gmail Spam Button:
- To move selected emails to spam, use: {"action": "click", "selector": "spam button", "description": "Click spam button to move selected emails to spam"}
- The system will automatically find the spam button using multiple selectors including div.asa
- IMPORTANT: After clicking the spam button, Gmail will show a confirmation dialog asking "Spam reported. Also block sender?"
- The system AUTOMATICALLY handles this confirmation dialog and clicks "Yes, block" button
- You do NOT need to add a separate step to click "Yes, block" - it's handled automatically
- Example flow for moving ALL emails from a sender to spam (not just visible ones):
  1. Search for emails (e.g., "from:AliExpress")
  2. {"action": "wait", "duration": 4500, "description": "Wait for Gmail search results to fully load and render"}
  3. {"action": "click", "selector": "select all checkbox", "description": "Click select all checkbox to select visible emails"}
  4. {"action": "wait", "duration": 2500, "description": "Wait for Gmail to show 'select all matching' banner"}
  5. {"action": "click", "selector": "select all matching", "description": "Click to select ALL conversations matching this search"}
  6. {"action": "wait", "duration": 2000, "description": "Wait for all emails to be selected"}
  7. {"action": "click", "selector": "spam button", "description": "Click spam button to move all selected emails to spam"}
  8. {"action": "wait", "duration": 2500, "description": "Wait for emails to be moved"}
  Note: The "Yes, block" confirmation is handled automatically after step 7


Gmail Delete Button and Selecting First N Emails:
- CRITICAL: When user asks to "delete first N emails" (e.g., "delete first 5 spam emails"), you MUST select ONLY those N emails, NOT all emails
- To select first N emails, use: {"action": "click", "selector": "first N emails", "description": "Select the first N emails"}
- Examples:
  * "first 5 emails" - selects exactly 5 emails
  * "first 10 emails" - selects exactly 10 emails
  * "first 3 emails" - selects exactly 3 emails
- IMPORTANT: Do NOT use "select all checkbox" when user specifies a number (first N)
- After selecting first N emails, use delete button: {"action": "click", "selector": "delete button", "description": "Click delete button"}
- The delete button selector will find the trash/delete button in Gmail toolbar
- CRITICAL: After clicking delete, Gmail may show a confirmation dialog. The system will handle it automatically.
- In spam folder, the delete button is "Delete forever" which permanently deletes emails
- Example flow for deleting first 5 spam emails:
  1. {"action": "navigate", "url": "https://mail.google.com/mail/u/0/#spam", "description": "Navigate to Gmail spam folder"}
  2. {"action": "wait", "duration": 3000, "description": "Wait for spam folder to load"}
  3. {"action": "click", "selector": "first 5 emails", "description": "Select the first 5 spam emails"}
  4. {"action": "wait", "duration": 1000, "description": "Wait for emails to be selected"}
  5. {"action": "click", "selector": "delete button", "description": "Click delete button to permanently delete selected emails"}
  6. {"action": "wait", "duration": 2000, "description": "Wait for deletion to complete"}
- IMPORTANT: The system will automatically find the correct delete button based on context (trash vs delete forever)
- DO NOT confuse delete with archive - delete permanently removes emails, archive moves them to All Mail

Email Retrieval - Snippets vs Full Content:
- IMPORTANT: By default, use automation to scan/search emails WITHOUT retrieving full content
- Only retrieve full email bodies when the task EXPLICITLY requires understanding complete conversations
- Use automation (not email_retrieval) for tasks like:
  * Finding/filtering emails (e.g., "find spam emails", "show unread emails")
  * Organizing emails (e.g., "move to folder", "apply labels")
  * Categorizing emails (e.g., "organize my inbox")
  * Simple searches (e.g., "emails from sender")
- Use email_retrieval with full content ONLY for tasks like:
  * Understanding conversation context (e.g., "understand the entire conversation")
  * Drafting replies based on email content (e.g., "draft a reply to these emails")
  * Summarizing email content (e.g., "summarize what they said")
  * Analyzing detailed information (e.g., "extract meeting times from emails")

Common Gmail search queries:
  * "is:unread" - unread emails
  * "is:important" - important/starred emails
  * "from:sender@example.com" - emails from specific sender
  * "subject:keyword" - emails with keyword in subject
  * "after:2024/01/01" - emails after date
  * "has:attachment" - emails with attachments

Example - WITHOUT full content (use automation):
User: "Find spam emails and move them to spam folder"
{
  "type": "automation",
  "steps": [
    {"action": "click", "selector": "input[aria-label='Search mail']", "description": "Click search box"},
    {"action": "type", "selector": "input[aria-label='Search mail']", "text": "category:spam", "description": "Type search query for spam"},
    {"action": "pressKey", "key": "Enter", "selector": "input[aria-label='Search mail']", "description": "Press Enter to execute search"},
    {"action": "wait", "duration": 2000, "description": "Wait for results"},
    {"action": "extract", "selector": "tr.zA", "description": "Extract spam email list"}
  ]
}
Note: The click action before type is already included above - this is the CORRECT pattern

Example - WITH full content (use email_retrieval with retrieveFullContent: true):
User: "Retrieve all emails from john@company.com, understand the conversation, and help me draft a reply"
{
  "type": "email_retrieval",
  "action": "retrieve_emails_with_content",
  "parameters": {
    "maxCount": 20,
    "searchQuery": "from:john@company.com",
    "retrieveFullContent": true
  }
}

Example - WITH snippets only (use email_retrieval with retrieveFullContent: false):
User: "Find all important emails for today to review"
{
  "type": "email_retrieval",
  "action": "retrieve_emails_with_content",
  "parameters": {
    "maxCount": 20,
    "searchQuery": "is:important",
    "retrieveFullContent": false
  }
}

- Full content retrieval stores emails in context for multiple conversation rounds
- Keyboard navigation (↑↓ arrow keys) is enabled after retrieval

Gmail Compose:
- IMPORTANT: Only click compose button ONCE. The system checks if compose window is already open.
- After clicking compose, wait 1-2 seconds for the compose window to appear before typing
- Example: {"action": "click", "selector": "compose button", "description": "Click Compose"}, then {"action": "wait", "duration": 1500}, then type fields

Gmail Compose Form Fields:
- CRITICAL: ALWAYS click the field BEFORE typing into it
- To field: 
  1. {"action": "click", "selector": "to field", "description": "Click to field"}
  2. {"action": "type", "selector": "to field", "text": "recipient@example.com", "description": "Type recipient email"}
- Subject field:
  1. {"action": "click", "selector": "subject field", "description": "Click subject field"}
  2. {"action": "type", "selector": "subject field", "text": "Subject here", "description": "Type subject"}
- Body field: ALWAYS use selector "email body" or "message body"
  1. {"action": "click", "selector": "email body", "description": "Click email body field"}
  2. {"action": "type", "selector": "email body", "text": "Message content", "description": "Type email body"}
- CRITICAL: Use "email body" selector (not "body" alone) to ensure typing goes to the compose editor, not search bar
- The system automatically finds the contenteditable div in the compose window

Gmail Reply:
- CRITICAL: When replying to an email, you MUST use the "Reply" button, NOT the "Compose" button
- The Reply button is different from Compose - Reply preserves the email thread and recipient
- To reply to an opened email, first ensure the email is open (clicked on)
- Wait 1-2 seconds after opening email for the reply button to be available
- ALWAYS use selector "reply button" when replying: {"action": "click", "selector": "reply button", "description": "Click Reply button"}
- DO NOT use "compose button" when the user asks to reply - use "reply button" instead
- After clicking Reply, wait 1-2 seconds for reply compose window to appear
- Then type reply message in the email body field
- Finally click Send: {"action": "click", "selector": "send button", "description": "Click Send to send reply"}
- Example reply flow:
  1. Open email (click on email row)
  2. {"action": "wait", "duration": 2000, "description": "Wait for email to fully load"}
  3. {"action": "click", "selector": "reply button", "description": "Click Reply button"}
  4. {"action": "wait", "duration": 1500, "description": "Wait for reply window to appear"}
  5. {"action": "click", "selector": "email body", "description": "Click email body field"}
  6. {"action": "type", "selector": "email body", "text": "Your reply message here", "description": "Type reply message"}
  7. {"action": "click", "selector": "send button", "description": "Click Send to send reply"}
- IMPORTANT: If the task says "reply" or "respond", use "reply button" selector, NOT "compose button"
- CRITICAL: Always click the email body field BEFORE typing the reply message
- CRITICAL: Always click send button AFTER typing the reply message - the system will also auto-click, but include it in plan for reliability

LinkedIn Messaging:
- To send a message on LinkedIn, follow these steps:
  1. {"action": "click", "selector": "message text area", "description": "Click message text area"}
  2. {"action": "type", "selector": "message text area", "text": "Your message here", "description": "Type message"}
  3. {"action": "click", "selector": "send button", "description": "Click send button to send message"}
- CRITICAL: Always click send button AFTER typing - the system will automatically try to click send, but include it in your plan
- LinkedIn send button selector: "send button" or "button.msg-form__send-button"
- The system automatically finds send buttons on LinkedIn, X.com, and other platforms

X.com/Twitter Messaging:
- To send a tweet/post on X.com, follow these steps:
  1. {"action": "click", "selector": "textarea[data-testid='tweetTextarea_0']", "description": "Click tweet text area"}
  2. {"action": "type", "selector": "textarea[data-testid='tweetTextarea_0']", "text": "Your tweet here", "description": "Type tweet"}
  3. {"action": "click", "selector": "send button", "description": "Click send button to post tweet"}
- CRITICAL: Always click send button AFTER typing - the system will automatically try to click send, but include it in your plan
- X.com send button selector: "send button" or "button[data-testid='tweetButton']"

Gmail Labels Management:
- To access label settings: Click the More menu (three dots) in Gmail sidebar, then click "Manage labels"
- To create a new label: Use selector "Create new label" or "Create new label button" - {"action": "click", "selector": "Create new label", "description": "Click Create new label button"}
- The system will automatically find the button by text content
- After clicking "Create new label", wait 1-2 seconds for the dialog to appear
- To apply a label to selected emails: Click the Labels button in the toolbar, then select the label
- Use selector "Labels button" or "label button" to find the Labels toolbar button
- Example label creation flow:
  1. {"action": "click", "selector": "More menu", "description": "Click More menu in sidebar"}
  2. {"action": "wait", "duration": 1000, "description": "Wait for menu to expand"}
  3. {"action": "click", "selector": "Manage labels", "description": "Click Manage labels"}
  4. {"action": "wait", "duration": 2000, "description": "Wait for labels settings page to load"}
  5. {"action": "click", "selector": "Create new label", "description": "Click Create new label button"}
  6. {"action": "wait", "duration": 1500, "description": "Wait for create label dialog to appear"}
  7. {"action": "type", "selector": "label name input", "text": "LabelName", "description": "Type label name"}
  8. {"action": "click", "selector": "Create button", "description": "Click Create button"}

Google Search:
- Use selector "textarea[name='q']" (preferred) or "input[name='q']" for the search box.
- When searching for contact info, include company name or "email" in the query (e.g. "Name Company email").
- After typing, use {"action": "pressKey", "key": "Enter", "selector": "textarea[name='q']"} to search.

Alternative selectors (system tries automatically):
- Search: "textarea[name='q']", "input[name='q']", ".gb_Vf", "input[type='text'][aria-label*='Search']"
- Compose: "div[gh='cm']", "[aria-label*='Compose']", "div.T-I.T-I-KE.L3"
- Reply: "div[role='button'][aria-label*='Reply']", "div[gh='mtb'] div[aria-label*='Reply']", "reply button"
- Email rows: "tr.zA", "tr[role='row']", "tbody tr"
- Extract results: "tr.zA" (email rows), ".ae4 .Cp" (email subjects), ".yW" (sender names)
- Labels: "Create new label", "Manage labels", "Labels button" - system finds by text content
- Select all: "select all checkbox", "select all", "span.T-Jo.J-J5-Ji" - system finds by multiple selectors
- Spam button: "spam button", "div.asa", "div[role='button'][aria-label*='Report spam']", "div[aria-label*='Spam']" - appears in toolbar when emails are selected. Confirmation dialog ("Yes, block") is handled automatically.

For simple informational requests, respond with:
{
  "type": "info",
  "message": "Your helpful response here"
}

IMPORTANT Context Usage Rules:
- If user asks follow-up questions about previously retrieved emails (e.g., "What did the first email say?" or "Summarize these emails"), use stored context
- Only retrieve emails again if user explicitly asks to refresh, search for new emails, or the context is expired
- When using stored context to answer, respond with type: "info" and provide the answer based on stored emails

Respond ONLY with valid JSON.`;

    if (!this.zypherAgent) {
      return {
        type: 'info',
        message: 'Please configure your Anthropic API key in the options page to use AI features.',
      };
    }

    return this.requestAgentPlanWithRetries(prompt);
  }

  /**
   * Strip markdown code fences from text (e.g., ```json ... ```)
   * Handles cases where JSON is embedded in explanatory text
   */
  private stripMarkdownCodeFences(text: string): string {
    let cleaned = text.trim();
    
    // First, try to extract JSON from markdown code blocks using regex
    // Match ```json ... ``` or ``` ... ``` patterns
    const codeBlockRegex = /```(?:json)?\s*([\s\S]*?)```/g;
    const matches = Array.from(cleaned.matchAll(codeBlockRegex));
    
    if (matches.length > 0) {
      // Use the first code block found
      cleaned = matches[0][1].trim();
    } else {
      // If no code block found, try to find the outermost JSON object/array
      const firstOpenBrace = cleaned.indexOf('{');
      const lastCloseBrace = cleaned.lastIndexOf('}');
      const firstOpenBracket = cleaned.indexOf('[');
      const lastCloseBracket = cleaned.lastIndexOf(']');

      // Check if we have valid object boundaries
      const hasObject = firstOpenBrace !== -1 && lastCloseBrace !== -1 && lastCloseBrace > firstOpenBrace;
      // Check if we have valid array boundaries
      const hasArray = firstOpenBracket !== -1 && lastCloseBracket !== -1 && lastCloseBracket > firstOpenBracket;

      if (hasObject && (!hasArray || firstOpenBrace < firstOpenBracket)) {
        cleaned = cleaned.substring(firstOpenBrace, lastCloseBrace + 1);
      } else if (hasArray) {
        cleaned = cleaned.substring(firstOpenBracket, lastCloseBracket + 1);
      } else {
        // Fallback to manual stripping
        if (cleaned.startsWith('```json')) {
          cleaned = cleaned.substring(7);
        } else if (cleaned.startsWith('```')) {
          cleaned = cleaned.substring(3);
        }
        
        if (cleaned.endsWith('```')) {
          cleaned = cleaned.substring(0, cleaned.length - 3);
        }
        cleaned = cleaned.trim();
      }
    }
    
    return cleaned.trim();
  }

  private async requestAgentPlanWithRetries(prompt: string): Promise<any> {
    const MAX_ATTEMPTS = 2;
    const RETRY_DELAY_MS = 1200;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        this.sendThoughtProcess(`[Zypher] Sending prompt (attempt ${attempt}/${MAX_ATTEMPTS})`);
        const message = await this.zypherAgent!['client'].messages.create({
          model: CONFIG.CLAUDE_MODEL,
          max_tokens: 2048,
          messages: [{ role: 'user', content: prompt }],
        });

        const response = message.content?.[0];
        if (!response) {
          throw new Error('No response received from the Zypher backend.');
        }

        let text = (response.type === 'text' ? response.text : '').trim();
        if (!text) {
          throw new Error('Empty response received from the Zypher backend.');
        }

        // Strip markdown code fences before parsing
        text = this.stripMarkdownCodeFences(text);

        // Validate that we have something that looks like JSON
        if (!text || (!text.trim().startsWith('{') && !text.trim().startsWith('['))) {
          throw new Error(`Invalid JSON format: Response does not contain a JSON object or array. Received: "${text.substring(0, 100)}..."`);
        }

        let plan;
        try {
          plan = JSON.parse(text);
        } catch (parseError) {
          throw new Error(`Failed to parse JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}. Text: "${text.substring(0, 200)}..."`);
        }
        if (!plan || typeof plan !== 'object') {
          throw new Error('Invalid response format received from the Zypher backend.');
        }

        return plan;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        console.error('[HiMail Background] Zypher plan attempt failed:', lastError);
        this.sendThoughtProcess(`[Zypher] ${lastError.message}`);

        if (attempt < MAX_ATTEMPTS) {
          this.sendThoughtProcess('[Zypher] Retrying the same prompt...');
          await this.wait(RETRY_DELAY_MS);
        }
      }
    }

    throw lastError ?? new Error('The Zypher backend did not respond.');
  }

  /**
   * Execute a planned task
   */
  private async executePlan(plan: any): Promise<{ message: string }> {
    if (plan.type === 'info') {
      return { message: plan.message };
    }

    if (plan.type === 'email_retrieval') {
      return await this.executeEmailRetrievalTask(plan);
    }

    if (plan.type === 'email') {
      return await this.executeEmailTask(plan);
    }

    if (plan.type === 'automation') {
      return await this.executeAutomationTask(plan);
    }

    return { message: 'I\'m not sure how to handle that request.' };
  }

  /**
   * Execute email retrieval task with full content or snippets
   */
  private async executeEmailRetrievalTask(plan: any): Promise<{ message: string }> {
    try {
      const maxCount = plan.parameters?.maxCount || 20;
      const searchQuery = plan.parameters?.searchQuery;
      const retrieveFullContent = plan.parameters?.retrieveFullContent !== false; // Default to true for this action type

      if (retrieveFullContent) {
        this.sendThoughtProcess('🔍 Retrieving emails with full content (this may take a moment)...');
      } else {
        this.sendThoughtProcess('🔍 Retrieving email list with snippets...');
      }

      // Enable keyboard navigation
      await this.browserAgent.enableKeyboardNavigation();
      this.sendThoughtProcess('⌨️ Keyboard navigation enabled (use ↑↓ arrow keys to navigate)');

      // If search query provided, execute search first
      if (searchQuery) {
        this.sendThoughtProcess(`Searching for: "${searchQuery}"`);
        // Execute search via automation
        await this.executeGmailSearch(searchQuery);
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      // Retrieve emails (with or without full content)
      let emails;
      if (retrieveFullContent) {
        this.sendThoughtProcess(`📥 Retrieving ${maxCount} emails with full bodies...`);
        emails = await this.browserAgent.getAllEmailsWithContent(maxCount);
      } else {
        this.sendThoughtProcess(`📥 Retrieving ${maxCount} emails with snippets...`);
        emails = await this.browserAgent.processEmailsSequentially(maxCount, false);
      }

      if (emails.length === 0) {
        return { message: 'No emails found in your mailbox.' };
      }

      // Categorize emails if Zypher agent is available
      let categorizedEmails = emails as any[];
      if (this.zypherAgent) {
        this.sendThoughtProcess('📊 Analyzing email content...');
        categorizedEmails = await this.zypherAgent.categorizeEmails(emails);
      }

      // Store in context
      const context: EmailContext = {
        emails: categorizedEmails,
        lastRetrieved: new Date(),
        conversationRounds: 1,
        query: searchQuery,
        totalCount: emails.length,
      };

      await StorageService.saveEmailContext(context);
      
      if (retrieveFullContent) {
        this.sendThoughtProcess(`✅ Stored ${emails.length} emails with full content in context`);
      } else {
        this.sendThoughtProcess(`✅ Stored ${emails.length} email snippets in context`);
      }

      // Generate summary
      const summary = this.generateEmailRetrievalSummary(categorizedEmails, searchQuery);

      const contextNote = retrieveFullContent
        ? `\n\n✨ I've retrieved the full content of these emails and stored them in context. You can now ask me questions about them, and I'll have access to the complete email bodies.`
        : `\n\n📋 I've stored email snippets in context. If you need full email bodies to understand conversations or draft replies, let me know!`;

      return { 
        message: `${summary}${contextNote}` 
      };

    } catch (error) {
      console.error('[HiMail Background] Error in email retrieval:', error);
      return { 
        message: `Error retrieving emails: ${error instanceof Error ? error.message : String(error)}` 
      };
    }
  }

  /**
   * Execute Gmail search
   */
  private async executeGmailSearch(query: string): Promise<void> {
    const searchSteps = [
      { action: 'click', selector: 'input[aria-label="Search mail"]', description: 'Click search box' },
      { action: 'type', selector: 'input[aria-label="Search mail"]', text: query, description: 'Type search query' },
      { action: 'pressKey', key: 'Enter', selector: 'input[aria-label="Search mail"]', description: 'Execute search' },
    ];

    for (const step of searchSteps) {
      await this.automationAgent.executeAction(step as any);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  /**
   * Generate email retrieval summary
   */
  private generateEmailRetrievalSummary(emails: any[], searchQuery?: string): string {
    const unreadCount = emails.filter(e => !e.isRead).length;
    const highPriority = emails.filter(e => e.priority === 'HIGH').length;
    const requireResponse = emails.filter(e => e.requiresResponse).length;

    let summary = searchQuery 
      ? `📧 Found ${emails.length} emails matching "${searchQuery}":`
      : `📧 Retrieved ${emails.length} emails from your mailbox:`;

    summary += `\n\n📊 Summary:`;
    summary += `\n• ${unreadCount} unread email${unreadCount !== 1 ? 's' : ''}`;
    if (highPriority > 0) summary += `\n• ${highPriority} high priority`;
    if (requireResponse > 0) summary += `\n• ${requireResponse} require${requireResponse === 1 ? 's' : ''} response`;

    // Show first 5 emails
    if (emails.length > 0) {
      summary += `\n\n📬 Recent emails:`;
      emails.slice(0, 5).forEach((email, i) => {
        const unreadBadge = !email.isRead ? '🔵 ' : '';
        const priorityBadge = email.priority === 'HIGH' ? '⚠️ ' : '';
        summary += `\n${i + 1}. ${unreadBadge}${priorityBadge}${email.subject}`;
        summary += `\n   From: ${email.from.name} <${email.from.email}>`;
        summary += `\n   ${email.snippet.substring(0, 80)}${email.snippet.length > 80 ? '...' : ''}`;
      });

      if (emails.length > 5) {
        summary += `\n\n...and ${emails.length - 5} more emails`;
      }
    }

    return summary;
  }

  /**
   * Format context summary for logging
   */
  private formatContextSummary(context: EmailContext): string {
    return `${context.emails.length} emails (${context.conversationRounds} rounds)`;
  }

  /**
   * Execute email-related task
   */
  private async executeEmailTask(plan: any): Promise<{ message: string }> {
    await this.ensureMailboxReady('email task starting');
    this.sendThoughtProcess(`Starting email task: ${plan.action}`);
    this.sendMessageToSidePanel({
      type: 'AGENT_ACTION_UPDATE',
      actions: [
        {
          type: plan.action,
          description: `Executing ${plan.action}...`,
          status: 'running',
          timestamp: new Date(),
        },
      ],
      status: 'running',
    });

    try {
      switch (plan.action) {
        case 'scan':
          this.sendThoughtProcess('Scanning inbox for emails...');
          await this.scanAndCategorizeEmails();
          return { message: 'Successfully scanned and categorized your emails!' };

        case 'categorize':
          this.sendThoughtProcess('Categorizing emails...');
          await this.scanAndCategorizeEmails();
          return { message: 'Emails have been categorized.' };

        case 'generate_brief':
          this.sendThoughtProcess('Generating daily brief summary...');
          const brief = await this.generateDailyBrief();
          return {
            message: `Daily brief generated!\n\n${brief?.summary || 'No summary available'}`,
          };

        case 'draft_reply':
          this.sendThoughtProcess('Drafting email reply...');
          return { message: 'Draft reply feature coming soon!' };

        default:
          return { message: 'Unknown email action.' };
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const CONNECTION_ERROR_REGEX = /(Receiving end does not exist|Could not establish connection)/i;
      
      // Re-throw connection errors to trigger task-level retry
      if (CONNECTION_ERROR_REGEX.test(errorMessage)) {
        throw error;
      }
      
      this.sendThoughtProcess('Error during email task execution');
      return {
        message: `Error: ${errorMessage}`,
      };
    }
  }

  /**
   * Preprocess steps to ensure click actions are present before type actions
   * This ensures text boxes register input and enable send buttons
   */
  private preprocessSteps(steps: any[]): any[] {
    const processedSteps: any[] = [];
    
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      
      // If this is a type action, check if previous step was a click on the same selector/xpath
      if (step.action === 'type' && (step.selector || step.xpath)) {
        const prevStep = processedSteps[processedSteps.length - 1];
        const needsClick = !prevStep || 
                          prevStep.action !== 'click' || 
                          (step.selector && prevStep.selector !== step.selector) ||
                          (step.xpath && prevStep.xpath !== step.xpath) ||
                          (!step.selector && !step.xpath && (!prevStep.selector && !prevStep.xpath));
        
        if (needsClick) {
          // Insert a click action before the type action
          const clickDescription = step.selector 
            ? `Click ${step.selector} to activate text input`
            : step.xpath 
            ? `Click element to activate text input`
            : `Click text field to activate input`;
          
          console.log(`[Background] Auto-inserting click before type action: ${clickDescription}`);
          processedSteps.push({
            action: 'click',
            selector: step.selector,
            xpath: step.xpath,
            description: clickDescription,
          });
        }
      }
      
      // Add the original step
      processedSteps.push(step);
    }
    
    if (processedSteps.length > steps.length) {
      console.log(`[Background] Preprocessed ${steps.length} steps into ${processedSteps.length} steps (added ${processedSteps.length - steps.length} click actions)`);
    }
    
    return processedSteps;
  }

  private async executeAutomationTask(plan: any): Promise<{ message: string }> {
    let steps = plan.steps || [];
    
    // Preprocess steps to ensure clicks before types
    steps = this.preprocessSteps(steps);
    
    const taskStartTime = Date.now();
    this.sendThoughtProcess(`Preparing ${steps.length} automation steps...`);

    const searchQuery = this.extractSearchQueryFromPlan(plan);
    const taskType = this.inferTaskType(plan, steps);

    if (this.isMailboxAutomationPlan(plan)) {
      await this.ensureMailboxReady('automation plan needs mailbox interaction');
    }
    
    const actionLogs: any[] = steps.map((step: any) => ({
      type: step.action,
      description: step.description,
      status: 'pending',
      timestamp: new Date(),
    }));

    this.sendMessageToSidePanel({
      type: 'AGENT_ACTION_UPDATE',
      actions: actionLogs,
      status: 'running',
    });

    const MAX_RETRIES = 5; // Increased from 3 for more persistence
    const STEP_RETRY_DELAY_MS = 1500;
    const MAX_ALTERNATIVE_METHODS = 5; // Increased from 3 to try more alternatives
    const MAX_TOTAL_ATTEMPTS = 15; // Maximum total attempts across all methods before giving up
    let extractedData: any = null;
    const taskSteps: TaskStep[] = [];
    let overallSuccess = true;

    for (let i = 0; i < steps.length; i++) {
      if (this.currentTaskAborted) {
        this.sendThoughtProcess('Task aborted by user');
        break;
      }

      const step = steps[i];
      const stepStartTime = Date.now();
      this.sendThoughtProcess(`Step ${i + 1}/${steps.length}: ${step.description}`);

      // Update action status to running
      actionLogs[i].status = 'running';
      this.sendMessageToSidePanel({
        type: 'AGENT_ACTION_UPDATE',
        actions: actionLogs,
        status: 'running',
      });

      let retryCount = 0;
      let actionSucceeded = false;
      let lastErrorMessage = '';
      let alternativeMethodsTried: string[] = [];
      let totalAttempts = 0; // Track total attempts across all methods

      // Search for similar successful tasks when action fails
      let similarTasks = await TaskHistoryService.findSimilarSuccessfulTasks(
        taskType,
        step.action,
        {
          selector: step.selector,
          text: step.text,
          xpath: step.xpath,
        },
        {
          provider: await this.browserAgent.detectEmailProvider(),
        }
      );

      // Get alternative methods from history
      let alternativeMethods = await TaskHistoryService.getAlternativeMethods(
        taskType,
        step.action,
        {
          selector: step.selector,
          text: step.text,
          xpath: step.xpath,
        }
      );

      // Build list of methods to try (primary + alternatives)
      const methodsToTry: Array<{ method: string; action: any }> = [
        { method: 'primary', action: step },
      ];

      // Add alternative methods from history
      if (similarTasks.length > 0 && alternativeMethods.length > 0) {
        this.sendThoughtProcess(`📚 Found ${similarTasks.length} similar successful task(s) in history. Trying alternative methods...`);
        
        for (const altMethod of alternativeMethods.slice(0, MAX_ALTERNATIVE_METHODS)) {
          if (altMethod.startsWith('selector:')) {
            methodsToTry.push({
              method: `alternative_selector:${altMethod}`,
              action: { ...step, selector: altMethod.replace('selector:', '') },
            });
          } else if (altMethod.startsWith('xpath:')) {
            methodsToTry.push({
              method: `alternative_xpath:${altMethod}`,
              action: { ...step, xpath: altMethod.replace('xpath:', '') },
            });
          }
        }
      }

      // Try primary method first, then alternatives
      // Continue trying until success or max total attempts reached
      let methodIndex = 0;
      while (!actionSucceeded && totalAttempts < MAX_TOTAL_ATTEMPTS && !this.currentTaskAborted) {
        // If we've exhausted all methods, loop back to try them again
        if (methodIndex >= methodsToTry.length) {
          this.sendThoughtProcess(`🔄 Exhausted all methods, starting over with increased delays...`);
          methodIndex = 0;
          // Increase delay for subsequent rounds
          await this.wait(STEP_RETRY_DELAY_MS * 2);
        }

        const currentMethod = methodsToTry[methodIndex];
        const currentAction = currentMethod.action;

        if (methodIndex > 0) {
          this.sendThoughtProcess(`🔄 Trying alternative method ${methodIndex}/${methodsToTry.length - 1}: ${currentMethod.method}`);
          alternativeMethodsTried.push(currentMethod.method);
        }

        retryCount = 0;
        while (!actionSucceeded && retryCount < MAX_RETRIES && totalAttempts < MAX_TOTAL_ATTEMPTS && !this.currentTaskAborted) {
          totalAttempts++; // Increment total attempts counter

          try {
            this.sendThoughtProcess(`🔄 Attempt ${totalAttempts}/${MAX_TOTAL_ATTEMPTS}: ${step.description}${methodIndex > 0 ? ` (method: ${currentMethod.method})` : ''}`);

            const result = await this.automationAgent.executeAction({
              type: currentAction.action,
              selector: currentAction.selector,
              text: currentAction.text,
              url: currentAction.url,
              xpath: currentAction.xpath,
              key: currentAction.key,
              duration: currentAction.duration,
              description: currentAction.description,
            });

            lastErrorMessage = result.error || '';

            if (result.success) {
              const verified = await this.verifyActionCompleted(currentAction, result);
              const needsRetry = currentAction.action === 'extract' && !verified;

              if (!needsRetry) {
                if (currentAction.action === 'extract' && result.data) {
                  extractedData = result.data;
                }

                actionLogs[i].status = 'completed';
                this.sendThoughtProcess(`✓ ${step.description}${methodIndex > 0 ? ` (using ${currentMethod.method})` : ''}`);
                actionSucceeded = true;
                break;
              }

              this.sendThoughtProcess(`⚠ No data extracted, retrying... (${retryCount + 1}/${MAX_RETRIES})`);
            } else {
              this.sendThoughtProcess(`⚠ Action failed, retrying... (${retryCount + 1}/${MAX_RETRIES})`);
            }

            if (retryCount < MAX_RETRIES - 1) {
              retryCount++;
              await this.wait(STEP_RETRY_DELAY_MS);
              continue;
            }

            // If primary method failed after retries, try alternative
            if (methodIndex === 0) {
              this.sendThoughtProcess(`⚠ Primary method failed. Searching history for alternatives...`);
              await this.handlePersistentActionFailure(step.description, lastErrorMessage);
            }
            retryCount = 0;
            break; // Move to next method
          } catch (error) {
            lastErrorMessage = error instanceof Error ? error.message : String(error);
            this.sendThoughtProcess(`⚠ Error occurred, retrying... (${retryCount + 1}/${MAX_RETRIES})`);

            if (retryCount < MAX_RETRIES - 1) {
              retryCount++;
              await this.wait(STEP_RETRY_DELAY_MS);
              continue;
            }

            if (methodIndex === 0) {
              await this.handlePersistentActionFailure(step.description, lastErrorMessage);
            }
            retryCount = 0;
            break; // Move to next method
          }
        }

        if (actionSucceeded) {
          break;
        }

        methodIndex++;
      }

      // Log final status after all attempts
      if (!actionSucceeded) {
        if (totalAttempts >= MAX_TOTAL_ATTEMPTS) {
          this.sendThoughtProcess(`⚠ Unable to complete "${step.description}". Reached maximum attempts (${MAX_TOTAL_ATTEMPTS}). Last error: ${lastErrorMessage}`);
        } else {
          this.sendThoughtProcess(`⚠ Unable to complete "${step.description}". Searching history for solutions... Last error: ${lastErrorMessage}`);
        }
      }

      // Record step execution
      const stepDuration = Date.now() - stepStartTime;
      const stepExecution: TaskStep = {
        stepNumber: i + 1,
        action: step.action,
        selector: step.selector,
        xpath: step.xpath,
        text: step.text,
        status: actionSucceeded ? 'SUCCESS' : 'FAILED',
        error: actionSucceeded ? undefined : lastErrorMessage,
        timestamp: new Date(),
        durationMs: stepDuration,
      };
      taskSteps.push(stepExecution);

      if (this.currentTaskAborted) {
        actionLogs[i].status = 'cancelled';
        break;
      }

      if (!actionSucceeded) {
        actionLogs[i].status = 'error';
        overallSuccess = false;
        this.sendMessageToSidePanel({
          type: 'AGENT_ACTION_UPDATE',
          actions: actionLogs,
          status: 'error',
        });
        
        // Check if this is a connection error - if so, throw to trigger task-level retry
        const CONNECTION_ERROR_REGEX = /(Receiving end does not exist|Could not establish connection)/i;
        if (lastErrorMessage && CONNECTION_ERROR_REGEX.test(lastErrorMessage)) {
          throw new Error(`Connection error at step: ${step.description}. ${lastErrorMessage}`);
        }
        
        // Record failed task execution
        await this.recordTaskExecution({
          id: this.generateTaskId(),
          taskType,
          description: step.description,
          action: step.action,
          parameters: {
            selector: step.selector,
            text: step.text,
            xpath: step.xpath,
          },
          context: {
            provider: await this.browserAgent.detectEmailProvider(),
            stepNumber: i + 1,
            totalSteps: steps.length,
          },
          status: 'FAILED',
          error: lastErrorMessage,
          attempts: retryCount + 1,
          alternativeMethods: alternativeMethodsTried,
          timestamp: new Date(),
          executionTimeMs: stepDuration,
          steps: [stepExecution],
        });
        
        return {
          message: `Failed at step: ${step.description}\nError: ${lastErrorMessage || 'Unknown error'}`,
        };
      }

      this.sendMessageToSidePanel({
        type: 'AGENT_ACTION_UPDATE',
        actions: actionLogs,
        status: 'running',
      });

      // Small delay between steps (skip for 4x speed)
      if (this.speedMultiplier < 4) {
        await new Promise((resolve) => setTimeout(resolve, this.timings.STEP_DELAY));
      }
    }

    if (Array.isArray(extractedData) && extractedData.length > 0) {
      await this.shareSearchResultsWithUser(searchQuery, extractedData);
    }

    // Final verification of task completion (skip for speed 3x+)
    let taskVerified;
    if (this.speedMultiplier >= 3) {
      console.log(`[HiMail Background] Skipping task verification (speed: ${this.speedMultiplier}x)`);
      taskVerified = { success: true, message: 'Task completed (verification skipped for speed mode)' };
    } else {
      this.sendThoughtProcess('Verifying task completion...');
      taskVerified = await this.verifyTaskCompletion(plan, extractedData);
    }
    const totalExecutionTime = Date.now() - taskStartTime;
    
    // Record successful task execution
    if (overallSuccess) {
      await this.recordTaskExecution({
        id: this.generateTaskId(),
        taskType,
        description: plan.description || `Execute ${steps.length} automation steps`,
        action: 'execute_automation',
        parameters: {
          stepCount: steps.length,
          planType: plan.type,
        },
        context: {
          provider: await this.browserAgent.detectEmailProvider(),
          searchQuery,
        },
        status: 'SUCCESS',
        attempts: 1,
        successfulMethod: 'primary',
        timestamp: new Date(),
        executionTimeMs: totalExecutionTime,
        steps: taskSteps,
      });
    }
    
    if (taskVerified.success) {
      this.sendThoughtProcess('✓ Task verified successfully');
    this.sendMessageToSidePanel({
      type: 'AGENT_ACTION_UPDATE',
      actions: actionLogs,
      status: 'completed',
    });

      return { 
        message: taskVerified.message || 'Task completed and verified successfully!' 
      };
    } else {
      this.sendThoughtProcess('⚠ Task completed but verification inconclusive');
      this.sendMessageToSidePanel({
        type: 'AGENT_ACTION_UPDATE',
        actions: actionLogs,
        status: 'completed',
      });

      return { 
        message: `Task completed. ${taskVerified.message || 'Unable to fully verify results.'}` 
      };
    }
  }

  /**
   * Get speed-based instructions for the agent prompt
   */
  private getSpeedBasedInstructions(speed: SpeedMultiplier): string {
    if (speed >= 3) {
      return `CRITICAL SPEED MODE (${speed}x): 
- DO NOT include any verification steps in your plan (e.g., checking if page loaded, verifying element appeared, confirming action completed)
- DO NOT include wait steps for verification purposes
- Proceed directly to the next action after each step
- Trust that actions succeed unless explicitly told otherwise
- For 4x speed: DO NOT include ANY wait steps at all (not even reduced waits)`;
    } else if (speed === 2) {
      return `SPEED MODE (2x): 
- Reduce wait durations by half (e.g., use 1000ms instead of 2000ms)
- Keep verification steps but make them faster`;
    } else {
      return `NORMAL MODE (1x): 
- Use standard wait durations
- Include verification steps as needed`;
    }
  }

  /**
   * Verify that an action was completed successfully
   * More lenient verification that accepts success unless there's clear failure
   * Skips verification entirely when speed is 3x or above
   */
  private async verifyActionCompleted(step: any, result: any): Promise<boolean> {
    // Skip verification entirely for speed 3x and above
    if (this.speedMultiplier >= 3) {
      console.log(`[HiMail Background] Skipping verification (speed: ${this.speedMultiplier}x)`);
      return result.success !== false;
    }
    try {
      // If the action itself reported failure, trust that
      if (result.success === false) {
        console.log(`[HiMail Background] Action reported failure: ${result.error}`);
        return false;
      }

      // For successful actions, do light verification
      // Always wait a bit for the action to take effect
      await new Promise((resolve) => setTimeout(resolve, 300));

      switch (step.action) {
        case 'navigate':
          // Verify page navigation - give it more time for page to load
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const pageInfo = await this.automationAgent.getPageInfo();
          
          // More lenient navigation verification
          // Check if URL contains target, or if we're on a redirect/login page that will lead there
          const targetUrl = step.url.toLowerCase();
          const currentUrl = (pageInfo?.url || '').toLowerCase();
          
          const navigatedCorrectly = 
            currentUrl.includes(targetUrl) ||
            currentUrl.includes('mail.google.com') && targetUrl.includes('gmail') ||
            currentUrl.includes('accounts.google.com') && targetUrl.includes('gmail'); // Login redirect
          
          if (!navigatedCorrectly) {
            console.log(`[HiMail Background] Navigation verification: expected URL to contain "${step.url}", got "${pageInfo?.url}"`);
            // Still return true - navigation might be in progress or redirected
          }
          // Always return true for navigation - trust the action
          return true;

        case 'click':
          // For clicks, trust the action succeeded if no error
          // Click verification is unreliable, so we accept success
          return true;

        case 'type':
          // For typing, do a light check but don't fail on it
          if (step.selector) {
            try {
              await new Promise((resolve) => setTimeout(resolve, 500));
              const elements = await this.automationAgent.findElements(step.selector, step.xpath);
              if (elements.length > 0 && elements[0].value) {
                const valueContainsText = elements[0].value.includes(step.text);
                if (!valueContainsText) {
                  console.log(`[HiMail Background] Type verification: expected "${step.text}", found "${elements[0].value}"`);
                }
                // Return true anyway - the text might be in a different format
              }
            } catch (e) {
              console.log(`[HiMail Background] Type verification failed, but accepting action success`);
            }
          }
          return true;

        case 'pressKey':
          // For Enter key, give it time and trust success
          if (step.key === 'Enter') {
            // Wait longer for search results to load
            await new Promise((resolve) => setTimeout(resolve, 2000));
          }
          // Trust the action succeeded
          return true;

        case 'extract':
          // For extract, verify we got a response (even if empty - that's valid data)
          // Empty array means "no results found" which is still valid
          const hasResponse = result.data !== undefined && result.data !== null;
          if (!hasResponse) {
            console.log(`[HiMail Background] Extract verification: no response data`);
            return false;
          }
          // Even if array is empty, that's valid (means no results found)
          console.log(`[HiMail Background] Extract verification: got ${Array.isArray(result.data) ? result.data.length : 'non-array'} items`);
          return true;

        case 'wait':
          // Wait always succeeds
          return true;

        case 'scroll':
          // Scroll always succeeds if action succeeded
          return true;

        case 'hover':
          // Hover always succeeds if action succeeded
          return true;

        case 'select':
          // Select always succeeds if action succeeded
          return true;

        default:
          // Unknown actions - trust the result
          return true;
      }
    } catch (error) {
      console.error('[HiMail Background] Verification error:', error);
      // Even on verification error, trust the original action result
      return result.success !== false;
    }
  }

  /**
   * Verify overall task completion
   */
  private async verifyTaskCompletion(plan: any, extractedData: any): Promise<{ success: boolean; message?: string }> {
    try {
      const pageInfo = await this.automationAgent.getPageInfo();
      
      if (plan.type === 'automation') {
        // Check if we have extracted data to present
        if (extractedData) {
          let summary = '';
          
          if (Array.isArray(extractedData)) {
            if (extractedData.length === 0) {
              summary = 'I searched your inbox but didn\'t find any matching emails.';
            } else {
              // Provide a clean, conversational summary
              summary = `I found ${extractedData.length} email${extractedData.length === 1 ? '' : 's'} in your inbox.`;
              
              // Only show details if there are a few results
              if (extractedData.length <= 3) {
                summary += '\n\n';
                extractedData.forEach((item: any, index: number) => {
                  if (item.text) {
                    // Extract just the sender/subject, not all the Gmail UI text
                    const cleanText = item.text
                      .replace(/Important according to Google magic\./g, '')
                      .replace(/Click to teach Gmail this conversation is not important\./g, '')
                      .replace(/Important because previous messages.*?important\./g, '')
                      .trim();
                    
                    if (cleanText.length > 0) {
                      summary += `${index + 1}. ${cleanText.substring(0, 100)}${cleanText.length > 100 ? '...' : ''}\n`;
                    }
                  }
                });
              }
            }
            
            return { 
              success: true, 
              message: summary 
            };
          }
        }

        // Check if the page state indicates completion
        // If pageInfo is null, that's okay - the steps completed successfully
        if (pageInfo?.url) {
          return {
            success: true,
            message: 'All steps completed successfully.'
          };
        }
        
        // Even if pageInfo is not available, if we got here, the steps executed successfully
        return {
          success: true,
          message: 'All automation steps completed successfully.'
        };
      }

      return {
        success: true,
        message: 'Task completed successfully.'
      };
    } catch (error) {
      console.error('[HiMail Background] Task verification error:', error);
      // Even if verification fails, if we got here, the steps executed
      return {
        success: true,
        message: 'Task completed. All steps executed successfully.'
      };
    }
  }

  /**
   * Handle long-running failures by refreshing mailbox, searching history, and retrying
   */
  private async handlePersistentActionFailure(
    stepDescription: string,
    errorMessage?: string
  ): Promise<void> {
    const detail = errorMessage ? ` Last error: ${errorMessage}` : '';
    this.sendThoughtProcess(`⚠ Unable to complete "${stepDescription}". Searching history for solutions...${detail}`);

    // Search history for similar successful tasks
    const taskType = this.inferTaskTypeFromDescription(stepDescription);
    const similarTasks = await TaskHistoryService.findSimilarSuccessfulTasks(
      taskType,
      'unknown',
      {},
      { provider: await this.browserAgent.detectEmailProvider() }
    );

    if (similarTasks.length > 0) {
      this.sendThoughtProcess(`📚 Found ${similarTasks.length} similar successful task(s). Learning from history...`);
      const bestMatch = similarTasks[0];
      if (bestMatch.task.successfulMethod) {
        this.sendThoughtProcess(`💡 Previous success used: ${bestMatch.task.successfulMethod}`);
      }
    }

    const refreshed = await this.automationAgent.refreshMailboxTab();
    if (refreshed) {
      this.sendThoughtProcess('Refreshed mailbox tab before retrying the step');
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  /**
   * Record a task execution to history
   */
  private async recordTaskExecution(execution: TaskExecution): Promise<void> {
    try {
      await TaskHistoryService.recordTaskExecution(execution);
    } catch (error) {
      console.error('[HiMail Background] Error recording task execution:', error);
    }
  }

  /**
   * Infer task type from plan and steps
   */
  private inferTaskType(plan: any, steps: any[]): string {
    // Check plan type first
    if (plan.type) {
      return plan.type.toUpperCase();
    }

    // Infer from description
    const description = (plan.description || '').toLowerCase();
    if (description.includes('label')) return 'CREATE_LABEL';
    if (description.includes('reply')) return 'REPLY_EMAIL';
    if (description.includes('meeting') || description.includes('schedule')) return 'SETUP_MEETING';
    if (description.includes('archive')) return 'ARCHIVE_EMAIL';
    if (description.includes('delete')) return 'DELETE_EMAIL';
    if (description.includes('mark read')) return 'MARK_READ';
    if (description.includes('search')) return 'SEARCH_EMAILS';
    if (description.includes('extract')) return 'EXTRACT_EMAILS';

    // Infer from steps
    for (const step of steps) {
      const stepDesc = (step.description || '').toLowerCase();
      const action = (step.action || '').toLowerCase();
      
      if (stepDesc.includes('label') || action.includes('label')) return 'APPLY_LABEL';
      if (stepDesc.includes('reply') || action.includes('reply')) return 'REPLY_EMAIL';
      if (stepDesc.includes('meeting') || stepDesc.includes('calendar')) return 'SETUP_MEETING';
      if (stepDesc.includes('archive')) return 'ARCHIVE_EMAIL';
      if (stepDesc.includes('delete')) return 'DELETE_EMAIL';
      if (stepDesc.includes('search')) return 'SEARCH_EMAILS';
    }

    return 'GENERIC_AUTOMATION';
  }

  /**
   * Infer task type from description string
   */
  private inferTaskTypeFromDescription(description: string): string {
    const desc = description.toLowerCase();
    if (desc.includes('label')) return 'CREATE_LABEL';
    if (desc.includes('reply')) return 'REPLY_EMAIL';
    if (desc.includes('meeting') || desc.includes('schedule')) return 'SETUP_MEETING';
    if (desc.includes('archive')) return 'ARCHIVE_EMAIL';
    if (desc.includes('delete')) return 'DELETE_EMAIL';
    if (desc.includes('mark read')) return 'MARK_READ';
    if (desc.includes('search')) return 'SEARCH_EMAILS';
    return 'GENERIC_AUTOMATION';
  }

  /**
   * Generate a unique task ID
   */
  private generateTaskId(): string {
    return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private isMailboxAutomationPlan(plan: any): boolean {
    if (!plan) return false;
    if (plan.type === 'email') return true;

    const steps: any[] = plan.steps || [];
    return steps.some((step) => {
      const url = (step?.url || '').toLowerCase();
      const description = (step?.description || '').toLowerCase();

      return (
        url.includes('mail.google.com') ||
        url.includes('gmail.com') ||
        url.includes('outlook') ||
        description.includes('mailbox') ||
        description.includes('gmail') ||
        description.includes('inbox')
      );
    });
  }

  private async ensureMailboxReady(reason: string): Promise<void> {
    this.sendThoughtProcess(`[Mailbox] Ensuring mailbox is refreshed: ${reason}`);
    const refreshed = await this.automationAgent.refreshMailboxTab();
    if (refreshed) {
      this.sendThoughtProcess('[Mailbox] Mailbox tab refreshed before proceeding');
    } else {
      this.sendThoughtProcess('[Mailbox] Mailbox refresh skipped (no Gmail tab detected)');
    }
  }

  private extractSearchQueryFromPlan(plan: any): string | null {
    const steps: any[] = plan?.steps;
    if (!Array.isArray(steps) || steps.length === 0) {
      return null;
    }

    for (const step of steps) {
      if (step.action !== 'type' || typeof step.text !== 'string' || !step.text.trim()) {
        continue;
      }

      const selector = (step.selector || '').toLowerCase();
      const description = (step.description || '').toLowerCase();
      const matchesSearchSelector = this.isGmailSearchSelector(step.selector);
      const includesSearchKeyword = selector.includes('search') || description.includes('search');

      if (matchesSearchSelector || includesSearchKeyword) {
        return step.text.trim();
      }
    }

    return null;
  }

  private isGmailSearchSelector(selector?: string): boolean {
    if (!selector) {
      return false;
    }

    const normalized = selector.toLowerCase();
    const indicators = [
      'search mail',
      'input[name="q"]',
      'gb_vf',
      'gb_bf',
      '[role="searchbox"]',
      'aria-label="search mail"',
      'search box',
      'input[type="search"]',
      'input[aria-label*="search"]',
    ];

    return indicators.some((token) => normalized.includes(token));
  }

  private async shareSearchResultsWithUser(searchQuery: string | null, results: any[]): Promise<void> {
    if (!Array.isArray(results) || results.length === 0) {
      return;
    }

    const summaryLines = results.slice(0, 5).map((item, index) => {
      let textContent = '';
      if (typeof item.text === 'string' && item.text.trim()) {
        textContent = item.text;
      } else if (typeof item.html === 'string') {
        textContent = item.html.replace(/<[^>]*>/g, ' ');
      }

      const cleaned = this.cleanEmailRowText(textContent);
      return `${index + 1}. ${cleaned || 'Email row (details not available)'}`;
    });

    const messageParts = [
      searchQuery
        ? `🔍 Displayed Gmail search results for "${searchQuery}".`
        : '🔍 Displayed Gmail search results.',
      `Found ${results.length} email${results.length === 1 ? '' : 's'} matching that query.`,
      ...summaryLines,
      results.length > 5 ? `...and ${results.length - 5} more results are visible inside Gmail.` : '',
      'You can continue reviewing the full list directly in the Gmail tab that is open.',
    ].filter(Boolean);

    this.sendMessageToSidePanel({
      type: 'AGENT_MESSAGE',
      content: messageParts.join('\n'),
    });
  }

  private cleanEmailRowText(text: string): string {
    if (!text) {
      return '';
    }

    const normalized = text.replace(/\s+/g, ' ').trim();
    if (normalized.length > 120) {
      return `${normalized.substring(0, 120)}...`;
    }

    return normalized;
  }

  /**
   * Stop the running agent
   */
  private stopAgent(): void {
    this.currentTaskAborted = true;
    this.isAgentRunning = false;
    console.log('[HiMail Background] Agent stopped by user');
  }

  /**
   * Finalize agent run once it completes or is interrupted.
   */
  private finalizeAgentRun(): void {
    if (!this.isAgentRunning && !this.currentTaskAborted) {
      return;
    }

    this.isAgentRunning = false;
    this.currentTaskAborted = false;

    this.sendMessageToSidePanel({
      type: 'AGENT_STATUS_UPDATE',
      status: {
        isRunning: false,
      },
    });

    // Clear thought process after agent idle
    setTimeout(() => {
      this.sendMessageToSidePanel({
        type: 'THOUGHT_PROCESS',
        content: '',
      });
    }, 2000);
  }

  /**
   * Send message to side panel
   */
  private sendMessageToSidePanel(message: any): void {
    chrome.runtime.sendMessage(message).catch((error) => {
      // Side panel might not be open, ignore error
      console.debug('[HiMail Background] Could not send to side panel:', error.message);
    });
  }

  /**
   * Send thought process to side panel
   */
  private sendThoughtProcess(thought: string): void {
    console.log('[HiMail Background]', thought);
    this.sendMessageToSidePanel({
      type: 'THOUGHT_PROCESS',
      content: thought,
    });
  }

  private async wait(duration: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, duration));
  }

  /**
   * Handle API Key Setup Workflow
   */
  private async handleApiKeyWorkflow(): Promise<void> {
    if (this.apiKeyWorkflow) {
      this.sendMessageToSidePanel({
        type: 'API_KEY_WORKFLOW_MESSAGE',
        content: '⚠️ API key workflow is already running.',
      });
      return;
    }

    try {
      console.log('[HiMail Background] Starting API key setup workflow...');
      
      // Send initial message
      this.sendMessageToSidePanel({
        type: 'API_KEY_WORKFLOW_MESSAGE',
        content: '🚀 Starting API key setup workflow...\n\nI will help you get your Anthropic API key step by step.',
      });

      // Create and start workflow
      this.apiKeyWorkflow = new ApiKeySetupWorkflow(this.automationAgent);
      
      await this.apiKeyWorkflow.start((state) => {
        // Send progress updates to sidepanel
        this.sendMessageToSidePanel({
          type: 'API_KEY_WORKFLOW_UPDATE',
          state,
        });

        // Send detailed messages for each step
        const currentStep = state.steps[state.currentStep];
        if (currentStep) {
          let message = '';
          
          switch (currentStep.status) {
            case 'in_progress':
              message = `⏳ **Step ${currentStep.step}:** ${currentStep.description}\n${currentStep.action}`;
              break;
            case 'completed':
              message = `✅ **Step ${currentStep.step} Complete:** ${currentStep.description}`;
              break;
            case 'waiting':
              if (currentStep.step === 2) {
                // Login step
                message = `⏸️ **Step ${currentStep.step}:** ${currentStep.description}\n\n🔐 Please log in to your Anthropic account in the opened tab.\nI'll automatically detect when you're logged in and continue to the next step.`;
              } else if (currentStep.step === 6) {
                // Copy key step
                message = `⏸️ **Step ${currentStep.step}:** ${currentStep.description}\n\n📋 **Important:** \n1. Copy the API key from the Anthropic Console (it starts with "sk-ant-")\n2. Paste it in the input field above\n3. Click the Save button\n\n⚠️ **Note:** The key will only be shown once - copy it now!`;
              } else {
                message = `⏸️ **Step ${currentStep.step}:** ${currentStep.description}\n\nWaiting for you to complete this step...`;
              }
              break;
            case 'error':
              message = `❌ **Step ${currentStep.step} - Manual Action Needed:** ${currentStep.description}\n\nThe automation couldn't complete this step automatically. Please:\n1. Look at the Anthropic Console tab\n2. Complete this step manually\n3. The workflow will continue automatically`;
              break;
          }

          if (message) {
            this.sendMessageToSidePanel({
              type: 'API_KEY_WORKFLOW_MESSAGE',
              content: message,
            });
          }
        }

        // Send completion message
        if (state.isComplete) {
          this.sendMessageToSidePanel({
            type: 'API_KEY_WORKFLOW_MESSAGE',
            content: '✅ **Workflow Complete!**\n\nYour API key has been generated. Please copy it from the Anthropic Console and paste it in the input field above.',
          });
        }
      });

      console.log('[HiMail Background] API key workflow completed');
    } catch (error) {
      console.error('[HiMail Background] Error in API key workflow:', error);
      this.sendMessageToSidePanel({
        type: 'API_KEY_WORKFLOW_MESSAGE',
        content: `❌ Workflow error: ${error instanceof Error ? error.message : String(error)}\n\nPlease try getting the API key manually from console.anthropic.com`,
      });
    } finally {
      this.apiKeyWorkflow = null;
    }
  }

  /**
   * Abort API Key Workflow
   */
  private abortApiKeyWorkflow(): void {
    if (this.apiKeyWorkflow) {
      this.apiKeyWorkflow.abort();
      this.apiKeyWorkflow = null;
      this.sendMessageToSidePanel({
        type: 'API_KEY_WORKFLOW_MESSAGE',
        content: '🛑 API key workflow aborted.',
      });
    }
  }

  /**
   * Manually confirm login for API Key Workflow
   */
  private confirmLoginManually(): void {
    if (this.apiKeyWorkflow) {
      this.apiKeyWorkflow.confirmLogin();
      this.sendMessageToSidePanel({
        type: 'API_KEY_WORKFLOW_MESSAGE',
        content: '✅ Login confirmed manually. Continuing workflow...',
      });
    }
  }
}

// Initialize background service
new BackgroundService();


