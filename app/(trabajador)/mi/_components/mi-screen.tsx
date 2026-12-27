import Link from "next/link"
import { CaretLeft } from "@phosphor-icons/react/dist/ssr"

/** Encabezado y columna de todas las pantallas de `/mi`. `back` es a dónde vuelve; `aside` va a la derecha. */
export function MiScreen({ title, subtitle, back, aside, children }: {
  title: string
  subtitle?: string | null
  back?: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-10">
      <header className="pt-3 pb-4">
        <div className="flex min-h-11 items-center justify-between gap-2">
          {back ? (
            <Link href={back} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-(--radius-md) px-2 text-sm font-medium text-(--color-primary)">
              <CaretLeft size={16} weight="bold" aria-hidden />
              Volver
            </Link>
          ) : <span />}
          {aside}
        </div>
        <h1 className="text-h1 text-(--color-text) break-words">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-(--color-text-muted)">{subtitle}</p>}
      </header>
      <main className="flex flex-col gap-4">{children}</main>
    </div>
  )
}

/** Tarjeta de las pantallas de `/mi`. */
export function MiCard({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-4">
      {title && <h2 className="text-h3 mb-3 text-(--color-text)">{title}</h2>}
      {children}
    </section>
  )
}

/** Fila grande que lleva a otra pantalla. */
export function MiLink({ href, title, detail }: { href: string; title: string; detail?: string | null }) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-(--color-border) bg-(--color-surface) px-4 py-3"
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold text-(--color-text)">{title}</span>
        {detail && <span className="block text-sm text-(--color-text-muted)">{detail}</span>}
      </span>
      <CaretLeft size={16} weight="bold" aria-hidden className="shrink-0 rotate-180 text-(--color-text-subtle)" />
    </Link>
  )
}
