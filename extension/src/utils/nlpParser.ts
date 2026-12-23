/**
 * Natural Language Parser for Task Configuration
 * Extracts intent, action, frequency, time, and parameters from user input
 */

export interface ParsedTask {
  intent: 'CREATE_SCHEDULE' | 'CREATE_WORKFLOW' | 'MODIFY_SCHEDULE' | 'UNKNOWN';
  action?: 'SCAN_INBOX' | 'FILTER_SPAM' | 'GENERATE_BRIEF' | 'PROCESS_EMAILS' | 'CATEGORIZE_ONLY';
  frequency?: 'ONCE' | 'DAILY' | 'HOURLY' | 'EVERY_30_MIN' | 'EVERY_10_MIN';
  time?: string; // HH:MM format
  parameters?: {
    maxEmails?: number;
    applyLabels?: boolean;
    notifyOnComplete?: boolean;
  };
  name?: string;
  description?: string;
  confidence: number; // 0-1, how confident we are in the parsing
  suggestions?: string[]; // Suggestions for missing info
}

/**
 * Parse natural language input into task configuration
 */
export class NLPParser {
  /**
   * Main parse function
   */
  static parse(input: string): ParsedTask {
    const normalizedInput = input.toLowerCase().trim();
    
    // Detect intent
    const intent = this.detectIntent(normalizedInput);
    
    if (intent === 'UNKNOWN') {
      return {
        intent: 'UNKNOWN',
        confidence: 0,
        suggestions: [
          'Try phrases like: "Set up daily inbox scan at 9 AM"',
          'Or: "Create a task to filter spam emails every hour"',
          'Or: "Generate daily brief at 8:00 AM"',
        ],
      };
    }
    
    // Extract action
    const action = this.extractAction(normalizedInput);
    
    // Extract frequency
    const frequency = this.extractFrequency(normalizedInput);
    
    // Extract time
    const time = this.extractTime(normalizedInput);
    
    // Extract parameters
    const parameters = this.extractParameters(normalizedInput);
    
    // Generate name and description
    const name = this.generateTaskName(action, frequency, time);
    const description = this.generateTaskDescription(normalizedInput, action);
    
    // Calculate confidence
    const confidence = this.calculateConfidence(action, frequency, time);
    
    // Generate suggestions for missing info
    const suggestions = this.generateSuggestions(action, frequency, time);
    
    return {
      intent,
      action,
      frequency,
      time,
      parameters,
      name,
      description,
      confidence,
      suggestions,
    };
  }
  
  /**
   * Detect the user's intent
   */
  private static detectIntent(input: string): ParsedTask['intent'] {
    // Explicit creation patterns
    const createPatterns = [
      /set\s*up/i,
      /create/i,
      /add/i,
      /new/i,
      /schedule/i,
      /automate/i,
      /help\s*me\s*(set\s*up|create|add)/i,
    ];
    
    for (const pattern of createPatterns) {
      if (pattern.test(input)) {
        return 'CREATE_SCHEDULE';
      }
    }
    
    // Action-based intent detection - if the input describes an action with timing, 
    // it's likely a schedule creation request
    const actionPatterns = [
      /generate/i,      // "Generate daily brief..."
      /scan/i,          // "Scan my inbox..."
      /filter/i,        // "Filter spam..."
      /categorize/i,    // "Categorize my emails..."
      /process/i,       // "Process emails..."
      /organize/i,      // "Organize my inbox..."
      /check/i,         // "Check inbox..."
      /delete\s*spam/i, // "Delete spam..."
      /label/i,         // "Label my emails..."
    ];
    
    // If input has an action pattern AND a timing/frequency pattern, treat as schedule creation
    const timingPatterns = [
      /daily/i,
      /every\s*day/i,
      /hourly/i,
      /every\s*hour/i,
      /every\s*\d+\s*min/i,
      /at\s*\d+/i,       // "at 9:00 AM"
      /\d+:\d+/i,        // time format
      /\d+\s*(am|pm)/i,  // "9 AM"
    ];
    
    const hasAction = actionPatterns.some(pattern => pattern.test(input));
    const hasTiming = timingPatterns.some(pattern => pattern.test(input));
    
    if (hasAction && hasTiming) {
      return 'CREATE_SCHEDULE';
    }
    
    // If it has just an action word and sounds like a task request
    if (hasAction) {
      return 'CREATE_SCHEDULE';
    }
    
    return 'UNKNOWN';
  }
  
  /**
   * Extract action from input
   */
  private static extractAction(input: string): ParsedTask['action'] | undefined {
    // Daily brief / report generation
    if (
      /daily\s*(brief|report|summary)/i.test(input) ||
      /generate\s*(brief|report|summary)/i.test(input) ||
      /email\s*summary/i.test(input)
    ) {
      return 'GENERATE_BRIEF';
    }
    
    // Spam filtering
    if (
      /spam/i.test(input) ||
      /filter\s*spam/i.test(input) ||
      /delete\s*(spam|junk)/i.test(input) ||
      /categorize.*delete.*spam/i.test(input) ||
      /categorize.*spam/i.test(input)
    ) {
      return 'FILTER_SPAM';
    }
    
    // Full email processing with labels
    if (
      /process\s*emails/i.test(input) ||
      /organize\s*emails/i.test(input) ||
      /label\s*emails/i.test(input) ||
      /apply\s*labels/i.test(input)
    ) {
      return 'PROCESS_EMAILS';
    }
    
    // Inbox scanning
    if (
      /scan\s*(inbox|mailbox|emails)/i.test(input) ||
      /check\s*(inbox|mailbox|emails)/i.test(input) ||
      /inbox\s*scan/i.test(input)
    ) {
      return 'SCAN_INBOX';
    }
    
    // Categorize only (explicit)
    if (
      /categorize\s*only/i.test(input) ||
      /just\s*categorize/i.test(input)
    ) {
      return 'CATEGORIZE_ONLY';
    }
    
    // General categorize with labels (includes "categorize...labels", "categorize...into")
    if (
      /categorize/i.test(input) && /label/i.test(input) ||
      /categorize.*into/i.test(input)
    ) {
      return 'PROCESS_EMAILS';
    }
    
    // General categorize (defaults to scan which includes categorization)
    if (/categorize/i.test(input)) {
      return 'SCAN_INBOX';
    }
    
    // Default: if no specific action detected, default to SCAN_INBOX
    // This covers general phrases like "daily at 9 AM"
    if (/daily|hourly|every/i.test(input)) {
      return 'SCAN_INBOX';
    }
    
    return undefined;
  }
  
  /**
   * Extract frequency from input
   */
  private static extractFrequency(input: string): ParsedTask['frequency'] | undefined {
    // Daily
    if (/daily|every\s*day/i.test(input)) {
      return 'DAILY';
    }
    
    // Hourly
    if (/hourly|every\s*hour/i.test(input)) {
      return 'HOURLY';
    }
    
    // Every 30 minutes
    if (/every\s*30\s*min|every\s*half\s*hour|twice.*hour/i.test(input)) {
      return 'EVERY_30_MIN';
    }
    
    // Every 10 minutes
    if (/every\s*10\s*min|every\s*ten\s*min/i.test(input)) {
      return 'EVERY_10_MIN';
    }
    
    // Once
    if (/once|one\s*time/i.test(input)) {
      return 'ONCE';
    }
    
    return undefined;
  }
  
  /**
   * Extract time from input
   */
  private static extractTime(input: string): string | undefined {
    // Match patterns like "9 AM", "9:00 AM", "21:00", "9:30"
    const timePatterns = [
      // 12-hour format with AM/PM
      /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i,
      // 24-hour format
      /\b(\d{1,2}):(\d{2})\b/,
      // Just hour (assume AM if <= 12, otherwise 24-hour)
      /\bat\s*(\d{1,2})\b/,
    ];
    
    for (const pattern of timePatterns) {
      const match = input.match(pattern);
      if (match) {
        let hours: number;
        let minutes: number = 0;
        
        if (match[3]) {
          // 12-hour format
          hours = parseInt(match[1]);
          minutes = match[2] ? parseInt(match[2]) : 0;
          
          const period = match[3].toLowerCase();
          if (period === 'pm' && hours !== 12) {
            hours += 12;
          } else if (period === 'am' && hours === 12) {
            hours = 0;
          }
        } else if (match[2]) {
          // 24-hour format or time with minutes
          hours = parseInt(match[1]);
          minutes = parseInt(match[2]);
        } else {
          // Just hour
          hours = parseInt(match[1]);
          // If hour is <= 12, keep as is; otherwise assume 24-hour
        }
        
        // Validate
        if (hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) {
          return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
        }
      }
    }
    
    return undefined;
  }
  
  /**
   * Extract parameters from input
   */
  private static extractParameters(input: string): ParsedTask['parameters'] {
    const parameters: ParsedTask['parameters'] = {
      applyLabels: false,
      notifyOnComplete: true,
      maxEmails: 50,
    };
    
    // Check for label application
    if (/apply\s*labels|label\s*emails|with\s*labels/i.test(input)) {
      parameters.applyLabels = true;
    }
    
    // Check for notification preference
    if (/no\s*notif|silent|quietly|don't\s*notify/i.test(input)) {
      parameters.notifyOnComplete = false;
    }
    
    // Extract max emails
    const maxEmailsMatch = input.match(/(\d+)\s*(emails|messages)/i);
    if (maxEmailsMatch) {
      const count = parseInt(maxEmailsMatch[1]);
      if (count > 0 && count <= 500) {
        parameters.maxEmails = count;
      }
    }
    
    return parameters;
  }
  
  /**
   * Generate a task name
   */
  private static generateTaskName(
    action?: ParsedTask['action'],
    frequency?: ParsedTask['frequency'],
    time?: string
  ): string {
    const actionNames: Record<NonNullable<ParsedTask['action']>, string> = {
      SCAN_INBOX: 'Inbox Scan',
      FILTER_SPAM: 'Spam Filter',
      GENERATE_BRIEF: 'Daily Brief',
      PROCESS_EMAILS: 'Email Processing',
      CATEGORIZE_ONLY: 'Email Categorization',
    };
    
    const frequencyNames: Record<NonNullable<ParsedTask['frequency']>, string> = {
      ONCE: 'One-time',
      DAILY: 'Daily',
      HOURLY: 'Hourly',
      EVERY_30_MIN: 'Every 30 Minutes',
      EVERY_10_MIN: 'Every 10 Minutes',
    };
    
    let name = '';
    
    if (frequency) {
      name += frequencyNames[frequency] + ' ';
    }
    
    if (action) {
      name += actionNames[action];
    } else {
      name += 'Task';
    }
    
    if (time && (frequency === 'DAILY' || frequency === 'ONCE')) {
      name += ` at ${time}`;
    }
    
    return name.trim();
  }
  
  /**
   * Generate a task description
   */
  private static generateTaskDescription(
    input: string,
    action?: ParsedTask['action']
  ): string {
    const actionDescriptions: Record<NonNullable<ParsedTask['action']>, string> = {
      SCAN_INBOX: 'Scans and categorizes emails in your inbox',
      FILTER_SPAM: 'Filters and removes spam emails',
      GENERATE_BRIEF: 'Generates a summary of your emails',
      PROCESS_EMAILS: 'Processes emails and applies category labels',
      CATEGORIZE_ONLY: 'Categorizes emails without applying labels',
    };
    
    if (action) {
      return actionDescriptions[action];
    }
    
    // Fallback: use part of the original input
    return input.substring(0, 100);
  }
  
  /**
   * Calculate confidence score
   */
  private static calculateConfidence(
    action?: ParsedTask['action'],
    frequency?: ParsedTask['frequency'],
    time?: string
  ): number {
    let confidence = 0;
    
    if (action) confidence += 0.4;
    if (frequency) confidence += 0.4;
    if (time && (frequency === 'DAILY' || frequency === 'ONCE')) confidence += 0.2;
    
    return Math.min(confidence, 1.0);
  }
  
  /**
   * Generate suggestions for missing information
   */
  private static generateSuggestions(
    action?: ParsedTask['action'],
    frequency?: ParsedTask['frequency'],
    time?: string
  ): string[] {
    const suggestions: string[] = [];
    
    if (!action) {
      suggestions.push('What would you like to do? (scan inbox, filter spam, generate brief)');
    }
    
    if (!frequency) {
      suggestions.push('How often? (daily, hourly, every 30 minutes)');
    }
    
    if (!time && (frequency === 'DAILY' || frequency === 'ONCE')) {
      suggestions.push('At what time? (e.g., 9:00 AM, 14:30)');
    }
    
    return suggestions;
  }
  
  /**
   * Generate follow-up question for missing info
   */
  static generateFollowUpQuestion(parsedTask: ParsedTask): string | null {
    if (parsedTask.suggestions && parsedTask.suggestions.length > 0) {
      return parsedTask.suggestions[0];
    }
    return null;
  }
  
  /**
   * Validate if task is complete enough to create
   */
  static isTaskComplete(parsedTask: ParsedTask): boolean {
    // At minimum, we need an action
    if (!parsedTask.action) {
      return false;
    }
    
    // If we have action but no frequency, we can default to DAILY
    if (!parsedTask.frequency) {
      return false;
    }
    
    // If frequency is DAILY or ONCE, time is required
    if ((parsedTask.frequency === 'DAILY' || parsedTask.frequency === 'ONCE') && !parsedTask.time) {
      return false;
    }
    
    return true;
  }
  
  /**
   * Auto-complete task with sensible defaults
   */
  static autoCompleteTask(parsedTask: ParsedTask): ParsedTask {
    const completed = { ...parsedTask };
    
    // If action exists but no frequency, default to DAILY
    if (completed.action && !completed.frequency) {
      completed.frequency = 'DAILY';
      completed.time = '09:00'; // Default to 9 AM
      completed.name = this.generateTaskName(completed.action, completed.frequency, completed.time);
      completed.description = this.generateTaskDescription('', completed.action);
      completed.confidence = Math.min(completed.confidence + 0.2, 1.0);
    }
    
    // If DAILY but no time, default to 9 AM
    if (completed.frequency === 'DAILY' && !completed.time) {
      completed.time = '09:00';
      completed.name = this.generateTaskName(completed.action, completed.frequency, completed.time);
      completed.confidence = Math.min(completed.confidence + 0.1, 1.0);
    }
    
    return completed;
  }
}
