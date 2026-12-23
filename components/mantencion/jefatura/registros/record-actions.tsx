"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CaretDown, CheckCircle, ChatCircleText } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useXlsxExport } from "@/components/ui/export-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field } from "@/components/ui/field"
import { usePdfDownload } from "@/components/ui/pdf-download-button"
import { Textarea } from "@/components/ui/textarea"
import { useLocalStorageState } from "@/lib/hooks/use-local-storage-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import type { MantRecordStatus, MantReview } from "@/lib/mantencion/types"
import { exportRecordAction, markRecordReviewedAction, observeRecordAction, requestVoidRecordAction, voidRecordAction, voidRecordAndReopenWorkOrderAction } from "@/app/(app)/mantencion/registros/[id]/actions"
import { otLabel } from "@/lib/mantencion/work-order-states"

/**
 * La OT del registro cuando ya salió de taller (MEC-COR-2): anular el registro se rechaza mientras la OT siga fuera, así que «Anular»
 * pasa a «Anular y reabrir la OT», en un solo diálogo. `transition` dice cómo vuelve (reabrir una cerrada, o devolver una «por recibir»
 * o «por conformidad»); `canReturn`, si quien mira tiene el permiso de ESE acto (la jefatura reabre y devuelve la recepción, pero la
 * conformidad la da la administración de contrato). El servidor lo vuelve a exigir.
 */
export interface RecordWorkOrderReturn {
  folio: string
  transition: "reopen" | "reject_receipt" | "reject_conformity"
  canReturn: boolean
}

/** Lo que le pasa a la OT al anular el registro, en palabras de quien lo hace. */
export function workOrderReturnText({ folio, transition }: Pick<RecordWorkOrderReturn, "folio" | "transition">): string {
  const where = transition === "reopen" ? "está cerrada" : transition === "reject_receipt" ? "está «Por recibir»" : "está «Por conformidad»"
  const how = transition === "reopen" ? "Se reabre" : "Se devuelve"
  return `La ${otLabel(folio)} ${where}: ya salió de taller. ${how} y vuelve a «En taller» con su mecánico, y después se anula el registro. El mecánico recibe los dos avisos y registra el trabajo de nuevo.`
}

export interface RecordActionsProps {
  recordId: string
  folio: string | null
  status: MantRecordStatus
  review: MantReview
  canExport: boolean
  canObserve: boolean
  canReview: boolean
  /**
  * El registro es de quien mira y por eso no tiene «Marcar revisado» (UI-REG-4): el texto que va en su lugar
   * («Lo registraste tú: lo revisa otra persona.»). `null` si no corresponde.
   */
  ownReviewNote?: string | null
  canVoid: boolean
  /**
   * Quien mira no puede anular pero sí pedirlo («Pedir anulación», AR-10): avisa a quien anula en la faena. Nunca junto con
   * `canVoid`.
   */
  canRequestVoid?: boolean
  /**
   * La OT del registro, si ya salió de taller: «Anular» se vuelve «Anular y reabrir la OT» (MEC-COR-2). `null` o ausente: la OT está en
   * taller (o no hay OT) y se anula como siempre.
   */
  workOrderReturn?: RecordWorkOrderReturn | null
  /**
  * Adónde lleva «Crear registro corregido» (la app del mecánico, con la OT si la hay). `null` cuando quien mira
   * no puede abrir la app del mecánico: entonces no se ofrece.
   */
  correctHref: string | null
  /**
  * Se llegó desde una lista: «Marcar revisado» sigue con el siguiente de ESA lista. `nextHref`
   * es `null` cuando no queda ninguno, y entonces se vuelve a `listHref`. Sin lista (`null`), es
   * un simple «Marcar revisado».
   */
  queue: { nextHref: string | null; listHref: string } | null
}

/** Mínimo de caracteres de una observación: el mismo que pide el servidor (`observationSchema` de `[id]/actions.ts`). */
export const OBSERVATION_MIN_LENGTH = 3

/** Lo que hay abierto encima de la página: mientras esté, la tecla R no marca nada detrás. */
const OPEN_LAYER_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"]'

/**
 * «Marcar revisado y siguiente» deja pendiente llevar el foco al botón principal del registro que se abre. El botón se
 * deshabilita mientras la acción corre, así que el foco caía al `body` y la tecla R (que sólo vive con el foco en estas
 * acciones) dejaba de servir en el siguiente. Una variable de módulo, como `markFichaOpenedByPush`: la navegación puede
 * remontar el componente y el estado de React no sobrevive. Guarda el registro que se acaba de marcar: el foco se
 * mueve cuando ya se ve OTRO (si el componente no se remonta, la acción termina antes de que llegue el siguiente).
 */
let focusPrimaryAfter: string | null = null

/** Clave de la preferencia que apaga el atajo (UIUX-105): quien lo sufre puede desactivarlo y queda en su navegador. */
export const REVIEW_SHORTCUT_PREF_KEY = "mant:atajo-revisar"

/** Qué rodea a la tecla: sin diálogo encima, con el foco dentro de estas acciones y con el atajo encendido. */
export interface ReviewShortcutContext {
  /** Hay un diálogo o un menú abierto encima de la página. */
  layerOpen: boolean
  /** El foco está dentro de la barra de acciones del registro (WCAG 2.2 2.1.4c, «activo sólo con el foco»). */
  focusInside: boolean
  /** Quien revisa apagó el atajo en «Más acciones». */
  enabled: boolean
}

/**
 * ¿Esta tecla dispara «Marcar revisado y siguiente»? Sólo una «r» sin Ctrl, Alt ni Meta (ni Shift: es una letra sola),
 * con el foco DENTRO de estas acciones —no en cualquier parte de la página— y fuera de un campo de texto: escribir una
 * observación no marca el registro. Es el patrón «activo sólo con el foco» de WCAG 2.2 2.1.4, y el atajo se puede apagar.
 */
export function isReviewShortcut(
  event: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey?: boolean; repeat?: boolean; target: EventTarget | null },
  context: ReviewShortcutContext,
): boolean {
  if (!context.enabled || !context.focusInside || context.layerOpen) return false
  if (event.key !== "r" && event.key !== "R") return false
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return false
  return !isEditableTarget(event.target)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true
  // Widgets que se escriben sin ser un input (el buscador de la jefatura, un editor de terceros): `role` de campo.
  const role = target.getAttribute("role")
  return role === "textbox" || role === "combobox" || role === "searchbox" || role === "spinbutton"
}

/**
 * Acciones del detalle (§10), todas según permiso. Van en `PageHeader.actions`
 * (regla 5 de AGENTS.md) y se leen por peso: UNA acción principal («Marcar
 * revisado», que en una lista sigue con el siguiente registro), «Observar» como
 * secundaria, «Exportar Excel» (el `ExportButton` de la plataforma), «Descargar PDF» como
 * acción aparte y «Anular» al final y en rojo suave. Los
 * permisos que llegan aquí sólo deciden qué botones se dibujan: el servidor
 * vuelve a pedirlos en cada acción.
 *
 * Marcar revisado es rutina: no pide confirmación. Los diálogos que quedan son
 * los de escribir algo (observar) o destruir algo (anular), con el verbo en el
 * botón; nunca `window.confirm`. La excepción es el atajo de teclado, que sí confirma
 * (UIUX-105): una «r» pulsada sin querer cerraba observaciones abiertas y pasaba al
 * siguiente registro sin vuelta atrás.
 */
export function RecordActions({ recordId, folio, status, review, canExport, canObserve, canReview, ownReviewNote = null, canVoid, canRequestVoid = false, workOrderReturn = null, correctHref, queue }: RecordActionsProps) {
  const router = useRouter()
  const barRef = React.useRef<HTMLDivElement | null>(null)
  const primaryRef = React.useRef<HTMLButtonElement | null>(null)
  const [observeOpen, setObserveOpen] = React.useState(false)
  const [voidOpen, setVoidOpen] = React.useState(false)
  const [requestVoidOpen, setRequestVoidOpen] = React.useState(false)
  const [afterVoidOpen, setAfterVoidOpen] = React.useState(false)
  const [shortcutAskOpen, setShortcutAskOpen] = React.useState(false)
  const [text, setText] = React.useState("")
  const observe = useOperation()
  const reviewOp = useOperation()
  const setReviewMessage = reviewOp.setMessage
  const voidOp = useOperation()
  const requestVoidOp = useOperation()
  const exporter = useXlsxExport(exportRecordAction, { recordId })
  // «Descargar PDF» va en «Más acciones» con «Exportar Excel»: cinco botones en la cabecera cortaban la miga a 1440 px.
  const pdf = usePdfDownload(`/api/mantencion/registros/${recordId}/pdf`)
  const active = status === "vigente"
  const label = folio ?? "el registro"
  // La tecla R sólo existe en la lista («Marcar revisado y siguiente»), y sólo mientras el botón se puede pulsar.
  const shortcutOn = queue !== null && active && canReview && review !== "revisado" && !reviewOp.pending
  // Y se puede apagar (UIUX-105): la preferencia queda en el navegador de quien revisa, no en el registro.
  const [shortcutEnabled, setShortcutEnabled] = useLocalStorageState(
    REVIEW_SHORTCUT_PREF_KEY,
    true,
    (stored) => stored !== "0",
    (next) => (next ? "1" : "0"),
  )
  const shortcutLive = shortcutOn && shortcutEnabled
  /** Cerrar «Observar» descarta lo escrito: lo que quedó a medias no pasa a otro registro ni a otra apertura (UI-REG-2). */
  function closeObserve() {
    setObserveOpen(false)
    setText("")
    observe.setMessage("")
  }
  /**
   * Marca el registro y, si se llegó desde una lista, sigue con el siguiente de esa lista. Desde el diálogo del atajo,
   * el diálogo sigue abierto hasta que el servidor responde: si falla, el motivo se lee ahí (`error`) y no en un aviso
   * que se va; si sale bien, se cierra.
   */
  function markReviewed(fromShortcut = false) {
    reviewOp.run(
      () => markRecordReviewedAction({ recordId }),
      (result) => {
        if (fromShortcut) setShortcutAskOpen(false)
        if (!queue) {
          toast.success(result.message ?? "Registro marcado como revisado.")
          return
        }
        if (queue.nextHref) {
          toast.success(result.message ?? "Registro marcado como revisado.")
          focusPrimaryAfter = recordId
          router.replace(queue.nextHref)
        } else {
          toast.success(`${result.message ?? "Registro marcado como revisado."} No quedan registros por revisar.`)
          router.push(queue.listHref)
        }
      },
      (result) => { if (!fromShortcut) toast.error(result.message ?? "No se pudo marcar el registro como revisado.") },
    )
  }
  // Abierto el siguiente registro (y con la acción ya terminada, porque el botón ocupado no recibe el foco), el foco va a
  // su «Marcar revisado y siguiente», o a la primera acción si ése ya no está: la R sigue a mano sin volver a tabular.
  React.useEffect(() => {
    if (focusPrimaryAfter === null || focusPrimaryAfter === recordId || reviewOp.pending) return
    focusPrimaryAfter = null
    const target = primaryRef.current ?? barRef.current?.querySelector<HTMLElement>("button:not([disabled])") ?? null
    target?.focus()
  }, [recordId, reviewOp.pending])
  // El atajo pide confirmación (UIUX-105): la tecla no ejecuta nada por sí sola, abre el diálogo que dice qué va a pasar
  // —incluidas las observaciones abiertas que quedarían cerradas— y sólo el botón del diálogo marca el registro.
  React.useEffect(() => {
    if (!shortcutLive) return
    function onKeyDown(event: KeyboardEvent) {
      const focusInside = barRef.current?.contains(document.activeElement) ?? false
      if (!isReviewShortcut(event, {
        layerOpen: document.querySelector(OPEN_LAYER_SELECTOR) !== null,
        focusInside,
        enabled: shortcutEnabled,
      })) return
      event.preventDefault()
      setReviewMessage("")
      setShortcutAskOpen(true)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [shortcutLive, shortcutEnabled, setReviewMessage])
  function sendObservation(event: React.FormEvent) {
    event.preventDefault()
    observe.run(
      () => observeRecordAction({ recordId, text }),
      // Sin este aviso el diálogo sólo desaparecía: con conexión lenta parecía que no se había enviado (UI-REG-3).
      (result) => {
        closeObserve()
        toast.success(result.message ?? "Observación enviada al mecánico.")
      },
    )
  }
  return (
    <div ref={barRef} className="flex flex-wrap items-center gap-2">
      {active && canReview && review !== "revisado" && (
        <Button
          ref={primaryRef}
          variant="primary"
          size="sm"
          loading={reviewOp.pending}
          onClick={() => markReviewed()}
          // El atajo sólo existe en la lista y con el foco aquí: el nombre accesible y el `title` lo dicen (UIUX-105).
          aria-keyshortcuts={shortcutLive ? "R" : undefined}
          title={shortcutLive ? "Marcar revisado y siguiente (tecla R, con el foco aquí)" : undefined}
        >
          <CheckCircle className="h-4 w-4 shrink-0" weight="bold" aria-hidden />
          {queue ? "Marcar revisado y siguiente" : "Marcar revisado"}
        </Button>
      )}
      {active && !canReview && ownReviewNote && review !== "revisado" && (
        <p className="text-xs text-[var(--color-text-muted)]">{ownReviewNote}</p>
      )}
      {active && canObserve && (
        <Button variant="secondary" size="sm" onClick={() => { observe.setMessage(""); setObserveOpen(true) }}>
          <ChatCircleText className="h-4 w-4 shrink-0" aria-hidden />
          Observar
        </Button>
      )}
      {(canExport || shortcutOn) && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm">
              Más acciones
              <CaretDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canExport && <DropdownMenuItem onSelect={() => exporter.run()}>Exportar Excel</DropdownMenuItem>}
            {canExport && (
              <DropdownMenuItem disabled={pdf.pending} onSelect={() => pdf.download()}>
                {pdf.pending ? "Generando PDF…" : "Descargar PDF"}
              </DropdownMenuItem>
            )}
            {canExport && shortcutOn && <DropdownMenuSeparator />}
            {/* UIUX-105: quien no puede con la tecla la apaga; la preferencia queda en su navegador. */}
            {shortcutOn && (
              <DropdownMenuItem onSelect={() => setShortcutEnabled(!shortcutEnabled)}>
                {shortcutEnabled ? "Desactivar la tecla R" : "Activar la tecla R"}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {active && canVoid && (
        <Button variant="ghost-danger" size="sm" onClick={() => { voidOp.setMessage(""); setVoidOpen(true) }}>
          Anular
        </Button>
      )}
      {active && !canVoid && canRequestVoid && (
        <Button variant="ghost" size="sm" onClick={() => { requestVoidOp.setMessage(""); setRequestVoidOpen(true) }}>
          Pedir anulación
        </Button>
      )}

      <Dialog open={observeOpen} onOpenChange={(next) => { if (observe.pending) return; if (next) setObserveOpen(true); else closeObserve() }}>
        <DialogContent>
          <form onSubmit={sendObservation}>
            <DialogHeader>
              <DialogTitle>Observar {label}</DialogTitle>
              <DialogDescription>
                El mecánico la verá en su inicio y podrá responderla. Queda con tu nombre.
              </DialogDescription>
            </DialogHeader>
            <Field label="¿Qué hay que revisar?" htmlFor="mant-observation-text" required helper={`Mínimo ${OBSERVATION_MIN_LENGTH} caracteres.`}>
              <Textarea
                id="mant-observation-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={4}
                maxLength={1000}
                placeholder="Por ejemplo: falta la lectura del horómetro en la foto del sticker."
                autoFocus
              />
            </Field>
            {observe.message && <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{observe.message}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={closeObserve} disabled={observe.pending}>Cancelar</Button>
              <Button type="submit" loading={observe.pending} disabled={text.trim().length < OBSERVATION_MIN_LENGTH}>Enviar observación</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MEC-COR-2: con la OT ya fuera de taller, la anulación se rechaza; aquí la OT vuelve a taller y el registro se anula en el mismo paso. */}
      <ConfirmDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        title={workOrderReturn ? `Anular ${label} y reabrir la OT` : `Anular ${label}`}
        description="Queda visible como anulado y deja de contar en lecturas, estado de equipos y el Panel. Si el registro descontó repuestos de la bodega, vuelven al stock. No se puede deshacer."
        variant="destructive"
        confirmLabel={workOrderReturn ? "Anular y reabrir la OT" : "Anular registro"}
        confirmDisabled={workOrderReturn !== null && !workOrderReturn.canReturn}
        reasonLabel="Motivo de la anulación"
        reasonPlaceholder="Por ejemplo: se registró en el equipo equivocado."
        loading={voidOp.pending}
        error={voidOp.message}
        onConfirm={(reason) => voidOp.run(
          () => (workOrderReturn ? voidRecordAndReopenWorkOrderAction({ recordId, reason }) : voidRecordAction({ recordId, reason })),
          () => { setVoidOpen(false); setAfterVoidOpen(true) },
        )}
      >
        {workOrderReturn ? (
          <p className="px-1 pb-2 text-sm text-[var(--color-text)]">
            {workOrderReturn.canReturn
              ? workOrderReturnText(workOrderReturn)
              : `La ${otLabel(workOrderReturn.folio)} ya salió de taller y tu cuenta no puede devolverla (reabrirla o rechazar la recepción o la conformidad, según su estado). Pídele a quien puede que la devuelva y anula el registro después.`}
          </p>
        ) : null}
      </ConfirmDialog>

      {/* AR-10: la supervisión no anula; deja el pedido con su motivo y la jefatura de la faena lo recibe como aviso. */}
      <ConfirmDialog
        open={requestVoidOpen}
        onOpenChange={setRequestVoidOpen}
        title={`Pedir la anulación de ${label}`}
        description="El registro no cambia: avisamos al administrador de contrato con tu motivo y decide si lo anula. Queda con tu nombre."
        confirmLabel="Enviar pedido"
        reasonLabel="¿Por qué debe anularse?"
        reasonPlaceholder="Por ejemplo: es un duplicado del registro anterior."
        loading={requestVoidOp.pending}
        error={requestVoidOp.message}
        onConfirm={(reason) => requestVoidOp.run(
          () => requestVoidRecordAction({ recordId, reason }),
          (result) => { setRequestVoidOpen(false); toast.success(result.message ?? "Pedido de anulación enviado.") },
        )}
      />

      {/* UIUX-105: la tecla R ya no marca nada sola. Abre este diálogo, que dice qué pasa y qué se cierra. */}
      <ConfirmDialog
        open={shortcutAskOpen}
        onOpenChange={setShortcutAskOpen}
        title={`Marcar ${label} como revisado`}
        description={queue?.nextHref
          ? "Pulsaste la tecla R. Se marca este registro como revisado y se sigue con el siguiente de la lista. Las observaciones abiertas quedan cerradas sin respuesta, y no hay forma de volver atrás."
          : "Pulsaste la tecla R. Se marca este registro como revisado. Las observaciones abiertas quedan cerradas sin respuesta, y no hay forma de volver atrás."}
        confirmLabel={queue?.nextHref ? "Marcar y seguir" : "Marcar revisado"}
        cancelLabel="Cancelar"
        loading={reviewOp.pending}
        error={reviewOp.message}
        // Al cerrar (Cancelar, Esc o tras un error) el foco vuelve al botón que tenía la R, no al `body`.
        returnFocusRef={primaryRef}
        onConfirm={() => markReviewed(true)}
      />

      <Dialog open={afterVoidOpen} onOpenChange={setAfterVoidOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registro anulado</DialogTitle>
            <DialogDescription>
              {label} ya no cuenta en el Panel. Si el trabajo se hizo bien pero se registró mal, crea el registro corregido; queda enlazado con este.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAfterVoidOpen(false)}>Cerrar</Button>
            {correctHref && (
              <Button asChild>
                <Link href={correctHref}>Crear registro corregido</Link>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
