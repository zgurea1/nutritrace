# Meal Time — security hardening (14 December 2026)

This change addresses the security review while preserving the Svelte/Express/SQLite stack and the existing native API contract. Original Meal Time repository and its production database are not touched.

## Sessions and recovery

- Every session is bounded (30-day default/cap, configurable server cap) and carries an HMAC credential stamp checked against the current account, password hash, role and restore epoch. Deleted accounts, changed passwords and changed roles invalidate existing JWTs; unstamped legacy JWTs require a new login.
- Logout persists only the session's SHA-256 digest and expiry in `revoked_sessions`. A revoked native bearer cannot fall back to another account's cookie. OIDC logout also revokes the local session.
- Production accepts a strong configured key or generates a 64-byte random key in `session-signing.key` beside DB_PATH (0600). An existing key is reused across restarts; malformed keys fail startup. Existing OAuth encryption retains its prior seed/TOKEN_ENC_KEY, so this upgrade does not silently break integrations. Preserve the private key file in operational volume backups; never expose it in Git, logs or public uploads. Losing it logs users out, without losing recipe/diary data.
- Reset tokens are SHA-256 hashes at rest. Existing emailed tokens are upgraded idempotently without changing URLs. Reset consumes the token and changes the password transactionally; old account sessions become invalid. Public expensive auth operations have dedicated limits. Production web account-wipe recovery is off unless explicitly enabled with a sufficiently long recovery token.
- Restoring a full backup regenerates the session epoch, so restored old password hashes cannot resurrect old sessions. File ownership is included in new full backups; old archives rebuild ownership from their source records.

## Origins, CSRF and HTML

- CORS matches exact canonical or approved native origins, never substrings. It rejects unapproved origins and varies responses by Origin. Validated OAuth state callbacks remain compatible with provider form_post requests.
- Cookie writes, including profile, admin, password and logout routes, require a session CSRF token. Only specifically named public auth endpoints and state-protected OAuth callbacks are exempt. The existing request instrumentation adds the CSRF header only to configured-server API requests; native bearer calls remain compatible.
- Dynamic values in HTML translation sinks are escaped, retaining numeric ICU values. Browser regression covers a malicious reset-page username being displayed as text, never executed.

## Images

`upload_owners` records canonical ownership, including a one-time migration of existing food/meal/avatar/diary image references. Upload/localization writes register ownership in the authenticated request context. Private URLs copied into another account's food do not create permission. Authorized sharing is checked on reads. Deleting a user also removes their owner records.

`/uploads` now requires a valid owner/share session, returns private/no-store responses, and never exposes backup/private notebook directories. Native WebView images use an expiring image-only capability returned by `/api/auth/me`, refreshed in memory. The capability cannot authenticate to other APIs, expires no later than its parent session, and is invalidated by logout/credential changes. It is never a full JWT session in an image URL. Existing native offline image maps remain supported. Legacy public PWA image caches are removed and private upload requests are NetworkOnly.

The original security review confirmed existing URL-based disclosure, not that an attacker had accessed real images. Previously downloaded images cannot be remotely recalled from third parties.

## HTTP, container and dependencies

Enforced headers include frame-ancestors none, object-src none, base-uri self, DENY framing, nosniff, restricted referrer/permissions policies. A broader CSP is Report-Only until scanner/worker/provider compatibility is verified. HSTS is limited to the HTTPS origin; no blanket includeSubDomains/preload affects other ACS projects. Express version header is disabled.

Docker runs the application as UID/GID 10001 through gosu after preparing existing volume permissions. NODE_ENV is production, host port publishing is removed in favour of the proxy's Docker network, no-new-privileges/resource limits are configured, and a local HTTP health check is added. A verified online SQLite backup (0600, directory 0700) is made once before the first upgrade changes metadata; it is outside publicly served uploads. Startup refuses to proceed if this backup fails.

Optional `TRUSTED_PROXIES` accepts exact IP/CIDR allowlists; no universal forwarded-IP trust was enabled. The deployment operator should set its actual proxy allowlist if per-client IP limits are required. No broad firewall or unrelated server-network changes were made.

The build-only glob dependency tree is overridden to patched glob 15; its current minimatch 11 is patched. The older filelist/minimatch 5 subtree is preserved. `npm ci`, Vite/PWA build and audit validate this override. Native integration header names (`X-NutriTrace-*`) remain stable protocol identifiers, distinct from displayed Meal Time branding.

## Email adjustment

Reset email now uses a centred 180px original wordmark, compact heading/card and one CTA. The adjacent hostname, visible long token URL, extra callout box and redundant footer were removed. Expiry and the unsolicited-reset notice remain; the text-only alternative retains the usable URL. RO/EN/RU copy is preserved. No extra real reset email is sent as a test.

## Deployment and validation

Publishing invalidates old sessions: users must sign in again. No account/password/recipe is replaced. Automatic upgrade backup is under DB_PATH's `security-upgrade-backups`; the marker prevents overwriting it on restart. Restoring backups or rotating keys requires a controlled operator procedure, never the public destructive recovery endpoint.

Targeted tests cover credential/role/deletion/logout/restore revocation, strict origins and CSRF, cross-account image access and URL laundering, image-only token scope, token hashing/consumption, persistent signing-key upgrades, backup integrity/idempotence, upload privacy, SSRF, notebook authorization and mail delivery through an isolated SMTP catcher. Tests use temporary data, not production users.

Docker is not installed on the development Mac: native container build/run and physical Android/iOS checks must not be claimed as locally tested. Broader CSP enforcement, administrator MFA/passkeys, full OS-image vulnerability scans and actual reverse-proxy IP configuration remain follow-up hardening, not completed certifications.

Validation results: 107 targeted tests passed (including 14 new hardening cases), plus 19 browser/import/diary scenarios with the HTML-injection regression. HTTP tests also create/restore an isolated full backup, verify that image ownership survives and pre-restore credentials fail. Reset email inspected at 390px. Vite/PWA build and i18n check passed; root and server dependency audits report zero known vulnerabilities. Entry-point shell syntax passed.

The broad test run completed with 952 cases: 930 passed and 22 failed. One failure was a structural assertion that needed to recognize the stricter authenticated-origin guard; that assertion was updated and rerun successfully in the targeted suite. The other 21 failures were reproduced on clean pre-change commit b3e4b23, covering existing modal/style/goal/OFF/offline/MCP assertions and tests mishandling spaces in filesystem paths. They were not hidden or counted as passing. An unrelated existing rebrand regression in webhook header names was corrected and its delivery tests pass. No claim of a fully green repository test suite is made.
