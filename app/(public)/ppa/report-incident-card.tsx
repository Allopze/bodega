"use client"

/**
 * app/(public)/ppa/report-incident-card.tsx
 *
 * PPA-8 (F26). El canal para reportar lo que se ve inseguro (`/reportar-incidente`)
 * funciona sin cuenta, pero ninguna pantalla pública lo enlazaba: el trabajador
 * que veía un peligro «se lo contaba al jefe». Va en la portada del PPA (a la que
 * llega por el QR de su faena) y en el resultado, con la faena ya elegida cuando
 * se sabe cuál es.
 *
 * El reporte necesita señal; la portada del PPA sí abre sin ella. Sin señal el
 * enlace se cambia por el aviso, en vez de mandar al trabajador a una página que
 * no va a cargar.
 *
 * Privacidad: en el resultado la dirección de esta página lleva el token del PPA
 * del trabajador, y el canal de reporte está pensado para que no se pueda
 * rastrear a quien reporta. Con la política de referente por defecto, ir de una
 * a otra en el mismo sitio manda la dirección completa (con el token) como
 * `Referer`. Por eso el enlace es un `<a>` común, no `next/link`: `referrerPolicy`
 * sólo se respeta en una navegación normal; el cambio de página «suave» de
 * `next/link` (y su precarga, que corre apenas el enlace entra en pantalla) pide
 * la página con la dirección de origen aunque el atributo diga lo contrario.
 */

import { Button } from "@/components/ui/button"
import { useOnlineStatus } from "@/lib/pwa/use-online-status"
import { cn } from "@/lib/utils"

export function ReportIncidentCard({ worksiteId, className }: { worksiteId?: string; className?: string }) {
  const online = useOnlineStatus()
  const href = worksiteId ? `/reportar-incidente?faena=${encodeURIComponent(worksiteId)}` : "/reportar-incidente"
  return (
    <section
      className={cn("rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4", className)}
      aria-labelledby="ppa-report-title"
    >
      <h2 id="ppa-report-title" className="text-sm font-semibold">¿Viste algo inseguro?</h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        Avisa aquí, sin necesidad de cuenta. Puedes hacerlo sin dar tu nombre.
      </p>
      {online ? (
        <Button asChild variant="secondary" className="mt-3 w-full">
          <a href={href} referrerPolicy="no-referrer" rel="noreferrer">Repórtalo aquí</a>
        </Button>
      ) : (
        <p role="status" className="mt-3 text-xs text-[var(--color-text-muted)]">
          Para reportar necesitas señal. Cuando tengas internet, vuelve a esta página.
        </p>
      )}
    </section>
  )
}
