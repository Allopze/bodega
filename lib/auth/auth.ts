import NextAuth, { CredentialsSignin } from "next-auth"
import Credentials from "next-auth/providers/credentials"
import { db } from "@/db"
import { users } from "@/db/schema"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { applyRbacToToken, getUserRbacById } from "@/lib/auth/rbac"
import { verifyPassword } from "@/lib/auth/password-hash"
import { isPasswordSetupPending } from "@/lib/auth/password-setup"
import { SESSION_ISSUED_AT_CLAIM, isSessionRevokedByCredentialChange } from "@/lib/auth/session-revocation"
import { isTemporaryAccountExpired } from "@/lib/auth/temporary-account"
import { resolveTrustedClientIp } from "@/lib/security/login-rate-limit-ip"

import { headers } from "next/headers"
import {
  CONNECTION_LIMIT,
  checkRateLimit as persistentCheckRateLimit,
  recordFailure as persistentRecordFailure,
  recordSuccess as persistentRecordSuccess,
} from "@/lib/services/rate-limit"

const loginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
})

// Dummy hash for timing-safe comparison when user doesn't exist (prevents user enumeration).
const DUMMY_HASH = "$2a$12$LJ3m4ys3Lz0YBNourRNBHOVFPlAGm9koCpx/RTz8uVzNoMKCeVBCO"

// U-02: Custom error classes with machine-readable codes so use-login.ts can
// show a specific message instead of the generic "Correo o contraseña incorrectos."
class IpRateLimited extends CredentialsSignin {
  code = "ip_rate_limited"
}
class EmailRateLimited extends CredentialsSignin {
  code = "email_rate_limited"
}

const authUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? (
  process.env.NODE_ENV === "production" ? process.env.APP_URL : undefined
)

if (authUrl) {
  process.env.AUTH_URL ??= authUrl
}

function parseSecretList(value: string | undefined): string[] {
  return value
    ?.split(",")
    .map((secret) => secret.trim())
    .filter(Boolean) ?? []
}

const authSecrets = [
  process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  ...parseSecretList(process.env.AUTH_SECRET_PREVIOUS ?? process.env.NEXTAUTH_SECRET_PREVIOUS),
].filter((secret): secret is string => Boolean(secret))

/** Load user with full roles/permissions from DB */
async function getUserWithAuth(email: string) {
  const user = await db.query.users.findFirst({
    where: eq(users.email, email.toLowerCase()),
  })
  if (!user || !user.isActive || isTemporaryAccountExpired(user)) return null
  const rbac = await getUserRbacById(user.id)
  if (!rbac || !rbac.isActive) return null

  return {
    ...rbac,
    _hashedPassword: user.hashedPassword,
    _passwordSetupPending: isPasswordSetupPending(user.hashedPassword),
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  ...(authSecrets.length > 0 ? { secret: authSecrets } : {}),

  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email:    { label: "Correo electrónico", type: "email" },
        password: { label: "Contraseña", type: "password" },
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials)
        if (!parsed.success) return null

        const email = parsed.data.email.toLowerCase()
        let clientIp = "unresolved"
        try {
          const headersList = await headers()
          clientIp = resolveTrustedClientIp(headersList)
        } catch {
          // A shared key is safe if request headers are unavailable: it cannot
          // be split by an attacker into unlimited per-IP rate-limit buckets.
        }

        const ipCheck = await persistentCheckRateLimit(clientIp)
        if (!ipCheck.allowed) {
          // U-02: use CredentialsSignin subclass so next-auth surfaces the reason
          // in the client as `result.code`; `result.error` always says "CredentialsSignin".
          throw new IpRateLimited(`Blocked for ${Math.ceil(ipCheck.waitTimeRemainingMs / 60000)} min`)
        }

        const emailCheck = await persistentCheckRateLimit(email)
        if (!emailCheck.allowed) {
          throw new EmailRateLimited(`Blocked for ${Math.ceil(emailCheck.waitTimeRemainingMs / 60000)} min`)
        }

        const userWithAuth = await getUserWithAuth(email)

        // Always compare to prevent timing oracle (user enumeration via response time).
        // `verifyPassword` aplica la misma regla de espacios del borde que al
        // fijar la clave (M23); la clave llega tal cual desde los dos logins.
        const hashToCompare = userWithAuth?._hashedPassword ?? DUMMY_HASH
        const valid = await verifyPassword(parsed.data.password, hashToCompare)

        if (!userWithAuth || userWithAuth._passwordSetupPending || !valid) {
          await persistentRecordFailure(clientIp, CONNECTION_LIMIT)
          await persistentRecordFailure(email)
          return null
        }

        // Sólo se limpia el contador de la cuenta. El de la IP NO se borra: en una faena detrás de
        // NAT, un login correcto de una persona reiniciaría el límite de todas las demás (APP-8).
        await persistentRecordSuccess(email)

        const { _hashedPassword: _, _passwordSetupPending: __, ...safeUser } = userWithAuth
        return safeUser
      },
    }),
  ],

  session: { strategy: "jwt" },

  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        // First sign-in: embed RBAC into JWT
        const u = user as Omit<NonNullable<Awaited<ReturnType<typeof getUserWithAuth>>>, "_hashedPassword" | "_passwordSetupPending">
        applyRbacToToken(token, u)
        /*
         * AUTH-003 (auditoría 2026-09-14): marca propia con el instante del
         * inicio de sesión. No se usa `iat` porque Auth.js lo reescribe cada vez
         * que reemite la cookie, con lo que "cuándo empezó esta sesión" se
         * perdía y no había contra qué comparar la revocación.
         */
        token[SESSION_ISSUED_AT_CLAIM] = Date.now()
        return token
      }
      if (token.id) {
        // Security audit S-03: bypass the in-memory cache on every request
        // so revocations take effect immediately on this replica. The cache
        // still serves other code paths (e.g. middleware helpers) with a
        // 5s TTL. Admins also call clearUserRbacCache() on mutations, so
        // even other paths get fresh data right away.
        const snapshot = await getUserRbacById(token.id as string, /* bypassCache */ true)
        /*
         * AUTH-003: restablecer la contraseña sólo cambiaba el hash; una sesión
         * JWT emitida antes seguía entrando a todas las rutas protegidas hasta
         * expirar sola. Devolver null aquí descarta el token: la sesión anterior
         * al cambio de credencial deja de existir en la siguiente verificación.
         */
        if (isSessionRevokedByCredentialChange(token[SESSION_ISSUED_AT_CLAIM], snapshot?.sessionsValidFrom)) {
          return null
        }
        // Portal de mandantes: al quitarle el acceso, la sesión de la persona termina en la siguiente petición.
        if (!snapshot && token.clientId) return null
        applyRbacToToken(token, snapshot)
      }
      return token
    },
    async session({ session, token }) {
      session.user.id               = token.id as string
      session.user.roles            = token.roles as string[]
      session.user.permissions      = token.permissions as string[]
      session.user.worksiteIds      = token.worksiteIds as string[]
      session.user.depotWorksiteIds = (token.depotWorksiteIds as string[] | undefined) ?? []
      session.user.primaryWorksiteId = token.primaryWorksiteId as string | null
      session.user.clientId         = (token.clientId as string | null | undefined) ?? null
      session.user.avatarColor      = token.avatarColor as string | null
      session.user.isActive         = token.isActive as boolean
      session.user.isGlobal         = token.isGlobal as boolean
      session.user.sessionIssuedAt  = typeof token[SESSION_ISSUED_AT_CLAIM] === "number" ? token[SESSION_ISSUED_AT_CLAIM] as number : undefined
      // `iat` es la última vez que Auth.js firmó la cookie (ver `session-revocation.ts`).
      session.user.sessionRenewedAt = typeof token.iat === "number" ? token.iat * 1000 : undefined
      return session
    },
  },

  pages: {
    signIn:  "/login",
    signOut: "/login",
    error:   "/login",
  },
})
