import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import {
  OC_OVERDUE_DAYS_DEFAULT,
  OC_OVERDUE_DAYS_RANGE,
  QUOTATION_RULES_DEFAULTS,
  QUOTATION_RULES_RANGES,
  getOcOverdueDays,
  getQuotationRules,
} from "@/lib/settings/purchasing"
import {
  APPROVAL_TIER_PERMISSION_OPTIONS,
  listApprovalTiers,
} from "@/lib/settings/approvals"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { RulesForm } from "./rules-form"
import { TiersTable } from "./tiers-table"

export const metadata: Metadata = { title: "Compras y aprobaciones" }

export default async function PurchasingSettingsPage() {
  try {
    await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const [quotationRules, ocOverdueDays, tiers] = await Promise.all([
    getQuotationRules(),
    getOcOverdueDays(),
    listApprovalTiers(),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Compras y aprobaciones"
        description="Cuántas cotizaciones se exigen para enviar una solicitud, desde qué monto en servicios se puede prescindir de ellas, cuándo una OC se considera atrasada y quién debe aprobar por monto."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Compras y aprobaciones" },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <RulesForm
          current={{
            quotationMinCount: quotationRules.minCount,
            servicesQuotationThresholdClp: quotationRules.servicesThresholdClp,
            ocOverdueDays,
          }}
          defaults={{
            quotationMinCount: QUOTATION_RULES_DEFAULTS.minCount,
            servicesQuotationThresholdClp: QUOTATION_RULES_DEFAULTS.servicesThresholdClp,
            ocOverdueDays: OC_OVERDUE_DAYS_DEFAULT,
          }}
          ranges={{
            quotationMinCount: QUOTATION_RULES_RANGES.minCount,
            servicesQuotationThresholdClp: QUOTATION_RULES_RANGES.servicesThresholdClp,
            ocOverdueDays: OC_OVERDUE_DAYS_RANGE,
          }}
        />
        <TiersTable tiers={tiers} permissions={APPROVAL_TIER_PERMISSION_OPTIONS} />
      </div>
    </PageContainer>
  )
}
