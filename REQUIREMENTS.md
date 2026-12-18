# Publistic Business — Requirements

This document records the access rules for Publistic Business and its JobLog
feature. "Publisher" means a job employer; "umukozi" means a job seeker.

## Account classes

| Account | Created where | Allowed in |
|---|---|---|
| Publisher (employer) | Publistic registration (`SELLER` / `ADMIN`) | Publistic + JobLog |
| Job seeker (umukozi) | JobLog registration (`CLIENT` + `JOBLOG_SEEKER`), email-code verified | JobLog only |
| Guest (not logged in) | — | Login and registration screens only |

## Functional requirements

| ID | Requirement |
|---|---|
| FR-01 | A publisher must always use their Publistic account to use JobLog. JobLog does not create publisher accounts. |
| FR-02 | A job seeker (umukozi) uses the account they create in JobLog. That account cannot be used to reach Publistic. |
| FR-03 | JobLog accepts only job-only employee accounts or Publistic publisher accounts. Other Publistic accounts (for example buyers) are rejected. |
| FR-04 | Only publishers can publish or close jobs, review applicants, change application status and read JobLog notifications. |
| FR-05 | Only job seekers can agree to / apply for a job. |
| FR-06 | Authenticated users can browse jobs, open job and counterpart profiles and chat inside their own application. |
| FR-07 | Publistic accounts and JobLog employee accounts are activated after email verification. |
| FR-08 | Permissions are decided from the current database role and account type, not from a role cached in the browser. |
| FR-09 | JobLog employee registration captures full name, email, phone number, username, work type, profile image and password. |
| FR-10 | Employees log in with email, phone number or username and select one work type: unskilled, skilled or experienced. |
| FR-11 | The publisher dashboard groups applicants by work type so unskilled, skilled and experienced employees are visible separately. |

## Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | **Login is mandatory for data.** A user with no session cannot perform any action or see JobLog data (jobs, employer profiles, applications, messages, notifications). Only registration, login, logout and the static sign-in screen are public. |
| NFR-02 | **No-login UI fail-closed.** When there is no session, the JobLog interface shows a login prompt instead of job data or action buttons. |
| NFR-03 | **Separation of access.** A job-only account is blocked from all Publistic pages and APIs; browser requests are redirected to `/joblog?notice=job-only` and API requests receive `403`. |
| NFR-04 | **Server-side authorization.** Every protected endpoint verifies the session and role on the server. Client-side checks are only a convenience and are never trusted. |
| NFR-05 | **Fail-closed errors.** Denied requests return `401` (not logged in) or `403` (wrong account type) without exposing other users' data. |
| NFR-06 | **Session security.** Passwords are hashed with bcrypt (cost 12); JWTs use a strong secret of at least 32 characters; cookies are `httpOnly`, `SameSite=Lax` and `Secure` in production. |
| NFR-07 | **Rate limiting.** Authentication endpoints are rate limited to slow down credential guessing. |
| NFR-08 | **Role freshness.** The role and active/deleted state are re-read from the database on each request so a change takes effect immediately. |
| NFR-09 | **Profile image safety.** Employee profile images are size-limited and signature-checked before being stored. |
| NFR-10 | **Verification codes.** Email codes are six digits, expire after 30 minutes, and are cleared once the account is verified. |

## Where these rules are enforced

- `src/routes/joblog.js` — JobLog registration, login, session check and all data routes.
- `src/middleware/auth.js` — Publistic session check and job-only account block.
- `src/index.js` — boundary that stops job-only tokens from reaching Publistic APIs/pages.
- `src/utils/roles.js` — shared publisher / job-only policy used by both sides.
- `src/services/mailer.js` — JobLog verification email delivery.
- `public/joblog/index.html` and `public/joblog/app.js` — sign-in-only UI for job data.
