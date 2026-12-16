# Tahseel — setup guide


## Using it straight away (no setup)
Open `index.html`, or your GitHub Pages link, and the **sign-in page** appears right away:
- **Try a demo account**: pick a role (Administrator, Credit Manager, AR Accountant, Collection Officer or Read-only Viewer) to fill in its email, with the password `demo1234`, then log in.
- **Create an account → Register your company**: works too, and gives a company code that colleagues can join with. Without the shared database (steps 1–4 below), accounts and data are saved **in that browser only**.

For accounts and data shared between people on different devices, connect Supabase using the steps below.
Tahseel is an accounts receivable and credit management web app. It comes in English and Arabic (right-to-left), uses Jordanian dinar (3 decimals) with 16% sales tax by default, and supports shared data with real logins through Supabase.

**What's in this folder**

| File | What it is |
|---|---|
| `index.html` | The whole app: one file you upload to your web host |
| `schema.sql` | Creates the database tables, roles and security rules in Supabase |
| `supabase/functions/api/index.ts` | The REST API that companies' ERP systems connect to (step 10) |
| `API.md` | API guide for the ERP team: endpoints, fields and examples |
| `supabase/config.toml` | Only for CLI deploys: turns off Supabase's JWT check for the `api` function |
| `supabase/functions/send-email/index.ts` | Sends reminders, invoices and statements for real through Resend (step 9) |
| `supabase/functions/ai-assistant/index.ts` | Optional: connects the assistant to an AI model with your own API key |
| `samples/customers.csv`, `samples/opening-invoices.csv` | Example import files |

**Sample company:** Al-Waha Distribution Co. (شركة الواحة للتوزيع), a fictional Jordanian distributor of soft drinks, snacks, coffee and household goods, with ten fictional customers in Amman, Zarqa, Irbid, Aqaba, Salt and Madaba. Names show in Arabic when the app is in Arabic.

**Try it first (no setup):** open `index.html` in your browser and choose **Try demo mode**. Demo mode saves data only in that browser and lets you switch between five demo roles from the profile button.

---

## Set it up for your team (about 20 minutes)

Supabase screen names change from time to time, so a label may differ slightly from what's written here.

### 1. Create a Supabase project
1. Sign up at supabase.com and click **New project**.
2. Choose a name, a strong database password and the region closest to you. Wait until the project is ready.

### 2. Create the database
> **Already set up an older version?** This version adds companies and API keys, which changes the tables. Use a new Supabase project, or delete the old `records` and `profiles` tables first (Table Editor), then run the new `schema.sql`.

1. In the project, open **SQL Editor** → **New query**.
2. Open `schema.sql` from this folder, copy everything, paste it in and click **Run**. You should see "Success".

### 3. Copy your two connection values
Open **Project Settings** → **API** (or **API Keys**) and copy:
- the **Project URL** (looks like `https://abcd1234.supabase.co`)
- the **publishable** key (older projects call it the **anon public** key)

These two values are safe to put in the web page. Never use the **secret** / **service_role** key in the page.

### 4. Put them in the app
1. Open `index.html` in a text editor (Notepad, TextEdit in plain-text mode, or VS Code).
2. Near the top, find this line:
   ```
   window.CR_CONFIG={url:"",key:""};
   ```
3. Paste your values between the quotes:
   ```
   window.CR_CONFIG={url:"https://abcd1234.supabase.co",key:"sb_publishable_..."};
   ```
4. Save the file.

### 5. Put the app online (Netlify Drop)
1. Put `index.html` alone in a folder.
2. Go to Netlify, sign up, and open **Netlify Drop** (Sites → "Deploy manually").
3. Drag the folder onto the page. Netlify gives you a web address such as `https://your-name.netlify.app`. You can rename it, or connect your own domain, in the site settings.

To update the app later, drag the new folder onto the same site's **Deploys** page.

### 6. Tell Supabase your web address
In Supabase → **Authentication** → **URL Configuration**:
- set **Site URL** to your Netlify address
- add the same address under **Redirect URLs**

This makes confirmation and password-reset emails link back to your app.

Optional: under **Authentication** → **Sign In / Providers** → **Email**, you can turn off **Confirm email** if you don't want new users to confirm their address. Leaving it on is safer.

### 7. Register your company
Open your web address, choose **Use it for your company**, and create your account. On the next screen, choose **Register a new company** and type its name. You become that company's **Administrator**. Then pick **Load the sample company** (to explore) or **Start with an empty company**.

Several companies can use the same website. Each one registers separately and only ever sees its own customers, invoices, users and API keys; the database enforces this.

### 8. Invite your team
In **Settings → Users & roles** you'll see your **company code** (for example `ALWAHA-4821`). Send colleagues the web address and the code. Each person creates an account, chooses **Join your company**, enters the code, and waits as **Pending**. Then pick each person's role and click **Save**. **New code** replaces the code if it leaks; people who already joined are not affected.

| Role | Can do |
|---|---|
| Administrator | Everything: settings, roles, approving allowance adjustments and over-policy limits, reset/restore |
| Credit Manager | Credit assessment, limits, blocking, policy, approving limit requests, write-offs and returns |
| AR Accountant | Customers, invoices, payments, journal, allowance preparation, write-off requests, returns, discounts |
| Collection Officer | Customer communication, payment promises, limit requests |
| Read-only Viewer | See everything, change nothing |

Whoever submits a request (credit limit, write-off, return, allowance entry) cannot approve it.

### 9. Send emails for real (Resend)
Until you do this, Tahseel uses **demo sending**: the **Send email** button works everywhere, but messages aren't delivered to a real inbox. Each one is logged and clearly marked "demo sending — simulated". When you're ready to send for real, follow the steps below, then tick **Real sending** in Settings → Integrations → Email delivery. Demo sending switches off automatically once real sending is on.

The app can send reminders, invoices and statements itself. Emails are logged as sent only after Resend confirms them.
1. Sign up at resend.com and create an **API key** (sending access is enough).
2. In Supabase, open **Edge Functions**, create a function named exactly `send-email`, paste the code from `supabase/functions/send-email/index.ts` and deploy. (CLI: `supabase functions deploy send-email`.)
3. In **Edge Functions → Secrets**, add `RESEND_API_KEY` with your key.
4. In the app, go to **Settings → Integrations → Email delivery**. Tick **Send through the deployed send-email function** and click **Send test email**.

**For a class demo:** until you verify your own domain, Resend only delivers to the email address of your Resend account, and the sample customers' addresses are fake. So in the same card, set **Test mode** to your own Resend account email. Every email then goes to you, and you can show it arriving in your inbox. To email real customers, verify a domain in Resend, add the secret `EMAIL_FROM` (for example `Al-Waha AR <ar@yourdomain.com>`), and clear Test mode.

Once it's on, **Send email** appears in every message window (Collections, invoices, statements). "Open in email app" and "I sent it — log it" still work as a fallback.

### 10. Optional: connect a company's ERP (API)
This step is optional. Without it, each company uses Tahseel on its own: it registers, invites its employees and enters its data in the app.

A company that wants Tahseel to work as part of its ERP or accounting software can switch on the ERP connection. Data then moves both ways: the ERP sends customers, invoices and payments in, and reads balances, aging, credit limits, risk and write-offs back out.
1. In Supabase, open **Edge Functions** and create a function named exactly `api`. Paste the code from `supabase/functions/api/index.ts`.
2. **Turn off "Enforce JWT verification"** for this function. ERP systems call it with Tahseel API keys, not Supabase logins. With the CLI: `supabase functions deploy api --no-verify-jwt`.
3. The function uses the project's service role key, which Supabase normally provides automatically. If a request returns an authentication error, add a secret named `SERVICE_ROLE_KEY` with your project's secret (service role) key.
4. In the app, an Administrator opens **Settings → Integrations → ERP connection**, ticks **Connect Tahseel to our ERP**, then clicks **Create API key** and copies it. The key is shown only once. While the connection is off, the API refuses every request (403).
5. Give the key and the API base address shown on that card to the ERP team. `API.md` explains every endpoint, with examples.

There is no separate inbox. What the ERP sends goes straight into the normal sections:
- **New customers** appear in **Customers**, marked "From ERP". A customer that already exists (same ERP id, email or name) is linked instead of duplicated. If the requested credit limit is above the policy maximum, the customer starts at 0 and a credit-limit request waits for approval.
- **Invoices** appear in **Invoices** as drafts marked "From ERP". They go through the usual "Review & issue" step, including credit-limit checks, and show in "Tasks requiring approval".
- **Payments** wait at the top of **Payments** (and in "Tasks requiring approval") until an accountant clicks **Review & post** and checks the journal entry.

Nothing that changes the books is posted without review. Items that can't be used (for example an unknown customer) are rejected with a reason that the ERP can read. The **ERP connection** card in Settings → Integrations shows the last sync time, counts and recent rejections. Balances the ERP reads back are refreshed every time someone saves in the app.

In demo mode, tick the box and click **Simulate data from a sample ERP** to demonstrate the flow without a real ERP.

---

## Starting with your real data
In **Settings → Data & import**:
1. **Import customers (CSV):** download the template, fill it in (Excel → Save as CSV UTF-8) and import. Credit limits are in dinars, e.g. `25000`. The `name_ar` and `contact_ar` columns are optional Arabic names.
2. **Import opening invoices (CSV):** unpaid invoices that already exist on the day you start. They post **Dr Accounts Receivable / Cr Opening Balance Equity**, not sales, because they aren't new sales. Dates can be `DD/MM/YYYY` or `YYYY-MM-DD`.

Use **Download backup** regularly. **Restore** and **Reset** are Administrator-only and keep the audit log.

---

## Optional: connect a real AI model to the assistant
The built-in assistant works without any setup: it answers the common AR questions from your data and shows its calculations. For free-form answers:
1. Get an API key at console.anthropic.com (usage is billed by Anthropic).
2. In Supabase, open **Edge Functions** and create a function named exactly `ai-assistant`. Paste the code from `supabase/functions/ai-assistant/index.ts` and deploy. With the Supabase CLI, run `supabase functions deploy ai-assistant` instead.
3. In **Edge Functions → Secrets**, add `ANTHROPIC_API_KEY` with your key. You can also add `AI_MODEL` to choose a model; the default is `claude-sonnet-5-5`.
4. In the app: **Settings → Integrations → AI service**, tick **Use the deployed AI function** and click **Test connection**.

If the function fails, the app falls back to the built-in analysis automatically.

---

## Good to know
- **Money** is stored in thousandths of a dinar (fils), so 3-decimal amounts are exact. Changing the currency in Settings relabels amounts; it does not convert them.
- **Email:** with step 9 done, the app sends through Resend and logs a message only after Resend accepts it. Without it, messages open in each user's email app or can be copied. "Delivered" and "Viewed" statuses would also need Resend webhooks, which aren't included.
- **PDF:** "PDF / Print" opens your browser's print window. Choose **Save as PDF** as the printer.
- **Two people editing the same record at the same moment:** the last save wins for that record. Everything else updates live on other screens.
- **Supabase plan:** check Supabase's current plan limits. Free projects can be paused after a period of inactivity.
- **Security:** the database enforces the roles (row-level security). Viewers can't write, only Administrators change settings and roles, and the audit log can't be edited or deleted.
