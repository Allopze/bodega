import type { Metadata } from "next"
import Link from "next/link"
import { AuthShell } from "@/components/layout/auth-shell"
import { recoveryLoginHref, validRecoveryOrigin } from "@/lib/auth/recovery-origin"
import { ForgotPasswordForm } from "./forgot-form"

export const metadata: Metadata = {
  title: "Recuperar contraseña",
}

interface Props {
  searchParams: Promise<{ origen?: string | string[] }>
}

export default async function ForgotPasswordPage({ searchParams }: Props) {
  // M11: quien viene de la app del mecánico vuelve a ella, no al login de escritorio.
  const origin = validRecoveryOrigin((await searchParams).origen)
  return (
    <AuthShell
      title="Recuperar contraseña"
      subtitle="Ingresa tu correo y te enviaremos un enlace para restablecer tu contraseña."
      footer={
        <Link href={recoveryLoginHref(origin)} className="hover:text-text">
          ← Volver al inicio de sesión
        </Link>
      }
    >
      <ForgotPasswordForm origin={origin} />
    </AuthShell>
  )
}
