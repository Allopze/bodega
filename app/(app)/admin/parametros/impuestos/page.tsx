import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import {
  getCurrentTaxContext,
  taxRateSpec,
  type TaxKind,
  type TaxSnapshot,
} from "@/lib/settings/taxes"
import type { RateVersionRow } from "@/lib/settings/versioned-rates"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { TaxForm, type TaxCardView, type TaxGroupView } from "./tax-form"

export const metadata: Metadata = { title: "Impuestos" }

/** La nota con que la migración sembró las vigencias iniciales: es del sistema, no explica ningún cambio. */
const SEEDED_NOTE = "Migrado desde system_settings"

function toVersionView(row: RateVersionRow) {
  return {
    effectiveFrom: row.effectiveFrom,
    value: row.value,
    note: row.note === SEEDED_NOTE ? null : row.note,
    createdByEmail: row.createdByEmail,
  }
}

/** Lo que la tarjeta necesita, ya resuelto: el cliente no puede leer la base. */
function toCard(kind: TaxKind, snapshot: TaxSnapshot): TaxCardView {
  const spec = taxRateSpec(kind)
  return {
    kind,
    label: spec.label,
    description: spec.description,
    unit: spec.unit,
    value: snapshot.value,
    effectiveFrom: snapshot.effectiveFrom,
    fromFallback: snapshot.fromFallback,
    upcoming: snapshot.upcoming ? toVersionView(snapshot.upcoming) : null,
    versions: snapshot.versions.map(toVersionView),
  }
}

/**
 * Parámetros de impuestos (WS1 del plan de ajustes de negocio).
 *
 * No hay page padre ni layout: esta ruta cuelga directo de `/admin` y la
 * navegación la agrega el agente de integración. El permiso es `admin:config`,
 * el mismo que exige la acción que escribe: ocultar el ítem del menú no es
 * autorización.
 */
export default async function ImpuestosPage() {
  try {
    await requirePermission("admin:config")
  } catch {
    redirect("/forbidden")
  }

  const context = await getCurrentTaxContext()

  const groups: TaxGroupView[] = [
    {
      title: "IVA",
      description:
        "Se aplica sobre el neto de las órdenes de compra, de las propuestas de facturación y de las cargas de combustible. Cada documento usa la tasa vigente en su fecha: una OC de marzo no cambia porque el IVA suba en julio.",
      cards: [toCard("iva", context.iva)],
    },
    {
      title: "Impuesto específico a los combustibles (IEC)",
      description:
        "Se cobra por litro en cada carga de combustible. La carga usa las tasas vigentes en su fecha de carga, no las de hoy.",
      cards: [toCard("iecFixed", context.iecFixed), toCard("iecVariable", context.iecVariable)],
    },
  ]

  return (
    <PageContainer>
      <PageHeader
        title="Impuestos"
        description="Tasas de IVA e IEC con su fecha de vigencia."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Impuestos" },
        ]}
      />
      <TaxForm groups={groups} today={context.asOf} />
    </PageContainer>
  )
}
