// Opt-in and opt-out script of /notifications, the only script of the site (UI-SPEC D80, D81,
// P45, P47; research Pattern 5). Loaded with defer from the one page whose policy allows it.
//
// It holds no text: every state block is rendered by the server with the hidden attribute and a
// data-etat name, and this script only toggles hidden and aria-busy. It finds elements by id,
// tag name and data attributes, never by class. Permission is asked only by a click: the click
// handler calls subscribe first, so the gesture is still alive, and only then talks to the
// server. The service worker is registered at load; the page is outside its scope, so the
// ready promise of the browser is never used (it would never settle).
(function () {
  const g = globalThis;

  // The eleven data-etat names the page renders.
  const ETAT = {
    sansScript: "sans-script",
    actif: "actif",
    nonPrisEnCharge: "non-pris-en-charge",
    aActiver: "a-activer",
    enCours: "en-cours",
    bloque: "bloque",
    echecNavigateur: "echec-navigateur",
    echecService: "echec-service",
    echecSession: "echec-session",
    echecLimite: "echec-limite",
    echecAutre: "echec-autre",
  };
  const FAILURES = [
    ETAT.echecNavigateur,
    ETAT.echecService,
    ETAT.echecSession,
    ETAT.echecLimite,
    ETAT.echecAutre,
  ];

  const WORKER = "/assets/push/sw.js";
  const SCOPE = "/assets/push/";
  const SUBSCRIBE = "/notifications/abonnements";
  const LEAVE = "/notifications/desabonnement";
  const DONE = "/notifications?msg=activees";
  const TIMEOUT_MS = 15000;
  // base64url, for the application server key.
  const ALPHABET =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  const region = g.document.getElementById("notifications");
  if (!region) {
    return;
  }

  function noop() {}

  const blocks = Array.from(region.children).filter(function (block) {
    return block.dataset && block.dataset.etat;
  });

  function set(name, visible) {
    blocks.forEach(function (block) {
      if (block.dataset.etat === name) {
        block.hidden = !visible;
      }
    });
  }

  // Exactly these blocks visible.
  function only(names) {
    blocks.forEach(function (block) {
      block.hidden = names.indexOf(block.dataset.etat) < 0;
    });
  }

  function tagged(tag) {
    return Array.from(region.getElementsByTagName(tag));
  }

  const button =
    tagged("button").filter(function (item) {
      return item.dataset && item.dataset.action === "activer";
    })[0] || null;
  const leaveForms = tagged("form").filter(function (form) {
    return form.getAttribute("action") === LEAVE;
  });

  const supported =
    "serviceWorker" in g.navigator &&
    "PushManager" in g &&
    "Notification" in g;
  if (!supported) {
    only([ETAT.nonPrisEnCharge]);
    return;
  }

  let registered;
  try {
    registered = Promise.resolve(
      g.navigator.serviceWorker.register(WORKER, {
        scope: SCOPE,
        updateViaCache: "none",
      }),
    );
  } catch (error) {
    registered = Promise.reject(error);
  }
  registered.catch(noop);

  // The registration once its worker is active (push subscription needs one).
  function whenActive(registration) {
    return new Promise(function (resolve, reject) {
      if (registration.active) {
        resolve(registration);
        return;
      }
      const worker = registration.installing || registration.waiting;
      if (!worker) {
        reject(registration);
        return;
      }
      worker.addEventListener("statechange", function () {
        if (worker.state === "activated") {
          resolve(registration);
        } else if (worker.state === "redundant") {
          reject(registration);
        }
      });
    });
  }
  const ready = registered.then(whenActive);
  ready.catch(noop);

  function decode(text) {
    const bytes = [];
    let bits = 0;
    let acc = 0;
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charAt(i);
      if (c === "=") {
        continue;
      }
      const value = ALPHABET.indexOf(c);
      if (value < 0) {
        throw new Error();
      }
      acc = (acc << 6) | value;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 255);
        acc = acc & ((1 << bits) - 1);
      }
    }
    if (bytes.length === 0) {
      throw new Error();
    }
    return new Uint8Array(bytes);
  }

  // First paint of the JavaScript states. The line for browsers without script goes away.
  set(ETAT.sansScript, false);
  const permission = g.Notification.permission;
  if (permission === "denied") {
    only([ETAT.bloque]);
  } else if (permission !== "granted" || region.dataset.abonne !== "oui") {
    only([ETAT.aActiver]);
  } else {
    // Granted and known to the server: the server block stays until the browser answers.
    ready
      .then(function (registration) {
        return registration.pushManager.getSubscription();
      })
      .then(
        function (subscription) {
          only([subscription ? ETAT.actif : ETAT.aActiver]);
        },
        function () {
          only([ETAT.aActiver]);
        },
      );
  }

  let busy = false;

  function fail(name) {
    set(ETAT.enCours, false);
    set(name, true);
    button.removeAttribute("aria-busy");
    button.focus();
    busy = false;
  }

  function reasonFor(status) {
    if (status === 422) {
      return ETAT.echecService;
    }
    if (status === 401) {
      return ETAT.echecSession;
    }
    if (status === 429) {
      return ETAT.echecLimite;
    }
    return ETAT.echecAutre;
  }

  function post(subscription) {
    const controller =
      typeof g.AbortController === "function" ? new g.AbortController() : null;
    const timer = controller
      ? g.setTimeout(function () {
          controller.abort();
        }, TIMEOUT_MS)
      : 0;
    const init = {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    };
    if (controller) {
      init.signal = controller.signal;
    }
    return g.fetch(SUBSCRIBE, init).finally(function () {
      if (controller) {
        g.clearTimeout(timer);
      }
    });
  }

  async function activate() {
    if (busy) {
      return;
    }
    busy = true;
    FAILURES.forEach(function (name) {
      set(name, false);
    });
    set(ETAT.enCours, true);
    button.setAttribute("aria-busy", "true");
    let subscription;
    try {
      const key = decode(region.dataset.cle || "");
      const registration = await ready;
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
    } catch (error) {
      fail(ETAT.echecNavigateur);
      return;
    }
    let response;
    try {
      response = await post(subscription);
    } catch (error) {
      fail(ETAT.echecAutre);
      return;
    }
    if (response.status === 204) {
      g.location.assign(DONE);
      return;
    }
    fail(reasonFor(response.status));
  }

  if (button) {
    button.addEventListener("click", function () {
      activate();
    });
  }

  // Switching off here: drop the browser subscription and the worker, then let the form run.
  function attempt(step) {
    return Promise.resolve()
      .then(step)
      .catch(noop);
  }

  function leave() {
    return registered
      .then(function (registration) {
        return attempt(function () {
          return registration.pushManager.getSubscription().then(function (subscription) {
            return subscription ? subscription.unsubscribe() : null;
          });
        }).then(function () {
          return attempt(function () {
            return registration.unregister();
          });
        });
      })
      .catch(noop);
  }

  leaveForms.forEach(function (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      leave().then(function () {
        form.submit();
      });
    });
  });
})();
