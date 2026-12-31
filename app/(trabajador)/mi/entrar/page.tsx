import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { LoginForm } from "@/app/(auth)/login/login-form"
import { AuthShell } from "@/components/layout/auth-shell"
import { QueryProvider } from "@/components/providers/query-provider"
import { Callout } from "@/components/ui/callout"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { InstallCard } from "../_components/install-card"

export const metadata: Metadata = { title: "Entrar" }

/**
 * Ingreso propio de `/mi`, dentro del alcance de la app: con el de la plataforma, la app instalada abriría la barra del
 * navegador. Es pública (`PUBLIC_PATHS`) y no muestra ningún dato.
 */
export default async function MiLoginPage() {
  const session = await auth()
  if (session) redirect(can(session, "rrhh:self:use") ? "/mi" : "/")
  // Al ser pública, el proxy no le aplica el interruptor del módulo.
  if (!(await isRouteOperational("/mi"))) {
    return (
      <AuthShell title="Mi Chome">
        <Callout tone="info">La app no está disponible por ahora. Pregunta a Recursos Humanos.</Callout>
      </AuthShell>
    )
  }
  return (
    <AuthShell title="Entrar" subtitle="Tus vacaciones, permisos y documentos.">
      <div className="flex flex-col gap-6">
        <QueryProvider>
          <Suspense fallback={null}>
            <LoginForm home="/mi" recoverHref="/recuperar?origen=mi" emailPlaceholder="nombre@correo.cl" />
          </Suspense>
        </QueryProvider>
        <InstallCard />
      </div>
    </AuthShell>
  )
}
