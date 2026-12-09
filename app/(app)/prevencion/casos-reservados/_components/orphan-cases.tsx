"use client"

/**
 * Casos sin ningún investigador designado en las faenas de quien investiga. Sólo
 * código, faena, categoría y fecha: ni relato ni nombres. «Asumir caso» deja a
 * quien lo pulsa como investigador, y queda en la auditoría de accesos.
 */
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatDate } from "@/lib/utils"
import { assumeReservedCaseAction } from "../actions"

export type OrphanCaseItem = {
  id: string
  code: string
  worksiteName: string
  categoryLabel: string
  receivedAt: string | null
}

function OrphanRow({ item }: { item: OrphanCaseItem }) {
  const router = useRouter()
  const operation = useOperation()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div>
        <p className="font-mono text-sm font-semibold text-[var(--color-text)]">{item.code}</p>
        <p className="text-xs text-[var(--color-text-subtle)]">
          {item.categoryLabel} · {item.worksiteName} · Recibida el {item.receivedAt ? formatDate(item.receivedAt) : "—"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <OperationMessage operation={operation} />
        <Button
          type="button"
          size="sm"
          className="min-h-11 sm:min-h-0"
          disabled={operation.pending}
          onClick={() => operation.run(() => assumeReservedCaseAction(item.id), () => router.refresh())}
        >
          {operation.pending ? "Asumiendo…" : "Asumir caso"}
        </Button>
      </div>
    </div>
  )
}

export function OrphanCases({ items }: { items: OrphanCaseItem[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="orphan-cases-title" className="space-y-2">
      <h2 id="orphan-cases-title" className="text-sm font-semibold text-[var(--color-text)]">Casos sin investigador en tus faenas</h2>
      <Callout tone="warning">
        Nadie puede abrir estos casos y el plazo de derivación a la Inspección del Trabajo corre. Asume el que te corresponda; no puedes asumir uno en el que tengas un conflicto de interés.
      </Callout>
      <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
        {items.map((item) => <OrphanRow key={item.id} item={item} />)}
      </Card>
    </section>
  )
}
