import type { Metadata } from "next"
import { AppToaster } from "@/components/ui/app-toaster"

export const metadata: Metadata = { title: "Mis vacaciones y permisos" }

/**
 * `/mi`: lo que cada persona ve en su teléfono. Sin barra lateral ni búsqueda global. La sesión y el permiso los
 * comprueba cada página (`requireMi`): un layout no se vuelve a ejecutar al navegar.
 */
export default function TrabajadorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-(--color-bg)">
      {children}
      <AppToaster />
    </div>
  )
}
