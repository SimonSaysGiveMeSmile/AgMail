export type EmailCategory =
  | 'ACTION_REQUIRED'
  | 'FYI'
  | 'BILLING'
  | 'RECRUITING'
  | 'PERSONAL'
  | 'PROMOTIONAL'
  | 'SPAM'
  | 'NEWSLETTER'
  | 'SOCIAL'
  | 'UPDATES';

export type EmailPriority = 'HIGH' | 'MEDIUM' | 'LOW';

export type EmailAction =
  | 'REPLY'
  | 'SCHEDULE'
  | 'SCHEDULE_MEETING'
  | 'CONFIRM_MEETING'
  | 'SEND_ICS_INVITE'
  | 'ARCHIVE'
  | 'FOLLOW_UP'
  | 'DELETE'
  | 'MARK_READ'
  | 'MARK_UNREAD';

export interface Email {
  id: string;
  threadId: string;
  subject: string;
  from: {
    name: string;
    email: string;
  };
  to: Array<{
    name: string;
    email: string;
  }>;
  cc?: Array<{
    name: string;
    email: string;
  }>;
  date: Date;
  body: string;
  snippet: string;
  isRead: boolean;
  isStarred: boolean;
  labels: string[];
  attachments?: Array<{
    name: string;
    size: number;
    mimeType: string;
  }>;
}

export interface CategorizedEmail extends Email {
  category: EmailCategory;
  priority: EmailPriority;
  suggestedActions: EmailAction[];
  summary: string;
  sentiment?: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
  requiresResponse?: boolean;
  deadline?: Date;
  relatedEmails?: string[]; // Thread IDs
  hasMeetingIntent?: boolean;
  meetingDetails?: {
    intentType: string;
    confidence: number;
    suggestedTimes?: Date[];
    agreedTime?: Date;
  };
}

export interface EmailThread {
  id: string;
  subject: string;
  emails: CategorizedEmail[];
  participants: Array<{
    name: string;
    email: string;
  }>;
  lastActivity: Date;
  category: EmailCategory;
  priority: EmailPriority;
  summary: string;
  context: string; // What was agreed, next steps
  requiresAction: boolean;
}

export interface DraftReply {
  originalEmailId: string;
  threadId: string;
  tone: 'DIRECT' | 'WARM' | 'CONCISE' | 'FORMAL' | 'CASUAL';
  content: string;
  subject?: string;
  confidence: number;
}

export interface DailyBrief {
  date: Date;
  topThreads: EmailThread[];
  actionRequired: CategorizedEmail[];
  waitingOnOthers: EmailThread[];
  upcomingDeadlines: Array<{
    email: CategorizedEmail;
    deadline: Date;
  }>;
  risks: Array<{
    email: CategorizedEmail;
    reason: string;
  }>;
  followUpReminders: Array<{
    email: CategorizedEmail;
    reason: string;
  }>;
  summary: string;
  stats: {
    totalEmails: number;
    categorizedEmails: number;
    spamFiltered: number;
    actionRequired: number;
    processed: number;
  };
}

export interface UserPreferences {
  categories: EmailCategory[];
  filterRules: Array<{
    id: string;
    name: string;
    condition: string;
    action: 'CATEGORIZE' | 'FILTER' | 'PRIORITY';
    value: string;
  }>;
  learningData: Array<{
    emailId: string;
    userCategory: EmailCategory;
    suggestedCategory: EmailCategory;
    feedback: 'CORRECT' | 'INCORRECT';
    timestamp: Date;
  }>;
  briefSettings: {
    time: string; // Time to send daily brief
    format: 'EMAIL' | 'AUDIO' | 'SLIDES';
    includeArchived: boolean;
    maxThreads: number;
  };
  replyTone: 'DIRECT' | 'WARM' | 'CONCISE' | 'FORMAL' | 'CASUAL';
}

export interface EmailTemplate {
  id: string;
  name: string;
  description?: string;
  tone: 'DIRECT' | 'WARM' | 'CONCISE' | 'FORMAL' | 'CASUAL';
  template: string; // Template text with placeholders like {{subject}}, {{senderName}}, etc.
  variables?: string[]; // Available variables for this template
  createdAt: Date;
  updatedAt: Date;
  isDefault?: boolean;
}

export interface EmailTemplates {
  [tone: string]: EmailTemplate[]; // Templates grouped by tone
}

export interface EmailContext {
  emails: CategorizedEmail[];
  lastRetrieved: Date;
  conversationRounds: number;
  query?: string;
  totalCount: number;
}

export interface StoredEmailContext {
  context: EmailContext;
  expiresAt: Date;
}

