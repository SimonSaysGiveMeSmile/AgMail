/**
 * ICS (iCalendar) file generator
 * Creates calendar invite files for email attachments
 */

import type { ICSEvent } from '../types/meeting';

/**
 * Format date for ICS format (YYYYMMDDTHHMMSSZ)
 */
function formatICSDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');

  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

/**
 * Generate a unique UID for the calendar event
 */
function generateUID(): string {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 15);
  return `${timestamp}-${random}@himail.app`;
}

/**
 * Escape special characters in ICS text fields
 */
function escapeICSText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Fold long lines according to ICS specification (max 75 characters per line)
 */
function foldLine(line: string): string {
  const maxLength = 75;
  if (line.length <= maxLength) {
    return line;
  }

  const folded: string[] = [];
  let remaining = line;

  // First line
  folded.push(remaining.substring(0, maxLength));
  remaining = remaining.substring(maxLength);

  // Continuation lines (prefixed with space)
  while (remaining.length > 0) {
    const chunk = remaining.substring(0, maxLength - 1); // -1 for the space prefix
    folded.push(' ' + chunk);
    remaining = remaining.substring(maxLength - 1);
  }

  return folded.join('\r\n');
}

/**
 * Generate ICS calendar file content
 */
export function generateICS(event: ICSEvent): string {
  const uid = generateUID();
  const now = new Date();
  const dtstamp = formatICSDate(now);
  const dtstart = formatICSDate(event.start);
  const dtend = formatICSDate(event.end);

  // Build attendees list
  const attendees = event.attendees
    .map((email) => {
      return foldLine(`ATTENDEE;CN=${email};RSVP=TRUE:mailto:${email}`);
    })
    .join('\r\n');

  // Build ICS content
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HiMail//Meeting Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${dtstart}`,
    `DTEND:${dtend}`,
    foldLine(`SUMMARY:${escapeICSText(event.title)}`),
    foldLine(`DESCRIPTION:${escapeICSText(event.description)}`),
  ];

  if (event.location) {
    lines.push(foldLine(`LOCATION:${escapeICSText(event.location)}`));
  }

  if (event.organizer) {
    lines.push(foldLine(`ORGANIZER;CN=${event.organizer}:mailto:${event.organizer}`));
  }

  if (attendees) {
    lines.push(attendees);
  }

  lines.push(
    'STATUS:CONFIRMED',
    'SEQUENCE:0',
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR'
  );

  return lines.join('\r\n');
}

/**
 * Generate ICS file as Blob for download
 */
export function generateICSBlob(event: ICSEvent): Blob {
  const icsContent = generateICS(event);
  return new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
}

/**
 * Generate ICS file as data URL for attachment
 */
export function generateICSDataURL(event: ICSEvent): string {
  const icsContent = generateICS(event);
  const base64 = btoa(unescape(encodeURIComponent(icsContent)));
  return `data:text/calendar;charset=utf-8;base64,${base64}`;
}

/**
 * Create download link for ICS file
 */
export function downloadICS(event: ICSEvent, fileName: string = 'meeting.ics'): void {
  const blob = generateICSBlob(event);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

