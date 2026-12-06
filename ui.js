// Small UI toolkit: escaping, formatting, modals, toasts, forms, CSV export.
import { S } from './state.js';
import { timeIn } from './leave.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (s) => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d} ${MONTHS[+m - 1]} ${y}`; };
export const fmtMonth = (ym) => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1]} ${y}`; };
export const fmtTime = (iso) => (iso ? timeIn(S.policy.timezone, iso) : '—');
export const fmtDT = (iso) => {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: S.policy.timezone, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
};
export const money = (n, cur = 'EGP') => (n === null || n === undefined || n === '' ? '—' : `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur || ''}`);
export const hours = (ms) => (ms / 3600e3).toFixed(1);
export const fileSize = (b) => (!b ? '' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
export const initials = (name = '') => name.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="--h:${[...(name || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)}">${esc(initials(name))}</span>`;

const BADGE = { active: 'green', inactive: 'gray', approved: 'green', pending: 'amber', rejected: 'red', cancelled: 'gray', open: 'blue', closed: 'gray', Verbal: 'amber', Written: 'orange', Final: 'red', admin: 'purple', hr: 'blue', employee: 'gray' };
export const badge = (text, kind) => `<span class="badge ${kind || BADGE[text] || 'gray'}">${esc(text)}</span>`;

export function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 6000 : 3200);
}
export const errToast = (e) => { console.error(e); toast(e?.message || String(e), 'err'); };

/** Opens a modal. body is HTML (put form fields inside). onSubmit(values, form) may return a promise; throw to keep open. */
export function modal({ title, body, submit = 'Save', onSubmit, wide = false, danger = false, cancel = 'Cancel' }) {
  const root = document.createElement('div');
  root.className = 'modal-back';
  root.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" novalidate>
    <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="modal-body">${body}</div>
    <div class="modal-err" hidden></div>
    <div class="modal-foot">${cancel ? `<button type="button" class="btn ghost" data-close>${esc(cancel)}</button>` : ''}${onSubmit ? `<button class="btn ${danger ? 'danger' : ''}" type="submit">${esc(submit)}</button>` : ''}</div>
  </form>`;
  document.body.appendChild(root);
  const form = $('form', root), err = $('.modal-err', root);
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', close));
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = $('button[type=submit]', form); btn.disabled = true; err.hidden = true;
    try { await onSubmit?.(formValues(form), form); close(); } catch (x) { err.textContent = x?.message || String(x); err.hidden = false; console.error(x); } finally { btn.disabled = false; }
  });
  setTimeout(() => $('input:not([type=hidden]),select,textarea', form)?.focus(), 30);
  return { root, form, close };
}
export const confirmBox = (msg, { title = 'Please confirm', ok = 'Yes, continue', danger = true } = {}) =>
  new Promise((res) => { const m = modal({ title, body: `<p>${esc(msg)}</p>`, submit: ok, danger, onSubmit: () => res(true) }); $$('[data-close]', m.root).forEach((b) => b.addEventListener('click', () => res(false))); });

export function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') { if ('group' in el.dataset) { (out[el.name] ||= []); if (el.checked) out[el.name].push(Number(el.value)); } else out[el.name] = el.checked; continue; }
    if (el.type === 'file') { out[el.name] = el.files[0] || null; continue; }
    if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; continue; }
    let v = el.value.trim?.() ?? el.value;
    if (v === '') v = null;
    else if (el.type === 'number') v = Number(v);
    out[el.name] = v;
  }
  return out;
}

/** Form field builder. */
export function field(label, name, value = '', opt = {}) {
  const { type = 'text', required, options, full, placeholder = '', hint, attrs = '' } = opt;
  const req = required ? 'required' : '';
  let input;
  if (type === 'select') input = `<select name="${name}" ${req} ${attrs}>${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  else if (type === 'textarea') input = `<textarea name="${name}" ${req} placeholder="${esc(placeholder)}" ${attrs}>${esc(value)}</textarea>`;
  else if (type === 'checkbox') return `<label class="check ${full ? 'full' : ''}"><input type="checkbox" name="${name}" ${value ? 'checked' : ''} ${attrs}> ${esc(label)}</label>`;
  else input = `<input type="${type}" name="${name}" value="${esc(value)}" ${req} placeholder="${esc(placeholder)}" ${attrs}>`;
  return `<label class="fld ${full ? 'full' : ''}"><span>${esc(label)}${required ? ' <i>*</i>' : ''}</span>${input}${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
}

export function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function openFile(path, name) {
  try {
    const url = await S.db.fileUrl(path, name);
    if (url.startsWith('data:')) { const a = document.createElement('a'); a.href = url; a.download = name || 'file'; a.click(); }
    else window.open(url, '_blank', 'noopener');
  } catch (e) { errToast(e); }
}
export const safeName = (n) => (n || 'file').replace(/[^\w.\-]+/g, '_').slice(-80);
export const uploadPath = (empId, file) => `${empId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName(file.name)}`;
export const genPassword = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; let p = ''; const r = crypto.getRandomValues(new Uint32Array(10)); for (const x of r) p += c[x % c.length]; return p.slice(0, 4) + '-' + p.slice(4, 10); };
export const empty = (msg, icon = '📭') => `<div class="empty"><div>${icon}</div><p>${esc(msg)}</p></div>`;
export const loading = () => '<div class="loading"><span class="spin"></span> Loading…</div>';
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
