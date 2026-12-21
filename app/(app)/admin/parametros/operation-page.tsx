import { redirect } from "next/navigation"
import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"
import { getOperationalSettings, DEFAULT_OPS_SETTINGS } from "@/lib/services/system-settings"
import {
  getMantSettings, MANT_NEXT_THRESHOLD_DEFAULT_PCT, MANT_NEXT_THRESHOLD_MIN_PCT, MANT_NEXT_THRESHOLD_MAX_PCT,
} from "@/lib/settings/maintenance"
import {
  getWarehouseBackdatingDays, DEFAULT_WAREHOUSE_BACKDATING_DAYS, WAREHOUSE_BACKDATING_DAYS_MIN, WAREHOUSE_BACKDATING_DAYS_MAX,
} from "@/lib/settings/warehouse"
import { OperationForm } from "./operation-form"

export async function OperationPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings", "/admin/parametros/bodega")
  } catch {
    redirect("/forbidden")
  }

  const [days, maintenance, ops] = await Promise.all([
    getWarehouseBackdatingDays(), getMantSettings(), getOperationalSettings(),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Parámetros de negocio"
        description="Configura las entregas de bodega, los avisos de mantención y las reglas de compras."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Operación" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/parametros/bodega" />
      <OperationForm
        days={days}
        defaultDays={DEFAULT_WAREHOUSE_BACKDATING_DAYS}
        dayRange={{ min: WAREHOUSE_BACKDATING_DAYS_MIN, max: WAREHOUSE_BACKDATING_DAYS_MAX }}
        pct={maintenance.nextThresholdPct}
        defaultPct={MANT_NEXT_THRESHOLD_DEFAULT_PCT}
        pctRange={{ min: MANT_NEXT_THRESHOLD_MIN_PCT, max: MANT_NEXT_THRESHOLD_MAX_PCT }}
        tolerance={ops.purchasingClpTolerance}
        threshold={ops.repuestosQuotationThresholdClp}
        defaultTolerance={DEFAULT_OPS_SETTINGS.purchasingClpTolerance}
        defaultThreshold={DEFAULT_OPS_SETTINGS.repuestosQuotationThresholdClp}
      />
    </PageContainer>
  )
}
