import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  MANT_NEXT_THRESHOLD_DEFAULT_PCT,
  MANT_NEXT_THRESHOLD_MAX_PCT,
  MANT_NEXT_THRESHOLD_MIN_PCT,
  getMantSettings,
} from "@/lib/settings/maintenance"
import { MantSettingsForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de mantención" }

/**
 * Los ajustes de negocio de Mantención. Hoy es uno solo —el umbral de «Próxima»—, pero la página existe
 * separada de `/admin/parametros-operativos` porque ese es el de infraestructura y este lo edita jefatura
 * de mantención: no comparten dueño ni permiso (`admin:ops_settings` en los dos, sí, pero el vecindario de
 * la pantalla es otro). No hay página padre `/admin/parametros`: el índice lo arma la navegación
 * (integración, WS fuera de este workstream).
 */
export default async function MantencionSettingsPage() {
  try {
    await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const current = await getMantSettings()

  return (
    <PageContainer width="form">
      <PageHeader
        title="Parámetros de mantención"
        description="El umbral con que el Panel, la lista de equipos y el Excel deciden si una mantención está «Próxima»."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Mantención" },
        ]}
      />
      <MantSettingsForm
        current={current}
        defaults={{ nextThresholdPct: MANT_NEXT_THRESHOLD_DEFAULT_PCT }}
        range={{ min: MANT_NEXT_THRESHOLD_MIN_PCT, max: MANT_NEXT_THRESHOLD_MAX_PCT }}
      />
    </PageContainer>
  )
}
