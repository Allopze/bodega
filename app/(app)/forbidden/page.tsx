import type { Metadata } from "next"
import Link from "next/link"
import { PageContainer } from "@/components/ui/page-container"
import { Button } from "@/components/ui/button"
import { auth } from "@/lib/auth/auth"
import { canOpenPath, forbiddenHintRoles } from "@/lib/auth/forbidden-hint"
import { safeInternalPath, sectionLabelFromPath } from "@/lib/routing/return-path"

export const metadata: Metadata = { title: "Sin acceso" }

/**
 * U-06: dedicated 403 page. Pages whose `requirePermission` check fails
 * redirect here instead of silently bouncing to /dashboard, so the user
 * understands *why* they landed somewhere else and what to do next.
 *
 * No usa <PageHeader> con `actions`: en desktop ese componente es
 * `lg:sr-only` (solo reenvía título/acciones al TopBar) y esta página no
 * tenía contenido propio debajo, así que el <main> quedaba en blanco.
 * Sigue el mismo patrón autocontenido que `not-found.tsx`.
 *
 * Retorno contextual (TASK-UI-002): quien es rechazado al abrir un detalle
 * venía de una lista concreta, y mandarlo al panel le hace rehacer el camino.
 * Las rutas que redirigen aquí adjuntan su sección de origen en `desde`, que se
 * valida como ruta interna antes de ofrecerse.
 */
export default async function ForbiddenPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string | string[] }>
}) {
  const { desde } = await searchParams
  const returnPath = safeInternalPath(desde)
  // AR-5: qué roles gestionan la pantalla, y no se ofrece «Volver a X» si tampoco se puede abrir X.
  const session = await auth()
  const roleLabels = await forbiddenHintRoles(returnPath).catch(() => [])
  const canReturn = returnPath !== null && canOpenPath(returnPath, session?.user?.permissions ?? [])

  return (
    <PageContainer width="form">
      <div className="mx-auto max-w-2xl py-10">
        <p className="text-eyebrow">Sin acceso</p>
        <h1 className="mt-1 text-h1 text-[var(--color-text)]">Sin permisos suficientes</h1>
        <p className="mt-2 max-w-[60ch] text-sub">
          Tu cuenta no autoriza esta vista. Si esperabas llegar aquí, pide a un administrador que
          revise tus roles o el alcance de tus faenas.
        </p>
        {roleLabels.length > 0 && (
          <p className="mt-2 max-w-[60ch] text-sub">
            Esta pantalla la gestionan: {roleLabels.join(", ")}. Pídele el acceso a quien tenga ese rol.
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          {returnPath && canReturn ? (
            <>
              <Button asChild>
                <Link href={returnPath}>Volver a {sectionLabelFromPath(returnPath)}</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href="/dashboard">Ir al panel</Link>
              </Button>
            </>
          ) : (
            // Sólo «Volver al panel»: «Ver mis solicitudes» era una acción de Compras que no lleva a nada útil
            // desde Mantención (UI-TRV-18).
            <Button asChild>
              <Link href="/dashboard">Volver al panel</Link>
            </Button>
          )}
        </div>
      </div>
    </PageContainer>
  )
}
