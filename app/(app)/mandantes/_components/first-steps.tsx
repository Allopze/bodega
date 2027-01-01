import Link from "next/link"
import { Button } from "@/components/ui/button"
import { cardSurface } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { cn } from "@/lib/utils"

/** Dónde puede crear contratos quien mira. En Faenas también se asignan los equipos; en Facturación no. */
export const CONTRACTS_HREF = { faenas: "/admin/faenas", facturacion: "/facturacion/clientes" } as const
export type ContractsPlace = keyof typeof CONTRACTS_HREF

const STEPS = {
  faenas: {
    action: "Crear el contrato en Faenas",
    steps: [
      ["Crea su contrato", "Abre la faena donde trabaja y pulsa «Nuevo contrato». Ahí eliges al mandante, o lo creas."],
      ["Asigna sus equipos", "En la misma faena, con «Asignar equipos». Son los que el mandante ve en vivo."],
      ["Invita a su gente", "De vuelta en esta pantalla, con «Invitar al portal». Les llega un correo para crear su contraseña."],
    ],
  },
  facturacion: {
    action: "Crear el contrato en Facturación",
    steps: [
      ["Crea su contrato", "Primero el cliente y después su contrato. Elige la faena donde trabaja: sin ella no se le asignan equipos."],
      ["Pide que le asignen sus equipos", "Lo hace un administrador de la plataforma. Son los que el mandante ve en vivo."],
      ["Invita a su gente", "De vuelta en esta pantalla, con «Invitar al portal». Les llega un correo para crear su contraseña."],
    ],
  },
} as const satisfies Record<ContractsPlace, unknown>

/** Todavía no hay ningún contrato con un mandante: cómo se le abre el portal, en el orden en que se hace. */
export function FirstSteps({ contractsIn }: { contractsIn: ContractsPlace | null }) {
  if (!contractsIn) {
    return <EmptyState title="Todavía no hay mandantes en tus faenas" description="Aparecen cuando un administrador de la plataforma crea el contrato de la faena con el mandante." />
  }
  const { action, steps } = STEPS[contractsIn]
  return (
    <section aria-labelledby="first-steps" className={cn(cardSurface(), "max-w-2xl p-6")}>
      <h2 id="first-steps" className="text-h2 text-[var(--color-text)]">Todavía no hay mandantes</h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">Así se le abre el portal al primero.</p>
      <ol className="mt-5 space-y-4">
        {steps.map(([title, detail], index) => (
          <li key={title} className="flex gap-3">
            <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-2)] text-xs font-semibold tabular-nums text-[var(--color-text)]">{index + 1}</span>
            <div>
              <p className="text-sm font-medium text-[var(--color-text)]">{title}</p>
              <p className="text-sm text-[var(--color-text-muted)]">{detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm text-[var(--color-text-muted)]">Desde ese momento ven sus equipos en vivo, y aquí mismo les subes los informes.</p>
      <Button asChild className="mt-5"><Link href={CONTRACTS_HREF[contractsIn]}>{action}</Link></Button>
    </section>
  )
}
