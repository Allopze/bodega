import Link from "next/link"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { MetaBadge } from "@/components/states/state-badge"
import { countPdtpFulfillmentBacklog } from "@/lib/services/pdtp/backlog"
import { pluralize } from "@/lib/utils"
import { explainUnaccreditedFact, type UnaccreditedContext } from "@/lib/prevention/pdtp-unaccredited-copy"

/**
 * Si corresponde ofrecer "Crear revisión v+1" cuando el contenido vigente ya
 * no coincide con lo firmado (QA 2026-09-16 P1(b)). Un programa `active` es
 * inmutable —su editor redirige al detalle—, así que ante un desvío de huella
 * la única salida accionable es abrir una revisión nueva, y sólo tiene sentido
 * ofrecérsela a quien puede gestionar el programa.
 *
 * Extraída como función pura (en vez de dejar la condición inline en el JSX)
 * para poder cubrir su tabla de verdad completa sin montar la pantalla, que es
 * un server component `async` que consulta la base directamente. El botón en sí
 * lo renderiza la cabecera del detalle del programa (`page.tsx`), que combina
 * esta condición con las otras razones para abrir revisión (alcance sin
 * declarar, cobertura bloqueante).
 */
export function shouldOfferPdtpRevision({
  digestDrift,
  programStatus,
  canManageProgram,
}: {
  digestDrift: boolean
  programStatus: string
  canManageProgram: boolean
}): boolean {
  return digestDrift && programStatus === "active" && canManageProgram
}

type FulfillmentBacklog = Awaited<ReturnType<typeof countPdtpFulfillmentBacklog>>

function hasVisibleBacklog(backlog: FulfillmentBacklog) {
  return backlog.pending > 0
    || backlog.errored > 0
    || backlog.rejected > 0
}

export function BacklogStatusList({ backlog }: { backlog: FulfillmentBacklog }) {
  return (
    <div className="mt-3 flex flex-wrap gap-3">
      {/* `erroredWaitingOnActivation` es un subconjunto de `errored`, no un
          conteo aparte: mostrarlos juntos en rojo presenta como falla lo que es
          el estado normal entre firmar el programa y activarlo. Se separan acá
          —el resto en rojo, la espera en amarillo— y sólo se pinta cada badge
          si su resto es mayor que cero. */}
      {backlog.errored - backlog.erroredWaitingOnActivation > 0 && (
        <div className="flex items-center gap-2">
          <MetaBadge
            meta={{ label: String(backlog.errored - backlog.erroredWaitingOnActivation), variant: "danger" }}
            dot
          />
          <span className="text-sm text-[var(--color-text-muted)]">{pluralize(backlog.errored - backlog.erroredWaitingOnActivation, "evento")} en error, todavía sin contar en el programa</span>
        </div>
      )}
      {backlog.erroredWaitingOnActivation > 0 && (
        <div className="flex items-center gap-2">
          <MetaBadge meta={{ label: String(backlog.erroredWaitingOnActivation), variant: "warning" }} dot />
          <span className="text-sm text-[var(--color-text-muted)]">
            {pluralize(backlog.erroredWaitingOnActivation, "hecho")} esperando que el programa esté vigente
          </span>
        </div>
      )}
      {backlog.pending > 0 && (
        <div className="flex items-center gap-2">
          <MetaBadge meta={{ label: String(backlog.pending), variant: "warning" }} dot />
          <span className="text-sm text-[var(--color-text-muted)]">{pluralize(backlog.pending, "evento")} por contarse en el programa</span>
        </div>
      )}
      {backlog.rejected > 0 && (
        <div className="flex items-center gap-2">
          <MetaBadge meta={{ label: String(backlog.rejected), variant: "warning" }} dot />
          <span className="text-sm text-[var(--color-text-muted)]">
            {pluralize(backlog.rejected, "hecho")} que el sistema no contó en el programa
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * El programa vigente ya no es el que se firmó. Iba dentro de «Registros que no
 * cuentan», como «1 el contenido vigente ya no coincide…»: no es un registro y
 * no decía qué hacer.
 */
export function SignedContentNotice({ backlog, canCreateRevision }: { backlog: Pick<FulfillmentBacklog, "digestDrift" | "digestVerificationUnavailable">; canCreateRevision: boolean }) {
  if (!backlog.digestDrift && !backlog.digestVerificationUnavailable) return null
  return (
    <Callout tone="warning" title={backlog.digestDrift ? "El programa cambió después de firmarse" : "No se puede comprobar la firma del programa"}>
      {backlog.digestDrift
        ? "Lo que está vigente no es igual a lo que se firmó."
        : "Se firmó con un formato anterior que la plataforma ya no puede comparar."}
      {canCreateRevision
        ? " Crea una revisión para volver a firmarlo."
        : " Pide a quien administra el programa que cree una revisión."}
    </Callout>
  )
}

export function BacklogDetails({ backlog, context }: { backlog: FulfillmentBacklog; context?: UnaccreditedContext }) {
  return (
    <>
      {backlog.recentRejected.length > 0 && (
        <ul className="mt-3 space-y-2 text-xs text-[var(--color-text-subtle)]">
          {backlog.recentRejected.map((event) => {
            // PRG-11: por qué no cuenta y qué hacer, con enlace a dónde se corrige.
            const explanation = context ? explainUnaccreditedFact(event.reason, context) : null
            return (
              <li key={`${event.sourceType}:${event.sourceId}:${event.occurredAt}`}>
                <span className="font-medium">{event.sourceLabel}</span>
                {event.worksiteName ? ` en ${event.worksiteName}` : ""}
                {event.occurredOn ? `, ${event.occurredOn}` : ""} — {explanation ? explanation.why : event.reason}
                {explanation && (
                  <span className="mt-0.5 block">
                    Qué hacer:{" "}
                    {explanation.href
                      ? <Link href={explanation.href} className="font-medium text-[var(--color-primary-ink)] underline">{explanation.action}</Link>
                      : explanation.action}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* `lastErrorDescription`, no `lastError`: el crudo trae el `message` de
          la excepción con nanoids adentro (`epp:MpRpdOL3…`, `faena mHyTTFy…`) y
          es diagnóstico de motor, no copy. El crudo sigue disponible en el
          servicio para el preflight de cableado. */}
      {backlog.lastErrorDescription && (
        <p className="mt-2 text-xs text-[var(--color-text-subtle)]">
          Lo último que no se pudo acreditar: {backlog.lastErrorDescription}
        </p>
      )}
    </>
  )
}

/**
 * Lo que el libro de cumplimiento (`pdtp_fulfillment_events`) tiene sin
 * resolver. Nada leía esa tabla antes: un evento en `error` —la N°1 firmada en
 * revisión, entre otros— era invisible hasta que alguien corría el script
 * manual del deploy. Server component de sólo lectura: no ofrece reintentar
 * desde acá, el reintento lo hace el cron o la activación.
 *
 * PDTP-002 (auditoría 2026-09-14): también muestra los `rejected`, que no son
 * un fallo sino una decisión —el hecho quedó fuera del año del programa, la
 * actividad está excluida de la faena o su número no existe—. Ésos el cron no
 * los reintenta: si nadie los ve, el trabajo hecho simplemente desaparece.
 */
export async function FulfillmentBacklogPanel({ programId, worksiteIds, backlog: providedBacklog, context }: { programId: string; worksiteIds?: string[]; backlog?: FulfillmentBacklog; context?: UnaccreditedContext }) {
  const backlog = providedBacklog ?? await countPdtpFulfillmentBacklog(programId, { worksiteIds })
  // PDTP-002: los rechazados también abren el panel. Antes sólo lo hacían
  // `pending` y `error`, así que un hecho que la plataforma decidió no
  // acreditar —fecha retroactiva fuera del año del programa, actividad
  // excluida de la faena, número inexistente— no aparecía en ninguna pantalla.
  const signedContent = <SignedContentNotice backlog={backlog} canCreateRevision={Boolean(context?.canManageProgram)} />
  if (!hasVisibleBacklog(backlog)) return signedContent

  return (
    <>
    {signedContent}
    <Card as="section" className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Registros que no cuentan en el programa</h2>
      </div>

      <BacklogStatusList backlog={backlog} />
      <BacklogDetails backlog={backlog} context={context} />
    </Card>
    </>
  )
}
