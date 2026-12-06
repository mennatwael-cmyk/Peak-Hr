// App bootstrap: config -> backend -> login -> layout -> router.
import { S, isHR, isAdmin, loadAccounts } from './state.js';
import { esc, $, $$, toast, errToast, avatar, badge } from './ui.js';
import { DEFAULT_POLICY } from './leave.js';
import { HR_ROUTES, HR_NAV } from './hr.js';
import { EMP_ROUTES, EMP_NAV } from './emp.js';

const cfg = window.PEAKHIRE_CONFIG || {};
S.cfg = cfg;

async function boot() {
  try {
    if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) S.db = await (await import('./db-supabase.js')).createSupabaseDb(cfg);
    else S.db = (await import('./db-demo.js')).createDemoDb();
  } catch (e) {
    document.body.innerHTML = `<div class="fatal"><h2>Could not start</h2><p>${esc(e.message)}</p><p>Check your internet connection and <code>js/config.js</code>.</p></div>`;
    return;
  }
  const uid = await S.db.auth.userId();
  if (uid) await enter(uid); else showLogin();
}

function showLogin(msg) {
  document.body.className = 'is-login';
  $('#root').innerHTML = `<div class="login">
    <form class="login-card" id="loginForm">
      <div class="brand big"><span class="logo-mark">▲</span><div><b>${esc(cfg.COMPANY_NAME || 'PeakHire')}</b><small>HR Portal</small></div></div>
      <h2>Sign in</h2><p class="muted">Use the email and password HR gave you.</p>
      ${msg ? `<div class="alert err">${esc(msg)}</div>` : ''}
      <label class="fld"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>
      <label class="fld"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <div class="alert err" id="loginErr" hidden></div>
      <button class="btn block" type="submit">Sign in</button>
      <p class="muted small center">Forgot your password? Ask HR to reset it.</p>
      ${S.db.mode === 'demo' ? `<div class="demo-box"><b>Demo mode</b> — data is saved only in this browser.<br>
        <button type="button" class="link" data-demo="admin@peakhire.demo|admin123">Admin</button> ·
        <button type="button" class="link" data-demo="hr@peakhire.demo|hr123456">HR officer</button> ·
        <button type="button" class="link" data-demo="sara@peakhire.demo|employee123">Employee (Sara)</button> ·
        <button type="button" class="link" data-demo="youssef@peakhire.demo|employee123">New employee (Youssef)</button></div>` : ''}
    </form></div>`;
  const f = $('#loginForm');
  $$('[data-demo]').forEach((b) => b.addEventListener('click', () => { const [e, p] = b.dataset.demo.split('|'); f.email.value = e; f.password.value = p; f.requestSubmit(); }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', f); btn.disabled = true; $('#loginErr').hidden = true;
    try { await S.db.auth.signIn(f.email.value, f.password.value); await enter(await S.db.auth.userId()); }
    catch (x) { $('#loginErr').textContent = x.message; $('#loginErr').hidden = false; btn.disabled = false; }
  });
}

async function enter(uid) {
  try {
    const prof = (await S.db.select('profiles', { id: uid }))[0];
    if (!prof) { await S.db.auth.signOut(); return showLogin('This login has no HR profile yet. Ask an admin to finish setting it up.'); }
    if (!prof.active) { await S.db.auth.signOut(); return showLogin('This login has been deactivated. Please contact HR.'); }
    S.profile = prof;
    const pol = (await S.db.select('settings', { key: 'policy' }))[0];
    S.policy = { ...DEFAULT_POLICY, ...(pol?.value || {}) };
    S.employee = prof.employee_id ? await S.db.get('employees', prof.employee_id) : null;
    await loadAccounts();
    S.view = isHR() ? (localStorage.getItem('phrm-view') === 'emp' && S.employee ? 'emp' : 'hr') : 'emp';
    if (!isHR() && !S.employee) { await S.db.auth.signOut(); return showLogin('Your login is not linked to an employee profile. Please contact HR.'); }
    layout();
    if (!location.hash || location.hash === '#/') location.hash = S.view === 'hr' ? '#/dashboard' : '#/home';
    route();
  } catch (e) { errToast(e); showLogin(e.message); }
}

function layout() {
  document.body.className = '';
  const nav = S.view === 'hr' ? HR_NAV.filter((n) => !n.admin || isAdmin()) : EMP_NAV;
  $('#root').innerHTML = `<div class="shell">
    <aside class="side" id="side">
      <div class="brand"><span class="logo-mark">▲</span><div><b>${esc(cfg.COMPANY_NAME || 'PeakHire')}</b><small>${S.view === 'hr' ? 'HR Management' : 'Employee Portal'}</small></div></div>
      <nav>${nav.map((n) => (n.section ? `<div class="nav-sec">${esc(n.section)}</div>` : `<a href="#/${n.path}" data-nav="${n.path}"><span class="ni">${n.icon}</span>${esc(n.label)}<span class="nbadge" data-badge="${n.badge || ''}" hidden></span></a>`)).join('')}</nav>
      <div class="side-foot">
        ${isHR() && S.employee ? `<button class="btn ghost sm block" id="switchView">${S.view === 'hr' ? '↔ My employee portal' : '↔ Back to HR system'}</button>` : ''}
        <div class="me">${avatar(S.profile.full_name)}<div><b>${esc(S.profile.full_name || S.profile.email)}</b><small>${badge(S.profile.role)}</small></div></div>
        <button class="btn ghost sm block" id="logout">Sign out</button>
      </div>
    </aside>
    <div class="side-back" id="sideBack"></div>
    <main class="main">
      <div class="topbar"><button class="hamb" id="hamb" aria-label="Menu">☰</button><span class="top-title">${esc(cfg.COMPANY_NAME || 'PeakHire')}</span>${S.db.mode === 'demo' ? '<span class="demo-pill" title="Data is stored only in this browser">DEMO MODE <button class="link" id="resetDemo">reset</button></span>' : ''}</div>
      <div id="view" class="view"></div>
    </main></div>`;
  $('#logout').onclick = async () => { await S.db.auth.signOut(); location.hash = ''; S.profile = null; showLogin(); };
  $('#switchView')?.addEventListener('click', () => { S.view = S.view === 'hr' ? 'emp' : 'hr'; localStorage.setItem('phrm-view', S.view); layout(); location.hash = S.view === 'hr' ? '#/dashboard' : '#/home'; route(); });
  $('#resetDemo')?.addEventListener('click', async () => { if (confirm('Reset all demo data?')) { S.db.reset(); location.hash = ''; location.reload(); } });
  const toggle = (open) => document.body.classList.toggle('nav-open', open);
  $('#hamb').onclick = () => toggle(true); $('#sideBack').onclick = () => toggle(false);
  updateBadges();
}

async function updateBadges() {
  try {
    const counts = {};
    if (S.view === 'hr') {
      counts.leaves = (await S.db.select('leave_requests', { status: 'pending' })).length;
      counts.requests = (await S.db.select('requests', { unread_hr: true })).length;
    } else {
      counts.myrequests = (await S.db.select('requests', { employee_id: S.employee.id, unread_employee: true })).length;
      counts.mywarnings = (await S.db.select('warnings', { employee_id: S.employee.id, acknowledged_at: null })).length;
    }
    $$('[data-badge]').forEach((b) => { const n = counts[b.dataset.badge]; b.hidden = !n; b.textContent = n || ''; });
  } catch { /* non-critical */ }
}
window.addEventListener('badges', updateBadges);

let routing = 0;
async function route() {
  if (!S.profile) return;
  const token = ++routing;
  const [pathPart, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  const routes = S.view === 'hr' ? HR_ROUTES : EMP_ROUTES;
  const handler = routes[parts[0]] || routes[S.view === 'hr' ? 'dashboard' : 'home'];
  document.body.classList.remove('nav-open');
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === parts[0]));
  const el = $('#view');
  el.innerHTML = '<div class="loading"><span class="spin"></span> Loading…</div>';
  try {
    const box = document.createElement('div');
    await handler(box, parts.slice(1), query);
    if (token !== routing) return;
    el.replaceChildren(...box.childNodes.length ? [box] : []);
    window.scrollTo(0, 0);
  } catch (e) {
    if (token !== routing) return;
    el.innerHTML = `<div class="alert err">Something went wrong: ${esc(e.message)}</div>`; console.error(e);
  }
  updateBadges();
}
window.addEventListener('hashchange', route);
window.addEventListener('rerender', route);

boot();
