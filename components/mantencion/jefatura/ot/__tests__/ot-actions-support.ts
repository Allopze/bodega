import { fireEvent, screen } from "@testing-library/react"
import { vi } from "vitest"
import type { OtActions } from "../ot-actions"
import { otDetail } from "./ot-fixtures"

type Props = React.ComponentProps<typeof OtActions>

/**
 * Talleres propios de prueba (2026-12-17): uno en la faena de la OT (ws-1, Biodiversa), uno en otra (ws-2, Santa Fe) y uno suelto.
 * La faena de ejecución por defecto es la de la OT (`request.worksiteId` = ws-1): su taller propio parte elegido.
 */
const OWN_WORKSHOPS: NonNullable<Props["entryCatalogs"]>["ownWorkshops"] = [
  { id: "own-bio", name: "Taller Biodiversa", worksiteId: "ws-1", worksiteName: "Biodiversa" },
  { id: "own-sfe", name: "Taller Santa Fe", worksiteId: "ws-2", worksiteName: "Santa Fe" },
  { id: "own-loose", name: "Taller suelto", worksiteId: null, worksiteName: null },
]

function props(overrides: Partial<Props> = {}): Props {
  const detail = otDetail()
  return {
    workOrderId: detail.id, folio: detail.folio, version: 4, status: "en_ejecucion", allowedTransitions: [], canEditExecution: false, unit: "km",
    entry: detail.entry, estimatedDeliveryDate: "2026-11-05", items: detail.items, assignedToUserId: "u-mec",
    mechanics: [{ id: "u-mec", name: "Javier Roa", worksiteNames: ["Biodiversa"] }, { id: "u-2", name: "Marta Lillo", worksiteNames: ["Santa Fe", "Mininco"] }],
    entryCatalogs: { workshops: [{ id: "w-1", name: "Taller Los Aromos" }], ownWorkshops: OWN_WORKSHOPS, drivers: [] }, actorName: "Ana Pérez", pdfHref: "/api/mantencion/ot/ot-1/pdf",
    canDownloadPdf: true,
    repair: true, maintenance: false, needsLinkedRecord: false, recordForm: null, actorUserId: "u-mec",
    canEditRequest: false, canReclassify: false, executionWorksites: [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Santa Fe" }], actionTypeRequired: false,
    request: {
      equipmentLabel: "KA-135 · RBYD-98", worksiteId: "ws-1", worksiteName: "Biodiversa", repair: true, maintenance: false, requestDate: "2026-10-30",
      requesterName: "Ana Pérez", repairDescription: "Pierde aceite por el cárter", observations: "Equipo crítico", actionType: "correctiva",
      specialties: ["mecanica"], executionWorksiteId: null, affectedSystems: [], canKeepWorking: null,
      equipment: { code: "KA-135", drawingKey: null, tracked: false },
      annexItems: ["Cambiar pastillas de freno"], maintenanceItems: [],
      laborHours: null, workPerformed: null, hasExit: false,
    },
    ...overrides,
  }
}

/** Un equipo en horas con la última lectura firmada en 7.501 h (el caso de OT-STF-0024 de la auditoría). */
const HOURS_READINGS = { readings: [{ value: 7501, date: "2026-11-10", source: "MC-STF-0003" }], initial: null }

// UI-TRV-16: a la vista sólo la acción de la etapa y, desde SIM-OT-3, su salida contraria «Rechazar»; lo demás (marcar, reabrir…) va en «Más acciones».
// SIM-OT-13: «Revisar trabajos realizados» (la tarea frecuente del taller) va a la vista; y un menú con un solo ítem no existe: ese ítem sale como
// botón secundario con su rótulo, así que los nombres del menú también pueden aparecer aquí cuando es el único. «Solicitud de compra» ya no está en
// el menú (SIM-OT-4): vive en la tarjeta «Repuestos».
const MENU = [
  "Reasignar", "Desasignar", "Editar orden", "Corregir tipo de acción", "Cambiar entrega estimada", "Corregir ingreso",
  "Registrar otra correctiva", "Registrar otra preventiva", "Reabrir", "Anular",
]
/** Lo que puede aparecer DENTRO de «Más acciones», en su orden: el PDF va ahí sólo en taller (la cabecera ya va llena). */
const MENU_ITEMS = [...MENU.slice(0, -2), "Descargar PDF", ...MENU.slice(-2)]
const BUTTONS = ["Registrar ingreso", "Registrar trabajo", "Registrar salida", "Recibir equipo", "Dar conformidad", "Rechazar", "Asignar", "Revisar trabajos realizados", ...MENU]

function visibleButtons() {
  return BUTTONS.filter((name) => screen.queryByRole("button", { name: new RegExp(`^${name}$`) }))
}

/** Abre «Más acciones» (Radix abre con pointerdown) y devuelve sus ítems, en orden; `[]` si el menú no se dibuja. */
function openMenu() {
  const trigger = screen.queryByRole("button", { name: /^Más acciones/ })
  if (!trigger) return []
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  return MENU_ITEMS.filter((name) => screen.queryByRole("menuitem", { name: new RegExp(`^${name}$`) }))
}

/** Elige una acción que no es el botón de la etapa (UI-TRV-16): en «Más acciones» o, si va como botón (único ítem, SIM-OT-13), en su botón. */
function chooseFromMenu(name: string) {
  const direct = screen.queryByRole("button", { name: new RegExp(`^${name}$`) })
  if (direct) {
    fireEvent.click(direct)
    return
  }
  openMenu()
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${name}$`) }))
}

/** «Descargar PDF» es un botón que pide el archivo (`PdfDownloadButton`, UI-IMP-1), a la vista. */
const pdfLink = () => screen.queryByRole("button", { name: "Descargar PDF" })

/**
 * jsdom no anima: Radix quitaría el menú en el mismo instante en que se cierra. Esta simulación deja su salida pendiente
 * (como los 120–150 ms del navegador) y mantiene el menú montado escuchando los clics fuera.
 */
function slowMenuExit() {
  const realGetComputedStyle = window.getComputedStyle.bind(window)
  return vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element, pseudo?: string | null) => {
    const style = realGetComputedStyle(element, pseudo)
    if (element.getAttribute("role") !== "menu") return style
    Object.defineProperty(style, "animationName", {
      configurable: true,
      get: () => (element.getAttribute("data-state") === "closed" ? "menu-out" : "menu-in"),
    })
    return style
  })
}

/** El `data-state` del menú que está en el DOM (abierto, o cerrándose); `undefined` si ya no existe. */
const menuState = () => document.querySelector('[role="menu"]')?.getAttribute("data-state")

export { props, visibleButtons, openMenu, pdfLink, chooseFromMenu, HOURS_READINGS, OWN_WORKSHOPS, slowMenuExit, menuState }
export type { Props }
