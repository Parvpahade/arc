// Makes the calendar files an iPhone can add with one tap. Run: node scripts/reminders.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
const dir = new URL('../public/reminders/', import.meta.url); mkdirSync(dir, { recursive: true });
const p2 = (n) => String(n).padStart(2, '0');
const file = (name, lines) => writeFileSync(new URL(name, dir), ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Arc//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...lines, 'END:VCALENDAR', ''].join('\r\n'));
const alarm = (when, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text}`, `TRIGGER:${when}`, 'END:VALARM'];
// Times have no zone on purpose ("floating"), so 9:30 pm is 9:30 pm wherever the phone is.
for (let m = 0; m < 1440; m += 15) {
  const t = p2(Math.floor(m / 60)) + p2(m % 60);
  file(`${t}.ics`, ['BEGIN:VEVENT', `UID:arc-daily-${t}@arc.invalid`, 'DTSTAMP:20261225T000000Z', `DTSTART:20261225T${t}00`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY', 'TRANSP:TRANSPARENT', "SUMMARY:Arc: add today's spending", 'DESCRIPTION:Check cash\\, UPI and card. Spent nothing? Mark a no-spend day.', ...alarm('PT0S', "Add today's spending in Arc"), 'END:VEVENT']);
}
for (let d = 1; d <= 31; d++) {
  // Days 29 to 31 do not exist in every month, so the last valid day is used.
  const rule = d <= 28 ? `BYMONTHDAY=${d}` : `BYMONTHDAY=${Array.from({ length: d - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`;
  file(`card-due-${p2(d)}.ics`, ['BEGIN:VEVENT', `UID:arc-card-${p2(d)}@arc.invalid`, 'DTSTAMP:20261225T000000Z', `DTSTART:202701${p2(d)}T100000`, 'DURATION:PT15M', `RRULE:FREQ=MONTHLY;${rule}`, 'TRANSP:TRANSPARENT', 'SUMMARY:Credit card bill is due today', 'DESCRIPTION:Open Arc to see what you owe. After paying\\, add it with Pay bill.', ...alarm('-P3D', 'Credit card bill is due in 3 days'), ...alarm('PT0S', 'Credit card bill is due today'), 'END:VEVENT']);
}
