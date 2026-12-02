// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// jsdom no implementa `scrollIntoView` (Radix) ni las URL de blobs (miniaturas).
Element.prototype.scrollIntoView = function scrollIntoView() {}
URL.createObjectURL = vi.fn(() => "blob:foto")
URL.revokeObjectURL = vi.fn()

const refresh = vi.fn()
const registerWorkOrderRecordAction = vi.fn()
const toastSuccess = vi.fn()
const capturePhoto = vi.fn()

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => ({ registerWorkOrderRecordAction }))
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@/lib/mantencion/client/photo-capture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/photo-capture")>()),
  capturePhoto: (...args: unknown[]) => capturePhoto(...args),
}))

const { OtRecordSheet } = await import("./ot-record-sheet")
const { otRecordForm } = await import("../__tests__/ot-fixtures")
const { availablePart } = await import("../../notas-pedido/notas-pedido-fixtures")

const SHA = "a".repeat(64)

function renderSheet(kind: "C" | "P" = "C", onClose = vi.fn(), availableParts?: React.ComponentProps<typeof OtRecordSheet>["availableParts"], form = otRecordForm()) {
  render(<OtRecordSheet kind={kind} workOrderId="ot-1" folio="OT-BIO-0001" userId="u-mec" userName="Javier Roa" form={form} availableParts={availableParts} onClose={onClose} />)
  return { sheet: within(screen.getByRole("dialog")), onClose }
}

const photo = (type = "image/jpeg") => new File(["foto"], "foto.jpg", { type })

async function fillCorrective(sheet: ReturnType<typeof within>) {
  fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
  fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
  expect(await sheet.findByText(/Paso 2 de 4 · Trabajo/)).toBeTruthy()

  fireEvent.click(within(sheet.getByRole("group", { name: "Agregar trabajo" })).getByRole("button", { name: /Mecánico/ }))
  fireEvent.click(sheet.getByRole("checkbox", { name: "No se usaron repuestos" }))
  fireEvent.click(sheet.getByRole("checkbox", { name: "No se cambió aceite" }))
  fireEvent.change(sheet.getByRole("textbox", { name: /Trabajo realizado/ }), { target: { value: "Cambio de manguera hidráulica" } })
  const drivers = sheet.getByRole("combobox", { name: /Conductores de las últimas 24 h/ })
  fireEvent.focus(drivers)
  fireEvent.change(drivers, { target: { value: "AEDO" } })
  fireEvent.mouseDown(await sheet.findByRole("option", { name: "AEDO POLANCO JOSE A." }))
  expect(sheet.getByRole("button", { name: "Quitar a AEDO POLANCO JOSE A." })).toBeTruthy()
  fireEvent.click(sheet.getByRole("button", { name: "Continuar a fotos" }))
  expect(await sheet.findByText(/Paso 3 de 4 · Fotos/)).toBeTruthy()
}

describe("OtRecordSheet: registrar la correctiva de la OT desde el PC", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    capturePhoto.mockResolvedValue({
      blob: new Blob(["timbrada"], { type: "image/jpeg" }), width: 640, height: 480, sha256: SHA,
      stampedAt: "2026-11-02T15:00:00.000Z", takenAtExif: null, exif: null,
    })
  })
  afterEach(cleanup)

  it("pasos «n de 4» sin el de equipo, errores por paso y el FormData que se envía", async () => {
    registerWorkOrderRecordAction.mockResolvedValue({ ok: true, message: "Registro MC-BIO-0008 guardado y enlazado a la OT.", data: { recordId: "r", folio: "MC-BIO-0008", duplicate: false, warnings: [] } })
    const { sheet, onClose } = renderSheet()
    expect(sheet.getByText("Paso 1 de 4 · Lectura y fecha")).toBeTruthy()
    // Mismo nombre que la OT y Equipos (UI-TRV-2): el código, y «Tipo · patente» debajo en su propio renglón.
    expect(sheet.getByText("KA-135")).toBeTruthy()
    expect(sheet.getByText(/RBYD-98/)).toBeTruthy()
    // Sin lectura no sigue.
    fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
    expect(await sheet.findByText("Ingresa la lectura del odómetro.")).toBeTruthy()
    expect(sheet.queryByRole("button", { name: "Volver" })).toBeNull()

    await fillCorrective(sheet)
    // Sin foto no se revisa.
    fireEvent.click(sheet.getByRole("button", { name: "Revisar registro" }))
    expect(await sheet.findByText("Falta al menos una foto.")).toBeTruthy()
    fireEvent.change(sheet.getByLabelText("Agregar foto del trabajo"), { target: { files: [photo()] } })
    expect(await sheet.findByRole("img", { name: "Foto 1 del trabajo" })).toBeTruthy()
    expect(capturePhoto).toHaveBeenCalledWith(expect.any(File), { code: "KA-135", plate: "RBYD-98" })
    fireEvent.click(sheet.getByRole("button", { name: "Revisar registro" }))
    expect(await sheet.findByText(/Paso 4 de 4 · Revisar y firmar/)).toBeTruthy()
    expect(sheet.getByText("Cambio de manguera hidráulica")).toBeTruthy()

    fireEvent.click(sheet.getByRole("button", { name: "Firmar y guardar" }))
    await waitFor(() => expect(registerWorkOrderRecordAction).toHaveBeenCalledTimes(1))
    const data = registerWorkOrderRecordAction.mock.calls[0]![0] as FormData
    const record = JSON.parse(String(data.get("record")))
    expect(record).toMatchObject({
      kind: "C", vehicleId: "veh-1", reading: 120_100, workOrderId: "ot-1", inWorkshop: false, workOrder: null,
      noOilChange: true, oilIds: [], driverIds: ["dr-1"], executor: { kind: "yo" },
      jobs: [{ workTypeId: "wt-mec", hours: 1, noParts: true, parts: [] }],
    })
    expect(record.photos).toHaveLength(1)
    const photoId = record.photos[0].id as string
    expect(record.photos[0].kind).toBe("correctiva")
    expect(data.get(`photo:${photoId}`)).toBeInstanceOf(File)
    expect(JSON.parse(String(data.get(`meta:${photoId}`)))).toMatchObject({ kind: "correctiva", sha256: SHA, width: 640, height: 480 })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("Registro MC-BIO-0008 guardado y enlazado a la OT.")
    expect(refresh).toHaveBeenCalled()
  })

  it("sólo acepta JPG o PNG, con un mensaje claro (HEIC no)", async () => {
    const { sheet } = renderSheet()
    await fillCorrective(sheet)
    fireEvent.change(sheet.getByLabelText("Agregar foto del trabajo"), { target: { files: [photo("image/heic")] } })
    expect((await sheet.findByRole("alert")).textContent).toMatch(/JPG o PNG/)
    expect(capturePhoto).not.toHaveBeenCalled()
  })

  it("un salto de lectura se confirma en la misma pantalla y sigue al paso siguiente", async () => {
    const { sheet } = renderSheet()
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "190000" } })
    fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
    expect(await sheet.findByText(/más que la última vez\. ¿Está bien\?/)).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Sí, está bien" }))
    expect(await sheet.findByText(/Paso 2 de 4 · Trabajo/)).toBeTruthy()
  })

  it("UI-APP-1: teclear la lectura dígito a dígito da «120.100», sin «Lectura inválida» al llegar al sexto dígito", () => {
    const { sheet } = renderSheet()
    const field = sheet.getByRole("textbox", { name: /Odómetro actual/ }) as HTMLInputElement
    for (const digit of ["1", "2", "0", "1", "0", "0"]) fireEvent.change(field, { target: { value: field.value + digit } })
    expect(field.value).toBe("120.100")
    expect(sheet.queryByText(/Lectura inválida/)).toBeNull()
  })

  it("un rechazo del servidor lleva al paso del campo con el mensaje a la vista", async () => {
    registerWorkOrderRecordAction.mockResolvedValue({ ok: false, message: "La lectura es menor que la del 01-10-2026.", fieldErrors: { reading: ["La lectura es menor que la del 01-10-2026."] } })
    const { sheet, onClose } = renderSheet()
    await fillCorrective(sheet)
    fireEvent.change(sheet.getByLabelText("Agregar foto del trabajo"), { target: { files: [photo()] } })
    await sheet.findByRole("img", { name: "Foto 1 del trabajo" })
    fireEvent.click(sheet.getByRole("button", { name: "Revisar registro" }))
    fireEvent.click(await sheet.findByRole("button", { name: "Firmar y guardar" }))
    expect(await sheet.findByText(/Paso 1 de 4 · Lectura y fecha/)).toBeTruthy()
    expect(sheet.getByText("La lectura es menor que la del 01-10-2026.")).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("cerrar con datos escritos pide confirmar; sin nada escrito cierra directo", async () => {
    const first = renderSheet()
    fireEvent.click(first.sheet.getByRole("button", { name: "Cerrar" }))
    expect(first.onClose).toHaveBeenCalledTimes(1)
    cleanup()

    const { sheet, onClose } = renderSheet()
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    fireEvent.click(sheet.getByRole("button", { name: "Cerrar" }))
    const confirm = within(await screen.findByRole("alertdialog").catch(() => screen.getAllByRole("dialog").at(-1)!))
    expect(confirm.getByText("¿Descartar el registro?")).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(confirm.getByRole("button", { name: "Descartar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe("OtRecordSheet: preventiva", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("dice qué pauta toca, pide marcar los ítems y exige filtros, sticker y notas", async () => {
    const { sheet } = renderSheet("P")
    // Los mismos nombres que en la app del mecánico: «Intervalo que toca», no «Pauta que corresponde».
    expect(sheet.getByText("Escribe la lectura para ver qué intervalo toca.")).toBeTruthy()
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    expect(sheet.getByText(/^Intervalo que toca · /)).toBeTruthy()
    expect(sheet.getByRole("button", { name: "Elegir otro intervalo" })).toBeTruthy()
    expect(sheet.queryByText(/Pauta que corresponde|otra pauta/)).toBeNull()
    // Sin mantención anterior (ancla): se confirma cuál toca, y la lectura sólo orienta.
    expect(sheet.getByText("Sin mantención anterior registrada: confirma cuál toca.")).toBeTruthy()
    expect(sheet.getByText(/correspondería la de 20\.000 km/)).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
    expect(await sheet.findByText(/Paso 2 de 4 · Pauta/)).toBeTruthy()
    // El detalle del punto va en segunda línea bajo su nombre (matrices de pautas, 2026-12).
    expect(sheet.getByText("Revisar el nivel con la varilla")).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Continuar a fotos" }))
    expect(await sheet.findByText("Falta 1 ítem por marcar.")).toBeTruthy()
    fireEvent.click(within(sheet.getByRole("group", { name: "Revisión aceite motor" })).getByRole("button", { name: "No realizado" }))
    fireEvent.click(sheet.getByRole("button", { name: "Continuar a fotos" }))
    expect(await sheet.findByText(/Falta el motivo/)).toBeTruthy()
    fireEvent.change(sheet.getByRole("textbox", { name: /¿Por qué no se realizó/ }), { target: { value: "Falta repuesto" } })
    fireEvent.click(sheet.getByRole("button", { name: "Continuar a fotos" }))
    expect(await sheet.findByText(/Paso 3 de 4 · Fotos/)).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Revisar registro" }))
    expect(await sheet.findByText("Falta la foto de los filtros usados.")).toBeTruthy()
    expect(sheet.getByText("Falta la foto del sticker de mantención.")).toBeTruthy()
    expect(sheet.getByLabelText("Cargar foto: filtros usados")).toBeTruthy()
    expect(sheet.getByLabelText("Cargar foto: sticker de mantención realizada")).toBeTruthy()
  })
})

describe("OtRecordSheet: elegir otro intervalo (sólo el ancla, sin mantención anterior)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("«Elegir otro intervalo» ofrece los de la pauta, y elegir uno distinto pide el motivo (mismos nombres que la app)", () => {
    const { sheet } = renderSheet("P")
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    fireEvent.click(sheet.getByRole("button", { name: "Elegir otro intervalo" }))
    const group = within(sheet.getByRole("group", { name: "Intervalo a usar" }))
    fireEvent.click(group.getByRole("button", { name: "10.000 km" }))
    expect(sheet.getByText(/correspondería la de 20\.000 km/)).toBeTruthy()
    expect(sheet.getByRole("textbox", { name: /¿Por qué usas otro intervalo\?/ })).toBeTruthy()
    expect(sheet.queryByText(/otra pauta|Elegida a mano/)).toBeNull()
  })
})

describe("OtRecordSheet: la pendiente se hace siempre (UI-PAN-6)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  /** Lo último cubierto fue el 100.000: toca el 110.000 (servicio de 10.000 km), y la lectura va en 120.100: atrasada. */
  const chained = (canAdjustMilestone: boolean) => {
    const base = otRecordForm({ canAdjustMilestone })
    return { ...base, equipment: { ...base.equipment, milestone: { covered: 100_000, unresolved: false }, lastPreventive: { reading: 100_200, date: "2026-09-12", intervalValue: 20_000, milestone: 100_000 } } }
  }

  it("sin permiso dice qué toca y qué tan atrasada va, y no ofrece otro intervalo ni el salto", () => {
    const { sheet } = renderSheet("P", vi.fn(), undefined, chained(false))
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    expect(sheet.getByText(/Toca la de 10\.000 km \(a los 110\.000 km\) · atrasada 10\.100 km/)).toBeTruthy()
    expect(sheet.getByText(/La anterior fue la de 20\.000 km, el 12-09-2026/)).toBeTruthy()
    expect(sheet.queryByRole("button", { name: "Elegir otro intervalo" })).toBeNull()
    expect(sheet.queryByRole("button", { name: /Hacer la de .* en su lugar/ })).toBeNull()
  })

  it("con permiso ofrece el salto: pide el motivo (10+ caracteres) y dice que cubre las dos", () => {
    const { sheet } = renderSheet("P", vi.fn(), undefined, chained(true))
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    fireEvent.click(sheet.getByRole("button", { name: /Hacer la de 20\.000 km \(a los 120\.000 km\) en su lugar \(cubre las dos\)/ }))
    expect(sheet.getByText(/Cubre la de 10\.000 km \(a los 110\.000 km\) y la de 20\.000 km \(a los 120\.000 km\) · decisión de jefatura/)).toBeTruthy()
    fireEvent.change(sheet.getByRole("textbox", { name: /¿Por qué se hace la que sigue\?/ }), { target: { value: "corto" } })
    fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
    expect(sheet.getByText(/mínimo 10 caracteres/)).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Volver a la que toca" }))
    expect(sheet.queryByRole("textbox", { name: /¿Por qué se hace la que sigue\?/ })).toBeNull()
  })

  it("con la cadena sin resolver no decide a favor de lo último firmado: avisa y no ofrece nada", () => {
    const base = otRecordForm({ canAdjustMilestone: true })
    const form = { ...base, equipment: { ...base.equipment, milestone: { covered: null, unresolved: true }, lastPreventive: { reading: 100_200, date: "2026-09-12", intervalValue: 20_000 } } }
    const { sheet } = renderSheet("P", vi.fn(), undefined, form)
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    expect(sheet.getByText("Falta confirmar la mantención anterior; jefatura la está revisando.")).toBeTruthy()
    expect(sheet.queryByRole("button", { name: /Hacer la de|Elegir otro intervalo/ })).toBeNull()
  })
})

describe("OtRecordSheet: repuestos reservados para la OT (chips «Disponibles para esta OT»)", () => {
  const AVAILABLE = [
    availablePart({ remaining: 2 }),
    availablePart({ allocationId: "al-2", productId: "p2", name: "Correa", partNumber: null, remaining: 1.5, wholeOnly: false }),
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    capturePhoto.mockResolvedValue({
      blob: new Blob(["timbrada"], { type: "image/jpeg" }), width: 640, height: 480, sha256: SHA,
      stampedAt: "2026-11-02T15:00:00.000Z", takenAtExif: null, exif: null,
    })
  })
  afterEach(cleanup)

  async function toWork(sheet: ReturnType<typeof within>) {
    fireEvent.change(sheet.getByRole("textbox", { name: /Odómetro actual/ }), { target: { value: "120100" } })
    fireEvent.click(sheet.getByRole("button", { name: "Continuar" }))
    expect(await sheet.findByText(/Paso 2 de 4 · Trabajo/)).toBeTruthy()
    fireEvent.click(within(sheet.getByRole("group", { name: "Agregar trabajo" })).getByRole("button", { name: /Mecánico/ }))
  }

  async function finish(sheet: ReturnType<typeof within>) {
    fireEvent.click(sheet.getByRole("checkbox", { name: "No se cambió aceite" }))
    fireEvent.change(sheet.getByRole("textbox", { name: /Trabajo realizado/ }), { target: { value: "Cambio de filtro y correa" } })
    const drivers = sheet.getByRole("combobox", { name: /Conductores de las últimas 24 h/ })
    fireEvent.focus(drivers)
    fireEvent.change(drivers, { target: { value: "AEDO" } })
    fireEvent.mouseDown(await sheet.findByRole("option", { name: "AEDO POLANCO JOSE A." }))
    fireEvent.click(sheet.getByRole("button", { name: "Continuar a fotos" }))
    expect(await sheet.findByText(/Paso 3 de 4 · Fotos/)).toBeTruthy()
    fireEvent.change(sheet.getByLabelText("Agregar foto del trabajo"), { target: { files: [photo()] } })
    await sheet.findByRole("img", { name: "Foto 1 del trabajo" })
    fireEvent.click(sheet.getByRole("button", { name: "Revisar registro" }))
    fireEvent.click(await sheet.findByRole("button", { name: "Firmar y guardar" }))
    await waitFor(() => expect(registerWorkOrderRecordAction).toHaveBeenCalledTimes(1))
    return JSON.parse(String((registerWorkOrderRecordAction.mock.calls[0]![0] as FormData).get("record")))
  }

  it("sin repuestos reservados no hay chips y el texto libre sigue como siempre", async () => {
    const { sheet } = renderSheet("C")
    await toWork(sheet)
    expect(sheet.queryByRole("group", { name: "Disponibles para esta OT" })).toBeNull()
    expect(sheet.getByRole("textbox", { name: /Repuesto 1 de Mecánico/ })).toBeTruthy()
    expect(sheet.getByRole("button", { name: "Agregar repuesto" })).toBeTruthy()
  })

  it("un clic agrega la línea con cantidad 1 y el nombre del repuesto; el tope es lo disponible", async () => {
    const { sheet } = renderSheet("C", vi.fn(), AVAILABLE)
    await toWork(sheet)
    const chips = within(sheet.getByRole("group", { name: "Disponibles para esta OT" }))
    expect(chips.getByRole("button", { name: "Filtro de aceite · 2 unidades disp." })).toBeTruthy()
    expect(chips.getByRole("button", { name: "Correa · 1,5 unidades disp." })).toBeTruthy()

    fireEvent.click(chips.getByRole("button", { name: "Filtro de aceite · 2 unidades disp." }))
    // La línea en blanco del trabajo se reemplaza: una sola línea, de la bodega, con el nombre fijo.
    expect((sheet.getByRole("textbox", { name: "Cantidad del repuesto 1 de Mecánico" }) as HTMLInputElement).value).toBe("1")
    const name = sheet.getByRole("textbox", { name: "Repuesto 1 de Mecánico" }) as HTMLInputElement
    expect(name.value).toBe("Filtro de aceite")
    expect(name.readOnly).toBe(true)
    expect(sheet.queryByRole("textbox", { name: "Repuesto 2 de Mecánico" })).toBeNull()
    expect(chips.getByRole("button", { name: "Filtro de aceite · 1 unidad disp." })).toBeTruthy()

    // Otro clic suma a la misma línea hasta agotar lo disponible; con 0 disponible el chip no se puede usar.
    fireEvent.click(chips.getByRole("button", { name: "Filtro de aceite · 1 unidad disp." }))
    expect((sheet.getByRole("textbox", { name: "Cantidad del repuesto 1 de Mecánico" }) as HTMLInputElement).value).toBe("2")
    expect((chips.getByRole("button", { name: "Filtro de aceite · 0 unidades disp." }) as HTMLButtonElement).disabled).toBe(true)

    // Escribir más de lo reservado lo deja en el tope; una unidad entera no admite decimales.
    const quantity = sheet.getByRole("textbox", { name: "Cantidad del repuesto 1 de Mecánico" }) as HTMLInputElement
    fireEvent.change(quantity, { target: { value: "5" } })
    expect(quantity.value).toBe("2")
    fireEvent.change(quantity, { target: { value: "1,5" } })
    expect(quantity.value).toBe("1")
  })

  it("el tope de un repuesto compartido entre líneas es lo reservado menos lo que ya tomaron las otras", async () => {
    const { sheet } = renderSheet("C", vi.fn(), AVAILABLE)
    await toWork(sheet)
    const chips = within(sheet.getByRole("group", { name: "Disponibles para esta OT" }))
    fireEvent.click(chips.getByRole("button", { name: "Correa · 1,5 unidades disp." }))
    // 1,5 reservados: la línea parte en 1 y el chip dice lo que queda.
    expect(chips.getByRole("button", { name: "Correa · 0,5 unidades disp." })).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Agregar repuesto" }))
    fireEvent.change(sheet.getByRole("textbox", { name: "Repuesto 2 de Mecánico" }), { target: { value: "Grasa" } })
    // El texto libre no consume reservas ni tiene tope.
    fireEvent.change(sheet.getByRole("textbox", { name: "Cantidad del repuesto 2 de Mecánico" }), { target: { value: "40" } })
    expect((sheet.getByRole("textbox", { name: "Cantidad del repuesto 2 de Mecánico" }) as HTMLInputElement).value).toBe("40")
  })

  it("el registro viaja con source, productId y allocationId de la línea de bodega y el texto libre sin ellos", async () => {
    registerWorkOrderRecordAction.mockResolvedValue({ ok: true, message: "Registro guardado.", data: { recordId: "r", folio: "MC-BIO-0008", duplicate: false, warnings: [] } })
    const { sheet } = renderSheet("C", vi.fn(), AVAILABLE)
    await toWork(sheet)
    const chips = within(sheet.getByRole("group", { name: "Disponibles para esta OT" }))
    fireEvent.click(chips.getByRole("button", { name: "Filtro de aceite · 2 unidades disp." }))
    fireEvent.click(chips.getByRole("button", { name: "Filtro de aceite · 1 unidad disp." }))
    fireEvent.click(sheet.getByRole("button", { name: "Agregar repuesto" }))
    fireEvent.change(sheet.getByRole("textbox", { name: "Repuesto 2 de Mecánico" }), { target: { value: "Grasa" } })

    const record = await finish(sheet)
    expect(record.jobs[0].noParts).toBe(false)
    expect(record.jobs[0].parts).toEqual([
      { quantity: 2, description: "Filtro de aceite", source: "stock", productId: "p1", allocationId: "al-1" },
      { quantity: 1, description: "Grasa" },
    ])
  })
})
