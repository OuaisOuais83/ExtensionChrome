# Phase 3: User Setup Required

**Generated:** 2026-11-30
**Phase:** 03-envoi-de-brief-entre-contacts
**Status:** Incomplete

Complete these items for the arrival e-mail (plan 03-05) to reach real mailboxes, and for the Vault master key (plan 03-09) that every send needs. Claude automated everything possible; these items require human access to the Resend dashboard and to the deployment. Tests and the local `dev-mailbox` transport need nothing.

## Environment Variables

| Status | Variable | Source | Add to |
|--------|----------|--------|--------|
| [ ] | `RESEND_API_KEY` | Already requested by phase 2 (plan 01-07): same key, no new one | `wrangler secret put RESEND_API_KEY` |
| [ ] | `EMAIL_FROM` | Already set by phase 2: address on the verified sending sub-domain | `wrangler.jsonc` vars |
| [ ] | `VAULT_KEYRING` | Generated at deploy time (plan 01-07) with `node apps/server/scripts/gen-keyring.ts`; keep a backup copy in the password manager (procedure: `03-VAULT-RUNBOOK.md`). Lost, every stored message becomes unreadable | `wrangler secret put VAULT_KEYRING` |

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

- [ ] **Remote migrations 0004 to 0006 and the hourly trigger** (plan 03-09)
  - Location: deployment terminal (plan 01-07), then Cloudflare → Workers & Pages → relay → Settings → Triggers
  - Set to: `wrangler d1 migrations apply relay-db --remote`; the cron `17 * * * *` is created by the deployment
  - Notes: assumption A8, confirm the production D1 accepts the triggers of migration 0006 (credit ledger). If it refuses them, remove the file `0006_credit_ledger_guard.sql`: the source-code rule that forbids changing the ledger stays the baseline protection

## Verification

```bash
# After deploy, send a brief between two test accounts, then check the row:
wrangler d1 execute <database> --remote --command "SELECT state, error_class FROM notification ORDER BY created_at DESC LIMIT 5"
```

Expected results:
- state `sent` with no error class; the recipient's mailbox shows « Nouveau message sur HopBrief » with one link.

```bash
# Production D1 accepts the ledger triggers (A8): both must be listed.
wrangler d1 execute relay-db --remote --command "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'credit_ledger%'"
# Vault: one key per wrap after any rotation (see 03-VAULT-RUNBOOK.md).
wrangler d1 execute relay-db --remote --command "SELECT key_ref, count(*) FROM message_key WHERE kind = 'kms' GROUP BY key_ref"
```

Expected results:
- `credit_ledger_no_update` and `credit_ledger_no_delete` listed; in `wrangler tail`, the hourly line `vault_rewrap` shows `remaining` and `orphaned` at 0.

---

**Once all items complete:** Mark status as "Complete" at top of file.
