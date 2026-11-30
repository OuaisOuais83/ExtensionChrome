// Per-request Better Auth factory. The D1 binding only lives during a request, so an
// instance is built for each request and never memoised. Sign-in is passwordless: an e-mail
// code (emailOTP) or Google. Every option below is a phase-2 decision (see 02-01-PLAN.md).
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { logEvent } from "../log.ts";

// Sends the sign-in code. Injected so the factory never knows the transport (Resend, local
// dev mailbox or an in-memory outbox in tests).
export interface AuthMailer {
  sendSignInCode(to: string, code: string): Promise<void>;
}

// For instances that only read sessions: asking them to send a code is a programming error.
export const NO_MAIL: AuthMailer = {
  async sendSignInCode() {
    throw new Error("mailer_unavailable");
  },
};

export const AUTH_BASE_PATH = "/api/auth";

const MIN_SECRET_LENGTH = 32;
// Wrong codes tolerated per verification row: the code page reads the same number to tell a
// locked code from one that still has attempts.
export const OTP_ALLOWED_ATTEMPTS = 3;
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 30; // A1: 30 days
const SESSION_REFRESH_SECONDS = 60 * 60 * 24; // A1: slide once a day

export interface CreateAuthOptions {
  // Schema validation costs about eleven D1 queries per request: off in production, on in the
  // contract test only (research Pitfall 1).
  validateSchema?: boolean;
}

export function createAuth(
  env: Env,
  mailer: AuthMailer,
  options: CreateAuthOptions = {},
) {
  // Fail closed: a missing or short secret must never reach Better Auth's own default.
  if (
    typeof env.BETTER_AUTH_SECRET !== "string" ||
    env.BETTER_AUTH_SECRET.length < MIN_SECRET_LENGTH
  ) {
    throw new Error("auth_secret_missing");
  }
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            includeGrantedScopes: false,
            // No avatar: the product never stores or shows a Google picture. The installed
            // type is string | undefined (not null); the provider spreads this over its own
            // mapping, so an explicit undefined overrides the id-token picture.
            mapProfileToUser: () => ({ image: undefined }),
          },
        }
      : {};

  return betterAuth({
    database: env.DB,
    baseURL: base,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [base],
    emailAndPassword: { enabled: false },
    socialProviders: google,
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: OTP_ALLOWED_ATTEMPTS,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") {
            throw new Error("unsupported_otp_type");
          }
          // Awaited, never backgrounded: a swallowed send error leaves the user waiting
          // for a code that never arrives (research Pitfall 10).
          await mailer.sendSignInCode(email, otp);
        },
      }),
    ],
    user: {
      validateUserInfo: ({ source }) => {
        if (
          source.oauth?.providerId === "google" &&
          source.oauth.profile?.email_verified !== true
        ) {
          return { error: "email_not_verified" };
        }
      },
    },
    databaseHooks: {
      account: {
        create: {
          // No Google token is ever stored.
          before: async (account) => ({
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
            },
          }),
        },
      },
    },
    session: {
      expiresIn: SESSION_LIFETIME_SECONDS,
      updateAge: SESSION_REFRESH_SECONDS,
    },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { validateSchema: options.validateSchema ?? false },
    },
    // The library logs messages that can carry e-mails or origins. Only the level goes through
    // the log seam; an unexpected level string is rejected there (log_rejected), never echoed.
    logger: {
      log: (level) => logEvent({ event: "auth_log", authLevel: level }),
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
