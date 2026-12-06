import { DEFAULT_POLICY, todayIn } from './leave.js';

// Global app state shared by all pages.
export const S = {
  db: null,
  cfg: {},
  profile: null,   // { id, role, full_name, email, employee_id }
  employee: null,  // employee record linked to the login (if any)
  policy: { ...DEFAULT_POLICY },
  accounts: [],
  view: 'hr',      // 'hr' | 'emp'
};
export const isHR = () => ['admin', 'hr'].includes(S.profile?.role);
export const isAdmin = () => S.profile?.role === 'admin';
export const today = () => todayIn(S.policy.timezone);
export const accName = (id) => S.accounts.find((a) => a.id === id)?.name || '—';
export const actor = () => S.profile?.full_name || S.profile?.email || 'HR';
export async function loadAccounts() { S.accounts = await S.db.select('accounts', {}, { order: 'name' }); return S.accounts; }
