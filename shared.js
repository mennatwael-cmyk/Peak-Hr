// Components shared between the HR and employee views.
import { S, isHR, today, actor } from './state.js';
import { esc, $, fmtDate, fmtDT, fmtTime, badge, hours, toast, errToast, openFile, uploadPath, empty, fileSize } from './ui.js';
import { timeIn, eachDay, dow, daysInMonth, DEDUCTING, LEAVE_TYPES, WEEKDAYS } from './leave.js';

// ---------- attendance ----------
export const workedMs = (a) => (a.clock_in && a.clock_out ? new Date(a.clock_out) - new Date(a.clock_in) : 0);
export function isLate(emp, a) {
  if (!emp.shift_start || !a.clock_in) return false;
  const [h, m] = String(emp.shift_start).split(':').map(Number);
  const [ih, im] = timeIn(S.policy.timezone, a.clock_in).split(':').map(Number);
  return ih * 60 + im > h * 60 + m + Number(S.policy.late_grace_minutes || 0);
}
export const monthRange = (ym) => ({ from: `${ym}-01`, to: `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}` });
export const currentMonth = () => today().slice(0, 7);
export const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); };

/** Build per-day status for one employee in a month. */
export function monthGrid(emp, ym, att, leaves) {
  const t = today();
  const { from, to } = monthRange(ym);
  const byDay = {};
  for (const a of att) if (a.employee_id === emp.id) (byDay[a.work_date] ||= []).push(a);
  const leaveDay = {};
  for (const l of leaves) if (l.employee_id === emp.id && l.status === 'approved') for (const d of eachDay(l.start_date > from ? l.start_date : from, l.end_date < to ? l.end_date : to)) leaveDay[d] = l.leave_type;
  const days = eachDay(from, to).map((d) => {
    const recs = byDay[d] || [];
    const ms = recs.reduce((s, a) => s + workedMs(a), 0);
    const late = recs.length ? isLate(emp, recs.slice().sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1))[0]) : false;
    const open = recs.some((a) => !a.clock_out);
    const weekend = (emp.weekend_days || [5, 6]).includes(dow(d));
    let code;
    if (recs.length) code = open ? (d === t ? 'IN' : 'NO-OUT') : 'P';
    else if (leaveDay[d]) code = { annual: 'AL', emergency: 'EL', sick: 'SL', unpaid: 'UL', other: 'OL' }[leaveDay[d]];
    else if (d < emp.hire_date || (emp.termination_date && d > emp.termination_date)) code = '';
    else if (weekend) code = 'W';
    else if (d >= t) code = '';
    else code = 'A';
    return { date: d, recs, ms, late, code, weekend };
  });
  const sum = (f) => days.filter(f).length;
  return {
    days,
    present: sum((x) => ['P', 'IN', 'NO-OUT'].includes(x.code)),
    absent: sum((x) => x.code === 'A'),
    leave: sum((x) => /L$/.test(x.code)),
    late: sum((x) => x.late),
    missingOut: sum((x) => x.code === 'NO-OUT'),
    ms: days.reduce((s, x) => s + x.ms, 0),
  };
}
export const CODE_LABEL = { P: 'Present', IN: 'Signed in now', 'NO-OUT': 'No sign-out', A: 'Absent', W: 'Weekend', AL: 'Annual leave', EL: 'Emergency leave', SL: 'Sick leave', UL: 'Unpaid leave', OL: 'Other leave' };

export function attendanceDaysTable(emp, grid, { editable = false } = {}) {
  const rows = grid.days.filter((d) => d.code).slice().reverse();
  if (!rows.length) return empty('No attendance in this month yet.', '🕘');
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Status</th><th>Sign in</th><th>Sign out</th><th>Hours</th><th>Note</th>${editable ? '<th></th>' : ''}</tr></thead><tbody>
  ${rows.map((d) => {
    const recs = d.recs.length ? d.recs : [null];
    return recs.map((a, i) => `<tr class="${d.code === 'A' ? 'row-bad' : d.code === 'W' ? 'row-muted' : ''}">
      <td>${i ? '' : `${WEEKDAYS[dow(d.date)]} ${fmtDate(d.date)}`}</td>
      <td>${i ? '' : codeChip(d.code)} ${a && i === 0 && d.late ? badge('Late', 'amber') : ''}</td>
      <td>${a ? fmtTime(a.clock_in) : ''}</td><td>${a ? (a.clock_out ? fmtTime(a.clock_out) : '<span class="muted">—</span>') : ''}</td>
      <td>${a && a.clock_out ? hours(workedMs(a)) : ''}</td><td class="muted">${esc(a?.note || '')}${a?.edited_by_name ? ` <small>(edited by ${esc(a.edited_by_name)})</small>` : ''}</td>
      ${editable ? `<td class="right">${a ? `<button class="btn sm ghost" data-edit-att="${a.id}">Edit</button>` : d.code === 'A' || d.code === 'W' ? `<button class="btn sm ghost" data-add-att="${d.date}">Add</button>` : ''}</td>` : ''}
    </tr>`).join('');
  }).join('')}</tbody></table></div>`;
}
export const codeChip = (c) => (c ? `<span class="code c-${c.replace(/[^A-Z]/g, '')}" title="${esc(CODE_LABEL[c] || '')}">${esc(c)}</span>` : '');

export function legend() {
  return `<div class="legend">${Object.entries(CODE_LABEL).map(([k, v]) => `<span>${codeChip(k)} ${esc(v)}</span>`).join('')}<span>${badge('Late', 'amber')} after shift start + ${S.policy.late_grace_minutes} min</span></div>`;
}

// ---------- leave ----------
export function balanceCard(bal, emp) {
  const pct = bal.entitled + bal.adjustments > 0 ? Math.max(0, Math.min(100, (bal.remaining / (bal.entitled + bal.adjustments)) * 100)) : 0;
  const t = today();
  const exc = emp.leave_cap_exception && (!emp.leave_cap_exception_until || emp.leave_cap_exception_until >= t);
  return `<div class="balance">
    <div class="ring" style="--p:${pct}"><div><b>${bal.remaining}</b><small>days left</small></div></div>
    <div class="balance-info">
      ${bal.entitled === 0
        ? `<p><b>Not eligible yet.</b> Annual leave starts after ${S.policy.first_months} months of service — from <b>${fmtDate(bal.eligibleFrom)}</b> (${S.policy.first_days} days).</p>`
        : `<p>Leave year <b>${fmtDate(bal.start)}</b> → <b>${fmtDate(bal.end)}</b></p>`}
      <div class="kv-row"><span>Entitlement</span><b>${bal.entitled}</b></div>
      ${bal.adjustments ? `<div class="kv-row"><span>HR adjustments</span><b>${bal.adjustments > 0 ? '+' : ''}${bal.adjustments}</b></div>` : ''}
      <div class="kv-row"><span>Taken</span><b>${bal.used}</b></div>
      <div class="kv-row"><span>Pending approval</span><b>${bal.pending}</b></div>
      <p class="muted small">Max ${S.policy.monthly_cap} annual-leave days per month${exc ? ` — <b class="ok-text">HR exception active${emp.leave_cap_exception_until ? ' until ' + fmtDate(emp.leave_cap_exception_until) : ''}</b>` : ''}.</p>
    </div></div>`;
}
export function leaveRows(list, { showEmp = false, empName = () => '', actions = () => '' } = {}) {
  if (!list.length) return empty('No leave requests.', '🌴');
  return `<div class="table-wrap"><table class="tbl"><thead><tr>${showEmp ? '<th>Employee</th>' : ''}<th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
  ${list.map((l) => `<tr>${showEmp ? `<td>${empName(l)}</td>` : ''}<td>${esc(LEAVE_TYPES[l.leave_type] || l.leave_type)}${DEDUCTING.includes(l.leave_type) ? '' : ' <small class="muted">(not from balance)</small>'}</td>
    <td>${fmtDate(l.start_date)}${l.end_date !== l.start_date ? ' → ' + fmtDate(l.end_date) : ''}</td><td>${l.days}</td>
    <td class="muted">${esc(l.reason || '')}${l.attachment_path ? ` <a href="#" data-file="${esc(l.attachment_path)}" data-name="${esc(l.attachment_name)}">📎</a>` : ''}${l.hr_note ? `<br><small>HR: ${esc(l.hr_note)}</small>` : ''}</td>
    <td>${badge(l.status)}${l.decided_by_name ? `<br><small class="muted">${esc(l.decided_by_name)}</small>` : ''}</td><td class="right nowrap">${actions(l)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

// ---------- files ----------
export function bindFileLinks(root) {
  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-file]');
    if (!a) return;
    e.preventDefault(); openFile(a.dataset.file, a.dataset.name);
  });
}
export async function uploadFor(empId, file) {
  if (!file) return {};
  if (file.size > 50e6) throw new Error('File is larger than 50 MB.');
  const path = await S.db.upload(uploadPath(empId, file), file);
  return { path, name: file.name, size: file.size, type: file.type };
}

// ---------- request threads (employee <-> HR messages) ----------
export const REQUEST_CATEGORIES = ['General', 'Document submission', 'Salary certificate', 'HR letter / experience letter', 'Payroll question', 'Complaint', 'Suggestion', 'Resignation', 'Other'];

export async function renderThread(el, reqId, { backHref, empName }) {
  const req = await S.db.get('requests', reqId);
  if (!req) { el.innerHTML = empty('Conversation not found.'); return; }
  const msgs = await S.db.select('request_messages', { request_id: reqId }, { order: 'created_at' });
  const unread = isHR() ? req.unread_hr : req.unread_employee;
  if (unread) S.db.rpc('mark_request_read', { p_id: reqId }).then(() => window.dispatchEvent(new Event('badges'))).catch(() => {});
  el.innerHTML = `<a class="back" href="${backHref}">← Back</a>
  <div class="page-head"><div><h1>${esc(req.subject)}</h1><p class="muted">${esc(req.category)} · ${empName ? esc(empName) + ' · ' : ''}started ${fmtDT(req.created_at)}</p></div>
   <div>${badge(req.status)} ${isHR() ? `<button class="btn ghost sm" id="toggleStatus">${req.status === 'open' ? 'Mark as closed' : 'Reopen'}</button>` : ''}</div></div>
  <div class="thread">${msgs.map((m) => `<div class="msg ${m.sender_role === 'employee' ? 'from-emp' : 'from-hr'} ${(isHR() ? m.sender_role !== 'employee' : m.sender_role === 'employee') ? 'mine' : ''}">
    <div class="msg-meta"><b>${esc(m.sender_name || '')}</b> ${m.sender_role !== 'employee' ? badge('HR', 'blue') : ''} · ${fmtDT(m.created_at)}</div>
    ${m.body ? `<div class="msg-body">${esc(m.body).replace(/\n/g, '<br>')}</div>` : ''}
    ${m.attachment_path ? `<a class="attach" href="#" data-file="${esc(m.attachment_path)}" data-name="${esc(m.attachment_name)}">📎 ${esc(m.attachment_name)}</a>` : ''}</div>`).join('') || empty('No messages yet.')}</div>
  <form class="card reply" id="replyForm">
    <textarea name="body" placeholder="Write a reply…" rows="3"></textarea>
    <div class="reply-foot"><label class="filebtn">📎 Attach file<input type="file" name="file" hidden></label><span class="muted small" id="fname"></span><button class="btn" type="submit">Send</button></div>
  </form>`;
  bindFileLinks(el);
  const form = $('#replyForm', el);
  form.file.addEventListener('change', () => { $('#fname', el).textContent = form.file.files[0]?.name || ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = form.body.value.trim(), file = form.file.files[0];
    if (!body && !file) return;
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try {
      const up = await uploadFor(req.employee_id, file);
      await S.db.insert('request_messages', { request_id: reqId, body, sender_id: S.profile.id, sender_name: actor(), sender_role: isHR() ? S.profile.role : 'employee', attachment_path: up.path || null, attachment_name: up.name || null });
      toast('Message sent');
      renderThread(el, reqId, { backHref, empName });
    } catch (x) { errToast(x); btn.disabled = false; }
  });
  $('#toggleStatus', el)?.addEventListener('click', async () => {
    try { await S.db.update('requests', reqId, { status: req.status === 'open' ? 'closed' : 'open' }); renderThread(el, reqId, { backHref, empName }); } catch (x) { errToast(x); }
  });
}

export function requestList(list, hrefFor, { empName } = {}) {
  if (!list.length) return empty('No messages yet.', '✉️');
  return `<div class="list">${list.map((r) => {
    const unread = isHR() ? r.unread_hr : r.unread_employee;
    return `<a class="list-item ${unread ? 'unread' : ''}" href="${hrefFor(r)}">
      <div class="grow"><div class="li-title">${unread ? '<span class="dot"></span>' : ''}${esc(r.subject)}</div>
      <div class="muted small">${empName ? esc(empName(r)) + ' · ' : ''}${esc(r.category)} · last activity ${fmtDT(r.last_message_at || r.created_at)}</div></div>${badge(r.status)}</a>`;
  }).join('')}</div>`;
}

export function docTable(docs, { canDelete = false } = {}) {
  if (!docs.length) return empty('No documents uploaded yet.', '📂');
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>Document</th><th>Category</th><th>Uploaded</th><th>Expiry</th>${isHR() ? '<th>Visible to employee</th>' : ''}<th></th></tr></thead><tbody>
  ${docs.map((d) => `<tr><td><a href="#" data-file="${esc(d.file_path)}" data-name="${esc(d.file_name)}">📄 ${esc(d.title)}</a><br><small class="muted">${esc(d.file_name || '')} ${fileSize(d.size_bytes)}</small></td>
    <td>${badge(d.category, 'blue')}</td><td>${fmtDate(d.created_at)}<br><small class="muted">by ${esc(d.uploaded_by_name || '')}${d.uploaded_by_role === 'employee' ? ' (employee)' : ''}</small></td>
    <td>${d.expiry_date ? (d.expiry_date < today() ? badge('Expired ' + fmtDate(d.expiry_date), 'red') : fmtDate(d.expiry_date)) : '—'}</td>
    ${isHR() ? `<td>${d.visible_to_employee ? 'Yes' : badge('HR only', 'gray')}</td>` : ''}
    <td class="right nowrap"><button class="btn sm ghost" data-file="${esc(d.file_path)}" data-name="${esc(d.file_name)}">Open</button>${canDelete ? ` <button class="btn sm ghost danger-text" data-del-doc="${d.id}">Delete</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div>`;
}
export const DOC_CATEGORIES = ['Contract', 'National ID', 'CV / Resume', 'Certificate', 'Criminal record', 'Medical', 'Military status', 'Bank details', 'Photo', 'Payslip', 'HR letter', 'Other'];
