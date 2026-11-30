# Phase 3: User Setup Required

**Generated:** 2026-11-30
**Phase:** 03-envoi-de-brief-entre-contacts
**Status:** Incomplete

Complete these items for the arrival e-mail (plan 03-05) to reach real mailboxes. Claude automated everything possible; these items require human access to the Resend dashboard. Tests and the local `dev-mailbox` transport need nothing.

## Environment Variables

| Status | Variable | Source | Add to |
|--------|----------|--------|--------|
| [ ] | `RESEND_API_KEY` | Already requested by phase 2 (plan 01-07): same key, no new one | `wrangler secret put RESEND_API_KEY` |
| [ ] | `EMAIL_FROM` | Already set by phase 2: address on the verified sending sub-domain | `wrangler.jsonc` vars |

## Dashboard Configuration

- [ ] **Verified sending domain**
  - Location: Resend → Domains
  - Set to: a dedicated sub-domain with SPF, DKIM and DMARC verified
  - Notes: protects the reputation of the transactional mails
- [ ] **Tracking off**
  - Location: Resend → Settings (tracking)
  - Set to: open and click tracking disabled for transactional e-mails
  - Notes: the arrival e-mail promises no tracking and carries exactly one link
- [ ] **Plan volume**
  - Location: Resend → Billing
  - Notes: the free plan allows 100 e-mails per day (research A9); sign-in codes and arrival e-mails share it

## Verification

```bash
# After deploy, send a brief between two test accounts, then check the row:
wrangler d1 execute <database> --remote --command "SELECT state, error_class FROM notification ORDER BY created_at DESC LIMIT 5"
```

Expected results:
- state `sent` with no error class; the recipient's mailbox shows « Nouveau message sur HopBrief » with one link.

---

**Once all items complete:** Mark status as "Complete" at top of file.
