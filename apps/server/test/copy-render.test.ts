// The copy mechanism of plan 08-06 (UI-SPEC D127-D132, decision C12), proven on synthetic pages:
// the CopyButton markup inside CopyField and CommandBlock, the policy that follows the content
// (CSP_COPY and one deferred script only when the HTML holds a copy button) and the CSS class. No
// real page carries a copy button yet: plan 08-07 switches them on and proves the policy route by
// route.
import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { CommandBlock, CopyField } from "../src/ui/components.tsx";
import {
  CSP_COPY,
  CSP_NOTIFICATIONS,
  CSP_PAGE,
  Page,
  renderPage,
} from "../src/ui/page.tsx";

const ASK = "Lis mes messages HopBrief.";
const OK = "Copié.";
const ECHEC = "Copie impossible. Sélectionnez le texte, puis copiez-le.";
const SCRIPT_TAG = '<script src="/assets/copier.js" defer=""></script>';

const html = (node: { toString(): string | Promise<string> }): string =>
  String(node.toString());

function field(props: Record<string, unknown> = {}) {
  return CopyField({
    id: "phrase",
    label: "Le texte à coller dans Claude",
    value: ASK,
    hint: "Aide du champ.",
    ...props,
  } as Parameters<typeof CopyField>[0]);
}

function block(props: Record<string, unknown> = {}) {
  return CommandBlock({
    label: "Empreinte du reçu",
    text: "a".repeat(64),
    ...props,
  } as Parameters<typeof CommandBlock>[0]);
}

function pageOf(...children: unknown[]) {
  return jsx(
    Page,
    { title: "Essai", productName: "HopBrief", shell: "focus" },
    ...(children as never[]),
  );
}

const CONTROL = (id: string, what: string) =>
  `<div class="copy-control"><button type="button" class="btn btn--secondary" data-copier="${id}" data-copier-statut="${id}-statut" data-copier-ok="${OK}" data-copier-echec="${ECHEC}" hidden="">` +
  `<span data-etat="repos">Copier<span class="sr-only"> ${what}</span></span>` +
  `<span data-etat="fait" hidden=""><svg`;

describe("CSP_COPY", () => {
  // Quick task M1 hardening: worker-src 'none', so that a same-origin script (the notifications
  // opt-in, the push worker) can never register a service worker from a copy page.
  it("is the page policy plus script-src 'self' and worker-src 'none', and nothing else", () => {
    expect(CSP_COPY).toBe(`${CSP_PAGE}; script-src 'self'; worker-src 'none'`);
    expect(CSP_COPY).toContain("worker-src 'none'");
    expect(CSP_COPY).not.toContain("connect-src");
    expect(CSP_COPY).not.toContain("unsafe");
    expect(CSP_COPY).not.toContain("nonce");
  });
});

describe("CopyField with a copy button", () => {
  it("renders the control after the hint: hidden button, named target, empty polite status", () => {
    const out = html(field({ copy: true }));
    const hint = '<p class="field-message" id="phrase-aide">Aide du champ.</p>';
    expect(out).toContain(hint);
    const control = out.slice(out.indexOf(hint) + hint.length);
    expect(
      control.startsWith(CONTROL("phrase", "Le texte à coller dans Claude")),
    ).toBe(true);
    expect(control).toContain("Copié</span></button>");
    expect(control).toContain(
      '<p class="sr-only" role="status" aria-live="polite" id="phrase-statut"></p></div>',
    );
    expect(control.endsWith("</div></div>")).toBe(true);
    // The check icon sits in the done label only.
    expect(control.match(/<svg/g)?.length).toBe(1);
  });

  it("names the target with copyWhat when the page gives it", () => {
    const out = html(field({ copy: true, copyWhat: "le texte complet" }));
    expect(out).toContain(
      '<span data-etat="repos">Copier<span class="sr-only"> le texte complet</span></span>',
    );
  });

  it("is byte-identical to the former field without copy, or with copy false", () => {
    const plain = html(field());
    expect(html(field({ copy: false }))).toBe(plain);
    expect(plain).not.toContain("data-copier");
    expect(plain).not.toContain("hidden");
    expect(plain).not.toContain("role=");
    expect(plain).toBe(
      '<div class="field"><label for="phrase">Le texte à coller dans Claude</label>' +
        '<textarea id="phrase" class="copyfield" readonly="" rows="12" spellcheck="false" autocomplete="off" wrap="soft" dir="auto" aria-describedby="phrase-aide">Lis mes messages HopBrief.</textarea>' +
        '<p class="field-message" id="phrase-aide">Aide du champ.</p></div>',
    );
  });
});

describe("CommandBlock with a copy button", () => {
  it("puts the id on the code element and renders the same control", () => {
    const out = html(block({ id: "empreinte-recu", copy: true }));
    expect(out).toContain(
      `<code class="cmd" tabindex="0" id="empreinte-recu">${"a".repeat(64)}</code>`,
    );
    expect(out).toContain(CONTROL("empreinte-recu", "Empreinte du reçu"));
    expect(out).toContain('id="empreinte-recu-statut"></p></div>');
    expect(out.indexOf('<p class="cmd-hint">')).toBeLessThan(
      out.indexOf("copy-control"),
    );
  });

  it("uses copyWhat for the hidden name", () => {
    const out = html(
      block({ id: "x", copy: true, copyWhat: "l'empreinte du reçu d'envoi" }),
    );
    expect(out).toContain(
      'Copier<span class="sr-only"> l&#39;empreinte du reçu d&#39;envoi</span>',
    );
  });

  it("throws at render when a copy is asked without an id", () => {
    expect(() => html(block({ copy: true }))).toThrow();
  });

  it("is byte-identical to the former block without copy, id or not", () => {
    const plain = html(block());
    expect(html(block({ copy: false }))).toBe(plain);
    expect(html(block({ id: "empreinte-recu" }))).toBe(plain);
    expect(html(block({ id: "empreinte-recu", copy: false }))).toBe(plain);
    expect(plain).not.toContain("data-copier");
    expect(plain).toBe(
      '<div class="cmd-block"><p class="cmd-label">Empreinte du reçu</p>' +
        `<code class="cmd" tabindex="0">${"a".repeat(64)}</code>` +
        '<p class="cmd-hint">Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.</p></div>',
    );
  });
});

describe("renderPage follows the content", () => {
  async function render(
    node: unknown,
    init?: Parameters<typeof renderPage>[1],
  ) {
    const response = await renderPage(node as never, init);
    return { response, body: await response.text() };
  }

  it("serves CSP_COPY and one deferred script before </body> when the HTML holds a copy button", async () => {
    const { response, body } = await render(
      pageOf(field({ copy: true }), block({ id: "empreinte", copy: true })),
    );
    expect(response.headers.get("content-security-policy")).toBe(CSP_COPY);
    expect(body.endsWith(`${SCRIPT_TAG}</body></html>`)).toBe(true);
    expect(body.match(/<script/g)?.length).toBe(1);
    expect(body.match(/data-copier="/g)?.length).toBe(2);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps CSP_PAGE, no script and the former body on a page without a copy button", async () => {
    const node = pageOf(field(), block({ id: "empreinte" }));
    const { response, body } = await render(node);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(body).not.toContain("<script");
    expect(body.endsWith("</body></html>")).toBe(true);
    expect(body).toBe(`<!doctype html>${html(node)}`);
  });

  it("accepts an explicit page policy with a copy button", async () => {
    const { response } = await render(pageOf(field({ copy: true })), {
      csp: "page",
    });
    expect(response.headers.get("content-security-policy")).toBe(CSP_COPY);
  });

  it("throws when a copy page also asks for another policy", async () => {
    for (const csp of ["notifications", "authorize"] as const) {
      await expect(
        render(pageOf(field({ copy: true })), { csp }),
      ).rejects.toThrow("copy_with_other_csp");
    }
  });

  it("keeps the other policies on pages without a copy button", async () => {
    const notifications = await render(pageOf(field()), {
      csp: "notifications",
    });
    expect(notifications.response.headers.get("content-security-policy")).toBe(
      CSP_NOTIFICATIONS,
    );
    expect(notifications.body).not.toContain("copier.js");
  });

  it("is not fooled by third-party text that spells the marker: hono escapes it", async () => {
    const hostile = '<button data-copier="x"></button></body>';
    const { response, body } = await render(
      pageOf(block({ text: hostile, label: hostile })),
    );
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(body).not.toContain("<script");
    expect(body).not.toContain('<button data-copier="x"');
    expect(body).toContain("&lt;button data-copier=&quot;x&quot;&gt;");
  });

  it("writes the script once even when the text holds a closing body tag", async () => {
    const { body } = await render(
      pageOf(
        block({ text: "</body>", id: "z", copy: true }),
        field({ copy: true }),
      ),
    );
    expect(body.match(/copier\.js/g)?.length).toBe(1);
    expect(body.endsWith(`${SCRIPT_TAG}</body></html>`)).toBe(true);
  });
});
