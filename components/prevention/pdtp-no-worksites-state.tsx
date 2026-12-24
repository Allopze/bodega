import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

/** Donde se eligen las faenas del programa; `null` si ya no se puede (sólo en borrador) o no le toca a quien mira. */
export function pdtpChooseWorksitesHref(program: { id: string; status: string }, canChoose: boolean): string | null {
  return canChoose && program.status === "draft" ? `/prevencion/pdtp/${program.id}/editar?seccion=faenas` : null
}

/**
 * El programa todavía no dice en qué faenas se aplica. Es algo que le falta al
 * programa y no a quien mira: antes se mostraba «no tienes una faena de este
 * programa dentro de tu alcance» y mandaba a pedir un acceso que no faltaba.
 */
export function PdtpNoWorksitesState({ program, canChoose, align }: {
  program: { id: string; status: string }
  /** Administra el programa y ve todas las faenas: es lo que exige el servidor para cambiarlas. */
  canChoose: boolean
  align?: "center" | "start"
}) {
  const href = pdtpChooseWorksitesHref(program, canChoose)
  return (
    <EmptyState
      compact
      align={align}
      tone="warning"
      title="El programa aún no tiene faenas"
      description={href
        ? "Elige en qué faenas se aplica para ver sus actividades y poder enviarlo a revisión."
        : program.status === "draft"
          ? "Falta elegir en qué faenas se aplica. Lo hace quien administra el programa y ve todas las faenas."
          : "Se envió a revisión sin elegir en qué faenas se aplica, y ya no se puede editar."}
      action={href ? <Button asChild size="sm"><Link href={href}>Elegir las faenas</Link></Button> : undefined}
    />
  )
}
