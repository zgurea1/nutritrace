# MealTime notebook integration

This feature imports an owner's authorized MealTime recipe notebook into the existing NutriTrace personal Recipes catalogue. NutriTrace remains Svelte/Express/SQLite. Its Open Food Facts barcode, name search and scanner integration is retained; no second provider client, database, MealTime backend, account system or paid service is introduced.

## Automatic private library

Recipes appear directly in **Foods → Recipes** for the pinned owner and explicitly selected recipients. No import action is required inside the application. The owner manages recipients in **Settings → Import & Export → MealTime recipe access**. Other users and other administrators do not receive implicit access. Recipients can view and log recipes using the existing diary flow, but cannot edit, delete or copy the library into owned recipes. Granted rows are excluded from the PWA owned-recipe mirror and native owned-row sync. Revocation blocks subsequent API/image reads; already downloaded content cannot be recalled.

### One-time private installation by the deployment operator

The public repository deliberately contains neither proprietary recipe text nor photos nor a real owner email. Deploy this branch first, preserving the existing DB, uploads volumes and JWT secret. Copy the authorized 110-recipe ZIP privately into the server (outside publicly served folders). The local prepared file is `.local/notebook.zip`; a mode0600 copy is beside the repository at `../MealTime-notebook-2026-11-26.zip`.

Inside the existing server container at `/app` (locally use `server/scripts/install-mealtime.js`), with its actual `DB_PATH` and `UPLOADS_PATH` environment:

```sh
node scripts/install-mealtime.js --file /private/notebook.zip --owner-email OWNER_EMAIL
# Inspect the dry-run owner ID and 110-recipe count, then apply:
node scripts/install-mealtime.js --file /private/notebook.zip --owner-email OWNER_EMAIL --apply
```

Use the account's verified identity supplied privately by its owner; the tool requires exactly one existing email/username match and never creates an account. `DB_PATH` must already exist. Back up the SQLite DB and uploads volume before this operator write. The owner ID is pinned in existing app_config; changing a profile email cannot transfer ownership. The ZIP is installed with private permissions under `UPLOADS_PATH/mealtime-private/notebook.zip`, or `MEALTIME_NOTEBOOK_FILE` when configured. Keep that file and directory in the private persistent volume.

Startup and the owner's normal recipe request load missing recipes automatically. Repeated startup does not duplicate records, overwrite edits or resurrect soft-deleted recipes. Existing grants use meal_shares and visibility, with revision checks to prevent stale permission saves. No new auth system, user role or database schema is introduced.

The old authenticated import API remains for compatibility; its file-picker UI is no longer displayed. It retains preview, explicit rights confirmation, atomic import, digest conflicts and bounded ZIP validation. Recipe data and private files are excluded from Git, Vite serving and Docker context.

**Deployment status (updated 2026-12-02):** the private 110-recipe bundle is installed on the existing server and pinned to the owner-selected account. Git contains only implementation code; private recipe content is stored in the existing uploads volume.

## Prepare an archive again

After installing the existing root and server dependencies, use Node 24 for the operator preparation script because the existing MealTime source uses Node's TypeScript stripping:

```sh
node scripts/prepare-mealtime.mjs \
  --source /path/to/trusted/mealtime-pwa \
  --photos /path/to/MealTime_fotografii_retete \
  --out /private/path/notebook.zip
```

The source path executes the owner's trusted existing export helpers. Do not point it at untrusted downloaded code. The script reads the original source and photographs without changing them, validates exact recipe/category/filename associations, writes a new private ZIP with mode0600 and refuses to overwrite an existing file. It never connects to a database. Proprietary recipe text and images are data supplied by the owner, not code bundled into this repository.

## Declared nutrition and unknown weights

All 110 supplied recipes declare KBJU for the whole recipe, originally one serving. NutriTrace stores per-serving nutrition; the adapter maps only the four supplied macro keys and retains the immutable whole-recipe values. Changing servings computes from those originals every time, so repeated saves do not divide again. Missing micronutrients are not filled with invented zeros.

36 recipes have a documented final mass; 74 do not. An unknown weight is stored as a serving-based portion, never as 100g or the sum of raw ingredients. The editor offers an optional measured total cooked weight. Clearing it restores serving-based logging. The diary unit picker does not offer gram conversion for serving-based recipes. The editor preserves full ingredient text, preparation steps, category and source reference separately. Ingredient text edits do not silently recalculate declared KBJU; the screen explains this. No fictitious ingredient food records are created.

The extra source details use a validated version1 envelope in the existing `notes` field. `src/lib/mealtime/recipe.js` is shared by the adapter/server/editor. Personal notes remain separate in the editor, after the envelope. This avoids adding a second recipe table or changing all native schema, sync and backup contracts. Existing notes storage carries the details through web/native sync and backups. Normal NutriTrace recipes still use their existing ingredients-derived editor. Old clients that do not understand this envelope should not edit imported recipes; update clients together with the server.

## Photographs and access

Imported photographs are stored under `UPLOADS_PATH/mealtime-private` and served only through `/api/mealtime/images/:name`. The public static uploads handler blocks this folder, including encoded, repeated-slash and case variants. When user management is enabled, the owner and explicitly granted recipients can load the photo; anonymous and unapproved accounts are denied. With user management deliberately disabled, NutriTrace remains its existing single-user self-hosted application: this is not a publicly authenticated or premium mode.

Photo replacement through the recipe editor and native sync uses the private store too. JPEG/PNG up to2MB are supported; external photo URL imports are not offered for this source. Incoming private image paths are checked for ownership, including writes through sync. Native image download sends the existing bearer token only to this server's private image route, never to external image hosts. PWA private images are not added to the public service-worker image cache; viewing them in PWA requires an authenticated connection. Existing native account/cache lifecycle is preserved; physical Android was not tested.

The library is private and uses explicit owner-controlled recipients, not a premium marketplace or a blanket grant to all users. Generic group sharing is refused. User journals, other records and roles remain unchanged.

Back up the existing SQLite database **and** the uploads volume, including `mealtime-private`. The notes envelope and source metadata are included by existing backups; do not restore a partial database without its image volume.

## Verification

The backend currently pins better-sqlite3 9.x and Docker uses Node20. On this Mac, `npm ci` in server fails under Node24, so the unchanged server dependencies were installed/tested using an isolated, checksum-verified official Node20 runtime under ignored `.local/tools`. No dependency upgrade or lockfile change was needed. Frontend build uses the normal Node24 environment. This preserves the project's stack; updating its old runtime/dependencies is a separate task.

- `npm run build`: passed; production PWA generated.
- `npm run i18n:check`: passed; existing incomplete locales continue to fall back to English. New strings are in the English source catalogue.
- `node --test scripts/mealtime-*.test.js` on the backend-compatible runtime: fixture integration tests cover preview/no-write, explicit rights, idempotence, conflict/no-overwrite, owner isolation, static path variants, image replacement, sync, source spoof attempts, declared nutrient scaling and rate limits.
- With `MEALTIME_ARCHIVE_TEST=/private/path/notebook.zip`, the same isolated test imports all110 actual recipes and photos, repeats import, verifies74unknown weights and compares every downloaded image's SHA-256 with the source.
- With `MEALTIME_BROWSER_TEST=1`, `MEALTIME_PLAYWRIGHT_MODULE` and optional `MEALTIME_CHROME_BIN`, the real built app is tested at390px with a temporary database/server: full details, private photo, repeated editor saves, no invented grams, owner-only recipient settings without manual import UI. Screenshots inspected, kept in ignored `.local/qa`.
- Full existing test suite:920tests passed in a disposable code copy with a path without spaces. Direct execution in `APP Nutritrace` first produced nine pre-existing path handling failures (`URL.pathname` retains `%20`); no unrelated test files were rewritten.
- Two additional development privacy tests passed: the ZIP is denied by Vite (regular and /@fs URLs), and .local is excluded from Git and Docker context.
- With MEALTIME_OFF_LIVE=1 during the isolated browser run, the real NutriTrace proxy successfully read product6111035000058 from Open Food Facts. No food or diary was created by this external read.
- Docker source-import wiring is covered by existing tests; the shared recipe helper is explicitly copied into the runtime image. Docker containers, real server deployment, SMTP, physical barcode cameras and native Android/iOS were not executed as part of this change.


## Publishing this fork (2026-11-30 correction)

The fork's root Compose now builds `nutritrace-mealtime:local` from its own Dockerfile with `pull_policy: build`, instead of downloading the unmodified official image. DB/upload volumes, container paths, port3001 and runtime environment are unchanged. Nested node_modules are excluded from the Docker context so a Mac SQLite binary cannot replace the container's Linux dependencies.

In Coolify, the Git source must be `zgurea1/nutritrace`, branch `feature/mealtime-notebook`. For Compose strategy, use `/docker-compose.yml` and reload the Compose definition from Git. For Dockerfile strategy, use `/Dockerfile` and internal port3001. Keep the exact existing DB/upload mounts and JWT_SECRET; do not recreate volumes or regenerate secrets. If the resource is a prebuilt-image service, merely pushing Git cannot update it: the operator needs to configure a source build, preserving those mounts first.

On2026-11-30, read-only checks of the supplied staging site returned HTTP200 and auth status `active:true`, `setup_required:false`. Its public JS bundle did not contain the MealTime importer or recipe envelope, confirming it still served an older frontend. No login, user data, DB, role, domain or server configuration was changed during these checks. The URL fragment `#/wizard` alone is not a server setup status; open the root `/#/` for the existing normal login flow after the correct build is published.

Validated with the official standalone Docker Compose CLI: source image/build policy selected; every other resolved service setting, including volumes, environment and ports, equals the previous configuration. Docker Engine/deployment was not run.

Automatic-library integration tests cover all110 records, owner pinning, email-change isolation, other-admin denial, grant/revoke, stale revision conflicts, private photos and preservation of edits/deletions. The operator installer refuses an absent DB path.

2026-12-02 verification: production build and i18n check passed; 15 targeted tests including mobile-width browser verification passed. The full suite in an isolated no-spaces copy reported 923 passed / 2 failed (925 total). Both failures are unchanged get_steps fixtures hard-coded to September 1–2, now outside their default 90-day window; the related files were not modified. No real server account, private archive or permissions were changed.

## Recipe text languages (2026-12-02)

The interface language also selects MealTime recipe titles, ingredients and preparation steps (`ro`, `en`, `ru`). Romanian remains the canonical source. Display translations never change declared nutrition, portion weight, photographs, permissions, diary snapshots or editable original text. Search matches both original and displayed names. Category chips use the selected interface language. Missing translations fall back to the original. Source edits invalidate translations until reviewed against the new source.

Proprietary translations are not committed to this public repository and are not sent to a translation service at runtime. Prepare the private JSON bundle with format `nutritrace-mealtime-translations-v1` and 110 recipe rows. Each row contains `sourceId` and `source`, `en`, `ru` objects with `title`, `ingredients[]`, `instructions[]`. The source must match the installed canonical text exactly; line counts and numeric quantities are validated.

Install inside the existing container, using its existing DB_PATH and UPLOADS_PATH:

```sh
node scripts/install-mealtime-translations.js --file /private/translations.json
node scripts/install-mealtime-translations.js --file /private/translations.json --apply
```

The first command reports matches without installing. The second atomically installs mode0600 `UPLOADS_PATH/mealtime-private/translations.json`; it does not rewrite recipe rows or grant access. Include this file in the existing private uploads backup. Existing authorized recipe endpoints attach only matching translations; other accounts cannot obtain them. Native cached recipes use authorized online translations and retain the original offline; native device verification is still required.

Verification: production build, i18n catalogue check and 19 focused tests passed, including Chromium at390px switching recipe text between English and Russian, source-edit invalidation, nutrient preservation, denied outsider reads and private installer dry-run/apply. Translation content review and actual server installation are tracked separately from synthetic integration fixtures.

2026-12-02 translation delivery: all110 bilingual rows were prepared privately, including760 ingredient lines and501 preparation steps in each language. Numeric comparison against the Romanian source found zero changes. The actual private bundle passed the server validator and the390px Chromium flow; English ingredients and Russian preparation were compared against the supplied file. The real Coolify container reported `recipes:110, matched:110` in dry-run and `ready:true, matched:110` after installation. The private file is installed in the existing persistent uploads volume with no recipe-row rewrite, access changes or new service. A mode0600 local copy is beside the recipe ZIP at `../MealTime-translations-en-ru.json`. Native device and the user's authenticated production browser were not tested.

## Automatic catalogue search — 2026-12-13

Foods search no longer requires selecting Local, All, Own/Shared or OFF. Empty search shows the saved catalogue; typing automatically searches the enabled connections, keeping local matches first, then authorized shared matches and external providers. Existing provider configuration, barcode lookup, pagination and diary quantity flows are reused. Source-selection and OFF quality-filter controls are removed from mobile and desktop; row provenance remains informational. Legacy default-source preferences do not restrict this automatic search. Recipes retain translated display names in merged results.

Verified with production build, i18n check and19 targeted tests, including Chromium at390px/1440px: a delayed external provider does not block the local match, provider results follow local rows, source-filter buttons are absent, and clearing the query restores the saved catalogue. External search responses in this regression are controlled fixtures; it does not claim a live provider or physical-camera test.

## Romanian interface completion — 2026-12-13

Romanian now covers all 2,913 English catalogue messages (previously 436 of 1,927). Previously hardcoded form labels, placeholders, feedback, settings descriptions and built-in unit names use the existing svelte-i18n formatter. Calendar/date labels follow the selected application locale. The shared presentation-label lookup leaves unknown custom text intact; custom unit names, stored unit abbreviations, conversions and implicit option values are preserved. Personal food/recipe text continues using the separate existing content-translation flow.

Validation: production build; i18n key audit; two catalogue/ICU-argument and unit-label regression tests; nineteen existing MealTime import/access/diary/browser regressions, including mobile and desktop Chromium. No physical iPhone test or authenticated deployment verification is implied. Other language catalogues retain their existing English fallback for newly extracted interface messages.

Unit picker follow-up: the shared unit control now uses a native grouped select, rather than an editable filtering input and portalled popover. This prevents the text keyboard from replacing unit selection in quantity sheets. Translated names remain display-only, abbreviation/change bindings stay compatible, and imported/custom units retain their saved values. Mobile-width Chromium verifies that the control is a select (no text input), Romanian `litru (l)` is available, and selecting `l`/`g` preserves those abbreviations. Production build, both Romanian tests and all19 MealTime regressions passed; physical iOS picker presentation remains unverified. The search-fold regression no longer treats this non-search control as a search box.

## Direct rear-camera scanning — 2026-12-13

The browser scanner no longer presents decoder-library or camera selectors. It uses the existing ZXing decoder automatically and requests the environment-facing camera, resolves its actual device ID, releases the initial permission stream, then opens the decoder. Previously saved front-camera/library choices no longer override this flow. Single-camera computers retain a fallback. Native ML Kit scanning explicitly requests `LensFacing.Back`. Torch, refresh, manual barcode entry and scan-result handling remain available.

Verified: production build, six Romanian/camera-selection tests and nineteen MealTime regressions. The390px browser check confirms the selectors are absent and the rear-camera constraint is requested even with old scanner preferences. Camera permission and device lists are mocked in these checks; physical iPhone/Android camera decoding is not claimed.

Nutrition section naming: menu labels and the Foods page heading now read `Alimentație` in Romanian, with matching nutrition-section terminology in all11 shipped locale catalogues. The food-list tab has its own `recipe_tabs.foods` message, preserving `Alimente / Mese / Rețete` independently of the section name. Routes, search and stored data are unchanged. Verified with production build, i18n audit and three locale/ICU regression tests.

Tab follow-up: display order is now `Alimente / Rețete / Mesele mele`, with `My Meals` equivalents in all11 catalogues. Visual order maps to the existing tab identifiers, preserving meal/recipe stores, editors, filters and restored selection. Empty-state creation uses the existing localized Add New label instead of truncating a plural tab name. Production build, i18n audit, three locale regressions and nineteen MealTime regressions passed; the390px browser flow checks Romanian tab order, selects My Meals and returns to recipes successfully.

## Categories for personal recipes — 2026-12-13

The personal recipe editor now offers Breakfast/Lunch/Dinner above the name, using the same translated category labels as the recipe filters in all11 catalogues. Selection is optional and editable. Categories for personal recipes round-trip through a versioned suffix in the existing notes field; HTTP/native API adapters expose `recipe_category` and strip that suffix from displayed notes. This follows the existing notes-envelope approach without a schema migration, new endpoint or access change. Saving replaces the suffix without duplicates and preserves personal notes. Notebook source categories continue to resolve through their existing metadata. The Recipes meal filter recognizes both kinds of recipe.

Verified with production build, i18n audit, four category/ICU regression tests and nineteen MealTime regressions. The390px Chromium test saves a personal recipe as Lunch, checks stored metadata, confirms it appears under Lunch and is excluded from Breakfast, then reopens it with the category and personal notes preserved. Native adapters are wired consistently; no physical-device test is claimed.

Recipe category chips now sit below the search field, centered horizontally with wrapping on narrow screens. Filtering behavior and the sticky search area are preserved. Production build, i18n audit and19 MealTime regressions passed; the390px browser check measures that the chips are below search and their combined bounds are centered.

## Password-reset email diagnostics — 2026-12-13

Fixed SMTP startup seeding: Compose's empty host/credentials plus default587/false no longer erase SMTP settings stored through the application or leave that form permanently locked. An actual environment SMTP configuration retains priority. SMTP connections have bounded timeouts. Transactional delivery logs report acceptance or safe error code/responseCode; reset logs distinguish missing SMTP, missing trusted public URL, an unmatched account email and delivery failure. Addresses, credentials, reset tokens and raw SMTP messages are excluded. Public reset responses remain generic.

Verified with23 email/public-URL regressions, including an isolated HTTP reset request delivered through a real local SMTP catcher, recipient rejection, unknown-account/no-SMTP responses, preserved Settings configuration and Coolify environment overrides. This verifies local delivery to the catcher, not delivery to the user's Gmail or their live SMTP credentials. Live Coolify configuration/logs still need verification after deployment. NutriTrace uses SMTP_HOST/SMTP_PORT/SMTP_SECURE/SMTP_USER/SMTP_PASS/SMTP_FROM and PUBLIC_URL; MealTime's SMTP_URL is a different configuration contract.

Password-recovery layout follow-up: the existing public authentication routes (forgot-password, reset-password and accept-invite) now suppress application navigation through the shared showNav predicate. Both bottom navigation and sidebar/hamburger follow that predicate; editor routing and authentication guards are unchanged. Production build, i18n audit and19 regressions passed. Anonymous Chromium checks cover each public route at390px and1440px and assert that no navigation/sidebar/topbar is rendered.

Settings naming follow-up: the Foods settings category now uses the same Nutrition label as main navigation in all11 catalogues (`Alimentație` in Romanian). Food-list/recipe ingredient labels retain the separate Foods message. Production build, i18n audit and three locale regression tests passed.

## Reset-email presentation and changed public domain — 2026-12-14

Password-reset mail now has a compact, responsive light card, solid green CTA, readable expiry/help text, and an inline CID logo (no dependency on an old public image URL). The message follows the selected interface language for Romanian/English/Russian, with English fallback. Other transactional templates remain unchanged. Both HTML attributes and plain-text links preserve the trusted reset URL. Compose now explicitly forwards optional PUBLIC_URL; the live Coolify value was set to the owner's new domain, https://mealtime.acs.md, and needs the next deployment to reach the container.

The previous staging address returns503 while the new domain serves the same instance and logo successfully. Reset-token validation now distinguishes authoritative400 invalid-token responses from network/proxy/server/HTML failures, showing a retry action for the latter instead of incorrectly claiming expiry. Existing expired/used token protections are retained. Newly requested reset links should use the canonical domain; previous emails are not rewritten.

Verified: production build, i18n audit,23 SMTP/public-origin/email-escaping regressions, two reset-template regressions, Romanian catalogue checks, and19 MealTime/browser regressions. Chromium exercises503 HTML followed by successful retry to a reset form without entering a password. The email preview was inspected at390px; real Gmail rendering after this revision is not yet verified.


## 14 December 2026 — Meal Time branding

Replaced the displayed NutriTrace name with Meal Time across all locale catalogues, auth/setup/about/sidebar, diagnostics, notifications and transactional emails. Owner-approved artwork is copied read-only from the previous Meal Time mobile assets into `public/brand/mealtime-original.png`; wordmarks preserve its aspect ratio and use a pale backing for dark-theme readability. PWA/favicon and Android launcher/splash artwork use the same original leaf mark; Android visible app names and Capacitor appName updated. Reset email uses the original wordmark as a CID attachment. Branding-specific icon cache suffix invalidates the previous logo URLs.

Compatibility: storage/database filenames, cookie/cache keys, package IDs, OAuth/deep-link schemes, API protocol identifiers and upstream source/license links deliberately retain their established technical values; these are not application display names. No migration or original Meal Time changes. Android artwork is prepared in source; installing an updated native binary is required to change launcher branding. Existing installed PWAs can require reinstallation for the OS-managed home icon/name.

Validation: Vite/PWA build, i18n catalogue check, 2 reset-template tests, 23 SMTP/email/public-origin tests and 19 MealTime browser/import/access/diary tests passed. Visually inspected 390px reset-email preview with embedded owner wordmark. Android binary/device runtime and all email clients are not tested. Upstream copyright/license notices remain intact.


14 December 2026 — Dark-theme wordmarks now use transparent backing and CSS inversion with hue preservation; light theme keeps the original artwork. Shared `.mealtime-logo` styling covers login, recovery, invitations, native setup, sidebar and About. Light email templates and OS launcher assets remain unchanged.

## 14 December 2026 — security fixes and compact recovery mail

See SECURITY_HARDENING.md for session revocation, exact origins/CSRF, escaped HTML translations, private upload ownership/native image capabilities, reset-token hashes, verified upgrade backup and container/dependency hardening. The compact reset email removes the redundant hostname/full visible token URL and balances the logo/heading/CTA. Existing credentials and recipe content are preserved; legacy sessions require sign-in after deployment.
