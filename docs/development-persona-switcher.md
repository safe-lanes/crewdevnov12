# Development-only individual user selection

The existing header persona icon now has both role-default shortcuts and an
**All master users** list, grouped by the users' actual master roles. Expand a
role and select a person's name and designation. A check mark and pressed state
identify the selected person. The existing role-default shortcuts remain;
unavailable fixtures are disabled rather than substituted. Vessel shortcuts
remain navigation conveniences, not a way to expand server vessel authority.

**Development only — actions are recorded as the selected user.** These are real
actions in the connected development database, not previews or disposable
simulations. Selection itself changes only this browser's local storage and
reloads the page; it writes no database records.

The header's account popup displays the selected master user's name and
designation. Existing saved selections without name fields are resolved from
the read-only user list. With no selection, the header says so rather than
inventing a signed-in identity.

## Server boundary

- No new flag or sign-in mode was added. The existing decision in
  `server/config/authentication.mjs` permits bypass only for
  `NODE_ENV=development`, `AUTH_BYPASS=true`, and no signing secret.
- `GET /api/dev/personas` uses that exact decision and returns 404 otherwise,
  even to a genuinely signed-in user. It is read-only, returns no email/contact
  fields, and has `Cache-Control: no-store`.
- Only users with a UUID, supported Office/Ship user type and a matching active,
  non-deleted role can be offered as verified identities. The list does not
  change, grant or manufacture master users or roles.
- Switched tokens carry `devPersona: true` and a positive integer master ID.
  On every protected request under bypass, the server re-reads the selected
  master user and role. UUID, name, designation, role and user type come from
  those records, not browser claims. Removed users and inactive roles are
  refused. Ship scope is resolved through the existing master-vessel lookup.
  The browser receives the same master-assigned vessel list.
- Outside that bypass decision, marked switched identities are explicitly
  refused, including tokens carrying that marker with an otherwise valid
  signature. Ordinary unsigned tokens fail normal signature verification.
  Genuine signed parent identities continue through the existing auth path.
- Existing unmarked development test tokens and the anonymous development
  fallback retain their existing behavior under the same bypass decision;
  this task does not broaden their availability.

## Production client boundary

`DEV_BYPASS` requires both the existing client flag and a non-production build.
The header imports the switcher lazily only inside that compile-time boundary.
A production build removes the switcher even if `VITE_AUTH_BYPASS=true` was
accidentally supplied. The flag can no longer skip the production build's
parent-login URL configuration check.

This is not an independent deployment detector: server deployment must use
`NODE_ENV=production`. Production startup permits `AUTH_BYPASS` unset or exactly
`false`, refuses other values, and requires the parent signing secret, as before.
The release checklist includes checking the absent developer icon and the
parent-supplied signed-in user's header.

## Verification coverage

- Server tests exercise production, test, staging and authenticated development,
  unsigned and marked signed tokens, genuine signed identities, stale users,
  malformed IDs, master-claim tampering and authoritative Ship scope.
- Client tests cover matching browser identity surfaces, current-person markers,
  individual selection, disabled bypass, and removal of the real header's
  switcher import from a production bundle with the client flag set.
- The real Recruitment browser test switches between two isolated master users,
  verifies the header and current-person marker after reload, then submits a
  screening comment and checks its persisted author UUID and frozen facts.
- A complete production Vite build with the client flag deliberately set is
  checked for absence of switcher manifest entries, controls and warning text.
- Browser writes and fixture cleanup run only against the identity-verified
  isolated test database, never the main preview's development database.
