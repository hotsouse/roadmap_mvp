# RoadMap Abroad — functional MVP starter

A responsive React + TypeScript + Vite prototype for scholarship-first study-abroad planning.


## Current MVP setup

The public site works without Supabase. Two-field participant registration and guest feedback write to a private Google Sheets workbook through the Netlify Function and Google Apps Script. Participant access lives on the device. Email ownership is unverified. Account recovery, cross-device synchronization, community posting, and private document uploads are unavailable in this mode. University and Community remain previews in this checkout. The owner reads research analytics in the workbook.

1. **Create separate test and production workbooks.** In Google Drive, create an empty spreadsheet for staging. Keep general access **Restricted** and share only with authorized researchers. Copy the ID between `/d/` and `/edit` in its URL. Keep test records in this staging workbook.
2. **Install the Apps Script.** In the staging spreadsheet, open **Extensions → Apps Script**. Copy [apps-script/Code.gs](apps-script/Code.gs) into the editor and save. In **Project Settings → Script properties**, add `SPREADSHEET_ID` with the workbook ID and `PROXY_SECRET` with a strong random value, for example the output of `openssl rand -hex 32`. Run `setupRoadmapResearch` once and authorize the script as the spreadsheet owner. It creates **Users**, **Profiles**, **Activity**, **Searches**, **Feedback**, **Rewards**, and **Analytics**. It validates existing headers before using a tab.
3. **Deploy the endpoint.** Select **Deploy → New deployment → Web app**. Set **Execute as** to yourself and **Who has access** to **Anyone** so the Netlify backend can call the endpoint. The script requires the shared secret and exposes no read operations. This setting applies to the script endpoint. The spreadsheet itself stays restricted. If your Workspace admin blocks this option, use an authorized Workspace project which supports it. Copy the deployment URL ending in `/exec`. For script changes, update the deployment to a new version. [Google Apps Script web app documentation](https://developers.google.com/apps-script/guides/web)
4. **Configure staging Netlify.** Add `ROADMAP_APPS_SCRIPT_URL` (the `/exec` URL) and `ROADMAP_PROXY_SECRET` (the same Script property secret) to the preview context with **Functions** access. Use a staging site or Deploy Preview. The existing build command publishes `dist`, and the function is loaded from `netlify/functions/research.mjs`. For local end-to-end testing with that same staging workbook, expose the two variables to Netlify CLI and run `npx netlify-cli dev`. Plain `npm run dev` or `npm run preview` serves the interface but does not run the Netlify Function. [Netlify Functions setup](https://docs.netlify.com/build/functions/get-started/)
5. **Verify a real write in staging.** Open the preview in a fresh browser. Submit an anonymous survey with “Not tested yet” and no email. Confirm a `first_impression` record in **Feedback** and one eligibility record in **Rewards**. Start a scholarship search, submit a synthetic registration, confirm that the exact search resumes, and check **Users** and **Searches**. Use two and then three different product modules on separate staging sessions to check the testing categories. Verify that ordinary visitors cannot open the workbook or read the endpoint. Keep the results in staging.
6. **Refresh the metrics.** Run `refreshRoadmapAnalytics` manually, or add a time-driven Apps Script trigger for it every 10 minutes. The sheet separates first impressions from partial and extended testing, and excludes “Not tested yet” from the usability average. Survey completion rate is shown for tracked displays by registered participants. Anonymous manual opens are not sent before consent. Repeat the setup with a separate fresh production workbook after verifying staging.

Never put the proxy secret or private Google credentials in public `VITE_` variables. Anonymous optional reward email is stored in the private **Rewards** tab and is for future reward contact. Eligibility is recorded now. Premium activation and reward delivery require a future Premium service.

The sections below document the preserved Supabase production-track implementation. They are not needed for the current MVP.
## Archived production-track notes
- Responsive landing/dashboard and navigation in English, Қазақша, and Русский
- Student profile form with editable preferences
- Search and filters across the included demo records
- Transparent rule-based matching: recorded matches, mismatches, and missing/unverified fields
- Opportunity details with official starting-point links and verification labels
- Save/unsave opportunities in the current browser
- Generate and manage roadmap tasks, edit task names/statuses/dates, add/delete tasks
- Document-preparation checklist (does **not** upload files)
- Deterministic assistant fallback based only on the included records
- Required Supabase email/password registration with verified email and full name

## Important limitations (do not present as a fully production-connected app yet)
- Included opportunities are clearly labeled `Demo record`; they are not verified individual scholarships. Their URLs are official discovery portals, not proof that a particular scholarship is open.
- Academic profile, saved records, and tasks are stored in localStorage in demo mode. Document checkboxes are kept for the current app session. These records do not sync to Supabase.
- Supabase Auth supports account language sync. Academic profile and application data still need a cloud persistence layer.
- Private uploads, live source verification, email reminders, and live AI integration are outside this workspace.
- The current matching logic intentionally treats GPA and language-score equivalency as requiring confirmation; it does not invent eligibility scores or percent matches.

## Languages

English is the first-visit default. Use the globe in the top bar to switch between EN, KZ, and RU. The internal Kazakh locale code is `kk`. Changes take effect immediately and the browser remembers the selected language.

With Supabase Auth configured, the app saves the locale in the authenticated account's `user_metadata.locale`. A language change made while signed out is applied at the next sign-in. Otherwise, the account's saved language is restored. This setting requires no schema migration or policy change.

Translation catalogs live in `src/locales/`. Run `npm test` to check key parity, interpolation variables, and plural forms. Keep catalogue values used for matching and saved records stable across languages. The official provider links remain the source of requirements.

## Requirements
- Node.js 20+ recommended
- npm

## Run locally
```bash
npm install
npm run dev
```
Open the local URL printed by Vite.

## Production build
```bash
npm run build
npm run preview
```

## Enable Supabase authentication
1. Create a Supabase project.
2. In project settings, copy the Project URL and publishable key.
3. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The legacy public `VITE_SUPABASE_ANON_KEY` is also supported.
4. In Supabase Authentication, configure allowed redirect URLs and email confirmation to suit your demo.
5. Restart the Vite dev server.
6. Run `supabase/schema.sql` in the Supabase SQL Editor to create the database schema and RLS policies.

**Never** put a service-role key or private AI key into a `VITE_` environment variable.

## Add a first admin
After a user has registered, get their UUID from Supabase Authentication and run this in the SQL editor:
```sql
insert into public.admin_roles (user_id, role)
values ('REPLACE-WITH-AUTH-USER-UUID', 'admin');
```
After applying the research migration, the workspace shows Research Analytics for administrators.

## Add verified scholarship records
Before publishing, replace `src/data/opportunities.ts` demo entries with curated individual scholarship records:
- Verify each record from an official university, government, or scholarship-provider page.
- Record exact citizenship, degree, subject, GPA, language, funding and document requirements.
- Set a deadline only when the official source states it for the relevant intake.
- Record a `lastChecked` date and use `Verified` only after a real check.
- Keep missing details missing and label uncertain records `Needs verification`.
- Add a source URL for the exact program/scholarship, not only a general discovery portal, wherever possible.

## Recommended next implementation milestone
Move the user state from localStorage into Supabase queries, then add integration tests for user isolation, task CRUD, and matching behavior. Add secure private storage only after bucket policies are tested. Put any AI call behind a server-side function and ground answers in stored, cited official-source records.

## Early Access research setup

1. Use a staging Supabase project to verify the release. Apply `supabase/schema.sql` on a fresh project, then apply the files under `supabase/migrations/` in filename order. On an existing project, apply only the migrations that have not already been installed. Keep email confirmation enabled and set the allowed confirmation redirect URLs for your environment.
2. Set the two public `VITE_SUPABASE_*` variables and restart or rebuild. Guests can explore the full workspace and public listings. The first protected action opens a registration modal. A verified account is needed for these actions, and a study profile is needed for personalized matching. Earlier local demo records can be copied from the profile page. Workspace data stays on the device and is scoped by account.
3. Assign the `admin` role using the SQL above. Research Analytics then appears in the workspace. Verified registrations are counted separately from users who used a feature. Funnel rates use the previous stage as the denominator, and the average duration is across people who used at least one feature. Discovery and intention rates use survey completions as the denominator and count “Yes.” Improvement suggestions are grouped by exact trimmed text.
4. Use synthetic email addresses under a reserved domain in automated tests and keep those tests in staging. For any internal or demo account with a real email, an operator must set the Auth `app_metadata.research_test_account` or `app_metadata.demo_account` flag to `true`. The analytics query and export exclude flagged users, reserved email domains and assigned admins/editors.

## Private Google Sheets synchronization

Use a dedicated workbook owned by the researcher. Create tabs named `Users`, `Activity`, and `Feedback`, keep general access **Restricted**, and share the file only with the authorized owner and the worker service account as editor. Google Sheets permissions apply at file level. The `Users` tab holds names and emails, so keep the whole workbook restricted. Put formulas or analyst notes on separate tabs. The worker replaces the exported value ranges on each successful run. [Google Sheets UpdateCells reference](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#updatecellsrequest)

Enable the Google Sheets API and configure Google Application Default Credentials for the service account on a trusted backend. For a private key file, use `GOOGLE_APPLICATION_CREDENTIALS` and keep that file outside the workspace. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ROADMAP_RESEARCH_SHEETS_ID` on that backend. Run `npm run sync:research` manually against an empty staging workbook, then schedule it on the backend (for example, every five minutes). Never prefix these variables with `VITE_`. [Google Cloud service-account authentication](https://developers.google.com/identity/protocols/oauth2/service-account)

Supabase is authoritative. Each run sends a snapshot of opted-in real participants. Session and feedback tabs are linked by IDs and do not contain separate name or email fields. User-written feedback is copied as literal text. A database lease prevents overlapping exports, transient failures are retried, and rerunning replaces the ranges without appending duplicate rows. Withdrawing consent removes a participant from the current export on the next successful sync. The owner should account for any earlier workbook revisions or downstream copies in their data handling.

## Premium launch

Survey submission records feedback and a single 30-day reward transactionally. It works for any valid answer combination. The launch date is unset at installation. Set `roadmap_research.settings.premium_launch_at` only after the actual Premium product and its server-side access checks are ready. Once the launch time is reached, the profile shows an activation button. `redeem_early_access_reward` starts one 30-day activation and never extends it on repeat calls. The future Premium authorization path must check the account’s activation and expiry on the server before granting access.

## Account access for a public preview or Netlify staging build

The workspace includes an unauthenticated public preview even if the project is unconfigured. This checkout provides only `.env.example`. To enable real accounts:

1. In a staging Supabase project, enable the Email Auth provider and new user signups. Enable Confirm email. Verify that your staging email delivery can send to the test recipient. Configure custom SMTP for production testing participants if needed.
2. In **Authentication → URL Configuration**, add the exact frontend origin and trailing slash used for the confirmation redirect. Local dev normally uses `http://127.0.0.1:5173/`, and local preview normally uses `http://127.0.0.1:4173/`. Include the exact Netlify staging URL if testing there. Set Site URL to the canonical site for that Supabase project. Use the standard confirmation link in email templates. The callback resumes a request on the browser and origin where it was initiated. [Supabase redirect URL documentation](https://supabase.com/docs/guides/auth/redirect-urls)
3. Install any unapplied SQL migrations as described above. Supabase Auth stores the name, verified email, and accepted terms version on the account. The research status RPC initializes linked research settings. A publicly usable key has no direct access to private research tables.
4. For local work, copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart Vite. For a production-build preview, rebuild before restarting the preview. Use the legacy anon key only if needed and leave the publishable value blank.
5. For Netlify staging, add the same two public variables with **Builds** scope and values for the intended Deploy Preview or branch context. The checked-in build uses `npm run build` and serves `dist`. Trigger a new **preview** build so Vite includes the values. Keep service-role keys and Google credentials on the research backend. [Netlify build environment variables](https://docs.netlify.com/build/configure-builds/environment-variables/)
6. In staging, try a search before signing in. Register, open the verification link in the original browser, and confirm that the exact draft and filters return. Check the verified record under **Authentication → Users**. Test reload and sign-out, complete the survey after meaningful usage, then run the Google sync and verify the participant with an opted-in staging account that is outside the test-account exclusion rules. Remove or separately label any verification data before publishing analytics.

The registration funnel counts visits, public feature exploration, action attempts, prompts, registration starts and completions, resumed actions, meaningful use, and survey completion. Guest events contain a random visit ID and stage identifiers. They leave search text, names and email out of telemetry. Only linked consenting accounts can be exported. To include this additional dataset in an existing research workbook, create an optional `Funnel` tab after applying the funnel migration. Existing `Users`, `Activity`, and `Feedback` tabs continue to synchronize without that tab.
