/**
 * Meeting-related types for scheduling and calendar integration
 */

export interface MeetingIntent {
  emailId: string;
  intentType: 'REQUEST_MEETING' | 'CONFIRM_TIME' | 'PROPOSE_TIMES' | 'RESCHEDULE';
  confidence: number;
  proposedTimes: Date[];
  agreedTime?: Date;
  meetingType: 'IN_PERSON' | 'VIDEO_CALL' | 'PHONE_CALL' | 'UNKNOWN';
  duration: number; // in minutes
  topic: string;
  participants: string[];
}

export interface MeetingSuggestion {
  emailId: string;
  suggestedTimes: Date[];
  duration: number;
  topic: string;
  participants: string[];
  meetingType: MeetingIntent['meetingType'];
  confidence: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  isAllDay: boolean;
  location?: string;
  description?: string;
  attendees?: string[];
}

export interface ICSEvent {
  title: string;
  start: Date;
  end: Date;
  description: string;
  location: string;
  attendees: string[];
  organizer: string;
}

export interface MeetingReply {
  emailId: string;
  replyBody: string;
  suggestedTimes: Date[];
  hasICSAttachment: boolean;
  icsContent?: string;
  icsFileName?: string;
}

