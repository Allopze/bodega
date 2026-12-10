import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import {
  OC_OVERDUE_DAYS_DEFAULT,
  QUOTATION_RULES_DEFAULTS,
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
    <PageContainer width="form">
      <PageHeader
        title="Compras y aprobaciones"
        description="Cuántas cotizaciones se exigen para enviar una solicitud, desde qué monto en servicios se puede prescindir de ellas, cuándo una OC se considera atrasada y quién debe aprobar por monto."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Compras y aprobaciones" },
        ]}
      />
      <div className="space-y-6">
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
        />
        <TiersTable tiers={tiers} permissions={APPROVAL_TIER_PERMISSION_OPTIONS} />
      </div>
    </PageContainer>
  )
}
