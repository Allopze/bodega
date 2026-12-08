import type { Metadata } from "next"
import { PwaRegister } from "@/components/pwa/pwa-register"
import { Card } from "@/components/ui/card"
import { isRouteOperational } from "@/lib/services/module-toggles"

export const metadata: Metadata = {
  title: "PPA Digital: Para, Piensa y Actúa",
  description: "Evaluación preventiva antes de iniciar el trabajo. Funciona sin conexión a internet.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "PPA Digital",
  },
}

// El service worker se registra una sola vez, desde PublicLayout (padre de
// esta ruta) vía <PwaRegister /> con scope "/ppa". Antes este layout también
// montaba su propio <ServiceWorker /> registrando /ppa-sw.js en el mismo
// scope — dos SW compitiendo por /ppa producían una carrera de registro no
// determinística (cuál gana el control de la página) que hacía fallar de
// forma intermitente los tests E2E de offline/cache. /ppa-sw.js además era
// una versión más simple sin los fixes P0-P3 (FIFO eviction, cache versionado)
// que ya tiene sw.js.
export default async function PpaLayout({ children }: { children: React.ReactNode }) {
  // La PWA es anónima: si no se gatea aquí, apagar el módulo sólo oculta la
  // navegación interna y el QR sigue generando registros legales firmados.
  if (!await isRouteOperational("/prevencion/ppa")) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-5 py-12">
        <Card as="section" variant="floating" className="w-full p-6">
          <h1 className="text-xl font-semibold text-[var(--color-text)]">PPA Digital no disponible</h1>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">La evaluación preventiva fue desactivada temporalmente. Contacta al administrador antes de iniciar el trabajo.</p>
        </Card>
      </main>
    )
  }
  return <><PwaRegister />{children}</>
}
