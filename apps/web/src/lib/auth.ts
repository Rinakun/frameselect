import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db, schema } from "@frameselect/db";
import { hashSecret, verifySecret } from "@frameselect/core";
import { escapeHtml, sendEmail } from "./email";

const baseURL = process.env.BETTER_AUTH_URL ?? process.env.APP_URL ?? "http://localhost:3000";

export const auth = betterAuth({
  appName: "Frameselect",
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    password: {
      hash: hashSecret,
      verify: ({ hash, password }) => verifySecret(hash, password),
    },
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Atur ulang kata sandi Frameselect",
        html: `<p>Halo ${escapeHtml(user.name)},</p><p>Gunakan tautan berikut untuk mengatur ulang kata sandi Anda. Tautan ini akan kedaluwarsa.</p><p><a href="${url}">Atur ulang kata sandi</a></p>`,
      });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: false },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    cookiePrefix: "frameselect",
  },
  user: {
    additionalFields: {
      platformRole: { type: "string", required: false, defaultValue: "member", input: false },
    },
  },
  trustedOrigins: [baseURL],
});

export type AuthSession = typeof auth.$Infer.Session;
