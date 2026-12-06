// Demo backend: everything lives in this browser's localStorage. For trying the system only.
import { addDays, workingDays, todayIn, DEFAULT_POLICY } from './leave.js';

const KEY = 'phrm-demo-db-v1', SKEY = 'phrm-demo-session';
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const now = () => new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));

const DEFAULTS = {
  employees: { status: 'active', weekend_days: [5, 6], currency: 'EGP', contract_type: 'Full-time', shift_start: '09:00', shift_end: '17:00', leave_cap_exception: false },
  documents: { category: 'Other', visible_to_employee: true },
  warnings: { level: 'Written', deduction_days: 0 },
  leave_requests: { status: 'pending', leave_type: 'annual' },
  requests: { status: 'open', category: 'General', unread_hr: true, unread_employee: false },
  announcements: { pinned: false },
};

let data = load();
function load() { try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.version === 1) return d; } catch { /* reseed */ } const s = seed(); localStorage.setItem(KEY, JSON.stringify(s)); return s; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { throw new Error('Demo storage is full. Use smaller files, or reset the demo.'); } }
const table = (t) => (data.tables[t] ||= []);
const sessionUser = () => { const id = localStorage.getItem(SKEY); return id ? data.users.find((u) => u.id === id) : null; };
const myProfile = () => { const u = sessionUser(); return u && table('profiles').find((p) => p.id === u.id); };
const isHr = () => ['admin', 'hr'].includes(myProfile()?.role);
const myEmpId = () => { const u = sessionUser(); return table('employees').find((e) => e.user_id === u?.id)?.id; };

function match(row, where = {}) {
  return Object.entries(where).every(([k, v]) => {
    if (v === undefined) return true;
    const x = row[k];
    if (v === null) return x === null || x === undefined;
    if (Array.isArray(v)) return v.includes(x);
    if (typeof v === 'object') {
      if (v.gte !== undefined && !(x >= v.gte)) return false;
      if (v.lte !== undefined && !(x <= v.lte)) return false;
      if (v.neq !== undefined && x === v.neq) return false;
      return true;
    }
    return x === v;
  });
}

export function createDemoDb() {
  return {
    mode: 'demo',
    async select(t, where = {}, opts = {}) {
      let rows = table(t).filter((r) => match(r, where));
      if (opts.order) rows.sort((a, b) => (a[opts.order] > b[opts.order] ? 1 : a[opts.order] < b[opts.order] ? -1 : 0) * (opts.desc ? -1 : 1));
      if (opts.limit) rows = rows.slice(0, opts.limit);
      return clone(rows);
    },
    async get(t, id) { const r = table(t).find((x) => x.id === id); return r ? clone(r) : null; },
    async insert(t, row) {
      const r = { id: uuid(), created_at: now(), ...(DEFAULTS[t] || {}), ...clone(row) };
      if (t === 'requests' && !isHr()) Object.assign(r, { employee_id: myEmpId(), status: 'open', unread_hr: true, unread_employee: false });
      if (t === 'requests') r.last_message_at = now();
      if (t === 'leave_requests' && !isHr()) Object.assign(r, { employee_id: myEmpId(), status: 'pending' });
      if (t === 'documents' && !isHr()) Object.assign(r, { employee_id: myEmpId(), visible_to_employee: true, uploaded_by_role: 'employee' });
      table(t).push(r);
      if (t === 'request_messages') {
        const req = table('requests').find((x) => x.id === r.request_id);
        if (req) { req.last_message_at = now(); if (isHr()) req.unread_employee = true; else { req.unread_hr = true; req.status = 'open'; } }
      }
      save(); return clone(r);
    },
    async update(t, id, patch) { const r = table(t).find((x) => x.id === id); if (!r) throw new Error('Not found'); Object.assign(r, clone(patch)); if (t === 'employees') r.updated_at = now(); save(); return clone(r); },
    async remove(t, id) { data.tables[t] = table(t).filter((x) => x.id !== id); save(); },
    async rpc(name, args = {}) {
      const emp = myEmpId();
      const tz = data.tables.settings?.find((s) => s.key === 'policy')?.value?.timezone || DEFAULT_POLICY.timezone;
      const open = () => table('attendance').filter((a) => a.employee_id === emp && !a.clock_out && Date.now() - new Date(a.clock_in) < 16 * 3600e3).sort((a, b) => (a.clock_in < b.clock_in ? 1 : -1))[0];
      switch (name) {
        case 'clock_in': {
          if (!emp) throw new Error('No employee profile is linked to this login.');
          if (open()) throw new Error('You are already signed in. Please sign out first.');
          const r = { id: uuid(), employee_id: emp, work_date: todayIn(tz), clock_in: now(), clock_out: null, note: args.p_note || null, created_at: now() };
          table('attendance').push(r); save(); return clone(r);
        }
        case 'clock_out': {
          const r = open(); if (!r) throw new Error('You are not signed in.');
          r.clock_out = now(); if (args.p_note) r.note = [r.note, args.p_note].filter(Boolean).join(' | '); save(); return clone(r);
        }
        case 'acknowledge_warning': { const w = table('warnings').find((x) => x.id === args.p_id && x.employee_id === emp); if (w && !w.acknowledged_at) w.acknowledged_at = now(); save(); return null; }
        case 'cancel_leave': { const l = table('leave_requests').find((x) => x.id === args.p_id && x.employee_id === emp && x.status === 'pending'); if (l) l.status = 'cancelled'; save(); return null; }
        case 'mark_request_read': { const r = table('requests').find((x) => x.id === args.p_id); if (r) { if (isHr()) r.unread_hr = false; else r.unread_employee = false; } save(); return null; }
        case 'update_my_contact': {
          const e = table('employees').find((x) => x.id === emp);
          if (e) Object.assign(e, { phone: args.p_phone, address: args.p_address, emergency_contact_name: args.p_ec_name, emergency_contact_relation: args.p_ec_relation, emergency_contact_phone: args.p_ec_phone });
          save(); return null;
        }
        default: throw new Error('Unknown function ' + name);
      }
    },
    async upload(path, file) {
      if (file.size > 1.5e6) throw new Error('Demo mode only stores files up to 1.5 MB (the real system allows up to 50 MB).');
      const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
      data.files[path] = url; save(); return path;
    },
    async fileUrl(path) { return data.files[path] || 'data:text/plain,File%20not%20found%20in%20demo'; },
    async removeFile(path) { delete data.files[path]; save(); },
    async saveSetting(key, value) { if (myProfile()?.role !== 'admin') throw new Error('Only admins can change settings.'); const t = table('settings'); const r = t.find((x) => x.key === key); if (r) r.value = clone(value); else t.push({ key, value: clone(value) }); save(); },
    auth: {
      async signIn(email, password) {
        const u = data.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && x.password === password);
        if (!u) throw new Error('Wrong email or password.');
        if (u.banned) throw new Error('This login has been deactivated. Please contact HR.');
        localStorage.setItem(SKEY, u.id);
      },
      async signOut() { localStorage.removeItem(SKEY); },
      async userId() { return sessionUser()?.id || null; },
      async changePassword(pw) { const u = sessionUser(); u.password = pw; save(); },
    },
    async admin(action, p) {
      const me = myProfile();
      if (!isHr()) throw new Error('Only HR can manage logins.');
      if (action === 'create_user') {
        if (p.role !== 'employee' && me.role !== 'admin') throw new Error('Only admins can create HR / admin logins.');
        if (!p.password || p.password.length < 8) throw new Error('Password must be at least 8 characters.');
        const email = p.email.trim().toLowerCase();
        if (data.users.some((u) => u.email === email)) throw new Error('A user with this email address has already been registered');
        const id = uuid();
        data.users.push({ id, email, password: p.password });
        table('profiles').push({ id, role: p.role, full_name: p.full_name, email, employee_id: p.employee_id || null, active: true, created_at: now() });
        if (p.employee_id) { const e = table('employees').find((x) => x.id === p.employee_id); if (e) e.user_id = id; }
        save(); return { user_id: id };
      }
      const target = table('profiles').find((x) => x.id === p.user_id);
      if (!target) throw new Error('User not found');
      if (target.role !== 'employee' && me.role !== 'admin') throw new Error('Only admins can change HR logins.');
      if (action === 'reset_password') { if (!p.password || p.password.length < 8) throw new Error('Password must be at least 8 characters.'); data.users.find((u) => u.id === p.user_id).password = p.password; save(); return { ok: true }; }
      if (action === 'set_active') { if (p.user_id === me.id) throw new Error('You cannot deactivate yourself.'); target.active = !!p.active; data.users.find((u) => u.id === p.user_id).banned = !p.active; save(); return { ok: true }; }
      throw new Error('Unknown action');
    },
    reset() { localStorage.removeItem(KEY); localStorage.removeItem(SKEY); data = load(); },
  };
}

// ---------------- demo data ----------------
function seed() {
  const today = todayIn(DEFAULT_POLICY.timezone);
  const d = { version: 1, users: [], files: {}, tables: {} };
  const T = (t) => (d.tables[t] ||= []);
  const add = (t, r) => { const row = { id: uuid(), created_at: now(), ...(DEFAULTS[t] || {}), ...r }; T(t).push(row); return row; };
  T('settings').push({ key: 'policy', value: { ...DEFAULT_POLICY } });

  const acc = ['Al Noor Real Estate (UAE)', 'Gulf Logistics (KSA)', 'Doha Smile Dental (Qatar)', 'Muscat Trading Co. (Oman)']
    .map((name, i) => add('accounts', { name, client_name: ['Mr. Khalid', 'Ms. Reem', 'Dr. Fahad', 'Mr. Salim'][i], notes: '' }));

  const user = (email, password, role, full_name, employee_id = null) => {
    const id = uuid(); d.users.push({ id, email, password });
    T('profiles').push({ id, role, full_name, email, employee_id, active: true, created_at: now() }); return id;
  };
  user('admin@peakhire.demo', 'admin123', 'admin', 'Mennat (Admin)');
  user('hr@peakhire.demo', 'hr123456', 'hr', 'HR Officer');

  const people = [
    ['Sara Ahmed', 'Executive Assistant', 0, 26, 'female', 14000],
    ['Omar Hassan', 'Customer Support Agent', 1, 15, 'male', 11000],
    ['Mariam Khaled', 'Bookkeeper', 0, 8, 'female', 13000],
    ['Youssef Ali', 'Sales Development Rep', 2, 4, 'male', 10000],
    ['Nour El-Din Samy', 'Logistics Coordinator', 1, 30, 'male', 15000],
    ['Habiba Mostafa', 'Dental Receptionist', 2, 13, 'female', 9500],
    ['Karim Adel', 'Social Media Specialist', 0, 7, 'male', 12000],
    ['Laila Tarek', 'Virtual Assistant', 3, 2, 'female', 9000],
    ['Mohamed Fathy', 'Data Entry Specialist', 1, 19, 'male', 8500],
    ['Rana Ibrahim', 'Customer Support Agent', 3, 11, 'female', 10500],
  ];
  const emps = people.map(([full_name, job_title, a, monthsAgo, gender, salary], i) => {
    const hire = addMonthsSimple(today, -monthsAgo, 3 + i);
    const email = full_name.split(' ')[0].toLowerCase() + '@peakhire.demo';
    const e = add('employees', {
      employee_code: 'PH-' + String(101 + i), full_name, email, phone: '+20 10 ' + (2000000 + i * 13579), gender, nationality: 'Egyptian',
      job_title, department: 'Outsourced staff', account_id: acc[a].id, direct_manager: acc[a].client_name, hire_date: hire,
      probation_end_date: addMonthsSimple(hire, 3), contract_end_date: addMonthsSimple(hire, 12 * Math.max(1, Math.ceil((monthsAgo + 1) / 12))),
      salary, address: 'Cairo, Egypt', emergency_contact_name: 'Family contact', emergency_contact_relation: 'Parent', emergency_contact_phone: '+20 11 1234567',
      date_of_birth: `199${i % 10}-0${(i % 9) + 1}-1${i % 9}`, national_id: '29' + String(1000000000000 + i * 7919).slice(1), bank_name: 'CIB', bank_account: 'EG38 0019 0005 0000 0000 263' + i,
      shift_start: a === 1 ? '10:00' : '09:00', shift_end: a === 1 ? '18:00' : '17:00', weekend_days: a === 0 ? [6, 0] : [5, 6], status: i === 8 ? 'inactive' : 'active',
      termination_date: i === 8 ? addDays(today, -20) : null, termination_reason: i === 8 ? 'Resigned' : null, user_id: null,
    });
    e.user_id = user(email, 'employee123', 'employee', full_name, e.id);
    if (i === 8) { T('profiles').find((p) => p.id === e.user_id).active = false; d.users.find((u) => u.id === e.user_id).banned = true; }
    add('salary_history', { employee_id: e.id, amount: salary, currency: 'EGP', effective_date: hire, reason: 'Starting salary', created_by_name: 'HR Officer' });
    add('documents', { employee_id: e.id, category: 'Contract', title: 'Employment contract', file_path: `${e.id}/contract.txt`, file_name: 'contract.txt', mime_type: 'text/plain', size_bytes: 120, uploaded_by_name: 'HR Officer', uploaded_by_role: 'hr', visible_to_employee: true });
    d.files[`${e.id}/contract.txt`] = 'data:text/plain;charset=utf-8,' + encodeURIComponent(`DEMO CONTRACT\n\nEmployee: ${full_name}\nPosition: ${job_title}\nStart date: ${hire}\n\n(This is a sample file.)`);
    return e;
  });

  // attendance: last 40 days
  emps.forEach((e, i) => {
    if (e.status !== 'active') return;
    for (let k = 40; k >= 1; k--) {
      const day = addDays(today, -k);
      if (day < e.hire_date || e.weekend_days.includes(new Date(day + 'T00:00:00Z').getUTCDay())) continue;
      if ((k * 7 + i * 3) % 23 === 0) continue; // occasional absence
      const [sh, sm] = e.shift_start.split(':').map(Number);
      const lateBy = (k + i) % 9 === 0 ? 35 : ((k * 13 + i * 5) % 20) - 10;
      const inMin = sh * 60 + sm + lateBy, outMin = inMin + 8 * 60 + ((k + i) % 5) * 10;
      T('attendance').push({ id: uuid(), employee_id: e.id, work_date: day, clock_in: cairo(day, inMin), clock_out: cairo(day, outMin), note: null, created_at: now() });
    }
  });
  // two people currently signed in
  [0, 1].forEach((i) => T('attendance').push({ id: uuid(), employee_id: emps[i].id, work_date: today, clock_in: new Date(Date.now() - (2 + i) * 3600e3).toISOString(), clock_out: null, created_at: now() }));

  const nextWork = (from, wk) => { let x = from; while (wk.includes(new Date(x + 'T00:00:00Z').getUTCDay())) x = addDays(x, 1); return x; };
  const s1 = nextWork(addDays(today, 9), emps[0].weekend_days);
  add('leave_requests', { employee_id: emps[0].id, leave_type: 'annual', start_date: s1, end_date: s1, days: 1, reason: 'Family event', status: 'pending', created_by: emps[0].user_id });
  const s2 = nextWork(addDays(today, -25), emps[1].weekend_days), e2 = nextWork(addDays(s2, 1), emps[1].weekend_days);
  add('leave_requests', { employee_id: emps[1].id, leave_type: 'annual', start_date: s2, end_date: e2, days: workingDays(s2, e2, emps[1].weekend_days).length, reason: 'Travel', status: 'approved', decided_by_name: 'HR Officer', decided_at: now() });
  const s3 = nextWork(addDays(today, 4), emps[4].weekend_days);
  add('leave_requests', { employee_id: emps[4].id, leave_type: 'sick', start_date: s3, end_date: s3, days: 1, reason: 'Doctor appointment', status: 'pending' });
  add('leave_adjustments', { employee_id: emps[4].id, days: 3, effective_date: addDays(today, -30), reason: 'Carried over from last year (approved by management)', created_by_name: 'HR Officer' });

  add('warnings', { employee_id: emps[1].id, warning_date: addDays(today, -12), level: 'Verbal', reason: 'Late sign-in 3 times this month', details: 'Discussed with employee; agreed to improve.', issued_by_name: 'HR Officer' });
  add('warnings', { employee_id: emps[6].id, warning_date: addDays(today, -5), level: 'Written', reason: 'Missed client deadline', details: 'Client complaint received.', issued_by_name: 'HR Officer', deduction_days: 1 });

  const r = add('requests', { employee_id: emps[0].id, category: 'Salary certificate', subject: 'Salary certificate for bank', status: 'open', unread_hr: true, unread_employee: false, last_message_at: now() });
  add('request_messages', { request_id: r.id, sender_name: 'Sara Ahmed', sender_role: 'employee', body: 'Hello, could I please get a salary certificate addressed to CIB bank? Thank you!' });
  add('announcements', { title: 'Welcome to the PeakHire HR portal 🎉', body: 'You can now sign in and out, request leave, view your documents and message HR from here.', pinned: true, created_by_name: 'HR Officer' });
  add('announcements', { title: 'Public holiday', body: 'Please check with your account manager about upcoming public holidays coverage.', created_by_name: 'HR Officer' });
  return d;
}
function addMonthsSimple(s, n, dayOverride) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(dayOverride || d, last)); return t.toISOString().slice(0, 10);
}
function cairo(day, minutes) { const h = String(Math.floor(minutes / 60)).padStart(2, '0'), m = String(minutes % 60).padStart(2, '0'); return new Date(`${day}T${h}:${m}:00+02:00`).toISOString(); }
