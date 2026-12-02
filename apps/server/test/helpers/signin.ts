// Sign-in helpers shared by the sign-in suites: form posts through SELF.fetch with a unique
// client address per call (Better Auth's rate limit is shared between the tests of a file),
// the in-memory outbox of the "test" e-mail transport, and a one-call account creation.
import { SELF } from "cloudflare:test";
import { testOutbox } from "../../src/email/sender.ts";
import { BASE } from "./oauth-flow.ts";

const NO_BREAK_SPACE = String.fromCharCode(0xa0);

let counter = 0;
function unique(): number {
  counter += 1;
  return counter;
}

export function freshIp(): string {
  return `198.51.100.${unique()}`;
}

export function freshEmail(prefix = "nouveau"): string {
  return `${prefix}-${unique()}-${Date.now().toString(36)}@relay.invalid`;
}

// hono/jsx escapes text nodes; decode the five entities and the no-break space so assertions
// read like the page.
export function decode(html: string): string {
  return html
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replaceAll(NO_BREAK_SPACE, " ");
}

export interface PostOptions {
  ip?: string;
  headers?: Record<string, string>;
  withOrigin?: boolean;
  cookie?: string;
}

export async function post(
  path: string,
  fields: Record<string, string>,
  options: PostOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    "CF-Connecting-IP": options.ip ?? freshIp(),
    ...options.headers,
  };
  if (options.withOrigin !== false && !("Origin" in headers)) {
    headers.Origin = BASE;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  return SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams(fields).toString(),
  });
}

export async function page(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: cookie ? { Cookie: cookie } : {},
  });
  const html = await response.text();
  return { response, html, text: decode(html) };
}

// The markup of an address shown at heading size (EmailAddress, review pass 2): the local part and
// « @domain » in two boxes with a break opportunity before « @ ».
export function addressHtml(email: string): string {
  const at = email.lastIndexOf("@");
  return `<span class="addr-part">${email.slice(0, at)}</span><wbr/><span class="addr-part">${email.slice(at)}</span>`;
}

export function h1Of(html: string): string {
  return decode(/<h1[^>]*>(.*?)<\/h1>/s.exec(html)?.[1] ?? "");
}

export function codeSentTo(email: string): string {
  const message = testOutbox()
    .filter((candidate) => candidate.to === email)
    .at(-1);
  return /^([0-9]{6}) /.exec(message?.subject ?? "")?.[1] ?? "";
}

export function cookieJar(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

// Creates an account through the real routes (code request, then code) and returns its
// session cookie. The account has no display name yet.
export async function signIn(
  email = freshEmail(),
  next = "/installer",
): Promise<{ email: string; cookie: string; response: Response }> {
  const ip = freshIp();
  await post("/connexion/email", { email, next }, { ip });
  const response = await post(
    "/connexion/code",
    { email, code: codeSentTo(email), next },
    { ip },
  );
  return { email, cookie: cookieJar(response), response };
}
