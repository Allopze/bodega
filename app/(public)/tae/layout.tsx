import type { Metadata } from "next"
import { TaePwaRegister } from "@/components/pwa/tae-pwa-register"
import { Card } from "@/components/ui/card"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { FUEL_PATHS } from "@/lib/combustibles/routes"

export const metadata: Metadata = {
  title: "Control TAE",
  description: "Registro operativo de cargas TAE de Copec, incluso sin conexión.",
  manifest: "/tae-manifest.json",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Control TAE" },
}

export default async function TaeLayout({ children }: { children: React.ReactNode }) {
  const enabled = await isRouteOperational(FUEL_PATHS.cargas)
  if (!enabled) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-5 py-12">
        <Card as="section" variant="floating" className="w-full p-6">
          <h1 className="text-xl font-semibold text-slate-950">Control TAE no disponible</h1>
          <p className="mt-2 text-sm text-slate-600">El registro de cargas fue desactivado temporalmente. Contacta al administrador antes de continuar.</p>
        </Card>
      </main>
    )
  }
  return <><TaePwaRegister />{children}</>
}
