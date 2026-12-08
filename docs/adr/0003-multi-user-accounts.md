# ADR 0003: End user accounts with their own dashboard, next to the staff console

1. Status: Accepted
2. Date: 2026-12-08
3. Deciders: FormFlow project owner
4. Related: [ADR 0002](0002-move-to-postgresql.md), decisions D-37 to D-64 in [DECISIONS.md](../DECISIONS.md)

## Context

Until now FormFlow had two kinds of people: anonymous visitors who send a message, and staff who read every message in the admin console. The owner asked that each person can have an account with a dashboard of their own (their messages, whether staff have read them, their activity and their settings), and that staff can manage those accounts from the admin console. The public contact form must keep working without an account. (Changed later: see the amendment at the end.)

The main risks of such a change are a user reaching staff data, one user reaching another user's data, accounts being claimed through someone else's email address, and personal data ending up in logs.

## Decision

1. Two realms that never share credentials.
   1. Staff keep `admin_users` and `admin_sessions`, the `ff_admin_session` cookie and `/api/admin`, unchanged.
   2. End users get `users`, `user_sessions` and `user_events`, the `ff_user_session` cookie, `/api/auth` and `/api/me`.
   3. A session from one realm is never accepted by the other (tested both ways).
2. One permissions module. Each role maps to named capabilities per realm (`backend/src/auth/permissions.js`). Routes check a capability, never a role name, and an unknown role has none.
3. Ownership is enforced in the query. Everything under `/api/me` filters by the account from the session. Another account's message answers `404`, exactly like a missing one, so ids cannot be probed.
4. Messages are linked only through a session. A message sent while signed in gets `user_id`. A message sent anonymously stays anonymous, even if the email address matches an account later, because addresses are not verified (there is no mail service). A `userId` in the body is refused.
5. People control their account. They can change their display name, theme and time zone, change their password (which ends every other session), see and end their sessions, and delete the account with their password. Deleting keeps their messages for staff with the link removed (`ON DELETE SET NULL`).
6. Staff manage accounts but cannot impersonate them. Staff can list, search and open accounts with their message history, and deactivate or reactivate them. Deactivation ends every session at once. Staff never see password hashes and cannot sign in as a user. Users see when their message was read, never which staff member read it.
7. The frontend keeps one app with lazy chunks per realm and one design system. The user dashboard (`/dashboard`, `/account`) and the admin console (`/admin`) share the shell and components but differ visibly (accent, badge, page title).

## Consequences

1. Good: staff code and data paths are untouched by the user realm, so a bug on the user side cannot open the console. The rules are few and each has tests: realm isolation, 404 for foreign ids, no linking by email, log privacy and cross site checks.
2. Good: a compromised or abusive account can be stopped by staff in one action, without deleting data.
3. Cost: two session systems and two sign in pages to maintain. Shared code (password hashing, rate limits, the cross site check) keeps the duplication small.
4. Cost: older anonymous messages cannot be claimed by their author until email verification exists. This is deliberate (D-42) and listed as a known limitation.
5. Operations: three migrations (0001 to 0003) add the user tables and preferences. They only add tables and columns, but the production database must be backed up with `pg_dump` before they run (docs/RUNBOOK.md).

## Amendment (2026-12-08): sending needs an account

The owner asked that only registered users can send a message. `POST /api/submissions` now requires a user session and answers `401` without one, and the public page links to sign in and registration in place of the form (D-66). Point 4 above still holds for messages stored before this change: they stay anonymous and are never linked by email.

## Amendment (2026-12-08): full account management for staff

Staff can now also create accounts, edit the display name and email, set a new password and delete accounts (D-68). Point 6 still holds: staff never see passwords or hashes and cannot sign in as a user. Setting a password and deleting both end every session at once.

## Alternatives considered

1. One `accounts` table with a role column for both staff and users. Rejected: a wrong role check or a data fix could turn a user into staff, and existing staff data would need migrating.
2. Linking past messages by matching email. Rejected while addresses are unverified: anyone could register with another person's address and read their messages.
3. A routing library and a component library on the frontend. Rejected by the owner: a small own router and plain CSS components cover the needs without new runtime dependencies (D-51, D-55).
