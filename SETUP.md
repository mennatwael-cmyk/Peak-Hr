# PeakHire HR Portal — going live (about 30 minutes, no coding)

The portal has two parts:

| Part | What it is | Where it lives | Cost |
|---|---|---|---|
| **Website** (the screens) | the files in this folder | **GitHub Pages**, same as your website | Free |
| **Database + logins + files** | employee data, contracts, attendance | **Supabase** (a secure hosted database) | Free to start |

Until you finish step 6, the portal runs in **demo mode**: sample data, saved only in your browser.

---

## 1. Create the Supabase project
1. Go to **supabase.com** → *Start your project* → sign up (GitHub or email).
2. *New project* → name `peakhire-hr` → choose a **strong database password** (save it somewhere safe) → Region: **Central EU (Frankfurt)** (closest to Egypt and the Gulf) → *Create*.
3. Wait ~2 minutes until the project is ready.

## 2. Create the database tables
1. Left menu → **SQL Editor** → *New query*.
2. Open `supabase/schema.sql` from this folder, copy **everything**, paste it, and click **Run**.
3. You should see "Success. No rows returned". (It is safe to run again later.)

## 3. Lock sign-ups (only HR creates accounts)
Left menu → **Authentication** → **Sign In / Providers** (may be called *Providers*) → turn **OFF** "Allow new users to sign up" → Save.
Employees can then only get an account when HR creates one.

## 4. Add the "create logins" function
1. Left menu → **Edge Functions** → *Deploy a new function* → **Via Editor**.
2. Name it exactly: `admin-users`
3. Delete the sample code, paste everything from `supabase/functions/admin-users/index.ts`, click **Deploy**.

## 5. Create your own admin login
1. **Authentication** → **Users** → *Add user* → *Create new user* → your email + a strong password → tick **Auto Confirm User** → Create.
2. **SQL Editor** → new query → paste this (change the name and email) → Run:
   ```sql
   insert into public.profiles (id, role, full_name, email)
   select id, 'admin', 'Mennat', email from auth.users
   where email = 'YOUR-EMAIL@peakhirecompany.com';
   ```

## 6. Connect the screens to the database
1. Supabase → **Project Settings** → **API Keys** (or *Data API*). Copy:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - the **anon / publishable** key (NOT the `service_role` / secret one)
2. Open `js/config.js` and paste them:
   ```js
   SUPABASE_URL: 'https://abcd1234.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi....',
   ```
   The anon key is designed to be public — the database rules decide who sees what. **Never** paste the service_role key anywhere in these files.

## 7. Put it online with GitHub Pages
1. On GitHub → *New repository* → name `peakhire-hr` → Create.
2. *Add file* → *Upload files* → drag in **everything inside this folder** (index.html, css, js, supabase, …) → Commit.
3. Repository **Settings** → **Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
4. After a minute your portal is at `https://YOUR-GITHUB-NAME.github.io/peakhire-hr/`.

### Optional: use `hr.peakhirecompany.com`
1. Namecheap → Domain List → *Manage* peakhirecompany.com → **Advanced DNS** → *Add new record*:
   **CNAME Record** · Host `hr` · Value `YOUR-GITHUB-NAME.github.io.` · TTL Automatic → ✓
2. GitHub repo → Settings → Pages → Custom domain: `hr.peakhirecompany.com` → Save → tick **Enforce HTTPS** when it becomes available (can take up to an hour).

## 8. First steps inside the portal
1. Sign in with your admin login.
2. **Accounts / Clients** → add each client account.
3. **HR users & admins** → create logins for your HR team (role *HR officer*).
4. **Employees** → *New employee* for each agent. A login is created automatically; copy the message with their email + temporary password and send it on WhatsApp.
5. **Policy settings** → check the leave rules (6 months → 15 days, 1 year → 21 days, max 2 per month).

---

## Good to know
- **Free plan limits:** Supabase free projects *pause after 7 days with no activity* (daily sign-ins keep it awake), include 500 MB database + 1 GB files, and have **no downloadable backups**. Once real employee data is in, upgrading to Supabase **Pro (~$25/month)** gives daily backups and no pausing — recommended.
- **Forgotten passwords:** HR resets them from the employee's profile → *Login* tab.
- **Leaving employees:** set Status = *Inactive* in their profile. Their login is blocked immediately; their records stay for history.
- **Attendance times** use Egypt time (changeable in Policy settings). Sign-in time is taken from the server clock, so employees can't fake it by changing their phone's time.
- **Updating the portal later:** replace the changed files in the GitHub repository; data in Supabase is not affected. If a new version includes an updated `schema.sql`, run it again in the SQL Editor.
