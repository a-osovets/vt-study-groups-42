import type { Meeting } from './models.ts';

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');
}

function timestamp(date: string | number | Date) {
  return new Date(date).toISOString().replace(/[-:]|\.\d{3}/g, '');
}

function fold(line: string) {
  const parts = [];
  let chunk = '';
  for (const char of line) {
    if (Buffer.byteLength(chunk + char) > 75) {
      parts.push(chunk);
      chunk = ' ';
    }
    chunk += char;
  }
  return [...parts, chunk].join('\r\n');
}

export function calendar(meetings: Meeting[], reminderMinutes = 0) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Study Groups//Meeting Plan//RU', 'CALSCALE:GREGORIAN'];
  for (const meeting of meetings) {
    const end = Date.parse(meeting.date) + meeting.durationMin * 60_000;
    lines.push('BEGIN:VEVENT', 'UID:' + meeting.id + '@study-groups.local',
      'DTSTAMP:' + timestamp(new Date()), 'DTSTART:' + timestamp(meeting.date), 'DTEND:' + timestamp(end),
      'SUMMARY:' + escapeText(meeting.title), 'LOCATION:' + escapeText(meeting.place));
    if (reminderMinutes && !meeting.done && Date.parse(meeting.date) > Date.now()) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT' + reminderMinutes + 'M',
        'DESCRIPTION:' + escapeText(meeting.title), 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  return lines.map(fold).join('\r\n') + '\r\n';
}
