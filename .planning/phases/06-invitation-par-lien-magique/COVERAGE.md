# API Coverage — Phase 6 (SDK MCP serveur, Better Auth emailOTP, EmailSender/Resend, D1, WebCrypto, Cron Triggers, liens WhatsApp et mailto)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Surfaces touched by plans 06-01 to 06-12: `@modelcontextprotocol/server` 2.4.0 (one tool changed under a flag: `send_message`), Better Auth 1.7.28 `emailOTP` through the phase-2 `callAuth` seam (code request and verification, reused unchanged), the phase-2 `EmailSender` (Resend in production; two invitation variants of existing phase-3 kinds, no new kind), Cloudflare D1 (statements and batches, two migrations), WebCrypto in workerd (HMAC, digest, random; encryption stays inside the Vault), Cloudflare Cron Triggers (the existing hourly handler gains steps), and two link formats the sender's own device opens (WhatsApp click-to-chat, `mailto:`). No package is added. The detector fired on the word « API » in the deferred « WhatsApp Business API » row; that API is not integrated (row below).

| capability | decision | reason |
|---|---|---|
| mcp-server: registerTool input schema (to_email, flag-dependent) | INTEGRATE | |
| mcp-server: tool description (flag-dependent sentence) | INTEGRATE | |
| mcp-server: outputSchema and structuredContent (status invitation) | INTEGRATE | |
| mcp-server: isError results (fixed texts with codes) | INTEGRATE | |
| mcp-server: tools/list golden surfaces (flag off and on) | INTEGRATE | |
| mcp-server: new tool for invitations (list, retire, confirm) | OPT-OUT | explicitly out of scope: no tool may accept, confirm or retire (RECV-03 spirit, UI-SPEC D56/D67: decisions are made on the web) |
| mcp-server: file transfer extension for invitation attachments | OPT-OUT | explicitly out of scope: research « Deferred Ideas » (attachments in invitations), directory-only feature |
| better-auth emailOTP: send-verification-otp (type sign-in) | INTEGRATE | |
| better-auth emailOTP: sign-in verification and account creation at first verify | INTEGRATE | reused through the phase-2 code page (UI-SPEC D58) |
| better-auth: session read (getSession) | INTEGRATE | |
| better-auth: social sign-in (Google) from the landing | INTEGRATE | phase-2 route with next=/i/<token> when configured |
| better-auth: magic-link plugin | OPT-OUT | not needed: the invitation link is never a credential (research Pattern 3) |
| better-auth: invitation-scoped OTP or custom user creation | OPT-OUT | not needed: duplicates phase 2 (research Open Question 2, D58) |
| email-sender: sign-in code to the invitee (requested by the invitee) | INTEGRATE | |
| email-sender: contact_request invitation variant | INTEGRATE | |
| email-sender: contact_confirmed invitation variant | INTEGRATE | |
| email-sender: platform-sent invitation e-mail to an unproven address | OPT-OUT | out of scope (ROADMAP SC1): never e-mail an address that has not proven itself; the post-proof contact_confirmed variant is the phase-3 kind (06-10) |
| d1: prepare/bind/first/all/run | INTEGRATE | |
| d1: batch as transaction (claim, release, refusal, creation with caps) | INTEGRATE | |
| d1: migrations (0012 new tables, 0013 pending_send rebuild) | INTEGRATE | |
| d1: interactive transactions | OPT-OUT | not available on D1; every multi-statement change is one guarded batch |
| webcrypto: HMAC-SHA-256 sign (token, code, address, IP keys) | INTEGRATE | |
| webcrypto: SHA-256 digest (stored hashes) | INTEGRATE | |
| webcrypto: getRandomValues (ids, request token hashes) | INTEGRATE | |
| webcrypto: AES-GCM encrypt/decrypt of held briefs | INTEGRATE | only through the phase-3 Vault seal/open/rewrapKey (Vault monopoly) |
| cron-triggers: hourly scheduled handler (expiry, erasure, purge, rewrap) | INTEGRATE | |
| whatsapp click-to-chat: wa.me/?text= (no number) | INTEGRATE | |
| whatsapp click-to-chat: wa.me/<number> | OPT-OUT | not needed: the service never knows the invitee's phone number |
| whatsapp business api | OPT-OUT | explicitly out of scope: research « Deferred Ideas » and STACK « What NOT to Use » |
| mailto: subject and body without recipient | INTEGRATE | |
| mailto: recipient field | OPT-OUT | not possible by design: the clear address is never stored (UI-SPEC D59) |
