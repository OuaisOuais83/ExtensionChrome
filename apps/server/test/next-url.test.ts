// Open-redirect corpus for the `next` value of the sign-in pages (research Pitfall 4).
import { describe, expect, it } from "vitest";
import { safeNext } from "../src/auth/next-url.ts";

const FALLBACK = "/installer";

describe("safeNext accepts the allow-list", () => {
  it.each([
    "/authorize?client_id=x&state=y",
    "/appareils",
    "/installer",
    "/bienvenue",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });

  it("accepts the consent URL a real client sends, with URL-encoded slashes in its query", () => {
    const real =
      "/authorize?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fmcp-oauth-client-metadata&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=abc&code_challenge_method=S256&state=xyz&resource=http%3A%2F%2Flocalhost%3A8787%2Fmcp";
    expect(safeNext(real)).toBe(real);
  });
});

// Identifier shapes of phase 3: 22 base64url characters after the prefix, 43 for an invitation
// token. Written out so a change of length shows up here.
const ID22 = "Ab_-Cd0123456789XYZabc";
const TOKEN43 = `${ID22}EfGhIjKlMnOpQrStUvWxY`;

describe("safeNext accepts the phase-3 destinations", () => {
  it("has identifiers of the lengths the routes use", () => {
    expect(ID22).toHaveLength(22);
    expect(TOKEN43).toHaveLength(43);
  });

  it.each([
    "/contacts",
    "/messages",
    `/messages/msg_${ID22}`,
    `/invitations/${TOKEN43}`,
    `/contacts/demandes/inv_${ID22}`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

describe("safeNext refuses what only looks like a phase-3 destination", () => {
  it.each([
    "/messages/msg_short",
    `/messages/msg_${ID22}/accepter`,
    `/messages/msg_${ID22}?x=1`,
    `/messages/msg_${ID22}x`,
    `/messages/${ID22}`,
    `/invitations/${TOKEN43.slice(0, 42)}`,
    `/invitations/${TOKEN43}x`,
    `/invitations/${TOKEN43}/accepter`,
    `/contacts/demandes/inv_${ID22}/confirmer`,
    "/contacts/demandes/x",
    "/contacts/demandes",
    "/contacts/x",
    "/contacts?x=1",
    "/messages?x=1",
    "/messages/",
    "/messages/../x",
    "/contacts%2f..%2fx",
    "/messages%2fmsg_x",
    `/messages/msg_${ID22}\\x`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 4: the confirmation page of a held send (32 lowercase hexadecimal characters, the id of
// the held request) and the list of held sends. Exact patterns, nothing else rides along.
const HEX32 = "0123456789abcdef0123456789abcdef";

describe("safeNext accepts the phase-4 destinations", () => {
  it("has an identifier of the length the route uses", () => {
    expect(HEX32).toHaveLength(32);
  });

  it.each([`/confirmer/${HEX32}`, "/envois-en-attente"])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

describe("safeNext refuses what only looks like a phase-4 destination", () => {
  it.each([
    `/confirmer/${HEX32.slice(0, 31)}`,
    `/confirmer/${HEX32}0`,
    `/confirmer/${HEX32.toUpperCase()}`,
    `/confirmer/${HEX32.slice(0, 31)}g`,
    `/confirmer/${HEX32}/`,
    `/confirmer/${HEX32}/x`,
    `/confirmer/${HEX32}/envoyer`,
    `/confirmer/${HEX32}/annuler`,
    `/confirmer/${HEX32}?x=1`,
    `/confirmer/${HEX32}#x`,
    `/confirmer/${HEX32}\\x`,
    `/confirmer%2f${HEX32}`,
    `/confirmer/%2f${HEX32}`,
    `/confirmer/${HEX32.slice(0, 16)}%2f${HEX32.slice(16)}`,
    `//evil.example/confirmer/${HEX32}`,
    `https://evil.example/confirmer/${HEX32}`,
    "/confirmer",
    "/confirmer/",
    "/envois-en-attente/",
    "/envois-en-attente/x",
    "/envois-en-attente?x=1",
    "/envois-en-attente#x",
    "/envois-en-attente%2fx",
    "//evil.example/envois-en-attente",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 04.1: the notifications settings page. The exact path only.
describe("safeNext accepts the notifications page", () => {
  it("/notifications", () => {
    expect(safeNext("/notifications")).toBe("/notifications");
  });
});

describe("safeNext refuses what only looks like the notifications page", () => {
  it.each([
    "/notifications/rappels",
    "/notifications/",
    "/notifications?x=1",
    "/notifications?msg=rappels-actives",
    "/notifications#x",
    "/notifications%2frappels",
    "/notifications\\x",
    "//notifications",
    "//evil.example/notifications",
    "https://evil.example/notifications",
    "/notificationsx",
    "/notification",
    "/Notifications",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 5: the sent pages and the pages of one contact. Exact patterns: the id format of the
// route, and for each page only the action words it has.
const MSG = `msg_${ID22}`;
const CT = `ct_${ID22}`;

describe("safeNext accepts the phase-5 destinations", () => {
  it.each([
    "/envois",
    `/envois/${MSG}`,
    `/envois/${MSG}/rappeler`,
    `/contacts/${CT}`,
    `/contacts/${CT}/supprimer`,
    `/contacts/${CT}/bloquer`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

describe("safeNext refuses what only looks like a phase-5 destination", () => {
  it.each([
    "/envois/",
    "/envois?x=1",
    "/envois#x",
    "/envois%2f",
    "/envois/x",
    "/envois/msg_short",
    `/envois/msg_${ID22}x`,
    `/envois/ct_${ID22}`,
    `/envois/${ID22}`,
    `/envois/${MSG}/`,
    `/envois/${MSG}/rappel`,
    `/envois/${MSG}/rappeler/x`,
    `/envois/${MSG}/rappeler?x=1`,
    `/envois/${MSG}/rappeler#x`,
    `/envois/${MSG}?msg=rappele`,
    `/envois/${MSG}/debloquer`,
    `/envois/${MSG}\\x`,
    `/envois%2f${MSG}`,
    `//evil.example/envois/${MSG}`,
    `https://evil.example/envois/${MSG}`,
    "/Envois",
    "/envoisx",
    `/contacts/${CT}/`,
    `/contacts/${CT}/debloquer`,
    `/contacts/${CT}/supprimer/x`,
    `/contacts/${CT}/bloquer?x=1`,
    `/contacts/${CT}/rappeler`,
    `/contacts/${CT}x`,
    `/contacts/${CT}?x=1`,
    `/contacts/ct_short`,
    `/contacts/ct_${ID22}A`,
    `/contacts/msg_${ID22}`,
    `/contacts/${ID22}`,
    `/contacts/${CT}%2fsupprimer`,
    `/contacts/${CT}\\x`,
    `//evil.example/contacts/${CT}`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

describe("safeNext falls back for everything else", () => {
  const tooLong = `/authorize?${"a".repeat(2049 - "/authorize?".length)}`;
  it.each<[string, unknown]>([
    ["protocol-relative", "//evil.example"],
    ["absolute URL", "https://evil.example"],
    ["backslash", "/\\evil"],
    ["encoded double slash, lower case", "/%2f%2fevil"],
    ["encoded double slash, upper case", "/%2F%2Fevil"],
    ["encoded backslash", "/%5Cevil"],
    ["header injection", "/authorize?x=1\r\nSet-Cookie:a=b"],
    ["query on a fixed path", "/installer?x=1"],
    ["path traversal", "/appareils/../x"],
    ["javascript scheme", "javascript:alert(1)"],
    ["empty string", ""],
    ["2049 characters", tooLong],
    ["undefined", undefined],
    ["a number", 42],
    ["an array", ["/installer"]],
  ])("%s", (_label, value) => {
    expect(tooLong).toHaveLength(2049);
    expect(safeNext(value)).toBe(FALLBACK);
  });

  it("uses the caller's fallback when given one", () => {
    expect(safeNext("//evil.example", "/bienvenue")).toBe("/bienvenue");
  });

  it("refuses a backslash or a control character inside an authorize query", () => {
    expect(safeNext("/authorize?x=\\y")).toBe(FALLBACK);
    expect(safeNext("/authorize?x=\u0000")).toBe(FALLBACK);
    expect(safeNext("/authorize?x=\u007f")).toBe(FALLBACK);
  });
});

describe("the corpus covers the encoded forms the plan names", () => {
  it("contains the upper-case encoded slash form", () => {
    expect(["/%2F%2Fevil"].every((value) => safeNext(value) === FALLBACK)).toBe(
      true,
    );
  });
});

// Phase 6: the three destinations an invitation leads to. The link token is 40 lowercase
// hexadecimal characters, the invitation id 32; each is anchored with its exact format.
const LINK_TOKEN = "0123456789abcdef0123456789abcdef01234567";
const INVITATION_ID = "fedcba9876543210fedcba9876543210";

describe("safeNext accepts the phase-6 destinations", () => {
  it("has identifiers of the lengths the routes use", () => {
    expect(LINK_TOKEN).toHaveLength(40);
    expect(INVITATION_ID).toHaveLength(32);
  });

  it.each([
    `/i/${LINK_TOKEN}`,
    `/premiers-pas/${INVITATION_ID}`,
    `/partager/${INVITATION_ID}`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });

  it("still accepts every earlier destination", () => {
    for (const value of [
      "/appareils",
      "/contacts",
      `/messages/msg_${ID22}`,
      `/invitations/${TOKEN43}`,
      `/confirmer/${INVITATION_ID}`,
      "/envois",
      `/contacts/ct_${ID22}/bloquer`,
      "/notifications",
    ]) {
      expect(safeNext(value), value).toBe(value);
    }
  });
});

describe("safeNext refuses what only looks like a phase-6 destination", () => {
  it.each([
    `/i/${LINK_TOKEN.slice(1)}`,
    `/i/${LINK_TOKEN}0`,
    `/i/${LINK_TOKEN}/accepter`,
    `/i/${LINK_TOKEN}/`,
    `/i/${LINK_TOKEN}?x=1`,
    `/i/${LINK_TOKEN}#x`,
    `/i/${LINK_TOKEN.toUpperCase()}`,
    `/i/${"g".repeat(40)}`,
    "/i/",
    "/i",
    `/I/${LINK_TOKEN}`,
    `/i%2f${LINK_TOKEN}`,
    `/i/${LINK_TOKEN}\\x`,
    `//evil.example/i/${LINK_TOKEN}`,
    `https://evil.example/i/${LINK_TOKEN}`,
    `/premiers-pas/${INVITATION_ID.slice(1)}`,
    `/premiers-pas/${INVITATION_ID}0`,
    `/premiers-pas/${INVITATION_ID}/`,
    `/premiers-pas/${INVITATION_ID}/x`,
    `/premiers-pas/${INVITATION_ID}?x=1`,
    `/premiers-pas/${INVITATION_ID.toUpperCase()}`,
    "/premiers-pas",
    "/premiers-pas/",
    `/partager/${INVITATION_ID.slice(1)}`,
    `/partager/${INVITATION_ID}0`,
    `/partager/${INVITATION_ID}/retirer`,
    `/partager/${INVITATION_ID}/`,
    `/partager/${INVITATION_ID}?msg=cree`,
    `/partager/${INVITATION_ID.toUpperCase()}`,
    "/partager",
    `/partager/msg_${ID22}`,
    `/partager/${LINK_TOKEN}`,
    `/i/${INVITATION_ID}`,
    `//evil.example/partager/${INVITATION_ID}`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 9 (plan 09-05): the skill deposit is a destination a sign-in can lead back to. The exact
// path only: no sub-page, no query, no trailing slash.
describe("safeNext and the skill deposit", () => {
  it("accepts /skills/envoyer exactly", () => {
    expect(safeNext("/skills/envoyer")).toBe("/skills/envoyer");
  });

  it.each([
    "/skills/envoyer/",
    "/skills/envoyer?x=1",
    "/skills/envoyer/../x",
    "/skills/envoyers",
    "/Skills/envoyer",
  ])("falls back for %s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 9 (plan 09-06): one installed skill is a destination too (sk_ and 22 characters). Neither a
// sub-page (the archive, the mark-removed route) nor a query nor another length rides along.
describe("safeNext and an installed skill", () => {
  const ID = "sk_AbCdEfGhIjKlMnOpQrStUv";

  it("accepts /skills/<install id> exactly", () => {
    expect(safeNext(`/skills/${ID}`)).toBe(`/skills/${ID}`);
  });

  it.each([
    `/skills/${ID}/telecharger`,
    `/skills/${ID}/retiree`,
    `/skills/${ID}?msg=installee`,
    `/skills/${ID}/`,
    "/skills/sk_short",
    `/skills/${ID}x`,
    `/skills/msg_AbCdEfGhIjKlMnOpQrStUv`,
    `/skills/${ID}/../x`,
  ])("falls back for %s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 9 (plan 09-07): the list of the received skills is a destination too: the exact path, no
// trailing slash, no query, no sub-page.
describe("safeNext and the list of received skills", () => {
  it("accepts /skills exactly", () => {
    expect(safeNext("/skills")).toBe("/skills");
  });

  it.each([
    "/skills/",
    "/skills?x=1",
    "/skills#x",
    "/Skills",
    "/skillsx",
    "/skills/../x",
    "//evil.example/skills",
  ])("falls back for %s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 9 (plan 09-09): the withdrawal confirmation of the sender is a destination a sign-in leads
// back to, on its own exact path: no sub-page, no query, no other action word.
describe("safeNext and the withdrawal of a skill", () => {
  const MESSAGE = "msg_AbCdEfGhIjKlMnOpQrStUv";

  it("accepts /envois/<message id>/retirer exactly", () => {
    expect(safeNext(`/envois/${MESSAGE}/retirer`)).toBe(
      `/envois/${MESSAGE}/retirer`,
    );
  });

  it.each([
    `/envois/${MESSAGE}/retirer/`,
    `/envois/${MESSAGE}/retirer?x=1`,
    `/envois/${MESSAGE}/retirer#x`,
    `/envois/${MESSAGE}/retirer/x`,
    `/envois/${MESSAGE}/retirers`,
    "/envois/msg_short/retirer",
    `/envois/${MESSAGE}/retirer/../x`,
  ])("falls back for %s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 10 (plan 10-08): the send lists page, one list and the web composer are destinations a
// sign-in can lead back to: the exact path, no trailing slash, no query, no sub-page (the member,
// rename and delete routes are POSTs or confirmation pages that come back to the list itself).
describe("safeNext and the send lists and the composer", () => {
  const LIST = "ls_AbCdEfGhIjKlMnOpQrStUv";

  it.each(["/listes", `/listes/${LIST}`, "/briefs/nouveau"])(
    "accepts %s exactly",
    (value) => {
      expect(safeNext(value)).toBe(value);
    },
  );

  it.each([
    "/listes/",
    "/listes?x=1",
    "/listes#x",
    "/Listes",
    "/listesx",
    `/listes/${LIST}/`,
    `/listes/${LIST}/membres`,
    `/listes/${LIST}/renommer`,
    `/listes/${LIST}/supprimer`,
    `/listes/${LIST}?msg=creee`,
    `/listes/${LIST}x`,
    "/listes/ls_short",
    `/listes/sk_${LIST.slice(3)}`,
    `/listes/${LIST}/../x`,
    `//evil.example/listes/${LIST}`,
    "/briefs/nouveau/",
    "/briefs/nouveau?modele=passation",
    "/briefs",
    "/briefs/",
    "/briefs/nouveaux",
  ])("falls back for %s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});
