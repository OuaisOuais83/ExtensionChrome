---
phase: 03-envoi-de-brief-entre-contacts
plan: 05
subsystem: notifications
tags: [email, outbox, throttle, waitUntil, resend, idempotency, open-redirect, sign-in]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: sendMessage use case and one-batch write (03-01, 03-03), log seam with the notification event (03-02), resolver and tool surface (03-04), notification table (migration 0004)
  - phase: 02-comptes-et-connexion
    provides: EmailSender and selectSender, buildSignInMail style, safeNext and the /connexion page
provides:
  - "notificationId, notificationStatement, readNotification, dispatchNotification (src/core/notify.ts): an outbox row written in the send batch, state computed inside the INSERT, claimed and sent after the answer, never throws"
  - "buildMessageReceivedMail (src/email/notifications.ts): UI-SPEC P17 copy, one link, no sender free text, no image, no tracking"
  - "MailMessage.idempotencyKey and the Resend Idempotency-Key header (sender.ts); escapeHtml exported"
  - "McpExtra.waitUntil carried handler -> server -> send tool; SendResult success gains notification"
  - "next allow-list extended to /contacts, /messages, /messages/msg_<22>, /invitations/<43>, /contacts/demandes/inv_<22>; four /connexion context sentences"
affects: [03-06, 03-07, 03-08, 03-09, 03-10, phase-5-sweep]

actuals:
  tokens: 40000
  tasks: 2
  commits: 4
plan_head_before: 9b1d3bbe8a4a238e81e928375d59cc305681f77e
plan_head_after: c05f9b111c723fcb2cbafd6d17542e77f706c09d
commits: 4

tech-stack:
  added: []
  patterns:
    - "Outbox row in the same D1 batch as the event; its state (pending or suppressed) is computed by CASE inside the INSERT ... SELECT, so racing sends see each other"
    - "Claim by conditional UPDATE ... RETURNING kind; a repeat, a race or a suppressed row finds nothing to claim"
    - "Error classes are an enum (transport_invalid, send_failed, data_missing, kind_unsupported); provider text and addresses never reach a row or a log line"
    - "Background work through the Worker ExecutionContext handed down in McpExtra, never awaited by the tool"

key-files:
  created:
    - apps/server/src/core/notify.ts
    - apps/server/src/email/notifications.ts
    - apps/server/test/message-notify.test.ts
    - .planning/phases/03-envoi-de-brief-entre-contacts/03-USER-SETUP.md
  modified:
    - apps/server/src/email/sender.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/handler.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/src/pages/connexion.tsx
    - apps/server/test/next-url.test.ts
    - apps/server/test/auth-signin.test.ts

key-decisions:
  - "The notification row is read back after the batch and dispatched only when its state is pending, for a first send and for a repeat alike: the claim makes a second dispatch harmless and lets a retry recover a row whose first dispatch never ran"
  - "The send tool's deps.env becomes the full Env (the mail transport needs it); the tool still never depends on the e-mail outcome"
  - "Every selectSender failure (unknown, non-local, unconfigured transport) maps to error_class transport_invalid"
  - "The context sentence of /connexion is derived from the validated next only; the code page has no context area, so it carries none"
  - "contact_request and contact_confirmed rows are accepted by the statement (parent check on contact_invitation, never throttled) but dispatch marks them failed kind_unsupported until 03-07 adds their builders"

requirements-completed: [RECV-01]

coverage:
  - id: D1
    description: "A delivered brief sends the recipient one factual e-mail: subject with the product name, the sender's verified address, the size, exactly one link on our host, the not-included sentence; no title, excerpt, display name, image or tracking"
    requirement: RECV-01
    verification:
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#sends one factual e-mail with the verified address, the size and one link"
        status: pass
      - kind: unit
        ref: "apps/server/test/message-notify.test.ts#buildMessageReceivedMail"
        status: pass
    human_judgment: false
  - id: D2
    description: "The e-mail is an outbox row written in the send batch and sent after the answer; a duplicate send, or two racing dispatches, never send a second e-mail"
    requirement: RECV-01
    verification:
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#adds no notification and no e-mail for a duplicate send"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#sends once when two dispatches race for the same row"
        status: pass
    human_judgment: false
  - id: D3
    description: "Anti-bombing: one e-mail per sender and recipient per 10 minutes, ten per hour per recipient; a throttled e-mail is suppressed and the message stays delivered"
    requirement: RECV-01
    verification:
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#suppresses a second brief from the same sender within 10 minutes, then sends after"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#suppresses the eleventh notification of one recipient within an hour"
        status: pass
    human_judgment: false
  - id: D4
    description: "A provider error or a misconfigured transport marks the row failed with an error class only; the message stays delivered and its page opens; no provider text or address reaches a log line; Resend receives Idempotency-Key equal to the notification id"
    requirement: RECV-01
    verification:
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#marks the row failed on a provider error, keeps the message readable, logs no provider text"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#sends through Resend with the notification id as Idempotency-Key"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts#marks the row failed with transport_invalid for an unknown transport"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every phase-3 link comes back to its page after sign-in: the allow-list accepts exactly the five destinations with their identifier formats, refuses suffixes, queries and traversal, and /connexion shows the matching sentence; named and unnamed accounts land on the path"
    requirement: RECV-01
    verification:
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext accepts the phase-3 destinations"
        status: pass
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext refuses what only looks like a phase-3 destination"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#GET /connexion context sentences of phase 3"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#sign-in returns to a phase-3 destination"
        status: pass
    human_judgment: false
  - id: D6
    description: "A real mailbox receives the e-mail from the verified sending domain without landing in spam, and a mail client or security gateway does not alter the link"
    verification: []
    human_judgment: true
    rationale: "Deliverability (SPF, DKIM, DMARC, sub-domain reputation) and gateway link rewriting cannot be asserted against the test transport; they need the real Resend domain and a mailbox (USER-SETUP)"

duration: 9min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 05: Arrival e-mail and sign-in return path Summary

**One factual, throttled, idempotent e-mail tells the recipient a brief arrived (verified sender address, size, one link), sent after the tool answered through a D1 outbox row, and every phase-3 link now survives sign-in with a sentence that says why.**

## Performance

- **Duration:** 9 min (start 16:15 UTC, end 16:25 UTC)
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 12 planned files plus the phase USER-SETUP.md

## Accomplishments

- `notificationStatement` appends an `INSERT OR IGNORE ... SELECT` to the send batch. Its state is a `CASE` inside the statement: `suppressed` when a same-pair row in pending, sending or sent exists within 10 minutes, or when the recipient already has 10 within an hour; otherwise `pending`. A `WHERE EXISTS` on the parent row means an ignored message never leaves a notification.
- `dispatchNotification` runs in `waitUntil` after the answer: claim (`UPDATE ... RETURNING kind` on `pending`), resolve both addresses from `"user"` at send time, build the mail, send with `idempotencyKey = notification id`, mark `sent` or `failed` with an error class. It never throws and logs `notification` outcomes with kind and transport only.
- The mail copy follows UI-SPEC P17 to the sentence, text and HTML, singular rule and U+00A0 thousands, exactly one `href`, no image.
- `McpExtra.waitUntil` goes from the Worker `ExecutionContext` through `handler.ts` and `server.ts` to the send tool, which dispatches only when the read-back row is `pending`.
- `safeNext` accepts five more destinations with anchored identifier formats; `/connexion` derives one info Alert from the validated value.

## Task Commits

1. Task 1 RED: `1b3df09` test(03-05): arrival e-mail outbox, throttle and failure contracts
2. Task 1 GREEN: `adb699e` feat(03-05): arrival e-mail through a throttled, idempotent notification outbox
3. Task 2 RED: `a0909e3` test(03-05): next allow-list and sign-in context for phase-3 links
4. Task 2 GREEN: `c05f9b1` feat(03-05): phase-3 links return to their page after sign-in

`plan_head_before..plan_head_after` counts 5 commits because a phase-4 planning commit (`73fe46e`) landed on the branch concurrently; the plan's own commits are the four above (`git log --grep "(03-05)"`).

## Deviations from Plan

None - plan executed exactly as written.

Notes that are not deviations:
- The plan's behavior text quotes the subject « Nouveau message sur Relay »; tests build it from `env.PRODUCT_NAME` (orchestrator rule), so it reads « Nouveau message sur HopBrief » in this repository.
- The plan says the recipient « can still open /messages/<id> » after a failed e-mail; that page already exists from 03-01, so the test opens it for real (status 200).
- The tool-level assertion « the tool result is still a success » is covered by construction: the tool answers before `dispatchNotification` runs (never awaited), and the failure tests drive `dispatchNotification` directly with a failing Resend or an unknown transport, which the real `/mcp` endpoint cannot be configured to do per test.
- Task 1 and Task 2 RED commits fail in different ways (missing module versus assertions); both are genuine failing states.

## Known Stubs

- `contact_request` and `contact_confirmed` rows are accepted by `notificationStatement` but `dispatchNotification` marks them `failed` with `kind_unsupported` until plan 03-07 adds their mail builders. Intentional and resolved by 03-07; nothing writes those rows yet.

## Threat Flags

None beyond the plan's threat model. T-03-25 to T-03-30 are mitigated and tested (hrefs and URLs counted, no sender text, throttle in the INSERT, error classes only, claim plus Idempotency-Key, anchored allow-list).

## Issues Encountered

None.

## User Setup Required

External service configuration is needed for real delivery: see `03-USER-SETUP.md` (same Resend key and domain as phase 2; verified sub-domain, tracking off, volume check).

## Next Phase Readiness

Ready for 03-06. 03-07 adds the contact e-mail builders and wires `notificationStatement` into the invitation batches (parent check on `contact_invitation` already in place).

## Self-Check: PASSED

Created files exist, the four commits are ancestors of HEAD, all acceptance greps pass (1, 1, 1, 5, 2, 0 and the Task 2 greps 1, 2, 1, 4), full suite 529 passed, typecheck and Biome clean.
