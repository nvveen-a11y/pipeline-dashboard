# Pipeline dashboard · Online Essentials

A small web dashboard for outbound calling: what to call next, today's numbers against your goals, the full lead pipeline, and a few insights. It reads the Supabase project that the browser scripts fill. It never changes the database schema.

- **Today**: KPIs (dials, conversations, mails sent, commission) with goal progress and a 4-week average per working day, the "call next" list, and recent activity.
- **Pipeline**: stage counts, a searchable and sortable lead table, and a lead panel with the full timeline and "Mark as won".
- **Insights**: funnel, outcomes per week, top "not interested" reasons, and calls per hour.
- **Settings**: goals, products and commission, and the brand for each batch.

Built with Vite, React, TypeScript, Supabase JS v2, React Router (hash URLs such as `/#/pipeline`) and Recharts. All dates use Europe/Amsterdam time.

---

## Run it on your computer

You need [Node.js 20](https://nodejs.org) or newer.

1. Copy `.env.example` to `.env.local` and fill in both values from **Supabase → Project Settings → API**:
   - `VITE_SUPABASE_URL`: the Project URL
   - `VITE_SUPABASE_ANON_KEY`: the **anon / public** key. Never use the service-role key.
2. Install and start:

   ```bash
   npm install
   npm run dev
   ```

3. Open the address it prints (usually http://localhost:5173) and sign in with your Supabase user. The app has no sign-up screen: users are created in **Supabase → Authentication → Users → Add user**.

Other commands: `npm run typecheck` (TypeScript only) and `npm run build` (type check, then production build into `dist/`).

---

## Put it online with GitHub Pages (step by step)

You only do this once. After that, every push to `main` updates the site automatically.

### 1. Create the repository

1. Sign in at [github.com](https://github.com) and click **New** (top left, or the **+** menu → *New repository*).
2. Give it a name, for example `pipeline-dashboard`.
3. Choose **Public**. Free GitHub Pages needs a public repository. That is fine: no secrets are in the code (the Supabase keys go into GitHub secrets, step 3, and the database is protected by row-level security).
4. Do **not** tick "Add a README". Click **Create repository**.

### 2. Push the project

In a terminal, inside this project folder (replace `<user>` and `<repo>`):

```bash
git init -b main
```

```bash
git add .
```

```bash
git commit -m "Pipeline dashboard"
```

```bash
git remote add origin https://github.com/<user>/<repo>.git
```

```bash
git push -u origin main
```

`.env.local` is in `.gitignore`, so your local keys are never uploaded.

### 3. Add the two secrets

In the repository on GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Add both:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | your Supabase Project URL |
| `VITE_SUPABASE_ANON_KEY` | your Supabase anon / public key |

### 4. Turn on Pages

**Settings → Pages → Build and deployment → Source**: choose **GitHub Actions**.

### 5. Run the deploy

Open the **Actions** tab. If the first run started before you added the secrets, open "Deploy to GitHub Pages" and click **Run workflow** (or push any change). Wait until it shows a **green check**.

### 6. Open the site

`https://<user>.github.io/<repo>/`

### 7. Tell Supabase about the address

In **Supabase → Authentication → URL Configuration**, set **Site URL** to `https://<user>.github.io/<repo>/` (and add it under Redirect URLs as well).

---

## How it is built

- `src/data/api.ts`: every Supabase query (and nothing else does queries). Every query runs as the signed-in user; row-level security limits rows to `owner = auth.uid()`, so the client never filters on `owner` and never sends it on insert.
- `src/data/types.ts`: TypeScript types for every table and view.
- `src/lib/time.ts`: Amsterdam calendar logic (weeks start Monday, working days Monday to Friday).
- `src/lib/metrics.ts`: totals, averages and goal status computed from `v_daily` / `v_deals_daily`.
- `src/lib/format.ts`: nl-NL formatting (`€ 1.234`, `12,5 %`, `ma 1 dec 14:00`).
- `.github/workflows/deploy.yml`: builds with `VITE_BASE=/<repo>/` and publishes `dist` to Pages.

### Behaviour worth knowing

- **Brand filter** (header) applies to every page and is remembered in the browser. **Period** applies to activity numbers, not to the pipeline's current state.
- **Goals**: Today uses the day goal, This week the week goal, This month and Last 30 days the month goal. "On target" is judged pro rata: on Wednesday you are on target for the week at 3/5 of the week goal. The bar turns amber when behind and red under 50 % of where you should be.
- **Averages** cover the four full weeks before this one, per working day, counted from your first day with data. They appear after 5 working days with data.
- **Call next** shows at most 15 leads: due follow-ups (amber "Due", red when overdue by more than 2 days), then new leads by score, then leads with fewer than 6 attempts, longest-untouched first.
- **Insights → funnel**: "Leads worked" is the sum of `v_daily.leads_worked`, so a lead worked on two days counts twice.
- **Calls per hour** counts `call_start` events; the line counts outcomes where someone answered (callbacks, not interested, sale, transfer).
- Long tables page by 50 rows; event queries fetch only the columns they need.
