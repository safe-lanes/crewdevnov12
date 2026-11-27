# C1 decision-focused presentation

> Historical presentation-only delivery. The later
> [simplified-decision delivery](recruitment-c1-decisions.md) supersedes its
> control labels and independent review-status choice, and adds server-derived
> status/comment validation. Verification below belongs to this earlier delivery.

## Scope

This change reorganizes the Recruitment C1 screen, not its authority or storage.
At the starting revision, a verified assigned approver already saw their own
decision controls: the condition was a captured assignment plus an exact match
between the assignment's approver UUID and the authenticated actor UUID. There
was no missing-own-controls defect to repair.

The same conditions continue to control the screen. The server's authorization,
personal decision authority, named-administrator fallback, decision history,
reconciliation and legacy replacement rules are unchanged. No server, schema,
Approval Workflow or copied approval-engine file is changed.

## Presentation

- One compact row per approver, with Approver, Status, Decision, Review status,
  Decided on and a pending-administration menu.
- The assigned person's row offers Yes, Yes, Conditional and No choices, review
  status, a multiline-capable comment, Save my decision and the existing clear
  action. Saved decisions remain editable by their owner, with existing history.
- Other viewers see the saved decision or an Awaiting decision control. Its
  tooltip names the assigned person; it supports hover, focus and tap.
- Reassign and Remove are inside the pending row's menu, retaining their
  existing rights. Reassign opens a user picker; removal retains its confirmation.
  A pending legacy row retains its separate, reasoned replacement action.
- Decision history is a small action in each approver cell; its expanded content
  occupies space only when opened. The recorded previous/new values are unchanged.
- The summary shows the row count and the existing recorded-decision count.
- Add approver and Add approvers from B8 are the primary administrative actions.
  The B8 count comes from the existing server preview, not a client-side guess.
  The preview is fetched before opening the dialog to display that count, and is
  invalidated after changes. Its mutation and preview groups remain unchanged.
- The empty-state administrator fallback is a small link opening the existing
  form in a dialog. The server-supplied fallback permission remains authoritative;
  legacy rows never cause the screen to infer that an assignment set is empty.
- Legacy entries retain their historical identity text, with an information icon
  and “Recorded before sign-in verification.” Missing historical metadata is not
  rendered as repeated “Not recorded” values.

## Verification scope

Real-screen tests use the identity-guarded isolated test backend and synthetic
users/candidates, not the development database. They cover the assignee before
and after saving, another viewer seeing pending and decided rows, the pending
administration menu, B8's existing preview, both empty-state viewers, and both
textual and UUID-shaped legacy identities. Unit tests also cover View-only
decision owners, missing administrative rights and the legacy display.

The named full-run baseline, Company Forms manifest and actual TypeScript count
are reported in the closing report. Screenshots are generated under
`generated-artifacts/recruitment-section-browser/` and delivered separately;
generated evidence is not committed.

Development-data protection is checked by read-only before/after content
fingerprints and counts, not by assuming that isolated test configuration alone
proves the absence of writes.
