import { describe, expect, it } from "vitest"
import { hidesShellSearch } from "./top-bar"

describe("buscador de la shell", () => {
  it("se oculta en el espacio de trabajo de una MIPER (dos tablas, buscadores propios)", () => {
    expect(hidesShellSearch("/prevencion/miper/riskmatrix-abc")).toBe(true)
  })
  it("se mantiene en la portada, el catálogo y la ficha de control", () => {
    expect(hidesShellSearch("/prevencion/miper")).toBe(false)
    expect(hidesShellSearch("/prevencion/miper/factores")).toBe(false)
    expect(hidesShellSearch("/prevencion/miper/controles/ctrl-1")).toBe(false)
  })
  it("TI: oculto donde la lista busca en servidor; visible en licencias y entregas", () => {
    for (const path of ["/ti", "/ti/reportes", "/ti/activos", "/ti/activos/a-1", "/ti/tickets", "/ti/tickets/t-1"]) {
      expect(hidesShellSearch(path), path).toBe(true)
    }
    for (const path of ["/ti/licencias", "/ti/asignaciones"]) {
      expect(hidesShellSearch(path), path).toBe(false)
    }
  })
  it("Entregas busca en servidor (BOD-01): sin input de la shell en la lista", () => {
    expect(hidesShellSearch("/entregas")).toBe(true)
  })
  it("Seguimiento de solicitudes trae su propio buscador por código: sin input de la shell", () => {
    expect(hidesShellSearch("/seguimiento")).toBe(true)
  })
  it("Inicio (TRV-04): sin lista que filtrar, la shell no ofrece input en ninguna vista", () => {
    expect(hidesShellSearch("/dashboard")).toBe(true)
  })
  it("Capacitación trae su propio buscador rotulado: sin input de la shell", () => {
    expect(hidesShellSearch("/prevencion/capacitacion")).toBe(true)
    // Las demás pantallas de Prevención conservan el de la shell.
    expect(hidesShellSearch("/prevencion/capa")).toBe(false)
  })
  it("Flota (F1): la lista y la ficha traen su búsqueda; Conductores, Monitoreo y Traslados usan la de la shell", () => {
    for (const path of ["/flota", "/flota/veh-1"]) expect(hidesShellSearch(path), path).toBe(true)
    // Las pestañas de la ficha única del vehículo tampoco tienen lista que la shell pueda filtrar.
    for (const path of ["/flota/veh-1/flota", "/flota/veh-1/mantencion", "/flota/veh-1/combustible"]) expect(hidesShellSearch(path), path).toBe(true)
    for (const path of ["/flota/conductores", "/flota/monitoreo", "/flota/traslados"]) expect(hidesShellSearch(path), path).toBe(false)
    // Turnos no usa la búsqueda de la shell: sus tablas filtran en servidor o no tienen colección que filtrar.
    expect(hidesShellSearch("/flota/turnos")).toBe(true)
  })
  it("Mantención: el resolvedor de folios no tiene lista que filtrar; las pantallas vecinas no cambian", () => {
    expect(hidesShellSearch("/mantencion/ir")).toBe(true)
    // Sólo esa ruta: no se esconde el filtro de otras pantallas que empiezan igual.
    for (const path of ["/mantencion/indicadores", "/mantencion/ir/otra-cosa", "/mantencion/irregular"]) {
      expect(hidesShellSearch(path), path).toBe(false)
    }
  })
  it("Mantención (UI-EQ-2): «Incorporar desde la flota» conserva el buscador de la shell; la ficha de un equipo no", () => {
    // Su tabla filtra con `useSafeShellHeader`: ocultar el buscador dejaba el filtro sin entrada.
    expect(hidesShellSearch("/mantencion/equipos/incorporar")).toBe(false)
    // Desde el 2026-12-01 la lista de Equipos y la de Pautas buscan en la página (`?q=`): la cabecera no repite el buscador.
    expect(hidesShellSearch("/mantencion/equipos")).toBe(true)
    expect(hidesShellSearch("/mantencion/pautas")).toBe(true)
    expect(hidesShellSearch("/mantencion/ayuda")).toBe(true)
    expect(hidesShellSearch("/mantencion/equipos/veh-1")).toBe(true)
  })
  it("Mantención (UI-REP-1): la ficha de un repuesto no tiene lista; el catálogo sí la conserva", () => {
    expect(hidesShellSearch("/mantencion/repuestos/rep-1")).toBe(true)
    expect(hidesShellSearch("/mantencion/repuestos")).toBe(false)
  })
  it("Acceso denegado (UI-TRV-18): la página no ofrece filtro sobre un contenido que no existe", () => {
    expect(hidesShellSearch("/forbidden")).toBe(true)
  })
  it("oculta la búsqueda de la shell en el detalle de una faena", () => {
    // El detalle agrupa contratos y equipos en tarjetas: no hay tabla que la shell pueda filtrar.
    expect(hidesShellSearch("/admin/faenas/ws-1")).toBe(true)
    // La lista de faenas conserva el input de la shell.
    expect(hidesShellSearch("/admin/faenas")).toBe(false)
  })
  // F127, F135 y F136: en el PDTP sólo tres páginas tienen una lista que lea este buscador. En las demás no hacía
  // nada y le quitaba el ancho al título. Si otra página estrena un `DataTable`, súmala a la excepción del patrón.
  it("PDTP: sólo lo ofrecen Acciones, Cobertura y el Centro de vinculaciones", () => {
    const programa = "/prevencion/pdtp/pdtp-2027-v1"
    for (const path of ["/prevencion/pdtp/acciones", "/prevencion/pdtp/cobertura", `${programa}/habilitacion`]) {
      expect(hidesShellSearch(path), path).toBe(false)
    }
    for (const path of [
      "/prevencion/pdtp", programa,
      ...["actividades", "aplicabilidad", "aprobaciones", "cierres", "obligaciones", "plantillas", "programas"].map((lista) => `/prevencion/pdtp/${lista}`),
      ...["cierres", "cierres/cierre-1", "ejecucion/ejec-1", "evaluacion-anual", "reporte"].map((sub) => `${programa}/${sub}`),
    ]) expect(hidesShellSearch(path), path).toBe(true)
  })
})
