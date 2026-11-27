# Multilingual MVP verification

## Passed locally

- Production TypeScript and Vite build.
- Automated checks for 328 keys per language, matching interpolation variables, and supported plural forms.
- Headless Chrome first visit with Russian browser settings opened in English. The globe control offered EN, KZ, and RU. The selected language persisted after refresh.
- Switching preserved the academic profile draft, search and filter selections, open opportunity details, checked documents, assistant question context, and in-progress tasks.
- Scholarship eligibility text switched languages while the official source URL stayed the same. Saved opportunities, custom task titles, and application progress persisted after refresh.
- Browser tests intercepted Supabase Auth requests. Registration sent the selected locale in all three languages, the sign-in error was localized, and the last authenticated selection was restored on refresh and subsequent login.
- Headless Chrome checked seven existing screens in three languages at 320, 375, 768, 1024, and 1440 CSS pixels. The pages had no horizontal overflow, the top-bar selector fit within the viewport, and no uncaught JavaScript exceptions were recorded.

## Verification limits

- A live Supabase project was unavailable. Actual account writes, email delivery, and cross-device sync were not exercised against a hosted project.
- The workspace is the starter MVP. It has no separate onboarding wizard, University Explorer, calendar or reminders screen, feedback survey, admin analytics page, or Privacy Policy. These flows were outside the browser test coverage.
- The bundled scholarships are demo research entries. The tests did not verify real scholarship eligibility or deadlines.
- The deployment listed in the supplied brief was unavailable to the web tool. No deployment was attempted.

# Early Access research update

- `npm test` passed 12 tests. Local PostgreSQL (PGlite) ran the research migration and verified ownership checks, admin and export role separation, independent trigger conditions, the session and reminder limits, consent withdrawal, exclusion of test users, and one entitlement per account. Both positive and negative submissions received the same reward type. Before launch it stayed pending. After a test launch it activated once for 30 days.
- Headless Chrome used intercepted Supabase requests with separate test accounts. It verified required name and email fields, no survey during signup or initial profile completion, three-module eligibility without a roadmap, the page-bottom trigger, and the three-minute trigger with an accelerated clock and trusted input. It also verified postponement, thank-you and banner behavior across reload, and the English, Russian and Kazakh screens at desktop and a 320 px mobile viewport.
- Google request tests verified that a simulated failed write can be retried with the same ranges and values, that plain text remains literal, and that names and email addresses are absent from the Activity and Feedback columns.
- The production TypeScript and Vite build passed. No changes were deployed to the live site.
- Live Supabase signup and email delivery, the hosted migration, the scheduled worker, and writes to the owner's private Google Sheets workbook still require staging credentials and verification.

# Public preview and contextual registration

- `npm test` passed 14 tests. Local PostgreSQL verified that guests can record allowlisted funnel stages but cannot read the private visit table or link account events. The admin-only aggregate and service-role export exclude unauthorized data. Existing feedback, entitlement and test-account controls passed. A separate test verified that only the matching email can consume an action draft, and that it is consumed once.
- Production build passed. Headless Chrome verified all ten guest sections, the lack of guest completion percentages, public scholarship details, the sticky research banner, and the setup notice inside the modal when Supabase is unconfigured.
- In Chrome with intercepted Supabase responses, scholarship search and filter actions opened registration over the current page. Closing the modal preserved the draft. Native validation prevented submission before accepting terms. The test email confirmation callback restored the query and filter and ran the search. Login also resumed a Russian assistant draft. Reload preserved the simulated authenticated session, and sign-out restored public previews without exposing the account's saved cards or email.
- The same browser test verified no survey at registration, a survey after three meaningful features, submission and the thank-you screen. It also checked navigation and auth modal width at 320, 768 and 1440 CSS pixels in English, Kazakh and Russian.
- Real account creation, confirmation email delivery, hosted Supabase writes, and Google Sheets synchronization still require a configured staging project and workbook. The repository has no populated local environment file or verifiable production environment settings. The live Netlify deployment was not modified.
- University Explorer and Community are labeled public previews. This checkout has no university search service or community storage and moderation backend.

# Lightweight Sheets MVP

- Production build and 18 automated tests passed. The Apps Script code ran in a local spreadsheet test double. Tests covered consent, anonymous first impressions with a blank rating, classification by distinct functional module, registration and reward deduplication, device-token validation, rejected reads, rate limiting and literal treatment of spreadsheet input. Existing rule tests exercised all three independent automatic triggers and idle handling.
- Chrome with simulated Netlify responses verified immediate anonymous submission with no registration, email, feature activity or numeric rating. It also verified name-and-email registration, the original scholarship search resuming, local session persistence across reload, automatic display after three functions, and English, Kazakh and Russian forms at desktop and mobile widths.
- A real Google Sheets write was not performed. A private staging workbook, Apps Script deployment and matching server-side Netlify configuration were not available in this workspace. Setup and real-write verification instructions are in README.md. No production site was modified.
