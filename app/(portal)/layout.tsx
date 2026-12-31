import type { Metadata } from "next"

export const metadata: Metadata = {
  title: { default: "Portal Chome", template: "%s · Portal Chome" },
  description: "Equipos e informes de tus contratos con Chome",
  robots: { index: false, follow: false },
}

/**
 * `/portal`: lo que ve la gente de un mandante. Sin barra lateral, sin búsqueda global y sin proveedores del marco
 * interno. Quién puede entrar lo comprueba cada página (`requireClientPortal`): un layout no se vuelve a ejecutar al
 * navegar.
 */
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[100dvh] bg-(--color-bg)">{children}</div>
}
