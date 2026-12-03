// The empty-tray glyph on every « nothing yet » screen of the app (plan 07-06, UI-SPEC D112, D96):
// section.empty starts with FigEmpty and its words are untouched (the page suites keep asserting
// them). Five pages hold an empty section: /messages, /envois (no contact, and a contact with
// nothing sent), /contacts, /appareils and /envois-en-attente.
import { describe, expect, it } from "vitest";
import { signInTestUser } from "./helpers/oauth-flow.ts";
import { accountWithClaude, insertContactPair } from "./helpers/phase3.ts";
import { freshEmail, page } from "./helpers/signin.ts";

const GLYPH = '<svg class="fig empty-figure"';

// The first section.empty of a page, from its opening tag to its closing tag.
function emptySection(html: string): string {
  const start = html.indexOf('<section class="empty">');
  expect(start, "no section.empty on the page").toBeGreaterThan(-1);
  const end = html.indexOf("</section>", start);
  return html.slice(start, end + "</section>".length);
}

function glyphFirst(html: string): void {
  const section = emptySection(html);
  const inner = section.slice('<section class="empty">'.length);
  expect(inner.startsWith(GLYPH)).toBe(true);
  expect(inner.includes('aria-hidden="true"')).toBe(true);
  expect(section.match(/<svg/g)).toHaveLength(1);
  expect(inner.indexOf("</svg>")).toBeLessThan(inner.search(/<h[23]/));
}

describe("the empty-tray glyph", () => {
  it("opens the empty inbox", async () => {
    const email = freshEmail("empty-msg");
    const cookie = await signInTestUser(email, "Personne Vide");
    const { response, html } = await page("/messages", cookie);
    expect(response.status).toBe(200);
    glyphFirst(html);
    expect(emptySection(html)).toContain(
      "<h2>Aucun message pour le moment.</h2>",
    );
  });

  it("opens the empty sent list, with and without a contact", async () => {
    const lonely = await accountWithClaude("empty-env-1", "Personne Seule");
    const one = await page("/envois", lonely.cookie);
    expect(one.response.status).toBe(200);
    glyphFirst(one.html);
    expect(one.text).toContain("Aucun message envoyé pour le moment.");

    const withContact = await accountWithClaude("empty-env-2", "Avec Contact");
    const other = await accountWithClaude("empty-env-3", "Autre Contact");
    await insertContactPair(withContact.id, other.id);
    const two = await page("/envois", withContact.cookie);
    expect(two.response.status).toBe(200);
    glyphFirst(two.html);
    expect(two.text).not.toContain("Commencez par inviter");
  });

  it("opens the empty contact list", async () => {
    const email = freshEmail("empty-ct");
    const cookie = await signInTestUser(email, "Sans Contact");
    const { response, html, text } = await page("/contacts", cookie);
    expect(response.status).toBe(200);
    glyphFirst(html);
    expect(text).toContain("Aucun contact pour le moment.");
  });

  it("opens the empty list of connected Claudes", async () => {
    const email = freshEmail("empty-cl");
    const cookie = await signInTestUser(email, "Sans Claude");
    const { response, html, text } = await page("/appareils", cookie);
    expect(response.status).toBe(200);
    glyphFirst(html);
    expect(text).toContain("Aucun assistant n'est relié à votre compte.");
  });

  it("opens the empty list of held sends", async () => {
    const email = freshEmail("empty-pend");
    const cookie = await signInTestUser(email, "Sans Attente");
    const { response, html, text } = await page("/envois-en-attente", cookie);
    expect(response.status).toBe(200);
    glyphFirst(html);
    expect(text).toContain("Aucun envoi en attente.");
  });

  it("is a glyph per empty section and nowhere else on the pages that are not empty", async () => {
    const claude = await accountWithClaude("empty-full", "Avec Claude");
    const connected = await page("/appareils", claude.cookie);
    expect(connected.response.status).toBe(200);
    expect(connected.html.includes(GLYPH)).toBe(false);
  });
});
