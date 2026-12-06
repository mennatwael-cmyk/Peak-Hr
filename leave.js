// Leave policy + date helpers. Pure functions (no DOM), shared by HR and employee views.
// The same rules are enforced in the database (supabase/schema.sql -> leave_before_insert).

export const DEFAULT_POLICY = {
  first_months: 6,      // annual leave starts after this many months of service
  first_days: 15,       // ...with this many days for the first service year
  second_months: 12,    // from this many months of service
  second_days: 21,      // ...this many days per service year
  monthly_cap: 2,       // max annual-leave days per calendar month (unless HR exception)
  late_grace_minutes: 15,
  timezone: 'Africa/Cairo',
};

export const LEAVE_TYPES = {
  annual: 'Annual leave',
  emergency: 'Emergency / casual (from annual)',
  sick: 'Sick leave',
  unpaid: 'Unpaid leave',
  other: 'Other',
};
export const DEDUCTING = ['annual', 'emergency'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- date helpers (dates are 'YYYY-MM-DD' strings, handled in UTC) ----------
export const toDate = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const toStr = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d); };
export const addMonths = (s, n) => {
  const d = toDate(s); const day = d.getUTCDate();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last)); return toStr(t);
};
export const addYears = (s, n) => addMonths(s, n * 12);
export const monthsBetween = (from, to) => {
  const a = toDate(from), b = toDate(to);
  if (b < a) return -1;
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) m--;
  return m;
};
export const eachDay = (start, end) => { const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d); return out; };
export const dow = (s) => toDate(s).getUTCDay();
export const workingDays = (start, end, weekend = [5, 6]) => eachDay(start, end).filter((d) => !weekend.includes(dow(d)));
export const monthKey = (s) => String(s).slice(0, 7);
export const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

export function todayIn(tz = DEFAULT_POLICY.timezone, at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
export function timeIn(tz, iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
export function tenure(hire, today) {
  const m = monthsBetween(hire, today);
  if (m < 0) return 'Not started';
  const y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y}y` : '', r || !y ? `${r}m` : ''].filter(Boolean).join(' ');
}

// ---------- leave rules ----------
export function leaveYear(hire, on, p = DEFAULT_POLICY) {
  const months = monthsBetween(hire, on);
  const y = Math.max(Math.floor(months / 12), 0);
  const start = addYears(hire, y);
  const end = addDays(addYears(hire, y + 1), -1);
  let entitled = 0;
  if (months >= p.second_months) entitled = p.second_days;
  else if (months >= p.first_months) entitled = p.first_days;
  return { start, end, entitled, months, eligibleFrom: addMonths(hire, p.first_months) };
}

export function capException(emp, today) {
  return !!emp.leave_cap_exception && (!emp.leave_cap_exception_until || emp.leave_cap_exception_until >= today);
}

/** Balance for the leave year containing `on`. */
export function leaveBalance(emp, leaves, adjustments, on, p = DEFAULT_POLICY) {
  const ly = leaveYear(emp.hire_date, on, p);
  const inYear = (d) => d >= ly.start && d <= ly.end;
  const mine = leaves.filter((l) => l.employee_id === emp.id && DEDUCTING.includes(l.leave_type) && inYear(l.start_date));
  const used = sum(mine.filter((l) => l.status === 'approved').map((l) => +l.days));
  const pending = sum(mine.filter((l) => l.status === 'pending').map((l) => +l.days));
  const adj = sum(adjustments.filter((a) => a.employee_id === emp.id && inYear(a.effective_date)).map((a) => +a.days));
  return { ...ly, adjustments: adj, used, pending, remaining: ly.entitled + adj - used - pending };
}

/** Validate an employee's request. Returns { days, errors[], warnings[] }. */
export function validateLeave({ emp, req, leaves, adjustments, policy = DEFAULT_POLICY, today }) {
  const errors = [], warnings = [];
  const weekend = emp.weekend_days || [5, 6];
  if (!req.start_date || !req.end_date) return { days: 0, errors: ['Choose start and end dates.'], warnings };
  if (req.end_date < req.start_date) return { days: 0, errors: ['End date is before start date.'], warnings };
  const days = workingDays(req.start_date, req.end_date, weekend);
  if (!days.length) errors.push('The selected dates are all weekend days.');
  if (DEDUCTING.includes(req.leave_type)) {
    const bal = leaveBalance(emp, leaves, adjustments, req.start_date, policy);
    if (bal.entitled === 0) errors.push(`Annual leave becomes available after ${policy.first_months} months of service (from ${bal.eligibleFrom}).`);
    else if (days.length > bal.remaining) errors.push(`Not enough balance: ${bal.remaining} day(s) remaining in this leave year.`);
    if (!capException(emp, today)) {
      const others = leaves.filter((l) => l.employee_id === emp.id && l.id !== req.id && DEDUCTING.includes(l.leave_type) && ['pending', 'approved'].includes(l.status));
      const perMonth = {};
      for (const d of days) perMonth[monthKey(d)] = (perMonth[monthKey(d)] || 0) + 1;
      for (const [m, n] of Object.entries(perMonth)) {
        const already = others.reduce((t, l) => t + workingDays(l.start_date, l.end_date, weekend).filter((d) => monthKey(d) === m).length, 0);
        if (already + n > policy.monthly_cap) errors.push(`Monthly limit is ${policy.monthly_cap} day(s) of annual leave. In ${monthName(m)} you already have ${already} day(s) booked. Ask HR for an exception.`);
      }
    }
  }
  if (req.start_date < today) warnings.push('This request starts in the past.');
  return { days: days.length, errors, warnings };
}

export const monthName = (ym) => { const [y, m] = ym.split('-'); return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1] + ' ' + y; };
export const sum = (a) => a.reduce((t, x) => t + (Number(x) || 0), 0);
