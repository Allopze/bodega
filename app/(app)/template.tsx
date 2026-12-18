/**
 * Se conserva por su efecto, no por su animación: Next le da una key por segmento, así que al
 * cambiar de módulo reinicia el estado de los componentes de cliente. El fundido que tenía (sólo
 * entre módulos, nunca de una lista a su detalle) lo reemplaza `PageTransition`
 * (components/layout/page-transition.tsx), que anima según el tipo de navegación.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div>{children}</div>
}
