/**
 * Task Configurator Service
 * Converts parsed NLP input into actual Schedule or Workflow objects
 */

import type { Schedule, ScheduleAction, ScheduleFrequency } from '../types/schedule';
import type { ParsedTask } from './nlpParser';

export class TaskConfigurator {
  /**
   * Convert parsed NLP task to Schedule object
   */
  static createScheduleFromParsedTask(parsedTask: ParsedTask): Schedule {
    const now = new Date();
    
    // Generate unique ID
    const id = `schedule_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Map parsed action to schedule action
    const action: ScheduleAction = parsedTask.action || 'SCAN_INBOX';
    
    // Create schedule object
    const schedule: Schedule = {
      id,
      name: parsedTask.name || 'Automated Task',
      description: parsedTask.description || '',
      frequency: parsedTask.frequency || 'DAILY',
      time: parsedTask.time,
      action,
      parameters: {
        maxEmails: parsedTask.parameters?.maxEmails || 50,
        applyLabels: parsedTask.parameters?.applyLabels || false,
        notifyOnComplete: parsedTask.parameters?.notifyOnComplete !== false,
      },
      enabled: true,
      runCount: 0,
      successCount: 0,
      failureCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    
    return schedule;
  }
  
  /**
   * Preview schedule configuration as human-readable text
   */
  static previewSchedule(parsedTask: ParsedTask): string {
    const parts: string[] = [];
    
    // Name
    parts.push(`**${parsedTask.name || 'Automated Task'}**`);
    
    // Action
    if (parsedTask.action) {
      const actionDescriptions: Record<ScheduleAction, string> = {
        SCAN_INBOX: 'Scan and categorize your inbox',
        FILTER_SPAM: 'Filter spam emails',
        GENERATE_BRIEF: 'Generate a daily brief',
        PROCESS_EMAILS: 'Process emails and apply labels',
        CATEGORIZE_ONLY: 'Categorize emails (no labels)',
      };
      parts.push(`📧 ${actionDescriptions[parsedTask.action]}`);
    }
    
    // Frequency
    if (parsedTask.frequency) {
      const frequencyDescriptions: Record<ScheduleFrequency, string> = {
        ONCE: 'One time',
        DAILY: 'Every day',
        HOURLY: 'Every hour',
        EVERY_30_MIN: 'Every 30 minutes',
        EVERY_10_MIN: 'Every 10 minutes',
      };
      let freqText = `🕒 ${frequencyDescriptions[parsedTask.frequency]}`;
      
      if (parsedTask.time && (parsedTask.frequency === 'DAILY' || parsedTask.frequency === 'ONCE')) {
        freqText += ` at ${this.formatTime(parsedTask.time)}`;
      }
      
      parts.push(freqText);
    }
    
    // Parameters
    if (parsedTask.parameters) {
      const paramParts: string[] = [];
      
      if (parsedTask.parameters.maxEmails) {
        paramParts.push(`Process up to ${parsedTask.parameters.maxEmails} emails`);
      }
      
      if (parsedTask.parameters.applyLabels) {
        paramParts.push('Apply category labels');
      }
      
      if (parsedTask.parameters.notifyOnComplete) {
        paramParts.push('Show notification when complete');
      }
      
      if (paramParts.length > 0) {
        parts.push(`⚙️ ${paramParts.join(' • ')}`);
      }
    }
    
    return parts.join('\n');
  }
  
  /**
   * Format time for display (convert 24h to 12h)
   */
  private static formatTime(time24: string): string {
    const [hours24Str, minutes] = time24.split(':');
    const hours24 = parseInt(hours24Str);
    
    if (hours24 === 0) {
      return `12:${minutes} AM`;
    } else if (hours24 < 12) {
      return `${hours24}:${minutes} AM`;
    } else if (hours24 === 12) {
      return `12:${minutes} PM`;
    } else {
      return `${hours24 - 12}:${minutes} PM`;
    }
  }
  
  /**
   * Suggest example inputs for users
   */
  static getExampleInputs(): string[] {
    return [
      'Set up daily inbox scan at 9:00 AM',
      'Create a task to filter spam emails every hour',
      'Generate daily brief at 8:00 AM every day',
      'Scan my inbox every 30 minutes',
      'Categorize and delete all spam emails daily at 10 AM',
      'Process and label emails hourly',
      'Create daily email report at 7:00 AM',
    ];
  }
  
  /**
   * Validate and provide feedback on parsed task
   */
  static validateTask(parsedTask: ParsedTask): {
    isValid: boolean;
    errors: string[];
    warnings: string[];
  } {
    const errors: string[] = [];
    const warnings: string[] = [];
    
    // Check action
    if (!parsedTask.action) {
      errors.push('Missing action: Please specify what you want to do (scan, filter spam, generate brief, etc.)');
    }
    
    // Check frequency
    if (!parsedTask.frequency) {
      errors.push('Missing frequency: Please specify how often (daily, hourly, every 30 minutes, etc.)');
    }
    
    // Check time for DAILY/ONCE
    if (parsedTask.frequency && (parsedTask.frequency === 'DAILY' || parsedTask.frequency === 'ONCE')) {
      if (!parsedTask.time) {
        errors.push('Missing time: Please specify what time to run (e.g., 9:00 AM)');
      }
    }
    
    // Warnings
    if (parsedTask.parameters?.maxEmails && parsedTask.parameters.maxEmails > 200) {
      warnings.push('Processing more than 200 emails at once may take a long time');
    }
    
    if (parsedTask.frequency === 'EVERY_10_MIN') {
      warnings.push('Running every 10 minutes may consume significant resources');
    }
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }
}
