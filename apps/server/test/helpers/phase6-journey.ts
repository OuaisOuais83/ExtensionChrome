// One world with every phase-6 page and state (plan 06-12): the suites of the closing plan (page
// sweep, confinement, guards) all read the same fixtures, so they are built once here through the
// real tool and the real routes wherever a brief must exist, and written straight to D1 where only
// a stored state is needed. Canaries sit in the sender's name, in the invitee's chosen names and in
// every part of every real brief. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import { connectAndGetToken } from "./oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  insertContactPair,
} from "./phase3.ts";
import { BRIEF_CANARY, NAME_CANARY, person } from "./phase3-journey.ts";
import { endContactOnWeb } from "./phase5.ts";
import {
  ageAccount,
  type ClaimedByTool,
  claimByTool,
  type InvitedByTool,
  inviteByTool,
  plainAccount,
  proveMailbox,
  seedClaimedInvitation,
  seedInvitation,
} from "./phase6.ts";
import { freshEmail, post } from "./signin.ts";

export { BRIEF_CANARY, NAME_CANARY };
export const INVITEE_CANARY = "KANARIINVITE";
export const SENDER_NAME = `Sylvie ${NAME_CANARY}`;

const DAY = 24 * 3600 * 1000;

export interface SeededInvitation {
  id: string;
  token: string;
  address: string;
}

export interface Phase6World {
  sender: ClaudeAccount;
  // An existing account that is nobody's contact (the session of « another address »).
  stranger: { id: string; email: string; cookie: string };
  // Pending, with a real sealed brief (the canary in every part).
  pending: InvitedByTool & { address: string };
  // The mailbox proven, the name given, nothing accepted yet (P35, P37 and P38 after proof).
  proven: InvitedByTool & { address: string; cookie: string };
  // Accepted, waiting for the sender (P44, P36 W1), without and with a connected Claude (W2).
  claimed: ClaimedByTool;
  claimedWithClaude: ClaimedByTool;
  // Confirmed by the sender (P36 R1 and R2, P42 confirmed).
  confirmed: ClaimedByTool;
  confirmedWithClaude: ClaimedByTool;
  // The invitee blocked the sender: the link shows P35-X to this session.
  blocker: { id: string; email: string; cookie: string };
  blocked: SeededInvitation;
  // One invitation per other stored state of the sender's share page.
  declined: SeededInvitation;
  reported: SeededInvitation;
  senderDeclined: SeededInvitation;
  revoked: SeededInvitation;
  expiredStored: SeededInvitation;
  // Still stored as pending, but past its time (read-time expiry).
  expiredRead: SeededInvitation;
  // A claim the sender refused or that lapsed: P36-E for its claimer.
  ended: SeededInvitation & { requestId: string; inviteeCookie: string };
}

export function confirmOnWeb(
  sender: { cookie: string },
  requestId: string,
): Promise<Response> {
  return post(
    `/contacts/demandes/${requestId}/confirmer`,
    {},
    { cookie: sender.cookie },
  );
}

async function confirmed(
  sender: ClaudeAccount,
  claim: ClaimedByTool,
): Promise<void> {
  const response = await confirmOnWeb(sender, claim.requestId);
  if (response.status !== 303) {
    throw new Error(`the confirmation answered ${response.status}`);
  }
}

export async function buildPhase6World(prefix: string): Promise<Phase6World> {
  const sender = await accountWithClaude(`${prefix}-s`, SENDER_NAME);
  await ageAccount(sender.id);
  const stranger = await plainAccount(`${prefix}-x`, "Xavier Étranger");

  const pendingAddress = freshEmail(`${prefix}-pend`);
  const pending = {
    ...(await inviteByTool(sender, pendingAddress, BRIEF_CANARY)),
    address: pendingAddress,
  };

  const provenAddress = freshEmail(`${prefix}-prov`);
  const provenInvite = await inviteByTool(sender, provenAddress, BRIEF_CANARY);
  const proven = {
    ...provenInvite,
    address: provenAddress,
    cookie: await proveMailbox(
      provenInvite.token,
      provenAddress,
      `Pauline ${INVITEE_CANARY}`,
    ),
  };

  const claimed = await claimByTool(sender, {
    canary: BRIEF_CANARY,
    name: `Inès ${INVITEE_CANARY}`,
  });
  const claimedWithClaude = await claimByTool(sender, {
    canary: BRIEF_CANARY,
    name: `Jules ${INVITEE_CANARY}`,
  });
  await connectAndGetToken({ email: claimedWithClaude.address });

  const confirmedClaim = await claimByTool(sender, {
    canary: BRIEF_CANARY,
    name: `Karim ${INVITEE_CANARY}`,
  });
  await confirmed(sender, confirmedClaim);
  const confirmedWithClaude = await claimByTool(sender, {
    canary: BRIEF_CANARY,
    name: `Lou ${INVITEE_CANARY}`,
  });
  await connectAndGetToken({ email: confirmedWithClaude.address });
  await confirmed(sender, confirmedWithClaude);

  // The invitee who blocked the sender: a contact pair, then the block from the invitee's side.
  const blocker = await person(`${prefix}-blk`, "Bob Bloqueur");
  const pair = await insertContactPair(sender.id, blocker.id);
  await endContactOnWeb(blocker, pair.bToA, "bloquer");
  const blocked = await seedInvitation({
    senderId: sender.id,
    address: blocker.email,
    createdAt: Date.now() - 3 * DAY,
  });

  const old = Date.now() - 3 * DAY;
  const seed = (state: string, extra: { expiresAt?: number } = {}) =>
    seedInvitation({ senderId: sender.id, state, createdAt: old, ...extra });
  const declined = await seed("declined");
  const reported = await seed("reported");
  const senderDeclined = await seed("sender_declined");
  const revoked = await seed("revoked");
  const expiredStored = await seed("expired", { expiresAt: Date.now() - DAY });
  const expiredRead = await seed("pending", { expiresAt: Date.now() - 1000 });

  const endedInvitee = await plainAccount(`${prefix}-end`, "Éva Terminée");
  const endedSeed = await seedClaimedInvitation({
    senderId: sender.id,
    inviteeId: endedInvitee.id,
    address: endedInvitee.email,
    createdAt: old,
  });
  await env.DB.prepare(
    "UPDATE brief_invitation SET state = 'sender_declined' WHERE id = ?1",
  )
    .bind(endedSeed.id)
    .run();

  return {
    sender,
    stranger,
    pending,
    proven,
    claimed,
    claimedWithClaude,
    confirmed: confirmedClaim,
    confirmedWithClaude,
    blocker,
    blocked,
    declined,
    reported,
    senderDeclined,
    revoked,
    expiredStored,
    expiredRead,
    ended: { ...endedSeed, inviteeCookie: endedInvitee.cookie },
  };
}
