import { notFound } from "next/navigation"
import { getPermitCrewAckPublicView } from "@/lib/services/prevention-ack-public"
import { ackTokenExpiry, checkPreventionAckToken, PREVENTION_ACK_EXPIRED_MESSAGE } from "@/lib/services/prevention-ack-token"
import { formatDate } from "@/lib/utils"
import { PublicAcknowledgementForm } from "./ack-form"

export const dynamic = "force-dynamic"

/**
 * `PER-002` (auditoría 2026-09-14): la puerta de acuse del AST para el
 * trabajador **sin cuenta de usuario**. Antes de esto el acuse exigía sesión y
 * que la persona estuviera vinculada a un `users.id`; para la mayoría del
 * personal de faena no había forma de dejar constancia, y el respaldo del
 * briefing quedaba en papel.
 *
 * `kind` sigue siendo un segmento de ruta aunque hoy sólo valga `permiso`: el
 * acuse de capacitación (`CAP-002`) se retiró el 2026-09-19 con el modelo de
 * capacitación por persona, y los enlaces ya emitidos deben seguir resolviendo
 * a 404 y no a otra cosa.
 *
 * La pantalla es deliberadamente mínima —qué se acusa, quién lo acusa y un
 * botón—, igual que el formulario público de PPA: quien la abre está en
 * terreno, con el teléfono, y no tiene contexto de la plataforma.
 */
function AstList({ title, items, hidden }: { title: string; items: string[]; hidden: number }) {
  if (items.length === 0) return null
  return (
    <div className="mt-3">
      <h2 className="text-sm font-semibold text-(--color-text)">{title}</h2>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-(--color-text)">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
      {hidden > 0 && <p className="mt-1 text-xs text-(--color-text-muted)">y {hidden} más en el permiso; pídelo a tu supervisor.</p>}
    </div>
  )
}

export default async function PublicAcknowledgementPage({
  params,
}: {
  params: Promise<{ kind: string; targetId: string; token: string }>
}) {
  const { kind, targetId, token } = await params
  if (kind !== "permiso") notFound()

  // PREV-M06: el enlace vence por tiempo. Vencido se dice como tal —quien lo
  // abre necesita saber que tiene que pedir otro—; se decide sólo con la firma,
  // antes de tocar la base, así que tampoco revela si el destino existe.
  if (checkPreventionAckToken("permiso", targetId, token) === "expired") {
    const expiredOn = ackTokenExpiry(token)
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-8">
        <header>
          <p className="text-eyebrow">Acuse de AST</p>
          <h1 className="mt-1 text-lg font-semibold text-(--color-text)">Enlace vencido</h1>
        </header>
        <p role="status" className="rounded-(--radius-2xl) border border-(--color-border) bg-(--color-surface) p-4 text-sm text-(--color-text)">
          {PREVENTION_ACK_EXPIRED_MESSAGE}
          {expiredOn ? ` Venció el ${formatDate(expiredOn)}.` : ""}
        </p>
      </main>
    )
  }

  const view = await getPermitCrewAckPublicView(targetId, token)
  // Un token inválido y un id inexistente responden igual: el enlace no puede
  // servir de oráculo para saber qué ids existen.
  if (!view) notFound()

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-8">
      <header>
        <p className="text-eyebrow">Acuse de AST (Análisis Seguro del Trabajo)</p>
        <h1 className="mt-1 text-lg font-semibold text-(--color-text)">{view.title}</h1>
        <p className="mt-1 text-sm text-(--color-text-muted)">{view.detail}</p>
      </header>

      <section className="rounded-(--radius-2xl) border border-(--color-border) bg-(--color-surface) p-4">
        <p className="text-sm text-(--color-text)">
          <span className="text-(--color-text-muted)">Trabajador:</span> {view.workerName}
        </p>
        <AstList title="Peligros de la tarea" items={view.ast.hazards} hidden={view.ast.hiddenHazards} />
        <AstList title="Cómo nos cuidamos (controles)" items={view.ast.controls} hidden={view.ast.hiddenControls} />
        <PublicAcknowledgementForm
          kind={view.kind}
          targetId={view.targetId}
          token={token}
          alreadyAcknowledgedAt={view.acknowledgedAt}
          eligible={view.eligible}
          ineligibleReason={view.ineligibleReason}
        />
      </section>

      <p className="text-xs text-(--color-text-subtle)">
        Este enlace es personal: acusa recibo únicamente por la persona indicada arriba.
      </p>
    </main>
  )
}
