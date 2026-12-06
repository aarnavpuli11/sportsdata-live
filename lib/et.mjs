// Two kinds of time.
// League time: the NBA's own calendar (US Eastern) decides every slate, game
// date, back-to-back and the Monday–Sunday lock-in week, so a visitor in Los
// Angeles, London or Tokyo sees the same slate. Calendar days are 'YYYY-MM-DD' strings and are only ever
// moved with UTC arithmetic (no local Date methods anywhere). Shared by the
// browser and the server; no dependencies.
// Clock time: every time of day the site *shows* (tip-offs, "updated",
// "reported") is printed in the visitor's own time zone with its label
// ("7:30 PM MST"); see the local* functions at the end. Countdowns are the
// gap between two instants, so they are the same everywhere.
export const TZ = 'America/New_York';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const clockFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const stampFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const toDate = (t) => (t instanceof Date ? t : new Date(t));
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Eastern calendar day of an instant (Date, ms or ISO string).
export const etDay = (t = Date.now()) => dayFmt.format(toDate(t));
// Eastern wall clock: "7:30 PM".
export const etClock = (t) => clockFmt.format(toDate(t));
// Eastern date and time with its label: "Dec 6, 4:02 AM ET"; '–' when unknown.
// Every "updated", "reported" and "ran" timestamp on the site uses this.
export const etStamp = (t) => {
  const d = t == null || t === '' ? null : toDate(t);
  return d && Number.isFinite(d.getTime()) ? stampFmt.format(d) + ' ET' : '–';
};

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Whole days from a to b ('2026-12-06' → '2026-12-08' = 2).
export const dayDiff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
// 0 = Sunday … 6 = Saturday, from the calendar day itself.
export const weekday = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
export const weekdayName = (iso) => WD[weekday(iso)];
// Fantasy scoring week, Monday through Sunday (Eastern).
export function weekOf(iso) {
  const start = addDays(iso, -((weekday(iso) + 6) % 7));
  return { start, end: addDays(start, 6) };
}

// "2h 14m", "45m", "3d 4h": time until an instant. Measured between two
// absolute instants, so it is the same everywhere on earth.
export function countdown(ms) {
  if (!(ms > 0)) return '';
  const m = Math.floor(ms / 60e3), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d >= 1) return `${d}d ${h % 24}h`;
  if (h >= 1) return `${h}h ${m % 60}m`;
  return `${Math.max(1, m)}m`;
}

// When a game tips, for a schedule line: "Today 7:30 PM ET", "Tue 8:00 PM ET";
// date-only games (no time announced yet) read "Tue TBD". Always Eastern,
// always labelled, so nobody reads a tip-off as their own local time.
export function gameWhen(g, today = etDay()) {
  const day = g.date === today ? 'Today' : g.date === addDays(today, 1) ? 'Tmrw' : weekdayName(g.date);
  return `${day} ${g.start ? etClock(g.start) + ' ET' : 'TBD'}`;
}

// ---------- visitor's clock ----------
// tz: an IANA zone; undefined = the browser's own (the server only uses these
// with an explicit zone, e.g. in tests).
const fmts = new Map();
const fmt = (tz, o) => { const k = (tz ?? '') + JSON.stringify(o); if (!fmts.has(k)) fmts.set(k, new Intl.DateTimeFormat('en-US', { ...o, ...(tz ? { timeZone: tz } : {}) })); return fmts.get(k); };
const valid = (t) => { const d = t == null || t === '' ? null : toDate(t); return d && Number.isFinite(d.getTime()) ? d : null; };
// Short zone label: "MST", "EST", "PST", "GMT+9" (whatever the browser knows).
export function localZone(t = Date.now(), tz) {
  return fmt(tz, { timeZoneName: 'short', hour: 'numeric' }).formatToParts(toDate(t)).find((x) => x.type === 'timeZoneName')?.value ?? '';
}
// Visitor's calendar day of an instant ('YYYY-MM-DD').
export function localDay(t = Date.now(), tz) {
  const p = Object.fromEntries(fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(toDate(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
// "7:30 PM MST"
export const localClock = (t, tz) => { const d = valid(t); return d ? `${fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(d)} ${localZone(d, tz)}` : '–'; };
// "Dec 6, 2:02 AM MST": every "updated", "reported" and "ran" timestamp.
export const localStamp = (t, tz) => { const d = valid(t); return d ? `${fmt(tz, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d)} ${localZone(d, tz)}` : '–'; };
// Today: "2:02 AM MST"; another day: "Dec 5".
export const localShort = (t, tz, now = Date.now()) => { const d = valid(t); if (!d) return '–'; return localDay(d, tz) === localDay(now, tz) ? localClock(d, tz) : fmt(tz, { month: 'short', day: 'numeric' }).format(d); };
// Weekday of a game as the visitor sees it: from the tip-off instant when
// known (a 10 PM ET Tuesday game is Wednesday in Tokyo), else the league date.
export const gameDayName = (g, tz) => (valid(g.start) ? fmt(tz, { weekday: 'short' }).format(valid(g.start)) : weekdayName(g.date));
// Schedule line in the visitor's time: "Today 5:30 PM MST", "Tue 6:00 PM MST";
// no time announced yet: "Tue TBD" (league date).
export function localGameWhen(g, tz, now = Date.now()) {
  const d = valid(g.start);
  if (!d) return `${weekdayName(g.date)} TBD`;
  const day = localDay(d, tz), today = localDay(now, tz);
  const lbl = day === today ? 'Today' : day === addDays(today, 1) ? 'Tmrw' : gameDayName(g, tz);
  return `${lbl} ${localClock(d, tz)}`;
}
