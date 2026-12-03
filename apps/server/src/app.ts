// Default handler of the OAuthProvider: everything that is not /mcp, /token, /register or a
// discovery document. Mounts the consent page and keeps the plan-01 status page and 404.
import { generateSpikeCorpus, SPIKE_CORPUS_SIZES } from "@relay/shared";
import { type Context, Hono, type Next } from "hono";
import { createAuth, NO_MAIL } from "./auth/create-auth.ts";
import { readSession } from "./auth/internal.ts";
import {
  type AuthorizeBindings,
  authorizeGet,
  authorizePost,
} from "./authorize.tsx";
import {
  invitationConfigProblems,
  invitationsOpen,
} from "./core/invite/config.ts";
import { logEvent } from "./log.ts";
import { spikeToolsEnabled } from "./mcp/server.ts";
import { appareilsGet, retirerGet, retirerPost } from "./pages/appareils.tsx";
import { assistantGuideGet, assistantsHubGet } from "./pages/assistants.tsx";
import { bienvenueGet, bienvenuePost } from "./pages/bienvenue.tsx";
import {
  briefComposerGet,
  briefComposerPost,
} from "./pages/brief-composer.tsx";
import {
  confirmerCancelPost,
  confirmerGet,
  confirmerSendPost,
} from "./pages/confirmer.tsx";
import {
  connexionCodeGet,
  connexionCodePost,
  connexionEmailPost,
  connexionGet,
  connexionGoogleGet,
  deconnexionPost,
} from "./pages/connexion.tsx";
import {
  contactBlockGet,
  contactBlockPost,
  contactDeleteGet,
  contactDeletePost,
  contactGet,
  contactUnblockPost,
} from "./pages/contact-manage.tsx";
import {
  contactRequestConfirmPost,
  contactRequestGet,
  contactRequestRefusePost,
} from "./pages/contact-request.tsx";
import {
  contactsGet,
  invitationCreatePost,
  invitationLinkGet,
} from "./pages/contacts.tsx";
import {
  envoiGet,
  envoisGet,
  rappelerGet,
  rappelerPost,
  retirerSkillGet,
  retirerSkillPost,
} from "./pages/envois.tsx";
import { envoisEnAttenteGet } from "./pages/envois-en-attente.tsx";
import { installerGet } from "./pages/installer.tsx";
import {
  invitationAcceptPost,
  invitationGet,
  invitationRefusePost,
} from "./pages/invitation.tsx";
import {
  invitationsClosedResponse,
  inviteAcceptPost,
  inviteCodePost,
  inviteGet,
} from "./pages/invite.tsx";
import { invitationCodeGet, invitationCodePost } from "./pages/invite-code.tsx";
import {
  closedOutcomeGet,
  refuseGet,
  refusePost,
  reportGet,
  reportPost,
} from "./pages/invite-decline.tsx";
import {
  listeGet,
  listeMembresPost,
  listeRenommerPost,
  listeSupprimerGet,
  listeSupprimerPost,
  listesGet,
  listesPost,
} from "./pages/listes.tsx";
import {
  messageAcceptPost,
  messageActionsPost,
  messageGet,
  messageInstallPost,
  messageOriginalGet,
  messageProgressPost,
  messageReadOncePost,
  messageRefusePost,
} from "./pages/message.tsx";
import { messagesGet } from "./pages/messages.tsx";
import {
  abonnementsPost,
  desabonnementPost,
  essaiPost,
  notificationsGet,
  rappelsPost,
  toutDesactiverPost,
} from "./pages/notifications.tsx";
import {
  partagerGet,
  retirerInvitationGet,
  retirerInvitationPost,
} from "./pages/partager.tsx";
import { premiersPasGet } from "./pages/premiers-pas.tsx";
import { renderSecuritePage } from "./pages/securite.tsx";
import {
  skillGet,
  skillRemovedPost,
  skillsGet,
  skillZipGet,
} from "./pages/skill.tsx";
import { skillEnvoyerGet, skillEnvoyerPost } from "./pages/skill-envoyer.tsx";
import { renderSondePage } from "./pages/sonde.tsx";
import {
  getProbe,
  isAnthropicEgress,
  PROBE_ID_PATTERN,
  recordHit,
} from "./spike/image-probe.ts";
import { staticAssets } from "./static-assets.ts";
import { navContextMiddleware } from "./ui/nav-context.ts";
import { type NavState, renderStatus } from "./ui/page.tsx";
import { handleApparence, themeMiddleware } from "./ui/theme.tsx";

const TEXT_PLAIN = "text/plain; charset=utf-8";

const PROBE_FILE = /^([0-9a-f]{32})\.png$/;

// 1x1 transparent PNG, constant: the response never depends on the request.
const PIXEL_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

async function serveStatic(
  c: Context,
  next: Next,
): Promise<Response | undefined> {
  const response = await staticAssets.fetch(c.req.raw);
  if (response.status === 404) {
    await next();
    return undefined;
  }
  return response;
}

export const app = new Hono<{ Bindings: AuthorizeBindings }>();

// Navigation state of a public page: a failing session lookup must never take the page down,
// so any error reads as signed out.
async function navFor(c: Context): Promise<NavState> {
  try {
    const user = await readSession(c.env as Env, c.req.raw);
    return { signedIn: user !== null };
  } catch {
    return { signedIn: false };
  }
}

// Where a redirect answer points, resolved against the request URL; null for anything else.
function redirectTarget(response: Response, requestUrl: string): URL | null {
  const location = response.headers.get("Location");
  if (location === null) {
    return null;
  }
  try {
    return new URL(location, requestUrl);
  } catch {
    return null;
  }
}

// Browser navigations get the French status pages; every other client keeps plain text.
function wantsHtml(c: Context): boolean {
  return (c.req.header("Accept") ?? "").includes("text/html");
}

// Never renders or logs the error itself: it can carry request data or provider text. The
// status line of the request log still records the 500.
export function handleUnexpectedError(
  _error: Error,
  c: Context,
): Response | Promise<Response> {
  return wantsHtml(c)
    ? renderStatus(500, (c.env as Env).PRODUCT_NAME)
    : c.text("Erreur interne.", 500, { "Content-Type": TEXT_PLAIN });
}
app.onError(handleUnexpectedError);

// The gate of the invitation family (plan 06-04, UI-SPEC D69): while invitations are not open every
// request under /i/, /invitation and /invitation-fermee answers the closed page before any handler,
// before the navigation reads below and before any read of the database.
const invitationsGate = async (
  c: Context<{ Bindings: AuthorizeBindings }>,
  next: Next,
) => {
  if (invitationsOpen(c.env)) {
    await next();
    return;
  }
  logEvent({
    event: "invitation_config",
    configProblem: invitationConfigProblems(c.env)[0] ?? "flag_off",
  });
  return invitationsClosedResponse(c.env);
};
app.use("/i/*", invitationsGate);
app.use("/invitation", invitationsGate);
app.use("/invitation-fermee", invitationsGate);

// The theme of the visitor (cookie only, nothing read from the session or the database), before
// the navigation facts and before any page route (plan 07-03, UI-SPEC D95 and D114).
app.use("*", themeMiddleware);

// The request-scoped facts of the shared navigation (the held sends that wait for the person),
// read once for every HTML page and before any page route (plan 04-09, decision R16).
app.use("*", navContextMiddleware);

// The front door is the install guide. Fixed relative target, no user input.
app.get("/", (c) => c.redirect("/installer", 302));
// The theme choice of the footer form: same-origin check, a 303 back to a safe path of this site
// and the cookie. No session is needed (plan 07-03, UI-SPEC P59).
app.post("/apparence", (c) =>
  handleApparence(c.req.raw, c.env.PUBLIC_BASE_URL, () =>
    renderStatus(403, c.env.PRODUCT_NAME),
  ),
);
app.get("/installer", installerGet);
// The guides to use the service with ChatGPT and with Le Chat (plan 11-05, D173 to D175): public,
// in the app shell, no nav item. Fixed paths: any other path under /assistants is the 404 below.
app.get("/assistants", assistantsHubGet);
app.get("/assistants/chatgpt", (c) => assistantGuideGet(c, "chatgpt"));
app.get("/assistants/le-chat", (c) => assistantGuideGet(c, "le-chat"));
// Same-origin static files bundled in the Worker (stylesheet, fonts, favicon, installer
// screenshots when present). Exact paths only: any other path falls through to the 404 below.
app.get("/assets/*", serveStatic);
app.get("/installer/*", serveStatic);
// Connected Claudes and the revoke confirmation (plan 02-07). GET never changes state; the POST
// checks the same origin and takes the user from the session only.
app.get("/appareils", appareilsGet);
app.get("/appareils/:grantId/retirer", retirerGet);
app.post("/appareils/:grantId/retirer", retirerPost);
// The notifications settings page (plan 04.1-03). GET never changes state; the POST checks the
// same origin first, then the session, and takes the user from the session only.
app.get("/notifications", notificationsGet);
app.post("/notifications/rappels", rappelsPost);
// Browser notifications (plan 04.1-05): the subscription route takes JSON from the page script,
// the three others are plain forms; every one checks the same origin first.
app.post("/notifications/abonnements", abonnementsPost);
app.post("/notifications/desabonnement", desabonnementPost);
app.post("/notifications/essai", essaiPost);
app.post("/notifications/tout-desactiver", toutDesactiverPost);
// Contact book and invitation link (plan 03-06). The link page consumes its one-time ticket on
// the first GET (documented exception); every POST checks the same origin first.
app.get("/contacts", contactsGet);
app.post("/contacts/invitations", invitationCreatePost);
app.get("/contacts/invitations/lien/:ticket", invitationLinkGet);
// The inviter's side of a request (plan 03-07): GET shows who accepted and never writes;
// confirming creates the two contact rows, refusing creates nothing; both are POSTs.
app.get("/contacts/demandes/:id", contactRequestGet);
app.post("/contacts/demandes/:id/confirmer", contactRequestConfirmPost);
app.post("/contacts/demandes/:id/refuser", contactRequestRefusePost);
// One contact (plan 05-05, UI-SPEC P25 to P28): its page, the two confirmations for deleting and
// blocking, and the unblock. GET never changes state; every POST checks the same origin first and
// takes the owner from the session only. Mounted after the /contacts/demandes routes so that a
// literal segment keeps its meaning; the id is never trusted, the owner is in each statement.
app.get("/contacts/:id", contactGet);
app.get("/contacts/:id/supprimer", contactDeleteGet);
app.post("/contacts/:id/supprimer", contactDeletePost);
app.get("/contacts/:id/bloquer", contactBlockGet);
app.post("/contacts/:id/bloquer", contactBlockPost);
app.post("/contacts/:id/debloquer", contactUnblockPost);
// The invitee's side: GET shows who invites and never writes; accept and refuse are POSTs.
app.get("/invitations/:token", invitationGet);
app.post("/invitations/:token/accepter", invitationAcceptPost);
app.post("/invitations/:token/refuser", invitationRefusePost);
// The link of an invitation that holds a brief (plan 06-03, UI-SPEC P33): GET and HEAD never write
// (scanners and previews open links); the code request and the acceptance are POSTs that check
// the same origin first. Hono answers HEAD with the status and headers of the GET route.
app.get("/i/:token", inviteGet);
app.post("/i/:token/code", inviteCodePost);
app.post("/i/:token/accepter", inviteAcceptPost);
// The way out of a link, for anyone holding it (plan 06-06, UI-SPEC P37, P38, P40): GET never
// writes, each POST checks the same origin first, and the outcome page reads no invitation.
app.get("/i/:token/refuser", refuseGet);
app.post("/i/:token/refuser", refusePost);
app.get("/i/:token/signaler", reportGet);
app.post("/i/:token/signaler", reportPost);
app.get("/invitation-fermee", closedOutcomeGet);
// The backup code of a link that does not open (plan 06-05, UI-SPEC P39): GET never writes, POST is
// same-origin and limited per client address before the lookup. Behind the closed-flag gate above.
app.get("/invitation", invitationCodeGet);
app.post("/invitation", invitationCodePost);
// The sender's share page of an invitation and its retire confirmation (plan 06-08, UI-SPEC P42,
// P43): GET never writes, the POST checks the same origin first, the sender comes from the session
// and is part of every statement. Not behind the closed-flag gate: the sender still sees their rows.
app.get("/partager/:id", partagerGet);
app.get("/partager/:id/retirer", retirerInvitationGet);
app.post("/partager/:id/retirer", retirerInvitationPost);
// The invited person's first steps (plan 06-10, UI-SPEC P36): where the acceptance lands. GET never
// writes; the claimer only, every other id is the uniform 404. Not behind the closed-flag gate: the
// person is a member now.
app.get("/premiers-pas/:id", premiersPasGet);
// Message page of the recipient (plan 03-01). GET never changes state; the two POSTs check the
// same origin first and take the user from the session only.
// The inbox and the send counter (plan 03-08). The file route comes before the page route.
app.get("/messages", messagesGet);
app.get("/messages/:id/original.md", messageOriginalGet);
app.get("/messages/:id", messageGet);
app.post("/messages/:id/accepter", messageAcceptPost);
app.post("/messages/:id/refuser", messageRefusePost);
app.post("/messages/:id/installer", messageInstallPost);
// The single read of a read-once brief (plan 10-05): a same-origin POST, the only consumption.
app.post("/messages/:id/lire", messageReadOncePost);
// The actions of a brief (plan 10-10, F8, G20): the recipient ticks them and decides whether the
// sender sees the progress, on the web only; same-origin POSTs, no tool reaches either.
app.post("/messages/:id/actions", messageActionsPost);
app.post("/messages/:id/avancement", messageProgressPost);
// Outbound confirmation of a held send (plan 04-01, UI-SPEC D25). GET never changes state; the
// two POSTs check the same origin first and take the user from the session only.
app.get("/confirmer/:id", confirmerGet);
// The list of held sends: the way to every open request that does not go through a link written
// by Claude (plan 04-09, UI-SPEC D26).
app.get("/envois-en-attente", envoisEnAttenteGet);
app.post("/confirmer/:id/envoyer", confirmerSendPost);
app.post("/confirmer/:id/annuler", confirmerCancelPost);
// The sender's pages (plan 05-01, UI-SPEC D37): what they sent, one sent message, and the recall.
// GET never changes state; the POST checks the same origin first and takes the sender from the
// session only (the id in the path is never trusted: the sender is in the statement's WHERE).
app.get("/envois", envoisGet);
app.get("/envois/:id", envoiGet);
app.get("/envois/:id/rappeler", rappelerGet);
app.post("/envois/:id/rappeler", rappelerPost);
// The withdrawal of a skill by its sender (plan 09-09, UI-SPEC P83): a confirmation page and a
// same-origin POST. A brief and a reply keep « Rappeler ».
app.get("/envois/:id/retirer", retirerSkillGet);
app.post("/envois/:id/retirer", retirerSkillPost);
// The list of the skills the person installed (plan 09-07, UI-SPEC P71): GET never writes.
app.get("/skills", skillsGet);
// The send lists (plan 10-08, UI-SPEC P85 to P87): the owner's pages and their POSTs. GET never writes;
// every POST checks the same origin, then the session, and takes the owner from the session only, so
// another person's list is the 404 page. No navigation item: the entry is a link on /contacts.
app.get("/listes", listesGet);
app.post("/listes", listesPost);
app.get("/listes/:id", listeGet);
app.post("/listes/:id/membres", listeMembresPost);
app.post("/listes/:id/renommer", listeRenommerPost);
app.get("/listes/:id/supprimer", listeSupprimerGet);
app.post("/listes/:id/supprimer", listeSupprimerPost);
// The web deposit of a skill (plan 09-05, UI-SPEC P72, P73): GET never writes; the POST checks the
// same origin first, bounds the body before parsing, and only creates a held request that the person
// confirms on /confirmer/:id. Registered before any /skills/:id route (the literal segment wins).
app.get("/briefs/nouveau", briefComposerGet);
app.post("/briefs/nouveau", briefComposerPost);
app.get("/skills/envoyer", skillEnvoyerGet);
app.post("/skills/envoyer", skillEnvoyerPost);
app.get("/skills/:id", skillGet);
app.get("/skills/:id/telecharger", skillZipGet);
// « Marquer comme retirée de mon Claude » (plan 09-08, P79): the person's own act, same-origin, checkbox required.
app.post("/skills/:id/retiree", skillRemovedPost);
// Public confidentiality page; both paths serve the same page, no redirect.
app.get("/securite", async (c) => renderSecuritePage(c.env, await navFor(c)));
app.get("/security", async (c) => renderSecuritePage(c.env, await navFor(c)));
// Sign-in by e-mail code (plan 02-03). Writes check the same origin before any state change.
app.get("/connexion", connexionGet);
app.post("/connexion/email", connexionEmailPost);
app.get("/connexion/code", connexionCodeGet);
app.post("/connexion/code", connexionCodePost);
app.get("/connexion/google", connexionGoogleGet);
// The only Better Auth endpoint reachable from outside: the browser comes back from Google here
// (a top-level GET, so no session and no same-origin check; the library validates the state
// cookie and PKCE). Every other /api/auth path is closed: our pages reach the library only
// through callAuth, after their own checks.
app.get("/api/auth/callback/google", async (c) => {
  const response = await createAuth(c.env, NO_MAIL).handler(c.req.raw);
  const target = redirectTarget(response, c.req.url);
  const refused = target === null || target.pathname !== "/bienvenue";
  logEvent({
    event: "signin",
    signinStep: refused ? "google_refused" : "google_accepted",
  });
  // A failure the library cannot attribute to a destination (unknown state, no state) is sent
  // to its own error page under /api/auth, which is closed: bring the visitor to the sign-in
  // page with the generic Google sentence instead.
  if (
    target?.pathname.startsWith("/api/auth/") ||
    (response.status >= 400 && target === null)
  ) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/connexion?erreur=google",
        "Cache-Control": "no-store",
      },
    });
  }
  return response;
});
app.all("/api/auth/*", async (c) =>
  wantsHtml(c)
    ? renderStatus(404, c.env.PRODUCT_NAME, { nav: await navFor(c) })
    : c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN }),
);
app.get("/bienvenue", bienvenueGet);
app.post("/bienvenue", bienvenuePost);
app.post("/deconnexion", deconnexionPost);
app.get("/authorize", authorizeGet);
app.post("/authorize", authorizePost);
// Public probe image. Only an existing row is updated; the query string is ignored and the
// origin is reduced to a boolean class before it reaches the database.
app.get("/p/:file", async (c, next) => {
  // Spike route (plan 01-07 measurements only): the plain catch-all 404 unless SPIKE_TOOLS is on.
  if (!spikeToolsEnabled(c.env)) {
    return next();
  }
  const match = PROBE_FILE.exec(c.req.param("file"));
  if (!match?.[1]) {
    return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
  }
  await recordHit(
    c.env.DB,
    match[1],
    isAnthropicEgress(c.req.header("CF-Connecting-IP")),
  );
  return new Response(PIXEL_PNG, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
// Owner-facing result of a probe, read from D1. The id is validated before any lookup.
app.get("/spike/sonde/:id", async (c, next) => {
  if (!spikeToolsEnabled(c.env)) {
    return next();
  }
  const id = c.req.param("id");
  const probe = PROBE_ID_PATTERN.test(id) ? await getProbe(c.env.DB, id) : null;
  if (!probe) {
    return c.text("Sonde inconnue.", 404, { "Content-Type": TEXT_PLAIN });
  }
  return renderSondePage(probe, c.env.PRODUCT_NAME);
});
// Public reference corpora for the argument-fidelity spike: open on a phone, select all, copy,
// paste into Claude. Only the three pinned sizes exist; the body is generated, never stored.
app.get("/spike/corpus/:size", (c, next) => {
  if (!spikeToolsEnabled(c.env)) {
    return next();
  }
  const size = SPIKE_CORPUS_SIZES.find(
    (candidate) => String(candidate) === c.req.param("size"),
  );
  if (size === undefined) {
    return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
  }
  return c.text(generateSpikeCorpus(size), 200, {
    "Content-Type": TEXT_PLAIN,
    "Cache-Control": "public, max-age=86400",
  });
});
app.all("*", async (c) => {
  if (wantsHtml(c)) {
    return renderStatus(404, c.env.PRODUCT_NAME, { nav: await navFor(c) });
  }
  return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
});
