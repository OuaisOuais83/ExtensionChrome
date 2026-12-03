// Route-by-route proof of the content-driven copy policy (plan 08-07, UI-SPEC D130 and D131,
// roadmap criteria 4 and 5). The GET routes registered on the app are read from `app.routes`; every
// one is either covered by at least one fixture state below or excluded with a reason, so a future
// route cannot reach production without being placed in one table or the other. For every covered
// state the triple equivalence is checked: the page holds a copy button, its policy is exactly
// CSP_COPY and it carries exactly one deferred copier script, all three or none. The pages with
// their own policy (/notifications, /authorize) keep it and never carry the copier; /confirmer/:id
// (the exfiltration decision page) keeps CSP_PAGE and no script in every state.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import {
  CSP_AUTHORIZE,
  CSP_COPY,
  CSP_NOTIFICATIONS,
  CSP_PAGE,
} from "../src/ui/page.tsx";
import {
  authorizeAndApprove,
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  pkcePair,
  registerClient,
  signInTestUser,
  startAuthorize,
} from "./helpers/oauth-flow.ts";
import { callTool, sampleBrief } from "./helpers/phase3.ts";
import {
  buildJourney,
  type Journey,
  person,
} from "./helpers/phase3-journey.ts";
import {
  buildHeldJourney,
  type HeldJourney,
} from "./helpers/phase4-journey.ts";
import { recallOnWeb } from "./helpers/phase5.ts";
import {
  browse,
  buildPhase5Journey,
  type Phase5Journey,
} from "./helpers/phase5-journey.ts";
import {
  buildPhase6World,
  type Phase6World,
} from "./helpers/phase6-journey.ts";
import { heldReply, replyPair, sentReply } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOnWeb,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { briefPair, listOf } from "./helpers/phase10.ts";
import { freshEmail, freshIp, post } from "./helpers/signin.ts";

const COPIER_TAG = '<script src="/assets/copier.js" defer=""></script>';
const COPY_BUTTON = /<button\b[^>]*\sdata-copier="/;
const UNKNOWN_MESSAGE = "msg_AAAAAAAAAAAAAAAAAAAAAA";
const UNKNOWN_CONFIRMATION = "f".repeat(32);

// The routes that are not HTML pages of the application (or hold no page of their own), with the
// reason each is outside the page policy. Anything else registered must be covered below.
const EXCLUDED: Readonly<Record<string, string>> = {
  "/": "a 302 to /installer, no page",
  "/assets/*": "static files with their own headers (copier.js included)",
  "/installer/*": "static installer screenshots with their own headers",
  "/api/auth/callback/google":
    "the identity provider callback: a redirect, never a page",
  "/p/:file": "static page files of the probe, own policy",
  "/spike/sonde/:id": "text probe of the argument-fidelity spike, not a page",
  "/spike/corpus/:size": "generated text corpus of the spike, not a page",
  "/messages/:id/original.md": "a file download with its own headers",
  "/skills/:id/telecharger":
    "the archive of an installed skill: application/zip with its own headers (asserted in skill-install.test.ts)",
  "/connexion/google": "a redirect to the identity provider, no page",
};

interface World {
  journey: Journey;
  held: HeldJourney;
  p5: Phase5Journey;
  p6: Phase6World;
  signedIn: string;
  unnamed: string;
  grantId: string;
  reply: { a: string; b: string; delivered: string; accepted: string };
  recalledReply: string;
  heldReply: string;
  ticketPath: string;
  // Phase 10 (plan 10-05): a read-once brief accepted and unread, one already read (cookie of the
  // reader | message id).
  readOnce: { unread: string; consumed: string };
  // Phase 10 (plan 10-07): a chain of versions. `decision` is a delivered version 2 (its decision
  // page), `superseded` the delivered version 1 of another chain whose newer version is open, `erased`
  // a version 1 whose text an acceptance erased, `accepted` the accepted version 2 of that chain
  // (reading page); `a` and `b` are the cookies of the sender and the recipient.
  version: {
    a: string;
    b: string;
    erasedB: string;
    decision: string;
    superseded: string;
    erased: string;
    accepted: string;
  };
  // Phase 10 (plan 10-08): the owner of a send list (cookie) with its list id, and a stranger's cookie.
  lists: { owner: string; listId: string; stranger: string };
  // Phase 9 (plan 09-06): a delivered skill (the preview), an installed one (the short message page
  // and the skill page) and one marked removed.
  skill: {
    a: string;
    b: string;
    delivered: string;
    installedMessage: string;
    installedSender: string;
    installed: string;
    removed: string;
    // The held send of the owner of an active install (plan 09-08): the /confirmer notice of D144.
    heldNotice: string;
    // Plan 09-09: a new version waiting for its reader (cookie|message id), an install replaced by
    // a newer version (cookie|install id), and a skill its sender withdrew (cookie|message id).
    version: string;
    replaced: string;
    withdrawn: string;
  };
}

interface Row {
  route: string;
  state: string;
  // The expected policy of the page: the copy policy, the page policy or one of the two others.
  policy: "copy" | "page" | "notifications" | "authorize";
  status: number;
  load: (w: World) => Promise<{ response: Response; html: string }>;
}

const get =
  (path: (w: World) => string, cookie?: (w: World) => string | undefined) =>
  async (w: World) => {
    const { response, html } = await browse(path(w), cookie?.(w));
    return { response, html };
  };

function row(
  route: string,
  state: string,
  policy: Row["policy"],
  status: number,
  load: Row["load"],
): Row {
  return { route, state, policy, status, load };
}

// The expected copy routes, in one place: a route is a copy route when at least one of its states
// carries a copy button. The table below must agree with the rows (checked in the last test).
const COPY_ROUTES = [
  "/installer",
  "/assistants/chatgpt",
  "/assistants/le-chat",
  "/messages",
  "/messages/:id",
  "/skills/:id",
  "/envois/:id",
  "/contacts/invitations/lien/:ticket",
  "/premiers-pas/:id",
  "/partager/:id",
] as const;

function rows(): Row[] {
  const out: Row[] = [];
  const add = (
    route: string,
    state: string,
    policy: Row["policy"],
    status: number,
    load: Row["load"],
  ) => out.push(row(route, state, policy, status, load));

  // Signed out and public pages.
  add(
    "/installer",
    "signed out",
    "copy",
    200,
    get(() => "/installer"),
  );
  add(
    "/installer",
    "signed in",
    "copy",
    200,
    get(
      () => "/installer",
      (w) => w.signedIn,
    ),
  );
  // Phase 11 (plan 11-05, D173-D175): the hub holds no copy field (page policy, no script); each
  // guide holds one copy field (the connector address) and so the copy policy and the one copier.
  add(
    "/assistants",
    "signed out",
    "page",
    200,
    get(() => "/assistants"),
  );
  add(
    "/assistants",
    "signed in",
    "page",
    200,
    get(
      () => "/assistants",
      (w) => w.signedIn,
    ),
  );
  for (const guide of ["chatgpt", "le-chat"]) {
    add(
      `/assistants/${guide}`,
      "signed out",
      "copy",
      200,
      get(() => `/assistants/${guide}`),
    );
    add(
      `/assistants/${guide}`,
      "signed in",
      "copy",
      200,
      get(
        () => `/assistants/${guide}`,
        (w) => w.signedIn,
      ),
    );
  }
  add(
    "/connexion",
    "signed out",
    "page",
    200,
    get(() => "/connexion"),
  );
  add("/connexion/code", "after asking for a code", "page", 200, async () => {
    const response = await post(
      "/connexion/email",
      { email: freshEmail("cc-code"), next: "/installer" },
      { ip: freshIp() },
    );
    return { response, html: await response.text() };
  });
  add(
    "/bienvenue",
    "a name to choose",
    "page",
    200,
    get(
      () => "/bienvenue?next=%2Finstaller",
      (w) => w.unnamed,
    ),
  );
  add(
    "/securite",
    "signed out",
    "page",
    200,
    get(() => "/securite"),
  );
  add(
    "/security",
    "signed out",
    "page",
    200,
    get(() => "/security"),
  );
  add("/authorize", "consent", "authorize", 200, async (w) => {
    const { client } = await registerClient([CLAUDE_CALLBACK], "Claude (test)");
    const { challenge } = await pkcePair();
    const start = await startAuthorize(
      {
        clientId: client.client_id,
        redirectUri: CLAUDE_CALLBACK,
        challenge,
        state: "copy-csp",
      },
      { session: w.signedIn },
    );
    return {
      response: new Response(start.html, {
        status: start.status,
        headers: start.headers,
      }),
      html: start.html,
    };
  });
  add(
    "/notifications",
    "signed in",
    "notifications",
    200,
    get(
      () => "/notifications",
      (w) => w.signedIn,
    ),
  );
  add(
    "/appareils",
    "signed in",
    "page",
    200,
    get(
      () => "/appareils",
      (w) => w.signedIn,
    ),
  );
  add(
    "/appareils/:grantId/retirer",
    "a connected Claude",
    "page",
    200,
    get(
      (w) => `/appareils/${w.grantId}/retirer`,
      (w) => w.signedIn,
    ),
  );

  // Messages of the recipient.
  const bruno = (w: World) => w.journey.bruno.cookie;
  add(
    "/messages",
    "empty",
    "page",
    200,
    get(
      () => "/messages",
      (w) => w.journey.dora.cookie,
    ),
  );
  add(
    "/messages",
    "with a message awaiting a decision",
    "copy",
    200,
    get(() => "/messages", bruno),
  );
  add(
    "/messages/:id",
    "decision",
    "copy",
    200,
    get((w) => w.journey.delivered.path, bruno),
  );
  add(
    "/messages/:id",
    "reading",
    "copy",
    200,
    get((w) => w.journey.accepted.path, bruno),
  );
  add(
    "/messages/:id",
    "refused",
    "page",
    200,
    get((w) => w.journey.refused.path, bruno),
  );
  add(
    "/messages/:id",
    "no longer available",
    "page",
    404,
    get((w) => w.journey.unavailable.path, bruno),
  );
  add(
    "/messages/:id",
    "unknown",
    "page",
    404,
    get(() => `/messages/${UNKNOWN_MESSAGE}`, bruno),
  );
  // Read once (plan 10-05, D159): the gate page and the consumed page carry no text and no copy
  // button; the reading answer is a POST, outside this table of GET routes.
  for (const [state, pick] of [
    ["read once, unread", (w: World) => w.readOnce.unread],
    ["read once, already read", (w: World) => w.readOnce.consumed],
  ] as const) {
    add(
      "/messages/:id",
      state,
      "page",
      200,
      get(
        (w) => `/messages/${pick(w).split("|")[1]}`,
        (w) => pick(w).split("|")[0],
      ),
    );
  }
  add(
    "/messages/:id",
    "a reply to decide",
    "copy",
    200,
    get(
      (w) => `/messages/${w.reply.delivered}`,
      (w) => w.reply.a,
    ),
  );
  add(
    "/messages/:id",
    "a reply to read",
    "copy",
    200,
    get(
      (w) => `/messages/${w.reply.accepted}`,
      (w) => w.reply.a,
    ),
  );
  add(
    "/messages/:id",
    "a recalled reply",
    "page",
    404,
    get(
      (w) => `/messages/${w.recalledReply}`,
      (w) => w.reply.a,
    ),
  );
  add(
    "/messages",
    "with reply rows",
    "copy",
    200,
    get(
      () => "/messages",
      (w) => w.reply.a,
    ),
  );

  // The decision page of a held send: the exfiltration decision, never a script.
  const heldB = (w: World) => w.held.b.cookie;
  for (const [state, path, status] of [
    ["held send", (w: World) => w.held.pending.path, 200],
    ["recipient is the sender", (w: World) => w.held.sameSender.path, 200],
    ["invisible characters", (w: World) => w.held.invisible.path, 200],
    ["confirmed", (w: World) => w.held.confirmed.path, 200],
    ["cancelled", (w: World) => w.held.cancelled.path, 200],
    ["expired", (w: World) => w.held.expired.path, 200],
    ["hash mismatch", (w: World) => w.held.mismatch.path, 500],
    ["unknown", () => `/confirmer/${UNKNOWN_CONFIRMATION}`, 404],
  ] as const) {
    add("/confirmer/:id", state, "page", status, get(path, heldB));
  }
  add(
    "/confirmer/:id",
    "a held reply",
    "page",
    200,
    get(
      (w) => `/confirmer/${w.heldReply}`,
      (w) => w.reply.b,
    ),
  );
  // The D144 notice of an account whose Claude holds an installed skill (plan 09-08): still the page
  // policy, no script, no copy button.
  add(
    "/confirmer/:id",
    "a held send with an installed skill",
    "page",
    200,
    get(
      (w) => `/confirmer/${w.skill.heldNotice.split("|")[1]}`,
      (w) => w.skill.heldNotice.split("|")[0],
    ),
  );
  add(
    "/envois-en-attente",
    "populated",
    "page",
    200,
    get(() => "/envois-en-attente", heldB),
  );
  add(
    "/envois-en-attente",
    "empty",
    "page",
    200,
    get(
      () => "/envois-en-attente",
      (w) => w.held.empty.cookie,
    ),
  );

  // The sender's follow-up.
  const a5 = (w: World) => w.p5.a.cookie;
  add(
    "/envois",
    "six states",
    "page",
    200,
    get(() => "/envois", a5),
  );
  for (const state of [
    "delivered",
    "accepted",
    "read",
    "refused",
    "recalled",
    "expired",
  ] as const) {
    add(
      "/envois/:id",
      state,
      "copy",
      200,
      get((w) => `/envois/${w.p5.ids[state]}`, a5),
    );
  }
  add(
    "/envois/:id",
    "unknown",
    "page",
    404,
    get(() => `/envois/${UNKNOWN_MESSAGE}`, a5),
  );
  add(
    "/envois/:id",
    "opened by the recipient",
    "page",
    404,
    get(
      (w) => `/envois/${w.p5.ids.delivered}`,
      (w) => w.p5.b.cookie,
    ),
  );
  add(
    "/envois/:id/rappeler",
    "delivered",
    "page",
    200,
    get((w) => `/envois/${w.p5.ids.delivered}/rappeler`, a5),
  );
  // The withdrawal of a skill (plan 09-09, W8): the confirmation page in its states and the sender's
  // page once the skill was withdrawn (its receipt hash keeps the copy button).
  add(
    "/envois/:id/retirer",
    "an installed skill",
    "page",
    200,
    get(
      (w) => `/envois/${w.skill.installedMessage}/retirer`,
      (w) => w.skill.installedSender,
    ),
  );
  add(
    "/envois/:id/retirer",
    "a skill nobody decided",
    "page",
    200,
    get(
      (w) => `/envois/${w.skill.delivered}/retirer`,
      (w) => w.skill.a,
    ),
  );
  add(
    "/envois/:id/retirer",
    "unknown",
    "page",
    404,
    get(() => `/envois/${UNKNOWN_MESSAGE}/retirer`, a5),
  );
  add(
    "/envois/:id",
    "a withdrawn skill",
    "copy",
    200,
    get(
      (w) => `/envois/${w.skill.withdrawn.split("|")[1]}`,
      (w) => w.skill.withdrawn.split("|")[0],
    ),
  );
  add(
    "/envois/:id",
    "a delivered reply",
    "copy",
    200,
    get(
      (w) => `/envois/${w.reply.delivered}`,
      (w) => w.reply.b,
    ),
  );

  // The send lists (plan 10-08): form pages, no copy button, the page policy; the page of a list that
  // is not the person's is the 404 page of the same policy.
  add(
    "/listes",
    "with a list",
    "page",
    200,
    get(
      () => "/listes",
      (w) => w.lists.owner,
    ),
  );
  add(
    "/listes",
    "no list",
    "page",
    200,
    get(
      () => "/listes",
      (w) => w.lists.stranger,
    ),
  );
  add(
    "/listes/:id",
    "the owner's list",
    "page",
    200,
    get(
      (w) => `/listes/${w.lists.listId}`,
      (w) => w.lists.owner,
    ),
  );
  add(
    "/listes/:id",
    "another person's list",
    "page",
    404,
    get(
      (w) => `/listes/${w.lists.listId}`,
      (w) => w.lists.stranger,
    ),
  );
  add(
    "/listes/:id/supprimer",
    "the owner's list",
    "page",
    200,
    get(
      (w) => `/listes/${w.lists.listId}/supprimer`,
      (w) => w.lists.owner,
    ),
  );
  add(
    "/listes/:id/supprimer",
    "another person's list",
    "page",
    404,
    get(
      (w) => `/listes/${w.lists.listId}/supprimer`,
      (w) => w.lists.stranger,
    ),
  );

  // The web composer (plan 10-11): a form page, no copy button, the page policy, with contacts and
  // lists, with a template prefilled, and for a person with neither.
  add(
    "/briefs/nouveau",
    "with contacts and a list",
    "page",
    200,
    get(
      () => "/briefs/nouveau",
      (w) => w.lists.owner,
    ),
  );
  add(
    "/briefs/nouveau",
    "with a template",
    "page",
    200,
    get(
      () => "/briefs/nouveau?modele=passation",
      (w) => w.lists.owner,
    ),
  );
  add(
    "/briefs/nouveau",
    "no contact",
    "page",
    200,
    get(
      () => "/briefs/nouveau",
      (w) => w.signedIn,
    ),
  );

  // The skill deposit (plan 09-05): a form page, no copy button, the page policy, with and without a
  // contact (W8: every new GET route has a row or an exclusion).
  add(
    "/skills/envoyer",
    "with contacts",
    "page",
    200,
    get(() => "/skills/envoyer", a5),
  );
  add(
    "/skills/envoyer",
    "no contact",
    "page",
    200,
    get(
      () => "/skills/envoyer",
      (w) => w.signedIn,
    ),
  );

  // The skills of the recipient (plan 09-06, W8): the preview of a delivered skill and the installed
  // skill page carry the copy button of their manifest; the short installed message page and the
  // removed state carry none.
  const skillCookie = (w: World, key: "installed" | "removed") =>
    w.skill[key].split("|")[0];
  const skillId = (w: World, key: "installed" | "removed") =>
    w.skill[key].split("|")[1];
  add(
    "/messages/:id",
    "a skill to examine",
    "copy",
    200,
    get(
      (w) => `/messages/${w.skill.delivered}`,
      (w) => w.skill.b,
    ),
  );
  add(
    "/messages/:id",
    "an installed skill",
    "page",
    200,
    get(
      (w) => `/messages/${w.skill.installedMessage}`,
      (w) => skillCookie(w, "installed"),
    ),
  );
  add(
    "/skills/:id",
    "installed",
    "copy",
    200,
    get(
      (w) => `/skills/${skillId(w, "installed")}`,
      (w) => skillCookie(w, "installed"),
    ),
  );
  add(
    "/messages/:id",
    "a new version of an installed skill",
    "copy",
    200,
    get(
      (w) => `/messages/${w.skill.version.split("|")[1]}`,
      (w) => w.skill.version.split("|")[0],
    ),
  );
  add(
    "/messages/:id",
    "a new version of a brief to decide",
    "copy",
    200,
    get(
      (w) => `/messages/${w.version.decision}`,
      (w) => w.version.b,
    ),
  );
  add(
    "/messages/:id",
    "an earlier version superseded by an open one",
    "copy",
    200,
    get(
      (w) => `/messages/${w.version.superseded}`,
      (w) => w.version.b,
    ),
  );
  add(
    "/messages/:id",
    "an earlier version whose text was erased",
    "page",
    200,
    get(
      (w) => `/messages/${w.version.erased}`,
      (w) => w.version.erasedB,
    ),
  );
  add(
    "/messages/:id",
    "an accepted version",
    "copy",
    200,
    get(
      (w) => `/messages/${w.version.accepted}`,
      (w) => w.version.erasedB,
    ),
  );
  add(
    "/envois/:id",
    "an earlier version erased by an accepted one",
    "copy",
    200,
    get(
      (w) => `/envois/${w.version.erased}`,
      (w) => w.version.a,
    ),
  );
  add(
    "/skills/:id",
    "replaced by a newer version",
    "page",
    200,
    get(
      (w) => `/skills/${w.skill.replaced.split("|")[1]}`,
      (w) => w.skill.replaced.split("|")[0],
    ),
  );
  add(
    "/skills/:id",
    "marked removed",
    "page",
    200,
    get(
      (w) => `/skills/${skillId(w, "removed")}`,
      (w) => skillCookie(w, "removed"),
    ),
  );
  add(
    "/skills/:id",
    "unknown",
    "page",
    404,
    get(
      () => "/skills/sk_AAAAAAAAAAAAAAAAAAAAAA",
      (w) => w.signedIn,
    ),
  );

  // The list of the received skills and the sender's page of a skill (plan 09-07, W8): the list has no
  // copy button (the page policy), the sender's page carries the one of its manifest.
  add(
    "/skills",
    "with installs",
    "page",
    200,
    get(
      () => "/skills",
      (w) => skillCookie(w, "installed"),
    ),
  );
  add(
    "/skills",
    "empty",
    "page",
    200,
    get(
      () => "/skills",
      (w) => w.signedIn,
    ),
  );
  add(
    "/envois/:id",
    "a delivered skill",
    "copy",
    200,
    get(
      (w) => `/envois/${w.skill.delivered}`,
      (w) => w.skill.a,
    ),
  );
  add(
    "/envois/:id",
    "an installed skill",
    "copy",
    200,
    get(
      (w) => `/envois/${w.skill.installedMessage}`,
      (w) => w.skill.installedSender,
    ),
  );

  // Contacts.
  add(
    "/contacts",
    "with contacts",
    "page",
    200,
    get(
      () => "/contacts",
      (w) => w.journey.alice.cookie,
    ),
  );
  add(
    "/contacts/invitations/lien/:ticket",
    "the one-time link",
    "copy",
    200,
    get(
      (w) => w.ticketPath,
      (w) => w.journey.alice.cookie,
    ),
  );
  add(
    "/contacts/invitations/lien/:ticket",
    "already shown",
    "page",
    200,
    get(
      (w) => w.journey.usedTicketPath,
      (w) => w.journey.alice.cookie,
    ),
  );
  add(
    "/contacts/demandes/:id",
    "a request",
    "page",
    200,
    get(
      (w) => w.journey.requestPath,
      (w) => w.journey.alice.cookie,
    ),
  );
  add(
    "/contacts/:id",
    "active",
    "page",
    200,
    get((w) => `/contacts/${w.p5.ctB}`, a5),
  );
  add(
    "/contacts/:id/supprimer",
    "active",
    "page",
    200,
    get((w) => `/contacts/${w.p5.ctB}/supprimer`, a5),
  );
  add(
    "/contacts/:id/bloquer",
    "active",
    "page",
    200,
    get((w) => `/contacts/${w.p5.ctB}/bloquer`, a5),
  );

  // Invitations (phase 6).
  const sender = (w: World) => w.p6.sender.cookie;
  add(
    "/invitations/:token",
    "an open link",
    "page",
    200,
    get(
      (w) => w.journey.openInvitationPath,
      (w) => w.journey.dora.cookie,
    ),
  );
  add(
    "/i/:token",
    "own invitation",
    "page",
    200,
    get((w) => `/i/${w.p6.pending.token}`, sender),
  );
  add(
    "/i/:token/refuser",
    "before proof",
    "page",
    200,
    get((w) => `/i/${w.p6.pending.token}/refuser`),
  );
  add(
    "/i/:token/signaler",
    "before proof",
    "page",
    200,
    get((w) => `/i/${w.p6.pending.token}/signaler`),
  );
  add(
    "/invitation",
    "backup code",
    "page",
    200,
    get(() => "/invitation"),
  );
  add(
    "/invitation-fermee",
    "refused",
    "page",
    200,
    get(() => "/invitation-fermee?motif=refusee"),
  );
  for (const [state, claim, cookie, policy] of [
    [
      "waiting, no Claude",
      (w: World) => w.p6.claimed,
      (w: World) => w.p6.claimed.cookie,
      "copy",
    ],
    [
      "waiting, Claude connected",
      (w: World) => w.p6.claimedWithClaude,
      (w: World) => w.p6.claimedWithClaude.cookie,
      "copy",
    ],
    [
      "released, no Claude",
      (w: World) => w.p6.confirmed,
      (w: World) => w.p6.confirmed.cookie,
      "copy",
    ],
    [
      "released, Claude connected",
      (w: World) => w.p6.confirmedWithClaude,
      (w: World) => w.p6.confirmedWithClaude.cookie,
      "copy",
    ],
  ] as const) {
    add(
      "/premiers-pas/:id",
      state,
      policy,
      200,
      get((w) => `/premiers-pas/${claim(w).invitationId}`, cookie),
    );
  }
  add(
    "/premiers-pas/:id",
    "ended",
    "page",
    200,
    get(
      (w) => `/premiers-pas/${w.p6.ended.id}`,
      (w) => w.p6.ended.inviteeCookie,
    ),
  );
  add(
    "/premiers-pas/:id",
    "the sender asks",
    "page",
    404,
    get((w) => `/premiers-pas/${w.p6.claimed.invitationId}`, sender),
  );
  add(
    "/partager/:id",
    "pending",
    "copy",
    200,
    get((w) => `/partager/${w.p6.pending.invitationId}`, sender),
  );
  for (const [state, id] of [
    ["claimed", (w: World) => w.p6.claimed.invitationId],
    ["confirmed", (w: World) => w.p6.confirmed.invitationId],
    ["declined", (w: World) => w.p6.declined.id],
    ["reported", (w: World) => w.p6.reported.id],
    ["revoked", (w: World) => w.p6.revoked.id],
    ["expired", (w: World) => w.p6.expiredStored.id],
  ] as const) {
    add(
      "/partager/:id",
      state,
      "page",
      200,
      get((w) => `/partager/${id(w)}`, sender),
    );
  }
  add(
    "/partager/:id/retirer",
    "pending",
    "page",
    200,
    get((w) => `/partager/${w.p6.pending.invitationId}/retirer`, sender),
  );
  return out;
}

function expectedPolicy(policy: Row["policy"]): string {
  switch (policy) {
    case "copy":
      return CSP_COPY;
    case "notifications":
      return CSP_NOTIFICATIONS;
    case "authorize":
      return CSP_AUTHORIZE;
    default:
      return CSP_PAGE;
  }
}

function scriptsOf(html: string): string[] {
  return html.match(/<script[\s\S]*?<\/script>/g) ?? [];
}

const registered = (): string[] => [
  ...new Set(
    app.routes
      .filter((route) => route.method === "GET")
      .map((route) => route.path),
  ),
];

let world: World;
let table: Row[] = [];

beforeAll(async () => {
  const [journey, held, p5, p6, signedIn] = [
    await buildJourney(),
    await buildHeldJourney("cc4"),
    await buildPhase5Journey("cc5"),
    await buildPhase6World("cc6"),
    await signInTestUser(freshEmail("cc")),
  ];
  // An account that has not chosen its display name yet reaches /bienvenue.
  const unnamedEmail = freshEmail("cc-sans-nom");
  const ip = freshIp();
  await post(
    "/connexion/email",
    { email: unnamedEmail, next: "/installer" },
    { ip },
  );
  const { testOutbox } = await import("../src/email/sender.ts");
  const mail = testOutbox()
    .filter((candidate) => candidate.to === unnamedEmail)
    .at(-1);
  const code = /^([0-9]{6}) /.exec(mail?.subject ?? "")?.[1] ?? "";
  const named = await post(
    "/connexion/code",
    { email: unnamedEmail, code, next: "/installer" },
    { ip },
  );
  const unnamed = named.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const grant = await (async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK], "Claude (test)");
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
      session: signedIn,
    });
    await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    const list = await browse("/appareils", signedIn);
    return (
      /href="\/appareils\/([A-Za-z0-9_-]{16})\/retirer"/.exec(list.html)?.[1] ??
      ""
    );
  })();
  // Replies: a wrote a brief that b accepted; b replied three times before reading anything, each
  // reply held and confirmed on the web (quick task M1: every reply is held).
  const pair = await replyPair("cc8");
  const send = async (text: string): Promise<string> =>
    (await sentReply(pair.b, pair.parentId, text)).messageId;
  const delivered = await send("Réponse livrée, en attente de décision.");
  const accepted = await send("Réponse acceptée par son destinataire.");
  const recalled = await send("Réponse rappelée par son auteur.");
  const accept = await post(
    `/messages/${accepted}/accepter`,
    {},
    { cookie: pair.a.cookie },
  );
  if (accept.status !== 303) {
    throw new Error("accept refused");
  }
  const recall = await recallOnWeb(pair.b, recalled);
  if (recall.status !== 303) {
    throw new Error("recall refused");
  }
  // Then b reads: the next reply is held for the web.
  const heldOne = await heldReply(
    pair.b,
    pair.parentId,
    "Réponse en attente de confirmation.",
  );
  const created = await post(
    "/contacts/invitations",
    {},
    { cookie: journey.alice.cookie },
  );
  // Read once (plan 10-05): one accepted and unread, one consumed by Claude.
  const once = await briefPair("cc10");
  const sendOnce = async (tag: string): Promise<string> => {
    const sent = await callTool(once.a.token, "send_message", {
      to: once.b.email,
      ...sampleBrief(tag),
      read_once: true,
    });
    const id = String(sent.structured?.messageId);
    const accepted = await post(
      `/messages/${id}/accepter`,
      {},
      { cookie: once.b.cookie },
    );
    if (accepted.status !== 303) {
      throw new Error("accept refused");
    }
    return id;
  };
  const onceUnread = await sendOnce("cc10-unread");
  const onceConsumed = await sendOnce("cc10-consumed");
  const consumedRead = await callTool(once.b.token, "open_message", {
    id: onceConsumed,
  });
  if (consumedRead.isError) {
    throw new Error("read-once read refused");
  }
  // Versions (plan 10-07): one chain with its version 2 delivered (decision page and superseded
  // version 1), one chain whose version 2 was accepted (erased version 1, reading page).
  const chain = await briefPair("cc10-v");
  const chainSend = async (
    tool: "send_message" | "send_brief_version",
    tag: string,
    previous?: string,
  ): Promise<string> => {
    const sent = await callTool(chain.a.token, tool, {
      ...(previous === undefined
        ? { to: chain.b.email }
        : { message_id: previous }),
      ...sampleBrief(tag),
    });
    if (sent.isError) {
      throw new Error(`${tool} refused`);
    }
    return String(sent.structured?.messageId);
  };
  const supersededFirst = await chainSend("send_message", "cc10-v1");
  const decisionSecond = await chainSend(
    "send_brief_version",
    "cc10-v2",
    supersededFirst,
  );
  const erasedChain = await briefPair("cc10-w");
  const erasedSend = async (
    tool: "send_message" | "send_brief_version",
    tag: string,
    previous?: string,
  ): Promise<string> => {
    const sent = await callTool(erasedChain.a.token, tool, {
      ...(previous === undefined
        ? { to: erasedChain.b.email }
        : { message_id: previous }),
      ...sampleBrief(tag),
    });
    if (sent.isError) {
      throw new Error(`${tool} refused`);
    }
    return String(sent.structured?.messageId);
  };
  const erasedFirst = await erasedSend("send_message", "cc10-w1");
  const acceptedSecond = await erasedSend(
    "send_brief_version",
    "cc10-w2",
    erasedFirst,
  );
  const acceptedVersion = await post(
    `/messages/${acceptedSecond}/accepter`,
    {},
    { cookie: erasedChain.b.cookie },
  );
  if (acceptedVersion.status !== 303) {
    throw new Error("version accept refused");
  }
  // Skills (plan 09-06): b has one delivered, one installed and one installed then marked removed.
  const skills = await skillPair("cc9");
  const skillDelivered = await deliveredSkill(skills);
  const skillInstalled = await installedSkillPair("cc9-i");
  const skillRemoved = await installedSkillPair("cc9-r");
  const skillVersioned = await installedSkillPair(
    "cc9-v",
    sampleSkill("cc9-version"),
  );
  const versionNext = await deliveredSkill(
    skillVersioned,
    `${sampleSkill("cc9-version")}\nUne ligne de plus.\n`,
  );
  const skillReplaced = await installedSkillPair(
    "cc9-p",
    sampleSkill("cc9-remplacee"),
  );
  const replacedNext = await deliveredSkill(
    skillReplaced,
    `${sampleSkill("cc9-remplacee")}\nUne ligne de plus.\n`,
  );
  await installOnWeb(skillReplaced.b, replacedNext.messageId);
  const skillWithdrawn = await installedSkillPair("cc9-w");
  await post(
    `/envois/${skillWithdrawn.messageId}/retirer`,
    {},
    { cookie: skillWithdrawn.a.cookie },
  );
  await env.DB.prepare(
    `UPDATE skill_install SET removed_at = ?1, purged_at = ?1, ciphertext = NULL, wrap = NULL,
            wrap_ref = NULL WHERE id = ?2`,
  )
    .bind(Date.now(), skillRemoved.installId)
    .run();
  // The owner of an active install asks for a send: held, with the notice on its confirmation page.
  const noticeHeld = await callTool(skillInstalled.b.token, "send_message", {
    to: skillInstalled.a.email,
    ...sampleBrief("cc9-notice"),
  });
  const noticeId = String(noticeHeld.structured?.confirmationUrl)
    .split("/")
    .pop();
  // A send list with one member, its owner, and a stranger to it (plan 10-08).
  const listOwner = await person("cc10-l", "Proprio Liste");
  const listMember = await person("cc10-lm", "Membre Liste");
  const listStranger = await person("cc10-ls", "Etranger Liste");
  const ownedList = await listOf(listOwner, [listMember], "équipe copy");
  world = {
    journey,
    held,
    p5,
    p6,
    signedIn,
    unnamed,
    grantId: grant,
    reply: {
      a: pair.a.cookie,
      b: pair.b.cookie,
      delivered,
      accepted,
    },
    recalledReply: recalled,
    heldReply: heldOne.pendingId,
    ticketPath: created.headers.get("Location") ?? "",
    lists: {
      owner: listOwner.cookie,
      listId: ownedList.id,
      stranger: listStranger.cookie,
    },
    readOnce: {
      unread: `${once.b.cookie}|${onceUnread}`,
      consumed: `${once.b.cookie}|${onceConsumed}`,
    },
    version: {
      a: erasedChain.a.cookie,
      b: chain.b.cookie,
      erasedB: erasedChain.b.cookie,
      decision: decisionSecond,
      superseded: supersededFirst,
      erased: erasedFirst,
      accepted: acceptedSecond,
    },
    skill: {
      a: skills.a.cookie,
      b: skills.b.cookie,
      delivered: skillDelivered.messageId,
      installedMessage: skillInstalled.messageId,
      installedSender: skillInstalled.a.cookie,
      installed: `${skillInstalled.b.cookie}|${skillInstalled.installId}`,
      removed: `${skillRemoved.b.cookie}|${skillRemoved.installId}`,
      heldNotice: `${skillInstalled.b.cookie}|${noticeId}`,
      version: `${skillVersioned.b.cookie}|${versionNext.messageId}`,
      replaced: `${skillReplaced.b.cookie}|${skillReplaced.installId}`,
      withdrawn: `${skillWithdrawn.a.cookie}|${skillWithdrawn.messageId}`,
    },
  };
  table = rows();
}, 300_000);

describe("the copy policy, route by route", { timeout: 300_000 }, () => {
  it("covers every GET route of the app or excludes it with a reason", () => {
    // The enumeration itself works: the registered list holds the routes of the app.
    expect(registered().length).toBeGreaterThan(30);
    const covered = new Set(table.map((entry) => entry.route));
    const missing = registered().filter(
      (path) => !covered.has(path) && !(path in EXCLUDED),
    );
    expect(missing).toEqual([]);
    for (const path of Object.keys(EXCLUDED)) {
      expect(registered(), `excluded route ${path}`).toContain(path);
      expect(covered.has(path), `${path} is both covered and excluded`).toBe(
        false,
      );
      expect(EXCLUDED[path]?.length ?? 0, path).toBeGreaterThan(10);
    }
    // A row cannot name a route the app does not register.
    for (const entry of table) {
      expect(registered(), `${entry.route} (${entry.state})`).toContain(
        entry.route,
      );
    }
  });

  it("holds the triple equivalence on every state of every covered route", async () => {
    const broken: string[] = [];
    for (const entry of table) {
      const { response, html } = await entry.load(world);
      const name = `${entry.route} [${entry.state}]`;
      if (response.status !== entry.status) {
        broken.push(`${name}: status ${response.status}`);
      }
      const policy = response.headers.get("content-security-policy");
      // Edge transformations off (quick 2026-12-03-no-transform): every state of every page.
      if (
        !(response.headers.get("cache-control") ?? "").includes("no-transform")
      ) {
        broken.push(`${name}: Cache-Control has no no-transform`);
      }
      const hasButton = COPY_BUTTON.test(html);
      const scripts = scriptsOf(html);
      if (entry.policy === "copy") {
        if (!hasButton) {
          broken.push(`${name}: no copy button`);
        }
        if (policy !== CSP_COPY) {
          broken.push(`${name}: policy is not CSP_COPY`);
        }
        if (scripts.join("") !== COPIER_TAG) {
          broken.push(`${name}: not exactly the one copier script`);
        }
        continue;
      }
      if (hasButton) {
        broken.push(`${name}: a copy button on a page that has none`);
      }
      if (policy !== expectedPolicy(entry.policy)) {
        broken.push(`${name}: policy ${policy}`);
      }
      if (html.includes("copier.js")) {
        broken.push(`${name}: the copier script`);
      }
      if (entry.policy === "notifications") {
        if (
          scripts.join("") !==
          '<script src="/assets/push/activer.js" defer=""></script>'
        ) {
          broken.push(`${name}: not exactly its own script`);
        }
      } else if (scripts.length > 0) {
        broken.push(`${name}: a script element`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("states the copy routes of the UI-SPEC and no other", () => {
    const fromRows = [
      ...new Set(
        table.filter((entry) => entry.policy === "copy").map((e) => e.route),
      ),
    ].sort();
    expect(fromRows).toEqual([...COPY_ROUTES].sort());
  });

  it("keeps /confirmer/:id on the page policy with no script and no copy button in every state", async () => {
    const states = table.filter((entry) => entry.route === "/confirmer/:id");
    expect(states.length).toBeGreaterThanOrEqual(9);
    for (const entry of states) {
      const { response, html } = await entry.load(world);
      expect(response.headers.get("content-security-policy"), entry.state).toBe(
        CSP_PAGE,
      );
      expect(html, entry.state).not.toContain("<script");
      expect(html, entry.state).not.toContain("data-copier");
    }
  });

  it("keeps the apex pages on their site policy with no copier script, and answers 404 for the script", async () => {
    for (const path of ["/", "/mentions-legales"]) {
      const response = await SELF.fetch(`https://hopbrief.com${path}`, {
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      const html = await response.text();
      expect(response.status, path).toBe(200);
      expect(response.headers.get("content-security-policy"), path).toBe(
        CSP_PAGE,
      );
      expect(html, path).not.toContain("<script");
      expect(html, path).not.toContain("data-copier");
    }
    const script = await SELF.fetch("https://hopbrief.com/assets/copier.js", {
      redirect: "manual",
    });
    expect(script.status).toBe(404);
    const onApp = await SELF.fetch(`${BASE}/assets/copier.js`);
    expect(onApp.status).toBe(200);
    expect(env.PUBLIC_BASE_URL).toBe(BASE);
  });
});
