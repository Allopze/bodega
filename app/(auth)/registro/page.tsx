import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { AuthShell } from "@/components/layout/auth-shell"
import { Callout } from "@/components/ui/callout"
import { db } from "@/db"
import { clientPortalUsers, userInvitations, users } from "@/db/schema"
import { auth } from "@/lib/auth/auth"
import { getUserCount, hashInvitationToken } from "@/lib/auth/bootstrap"
import { getInvitationStatus } from "@/lib/auth/invitations"
import { RegisterForm } from "./register-form"

export const metadata: Metadata = {
  title: "Registro",
}

type RegistroPageProps = {
  searchParams: Promise<{ token?: string | string[] }>
}

export default async function RegistroPage({ searchParams }: RegistroPageProps) {
  const params = await searchParams
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? ""
  const userCount = await getUserCount()
  const mode = userCount === 0 ? "bootstrap" : "invite"
  const openAccount = (await auth())?.user

  let initialEmail = ""
  let initialName = ""
  let inviteError: string | undefined
  let inviteNotice: string | undefined

  if (mode === "invite") {
    if (!token) {
      inviteNotice = "Para crear tu cuenta, abre el enlace que te llegó por correo."
    } else {
      const invitation = await db.query.userInvitations.findFirst({
        where: eq(userInvitations.tokenHash, hashInvitationToken(token)),
      })
      const status = invitation && getInvitationStatus(invitation)
      // A los trabajadores los invita Recursos Humanos, siempre con su ficha; a la gente de un mandante, su contacto en Chome.
      const [portal] = invitation
        ? await db.select({ userId: users.id }).from(users)
          .innerJoin(clientPortalUsers, eq(clientPortalUsers.userId, users.id)).where(eq(users.email, invitation.email)).limit(1)
        : []
      const askAgain = `Pide otra ${invitation?.workerId ? "a Recursos Humanos" : portal ? "a tu contacto en Chome" : "al administrador"}.`

      if (!invitation || !status) {
        inviteError = "Este enlace no es válido. Ábrelo de nuevo desde el correo de la invitación."
      } else if (status === "pending") {
        initialEmail = invitation.email
        initialName = invitation.name ?? ""
      } else {
        inviteError = {
          accepted: "Con este enlace ya se creó la cuenta. Inicia sesión con tu correo y tu contraseña.",
          cancelled: `Esta invitación se canceló. ${askAgain}`,
          replaced: "Hay una invitación más nueva. Usa el enlace del último correo.",
          expired: `Esta invitación venció. ${askAgain}`,
        }[status]
      }
    }
  }
  // Con la cuenta ya creada, el enlace del correo se sigue usando para entrar.
  if (openAccount && (!initialEmail || initialEmail === openAccount.email)) redirect("/")

  return (
    <AuthShell
      title={mode === "bootstrap" ? "Crear primer administrador" : "Completar registro"}
      subtitle={
        mode === "bootstrap"
          ? "No hay usuarios activos en el sistema. Esta primera cuenta tendrá control administrativo."
          : "Crea tu contraseña para entrar."
      }
      footer={
        <Link href="/login" className="hover:text-text">
          Volver a iniciar sesión
        </Link>
      }
    >
      {openAccount && (
        <Callout tone="info" className="mb-6">
          En este equipo está abierta la cuenta de {openAccount.name ?? openAccount.email}. Al crear la tuya, esa se cierra.
        </Callout>
      )}
      <RegisterForm
        token={token}
        mode={mode}
        initialName={initialName}
        initialEmail={initialEmail}
        inviteError={inviteError}
        inviteNotice={inviteNotice}
      />
    </AuthShell>
  )
}
