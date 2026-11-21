# Nail POS: Multi-Salon Setup Guide

How to run one core POS for many salons, where every salon gets core updates
but keeps its own tweaks.

**Contents**
1. How it works
2. One-time setup: turn this repo into the core
3. Setting up a new salon
4. Day-to-day: making changes and updating salons
5. Keeping salon tweaks safe
6. Troubleshooting

---

## 1. How it works

```
Nail-Core-POS      ← build features and fixes here
   │                 (its own Vercel + Supabase = your test site)
   ├── salon-a     ← core + Salon A's tweaks   → Salon A's Vercel + Supabase
   ├── salon-b     ← core + Salon B's tweaks   → Salon B's Vercel + Supabase
   └── …
```

- **Core** is the main version of the POS. Every improvement meant for all
  salons is made here first and tested on the core's test site.
- **Each salon** has:
  - **its own GitHub repo:** a linked copy of core plus that salon's tweaks;
  - **its own Supabase project:** its own database, so salons never see each other's data;
  - **its own Vercel project:** its own website and booking link.
- **Updates:** every day, each salon repo checks core for changes. If there are
  any, it opens a **"Core update" pull request**. Git combines core's changes with
  the salon's tweaks. **Nothing goes live until you click Merge.**
- **Tweaks are kept:** git merges changes line by line. A core change and a salon
  tweak in different places are combined automatically. Only when both changed
  the *same lines* does git stop and ask you (a "conflict").
- **Data is never touched by updates:** clients, slips and payroll live in each
  salon's Supabase. Git only handles code.

---

## 2. One-time setup: turn this repo into the core

1. **Commit** these files in this repo:
   - `.github/workflows/core-update.yml` (the daily update job)
   - `NEW_SALON.md` (this guide)
   - `CUSTOM.md` (the salon tweak list template)
2. **Rename the repo on GitHub:** repo → Settings → General → Repository name →
   `Nail-Core-POS`. GitHub redirects the old address, and the Vercel connection
   follows the rename.
3. **Point your computer at the new name:**
   ```bash
   git remote set-url origin https://github.com/shingkuorugit/Nail-Core-POS.git
   ```
4. **Keep the repo private.**
5. **Keep this repo's Vercel and Supabase as your test site.** Try every change
   there before any salon gets it.
6. **Security, once:**
   - Supabase → Project Settings → API: **generate a new service role key**
     (the old one is in git history), then update `SUPABASE_SERVICE_ROLE_KEY` in Vercel.
   - Supabase → Authentication → Sign In / Providers: turn **off** "Allow new users to sign up".
7. **Optional cleanup:** the folders `Nail Pos/`, `Nail gallery POS/` and
   `Nail-Gallery-POS/` inside this repo are leftover experiments, not part of
   the app, and can be deleted.

> The daily update job lives in core but does nothing there. It only switches
> on in salon repos (step 3.4).

---

## 3. Setting up a new salon

Example salon name: **salon-b**. Replace it with the real name each time.

### 3.1 GitHub: create the salon repo

1. On GitHub, create a **new empty private repo** called `salon-b`. No README and
   no .gitignore, so it starts completely empty.
2. On your computer, open a terminal in the folder where you keep repos (**not**
   inside another repo) and run:
   ```bash
   git clone https://github.com/shingkuorugit/Nail-Core-POS.git salon-b
   cd salon-b
   git remote rename origin core
   git remote add origin https://github.com/shingkuorugit/salon-b.git
   git push -u origin main
   ```
   The salon repo now has two links: `origin` (its own repo) and `core` (for updates).

### 3.2 Supabase: the salon's database

1. Create a **new Supabase project**. Region: Canada (Central) if available. Save
   the database password somewhere safe.
2. **SQL editor → New query:** open `supabase/setup.sql` from the salon repo,
   copy **the whole file**, paste it and click **Run**. It builds the entire
   database in one go. A result row named `pol` at the end means it worked.
   Don't use `schema.sql`; it's outdated.
3. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up".
4. **Authentication → Users → Add user:** create the owner's login with email and
   password, and tick **auto confirm**.
5. **SQL editor:** make that login the owner (use the real name and email):
   ```sql
   insert into user_profiles (id, role, name)
   select id, 'owner', 'Owner Name' from auth.users where email = 'owner@email.com'
   on conflict (id) do update set role = 'owner';
   ```
6. **Project Settings → API:** copy the **Project URL**, the **anon key** and the
   **service role key** for the next step.

> Supabase's free plan allows only 2 active projects, and free projects pause
> after a week without use. Real salons should be on a paid plan.

### 3.3 Vercel: the salon's website

1. Vercel → **Add New → Project** → import `salon-b` from GitHub. Build settings
   come from `vercel.json` automatically.
2. Add **Environment Variables**:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service role key (**secret**: never put it in code or git) |
   | `RESEND_API_KEY` | optional — enables staff notification emails. Generate a **new, separate** sending-scoped API key in the shared Resend account for this salon (don't reuse another salon's key) — same account/domain, isolated per salon. |
   | `EMAIL_FROM_ADDRESS` | optional, required alongside `RESEND_API_KEY` — the one shared verified sending address (e.g. `bookings@mail.yourplatform.com`), same for every salon. |

3. **Deploy.** Open the site, log in as the owner, and set up the salon:
   - Admin → Settings: salon name, tax rate, card fee and cash discount, loyalty, notification emails
   - Admin → Services, Nail Techs, Shifts
   - Admin → Appointment Settings: booking rules, then turn on online booking when ready
   - Staff & logins: create logins for staff
4. Optional: add the salon's own domain in Vercel → Settings → Domains.

### 3.4 Turn on automatic core updates

In the **salon repo** on GitHub:

1. **Settings → Secrets and variables → Actions → Variables tab → New variable:**
   - Name: `CORE_REPO`
   - Value: `shingkuorugit/Nail-Core-POS`
2. **Same page → Secrets tab → New secret** (needed because core is private):
   - Name: `CORE_TOKEN`
   - Value: a **fine-grained personal access token**. Create it at GitHub →
     your profile → Settings → Developer settings → Personal access tokens →
     Fine-grained tokens:
     - Repository access: **only `Nail-Core-POS`**
     - Permissions: **Contents → Read-only**
     - Set an expiry date and note it; when it expires, make a new one and update
       the secret in each salon.
   - One token can be used for every salon.
3. **Settings → Actions → General → Workflow permissions:** tick **"Allow GitHub
   Actions to create and approve pull requests"**, then Save.
4. **Actions tab → "Core update" → Run workflow** to test it. A freshly set-up
   salon should report "Already up to date with core."

### 3.5 Start the salon's tweak list

Replace `CUSTOM.md` in the salon repo with that salon's tweaks as you make them
(see section 5). Commit and push.

### New-salon checklist

- [ ] Empty private GitHub repo created
- [ ] Core cloned into it, `core` and `origin` remotes set, pushed
- [ ] Supabase project created and database set up
- [ ] Sign-ups turned off
- [ ] Owner login created and set to `owner`
- [ ] Vercel project with the 3 required environment variables, deployed
- [ ] (optional) `RESEND_API_KEY` (own key per salon) + `EMAIL_FROM_ADDRESS` set, notification emails added in Admin → Settings
- [ ] Salon settings, services, techs and shifts entered
- [ ] `CORE_REPO` variable, `CORE_TOKEN` secret, Actions allowed to create PRs
- [ ] "Core update" test run done
- [ ] `CUSTOM.md` started

---

## 4. Day-to-day: making changes and updating salons

### A change for every salon

1. Make the change in **core** and test it on the core test site.
   If the change includes a new migration, run it in the core's Supabase, then
   rebuild the new-salon setup file: `node supabase/build-setup.mjs`.
2. Commit and push core.
3. Within a day, every salon repo gets a **"Core update" pull request** showing:
   - ✅ or ❌ the build check (❌ = don't merge, something broke);
   - the list of changes;
   - **⚠️ new migrations**: run these in **that salon's Supabase SQL editor before merging**;
   - that salon's `CUSTOM.md`, as a reminder of what to spot-check.
4. Run any listed migrations, then **Merge**. Vercel deploys the salon.
5. Open the salon's site and spot-check its tweaks.

To update straight away instead of waiting a day: salon repo → Actions → "Core
update" → **Run workflow**.

### A change for one salon only

1. Make it in **that salon's repo**, not in core.
2. Add it to that salon's `CUSTOM.md`.
3. Commit and push. Only that salon redeploys.

### Updating a salon by hand (alternative to the pull request)

```bash
cd salon-b
git pull core main      # merges core in; fix any conflicts, keeping the salon's tweaks
git push                # Vercel redeploys
```

---

## 5. Keeping salon tweaks safe

### Habits that prevent problems

- **Build anything generally useful in core**, not in one salon.
- **Prefer a setting over a code change.** The loyalty on/off switch is the model:
  if Salon B wants something Salon A doesn't, add a switch in core so both run the
  same code.
- **Put salon-only code in new files** (a new page or component) rather than
  editing shared files. New files never conflict.
- **Number salon-only migrations 100 and up** (`100_salonb_memberships.sql`) so
  they never collide with core's (028, 029, …).
- **Record every tweak in `CUSTOM.md`**: files changed, new files, database
  changes, special settings.
- **Never use** `git push --force`, `git reset --hard`, or copy core files over a
  salon folder. These are the only ways tweaks get wiped silently.

### How a tweak can still be lost or broken

| Risk | What happens | Protection |
|---|---|---|
| A conflict is resolved by picking core's version | The salon's change in that spot is dropped | Read the conflict; keep the salon's lines (check `CUSTOM.md`) |
| Core deletes or rewrites a file the tweak is in | Git flags a conflict; accepting the deletion drops the tweak | Same: don't accept blindly |
| Core renames something the tweak relies on | It merges fine but the feature breaks | The build check catches most of these; spot-check after merging |
| A core migration resets database rules (like 027) | Custom database rules on those tables are wiped | List custom database changes in `CUSTOM.md`; re-apply after |

### Recovery

- **Bad update went live:** Vercel → salon project → Deployments → pick the
  previous deployment → **Promote to Production**. The old version is back
  instantly.
- **Lost a tweak:** every past version is in git history. Find the commit that
  had it (GitHub → the file → History) and restore the lines.
- **Database:** paid Supabase plans keep daily backups (Database → Backups).

---

## 6. Troubleshooting

| You see | Do this |
|---|---|
| Issue: **"Core update needs a hand merge"** | Core and the salon changed the same lines. On your computer: `cd salon-b`, then `git pull core main`. Open each file listed, keep the salon's tweak and core's change, remove the `<<<<<<<` `=======` `>>>>>>>` markers, then `git add .`, `git commit`, `git push`. |
| PR shows **❌ build check failed** | Don't merge. Open the Actions log for the error. Usually a salon tweak uses something core renamed; fix it on the `core-update` branch or in the salon repo. |
| Merged but forgot the migration | Run it in the salon's Supabase now. If the site errored meanwhile, it recovers once the migration is in. |
| "Core update" fails with *Repository not found* | `CORE_TOKEN` is missing, expired or lacks access to `Nail-Core-POS`. Make a new token and update the secret. |
| "Core update" fails creating the PR | Settings → Actions → General → tick "Allow GitHub Actions to create and approve pull requests". |
| Nothing happens at all | Check the `CORE_REPO` variable is set in the salon repo (core itself never runs the job). |
| Login hangs / site can't load data | The Supabase project may be **paused** (free plan, after a week idle). Supabase dashboard → Restore project. |
