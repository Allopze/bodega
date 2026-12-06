import type { Metadata } from "next"
import Link from "next/link"
import { AuthShell } from "@/components/layout/auth-shell"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

export const metadata: Metadata = {
  title: "Página no encontrada",
}

export default function AuthNotFound() {
  return (
    <AuthShell
      title="Página no encontrada"
      subtitle="El enlace que abriste no existe o dejó de estar disponible."
      footer={
        <Link href="/login" className="hover:text-text">
          ← Volver al inicio de sesión
        </Link>
      }
    >
      <EmptyState
        align="start"
        title="No encontramos esta página"
        description="Revisa que el enlace esté completo. Si venías de un correo, pide uno nuevo."
        action={
          <Button asChild size="lg" className="w-full">
            <Link href="/login">Ir al inicio de sesión</Link>
          </Button>
        }
        secondaryAction={
          <Button asChild variant="secondary" size="lg" className="w-full">
            <Link href="/recuperar">Recuperar contraseña</Link>
          </Button>
        }
      />
    </AuthShell>
  )
}
