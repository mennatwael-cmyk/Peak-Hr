// Employee portal.
import { S, today, accName, actor } from './state.js';
import { esc, $, fmtDate, fmtDT, fmtTime, fmtMonth, money, hours, badge, toast, errToast, modal, confirmBox, field, empty } from './ui.js';
import { LEAVE_TYPES, DEDUCTING, WEEKDAYS, leaveBalance, validateLeave, tenure } from './leave.js';
import { monthGrid, monthRange, currentMonth, attendanceDaysTable, legend, workedMs, balanceCard, leaveRows, bindFileLinks, uploadFor, renderThread, requestList, docTable, DOC_CATEGORIES, REQUEST_CATEGORIES } from './shared.js';

export const EMP_NAV = [
  { path: 'home', label: 'Home', icon: '🏠' },
  { path: 'my-attendance', label: 'My attendance', icon: '🕘' },
  { path: 'my-leave', label: 'My leave', icon: '🌴' },
  { path: 'my-documents', label: 'My documents', icon: '📂' },
  { path: 'my-requests', label: 'Messages to HR', icon: '✉️', badge: 'myrequests' },
  { path: 'my-warnings', label: 'My warnings', icon: '⚠️', badge: 'mywarnings' },
  { path: 'my-profile', label: 'My profile', icon: '👤' },
];
const rerender = () => window.dispatchEvent(new Event('rerender'));
const me = () => S.employee;
let ticker;

// ---------------------------------------------------- HOME (clock in / out)
async function home(el) {
  clearInterval(ticker);
  const e = me(), t = today();
  const [att, leaves, adjs, anns, reqs] = await Promise.all([
    S.db.select('attendance', { employee_id: e.id, work_date: { gte: monthRange(currentMonth()).from } }, { order: 'clock_in' }),
    S.db.select('leave_requests', { employee_id: e.id }), S.db.select('leave_adjustments', { employee_id: e.id }),
    S.db.select('announcements', {}, { order: 'created_at', desc: true }), S.db.select('requests', { employee_id: e.id, unread_employee: true }),
  ]);
  const open = att.filter((a) => !a.clock_out && Date.now() - new Date(a.clock_in) < 16 * 3600e3).pop();
  const todayRecs = att.filter((a) => a.work_date === t);
  const doneMs = todayRecs.reduce((s, a) => s + workedMs(a), 0);
  const bal = leaveBalance(e, leaves, adjs, t, S.policy);
  const g = monthGrid(e, currentMonth(), att, leaves);
  const visibleAnns = anns.filter((a) => !a.account_id || a.account_id === e.account_id).sort((a, b) => b.pinned - a.pinned);
  const inactive = e.status !== 'active';

  el.innerHTML = `<div class="page-head"><div><h1>Hello, ${esc(e.full_name.split(' ')[0])} 👋</h1><p class="muted">${[e.job_title, e.account_id ? accName(e.account_id) : ''].filter(Boolean).map(esc).join(' · ')}</p></div></div>
  ${reqs.length ? `<a class="alert info" href="#/my-requests">✉️ You have ${reqs.length} new repl${reqs.length === 1 ? 'y' : 'ies'} from HR.</a>` : ''}
  <div class="grid2">
    <div class="card clock-card ${open ? 'is-in' : ''}">
      <div class="clock-now" id="clockNow"></div><div class="muted">${WEEKDAYS[new Date().getDay()]} ${fmtDate(t)} · Shift ${String(e.shift_start || '').slice(0, 5)}–${String(e.shift_end || '').slice(0, 5)}</div>
      <div class="clock-status">${open ? `<span class="live">● Signed in since ${fmtTime(open.clock_in)}</span>` : todayRecs.length ? 'You signed out for today.' : 'You have not signed in yet today.'}</div>
      <div class="clock-worked">Worked today: <b id="worked">${hours(doneMs + (open ? Date.now() - new Date(open.clock_in) : 0))}</b> h</div>
      ${inactive ? '<div class="alert err">Your profile is inactive.</div>' : `<button class="btn huge ${open ? 'danger' : 'go'}" id="clockBtn">${open ? 'Sign out' : 'Sign in'}</button>`}
      ${todayRecs.length ? `<div class="today-recs">${todayRecs.map((a) => `<span>${fmtTime(a.clock_in)} → ${a.clock_out ? fmtTime(a.clock_out) : '…'}</span>`).join('')}</div>` : ''}
    </div>
    <div class="card"><div class="card-head"><h3>My annual leave</h3><a class="small" href="#/my-leave">Request leave →</a></div>${balanceCard(bal, e)}</div>
  </div>
  <div class="grid2">
    <div class="card"><div class="card-head"><h3>This month — ${fmtMonth(currentMonth())}</h3><a class="small" href="#/my-attendance">Details →</a></div>
      <div class="stats"><div><b>${g.present}</b><span>Days present</span></div><div><b>${hours(g.ms)}</b><span>Hours</span></div><div><b>${g.late}</b><span>Late</span></div><div><b>${g.absent}</b><span>Absent</span></div></div></div>
    <div class="card"><h3>Announcements</h3>${visibleAnns.length ? visibleAnns.slice(0, 5).map((a) => `<div class="ann-mini">${a.pinned ? '📌 ' : ''}<b>${esc(a.title)}</b><p>${esc(a.body || '').replace(/\n/g, '<br>')}</p><small class="muted">${fmtDT(a.created_at)}</small></div>`).join('') : empty('No announcements.', '📣')}</div>
  </div>`;

  const tick = () => {
    const c = $('#clockNow', el);
    if (c) c.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: S.policy.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
    const w = $('#worked', el); if (w && open) w.textContent = hours(doneMs + Date.now() - new Date(open.clock_in));
  };
  let attached = false;
  tick();
  ticker = setInterval(() => {
    if (document.body.contains(el)) attached = true; else if (attached) { clearInterval(ticker); return; }
    tick();
  }, 1000);
  $('#clockBtn', el)?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget; btn.disabled = true;
    try {
      if (open) {
        if (!(await confirmBox('Sign out now? This records the end of your work day.', { ok: 'Sign out', danger: true }))) { btn.disabled = false; return; }
        await S.db.rpc('clock_out', { p_note: null }); toast('Signed out. Have a great evening! 👋');
      } else { await S.db.rpc('clock_in', { p_note: null }); toast('Signed in. Have a productive day! 💪'); }
      rerender();
    } catch (x) { errToast(x); btn.disabled = false; }
  });
}

// ---------------------------------------------------- ATTENDANCE
async function myAttendance(el, parts, q) {
  const e = me(), ym = q.month || currentMonth();
  const { from, to } = monthRange(ym);
  const [att, leaves] = await Promise.all([S.db.select('attendance', { employee_id: e.id, work_date: { gte: from, lte: to } }, { order: 'clock_in' }), S.db.select('leave_requests', { employee_id: e.id, status: 'approved' })]);
  const g = monthGrid(e, ym, att, leaves);
  el.innerHTML = `<div class="page-head"><div><h1>My attendance</h1><p class="muted">Your sign-in / sign-out records. Ask HR if something needs correcting.</p></div><input type="month" id="m" value="${ym}"></div>
  <div class="card"><div class="stats"><div><b>${g.present}</b><span>Days present</span></div><div><b>${hours(g.ms)}</b><span>Hours worked</span></div><div><b>${g.late}</b><span>Late arrivals</span></div><div><b>${g.absent}</b><span>Absent days</span></div><div><b>${g.leave}</b><span>Leave days</span></div></div>
  ${legend()}${attendanceDaysTable(e, g)}</div>`;
  $('#m', el).onchange = (ev) => (location.hash = '#/my-attendance?month=' + ev.target.value);
}

// ---------------------------------------------------- LEAVE
async function myLeave(el) {
  const e = me(), t = today();
  const [leaves, adjs] = await Promise.all([S.db.select('leave_requests', { employee_id: e.id }, { order: 'start_date', desc: true }), S.db.select('leave_adjustments', { employee_id: e.id })]);
  const bal = leaveBalance(e, leaves, adjs, t, S.policy);
  el.innerHTML = `<div class="page-head"><div><h1>My leave</h1></div></div>
  <div class="grid2">
    <div class="card"><h3>Balance</h3>${balanceCard(bal, e)}</div>
    <form class="card" id="lf"><h3>Request leave</h3><div class="form-grid">
      ${field('Type', 'leave_type', 'annual', { type: 'select', options: Object.entries(LEAVE_TYPES) })}<span></span>
      ${field('From', 'start_date', '', { type: 'date', required: true })}${field('To', 'end_date', '', { type: 'date', required: true })}
      ${field('Reason', 'reason', '', { full: true })}${field('Attachment (e.g. medical report)', 'file', '', { type: 'file', full: true })}</div>
      <div id="chk" class="small muted">Choose dates to see how many days will be used.</div>
      <div class="form-actions"><button class="btn" type="submit">Send request</button></div></form>
  </div>
  <div class="card"><h3>My requests</h3>${leaveRows(leaves, { actions: (l) => (l.status === 'pending' ? `<button class="btn sm ghost" data-cancel="${l.id}">Cancel</button>` : '') })}</div>`;
  bindFileLinks(el);
  const f = $('#lf', el);
  const check = () => {
    const req = { leave_type: f.leave_type.value, start_date: f.start_date.value, end_date: f.end_date.value || f.start_date.value };
    if (!req.start_date) return null;
    const r = validateLeave({ emp: e, req, leaves, adjustments: adjs, policy: S.policy, today: t });
    $('#chk', el).innerHTML = `<p><b>${r.days}</b> working day(s)${DEDUCTING.includes(req.leave_type) ? ' from your annual balance' : ''}.</p>${r.errors.length ? `<div class="alert err">${r.errors.map(esc).join('<br>')}</div>` : ''}${r.warnings.length ? `<div class="alert warn">${r.warnings.map(esc).join('<br>')}</div>` : ''}`;
    return r;
  };
  ['leave_type', 'start_date', 'end_date'].forEach((n) => f[n].addEventListener('change', () => { if (n === 'start_date' && (!f.end_date.value || f.end_date.value < f.start_date.value)) f.end_date.value = f.start_date.value; check(); }));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (!f.reportValidity()) return;
    const r = check(); if (r?.errors.length) return;
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      const up = await uploadFor(e.id, f.file.files[0]);
      await S.db.insert('leave_requests', { employee_id: e.id, leave_type: f.leave_type.value, start_date: f.start_date.value, end_date: f.end_date.value, days: r.days, reason: f.reason.value || null, attachment_path: up.path || null, attachment_name: up.name || null, created_by: S.profile.id });
      toast('Leave request sent to HR'); rerender();
    } catch (x) { errToast(x); btn.disabled = false; }
  });
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cancel]'); if (!b) return;
    if (await confirmBox('Cancel this leave request?')) { try { await S.db.rpc('cancel_leave', { p_id: b.dataset.cancel }); toast('Request cancelled'); rerender(); } catch (x) { errToast(x); } }
  });
}

// ---------------------------------------------------- DOCUMENTS
async function myDocuments(el) {
  const e = me();
  const docs = (await S.db.select('documents', { employee_id: e.id, visible_to_employee: true })).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  el.innerHTML = `<div class="page-head"><div><h1>My documents</h1><p class="muted">Your contract and HR documents. You can also send documents to HR here.</p></div><button class="btn" id="up">+ Send a document to HR</button></div>
  <div class="card">${docTable(docs)}</div>`;
  bindFileLinks(el);
  $('#up', el).onclick = () => modal({
    title: 'Send a document to HR', submit: 'Upload',
    body: `<div class="form-grid">${field('File', 'file', '', { type: 'file', required: true, full: true })}${field('What is it?', 'title', '', { required: true, full: true, placeholder: 'e.g. Updated national ID' })}${field('Category', 'category', 'Other', { type: 'select', options: DOC_CATEGORIES.map((c) => [c, c]) })}</div>`,
    onSubmit: async (v) => {
      const up = await uploadFor(e.id, v.file);
      await S.db.insert('documents', { employee_id: e.id, title: v.title, category: v.category, file_path: up.path, file_name: up.name, mime_type: up.type, size_bytes: up.size, uploaded_by_name: actor(), uploaded_by_role: 'employee', visible_to_employee: true });
      toast('Document sent to HR'); rerender();
    },
  });
}

// ---------------------------------------------------- MESSAGES
async function myRequests(el, parts) {
  if (parts[0]) return renderThread(el, parts[0], { backHref: '#/my-requests' });
  const list = await S.db.select('requests', { employee_id: me().id }, { order: 'last_message_at', desc: true });
  el.innerHTML = `<div class="page-head"><div><h1>Messages to HR</h1><p class="muted">Send requests, questions or documents to HR — no email needed.</p></div><button class="btn" id="nw">+ New message</button></div>
  <div class="card">${requestList(list, (r) => '#/my-requests/' + r.id)}</div>`;
  $('#nw', el).onclick = () => modal({
    title: 'New message to HR', submit: 'Send',
    body: `<div class="form-grid">${field('Topic', 'category', 'General', { type: 'select', options: REQUEST_CATEGORIES.map((c) => [c, c]) })}${field('Subject', 'subject', '', { required: true })}
      ${field('Message', 'body', '', { type: 'textarea', required: true, full: true })}${field('Attachment (optional)', 'file', '', { type: 'file', full: true })}</div>`,
    onSubmit: async (v) => {
      const r = await S.db.insert('requests', { employee_id: me().id, subject: v.subject, category: v.category });
      const up = await uploadFor(me().id, v.file);
      await S.db.insert('request_messages', { request_id: r.id, body: v.body, sender_id: S.profile.id, sender_name: actor(), sender_role: 'employee', attachment_path: up.path || null, attachment_name: up.name || null });
      toast('Sent to HR'); location.hash = '#/my-requests/' + r.id;
    },
  });
}

// ---------------------------------------------------- WARNINGS
async function myWarnings(el) {
  const ws = (await S.db.select('warnings', { employee_id: me().id })).sort((a, b) => (a.warning_date < b.warning_date ? 1 : -1));
  el.innerHTML = `<div class="page-head"><div><h1>My warnings</h1></div></div>
  <div class="card">${ws.length ? `<div class="list">${ws.map((w) => `<div class="list-item warn-item"><div class="grow"><div>${badge(w.level)} <b>${esc(w.reason)}</b> <span class="muted small">· ${fmtDate(w.warning_date)}</span></div>
    ${w.details ? `<p class="muted">${esc(w.details)}</p>` : ''}${Number(w.deduction_days) ? `<p class="small">Salary deduction: <b>${w.deduction_days} day(s)</b></p>` : ''}
    ${w.attachment_path ? `<a href="#" class="small" data-file="${esc(w.attachment_path)}" data-name="${esc(w.attachment_name)}">📎 ${esc(w.attachment_name)}</a>` : ''}</div>
    ${w.acknowledged_at ? `<span class="muted small">✅ Acknowledged ${fmtDate(w.acknowledged_at)}</span>` : `<button class="btn sm" data-ack="${w.id}">I have read this</button>`}</div>`).join('')}</div>` : empty('You have no warnings. Keep up the great work! 🌟', '✅')}
  <p class="muted small">If you disagree with a warning, send a message to HR from “Messages to HR”.</p></div>`;
  bindFileLinks(el);
  el.addEventListener('click', async (ev) => { const b = ev.target.closest('[data-ack]'); if (!b) return; try { await S.db.rpc('acknowledge_warning', { p_id: b.dataset.ack }); rerender(); } catch (x) { errToast(x); } });
}

// ---------------------------------------------------- PROFILE
async function myProfile(el) {
  const e = await S.db.get('employees', me().id); S.employee = e;
  const salary = await S.db.select('salary_history', { employee_id: e.id }, { order: 'effective_date', desc: true });
  const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v || '<span class="muted">—</span>'}</b></div>`;
  el.innerHTML = `<div class="page-head"><div><h1>My profile</h1><p class="muted">If anything is wrong, send a message to HR.</p></div><button class="btn ghost" id="pw">Change password</button></div>
  <div class="grid2">
    <div class="card"><h3>Job</h3>${kv('Employee code', esc(e.employee_code))}${kv('Job title', esc(e.job_title))}${kv('Account', esc(accName(e.account_id)))}${kv('Manager', esc(e.direct_manager))}${kv('First working day', fmtDate(e.hire_date))}${kv('Time with PeakHire', tenure(e.hire_date, today()))}${kv('Contract', esc(e.contract_type))}${kv('Contract ends', e.contract_end_date ? fmtDate(e.contract_end_date) : '')}${kv('Shift', `${String(e.shift_start || '').slice(0, 5)} – ${String(e.shift_end || '').slice(0, 5)}`)}${kv('Days off', (e.weekend_days || []).map((d) => WEEKDAYS[d]).join(', '))}</div>
    <div class="card"><h3>Pay</h3>${kv('Monthly salary', money(e.salary, e.currency))}${kv('Bank', esc(e.bank_name))}${kv('Account / IBAN', esc(e.bank_account))}
      ${salary.length > 1 ? `<h4>Salary history</h4>${salary.map((s) => kv(fmtDate(s.effective_date), money(s.amount, s.currency))).join('')}` : ''}</div>
    <div class="card"><h3>Personal</h3>${kv('Email', esc(e.email))}${kv('National ID', esc(e.national_id))}${kv('Date of birth', e.date_of_birth ? fmtDate(e.date_of_birth) : '')}</div>
    <form class="card" id="cf"><h3>Contact details <small class="muted">(you can update these)</small></h3><div class="form-grid">
      ${field('Phone', 'p_phone', e.phone || '')}${field('Address', 'p_address', e.address || '')}
      ${field('Emergency contact name', 'p_ec_name', e.emergency_contact_name || '')}${field('Relation', 'p_ec_relation', e.emergency_contact_relation || '')}${field('Emergency contact phone', 'p_ec_phone', e.emergency_contact_phone || '')}</div>
      <div class="form-actions"><button class="btn">Save contact details</button></div></form>
  </div>`;
  $('#cf', el).addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target;
    try { await S.db.rpc('update_my_contact', Object.fromEntries(['p_phone', 'p_address', 'p_ec_name', 'p_ec_relation', 'p_ec_phone'].map((k) => [k, f[k].value.trim() || null]))); toast('Contact details saved'); rerender(); } catch (x) { errToast(x); }
  });
  $('#pw', el).onclick = () => modal({
    title: 'Change password', submit: 'Change password',
    body: `<div class="form-grid">${field('New password', 'a', '', { type: 'password', required: true, attrs: 'minlength="8" autocomplete="new-password"', full: true })}${field('Repeat new password', 'b', '', { type: 'password', required: true, attrs: 'minlength="8" autocomplete="new-password"', full: true })}</div>`,
    onSubmit: async (v) => { if (v.a !== v.b) throw new Error('Passwords do not match.'); if (v.a.length < 8) throw new Error('Use at least 8 characters.'); await S.db.auth.changePassword(v.a); toast('Password changed'); },
  });
}

export const EMP_ROUTES = { home, 'my-attendance': myAttendance, 'my-leave': myLeave, 'my-documents': myDocuments, 'my-requests': myRequests, 'my-warnings': myWarnings, 'my-profile': myProfile };
