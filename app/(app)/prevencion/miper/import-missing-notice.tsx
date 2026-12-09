"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import type { MissingImportDatum } from "@/lib/prevention/miper/import-missing"
import { countOf } from "@/lib/utils"

/**
 * «Antes de enviar a revisión faltan N datos» (RIE-25 / FR-01): lo que la ficha exige y el RE-04 no
 * trae, en la vista previa de la importación. Cada dato lleva su enlace (o el paso del diálogo que lo
 * resuelve) para no enterarse al enviar.
 */
export function ImportMissingNotice({ missing, onGoToStep }: { missing: readonly MissingImportDatum[]; onGoToStep: (step: "medidas") => void }) {
  if (missing.length === 0) return null
  return (
    <Callout tone="warning" title={`Antes de enviar a revisión ${missing.length === 1 ? "falta" : "faltan"} ${countOf(missing.length, "dato", "datos")} de la ficha`}>
      <p className="mb-2">El RE-04 no los trae. Puedes importar igual; la MIPER no se podrá enviar a revisión hasta completarlos.</p>
      <ul className="space-y-2">
        {missing.map((item) => (
          <li key={item.key}>
            <span className="font-medium">{item.label}.</span> {item.detail}{" "}
            {item.href && <Link href={item.href} className="underline" target="_blank" rel="noopener">{item.linkLabel ?? "Completar"} (se abre en otra pestaña)</Link>}
            {item.step && <Button type="button" size="sm" variant="link" onClick={() => onGoToStep(item.step!)}>Ir a Revisar medidas</Button>}
          </li>
        ))}
      </ul>
    </Callout>
  )
}
