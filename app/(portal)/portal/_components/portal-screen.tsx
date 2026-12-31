import Image from "next/image"
import Link from "next/link"
import { CaretLeft } from "@phosphor-icons/react/dist/ssr"
import { EmptyState } from "@/components/ui/empty-state"
import { cn } from "@/lib/utils"
import type { PortalAccess } from "./portal-session"
import { PortalSignOut } from "./portal-sign-out"

const SECTIONS = [
  { href: "/portal", label: "Equipos" },
  { href: "/portal/informes", label: "Informes" },
] as const

/** Marco de todas las pantallas del portal: marca, mandante, las dos secciones y la cuenta. */
export function PortalScreen({ access, section, title, description, back, children }: {
  access: PortalAccess
  section: (typeof SECTIONS)[number]["href"]
  title: string
  description?: React.ReactNode
  back?: { href: string; label: string }
  children: React.ReactNode
}) {
  return (
    <>
      <header className="border-b border-(--color-border) bg-(--color-surface)">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 px-4 md:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3 py-3">
            <Image src="/chome_logo.svg" alt="Chome" width={32} height={32} unoptimized className="size-8 shrink-0" />
            <p className="truncate font-semibold text-(--color-text)">{access.clientName}</p>
          </div>
          <div className="flex items-center gap-1">
            <span className="hidden text-sm text-(--color-text-muted) sm:inline">{access.userName}</span>
            <PortalSignOut />
          </div>
          {!access.closed && (
            <nav aria-label="Secciones" className="-mb-px flex w-full gap-1">
              {SECTIONS.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={href === section ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium transition-colors",
                    href === section
                      ? "border-(--color-primary) text-(--color-text)"
                      : "border-transparent text-(--color-text-muted) hover:text-(--color-text)",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-[1440px] px-4 pt-5 pb-10 md:px-8">
        {access.closed ? (
          <EmptyState as="h1" title="El portal no está disponible" description="Habla con tu contacto en Chome para saber cuándo vuelve." />
        ) : (
          <>
            {back && (
              <Link href={back.href} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-(--radius-md) px-2 text-sm font-medium text-(--color-primary-ink)">
                <CaretLeft size={16} weight="bold" aria-hidden />
                {back.label}
              </Link>
            )}
            <h1 className="text-h1 text-(--color-text)">{title}</h1>
            {description && <p className="mt-1 text-sm text-(--color-text-muted)">{description}</p>}
            <div className="mt-5">{children}</div>
          </>
        )}
      </main>
    </>
  )
}
