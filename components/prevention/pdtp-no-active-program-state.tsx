import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { pdtpProgramStatusLabel } from "@/lib/prevention/pdtp"

/**
 * Estado del programa del año, tal como lo ve una pantalla que exige «programa
 * activo». `ninguno` es el único caso en que se ofrece crear uno: con un
 * borrador ya existente, «Crear programa» llevaba al formulario de alta y éste
 * respondía «El programa {año} ya existe» — un callejón sin salida (UIUX-12).
 */
export type PdtpYearState = "ninguno" | "borrador" | "en revisión" | "activo"

export type PdtpNoActiveProgramStateProps = {
  year: number
  state: PdtpYearState
  /** Programa del año que no está activo (o el activo, cuando la pantalla lo necesita). */
  programId?: string | null
  programVersion?: number | null
  /** Estado real del programa (`draft`, `in_review`, `rejected`…): da el texto de la frase. */
  programStatus?: string | null
  /** Quien puede gestionar el programa ve la acción; el resto, a quién pedírselo. */
  canManage: boolean
  /** Qué podrá hacer en esta pantalla cuando el año tenga programa activo. */
  description?: string
  compact?: boolean
  align?: "center" | "start"
  className?: string
}

const STATE_PHRASE: Record<string, string> = {
  draft: "en borrador",
  in_review: "en revisión",
  rejected: "rechazado",
  closed: "cerrado",
  archived: "archivado",
  active: "activo",
}

function pendingPhrase(state: PdtpYearState, programStatus?: string | null): string {
  if (programStatus && STATE_PHRASE[programStatus]) return STATE_PHRASE[programStatus]!
  if (state === "en revisión") return "en revisión"
  if (state === "activo") return "activo"
  return "en borrador"
}

/**
 * Lo que dice una pantalla del PDTP cuando el año todavía no tiene programa
 * vigente. Un solo componente para que el callejón no vuelva: el CTA nombra el
 * programa que existe y lleva a él; «Crear programa» sólo aparece sin programa.
 */
export function PdtpNoActiveProgramState({
  year,
  state,
  programId,
  programVersion,
  programStatus,
  canManage,
  description,
  compact = false,
  align = "center",
  className,
}: PdtpNoActiveProgramStateProps) {
  const purpose = description ? `${description} ` : ""
  if (state === "ninguno") {
    return (
      <EmptyState
        className={className}
        compact={compact}
        align={align}
        title={`Sin programa de trabajo preventivo para ${year}`}
        description={canManage
          ? `${purpose}Crea el programa anual para habilitar esta pantalla.`
          : `${purpose}Pide a quien administra el programa de trabajo preventivo que cree el de ${year}.`}
        action={canManage
          ? <Button asChild size="sm"><Link href={`/prevencion/pdtp/nuevo?anio=${year}`}>Crear programa</Link></Button>
          : undefined}
        secondaryAction={
          <Button asChild size="sm" variant="secondary"><Link href="/prevencion/pdtp/programas">Ver programas</Link></Button>
        }
      />
    )
  }
  const version = programVersion ? `(v${programVersion})` : ""
  const statusLabel = programStatus ? pdtpProgramStatusLabel(programStatus).toLowerCase() : null
  const phrase = pendingPhrase(state, programStatus)
  const title = state === "activo"
    ? `El programa ${year} ${version} está activo`
    : `El programa ${year} ${version} está ${phrase} y aún no se activa`
  const detail = statusLabel && statusLabel !== "activo"
    ? `${purpose}Mientras el programa siga ${phrase}, esta pantalla no tiene datos que mostrar.`
    : purpose.trim()
    return (
    <EmptyState
      className={className}
      compact={compact}
      align={align}
      tone={state === "activo" ? "neutral" : "warning"}
      title={title.trim()}
      description={detail || undefined}
      action={programId && canManage
        ? <Button asChild size="sm"><Link href={`/prevencion/pdtp/${programId}`}>Abrir el programa</Link></Button>
        : undefined}
      secondaryAction={programId && !canManage
        ? <Button asChild size="sm" variant="secondary"><Link href={`/prevencion/pdtp/${programId}`}>Ver el programa</Link></Button>
        : undefined}
    />
  )
}
