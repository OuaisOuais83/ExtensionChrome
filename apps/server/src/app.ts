// Default handler of the OAuthProvider: everything that is not /mcp, /token, /register or a
// discovery document. Mounts the consent page and keeps the plan-01 status page and 404.
import { Hono } from "hono";
import {
  type AuthorizeBindings,
  authorizeGet,
  authorizePost,
} from "./authorize.tsx";

const TEXT_PLAIN = "text/plain; charset=utf-8";

export const app = new Hono<{ Bindings: AuthorizeBindings }>();

app.get("/", (c) =>
  c.text(`${c.env.PRODUCT_NAME} — service en cours de test.`, 200, {
    "Content-Type": TEXT_PLAIN,
  }),
);
app.get("/authorize", authorizeGet);
app.post("/authorize", authorizePost);
app.all("*", (c) =>
  c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN }),
);
