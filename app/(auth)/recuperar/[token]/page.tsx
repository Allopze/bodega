import type { Metadata } from "next"
import Link from "next/link"
import { AuthShell } from "@/components/layout/auth-shell"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { validateResetToken } from "@/lib/services/password-reset"
import { ResetPasswordForm } from "./reset-form"

export const metadata: Metadata = {
  title: "Nueva contraseña",
}

interface Props {
  params: Promise<{ token: string }>
}

export default async function ResetPasswordPage({ params }: Props) {
  const { token } = await params

  const result = await validateResetToken(token)

  if (!result.valid) {
    return (
      <AuthShell
        title="Enlace no disponible"
        subtitle="El enlace de recuperación venció o ya se usó."
        footer={
          <Link href="/login" className="hover:text-text">
            ← Volver al inicio de sesión
          </Link>
        }
      >
        <EmptyState
          align="start"
          title="El enlace venció o ya se usó"
          description="Los enlaces de recuperación duran una hora y sirven una sola vez. Pide uno nuevo y revisa tu correo."
          action={
            <Button asChild size="lg" className="w-full">
              <Link href="/recuperar">Pedir otro enlace</Link>
            </Button>
          }
          secondaryAction={
            <Button asChild variant="secondary" size="lg" className="w-full">
              <Link href="/login">Volver a iniciar sesión</Link>
            </Button>
          }
        />
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Nueva contraseña"
      subtitle="Elige una contraseña segura para tu cuenta."
      footer={
        <Link href="/login" className="hover:text-text">
          ← Volver al inicio de sesión
        </Link>
      }
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  )
}
