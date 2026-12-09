import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import type { StripItem, StripTone } from "@/lib/prevention/worker-file"

const TONE_VARIANT: Record<StripTone, "success" | "warning" | "danger" | "outline"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  neutral: "outline",
}

/**
 * PER-11: los cinco estados de la persona en una tira compacta (regla A1): qué
 * recibió y qué falta, con la fecha o lo que falta y un enlace al registro. En
 * móvil se apilan; desde `sm` van en dos columnas y desde `xl` en cinco.
 */
export function PreventiveStrip({ items }: { items: StripItem[] }) {
  return (
    <Card variant="floating" as="section" aria-labelledby="preventive-strip-title" className="mb-4 p-4">
      <h2 id="preventive-strip-title" className="sr-only">Estado preventivo de la persona</h2>
      <ul className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-5">
        {items.map((item) => (
          <li key={item.key} className="min-w-0 border-b border-[var(--color-border)] pb-3 last:border-b-0 last:pb-0 sm:border-b-0 sm:pb-0">
            <p className="text-xs font-medium text-[var(--color-text-muted)]">{item.label}</p>
            <p className="mt-1">
              <MetaBadge meta={{ label: item.statusLabel, variant: TONE_VARIANT[item.tone] }} />
            </p>
            {item.detail && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{item.detail}</p>}
            {item.href && item.linkLabel && (
              <Link href={item.href} className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
                {item.linkLabel}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
