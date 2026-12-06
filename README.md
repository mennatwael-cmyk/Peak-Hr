# PeakHire HR Portal

HR management system for PeakHire: an **HR side** (admins + HR officers) and an **employee portal**, connected to the same database.

**To go live, follow [SETUP.md](SETUP.md).** Until then it runs in demo mode — open `index.html` via GitHub Pages (or any web host) and use the demo buttons on the sign-in page.

## HR side
- **Dashboard** — active/inactive headcount, who is signed in now, pending leave, unread messages, employees per account, alerts (probation/contract ending, leave eligibility at 6 months / 1 year, expiring documents, forgotten sign-outs, birthdays).
- **Employees** — search by name / code / email / phone; filter by account, status, hire-date range; per-account counts; export to CSV.
- **Employee profile** — personal, job, contract & pay, bank, social insurance, emergency contact, shift & days off; tabs for documents (with expiry dates and "HR only" option), leave balance & history, attendance, warnings, salary history, private HR notes, portal login.
- **New employee → login created automatically** (temporary password + ready-to-send message).
- **Leave** — approve / reject / record; balance adjustments; per-employee exception to the monthly limit.
- **Attendance** — live "today" board and an automatic **monthly sheet** per account (download CSV for Excel/payroll), plus HR corrections.
- **Employee messages** — employees send requests/documents through the portal instead of email; HR replies in a thread.
- **Announcements**, **HR users & admins**, **Policy settings**.

## Employee portal
Sign in / sign out button, leave balance and requests, attendance history, documents (download contract, upload documents to HR), warnings (acknowledge), messages to HR, profile + change password.

## Leave rules (editable in Policy settings)
- No annual leave before **6 months** of service; then **15 days** for the first service year.
- From **1 year** of service: **21 days** per service year (leave years run from the hiring anniversary).
- Max **2 days of annual leave per calendar month**, unless HR gives that employee an exception.
- Enforced both on screen and inside the database.

## Files
| Path | Purpose |
|---|---|
| `index.html`, `css/`, `js/` | the web app (no build step) |
| `js/config.js` | where you paste your Supabase URL + anon key |
| `supabase/schema.sql` | database tables, security rules, leave rules |
| `supabase/functions/admin-users/index.ts` | secure function that creates / resets / blocks logins |
