import { PhoneCall } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { SERIOUS_ACCIDENT_PHONE } from "@/lib/prevention/incidents"
import { cn } from "@/lib/utils"

/**
 * Qué hacer ante un accidente fatal o grave (INC-01, INC-03): detener y
 * evacuar, avisar por teléfono a la Inspección del Trabajo y a la SEREMI de
 * Salud, avisar al mandante y no reanudar sin autorización (art. 76 Ley 16.744;
 * Compendio SUSESO, Libro IV, Título I, letra D).
 *
 * Sin hooks: sirve igual en un Server Component (ficha) y dentro de un
 * formulario de cliente o de la pantalla sin conexión, donde los enlaces `tel:`
 * funcionan sin datos móviles. No aplica a accidentes de trayecto: quien la
 * monta decide no mostrarla en ese caso.
 */
interface EmergencyCallCardProps {
  /** Teléfono de Prevención de la faena, si se conoce. Se muestra como segundo botón. */
  preventionPhone?: string | null
  /** `report`: al reportar. `detail`: en la ficha, ya reportado. `offline`: sin conexión, antes de guardar. */
  variant?: "report" | "detail" | "offline"
  className?: string
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`
}

/**
 * F101: quien entra al expediente como integrante del Comité Paritario no hace el aviso por teléfono (no registra los
 * avisos legales): la tarjeta roja, entera, le empujaba «Tu parte» bajo el pliegue. Para esa vista la tarjeta queda
 * plegada en una línea, y sigue a un toque. Sin hooks, igual que la tarjeta: `<details>` nativo.
 */
export function FoldedEmergencyCallCard({ preventionPhone, className }: Pick<EmergencyCallCardProps, "preventionPhone" | "className">) {
  return (
    <details className={cn("rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)]", className)}>
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 px-4 text-sm font-semibold text-[var(--color-danger-ink)]">
        Ver avisos legales
        <span className="font-normal">· accidente grave o fatal: el aviso por teléfono a la autoridad sigue pendiente</span>
      </summary>
      <div className="px-2 pb-2">
        <EmergencyCallCard variant="detail" preventionPhone={preventionPhone} />
      </div>
    </details>
  )
}

export function EmergencyCallCard({ preventionPhone, variant = "report", className }: EmergencyCallCardProps) {
  const title =
    variant === "detail"
      ? "Accidente grave o fatal: confirma que se avisó"
      : "Accidente grave o fatal: avisa ahora por teléfono"

  return (
    <Callout tone="danger" role="alert" title={title} className={cn("space-y-3", className)}>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Detén el trabajo en el área y evacúa si el riesgo puede repetirse.</li>
        <li>
          Llama a la Inspección del Trabajo y a la SEREMI de Salud al{" "}
          <span className="font-semibold tabular-nums">{SERIOUS_ACCIDENT_PHONE.display}</span>.
        </li>
        <li>Avisa al mandante de la faena.</li>
        <li>No reanudes el trabajo hasta que la autoridad lo autorice.</li>
      </ol>
      <p>
        Ten a mano: razón social y RUT de la empresa, dirección de la faena, nombre de la persona
        afectada, qué pasó y a qué hora, y las medidas que ya tomaste.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button asChild variant="destructive" className="min-h-11 sm:min-h-0">
          <a href={telHref(SERIOUS_ACCIDENT_PHONE.tel)}>
            <PhoneCall className="size-4" aria-hidden />
            Llamar al {SERIOUS_ACCIDENT_PHONE.display}
          </a>
        </Button>
        {preventionPhone ? (
          <Button asChild variant="secondary" className="min-h-11 sm:min-h-0">
            <a href={telHref(preventionPhone)}>
              <PhoneCall className="size-4" aria-hidden />
              Llamar a Prevención
            </a>
          </Button>
        ) : null}
      </div>
      {variant !== "detail" ? (
        <p className="font-semibold">Guardar o enviar este reporte no reemplaza el aviso por teléfono.</p>
      ) : null}
      <p className="text-xs">Art. 76 de la Ley 16.744 y Compendio SUSESO, Libro IV.</p>
    </Callout>
  )
}
