"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { MANT_SIN_OT_MESSAGE, type AppHistoryRecord, type CorrectionSeed } from "@/lib/mantencion/contracts"
import { plural } from "@/lib/mantencion/format"
import { discardDraft } from "@/lib/mantencion/client/drafts"
import { dueRows, equipmentLabel, workshopEntries, type FleetRow, type WorkshopEntry } from "@/lib/mantencion/client/fleet-view"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { buildRecent, openObservations, pendingCorrectionSeeds, refreshOutcomeMessage, rejectedNotes, rejectedRecords, retryingCount, worksiteSummary } from "@/lib/mantencion/client/home-model"
import { buildOtViews, isClosedStatus, otEntryReadingText, type OtView } from "@/lib/mantencion/client/ot-model"
import { buildRequestedOrders } from "@/lib/mantencion/client/requests-model"
import { discardRejectedNote, queueStats, STALE_PENDING_MS } from "@/lib/mantencion/client/queue"
import { catalogAge } from "@/lib/mantencion/client/catalog-age"
import { clockAheadWarning } from "@/lib/mantencion/client/freshness"
import type { DeviceAccount, QueueRecordItem } from "@/lib/mantencion/client/types"
import { formatDateTime } from "@/lib/utils"
import { AccountSheet } from "./account-sheet"
import { useAppActions, useAppData } from "./app-context"
import { ConfirmDialog } from "./dialog"
import { EquipmentHistorySheet } from "./equipment-history-sheet"
import { HistorySearchSheet } from "./history-search-sheet"
import { DraftBanners, DueSection, ObservationLine, RecentSection, RejectedNotesSection, RejectedSection, VoidedSection, WorkshopSection } from "./home-lists"
import { IconChevronDown, IconChevronUp, IconWifi, IconWifiOff } from "./icons"
import { ObservationSheet } from "./observation-sheet"
import { OT_HOME_LIMIT, OtSection } from "./ot-lists"
import { OtSheet } from "./ot-sheet"
import { PartsHomeSection } from "./parts-home"
import { RecordDetailSheet } from "./record-detail-sheet"
import { RequestedOrdersSection } from "./requested-orders"
import { RequestSheet } from "./request-sheet"
import { useDrafts } from "./use-drafts"
import { useGreeting } from "./use-greeting"
import { useOtLink } from "./use-ot-link"
import { useFleetHistory } from "./use-history"
import { Banner, firstName, initials } from "./ui"
import { WorkshopSheet } from "./workshop-sheet"
import { InstallPrompt } from "./install-prompt"
import { SYNC_DETAIL } from "@/lib/mantencion/client/sync-labels"

export interface HomeProps {
  /**
   * Con `workOrderId`, el registro sale de esa OT: el equipo queda fijo y el trabajo viaja enlazado a ella. `patch` precarga
   * el borrador (la lectura del ingreso a taller).
   */
  onStart: (kind: "P" | "C", vehicleId?: string | null, workOrderId?: string | null, patch?: Partial<FlowDraft>) => void
  onResume: (draft: FlowDraft) => void
  onFix: (item: QueueRecordItem) => void
  /** «Crear registro corregido» de un registro que la jefatura anuló: abre el registro nuevo con sus datos (MEC-COR-3). */
  onCorrect?: (seed: CorrectionSeed) => void
  /** «Descartar» un rechazo que no se puede corregir: borra el registro y libera sus fotos. */
  onDiscardRejected: (item: QueueRecordItem) => void
  onNeedLogin: () => void
  onOtherAccount: () => void
  onForgotPin: (account: DeviceAccount) => void
  onSwitched: (account: DeviceAccount) => void
  /** `false`: el navegador no dejó guardar sin que el sistema borre los datos (UI-APP-36). `null`: aún no se sabe. */
  persistent?: boolean | null
  /** Cuánto va adelantado el reloj del teléfono (UI-APP-28). `null` si no se midió. */
  clockAheadMs?: number | null
}

function SignalLine({ online, pending, sending, old, retrying }: { online: boolean; pending: number; sending: boolean; old: boolean; retrying: number }) {
  if (!online) {
    return (
      <div className={old ? "netl warn" : "netl"}>
        <IconWifiOff />
        <span>
          Sin señal · {pending > 0
            ? `${plural(pending, "registro guardado", "registros guardados")} en el teléfono${old ? ". Hay registros de hace más de 24 h: busca señal para enviarlos." : ", se envían solos"}`
            : "puedes registrar igual"}
        </span>
      </div>
    )
  }
  if (sending) return <div className="netl"><IconWifi /><span>Enviando los registros guardados…</span></div>
  // Con señal, pero la plataforma no contesta: se dice por qué el envío no sale (UI-APP-6).
  if (retrying > 0) return <div className="netl warn"><IconWifi /><span>Con señal · la plataforma no responde, se reintenta sola</span></div>
  return (
    <div className={old ? "netl warn" : "netl"}>
      <IconWifi />
      <span>{pending > 0 ? `${plural(pending, "registro", "registros")} por enviar${old ? ": llevan más de 24 h" : ""}` : "Con señal"}</span>
    </div>
  )
}

export function HomeScreen({ onStart, onResume, onFix, onCorrect, onDiscardRejected, onNeedLogin, onOtherAccount, onForgotPin, onSwitched, persistent = null, clockAheadMs = null }: HomeProps) {
  const { account, stored, rows, queue, online, now } = useAppData()
  const { toast, refreshCatalog } = useAppActions()
  const drafts = useDrafts(account.userId)
  const greeting = useGreeting()
  const [accountOpen, setAccountOpen] = useState(false)
  const [observationsOpen, setObservationsOpen] = useState(false)
  const [sitesOpen, setSitesOpen] = useState(false)
  const [workshop, setWorkshop] = useState<WorkshopEntry | null>(null)
  const [discarding, setDiscarding] = useState<FlowDraft | null>(null)
  const [discardingRejected, setDiscardingRejected] = useState<QueueRecordItem | null>(null)
  const [openOt, setOpenOt] = useState<string | null>(null)
  const [searchingHistory, setSearchingHistory] = useState(false)
  /** «Avisar a mi jefatura»: la hoja para pedir una OT desde el teléfono (MEC-OT-REQ). */
  const [requesting, setRequesting] = useState(false)
  /** Historial de un equipo; `backToOt` = la OT desde la que se abrió, a la que se vuelve al cerrarlo. */
  const [history, setHistory] = useState<{ vehicleId: string; backToOt: string | null } | null>(null)
  const [openRecord, setOpenRecord] = useState<AppHistoryRecord | null>(null)
  const fleetHistory = useFleetHistory()

  const stats = queueStats(queue, account.userId, now)
  const retrying = retryingCount(queue, account.userId)
  const clockWarning = clockAheadWarning(clockAheadMs)
  const sending = queue.some((item) => item.authorUserId === account.userId && item.status === "sending")
  const old = stats.oldestPendingMs !== null && stats.oldestPendingMs > STALE_PENDING_MS
  const due = useMemo(() => dueRows(rows, Infinity), [rows])
  const inWorkshop = useMemo(() => workshopEntries(rows, queue, stored?.catalog).filter((entry) => stored?.catalog.user.worksiteIds.includes(entry.worksiteId)), [rows, queue, stored])
  const recent = useMemo(() => buildRecent(stored?.catalog, queue, account.userId), [stored, queue, account.userId])
  const rejected = useMemo(() => rejectedRecords(queue, account.userId), [queue, account.userId])
  const voided = useMemo(() => pendingCorrectionSeeds(stored?.catalog, queue), [stored, queue])
  const notes = useMemo(() => rejectedNotes(queue, account.userId), [queue, account.userId])
  const observations = useMemo(() => openObservations(stored?.catalog, queue), [stored, queue])
  const worksites = (stored?.catalog.worksites ?? []).filter((site) => stored?.catalog.user.worksiteIds.includes(site.id)).map((site) => site.name)
  const sites = worksiteSummary(worksites)
  const otViews = useMemo(() => buildOtViews(stored?.catalog, queue, { id: account.userId, name: account.name }), [stored, queue, account.userId, account.name])
  const requested = useMemo(() => buildRequestedOrders(stored?.catalog, queue, account.userId), [stored, queue, account.userId])
  // Pedir una OT es de quien ejecuta OT: el catálogo trae `workOrders` sólo con ese permiso y con el submódulo activo.
  const canRequestOrder = stored?.catalog.workOrders !== undefined
  const historyById = useMemo(() => {
    const byId = new Map<string, AppHistoryRecord>()
    for (const records of Object.values(fleetHistory.byVehicle ?? {})) for (const record of records) byId.set(record.id, record)
    return byId
  }, [fleetHistory.byVehicle])
  // Con OT abiertas asignadas, ese es el trabajo del día: va antes que «Nuevo registro» (R4 de la crítica 2026-12-01).
  const hasOpenOt = otViews.mine.some((view) => !isClosedStatus(view.ot.status))
  const openOtView = openOt ? otViews.mine.find((view) => view.ot.id === openOt) ?? null : null
  const equipmentOf = (vehicleId: string | null) => {
    const row = rows.find((entry) => entry.eq.id === vehicleId)
    return row ? equipmentLabel(row.eq) : null
  }

  // `?ot=<uuid>`: abre esa OT. Si aún no está en el catálogo del teléfono, se refresca una vez y se reintenta (AV-2 g).
  const { otId: linkedOt, clear: clearOtLink } = useOtLink()
  const [otRefresh, setOtRefresh] = useState<{ outcome: string; base: string | null } | null>(null)
  const otRefreshing = useRef(false)
  // Veredicto «no está» sólo cuando `stored` ya refleja el refresco: `updated` emite `catalog` y la relectura de IndexedDB llega después.
  const otRefreshed = otRefresh !== null && (otRefresh.outcome !== "updated" || stored?.fetchedAt !== otRefresh.base)
  useEffect(() => {
    if (!linkedOt || !stored) return
    if (otViews.mine.some((view) => view.ot.id === linkedOt)) { setOpenOt(linkedOt); clearOtLink(); return }
    if (otRefreshed) { toast("Esa OT no está en tu lista. Actualiza o avisa a tu supervisor."); clearOtLink(); return }
    if (otRefreshing.current) return
    otRefreshing.current = true
    const base = stored.fetchedAt
    // Sin señal no hay qué refrescar: se reintenta con lo que hay (y se avisa).
    void (online ? refreshCatalog() : Promise.resolve("offline")).then((outcome) => setOtRefresh({ outcome, base }), () => setOtRefresh({ outcome: "error", base }))
    // `clearOtLink` cambia en cada render; la apertura depende sólo del enlace y del catálogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedOt, stored, otViews, otRefreshed])

  const start = (kind: "P" | "C", vehicleId: string | null = null, workOrderId: string | null = null, patch?: Partial<FlowDraft>) => onStart(kind, vehicleId, workOrderId, patch)
  /**
   * «Registrar correctiva / preventiva» desde una OT: el equipo es el de la OT, y la lectura parte con la del ingreso a taller
   * (el mecánico ya la escribió ahí; sigue editable, F60).
   */
  const registerFromOt = (kind: "P" | "C", view: OtView) => {
    setOpenOt(null)
    const readingText = otEntryReadingText(view.ot)
    start(kind, view.ot.vehicleId, view.ot.id, readingText ? { readingText } : undefined)
  }
  /**
   * «Le toca mantención»: el registro parte de una OT del equipo, no de la fila. Si el mecánico no tiene una OT abierta para ese
   * equipo, se le dice qué hacer en vez de abrir un registro sin OT (Trinorma 2026-12).
   */
  const pickDue = (row: FleetRow) => {
    const view = otViews.mine.find((entry) => entry.ot.vehicleId === row.eq.id && !isClosedStatus(entry.ot.status))
    if (view) setOpenOt(view.ot.id)
    else toast(MANT_SIN_OT_MESSAGE)
  }
  /**
   * «Abrir la OT» de un equipo en taller. Sólo se abren las asignadas a quien está
   * usando el teléfono: el catálogo ya filtra, pero una cuenta compartida puede dejar
   * una tarjeta de la sesión anterior a la vista.
   */
  const openWorkOrder = (workOrderId: string) => {
    if (otViews.mine.some((view) => view.ot.id === workOrderId)) setOpenOt(workOrderId)
    else toast("Esa OT está asignada a otro mecánico.")
  }

  return (
    <div className="scr home">
      <header className="home-h">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div className="brand"><b>CHOME</b><span className="cap" style={{ fontSize: 11 }}>Mantención</span></div>
          <button type="button" className="acctb" onClick={() => setAccountOpen(true)} aria-haspopup="dialog" aria-label={`Cuenta de ${account.name}. Cambiar de cuenta`}>
            <span className="avatar" aria-hidden="true">{initials(account.name)}</span>
            <IconChevronDown />
          </button>
        </div>
        <h1 className="h1" style={{ margin: "16px 0 6px" }}>{greeting}, {firstName(account.name)}</h1>
        {sites && !sites.many ? <div className="sitel">{sites.text}</div> : null}
        {sites?.many ? (
          <>
            <button type="button" className="sitesb" aria-expanded={sitesOpen} aria-controls="faenas-lista" onClick={() => setSitesOpen((open) => !open)}>
              {sites.text}{sitesOpen ? <IconChevronUp /> : <IconChevronDown />}
            </button>
            {/* Una por línea: varios nombres traen « - » dentro (p. ej. «Cholguan - Arauco») y separados por comas no se distinguen. */}
            {sitesOpen ? <ul id="faenas-lista" role="list" className="sitelist">{worksites.map((name) => <li key={name}>{name}</li>)}</ul> : null}
          </>
        ) : null}
        {/* Los que esperan que entren de nuevo no «se envían solos»: lo dice el aviso de sesión de arriba (APP-20). */}
        <SignalLine online={online} pending={stats.pending - stats.needsLogin} sending={sending} old={old} retrying={retrying} />
        {persistent === false ? <InstallPrompt variant="inline" /> : null}
      </header>

      <main className="body" aria-label="Trabajo de hoy">
        {/* Sin almacenamiento persistente, la invitación ya va en la cabecera con su botón. */}
        {persistent === false ? null : <InstallPrompt />}
        {clockWarning ? <Banner><strong>Revisa la hora del teléfono</strong><div>{clockWarning}</div></Banner> : null}
        {stats.needsLogin > 0 ? (
          <Banner action={<button type="button" className="lnk" onClick={onNeedLogin}>Entrar de nuevo</button>}>
            <strong>Tu sesión venció</strong>
            <div>{plural(stats.needsLogin, "registro sigue guardado", "registros siguen guardados")} en el teléfono. Entra de nuevo para enviarlos.</div>
          </Banner>
        ) : null}
        <RejectedSection items={rejected} onFix={onFix} onDiscard={setDiscardingRejected} />
        {onCorrect ? <VoidedSection seeds={voided} equipmentOf={equipmentOf} onCorrect={onCorrect} /> : null}
        <RejectedNotesSection notes={notes} onDismiss={(note) => { void discardRejectedNote(note.id) }} />
        {/* Sin OT abiertas, las observaciones van aquí; con OT, en una línea bajo ellas: lo primero no es un reproche (R2). */}
        {hasOpenOt ? null : <ObservationLine observations={observations} onOpen={() => setObservationsOpen(true)} />}
        <DraftBanners drafts={drafts} equipmentOf={equipmentOf} onResume={onResume} onDiscard={setDiscarding} />
        {!stored ? (
          <Banner>
            <strong>Todavía no bajamos los equipos</strong>
            <div>{online ? "Un momento, los estamos trayendo." : "Conéctate una vez para bajarlos; después funciona sin señal."}</div>
          </Banner>
        ) : null}

        {/* El trabajo del día primero: las OT abiertas asignadas, las más urgentes arriba y el resto tras «Ver todas». */}
        {hasOpenOt ? <OtSection views={otViews} onOpen={(view) => setOpenOt(view.ot.id)} limit={OT_HOME_LIMIT} /> : null}
        {hasOpenOt ? <ObservationLine observations={observations} onOpen={() => setObservationsOpen(true)} /> : null}

        {/* Las OT que pedí a mi jefatura y esperan que las asigne (o que aún están por enviarse). */}
        <RequestedOrdersSection orders={requested} />

        {/* Sin OT abiertas no hay trabajo que registrar: se dice cómo conseguir una (Trinorma 2026-12). Con OT, el registro parte de la OT. */}
        {hasOpenOt ? null : (
          <section className="sect" aria-labelledby="h-nuevo">
            <div className="cap" id="h-nuevo">Nuevo registro</div>
            <p className="hint" style={{ margin: 0 }}>{MANT_SIN_OT_MESSAGE}</p>
            {canRequestOrder ? <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setRequesting(true)}>Avisar a mi jefatura</button> : null}
          </section>
        )}
        {/* Con OT abiertas, pedir otra (otro equipo detenido) sigue a un toque, sin competir con el trabajo del día. */}
        {hasOpenOt && canRequestOrder ? (
          <section className="sect">
            <button type="button" className="lnk" aria-haspopup="dialog" onClick={() => setRequesting(true)}>¿Falta una OT? Avisar a mi jefatura</button>
          </section>
        ) : null}

        <section className="sect">
          <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setSearchingHistory(true)}>Historial de mantenciones</button>
        </section>

        <PartsHomeSection />

        <DueSection rows={due} onPick={pickDue} />

        {/* Sin OT abiertas, sólo quedan las cerradas recientes: van con las demás listas. */}
        {hasOpenOt ? null : <OtSection views={otViews} onOpen={(view) => setOpenOt(view.ot.id)} />}

        <WorkshopSection entries={inWorkshop} onUpdate={setWorkshop} onOpenWorkOrder={openWorkOrder} />
        <RecentSection rows={recent} now={now} records={historyById} onOpen={setOpenRecord} />
        {stored ? (
          <div className={catalogAge(stored.fetchedAt, now)?.stale ? "stamp stale" : "stamp"}>
            Equipos al <span className="mono">{formatDateTime(stored.fetchedAt)}</span>
            {/* Sin señal también se ofrece: el toque vuelve a probar la red y, si responde, limpia el «sin señal». */}
            {" · "}
            <button
              type="button"
              className="lnk xs"
              style={{ display: "inline-flex" }}
              onClick={() => { void refreshCatalog().then((outcome) => toast(refreshOutcomeMessage(outcome))) }}
            >
              Actualizar
            </button>
          </div>
        ) : null}
      </main>


      {accountOpen ? (
        <AccountSheet
          onClose={() => setAccountOpen(false)}
          onSwitched={(next) => { setAccountOpen(false); onSwitched(next) }}
          onOtherAccount={() => { setAccountOpen(false); onOtherAccount() }}
          onForgotPin={(next) => { setAccountOpen(false); onForgotPin(next) }}
        />
      ) : null}
      {observationsOpen ? <ObservationSheet observations={observations} onClose={() => setObservationsOpen(false)} /> : null}
      {requesting ? (
        <RequestSheet
          onClose={() => setRequesting(false)}
          onSaved={() => { setRequesting(false); toast(online ? "Aviso guardado. Enviando a tu jefatura…" : SYNC_DETAIL.pending) }}
        />
      ) : null}
      {workshop ? <WorkshopSheet entry={workshop} onClose={() => setWorkshop(null)} /> : null}
      {openOtView ? <OtSheet view={openOtView} onClose={() => setOpenOt(null)} onRegister={registerFromOt} onHistory={(vehicleId) => { setOpenOt(null); setHistory({ vehicleId, backToOt: openOtView.ot.id }) }} /> : null}
      {searchingHistory ? <HistorySearchSheet onClose={() => setSearchingHistory(false)} onPick={(vehicleId) => { setSearchingHistory(false); setHistory({ vehicleId, backToOt: null }) }} /> : null}
      {history ? <EquipmentHistorySheet vehicleId={history.vehicleId} onClose={() => { const back = history.backToOt; setHistory(null); if (back) setOpenOt(back) }} /> : null}
      {openRecord ? <RecordDetailSheet record={openRecord} onClose={() => setOpenRecord(null)} /> : null}
      {discarding ? (
        <ConfirmDialog
          title="¿Descartar lo que ingresaste?"
          confirmLabel="Descartar"
          cancelLabel="Seguir"
          danger
          onCancel={() => setDiscarding(null)}
          onConfirm={() => { const target = discarding; setDiscarding(null); void discardDraft(target) }}
        >
          <p>Se pierde lo que ingresaste{equipmentOf(discarding.vehicleId) ? ` de ${equipmentOf(discarding.vehicleId)}` : ""}.</p>
        </ConfirmDialog>
      ) : null}
      {discardingRejected ? (
        <ConfirmDialog
          title="¿Descartar este registro?"
          confirmLabel="Descartar"
          cancelLabel="Conservar"
          danger
          onCancel={() => setDiscardingRejected(null)}
          onConfirm={() => { const target = discardingRejected; setDiscardingRejected(null); onDiscardRejected(target) }}
        >
          <p>Se perderá el registro y sus fotos; no se puede deshacer.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}
