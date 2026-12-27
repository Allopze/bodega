"use client"

/** Días, saldo y avisos de una ausencia antes de guardarla. Lo usan el registro y el cambio de fechas. */
import * as React from "react"
import Link from "next/link"
import { Callout } from "@/components/ui/callout"
import { absenceLength, daysText } from "@/lib/hr/format"
import type { AbsencePreview, AbsenceType, AbsenceUnit, LegalKind } from "@/lib/hr/types"
import { formatDate } from "@/lib/utils"
import type { VacationConflict } from "./actions"

type PreviewResult = { ok: true; preview: AbsencePreview; conflicts?: VacationConflict[] } | { ok: false; message?: string }

const DELAY_MS = 350

/** Se pide de nuevo cuando cambia algo, tras una pausa, y se descarta lo que llega tarde. Sin `input` no hay qué calcular. */
export function useAbsencePreview<Input>(input: Input | null, load: (input: Input) => Promise<PreviewResult>) {
  const key = input ? JSON.stringify(input) : ""
  const [loaded, setLoaded] = React.useState<{ key: string; result: PreviewResult } | null>(null)

  React.useEffect(() => {
    if (!key) return
    let stale = false
    const timer = setTimeout(async () => {
      const result = await load(JSON.parse(key) as Input)
        .catch(() => ({ ok: false as const, message: "No pudimos calcular los días. Revisa la señal." }))
      if (!stale) setLoaded({ key, result })
    }, DELAY_MS)
    return () => { stale = true; clearTimeout(timer) }
  }, [key, load])

  const result = key && loaded?.key === key ? loaded.result : null
  return { loading: !!key && !result, result, blocked: result?.ok === true && result.preview.errors.length > 0 }
}

export function AbsencePreviewSummary({ loading, result, unit, type, legalKind }: Omit<ReturnType<typeof useAbsencePreview>, "blocked"> & {
  unit: AbsenceUnit
  type: AbsenceType | null
  legalKind: LegalKind | null
}) {
  if (loading) return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Calculando los días…</p>
  if (!result) return null
  if (!result.ok) return <Callout tone="danger" role="alert">{result.message}</Callout>
  const { preview, conflicts = [] } = result
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] p-3 text-sm">
        <p className="font-semibold">{absenceLength({ ...preview, unit, type, legalKind })}</p>
        {unit === "dias" && <p>Vuelve el {formatDate(preview.returnsOn)}.</p>}
        {preview.balanceBefore !== null && preview.balanceAfter !== null && (
          <p>Saldo: tiene {daysText(preview.balanceBefore)} y le quedan {daysText(preview.balanceAfter)}.</p>
        )}
      </div>
      {preview.errors.length > 0 && (
        <Callout tone="danger" role="alert">
          {preview.errors.map((error) => <p key={error}>{error}</p>)}
          <Conflicts conflicts={conflicts} />
        </Callout>
      )}
      {preview.notices.length > 0 && <Callout tone="warning">{preview.notices.map((notice) => <p key={notice}>{notice}</p>)}</Callout>}
    </div>
  )
}

export function Conflicts({ conflicts }: { conflicts: VacationConflict[] }) {
  return conflicts.map((conflict) => (
    <Link key={conflict.id} href={`/rrhh/ausencias/${conflict.id}`} className="flex min-h-11 items-center font-medium underline underline-offset-2 sm:min-h-0">
      Ver las vacaciones del {conflict.period}
    </Link>
  ))
}
