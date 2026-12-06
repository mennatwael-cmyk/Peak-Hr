// Real backend: Supabase (Postgres + Auth + Storage). Security is enforced by the database (RLS).
const BUCKET = 'hr-files';

export async function createSupabaseDb(cfg) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const chk = ({ data, error }) => { if (error) throw new Error(friendly(error.message)); return data; };

  const applyWhere = (q, where = {}) => {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (v === null) q = q.is(k, null);
      else if (Array.isArray(v)) q = q.in(k, v);
      else if (typeof v === 'object') {
        if (v.gte !== undefined) q = q.gte(k, v.gte);
        if (v.lte !== undefined) q = q.lte(k, v.lte);
        if (v.neq !== undefined) q = q.neq(k, v.neq);
      } else q = q.eq(k, v);
    }
    return q;
  };

  return {
    mode: 'supabase',
    async select(table, where = {}, opts = {}) {
      const out = [], page = 1000;
      for (let from = 0; ; from += page) {
        let q = applyWhere(sb.from(table).select('*'), where);
        if (opts.order) q = q.order(opts.order, { ascending: !opts.desc });
        if (opts.limit) return chk(await q.limit(opts.limit));
        const rows = chk(await q.range(from, from + page - 1));
        out.push(...rows);
        if (rows.length < page) return out;
      }
    },
    async get(table, id) { return chk(await sb.from(table).select('*').eq('id', id).maybeSingle()); },
    async insert(table, row) { return chk(await sb.from(table).insert(row).select().single()); },
    async update(table, id, patch) { return chk(await sb.from(table).update(patch).eq('id', id).select().single()); },
    async remove(table, id) { chk(await sb.from(table).delete().eq('id', id)); },
    async rpc(name, args = {}) { return chk(await sb.rpc(name, args)); },
    async upload(path, file) { chk(await sb.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined })); return path; },
    async fileUrl(path, downloadName) {
      const d = chk(await sb.storage.from(BUCKET).createSignedUrl(path, 600, downloadName ? { download: downloadName } : undefined));
      return d.signedUrl;
    },
    async removeFile(path) { if (path) await sb.storage.from(BUCKET).remove([path]); },
    async saveSetting(key, value) { chk(await sb.from('settings').upsert({ key, value, updated_at: new Date().toISOString() })); },
    auth: {
      async signIn(email, password) { chk(await sb.auth.signInWithPassword({ email: email.trim(), password })); },
      async signOut() { await sb.auth.signOut(); },
      async userId() { const { data } = await sb.auth.getSession(); return data.session?.user?.id || null; },
      async changePassword(password) { chk(await sb.auth.updateUser({ password })); },
    },
    async admin(action, payload = {}) {
      const { data, error } = await sb.functions.invoke(cfg.ADMIN_FUNCTION || 'clever-responder', { body: { action, ...payload } });
      if (error) {
        let msg = error.message;
        try { const b = await error.context.json(); if (b?.error) msg = b.error; } catch { /* ignore */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
  };
}

function friendly(msg = '') {
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/row-level security/i.test(msg)) return 'You do not have permission to do that.';
  if (/banned/i.test(msg)) return 'This login has been deactivated. Please contact HR.';
  return msg;
}
