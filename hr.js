// HR / Admin side of the system.
import { S, isAdmin, today, accName, actor, loadAccounts } from './state.js';
import { esc, $, $$, fmtDate, fmtDT, fmtTime, fmtMonth, money, hours, badge, avatar, toast, errToast, modal, confirmBox, field, downloadCSV, genPassword, empty, debounce } from './ui.js';
import { LEAVE_TYPES, DEDUCTING, WEEKDAYS, leaveBalance, validateLeave, tenure, addDays, monthsBetween, addMonths, workingDays, dow, daysInMonth } from './leave.js';
import { monthGrid, monthRange, currentMonth, prevMonth, attendanceDaysTable, legend, codeChip, workedMs, isLate, balanceCard, leaveRows, bindFileLinks, uploadFor, renderThread, requestList, docTable, DOC_CATEGORIES, REQUEST_CATEGORIES, CODE_LABEL } from './shared.js';

export const HR_NAV = [
  { section: 'Overview' },
  { path: 'dashboard', label: 'Dashboard', icon: '📊' },
  { section: 'People' },
  { path: 'employees', label: 'Employees', icon: '👥' },
  { path: 'accounts', label: 'Accounts / Clients', icon: '🏢' },
  { section: 'Time & leave' },
  { path: 'attendance', label: 'Attendance & sheets', icon: '🕘' },
  { path: 'leaves', label: 'Leave requests', icon: '🌴', badge: 'leaves' },
  { section: 'Communication' },
  { path: 'requests', label: 'Employee messages', icon: '✉️', badge: 'requests' },
  { path: 'announcements', label: 'Announcements', icon: '📣' },
  { section: 'Administration', admin: true },
  { path: 'staff', label: 'HR users & admins', icon: '🔐', admin: true },
  { path: 'settings', label: 'Policy settings', icon: '⚙️', admin: true },
];

const rerender = () => window.dispatchEvent(new Event('rerender'));
const empMap = (emps) => Object.fromEntries(emps.map((e) => [e.id, e]));
const empLink = (e) => (e ? `<a class="emp-cell" href="#/employee/${e.id}">${avatar(e.full_name, 'sm')}<span><b>${esc(e.full_name)}</b><small>${esc(e.employee_code || '')} ${e.job_title ? '· ' + esc(e.job_title) : ''}</small></span></a>` : '—');
const accountOptions = (blank = 'No account') => [['', blank], ...S.accounts.map((a) => [a.id, a.name])];

// ======================================================= DASHBOARD
async function dashboard(el) {
  const t = today();
  const [emps, openAtt, todayAtt, pending, unread, leavesNow, docs] = await Promise.all([
    S.db.select('employees'), S.db.select('attendance', { clock_out: null }), S.db.select('attendance', { work_date: t }),
    S.db.select('leave_requests', { status: 'pending' }), S.db.select('requests', { unread_hr: true }),
    S.db.select('leave_requests', { status: 'approved', end_date: { gte: t } }), S.db.select('documents', { expiry_date: { lte: addDays(t, 30) } }),
  ]);
  const active = emps.filter((e) => e.status === 'active');
  const signedIn = new Set(openAtt.filter((a) => Date.now() - new Date(a.clock_in) < 16 * 3600e3).map((a) => a.employee_id));
  const onLeave = new Set(leavesNow.filter((l) => l.start_date <= t).map((l) => l.employee_id));
  const E = empMap(emps);
  const perAcc = S.accounts.map((a) => ({ a, n: active.filter((e) => e.account_id === a.id).length })).concat([{ a: { id: '', name: 'No account' }, n: active.filter((e) => !e.account_id).length }]).filter((x) => x.n || x.a.id);
  const maxN = Math.max(1, ...perAcc.map((x) => x.n));

  // alerts
  const soon = (d, days = 30) => d && d >= t && d <= addDays(t, days);
  const alerts = [];
  for (const e of active) {
    if (soon(e.probation_end_date)) alerts.push(['🧪', `${e.full_name}: probation ends ${fmtDate(e.probation_end_date)}`, e.id]);
    if (soon(e.contract_end_date)) alerts.push(['📝', `${e.full_name}: contract ends ${fmtDate(e.contract_end_date)}`, e.id]);
    if (e.contract_end_date && e.contract_end_date < t) alerts.push(['⛔', `${e.full_name}: contract expired ${fmtDate(e.contract_end_date)}`, e.id]);
    const six = addMonths(e.hire_date, S.policy.first_months), one = addMonths(e.hire_date, S.policy.second_months);
    if (soon(six, 14)) alerts.push(['🌴', `${e.full_name}: becomes eligible for ${S.policy.first_days} leave days on ${fmtDate(six)}`, e.id]);
    if (soon(one, 14)) alerts.push(['🎉', `${e.full_name}: completes 1 year on ${fmtDate(one)} (→ ${S.policy.second_days} days/year)`, e.id]);
    if (e.date_of_birth && e.date_of_birth.slice(5, 7) === t.slice(5, 7)) alerts.push(['🎂', `${e.full_name}: birthday on ${fmtDate(t.slice(0, 4) + e.date_of_birth.slice(4))}`, e.id]);
  }
  for (const a of openAtt) if (Date.now() - new Date(a.clock_in) >= 16 * 3600e3 && E[a.employee_id]) alerts.push(['⚠️', `${E[a.employee_id].full_name}: forgot to sign out on ${fmtDate(a.work_date)}`, a.employee_id + '?tab=attendance&month=' + a.work_date.slice(0, 7)]);
  for (const d of docs) if (E[d.employee_id]) alerts.push(['📄', `${E[d.employee_id].full_name}: “${d.title}” ${d.expiry_date < t ? 'expired' : 'expires'} ${fmtDate(d.expiry_date)}`, d.employee_id + '?tab=documents']);

  const notIn = active.filter((e) => !signedIn.has(e.id) && !onLeave.has(e.id) && !todayAtt.some((a) => a.employee_id === e.id) && !(e.weekend_days || []).includes(dow(t)) && e.hire_date <= t);

  el.innerHTML = `<div class="page-head"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, ${esc((S.profile.full_name || '').split(' ')[0])} 👋</h1><p class="muted">${fmtDate(t)} · here is what's happening today</p></div>
    <a class="btn" href="#/employees/new">+ New employee</a></div>
  <div class="kpis">
    <a class="kpi" href="#/employees?status=active"><span>Active employees</span><b>${active.length}</b><small>${emps.length - active.length} inactive</small></a>
    <a class="kpi green" href="#/attendance"><span>Signed in now</span><b>${signedIn.size}</b><small>${notIn.length} not signed in yet</small></a>
    <a class="kpi amber" href="#/leaves"><span>Pending leave requests</span><b>${pending.length}</b><small>${onLeave.size} on leave today</small></a>
    <a class="kpi blue" href="#/requests"><span>Unread messages</span><b>${unread.length}</b><small>from employees</small></a>
  </div>
  <div class="grid2">
    <div class="card"><div class="card-head"><h3>Employees per account</h3><a href="#/accounts" class="small">Manage</a></div>
      ${perAcc.length ? `<div class="bars">${perAcc.map(({ a, n }) => `<a class="bar-row" href="#/employees?account=${a.id || 'none'}"><span class="bar-label">${esc(a.name)}</span><span class="bar"><i style="width:${(n / maxN) * 100}%"></i></span><b>${n}</b></a>`).join('')}</div>` : empty('Add your first account (client).', '🏢')}
    </div>
    <div class="card"><div class="card-head"><h3>Needs attention</h3></div>
      ${alerts.length ? `<ul class="alerts">${alerts.slice(0, 14).map(([i, m, id]) => `<li><span>${i}</span><a href="#/employee/${id}">${esc(m)}</a></li>`).join('')}</ul>${alerts.length > 14 ? `<p class="muted small">+${alerts.length - 14} more</p>` : ''}` : empty('Nothing needs your attention. 🎉', '✅')}
    </div>
    <div class="card"><div class="card-head"><h3>Signed in right now</h3><a href="#/attendance" class="small">Attendance</a></div>
      ${signedIn.size ? `<div class="list">${[...signedIn].filter((id) => E[id]).map((id) => { const a = openAtt.find((x) => x.employee_id === id); return `<div class="list-item">${empLink(E[id])}<span class="muted small">since ${fmtTime(a.clock_in)}</span></div>`; }).join('')}</div>` : empty('Nobody is signed in right now.', '🕘')}
    </div>
    <div class="card"><div class="card-head"><h3>Pending leave requests</h3><a href="#/leaves" class="small">See all</a></div>
      ${pending.length ? `<div class="list">${pending.slice(0, 6).map((l) => `<a class="list-item" href="#/leaves"><span class="grow"><b>${esc(E[l.employee_id]?.full_name || '')}</b><br><small class="muted">${esc(LEAVE_TYPES[l.leave_type])} · ${fmtDate(l.start_date)}${l.end_date !== l.start_date ? ' → ' + fmtDate(l.end_date) : ''} · ${l.days} day(s)</small></span>${badge('pending')}</a>`).join('')}</div>` : empty('No pending requests.', '🌴')}
    </div>
  </div>
  <div class="card"><div class="card-head"><h3>Monthly attendance sheets</h3></div>
    <p class="muted">Sheets are generated automatically from employees' sign-ins. Open one to review or download it for payroll.</p>
    <a class="btn ghost" href="#/attendance?tab=sheet&month=${currentMonth()}">This month (${fmtMonth(currentMonth())})</a>
    <a class="btn ghost" href="#/attendance?tab=sheet&month=${prevMonth(currentMonth())}">Last month (${fmtMonth(prevMonth(currentMonth()))})</a></div>`;
}

// ======================================================= EMPLOYEES LIST
const F = { q: '', account: '', status: 'active', from: '', to: '', sort: 'name' };
async function employees(el, parts, query) {
  if (parts[0] === 'new') return employeeForm(el, null);
  if (query.account !== undefined) F.account = query.account;
  if (query.status !== undefined) F.status = query.status;
  const [emps, openAtt] = await Promise.all([S.db.select('employees'), S.db.select('attendance', { clock_out: null })]);
  const inNow = new Set(openAtt.filter((a) => Date.now() - new Date(a.clock_in) < 16 * 3600e3).map((a) => a.employee_id));
  const t = today();
  el.innerHTML = `<div class="page-head"><div><h1>Employees</h1><p class="muted">Search, filter and open any employee profile</p></div>
    <div><button class="btn ghost" id="exportEmps">⬇ Export list</button> <a class="btn" href="#/employees/new">+ New employee</a></div></div>
  <div class="chips" id="accChips"></div>
  <div class="filters card">
    <label class="fld grow"><span>Search</span><input id="fq" placeholder="Name, employee code, email, phone, job title…" value="${esc(F.q)}"></label>
    <label class="fld"><span>Account</span><select id="facc">${[['', 'All accounts'], ['none', 'No account'], ...S.accounts.map((a) => [a.id, a.name])].map(([v, n]) => `<option value="${v}" ${F.account === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <label class="fld"><span>Status</span><select id="fst">${[['', 'All'], ['active', 'Active'], ['inactive', 'Inactive'], ['in', 'Signed in now']].map(([v, n]) => `<option value="${v}" ${F.status === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fld"><span>Hired from</span><input type="date" id="ffrom" value="${F.from}"></label>
    <label class="fld"><span>Hired to</span><input type="date" id="fto" value="${F.to}"></label>
    <label class="fld"><span>Sort by</span><select id="fsort">${[['name', 'Name'], ['hire_desc', 'Newest hires'], ['hire_asc', 'Oldest hires'], ['account', 'Account']].map(([v, n]) => `<option value="${v}" ${F.sort === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button class="btn ghost sm" id="fclear">Clear</button>
  </div>
  <p class="muted small" id="count"></p>
  <div id="tbl"></div>`;

  let shown = [];
  const draw = () => {
    const q = F.q.toLowerCase();
    shown = emps.filter((e) =>
      (!q || [e.full_name, e.employee_code, e.email, e.phone, e.job_title, e.national_id].some((x) => String(x || '').toLowerCase().includes(q))) &&
      (!F.account || (F.account === 'none' ? !e.account_id : e.account_id === F.account)) &&
      (!F.status || (F.status === 'in' ? inNow.has(e.id) : e.status === F.status)) &&
      (!F.from || e.hire_date >= F.from) && (!F.to || e.hire_date <= F.to));
    const sorters = { name: (a, b) => a.full_name.localeCompare(b.full_name), hire_desc: (a, b) => b.hire_date.localeCompare(a.hire_date), hire_asc: (a, b) => a.hire_date.localeCompare(b.hire_date), account: (a, b) => accName(a.account_id).localeCompare(accName(b.account_id)) || a.full_name.localeCompare(b.full_name) };
    shown.sort(sorters[F.sort]);
    // per-account counts respect every filter except the account filter
    const base = emps.filter((e) => (!F.status || (F.status === 'in' ? inNow.has(e.id) : e.status === F.status)) && (!F.from || e.hire_date >= F.from) && (!F.to || e.hire_date <= F.to));
    $('#accChips', el).innerHTML = [['', 'All', base.length], ...S.accounts.map((a) => [a.id, a.name, base.filter((e) => e.account_id === a.id).length]), ['none', 'No account', base.filter((e) => !e.account_id).length]]
      .filter(([v, , n]) => v !== 'none' || n).map(([v, n, c]) => `<button class="chip ${F.account === v ? 'on' : ''}" data-acc="${v}">${esc(n)} <b>${c}</b></button>`).join('');
    $('#count', el).textContent = `${shown.length} employee${shown.length === 1 ? '' : 's'} found`;
    $('#tbl', el).innerHTML = shown.length ? `<div class="table-wrap"><table class="tbl hover"><thead><tr><th>Employee</th><th>Account</th><th>Hire date</th><th>Service</th><th>Status</th><th>Now</th></tr></thead><tbody>
      ${shown.map((e) => `<tr data-href="#/employee/${e.id}"><td>${empLink(e)}</td><td>${esc(accName(e.account_id))}</td><td>${fmtDate(e.hire_date)}</td><td>${tenure(e.hire_date, t)}</td><td>${badge(e.status)}</td><td>${inNow.has(e.id) ? '<span class="live">● Signed in</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : empty('No employees match these filters.', '🔎');
  };
  draw();
  const bind = (id, key, ev = 'change') => $(id, el).addEventListener(ev, (e) => { F[key] = e.target.value; draw(); });
  $('#fq', el).addEventListener('input', debounce((e) => { F.q = e.target.value; draw(); }, 120));
  bind('#facc', 'account'); bind('#fst', 'status'); bind('#ffrom', 'from'); bind('#fto', 'to'); bind('#fsort', 'sort');
  $('#accChips', el).addEventListener('click', (e) => { const b = e.target.closest('[data-acc]'); if (!b) return; F.account = b.dataset.acc; $('#facc', el).value = F.account; draw(); });
  $('#fclear', el).onclick = () => { Object.assign(F, { q: '', account: '', status: '', from: '', to: '' }); employees(el, [], {}); };
  $('#tbl', el).addEventListener('click', (e) => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.hash = tr.dataset.href; });
  $('#exportEmps', el).onclick = () => downloadCSV(`employees-${t}.csv`, [
    ['Code', 'Name', 'Email', 'Phone', 'Job title', 'Account', 'Hire date', 'Status', 'Contract type', 'Contract end', 'Salary', 'Currency', 'National ID'],
    ...shown.map((e) => [e.employee_code, e.full_name, e.email, e.phone, e.job_title, accName(e.account_id), e.hire_date, e.status, e.contract_type, e.contract_end_date, e.salary, e.currency, e.national_id])]);
}

// ======================================================= EMPLOYEE FORM
const SECTIONS = () => [
  ['Personal information', [
    ['full_name', 'Full name', { required: true }], ['employee_code', 'Employee ID / code', { placeholder: 'e.g. PH-120' }],
    ['email', 'Email (used to log in)', { type: 'email', required: true }], ['phone', 'Phone / WhatsApp'],
    ['national_id', 'National ID number'], ['date_of_birth', 'Date of birth', { type: 'date' }],
    ['gender', 'Gender', { type: 'select', options: [['', '—'], ['female', 'Female'], ['male', 'Male']] }],
    ['marital_status', 'Marital status', { type: 'select', options: [['', '—'], ['Single', 'Single'], ['Married', 'Married'], ['Divorced', 'Divorced'], ['Widowed', 'Widowed']] }],
    ['nationality', 'Nationality'], ['education', 'Education / degree'], ['address', 'Address', { full: true }],
  ]],
  ['Emergency contact', [['emergency_contact_name', 'Name'], ['emergency_contact_relation', 'Relation'], ['emergency_contact_phone', 'Phone']]],
  ['Job', [
    ['job_title', 'Job title'], ['account_id', 'Account (client) hired in', { type: 'select', options: accountOptions() }],
    ['department', 'Department / team'], ['direct_manager', 'Direct manager / supervisor'],
    ['hire_date', 'First working day (hire date)', { type: 'date', required: true }],
    ['status', 'Status', { type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']] }],
    ['termination_date', 'Last working day (if inactive)', { type: 'date' }], ['termination_reason', 'Reason for leaving'],
  ]],
  ['Contract & pay', [
    ['contract_type', 'Contract type', { type: 'select', options: ['Full-time', 'Part-time', 'Freelance', 'Internship', 'Temporary'].map((x) => [x, x]) }],
    ['probation_end_date', 'Probation ends', { type: 'date' }], ['contract_end_date', 'Contract ends', { type: 'date' }],
    ['salary', 'Monthly salary', { type: 'number', attrs: 'min="0" step="0.01"' }], ['currency', 'Currency', { type: 'select', options: ['EGP', 'USD', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'BHD', 'EUR'].map((x) => [x, x]) }],
    ['bank_name', 'Bank name'], ['bank_account', 'Bank account / IBAN'], ['social_insurance_number', 'Social insurance number'],
  ]],
  ['Working schedule', [['shift_start', 'Shift starts (Egypt time)', { type: 'time' }], ['shift_end', 'Shift ends', { type: 'time' }]]],
];
const weekendPicker = (sel = [5, 6]) => `<div class="fld full"><span>Weekly days off</span><div class="days">${WEEKDAYS.map((d, i) => `<label class="day"><input type="checkbox" name="weekend_days" data-group value="${i}" ${sel.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div></div>`;

async function employeeForm(el, emp) {
  const isNew = !emp;
  const v = emp || { status: 'active', currency: 'EGP', contract_type: 'Full-time', shift_start: '09:00', shift_end: '17:00', weekend_days: [5, 6], hire_date: today() };
  el.innerHTML = `<a class="back" href="${isNew ? '#/employees' : '#/employee/' + emp.id}">← Back</a>
  <div class="page-head"><div><h1>${isNew ? 'New employee' : 'Edit ' + esc(emp.full_name)}</h1>${isNew ? '<p class="muted">A login for the employee portal is created automatically.</p>' : ''}</div></div>
  <form id="empForm" class="stack" novalidate>
    ${SECTIONS().map(([title, fields]) => `<div class="card"><h3>${title}</h3><div class="form-grid">
      ${fields.map(([n, l, o = {}]) => field(l, n, (String(v[n] ?? '')).slice(0, o.type === 'time' ? 5 : undefined), o)).join('')}
      ${title === 'Working schedule' ? weekendPicker(v.weekend_days) : ''}</div></div>`).join('')}
    ${isNew ? `<div class="card"><h3>Employee portal login</h3><div class="form-grid">
      ${field('Create a login for this employee now', 'create_login', true, { type: 'checkbox', full: true })}
      ${field('Temporary password', 'password', genPassword(), { hint: 'Min. 8 characters. Share it with the employee; they can change it after signing in.' })}
      </div></div>` : ''}
    <div class="alert err" id="formErr" hidden></div>
    <div class="form-actions"><a class="btn ghost" href="${isNew ? '#/employees' : '#/employee/' + emp.id}">Cancel</a><button class="btn" type="submit">${isNew ? 'Create employee' : 'Save changes'}</button></div>
  </form>`;
  const form = $('#empForm', el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const { formValues } = await import('./ui.js');
    const val = formValues(form);
    const { create_login, password, ...row } = val;
    row.email = row.email.toLowerCase();
    if (row.weekend_days === undefined) row.weekend_days = [];
    const btn = $('button[type=submit]', form); btn.disabled = true; $('#formErr', el).hidden = true;
    try {
      if (isNew) {
        if (create_login && (!password || password.length < 8)) throw new Error('Password must be at least 8 characters.');
        const created = await S.db.insert('employees', row);
        if (row.salary) await S.db.insert('salary_history', { employee_id: created.id, amount: row.salary, currency: row.currency, effective_date: row.hire_date, reason: 'Starting salary', created_by_name: actor() });
        let loginMsg = '';
        if (create_login) {
          try { await S.db.admin('create_user', { email: row.email, password, role: 'employee', full_name: row.full_name, employee_id: created.id }); }
          catch (x) { loginMsg = x.message; }
        }
        location.hash = '#/employee/' + created.id;
        if (create_login && !loginMsg) credentialsModal(row.full_name, row.email, password);
        else if (loginMsg) toast('Employee saved, but the login could not be created: ' + loginMsg, 'err');
        else toast('Employee created');
      } else {
        const salaryChanged = Number(row.salary || 0) !== Number(emp.salary || 0);
        const updated = await S.db.update('employees', emp.id, row);
        if (salaryChanged && row.salary) await S.db.insert('salary_history', { employee_id: emp.id, amount: row.salary, currency: row.currency, effective_date: today(), reason: 'Updated from profile', created_by_name: actor() });
        if (emp.user_id && row.status !== emp.status) {
          try { await S.db.admin('set_active', { user_id: emp.user_id, active: row.status === 'active' }); toast(row.status === 'active' ? 'Login re-activated' : 'Login deactivated — employee can no longer sign in'); } catch (x) { toast('Could not update login: ' + x.message, 'err'); }
        }
        if (row.email !== emp.email && emp.user_id) toast('Note: changing the email here does not change the login email.', 'err');
        toast('Saved');
        location.hash = '#/employee/' + updated.id;
      }
    } catch (x) { $('#formErr', el).textContent = x.message; $('#formErr', el).hidden = false; btn.disabled = false; }
  });
}

function credentialsModal(name, email, password) {
  const url = location.origin + location.pathname;
  const text = `Hello ${name},\n\nYour PeakHire HR portal account is ready.\nLink: ${url}\nEmail: ${email}\nTemporary password: ${password}\n\nPlease sign in and change your password from "My profile".`;
  const m = modal({ title: 'Login created ✅', cancel: 'Done', body: `<p>Send these details to the employee (WhatsApp or email):</p><textarea readonly rows="9" class="mono">${esc(text)}</textarea><button type="button" class="btn ghost sm" id="copyCred">Copy</button>` });
  $('#copyCred', m.root).onclick = () => { navigator.clipboard?.writeText(text); toast('Copied'); };
}

// ======================================================= EMPLOYEE PROFILE
const TABS = [['overview', 'Overview'], ['documents', 'Documents'], ['leave', 'Leave'], ['attendance', 'Attendance'], ['warnings', 'Warnings'], ['salary', 'Salary'], ['notes', 'HR notes'], ['login', 'Login']];
async function employeeProfile(el, parts, query) {
  const [id, sub] = parts;
  const emp = await S.db.get('employees', id);
  if (!emp) { el.innerHTML = empty('Employee not found.'); return; }
  if (sub === 'edit') return employeeForm(el, emp);
  const tab = query.tab || 'overview';
  const t = today();
  const [openAtt, warns, docs] = await Promise.all([S.db.select('attendance', { employee_id: id, clock_out: null }), S.db.select('warnings', { employee_id: id }), S.db.select('documents', { employee_id: id })]);
  const inNow = openAtt.find((a) => Date.now() - new Date(a.clock_in) < 16 * 3600e3);
  el.innerHTML = `<a class="back" href="#/employees">← All employees</a>
  <div class="profile-head card">
    ${avatar(emp.full_name, 'xl')}
    <div class="grow"><h1>${esc(emp.full_name)} ${badge(emp.status)} ${inNow ? `<span class="live">● Signed in since ${fmtTime(inNow.clock_in)}</span>` : ''}</h1>
      <p class="muted">${esc(emp.job_title || 'No job title')} · ${esc(accName(emp.account_id))} · ${esc(emp.employee_code || '')}</p>
      <div class="meta"><span>📅 Started ${fmtDate(emp.hire_date)} (${tenure(emp.hire_date, t)})</span><span>✉️ ${esc(emp.email)}</span>${emp.phone ? `<span>📞 ${esc(emp.phone)}</span>` : ''}<span>${emp.user_id ? '🔑 Has portal login' : '⚠️ No portal login'}</span></div></div>
    <div class="head-actions"><a class="btn" href="#/employee/${id}/edit">Edit profile</a></div>
  </div>
  <div class="tabs">${TABS.map(([k, n]) => `<a href="#/employee/${id}?tab=${k}" class="${tab === k ? 'on' : ''}">${n}${k === 'warnings' && warns.length ? ` <b class="count">${warns.length}</b>` : ''}${k === 'documents' && docs.length ? ` <b class="count">${docs.length}</b>` : ''}</a>`).join('')}</div>
  <div id="tab"></div>`;
  const box = $('#tab', el);
  bindFileLinks(box);
  await ({ overview: tabOverview, documents: tabDocuments, leave: tabLeave, attendance: tabAttendance, warnings: tabWarnings, salary: tabSalary, notes: tabNotes, login: tabLogin }[tab] || tabOverview)(box, emp, { warns, docs, query });
}

function tabOverview(box, e) {
  const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v === null || v === undefined || v === '' ? '<span class="muted">—</span>' : v}</b></div>`;
  box.innerHTML = `<div class="grid2">
   <div class="card"><h3>Personal</h3>${kv('National ID', esc(e.national_id))}${kv('Date of birth', e.date_of_birth ? fmtDate(e.date_of_birth) : '')}${kv('Gender', esc(e.gender))}${kv('Marital status', esc(e.marital_status))}${kv('Nationality', esc(e.nationality))}${kv('Education', esc(e.education))}${kv('Address', esc(e.address))}</div>
   <div class="card"><h3>Job</h3>${kv('Account (client)', esc(accName(e.account_id)))}${kv('Job title', esc(e.job_title))}${kv('Department', esc(e.department))}${kv('Direct manager', esc(e.direct_manager))}${kv('First day', fmtDate(e.hire_date))}${kv('Shift', e.shift_start ? `${String(e.shift_start).slice(0, 5)} – ${String(e.shift_end || '').slice(0, 5)}` : '')}${kv('Days off', (e.weekend_days || []).map((d) => WEEKDAYS[d]).join(', '))}${e.status === 'inactive' ? kv('Last working day', fmtDate(e.termination_date)) + kv('Reason', esc(e.termination_reason)) : ''}</div>
   <div class="card"><h3>Contract & pay</h3>${kv('Contract type', esc(e.contract_type))}${kv('Probation ends', e.probation_end_date ? fmtDate(e.probation_end_date) : '')}${kv('Contract ends', e.contract_end_date ? fmtDate(e.contract_end_date) : '')}${kv('Salary', money(e.salary, e.currency))}${kv('Bank', esc(e.bank_name))}${kv('Account / IBAN', esc(e.bank_account))}${kv('Social insurance no.', esc(e.social_insurance_number))}</div>
   <div class="card"><h3>Emergency contact</h3>${kv('Name', esc(e.emergency_contact_name))}${kv('Relation', esc(e.emergency_contact_relation))}${kv('Phone', esc(e.emergency_contact_phone))}</div>
  </div>`;
}

async function tabDocuments(box, emp, { docs }) {
  docs.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  box.innerHTML = `<div class="card"><div class="card-head"><h3>Documents & contracts</h3><button class="btn sm" id="upDoc">+ Upload document</button></div>${docTable(docs, { canDelete: true })}</div>`;
  $('#upDoc', box).onclick = () => modal({
    title: 'Upload document', submit: 'Upload',
    body: `<div class="form-grid">${field('File', 'file', '', { type: 'file', required: true, full: true })}${field('Title', 'title', '', { required: true, placeholder: 'e.g. Signed contract 2026' })}
      ${field('Category', 'category', 'Contract', { type: 'select', options: DOC_CATEGORIES.map((c) => [c, c]) })}${field('Expiry date (optional)', 'expiry_date', '', { type: 'date' })}
      ${field('Employee can see this document', 'visible_to_employee', true, { type: 'checkbox', full: true })}</div>`,
    onSubmit: async (v) => {
      const up = await uploadFor(emp.id, v.file);
      await S.db.insert('documents', { employee_id: emp.id, title: v.title, category: v.category, expiry_date: v.expiry_date, visible_to_employee: v.visible_to_employee, file_path: up.path, file_name: up.name, mime_type: up.type, size_bytes: up.size, uploaded_by_name: actor(), uploaded_by_role: S.profile.role });
      toast('Document uploaded'); rerender();
    },
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-doc]'); if (!b) return;
    const d = docs.find((x) => x.id === b.dataset.delDoc);
    if (!(await confirmBox(`Delete “${d.title}”? This cannot be undone.`))) return;
    try { await S.db.removeFile(d.file_path); await S.db.remove('documents', d.id); toast('Deleted'); rerender(); } catch (x) { errToast(x); }
  });
}

async function tabLeave(box, emp) {
  const [leaves, adjs] = await Promise.all([S.db.select('leave_requests', { employee_id: emp.id }, { order: 'start_date', desc: true }), S.db.select('leave_adjustments', { employee_id: emp.id }, { order: 'effective_date', desc: true })]);
  const t = today();
  const bal = leaveBalance(emp, leaves, adjs, t, S.policy);
  box.innerHTML = `<div class="grid2">
    <div class="card"><div class="card-head"><h3>Annual leave balance</h3></div>${balanceCard(bal, emp)}
      <div class="btn-row"><button class="btn sm" id="recLeave">+ Record leave</button><button class="btn sm ghost" id="adjBal">± Adjust balance</button><button class="btn sm ghost" id="capExc">${emp.leave_cap_exception ? 'Edit' : 'Allow'} monthly-limit exception</button></div></div>
    <div class="card"><h3>Balance adjustments</h3>${adjs.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Days</th><th>Reason</th><th>By</th></tr></thead><tbody>${adjs.map((a) => `<tr><td>${fmtDate(a.effective_date)}</td><td><b>${a.days > 0 ? '+' : ''}${a.days}</b></td><td>${esc(a.reason)}</td><td class="muted">${esc(a.created_by_name || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Use adjustments for carried-over days, compensation days or corrections.</p>'}
      ${emp.leave_cap_exception ? `<div class="alert ok">Monthly-limit exception is ON${emp.leave_cap_exception_until ? ' until ' + fmtDate(emp.leave_cap_exception_until) : ''}. ${esc(emp.leave_cap_exception_note || '')}</div>` : ''}</div>
  </div>
  <div class="card"><h3>Leave history</h3>${leaveRows(leaves, { actions: (l) => leaveActions(l) })}</div>`;
  bindLeaveActions(box, [emp], leaves, adjs);
  $('#recLeave', box).onclick = () => recordLeaveModal(emp);
  $('#adjBal', box).onclick = () => modal({
    title: 'Adjust leave balance', submit: 'Save adjustment',
    body: `<div class="form-grid">${field('Days (+ to add, − to deduct)', 'days', '', { type: 'number', required: true, attrs: 'step="0.5"' })}${field('Effective date', 'effective_date', t, { type: 'date', required: true })}${field('Reason', 'reason', '', { required: true, full: true, placeholder: 'e.g. Carried over from last year' })}</div><p class="muted small">Adjustments count in the leave year that contains the effective date.</p>`,
    onSubmit: async (v) => { await S.db.insert('leave_adjustments', { employee_id: emp.id, days: v.days, effective_date: v.effective_date, reason: v.reason, created_by_name: actor() }); toast('Balance adjusted'); rerender(); },
  });
  $('#capExc', box).onclick = () => modal({
    title: 'Monthly limit exception', submit: 'Save',
    body: `<p class="muted">Normally employees can take max <b>${S.policy.monthly_cap}</b> annual-leave days per month. With an exception, ${esc(emp.full_name)} can request more (still limited by their balance).</p>
      <div class="form-grid">${field('Exception active', 'leave_cap_exception', emp.leave_cap_exception, { type: 'checkbox', full: true })}${field('Valid until (optional)', 'leave_cap_exception_until', emp.leave_cap_exception_until || '', { type: 'date' })}${field('Reason / note', 'leave_cap_exception_note', emp.leave_cap_exception_note || '', { full: true })}</div>`,
    onSubmit: async (v) => { await S.db.update('employees', emp.id, v); toast('Saved'); rerender(); },
  });
}

const leaveActions = (l) => (l.status === 'pending' ? `<button class="btn sm" data-approve="${l.id}">Approve</button> <button class="btn sm ghost danger-text" data-reject="${l.id}">Reject</button>` : l.status === 'approved' ? `<button class="btn sm ghost" data-revoke="${l.id}">Cancel</button>` : '');

function bindLeaveActions(root, emps, leaves, adjs) {
  const E = empMap(emps);
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-approve],[data-reject],[data-revoke]'); if (!b) return;
    const id = b.dataset.approve || b.dataset.reject || b.dataset.revoke;
    const l = leaves.find((x) => x.id === id); const emp = E[l.employee_id] || (await S.db.get('employees', l.employee_id));
    const status = b.dataset.approve ? 'approved' : b.dataset.reject ? 'rejected' : 'cancelled';
    let warn = '';
    if (status === 'approved' && DEDUCTING.includes(l.leave_type)) {
      const all = adjs ? leaves : await S.db.select('leave_requests', { employee_id: emp.id });
      const ad = adjs || (await S.db.select('leave_adjustments', { employee_id: emp.id }));
      const chk = validateLeave({ emp, req: { ...l, id: l.id }, leaves: all.filter((x) => x.id !== l.id), adjustments: ad, policy: S.policy, today: today() });
      if (chk.errors.length) warn = `<div class="alert warn"><b>Heads-up:</b><ul>${chk.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>Approving will count as an HR exception.</div>`;
    }
    modal({
      title: `${status === 'approved' ? 'Approve' : status === 'rejected' ? 'Reject' : 'Cancel'} leave — ${emp.full_name}`, submit: status === 'approved' ? 'Approve' : status === 'rejected' ? 'Reject' : 'Cancel leave', danger: status !== 'approved',
      body: `<p>${esc(LEAVE_TYPES[l.leave_type])}: <b>${fmtDate(l.start_date)}${l.end_date !== l.start_date ? ' → ' + fmtDate(l.end_date) : ''}</b></p>${warn}
        <div class="form-grid">${status === 'approved' ? field('Days to count', 'days', l.days, { type: 'number', attrs: 'step="0.5" min="0"', hint: 'Change this if a public holiday falls inside the leave.' }) : ''}${field('Note to employee (optional)', 'hr_note', l.hr_note || '', { full: true })}</div>`,
      cancel: 'Close',
      onSubmit: async (v) => { await S.db.update('leave_requests', l.id, { status, hr_note: v.hr_note, decided_by_name: actor(), decided_at: new Date().toISOString(), ...(v.days !== undefined && v.days !== null ? { days: v.days } : {}) }); toast(`Leave ${status}`); rerender(); },
    });
  });
}

async function recordLeaveModal(emp, emps) {
  const pick = !emp;
  const m = modal({
    title: 'Record leave', submit: 'Save',
    body: `<div class="form-grid">${pick ? field('Employee', 'employee_id', '', { type: 'select', required: true, full: true, options: [['', 'Choose…'], ...emps.filter((e) => e.status === 'active').sort((a, b) => a.full_name.localeCompare(b.full_name)).map((e) => [e.id, `${e.full_name} — ${accName(e.account_id)}`])] }) : ''}
      ${field('Type', 'leave_type', 'annual', { type: 'select', options: Object.entries(LEAVE_TYPES) })}${field('Status', 'status', 'approved', { type: 'select', options: [['approved', 'Approved'], ['pending', 'Pending']] })}
      ${field('From', 'start_date', today(), { type: 'date', required: true })}${field('To', 'end_date', today(), { type: 'date', required: true })}
      ${field('Reason', 'reason', '', { full: true })}</div><div id="chk"></div><p class="muted small">HR can record leave even if it exceeds the monthly limit or balance.</p>`,
    onSubmit: async (v) => {
      const e = emp || emps.find((x) => x.id === v.employee_id);
      if (v.end_date < v.start_date) throw new Error('End date is before start date.');
      const days = workingDays(v.start_date, v.end_date, e.weekend_days || [5, 6]).length;
      await S.db.insert('leave_requests', { ...v, employee_id: e.id, days: days || 1, decided_by_name: v.status === 'approved' ? actor() : null, decided_at: v.status === 'approved' ? new Date().toISOString() : null });
      toast('Leave recorded'); rerender();
    },
  });
  const f = m.form;
  const check = async () => {
    const e = emp || emps.find((x) => x.id === f.employee_id?.value); if (!e) return;
    const [ls, ad] = await Promise.all([S.db.select('leave_requests', { employee_id: e.id }), S.db.select('leave_adjustments', { employee_id: e.id })]);
    const r = validateLeave({ emp: e, req: { leave_type: f.leave_type.value, start_date: f.start_date.value, end_date: f.end_date.value }, leaves: ls, adjustments: ad, policy: S.policy, today: today() });
    $('#chk', m.root).innerHTML = `<p class="small"><b>${r.days}</b> working day(s).</p>${r.errors.length ? `<div class="alert warn">${r.errors.map(esc).join('<br>')}</div>` : ''}`;
  };
  ['leave_type', 'start_date', 'end_date', 'employee_id'].forEach((n) => f[n]?.addEventListener('change', check));
  check();
}

async function tabAttendance(box, emp, { query }) {
  const ym = query.month || currentMonth();
  const { from, to } = monthRange(ym);
  const [att, leaves] = await Promise.all([S.db.select('attendance', { employee_id: emp.id, work_date: { gte: from, lte: to } }, { order: 'clock_in' }), S.db.select('leave_requests', { employee_id: emp.id, status: 'approved' })]);
  const g = monthGrid(emp, ym, att, leaves);
  box.innerHTML = `<div class="card"><div class="card-head"><h3>Attendance — ${fmtMonth(ym)}</h3>
    <div class="inline"><input type="month" id="m" value="${ym}"><button class="btn sm ghost" id="csv">⬇ CSV</button><button class="btn sm" id="addAtt">+ Add record</button></div></div>
    <div class="stats"><div><b>${g.present}</b><span>Days present</span></div><div><b>${hours(g.ms)}</b><span>Hours worked</span></div><div><b>${g.late}</b><span>Late arrivals</span></div><div><b>${g.absent}</b><span>Absent days</span></div><div><b>${g.leave}</b><span>Leave days</span></div>${g.missingOut ? `<div class="bad"><b>${g.missingOut}</b><span>Missing sign-outs</span></div>` : ''}</div>
    ${attendanceDaysTable(emp, g, { editable: true })}</div>`;
  $('#m', box).onchange = (e) => (location.hash = `#/employee/${emp.id}?tab=attendance&month=${e.target.value}`);
  $('#csv', box).onclick = () => downloadCSV(`attendance-${emp.full_name}-${ym}.csv`, [['Date', 'Day', 'Status', 'Sign in', 'Sign out', 'Hours', 'Late', 'Note'], ...g.days.flatMap((d) => (d.recs.length ? d.recs : [null]).map((a) => [d.date, WEEKDAYS[dow(d.date)], CODE_LABEL[d.code] || '', a ? fmtTime(a.clock_in) : '', a?.clock_out ? fmtTime(a.clock_out) : '', a?.clock_out ? hours(workedMs(a)) : '', a && isLate(emp, a) ? 'Yes' : '', a?.note || '']))]);
  $('#addAtt', box).onclick = () => attendanceModal(emp, null, today());
  box.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit-att]'), ad = e.target.closest('[data-add-att]');
    if (ed) attendanceModal(emp, att.find((a) => a.id === ed.dataset.editAtt));
    if (ad) attendanceModal(emp, null, ad.dataset.addAtt);
  });
}

function zonedIso(date, time, tz) {
  const guess = new Date(`${date}T${time}:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return new Date(guess.getTime() - (asUtc - guess.getTime())).toISOString();
}

function attendanceModal(emp, a, date) {
  modal({
    title: a ? 'Edit attendance' : 'Add attendance record', submit: 'Save',
    body: `<div class="form-grid">${field('Work date', 'work_date', a?.work_date || date, { type: 'date', required: true })}<span></span>
      ${field('Sign in (Egypt time)', 'in', a ? fmtTime(a.clock_in) : String(emp.shift_start || '09:00').slice(0, 5), { type: 'time', required: true })}
      ${field('Sign out', 'out', a?.clock_out ? fmtTime(a.clock_out) : a ? '' : String(emp.shift_end || '17:00').slice(0, 5), { type: 'time', hint: 'Leave empty if still working. Earlier than sign-in = next day (night shift).' })}
      ${field('Note', 'note', a?.note || '', { full: true, placeholder: 'e.g. Corrected — employee forgot to sign out' })}</div>
      ${a ? '<button type="button" class="btn ghost sm danger-text" id="delAtt">Delete this record</button>' : ''}`,
    onSubmit: async (v) => {
      const tz = S.policy.timezone;
      const clock_in = zonedIso(v.work_date, v.in, tz);
      let clock_out = v.out ? zonedIso(v.work_date, v.out, tz) : null;
      if (clock_out && clock_out <= clock_in) clock_out = zonedIso(addDays(v.work_date, 1), v.out, tz);
      const row = { employee_id: emp.id, work_date: v.work_date, clock_in, clock_out, note: v.note, edited_by_name: actor() };
      if (a) await S.db.update('attendance', a.id, row); else await S.db.insert('attendance', row);
      toast('Attendance saved'); rerender();
    },
  });
  setTimeout(() => $('#delAtt')?.addEventListener('click', async () => { if (await confirmBox('Delete this attendance record?')) { await S.db.remove('attendance', a.id); $$('.modal-back').forEach((x) => x.remove()); toast('Deleted'); rerender(); } }), 50);
}

async function tabWarnings(box, emp, { warns }) {
  warns.sort((a, b) => (a.warning_date < b.warning_date ? 1 : -1));
  box.innerHTML = `<div class="card"><div class="card-head"><h3>Warnings & disciplinary actions</h3><button class="btn sm" id="addW">+ Add warning</button></div>
  ${warns.length ? `<div class="list">${warns.map((w) => `<div class="list-item warn-item"><div class="grow">
    <div>${badge(w.level)} <b>${esc(w.reason)}</b> <span class="muted small">· ${fmtDate(w.warning_date)} · by ${esc(w.issued_by_name || '')}</span></div>
    ${w.details ? `<p class="muted">${esc(w.details)}</p>` : ''}
    <div class="small">${Number(w.deduction_days) ? `Salary deduction: <b>${w.deduction_days} day(s)</b> · ` : ''}${w.acknowledged_at ? `✅ Seen by employee ${fmtDT(w.acknowledged_at)}` : '⏳ Not yet acknowledged by employee'}
    ${w.attachment_path ? ` · <a href="#" data-file="${esc(w.attachment_path)}" data-name="${esc(w.attachment_name)}">📎 ${esc(w.attachment_name)}</a>` : ''}</div></div>
    <button class="btn sm ghost danger-text" data-del-w="${w.id}">Delete</button></div>`).join('')}</div>` : empty('No warnings. 👍', '✅')}</div>`;
  $('#addW', box).onclick = () => modal({
    title: 'Add warning', submit: 'Save warning',
    body: `<div class="form-grid">${field('Date', 'warning_date', today(), { type: 'date', required: true })}${field('Level', 'level', 'Written', { type: 'select', options: [['Verbal', 'Verbal'], ['Written', 'Written'], ['Final', 'Final warning']] })}
      ${field('Reason', 'reason', '', { required: true, full: true, placeholder: 'e.g. Repeated late sign-in' })}${field('Details', 'details', '', { type: 'textarea', full: true })}
      ${field('Salary deduction (days)', 'deduction_days', 0, { type: 'number', attrs: 'min="0" step="0.25"' })}${field('Attachment (optional)', 'file', '', { type: 'file' })}</div>
      <p class="muted small">The employee will see this warning in their portal and can acknowledge it.</p>`,
    onSubmit: async (v) => {
      const up = await uploadFor(emp.id, v.file);
      await S.db.insert('warnings', { employee_id: emp.id, warning_date: v.warning_date, level: v.level, reason: v.reason, details: v.details, deduction_days: v.deduction_days || 0, issued_by_name: actor(), attachment_path: up.path || null, attachment_name: up.name || null });
      toast('Warning added'); rerender();
    },
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-w]'); if (!b) return;
    if (!(await confirmBox('Delete this warning?'))) return;
    const w = warns.find((x) => x.id === b.dataset.delW);
    try { if (w.attachment_path) await S.db.removeFile(w.attachment_path); await S.db.remove('warnings', w.id); toast('Deleted'); rerender(); } catch (x) { errToast(x); }
  });
}

async function tabSalary(box, emp) {
  const hist = await S.db.select('salary_history', { employee_id: emp.id }, { order: 'effective_date', desc: true });
  box.innerHTML = `<div class="card"><div class="card-head"><h3>Salary</h3><button class="btn sm" id="chg">Change salary</button></div>
    <div class="big-number">${money(emp.salary, emp.currency)} <small class="muted">/ month</small></div>
    ${hist.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Effective</th><th>Amount</th><th>Change</th><th>Reason</th><th>By</th></tr></thead><tbody>${hist.map((h, i) => { const prev = hist[i + 1]; const diff = prev ? h.amount - prev.amount : null; return `<tr><td>${fmtDate(h.effective_date)}</td><td><b>${money(h.amount, h.currency)}</b></td><td>${diff === null ? '—' : `<span class="${diff >= 0 ? 'ok-text' : 'danger-text'}">${diff >= 0 ? '+' : ''}${money(diff, '')}</span>`}</td><td>${esc(h.reason || '')}</td><td class="muted">${esc(h.created_by_name || '')}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No salary history.')}</div>`;
  $('#chg', box).onclick = () => modal({
    title: 'Change salary', submit: 'Save',
    body: `<div class="form-grid">${field('New monthly salary', 'amount', emp.salary || '', { type: 'number', required: true, attrs: 'min="0" step="0.01"' })}${field('Currency', 'currency', emp.currency || 'EGP', { type: 'select', options: ['EGP', 'USD', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'BHD', 'EUR'].map((x) => [x, x]) })}
      ${field('Effective date', 'effective_date', today(), { type: 'date', required: true })}${field('Reason', 'reason', '', { placeholder: 'e.g. Annual raise', full: true })}</div>`,
    onSubmit: async (v) => { await S.db.insert('salary_history', { ...v, employee_id: emp.id, created_by_name: actor() }); await S.db.update('employees', emp.id, { salary: v.amount, currency: v.currency }); toast('Salary updated'); rerender(); },
  });
}

async function tabNotes(box, emp) {
  const notes = await S.db.select('employee_notes', { employee_id: emp.id }, { order: 'created_at', desc: true });
  box.innerHTML = `<div class="card"><h3>Private HR notes <small class="muted">(never visible to the employee)</small></h3>
    <form id="nf" class="note-form"><textarea name="body" rows="2" placeholder="Add a note (performance, feedback from client, calls…)" required></textarea><button class="btn">Add note</button></form>
    ${notes.length ? `<div class="list">${notes.map((n) => `<div class="list-item"><div class="grow"><p>${esc(n.body).replace(/\n/g, '<br>')}</p><small class="muted">${esc(n.created_by_name || '')} · ${fmtDT(n.created_at)}</small></div><button class="btn sm ghost danger-text" data-del-n="${n.id}">Delete</button></div>`).join('')}</div>` : empty('No notes yet.', '🗒️')}</div>`;
  $('#nf', box).addEventListener('submit', async (e) => { e.preventDefault(); const body = e.target.body.value.trim(); if (!body) return; try { await S.db.insert('employee_notes', { employee_id: emp.id, body, created_by_name: actor() }); rerender(); } catch (x) { errToast(x); } });
  box.addEventListener('click', async (e) => { const b = e.target.closest('[data-del-n]'); if (b && (await confirmBox('Delete this note?'))) { await S.db.remove('employee_notes', b.dataset.delN); rerender(); } });
}

async function tabLogin(box, emp) {
  if (!emp.user_id) {
    box.innerHTML = `<div class="card"><h3>Portal login</h3><p>This employee has no login yet.</p>
      <form id="lf" class="form-grid">${field('Login email', 'email', emp.email, { type: 'email', required: true })}${field('Temporary password', 'password', genPassword(), { required: true })}<div><button class="btn">Create login</button></div></form></div>`;
    $('#lf', box).addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      try { await S.db.admin('create_user', { email: f.email.value, password: f.password.value, role: 'employee', full_name: emp.full_name, employee_id: emp.id }); credentialsModal(emp.full_name, f.email.value, f.password.value); rerender(); } catch (x) { errToast(x); }
    });
    return;
  }
  const prof = (await S.db.select('profiles', { id: emp.user_id }))[0];
  box.innerHTML = `<div class="card"><h3>Portal login</h3>
    <div class="kv"><span>Login email</span><b>${esc(prof?.email || emp.email)}</b></div>
    <div class="kv"><span>Login status</span><b>${prof?.active === false ? badge('Deactivated', 'red') : badge('Active', 'green')}</b></div>
    <div class="btn-row"><button class="btn ghost" id="rp">Reset password</button><button class="btn ghost ${prof?.active === false ? '' : 'danger-text'}" id="tg">${prof?.active === false ? 'Re-activate login' : 'Deactivate login'}</button></div>
    <p class="muted small">Setting the employee to “Inactive” in their profile deactivates the login automatically.</p></div>`;
  $('#rp', box).onclick = () => modal({
    title: 'Reset password', submit: 'Reset', body: field('New temporary password', 'password', genPassword(), { required: true }),
    onSubmit: async (v) => { await S.db.admin('reset_password', { user_id: emp.user_id, password: v.password }); credentialsModal(emp.full_name, prof?.email || emp.email, v.password); },
  });
  $('#tg', box).onclick = async () => {
    const active = prof?.active === false;
    if (!active && !(await confirmBox(`${emp.full_name} will not be able to sign in anymore. Continue?`))) return;
    try { await S.db.admin('set_active', { user_id: emp.user_id, active }); toast(active ? 'Login re-activated' : 'Login deactivated'); rerender(); } catch (x) { errToast(x); }
  };
}

// ======================================================= ACCOUNTS
async function accounts(el) {
  await loadAccounts();
  const emps = await S.db.select('employees');
  el.innerHTML = `<div class="page-head"><div><h1>Accounts / Clients</h1><p class="muted">The client accounts your employees are hired in</p></div><button class="btn" id="addAcc">+ New account</button></div>
  ${S.accounts.length ? `<div class="cards">${S.accounts.map((a) => { const list = emps.filter((e) => e.account_id === a.id); const act = list.filter((e) => e.status === 'active').length; return `<div class="card acc-card">
    <div class="card-head"><h3>${esc(a.name)}</h3><button class="btn sm ghost" data-edit-acc="${a.id}">Edit</button></div>
    <p class="muted">${esc(a.client_name || '')}</p><div class="acc-count"><b>${act}</b> active <span class="muted">· ${list.length - act} inactive</span></div>
    ${a.notes ? `<p class="small">${esc(a.notes)}</p>` : ''}<a href="#/employees?account=${a.id}&status=" class="small">View employees →</a></div>`; }).join('')}</div>` : empty('No accounts yet. Add the clients you hire for.', '🏢')}`;
  const edit = (a) => modal({
    title: a ? 'Edit account' : 'New account', submit: 'Save',
    body: `<div class="form-grid">${field('Account name', 'name', a?.name || '', { required: true, full: true, placeholder: 'e.g. Al Noor Real Estate (UAE)' })}${field('Client contact person', 'client_name', a?.client_name || '', { full: true })}${field('Notes', 'notes', a?.notes || '', { type: 'textarea', full: true })}</div>
      ${a ? '<button type="button" class="btn ghost sm danger-text" id="delAcc">Delete account</button>' : ''}`,
    onSubmit: async (v) => { if (a) await S.db.update('accounts', a.id, v); else await S.db.insert('accounts', v); await loadAccounts(); toast('Saved'); rerender(); },
  });
  $('#addAcc', el).onclick = () => edit(null);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-edit-acc]'); if (!b) return;
    const a = S.accounts.find((x) => x.id === b.dataset.editAcc); edit(a);
    setTimeout(() => $('#delAcc')?.addEventListener('click', async () => {
      const n = emps.filter((x) => x.account_id === a.id).length;
      if (!(await confirmBox(n ? `${n} employee(s) are in this account. They will become “No account”. Delete anyway?` : 'Delete this account?'))) return;
      try { await S.db.remove('accounts', a.id); if (S.db.mode === 'demo') for (const x of emps.filter((x) => x.account_id === a.id)) await S.db.update('employees', x.id, { account_id: null }); $$('.modal-back').forEach((m) => m.remove()); await loadAccounts(); rerender(); } catch (x) { errToast(x); }
    }), 50);
  });
}

// ======================================================= ATTENDANCE
async function attendance(el, parts, query) {
  const tab = query.tab || 'today';
  const ym = query.month || currentMonth();
  const acc = query.account || '';
  const t = today();
  el.innerHTML = `<div class="page-head"><div><h1>Attendance</h1><p class="muted">Live sign-ins and automatic monthly sheets</p></div></div>
  <div class="tabs">${[['today', 'Today (live)'], ['sheet', 'Monthly sheet']].map(([k, n]) => `<a href="#/attendance?tab=${k}&month=${ym}&account=${acc}" class="${tab === k ? 'on' : ''}">${n}</a>`).join('')}</div><div id="att"></div>`;
  const box = $('#att', el);
  const emps = (await S.db.select('employees')).filter((e) => !acc || (acc === 'none' ? !e.account_id : e.account_id === acc));
  const accSel = `<select id="acc">${[['', 'All accounts'], ...S.accounts.map((a) => [a.id, a.name]), ['none', 'No account']].map(([v, n]) => `<option value="${v}" ${acc === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;

  if (tab === 'today') {
    const [att, leaves] = await Promise.all([S.db.select('attendance', { work_date: { gte: addDays(t, -1) } }), S.db.select('leave_requests', { status: 'approved', end_date: { gte: t } })]);
    const act = emps.filter((e) => e.status === 'active' && e.hire_date <= t).sort((a, b) => a.full_name.localeCompare(b.full_name));
    const rows = act.map((e) => {
      const recs = att.filter((a) => a.employee_id === e.id && (a.work_date === t || !a.clock_out)).sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1));
      const open = recs.find((a) => !a.clock_out);
      const lv = leaves.find((l) => l.employee_id === e.id && l.start_date <= t);
      const st = open ? ['in', 'Signed in'] : recs.length ? ['out', 'Signed out'] : lv ? ['leave', LEAVE_TYPES[lv.leave_type]] : (e.weekend_days || []).includes(dow(t)) ? ['off', 'Day off'] : ['none', 'Not signed in'];
      return { e, recs, st, open };
    });
    const count = (k) => rows.filter((r) => r.st[0] === k).length;
    box.innerHTML = `<div class="filters card"><label class="fld"><span>Account</span>${accSel}</label><div class="stats inline-stats"><div><b>${count('in')}</b><span>Signed in</span></div><div><b>${count('out')}</b><span>Signed out</span></div><div class="${count('none') ? 'bad' : ''}"><b>${count('none')}</b><span>Not signed in</span></div><div><b>${count('leave')}</b><span>On leave</span></div><div><b>${count('off')}</b><span>Day off</span></div></div></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Employee</th><th>Account</th><th>Shift</th><th>Status</th><th>Sign in</th><th>Sign out</th><th>Hours</th></tr></thead><tbody>
    ${rows.map(({ e, recs, st, open }) => `<tr><td>${empLink(e)}</td><td>${esc(accName(e.account_id))}</td><td class="muted">${String(e.shift_start || '').slice(0, 5)}–${String(e.shift_end || '').slice(0, 5)}</td>
      <td><span class="status s-${st[0]}">${esc(st[1])}</span>${recs[0] && isLate(e, recs[0]) ? ' ' + badge('Late', 'amber') : ''}</td>
      <td>${recs.map((a) => fmtTime(a.clock_in)).join('<br>')}</td><td>${recs.map((a) => (a.clock_out ? fmtTime(a.clock_out) : '…')).join('<br>')}</td>
      <td>${recs.length ? hours(recs.reduce((s, a) => s + (a.clock_out ? workedMs(a) : Date.now() - new Date(a.clock_in)), 0)) : ''}${open ? ' <small class="muted">so far</small>' : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
  } else {
    const { from, to } = monthRange(ym);
    const [att, leaves] = await Promise.all([S.db.select('attendance', { work_date: { gte: from, lte: to } }), S.db.select('leave_requests', { status: 'approved', start_date: { lte: to }, end_date: { gte: from } })]);
    const list = emps.filter((e) => e.hire_date <= to && (e.status === 'active' || !e.termination_date || e.termination_date >= from || att.some((a) => a.employee_id === e.id))).sort((a, b) => accName(a.account_id).localeCompare(accName(b.account_id)) || a.full_name.localeCompare(b.full_name));
    const grids = list.map((e) => ({ e, g: monthGrid(e, ym, att, leaves) }));
    const n = daysInMonth(ym);
    box.innerHTML = `<div class="filters card"><label class="fld"><span>Month</span><input type="month" id="m" value="${ym}"></label><label class="fld"><span>Account</span>${accSel}</label>
      <div class="grow"></div><button class="btn ghost" id="csvSum">⬇ Download sheet (Excel/CSV)</button><button class="btn ghost" id="csvLog">⬇ Detailed sign-in log</button></div>
    <p class="muted small">This sheet is built automatically from the employees' sign-ins, approved leave and days off. ${ym === currentMonth() ? 'The current month updates live.' : ''}</p>
    ${legend()}
    ${grids.length ? `<div class="table-wrap sheet-wrap"><table class="sheet"><thead><tr><th class="sticky">Employee</th>${Array.from({ length: n }, (_, i) => { const d = `${ym}-${String(i + 1).padStart(2, '0')}`; return `<th class="${d === t ? 'today' : ''}">${i + 1}<small>${WEEKDAYS[dow(d)][0]}</small></th>`; }).join('')}<th>Present</th><th>Hours</th><th>Late</th><th>Absent</th><th>Leave</th></tr></thead><tbody>
      ${grids.map(({ e, g }) => `<tr><td class="sticky"><a href="#/employee/${e.id}?tab=attendance&month=${ym}">${esc(e.full_name)}</a><small>${esc(accName(e.account_id))}</small></td>
        ${g.days.map((d) => `<td title="${esc(`${d.date} — ${CODE_LABEL[d.code] || ''}${d.recs.length ? ' ' + d.recs.map((a) => fmtTime(a.clock_in) + '–' + (a.clock_out ? fmtTime(a.clock_out) : '?')).join(', ') : ''}`)}" class="${d.late ? 'late' : ''}">${d.code === 'P' ? `<span class="hrs">${hours(d.ms)}</span>` : codeChip(d.code)}</td>`).join('')}
        <td><b>${g.present}</b></td><td>${hours(g.ms)}</td><td>${g.late || ''}</td><td class="${g.absent ? 'danger-text' : ''}">${g.absent || ''}</td><td>${g.leave || ''}</td></tr>`).join('')}
    </tbody></table></div>` : empty('No employees for this month.')}`;
    $('#m', box).onchange = (e) => (location.hash = `#/attendance?tab=sheet&month=${e.target.value}&account=${acc}`);
    $('#csvSum', box).onclick = () => downloadCSV(`attendance-sheet-${ym}${acc ? '-' + accName(acc) : ''}.csv`, [
      ['Code', 'Employee', 'Account', ...g0(n, ym), 'Days present', 'Hours worked', 'Late arrivals', 'Absent days', 'Leave days', 'Missing sign-outs'],
      ...grids.map(({ e, g }) => [e.employee_code, e.full_name, accName(e.account_id), ...g.days.map((d) => (d.code === 'P' ? hours(d.ms) : d.code)), g.present, hours(g.ms), g.late, g.absent, g.leave, g.missingOut])]);
    $('#csvLog', box).onclick = () => { const E = empMap(list); downloadCSV(`attendance-log-${ym}.csv`, [['Date', 'Code', 'Employee', 'Account', 'Sign in', 'Sign out', 'Hours', 'Late', 'Note'], ...att.filter((a) => E[a.employee_id]).sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1)).map((a) => { const e = E[a.employee_id]; return [a.work_date, e.employee_code, e.full_name, accName(e.account_id), fmtTime(a.clock_in), a.clock_out ? fmtTime(a.clock_out) : '', a.clock_out ? hours(workedMs(a)) : '', isLate(e, a) ? 'Yes' : '', a.note || '']; })]); };
  }
  $('#acc', box).onchange = (e) => (location.hash = `#/attendance?tab=${tab}&month=${ym}&account=${e.target.value}`);
}
const g0 = (n, ym) => Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);

// ======================================================= LEAVES
async function leaves(el, parts, query) {
  const status = query.status ?? 'pending';
  const [all, emps] = await Promise.all([S.db.select('leave_requests', status ? { status } : {}, { order: 'start_date', desc: status !== 'pending' }), S.db.select('employees')]);
  const E = empMap(emps);
  el.innerHTML = `<div class="page-head"><div><h1>Leave requests</h1><p class="muted">Approve or reject requests; record leave on behalf of employees</p></div><button class="btn" id="rec">+ Record leave</button></div>
  <div class="tabs">${[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled'], ['', 'All']].map(([k, n]) => `<a href="#/leaves?status=${k}" class="${status === k ? 'on' : ''}">${n}</a>`).join('')}</div>
  <div class="card">${leaveRows(all, { showEmp: true, empName: (l) => empLink(E[l.employee_id]) + `<small class="muted">${esc(accName(E[l.employee_id]?.account_id))}</small>`, actions: leaveActions })}</div>`;
  bindLeaveActions(el, emps, all, null);
  bindFileLinks(el);
  $('#rec', el).onclick = () => recordLeaveModal(null, emps);
}

// ======================================================= REQUESTS / MESSAGES
async function requests(el, parts, query) {
  const emps = await S.db.select('employees');
  const E = empMap(emps);
  if (parts[0]) return renderThread(el, parts[0], { backHref: '#/requests', empName: null }).then(async () => {
    const r = await S.db.get('requests', parts[0]); const e = r && E[r.employee_id];
    if (e) { const p = $('.page-head p', el); if (p) p.innerHTML = `${esc(r.category)} · <a href="#/employee/${e.id}">${esc(e.full_name)}</a> · ${esc(accName(e.account_id))}`; }
  });
  const status = query.status ?? 'open';
  const list = await S.db.select('requests', status ? { status } : {}, { order: 'last_message_at', desc: true });
  el.innerHTML = `<div class="page-head"><div><h1>Employee messages</h1><p class="muted">Requests, documents and questions sent by employees through the portal</p></div><button class="btn" id="newMsg">+ Message an employee</button></div>
  <div class="tabs">${[['open', 'Open'], ['closed', 'Closed'], ['', 'All']].map(([k, n]) => `<a href="#/requests?status=${k}" class="${status === k ? 'on' : ''}">${n}</a>`).join('')}</div>
  <div class="card">${requestList(list, (r) => '#/requests/' + r.id, { empName: (r) => E[r.employee_id]?.full_name || '' })}</div>`;
  $('#newMsg', el).onclick = () => modal({
    title: 'Message an employee', submit: 'Send',
    body: `<div class="form-grid">${field('Employee', 'employee_id', '', { type: 'select', required: true, full: true, options: [['', 'Choose…'], ...emps.filter((e) => e.status === 'active').sort((a, b) => a.full_name.localeCompare(b.full_name)).map((e) => [e.id, e.full_name])] })}
      ${field('Subject', 'subject', '', { required: true, full: true })}${field('Category', 'category', 'General', { type: 'select', options: REQUEST_CATEGORIES.map((c) => [c, c]) })}${field('Attachment', 'file', '', { type: 'file' })}
      ${field('Message', 'body', '', { type: 'textarea', required: true, full: true })}</div>`,
    onSubmit: async (v) => {
      const r = await S.db.insert('requests', { employee_id: v.employee_id, subject: v.subject, category: v.category, unread_hr: false, unread_employee: true });
      const up = await uploadFor(v.employee_id, v.file);
      await S.db.insert('request_messages', { request_id: r.id, body: v.body, sender_id: S.profile.id, sender_name: actor(), sender_role: S.profile.role, attachment_path: up.path || null, attachment_name: up.name || null });
      toast('Message sent'); location.hash = '#/requests/' + r.id;
    },
  });
}

// ======================================================= ANNOUNCEMENTS
async function announcements(el) {
  const list = await S.db.select('announcements', {}, { order: 'created_at', desc: true });
  el.innerHTML = `<div class="page-head"><div><h1>Announcements</h1><p class="muted">Shown on employees' home page</p></div><button class="btn" id="addAn">+ New announcement</button></div>
  ${list.length ? `<div class="list">${list.map((a) => `<div class="card ann">${a.pinned ? '<span class="pin">📌 Pinned</span>' : ''}<h3>${esc(a.title)}</h3><p>${esc(a.body || '').replace(/\n/g, '<br>')}</p>
    <div class="muted small">${a.account_id ? 'Only for ' + esc(accName(a.account_id)) : 'Everyone'} · ${esc(a.created_by_name || '')} · ${fmtDT(a.created_at)} <button class="btn sm ghost danger-text" data-del-an="${a.id}">Delete</button></div></div>`).join('')}</div>` : empty('No announcements yet.', '📣')}`;
  $('#addAn', el).onclick = () => modal({
    title: 'New announcement', submit: 'Publish',
    body: `<div class="form-grid">${field('Title', 'title', '', { required: true, full: true })}${field('Message', 'body', '', { type: 'textarea', full: true })}
      ${field('Who sees it', 'account_id', '', { type: 'select', options: accountOptions('Everyone') })}${field('Pin to top', 'pinned', false, { type: 'checkbox' })}</div>`,
    onSubmit: async (v) => { await S.db.insert('announcements', { ...v, created_by_name: actor() }); toast('Published'); rerender(); },
  });
  el.addEventListener('click', async (e) => { const b = e.target.closest('[data-del-an]'); if (b && (await confirmBox('Delete this announcement?'))) { await S.db.remove('announcements', b.dataset.delAn); rerender(); } });
}

// ======================================================= STAFF (admin)
async function staff(el) {
  if (!isAdmin()) { el.innerHTML = empty('Only admins can manage HR users.'); return; }
  const [profs, emps] = await Promise.all([S.db.select('profiles'), S.db.select('employees')]);
  const team = profs.filter((p) => p.role !== 'employee').sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
  const empLogins = profs.filter((p) => p.role === 'employee');
  el.innerHTML = `<div class="page-head"><div><h1>HR users & admins</h1><p class="muted">People who can access the HR side. Employees get their logins from their profile.</p></div><button class="btn" id="addU">+ New HR user</button></div>
  <div class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
  ${team.map((p) => `<tr><td>${avatar(p.full_name, 'sm')} ${esc(p.full_name || '')}</td><td>${esc(p.email || '')}</td><td>${badge(p.role)}</td><td>${p.active ? badge('active') : badge('Deactivated', 'red')}</td>
    <td class="right nowrap">${p.id === S.profile.id ? '<span class="muted small">You</span>' : `<button class="btn sm ghost" data-rp="${p.id}">Reset password</button> <button class="btn sm ghost ${p.active ? 'danger-text' : ''}" data-tg="${p.id}">${p.active ? 'Deactivate' : 'Activate'}</button>`}</td></tr>`).join('')}
  </tbody></table></div></div>
  <div class="card"><h3>Employee logins</h3><p><b>${empLogins.filter((p) => p.active).length}</b> active employee logins · <b>${emps.filter((e) => !e.user_id && e.status === 'active').length}</b> active employees without a login</p>
    ${emps.filter((e) => !e.user_id && e.status === 'active').map((e) => `<a class="chip" href="#/employee/${e.id}?tab=login">${esc(e.full_name)} → create login</a>`).join(' ')}</div>`;
  $('#addU', el).onclick = () => {
    const pw = genPassword();
    modal({
      title: 'New HR user', submit: 'Create user',
      body: `<div class="form-grid">${field('Full name', 'full_name', '', { required: true })}${field('Email', 'email', '', { type: 'email', required: true })}
        ${field('Role', 'role', 'hr', { type: 'select', options: [['hr', 'HR officer — manage employees'], ['admin', 'Admin — everything incl. HR users & settings']] })}${field('Temporary password', 'password', pw, { required: true })}
        ${field('Also link to employee profile (so they can sign in/out too)', 'employee_id', '', { type: 'select', full: true, options: [['', 'No'], ...emps.filter((e) => !e.user_id).map((e) => [e.id, e.full_name])] })}</div>`,
      onSubmit: async (v) => { await S.db.admin('create_user', v); credentialsModal(v.full_name, v.email, v.password); rerender(); },
    });
  };
  el.addEventListener('click', async (e) => {
    const rp = e.target.closest('[data-rp]'), tg = e.target.closest('[data-tg]');
    if (rp) { const p = team.find((x) => x.id === rp.dataset.rp); modal({ title: 'Reset password — ' + p.full_name, submit: 'Reset', body: field('New password', 'password', genPassword(), { required: true }), onSubmit: async (v) => { await S.db.admin('reset_password', { user_id: p.id, password: v.password }); credentialsModal(p.full_name, p.email, v.password); } }); }
    if (tg) { const p = team.find((x) => x.id === tg.dataset.tg); try { await S.db.admin('set_active', { user_id: p.id, active: !p.active }); toast('Updated'); rerender(); } catch (x) { errToast(x); } }
  });
}

// ======================================================= SETTINGS (admin)
async function settings(el) {
  if (!isAdmin()) { el.innerHTML = empty('Only admins can change settings.'); return; }
  const p = S.policy;
  el.innerHTML = `<div class="page-head"><div><h1>Policy settings</h1><p class="muted">Rules used for leave balances and attendance</p></div></div>
  <form class="card" id="pf"><h3>Annual leave</h3><div class="form-grid">
    ${field('Leave starts after (months)', 'first_months', p.first_months, { type: 'number', required: true, attrs: 'min="0"' })}${field('Days for first year', 'first_days', p.first_days, { type: 'number', required: true, attrs: 'min="0"' })}
    ${field('Full entitlement after (months)', 'second_months', p.second_months, { type: 'number', required: true, attrs: 'min="0"' })}${field('Days per year after that', 'second_days', p.second_days, { type: 'number', required: true, attrs: 'min="0"' })}
    ${field('Max annual-leave days per month', 'monthly_cap', p.monthly_cap, { type: 'number', required: true, attrs: 'min="0"', hint: 'HR can give individual employees an exception from their Leave tab.' })}</div>
    <h3>Attendance</h3><div class="form-grid">${field('Late after shift start + (minutes)', 'late_grace_minutes', p.late_grace_minutes, { type: 'number', required: true, attrs: 'min="0"' })}${field('Time zone', 'timezone', p.timezone, { required: true, hint: 'e.g. Africa/Cairo' })}</div>
    <p class="muted small">Leave years run from each employee's hiring anniversary. Unused days don't carry over automatically — use “Adjust balance” on the employee's Leave tab.</p>
    <div class="form-actions"><button class="btn">Save settings</button></div></form>
    ${S.db.mode === 'demo' ? '<div class="card"><h3>Demo mode</h3><p>You are using demo mode: data is stored only in this browser. Follow <b>SETUP.md</b> to connect the real database so HR and employees can use it from any device.</p></div>' : ''}`;
  $('#pf', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const { formValues } = await import('./ui.js');
    const v = formValues(e.target);
    try { Intl.DateTimeFormat('en', { timeZone: v.timezone }); } catch { return toast('Unknown time zone', 'err'); }
    try { await S.db.saveSetting('policy', v); S.policy = { ...S.policy, ...v }; toast('Settings saved'); } catch (x) { errToast(x); }
  });
}

export const HR_ROUTES = { dashboard, employees, employee: employeeProfile, accounts, attendance, leaves, requests, announcements, staff, settings };
