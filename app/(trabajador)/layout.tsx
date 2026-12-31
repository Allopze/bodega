import { AppToaster } from "@/components/ui/app-toaster"
import { MI_APP_METADATA, MI_APP_VIEWPORT } from "./mi/app-metadata"

export const metadata = MI_APP_METADATA
export const viewport = MI_APP_VIEWPORT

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
