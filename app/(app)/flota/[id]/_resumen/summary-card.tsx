import type * as React from "react"
import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { cardSurface, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/** Título con su ícono, como lo llevan las tarjetas de resumen. */
export function SummaryCardHeading({ title, icon }: { title: string; icon: React.ReactNode }) {
  return (
    <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
      <span aria-hidden className="text-[var(--color-primary-ink)] [&>svg]:size-5">{icon}</span>
      {title}
    </CardTitle>
  )
}

/** Texto de acción con la flecha; el enlace que lo envuelve decide a dónde va. */
export function SummaryCardAction({ action }: { action: string }) {
  return (
    <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-primary-ink)] underline-offset-4 group-hover:underline group-focus-visible:underline">
      {action} <ArrowRight size={15} weight="bold" aria-hidden />
    </span>
  )
}

/** Tarjeta que resume un área: toda la superficie lleva al mismo destino que su texto de acción. Sin controles anidados. */
export function SummaryCard({ title, icon, action, href, children }: {
  title: string
  icon: React.ReactNode
  action: string
  href: string
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      className={cn(
        cardSurface("floating"),
        "group flex h-full min-w-0 flex-col items-start gap-3 p-4 md:p-5",
        "transition-colors hover:border-[var(--color-border-control)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
      )}
    >
      <SummaryCardHeading title={title} icon={icon} />
      <div className="grid w-full justify-items-start gap-1 text-sm [overflow-wrap:anywhere]">{children}</div>
      <SummaryCardAction action={action} />
    </Link>
  )
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <p className="text-[var(--color-text-muted)]">{children}</p>
}

export function Unavailable() {
  return <p className="text-sm text-[var(--color-warning-ink)]">No se pudo cargar el resumen de esta área.</p>
}
