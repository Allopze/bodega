"use client"

import * as React from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { PdtpActivityLinkOverview } from "@/lib/services/pdtp/instrument-links-contract"
import { ActivitiesTab } from "./activities-tab"
import { ActivityReadinessWorkbench, type ReadinessRow } from "./activity-readiness-workbench"
import { InstrumentsTab } from "./instruments-tab"
import { CENTER_TAB_LABELS, CENTER_TABS, parseCenterTab, type CenterConnector, type CenterTab } from "./link-center-types"

/** Los parámetros propios de cada pestaña: al cambiar de pestaña se sueltan, para no arrastrar un filtro que la otra no entiende. */
const TAB_PARAMS = ["atencion", "faena", "estado", "submodulo", "responsable", "actividad", "vista", "tipo", "orden", "page"] as const

const TAB_QUESTION: Record<CenterTab, string> = {
  actividades: "Qué instrumento acredita cada actividad del programa y qué le falta para ejecutarse.",
  instrumentos: "Qué actividades acredita cada curso, plantilla, plan o tipo de documento, y cuáles están disponibles.",
  problemas: "Lo que impide que una actividad se ejecute o cuente para el cumplimiento, agrupado por causa.",
}

/**
 * El Centro de vinculaciones: tres vistas del mismo trabajo, que es dejar cada actividad del
 * programa con su instrumento.
 *
 * - **Por actividad** (por defecto): la lista de trabajo. Cada fila dice qué instrumento tiene,
 *   en qué estado está y ofrece la única acción que corresponde.
 * - **Por instrumento**: el mismo vínculo visto desde el curso, la plantilla o el plan, y los
 *   que todavía no se usan.
 * - **Problemas**: el informe de lo que falta, por causa. Es la bandeja de «Habilitar actividades»
 *   de antes, con las mismas funciones.
 *
 * La pestaña viaja en `?pestana=` (`router.replace`, sin mover el scroll) para que un enlace, la
 * recarga o el botón «volver» de un submódulo caigan donde estaba la persona.
 */
export function LinkCenter({
  programId,
  programYear,
  programVersion,
  overviews,
  connectors,
  programWorksites,
  canManage,
  canLinkAllWorksites = true,
  manageHint,
  programStatus,
  canRecordManual,
  blockingStatus,
  problemRows,
  total,
  ready,
}: {
  programId: string
  programYear: number
  programVersion: number
  overviews: PdtpActivityLinkOverview[]
  connectors: CenterConnector[]
  programWorksites: Array<{ id: string; name: string }>
  canManage: boolean
  /** Alcance global: sólo así se ofrece vincular «todas las faenas». Por defecto, sí. */
  canLinkAllWorksites?: boolean
  manageHint: string | null
  programStatus: string
  canRecordManual: boolean
  blockingStatus?: Record<string, string>
  problemRows: ReadinessRow[]
  total: number
  ready: number
}) {
  const { getFilter, setFilters } = useUrlFilters()
  const tab = parseCenterTab(getFilter("pestana"))
  // Las filas «respaldadas por un tercero» son una confirmación, no un problema: no suman al contador.
  const problemCount = problemRows.filter((row) => row.status !== "segregated_valid").length

  function change(next: string) {
    const target = parseCenterTab(next)
    setFilters({
      pestana: target === "actividades" ? null : target,
      ...Object.fromEntries(TAB_PARAMS.map((param) => [param, null])),
    })
  }

  return (
    <Tabs value={tab} onValueChange={change}>
      <TabsList aria-label="Vistas del Centro de vinculaciones">
        {CENTER_TABS.map((value) => (
          <TabsTrigger key={value} value={value}>
            {CENTER_TAB_LABELS[value]}
            {value === "problemas" && problemCount > 0 && (
              <span className="ml-1.5 text-xs tabular-nums text-[var(--color-text-subtle)]">{problemCount}</span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <p className="mt-3 text-sm text-[var(--color-text-muted)]">{TAB_QUESTION[tab]}</p>

      <TabsContent value="actividades">
        <ActivitiesTab
          programId={programId}
          programYear={programYear}
          programVersion={programVersion}
          overviews={overviews}
          connectors={connectors}
          programWorksites={programWorksites}
          canManage={canManage}
          canLinkAllWorksites={canLinkAllWorksites}
          manageHint={manageHint}
          programStatus={programStatus}
          canRecordManual={canRecordManual}
          blockingStatus={blockingStatus}
        />
      </TabsContent>
      <TabsContent value="instrumentos">
        <InstrumentsTab
          programId={programId}
          programYear={programYear}
          overviews={overviews}
          connectors={connectors}
          programWorksites={programWorksites}
          canManage={canManage}
          canLinkAllWorksites={canLinkAllWorksites}
        />
      </TabsContent>
      <TabsContent value="problemas">
        <ActivityReadinessWorkbench rows={problemRows} total={total} ready={ready} />
      </TabsContent>
    </Tabs>
  )
}
