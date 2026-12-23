/**
 * Schedule types for automated agent tasks
 */

export type ScheduleFrequency = 
  | 'ONCE' // Run once at specific time
  | 'DAILY' // Every day at specific time
  | 'HOURLY' // Every hour
  | 'EVERY_30_MIN' // Every 30 minutes
  | 'EVERY_10_MIN'; // Every 10 minutes

export type ScheduleAction = 
  | 'SCAN_INBOX' // Scan and categorize emails
  | 'FILTER_SPAM' // Filter spam emails
  | 'GENERATE_BRIEF' // Generate daily brief
  | 'PROCESS_EMAILS' // Full email processing with labels
  | 'CATEGORIZE_ONLY'; // Categorize without applying labels

export interface Schedule {
  id: string;
  name: string;
  description?: string;
  
  // Schedule timing
  frequency: ScheduleFrequency;
  time?: string; // HH:MM format (for ONCE and DAILY)
  
  // Action to perform
  action: ScheduleAction;
  parameters?: {
    maxEmails?: number; // Max emails to process
    applyLabels?: boolean; // Apply labels to categorized emails
    notifyOnComplete?: boolean; // Show notification when done
  };
  
  // Status
  enabled: boolean;
  
  // Execution history
  lastRun?: Date;
  nextRun?: Date;
  runCount: number;
  successCount: number;
  failureCount: number;
  
  // Metadata
  createdAt: Date;
  updatedAt: Date;
}

export interface ScheduleExecution {
  scheduleId: string;
  executionTime: Date;
  status: 'SUCCESS' | 'FAILED' | 'IN_PROGRESS';
  action: ScheduleAction;
  result?: {
    processed?: number;
    categorized?: number;
    labeled?: number;
    errors?: string[];
  };
  error?: string;
  durationMs: number;
}

export interface NotificationSettings {
  enabled: boolean;
  showOnSuccess: boolean;
  showOnFailure: boolean;
  showProgress: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart?: string; // HH:MM format
  quietHoursEnd?: string; // HH:MM format
}

export interface SchedulerStatus {
  isRunning: boolean;
  currentSchedule?: string; // Current schedule ID being executed
  activeSchedules: number;
  totalSchedules: number;
  lastExecution?: Date;
  nextExecution?: Date;
}
