// The copy script of phase 8 (plan 08-06; UI-SPEC D127-D129; decisions C11 and C15), served at
// /assets/copier.js by static-assets.ts and loaded, deferred, only by a page that holds a copy
// button (renderPage decides from the rendered markup, never a route).
//
// It lives here as a TypeScript constant and not as a file under public/ because wrangler.jsonc
// types the push scripts as text by exact path: a new file there would need a config change, which
// this phase does not make. The constant is plain ES2019 in an IIFE, with no template
// substitution, no backtick and no backslash, so the raw template cannot alter a character.
//
// Rules, enforced on the text by scripts/copier-script.test.ts:
//  - no sentence: every word the person sees (button labels, the success sentence, the failure
//    sentence) is rendered by the server in the page and read back from data attributes;
//  - text is written through the text-node property only, and the visible state is switched with
//    the hidden property: data never becomes markup;
//  - no dynamic code, no network, no storage, no deprecated clipboard path: the one clipboard
//    call is the asynchronous write, made inside the click handler (a user gesture);
//  - elements are found by id, by tag name and by data attribute, never by class.
// Without the clipboard API nothing is touched: the buttons stay hidden and the textual hint of
// each field remains the way to copy.

export const COPIER_SCRIPT = String.raw`(function () {
  const g = globalThis;
  const nav = g.navigator;
  if (!nav || !nav.clipboard || typeof nav.clipboard.writeText !== "function") {
    return;
  }
  const doc = g.document;
  const DELAY_MS = 2000;

  function wire(button) {
    const target = doc.getElementById(button.dataset.copier);
    if (!target) {
      return;
    }
    let timer = null;

    function status() {
      return doc.getElementById(button.dataset.copierStatut);
    }

    function say(text) {
      const region = status();
      if (region) {
        region.textContent = text;
      }
    }

    function show(name) {
      Array.from(button.getElementsByTagName("span")).forEach(function (span) {
        if (span.dataset && span.dataset.etat) {
          span.hidden = span.dataset.etat !== name;
        }
      });
    }

    function done() {
      if (timer !== null) {
        g.clearTimeout(timer);
      }
      show("fait");
      say(button.dataset.copierOk);
      timer = g.setTimeout(function () {
        timer = null;
        show("repos");
        say("");
      }, DELAY_MS);
    }

    function select() {
      if (target.tagName === "TEXTAREA") {
        if (typeof target.select === "function") {
          target.select();
        }
        return;
      }
      const range = doc.createRange();
      range.selectNodeContents(target);
      const selection = g.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }

    function failed() {
      select();
      say(button.dataset.copierEchec);
    }

    button.hidden = false;
    button.addEventListener("click", function () {
      const text = target.tagName === "TEXTAREA" ? target.value : target.textContent;
      let pending;
      try {
        pending = nav.clipboard.writeText(text);
      } catch (error) {
        failed();
        return;
      }
      pending.then(done, failed);
    });
  }

  Array.from(doc.getElementsByTagName("button")).forEach(function (button) {
    if (button.dataset && button.dataset.copier) {
      wire(button);
    }
  });
})();
`;
