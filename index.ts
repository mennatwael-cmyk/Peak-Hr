// PeakHire HRM — "admin-users" Edge Function
// Creates logins for new employees / HR staff, resets passwords and (de)activates logins.
// Runs on Supabase with the service-role key, which never reaches the browser.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Who is calling?
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "Please sign in again." }, 401);
    const { data: me } = await admin.from("profiles").select("role, active").eq("id", user.id).single();
    if (!me || !me.active || !["admin", "hr"].includes(me.role)) return json({ error: "Only HR can manage logins." }, 403);

    const body = await req.json();
    const targetRole = async (id: string) =>
      (await admin.from("profiles").select("role").eq("id", id).single()).data?.role;

    switch (body.action) {
      case "create_user": {
        const { email, password, role = "employee", full_name, employee_id } = body;
        if (!["admin", "hr", "employee"].includes(role)) return json({ error: "Invalid role." }, 400);
        if (role !== "employee" && me.role !== "admin") return json({ error: "Only admins can create HR / admin logins." }, 403);
        if (!email || !password || String(password).length < 8) return json({ error: "Email and a password of at least 8 characters are required." }, 400);
        const { data, error } = await admin.auth.admin.createUser({
          email: String(email).trim().toLowerCase(), password, email_confirm: true, user_metadata: { full_name },
        });
        if (error) return json({ error: error.message }, 400);
        const uid = data.user.id;
        const { error: pe } = await admin.from("profiles").insert({ id: uid, role, full_name, email, employee_id: employee_id || null });
        if (pe) { await admin.auth.admin.deleteUser(uid); return json({ error: pe.message }, 400); }
        if (employee_id) await admin.from("employees").update({ user_id: uid }).eq("id", employee_id);
        return json({ user_id: uid });
      }
      case "reset_password": {
        const { user_id, password } = body;
        if (!password || String(password).length < 8) return json({ error: "Password must be at least 8 characters." }, 400);
        if ((await targetRole(user_id)) !== "employee" && me.role !== "admin") return json({ error: "Only admins can reset HR passwords." }, 403);
        const { error } = await admin.auth.admin.updateUserById(user_id, { password });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      case "set_active": {
        const { user_id, active } = body;
        if (user_id === user.id) return json({ error: "You cannot deactivate yourself." }, 400);
        if ((await targetRole(user_id)) !== "employee" && me.role !== "admin") return json({ error: "Only admins can change HR logins." }, 403);
        const { error } = await admin.auth.admin.updateUserById(user_id, { ban_duration: active ? "none" : "876000h" });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ active: !!active }).eq("id", user_id);
        return json({ ok: true });
      }
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
