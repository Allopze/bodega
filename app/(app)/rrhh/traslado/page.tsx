import { redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { SectionNav } from "@/components/ui/section-nav"
import { requirePermission } from "@/lib/auth/can"
import { transferErrorMessage } from "@/lib/integrations/talana/hr/hr-messages"
import { CHANGE_OUTCOMES, ISSUE_OUTCOMES, listTransferItems, loadTransferOverview, type TransferItemView } from "@/lib/integrations/talana/hr/hr-read"
import { receiptProgress } from "@/lib/integrations/talana/hr/hr-receipts"
import { loadHrActor } from "@/lib/services/hr/actor"
import { listOpenOutbox } from "@/lib/services/hr/talana-outbox"
import { listHrWorksites } from "@/lib/services/hr/worksites"
import { IssueList } from "./issue-list"
import { isToNote, TITLE, TRANSFER_VIEWS, viewHref } from "./labels"
import { BlockedNotice, FailedNotice, RunningNotice } from "./notices"
import { OutboxList } from "./outbox-list"
import { RunChanges, RunList } from "./run-list"
import { StartButton } from "./start-button"
import { TransferSummary } from "./summary"
import { TransferHeader } from "./transfer-header"
import { WorksiteList } from "./worksite-list"

export const metadata = { title: TITLE }

const withoutExplanation = (items: TransferItemView[]) => items.filter((item) => !item.explanation).length

export default async function HrTransferPage({ searchParams }: { searchParams: Promise<{ vista?: string; traslado?: string }> }) {
  const session = await requirePermission("rrhh:transfer:manage").catch(() => redirect("/forbidden"))
  const params = await searchParams
  const actor = await loadHrActor(session)
  const { settings, configured, running, runs, completed, contactsMasked } = await loadTransferOverview(actor)
  const sends = settings.sending !== "off"
  const view = TRANSFER_VIEWS.find((key) => key === params.vista && (key !== "anotar" || sends)) ?? "resumen"
  const run = view === "historial" ? runs.find(({ id }) => id === params.traslado) : undefined

  const [issues, outbox, receipts, worksites, changes] = await Promise.all([
    completed ? listTransferItems(actor, completed.id, ISSUE_OUTCOMES) : [],
    sends ? listOpenOutbox(actor) : [],
    view === "resumen" && completed ? receiptProgress() : null,
    view === "faenas" ? listHrWorksites(actor) : [],
    run ? listTransferItems(actor, run.id, [...CHANGE_OUTCOMES, "conflicto"]) : [],
  ])
  const incomplete = issues.filter((item) => item.outcome === "por_resolver")
  const differences = issues.filter((item) => item.outcome !== "por_resolver")
  const last = runs.find(({ status }) => status !== "running")
  const nothingRead = !completed && (view === "resumen" || view === "diferencias" || view === "por-resolver")

  return (
    <PageContainer>
      <TransferHeader settings={settings} canStart={configured && !nothingRead} running={running} canExport={completed !== null} />

      {!configured && <Callout tone="warning" className="mb-4">{transferErrorMessage("TALANA_NOT_CONFIGURED")}</Callout>}
      {running && <RunningNotice key={runs[0]?.id} />}
      {last?.status === "blocked" && last.block && <BlockedNotice run={last} block={last.block} />}
      {last?.status === "failed" && <FailedNotice run={last} showing={completed?.startedAt ?? null} />}

      <SectionNav
        ariaLabel="Vistas del traslado"
        activeKey={view}
        items={[
          { key: "resumen", href: viewHref("resumen"), label: "Resumen" },
          { key: "diferencias", href: viewHref("diferencias"), label: "Diferencias", count: withoutExplanation(differences) },
          { key: "por-resolver", href: viewHref("por-resolver"), label: "Por resolver", count: withoutExplanation(incomplete) },
          ...(sends ? [{ key: "anotar", href: viewHref("anotar"), label: "Falta anotar en Talana", count: outbox.filter(isToNote).length }] : []),
          { key: "faenas", href: viewHref("faenas"), label: "Faenas" },
          { key: "historial", href: viewHref("historial"), label: "Historial" },
        ]}
      />

      {nothingRead && (
        <EmptyState
          title="Todavía no se ha leído Talana"
          description="Una simulación lee Talana y muestra cómo quedaría Chome, sin guardar nada."
          action={configured ? <StartButton mode="simulate" disabled={running} /> : undefined}
        />
      )}
      {completed && receipts && (
        <>
          {contactsMasked && (
            <Callout tone="info" title="Los correos, teléfonos y direcciones están tapados" className="mb-4">
              Sirven para probar, no para invitar ni para escribirle a nadie.{" "}
              {settings.contacts === "real" ? "Se reemplazan por los reales la próxima vez que se aplique." : "Para traer los reales, cámbialo en «Configurar»."}
            </Callout>
          )}
          <TransferSummary completed={completed} toReview={withoutExplanation(differences)} receipts={receipts} />
        </>
      )}
      {completed && view === "diferencias" && <IssueList key={view} view={view} items={differences} />}
      {completed && view === "por-resolver" && <IssueList key={view} view={view} items={incomplete} />}
      {view === "anotar" && <OutboxList items={outbox} />}
      {view === "faenas" && <WorksiteList worksites={worksites} sends={sends} />}
      {view === "historial" && (run ? <RunChanges run={run} items={changes} /> : <RunList runs={runs} />)}
    </PageContainer>
  )
}
