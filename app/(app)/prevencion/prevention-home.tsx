import Link from "next/link"
import { formatDate } from "@/lib/utils"
import { redirect } from "next/navigation"
import { CaretRight } from "@phosphor-icons/react/dist/ssr"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import { getPreventionAttention, type PreventionAttentionItem } from "@/lib/services/prevention-attention"
import { countWorkersWithoutRiskInformation } from "@/lib/services/prevention-risk-information"
import { buildHealthExpiringAttentionItems, listHealthRecordsExpiring } from "@/lib/services/prevention-health"
import { listMiperSealedWithoutDiffusion } from "@/lib/services/miper/diffusion"
import { listSubstanceReminders } from "@/lib/services/prevention-substances"
import { inArray } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { inspectionQueueStatuses } from "@/lib/services/operational-work-queue"
import { getNavigationToggleState, routeIsEnabled } from "@/lib/services/module-toggles"
import { getVisibleAreas } from "@/components/layout/nav-items"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { DashboardGrid } from "@/components/ui/dashboard-grid"
import { DeclareImminentRiskButton } from "@/components/prevention/declare-imminent-risk-button"

function destinationForHome(item: { href: string; label: string }) {
  if (item.href === "/prevencion/ppa") {
    return { href: "/prevencion/ppa?estado=pendientes", label: "PPA por revisar" }
  }
  return item
}

export async function PreventionHome() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }

  const toggleState = await getNavigationToggleState()
  const items = getVisibleAreas(session, toggleState.enabledModuleIds, toggleState.disabledSubmoduleHrefs)
    .find((area) => area.id === "prevencion")
    ?.items
    .filter((item) => item.href !== "/prevencion") ?? []

  if (items.length === 0) redirect("/forbidden")
  const scope = resolveWorksiteScope(session)
  const worksiteIds = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  const baseAttention = (await getPreventionAttention({
    worksiteIds,
    includeActions: can(session, "prevention:pdtp:view") && routeIsEnabled("/prevencion/pdtp", toggleState),
    includeEvaluations: can(session, "sst:view") && routeIsEnabled("/prevencion/evaluaciones", toggleState),
    includePpa: can(session, "ppa:view") && routeIsEnabled("/prevencion/ppa", toggleState),
    inspectionStatuses: routeIsEnabled("/prevencion/inspecciones", toggleState)
      ? inspectionQueueStatuses(session)
      : [],
    includeCphs: can(session, "prevention:cphs:view") && routeIsEnabled("/prevencion/cphs", toggleState),
    // MIPER (§9.1): matrices esperando firma, ocurrencias vencidas del programa
    // y bandas sin medida. Se enciende con el mismo criterio que las demás —el
    // permiso de vista del módulo y la ruta habilitada—, no con el del acto: la
    // bandeja reparte y el destino es quien vuelve a exigir el permiso.
    includeMiper: can(session, "prevention:risk:view") && routeIsEnabled("/prevencion/miper", toggleState),
    // GOB-14: la fila «Cumplimiento legal» (requisitos vencidos o sin evaluar).
    includeLegal: can(session, "prevention:legal:view") && routeIsEnabled("/prevencion/requisitos-legales", toggleState),
    // Fechas que ya existían en la base y que ninguna pantalla leía. Cada fuente
    // con SU permiso: era un solo interruptor y ver higiene abría también los
    // equipos de emergencia, y al revés (EMERGENCIAS-08).
    includeProtocols: can(session, "prevention:hygiene:view") && routeIsEnabled("/prevencion/higiene", toggleState),
    includeEmergencyResources: can(session, "prevention:emergency:view") && routeIsEnabled("/prevencion/emergencias", toggleState),
  })).filter((item) => routeIsEnabled(item.href, toggleState))

  // Art. 15 DS 44: personas de la dotación activa sin información de riesgos
  // firmada. Es la materia más sancionada por la DT, así que va arriba.
  const missingRiskInformation = can(session, "prevention:risk_information:view") && routeIsEnabled("/prevencion/evaluaciones", toggleState)
    ? await countWorkersWithoutRiskInformation({ userId: session.user.id, scope, permissions: session.user.permissions ?? [] })
    : 0
  const riskInformationItem: PreventionAttentionItem[] = missingRiskInformation > 0
    ? [{
        id: "risk-information-missing",
        kind: "evaluation",
        title: "Sin información de riesgos",
        detail: `${missingRiskInformation} ${missingRiskInformation === 1 ? "persona" : "personas"} sin la información del art. 15 firmada`,
        worksiteName: "Dotación activa",
        dueDate: null,
        href: "/prevencion/informacion-riesgos",
        tone: "danger",
      }]
    : []
  // Cierre normativo: fuentes que viven en su propio servicio y piden su propio
  // permiso (los servicios devuelven [] sin él). Salud sólo trae conteos por
  // faena, nunca nombres ni diagnósticos (PER-12).
  const permissions = session.user.permissions ?? []
  const [healthRows, sealedWithoutDiffusion, substanceReminders] = await Promise.all([
    routeIsEnabled("/prevencion/higiene", toggleState)
      ? listHealthRecordsExpiring(30, { scope, permissions })
      : Promise.resolve([]),
    can(session, "prevention:risk:view") && routeIsEnabled("/prevencion/miper", toggleState)
      ? listMiperSealedWithoutDiffusion({ userId: session.user.id, scope, permissions })
      : Promise.resolve([]),
    routeIsEnabled("/prevencion/sustancias", toggleState)
      ? listSubstanceReminders({ userId: session.user.id, scope: serviceWorksiteScope(session), permissions })
      : Promise.resolve([]),
  ])
  const substanceWorksiteIds = [...new Set(substanceReminders.flatMap((item) => item.worksiteId ? [item.worksiteId] : []))]
  const substanceWorksiteNames = new Map(substanceWorksiteIds.length === 0 ? [] : (await db.select({ id: worksites.id, name: worksites.name })
    .from(worksites).where(inArray(worksites.id, substanceWorksiteIds))).map((row) => [row.id, row.name] as const))
  const closingItems: PreventionAttentionItem[] = [
    ...buildHealthExpiringAttentionItems(healthRows),
    ...sealedWithoutDiffusion.map((row) => ({
      id: `miper-diffusion:${row.matrixId}:${row.versionNumber}`,
      kind: "miper" as const,
      title: `MIPER v${row.versionNumber} sellada sin difusión`,
      detail: `Sellada el ${formatDate(row.approvedAt)} y sin registro de difusión a las personas trabajadoras ni al CPHS.`,
      worksiteName: row.worksiteName,
      dueDate: null,
      href: `/prevencion/miper/${row.matrixId}`,
      tone: "warning" as const,
    })),
    ...substanceReminders.map((item) => ({
      id: item.id,
      kind: "substances" as const,
      title: item.title,
      detail: item.detail,
      worksiteName: item.worksiteId ? substanceWorksiteNames.get(item.worksiteId) ?? "Faena" : "Todas las faenas",
      dueDate: item.dueDate,
      href: item.href,
      tone: item.tone,
    })),
  ].filter((item) => routeIsEnabled(item.href, toggleState))
  const attention = [...riskInformationItem, ...closingItems, ...baseAttention]

  // I-11 (auditoría UI/UX 2026-08-25): "Atención requerida" —la única sección
  // accionable— aparecía DESPUÉS de una lista de 22 módulos que ya duplica el
  // menú lateral, así que ni la jefa ni la prevencionista la veían al abrir
  // Prevención. `width="workbench"` es necesario para que `DashboardGrid`
  // llegue al breakpoint `lg` donde se parte 8+4 — con `width="form"` (896px,
  // por debajo de `lg`=1024px) el grid nunca se habría partido. En móvil
  // colapsa a una columna manteniendo el orden main→aside: la cola queda primero.
  const attentionSection = (
    <section aria-labelledby="prevencion-attention" className="border-y border-(--color-border)">
      <div className="py-4">
        <h2 id="prevencion-attention" className="text-sm font-semibold text-(--color-text)">Atención requerida</h2>
        <p className="mt-1 text-sm text-(--color-text-muted)">Pendientes autorizados, ordenados por urgencia y fecha.</p>
      </div>
      {attention.length === 0 ? <p className="border-t border-(--color-border) py-4 text-sm text-(--color-text-muted)">No hay pendientes que requieran atención en tus faenas.</p> : (
        <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
          {attention.map((item) => <li key={item.id}>
            <Link href={item.href} className="group flex items-center justify-between gap-4 py-3 text-sm hover:text-(--color-primary-ink)">
              <span className="min-w-0">
                <span className="block line-clamp-2 font-medium text-(--color-text)">{item.title}</span>
                <span className="block text-xs text-(--color-text-muted)">{item.worksiteName} · {item.detail}{item.dueDate ? ` · ${item.dueDate}` : ""}</span>
              </span>
              <CaretRight size={16} className={item.tone === "danger" ? "text-(--color-danger)" : "text-(--color-text-faint)"} />
            </Link>
          </li>)}
        </ul>
      )}
    </section>
  )

  const modulesSection = (
    <section aria-labelledby="prevencion-modulos" className="border-y border-(--color-border)">
      <div className="py-4">
        <h2 id="prevencion-modulos" className="text-sm font-semibold text-(--color-text)">Módulos disponibles</h2>
        <p className="mt-1 text-sm text-(--color-text-muted)">Selecciona una área para continuar.</p>
      </div>
      <ul className="divide-y divide-(--color-border)">
        {items.map((item) => {
          const destination = destinationForHome(item)
          return (
          <li key={item.href}>
            <Link
              href={destination.href}
              className="group flex items-center justify-between gap-4 py-4 text-sm font-medium text-(--color-text) transition-colors hover:text-(--color-primary-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-primary)"
            >
              <span>{destination.label}</span>
              <CaretRight size={16} className="shrink-0 text-(--color-text-faint) transition-transform duration-(--duration-fast) group-hover:translate-x-0.5 group-hover:text-(--color-primary)" />
            </Link>
          </li>
        )})}
      </ul>
      {/* AR-7 (F32): la jefa cierra CAPA pero no audita accesos reservados; que lo sepa en vez de buscar un menú que no existe. */}
      {can(session, "prevention:capa:close") && !can(session, "prevention:privacy:audit") && (
        <p className="border-t border-(--color-border) py-3 text-xs text-(--color-text-muted)">La auditoría de accesos la lleva Jefatura.</p>
      )}
    </section>
  )

  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Inicio de prevención"
        description="Accede al trabajo disponible para tu rol y tus faenas autorizadas."
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención" }]} />}
        // RIE-15: quien está en terreno declara un riesgo grave e inminente desde el inicio.
        actions={can(session, "prevention:imminent_risk:declare") && routeIsEnabled("/prevencion/riesgo-inminente", toggleState)
          ? <DeclareImminentRiskButton />
          : undefined}
      />
      <DashboardGrid main={attentionSection} aside={modulesSection} />
    </PageContainer>
  )
}
