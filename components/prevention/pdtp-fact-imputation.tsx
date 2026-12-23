"use client"

import * as React from "react"
import Link from "next/link"
import { getPdtpFactImputationAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import type { PdtpInstrumentRef } from "@/lib/services/pdtp/instrument-links-contract"
import { cn } from "@/lib/utils"

/**
 * A qué compromiso del programa preventivo cuenta un hecho (una inspección, una
 * sesión de capacitación), dicho en la pantalla donde la persona lo ejecuta.
 *
 * La respuesta la da el mismo motor que acredita (`getPdtpFactImputationAction`),
 * con el permiso de ver el programa O el de ejecutar el módulo: quien registra en
 * terreno la ve sin tener acceso al PDTP, y nada de esto le pide configurarlo. Si
 * la consulta falla —sin permiso, sin conexión— no se muestra nada: callar es
 * mejor que afirmar «no está vinculado» sin haberlo podido ver.
 */

export type ImputedActivity = {
  activityId: string
  programId: string
  programYear: number
  n: number
  title: string
  /** La actividad en el programa, si quien mira puede abrirla. */
  href: string | null
}

export type FactImputationState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; activities: ImputedActivity[] }
  | { status: "unavailable" }

/** «N°12 Capacitar en trabajo en altura (PDTP 2026)». */
export function imputedActivityLabel(activity: Pick<ImputedActivity, "n" | "title" | "programYear">): string {
  return `N°${activity.n} ${activity.title} (PDTP ${activity.programYear})`
}

const MAX_LISTED = 3

/**
 * La consulta, con los mismos datos que usa el motor: el instrumento, la faena y la
 * fecha del hecho (por omisión, hoy). Sin faena no se consulta. Descarta la respuesta
 * de una consulta vieja si ya salió otra.
 */
export function usePdtpFactImputation({ instrument, worksiteId, date }: {
  instrument: PdtpInstrumentRef | null
  worksiteId: string
  date?: string | null
}): FactImputationState {
  const [state, setState] = React.useState<FactImputationState>({ status: "idle" })
  const sourceType = instrument?.sourceType
  const sourceId = instrument?.sourceId
  const eventType = instrument?.eventType
  const enabled = Boolean(sourceType && sourceId && eventType && worksiteId)

  React.useEffect(() => {
    if (!enabled || !sourceType || !sourceId || !eventType) { setState({ status: "idle" }); return }
    let cancelled = false
    setState({ status: "loading" })
    getPdtpFactImputationAction({ instrument: { sourceType, sourceId, eventType }, worksiteId, ...(date ? { date } : {}) })
      .then((result) => {
        if (cancelled) return
        setState(result.ok ? { status: "ready", activities: result.data.activities } : { status: "unavailable" })
      })
      .catch(() => { if (!cancelled) setState({ status: "unavailable" }) })
    return () => { cancelled = true }
  }, [enabled, sourceType, sourceId, eventType, worksiteId, date])

  return state
}

/** «Se imputará a: N°12 …; N°14 … y 2 más.» Cada actividad con enlace sólo si la respuesta trae `href`. */
export function ImputedActivities({ activities, prefix }: { activities: readonly ImputedActivity[]; prefix: string }) {
  const shown = activities.slice(0, MAX_LISTED)
  const rest = activities.length - shown.length
  return (
    <>
      {prefix}:{" "}
      {shown.map((activity, index) => (
        <React.Fragment key={activity.activityId}>
          {index > 0 && "; "}
          {activity.href
            ? <Link href={activity.href} className="font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline">{imputedActivityLabel(activity)}</Link>
            : imputedActivityLabel(activity)}
        </React.Fragment>
      ))}
      {rest > 0 && ` y ${rest} más`}.
    </>
  )
}

/**
 * La línea ya resuelta: «Se imputará a: …» con las actividades, o `emptyText` si no
 * hay ninguna (sin `emptyText`, nada). La usan la ficha de inspección, que la recibe
 * calculada por el servidor, y `PdtpFactImputation`, que la consulta.
 */
export function FactImputationLine({ activities, prefix, emptyText, className }: {
  activities: readonly ImputedActivity[]
  prefix: string
  emptyText?: string
  className?: string
}) {
  const empty = activities.length === 0
  if (empty && !emptyText) return null
  return (
    <p role="status" data-fact-imputation={empty ? "none" : "linked"} className={cn("text-xs text-[var(--color-text-muted)]", className)}>
      {empty ? emptyText : <ImputedActivities activities={activities} prefix={prefix} />}
    </p>
  )
}

/**
 * La línea para una pantalla que la consulta al vuelo (un formulario que cambia de
 * instrumento o de faena). `tense` elige «Se imputará a» (el hecho aún no ocurre) o
 * «Se imputó a» (ya ocurrió: la consulta se hace con la fecha del hecho). Con
 * `silentWhenEmpty` una respuesta sin actividades no dice nada.
 */
export function PdtpFactImputation({ instrument, worksiteId, date, tense = "future", prefix, emptyText, silentWhenEmpty = false, className }: {
  instrument: PdtpInstrumentRef | null
  worksiteId: string
  date?: string | null
  tense?: "future" | "past"
  /** Reemplaza el comienzo («Al cerrar la revisión se imputará a»). */
  prefix?: string
  /** Lo que se dice cuando el instrumento no tiene actividades que cubran esta faena. */
  emptyText: string
  silentWhenEmpty?: boolean
  className?: string
}) {
  const state = usePdtpFactImputation({ instrument, worksiteId, date })
  if (state.status !== "ready") return null
  if (state.activities.length === 0 && silentWhenEmpty) return null
  return (
    <FactImputationLine
      activities={state.activities}
      prefix={prefix ?? (tense === "past" ? "Se imputó a" : "Se imputará a")}
      emptyText={emptyText}
      className={className}
    />
  )
}
