"use client"

import { useRouter } from "next/navigation"
import { PrintTrigger as SharedPrintTrigger } from "@/components/documents/print-trigger"

/**
 * Barra de acciones del acta de TI impresa. Ver `components/documents/print-trigger.tsx`.
 *
 * Es el único envoltorio con lógica: la vuelta depende del historial, y una
 * función no puede viajar desde la página (componente de servidor).
 */
export function PrintTrigger({ pdfHref, suggestedFilename }: { pdfHref: string; suggestedFilename: string }) {
  const router = useRouter()

  /**
   * TIUX-58: «Volver» regresa a donde se abrió el acta (la ficha del activo o
   * la lista de entregas, con sus filtros), no siempre a la lista. Solo se
   * confía en el historial si la página anterior es de esta misma aplicación;
   * un acta abierta desde un enlace externo o una pestaña nueva cae a la lista.
   */
  function goBack() {
    let sameOrigin = false
    try { sameOrigin = Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin }
    catch { sameOrigin = false }
    if (sameOrigin && window.history.length > 1) router.back()
    else router.push("/ti/asignaciones")
  }

  return (
    <SharedPrintTrigger
      pdfHref={pdfHref}
      suggestedFilename={suggestedFilename}
      backLabel="Volver"
      onBack={goBack}
    />
  )
}
