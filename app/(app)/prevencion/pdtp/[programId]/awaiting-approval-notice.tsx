import type { ReactNode } from "react"
import Link from "next/link"
import { Callout } from "@/components/ui/callout"
import { countOf } from "@/lib/utils"

/** De dónde sale el número: la faena elegida, las faenas de la persona o todas. */
export type AwaitingApprovalReach = "worksite" | "own" | "all"

const REACH_SUFFIX: Record<AwaitingApprovalReach, string> = {
  worksite: " en esta faena",
  own: ", sumando tus faenas",
  all: ", sumando todas las faenas",
}

/**
 * PRG-12: el cumplimiento formal cuenta sólo las ejecuciones aprobadas; lo que
 * espera aprobación explica un indicador bajo.
 *
 * `children` dice quién puede aprobar y sólo va con una faena elegida: sin ella
 * se mezclarían personas de faenas distintas y se nombraría a quien no puede
 * aprobar esas ejecuciones.
 */
export function AwaitingApprovalNotice({
  count,
  reach,
  approveHref,
  canChooseWorksite = false,
  children,
}: {
  count: number
  reach: AwaitingApprovalReach
  /** Bandeja de aprobaciones; `null` si la persona no puede aprobar. */
  approveHref: string | null
  /** La ficha ofrece elegir faena. */
  canChooseWorksite?: boolean
  children?: ReactNode
}) {
  if (count === 0) return null
  return (
    <Callout tone="info" title={`${countOf(count, "ejecución")} ${count === 1 ? "espera" : "esperan"} aprobación${REACH_SUFFIX[reach]}`}>
      <p>
        El cumplimiento formal cuenta sólo las ejecuciones aprobadas, y nadie aprueba lo propio.
        {reach !== "worksite" && canChooseWorksite && " Elige una faena para ver quién puede aprobar en ella."}
        {approveHref && (
          <>{" "}<Link href={approveHref} className="font-medium underline">Aprobar ejecuciones</Link></>
        )}
      </p>
      {children}
    </Callout>
  )
}
