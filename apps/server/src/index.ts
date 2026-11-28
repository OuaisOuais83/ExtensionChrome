import { type LogEvent, logEvent, routeTemplate } from "./log.ts";

const TEXT_PLAIN = "text/plain; charset=utf-8";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const start = Date.now();
    const { pathname } = new URL(request.url);

    const response =
      request.method === "GET" && pathname === "/"
        ? new Response(`${env.PRODUCT_NAME} — service en cours de test.`, {
            status: 200,
            headers: { "Content-Type": TEXT_PLAIN },
          })
        : new Response("Introuvable.", {
            status: 404,
            headers: { "Content-Type": TEXT_PLAIN },
          });

    logEvent({
      event: "http_request",
      // Validated at runtime by the log whitelist: an unknown verb yields log_rejected.
      method: request.method as LogEvent["method"],
      route: routeTemplate(pathname),
      status: response.status,
      ms: Date.now() - start,
    });
    return response;
  },
} satisfies ExportedHandler<Env>;
