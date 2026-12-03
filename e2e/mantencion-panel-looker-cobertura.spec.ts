import { expect, test, type Locator, type Page } from "@playwright/test"
import { expectPageTitle, login } from "./helpers"
import { PERIOD, QA, cleanupLooker, leftovers, seedLooker } from "./mantencion-panel-looker-seed"
import {
  EX, FLOW, LATE_PRIOR, MATRIX_DAYS, MACHINE_PRIOR, SEPTEMBER, accessIsOriginal, barOf, barsOf, chileDay, chipsOf, cleanupExtra, equipmentTable, extraLeftovers, filterBar,
  frameOf, funnelOf, machinePlanning, matrixOf, param, paramsOf, planningTable, rankLinkOf, ready, row, rx, seedExtra, tabTo, tabUrl, watchProblems, withSql, workTable,
} from "./mantencion-panel-looker-seed-extra"

/**
 * Cobertura que le faltaba al tablero Looker (2026-11-24; reescrita el 2026-11-27 para Planificación, Correctivo y Preventivo), todo con datos
 * QA propios y en el navegador: C. las listas de Equipo y Frecuencia se acotan a la unidad y una URL de la otra unidad se ignora;
 * D. el tope de 8 pautas de la matriz con diez pautas de UN equipo; E. el teclado en las barras de faena + mecánico, en una barra de
 * conductor y en la leyenda del gráfico combinado; F. los valores: el % de un mes es el promedio de los % de cada pauta, y el detalle
 * por horas de Planificación sigue la regla vigente; G. la fecha estimada, el filtro por fechas y los atajos «Próximos N días»
 * (las vencidas siguen dentro) con lecturas relativas a hoy. Los controles responden sólo al hidratar: se espera la marca de
 * `ready` antes de cada clic.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(180_000)

const ADMIN = "admin@e2e.chome.cl"
const dmy = (iso: string) => iso.split("-").reverse().join("-")
/** Miles como los pinta la pantalla (es-CL: «40.000», pero «1200»). */
const es = (value: number) => new Intl.NumberFormat("es-CL").format(value)
const freqName = (value: number, unit: string) => new RegExp(`^${rx(es(value)).source} ${unit === "km" ? "km" : "h"}\\b`)
const num = (text: string) => Number(text.replace(/[^\d,\-−]/g, "").replace("−", "-").replace(",", "."))
const chip = (page: Page, label: string) => chipsOf(page, label)
/** La faena A reúne a los equipos QA de las dos unidades: acota la base E2E a lo sembrado aquí. */
const urlA = (tab: string, extra: Record<string, string> = {}) => tabUrl(tab, { faena: QA.wsA.id, ...extra })

let machineIntervals: number[] = []
test.beforeAll(async () => {
  await withSql(async (sql) => {
    await cleanupExtra(sql)
    await seedLooker(sql)
    machineIntervals = await seedExtra(sql, { matrix: true, machine: true, flow: true, late: true })
  })
})
test.afterAll(async () => {
  await withSql(async (sql) => {
    await cleanupExtra(sql)
    await cleanupLooker(sql)
    expect(await leftovers(sql)).toBe(0)
    expect(await extraLeftovers(sql)).toBe(0)
    expect(await accessIsOriginal(sql)).toBe(true)
  })
})

let problems: string[] = []
test.beforeEach(async ({ page }) => {
  problems = watchProblems(page)
  await login(page, ADMIN)
})
test.afterEach(() => { expect(problems).toEqual([]) })

/** Abre el popover de un filtro de la barra y devuelve sus casillas (la primera es «Todos»/«Todas»). */
async function openFilter(page: Page, label: "Faena" | "Equipo" | "Frecuencia", inSheet = false): Promise<Locator> {
  // En Planificación «Frecuencia» no está en la barra sino en «Más filtros de planificación» (UI-PAN-10): se abre la hoja y,
  // dentro de ella, el popover de la frecuencia (dos diálogos: el de las casillas es el que las trae).
  if (inSheet) await page.getByRole("button", { name: /^Más filtros/ }).click()
  const trigger = (inSheet ? page.getByRole("dialog", { name: /^Más filtros/ }) : filterBar(page)).getByRole("button", { name: new RegExp(`^${label}:`) })
  await trigger.click()
  const popover = page.getByRole("dialog").filter({ has: page.getByRole("checkbox") })
  await expect(popover).toBeVisible()
  return popover.getByRole("checkbox")
}
/** Escape cierra el popover; con la hoja de «Más filtros» detrás, otro Escape la cierra. */
const closeFilter = async (page: Page, inSheet = false) => {
  await page.keyboard.press("Escape")
  if (inSheet) {
    await expect(page.getByRole("dialog").filter({ has: page.getByRole("checkbox") })).toHaveCount(0)
    await page.keyboard.press("Escape")
  }
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

test("las listas de Equipo y Frecuencia se acotan a la unidad de la barra, en cada pestaña", async ({ page }) => {
  // Lo que la base E2E tiene: equipos activos con ficha por unidad, y los intervalos de las pautas que esos equipos usan.
  // La unidad es la del equipo (`mant_equipment_profiles.unit`) y, si no la fija, la de su tipo: un camión de Cholguan mide en horas
  // aunque su tipo sea de odómetro (2026-11-25).
  const { equipment, frequencies } = await withSql(async (sql) => ({
    equipment: Object.fromEntries((await sql<Array<{ meter: string; n: number }>>`
      select coalesce(case p.unit when 'km' then 'odometer' when 'h' then 'hour_meter' end, t.default_meter_type) as meter, count(*)::int as n
        from mant_equipment_profiles p join fuel_vehicles v on v.id = p.vehicle_id
        join fuel_equipment_types t on t.id = v.equipment_type_id join worksites w on w.id = v.worksite_id
       where v.is_active group by 1`).map((item) => [item.meter, item.n])) as Record<string, number>,
    frequencies: await sql<Array<{ unit: string; value: number }>>`
      select distinct v.snapshot->>'unit' as unit, jsonb_array_elements_text(v.snapshot->'intervals')::int as value
        from mant_schedules s join mant_schedule_versions v on v.schedule_id = s.id and v.version = s.version
       where s.deleted_at is null and s.id in (
         select p.schedule_id from mant_equipment_profiles p join fuel_vehicles fv on fv.id = p.vehicle_id where fv.is_active and p.schedule_id is not null)`,
  }))
  const km = frequencies.filter((item) => item.unit === "km")
  const hours = frequencies.filter((item) => item.unit === "h")
  expect(equipment.odometer).toBeGreaterThan(3)
  expect(equipment.hour_meter).toBeGreaterThan(3)
  expect(km.length).toBeGreaterThan(0)
  expect(hours.length).toBeGreaterThan(0)

  const trucks = [QA.a1, QA.b1, EX.matrix]
  const machines = [QA.m1, EX.machine, FLOW.late, FLOW.ok]
  const cases: Array<{ tab: string; extra: Record<string, string>; codes: number; freq: Array<{ unit: string; value: number }>; present: Array<{ code: string }>; absent: Array<{ code: string }>; absentFreq: Array<{ unit: string; value: number }> }> = [
    { tab: "correctivo", extra: {}, codes: equipment.odometer!, freq: km, present: trucks, absent: machines, absentFreq: hours },
    { tab: "correctivo", extra: { unidad: "h" }, codes: equipment.hour_meter!, freq: hours, present: machines, absent: trucks, absentFreq: km },
    // Sin `unidad`, Planificación abre en la que tiene vencidas (horas, con las máquinas del flujo): los kilómetros se piden (R1, crítica 2026-12-01).
    { tab: "planificacion", extra: { unidad: "km" }, codes: equipment.odometer!, freq: km, present: trucks, absent: machines, absentFreq: hours },
    { tab: "planificacion", extra: { unidad: "h" }, codes: equipment.hour_meter!, freq: hours, present: machines, absent: trucks, absentFreq: km },
    { tab: "preventivo", extra: { unidad: "h" }, codes: equipment.hour_meter!, freq: hours, present: machines, absent: trucks, absentFreq: km },
  ]
  for (const item of cases) {
    await test.step(`${item.tab} ${item.extra["unidad"] ?? "km"}`, async () => {
      await page.goto(tabUrl(item.tab, item.extra))
      await ready(page, { cross: false })
      const codes = await openFilter(page, "Equipo")
      // Sólo los equipos de su unidad: la cuenta sale de la base (más «Todos») y cada equipo QA está donde corresponde.
      await expect(codes, "casillas de Equipo").toHaveCount(item.codes + 1)
      for (const vehicle of item.present) await expect(page.getByRole("checkbox", { name: rx(vehicle.code) })).toHaveCount(1)
      for (const vehicle of item.absent) await expect(page.getByRole("checkbox", { name: rx(vehicle.code) })).toHaveCount(0)
      await closeFilter(page)

      const inSheet = item.tab === "planificacion"
      const options = await openFilter(page, "Frecuencia", inSheet)
      await expect(options, "casillas de Frecuencia").toHaveCount(item.freq.length + 1)
      for (const { unit, value } of item.freq) await expect(page.getByRole("checkbox", { name: freqName(value, unit) })).toHaveCount(1)
      for (const { unit, value } of item.absentFreq) await expect(page.getByRole("checkbox", { name: freqName(value, unit) })).toHaveCount(0)
      await closeFilter(page, inSheet)
    })
  }
})

test("una URL con un equipo y una frecuencia de la otra unidad no produce chips ni error", async ({ page }) => {
  const cases: Array<{ tab: string; params: Record<string, string>; kept: string[] }> = [
    { tab: "correctivo", params: { equipo: QA.m1.id, frecuencia: "300" }, kept: [QA.otA1, QA.otB1] },
    { tab: "correctivo", params: { x_equipo: QA.m1.id }, kept: [QA.otA1, QA.otB1] },
    { tab: "correctivo", params: { unidad: "h", equipo: QA.a1.id, frecuencia: "40000" }, kept: [QA.otM1] },
  ]
  for (const item of cases) {
    await test.step(`${item.tab} ${new URLSearchParams(item.params).toString()}`, async () => {
      await page.goto(tabUrl(item.tab, item.params))
      await expectPageTitle(page, "Panel de mantención")
      await ready(page)
      // La pestaña se ve como si no se hubieran pedido: sin chips, sin «Borrar filtros» y con todo lo suyo.
      await expect(filterBar(page).getByRole("button", { name: /^Eliminar filtro/ })).toHaveCount(0)
      await expect(filterBar(page).getByRole("button", { name: "Borrar filtros" })).toHaveCount(0)
      await expect(filterBar(page).getByText("Filtros activos")).toHaveCount(0)
      await expect(filterBar(page).getByRole("button", { name: "Equipo: Todos" })).toBeVisible()
      await expect(filterBar(page).getByRole("button", { name: "Frecuencia: Todas" })).toBeVisible()
      for (const folio of item.kept) await expect(row(workTable(page), folio)).toBeVisible()
    })
  }
})

test("Planificación: la fecha estimada, el rango por fechas y los atajos «Próximos N días» dejan las vencidas dentro", async ({ page }) => {
  const filters = page.locator("[data-planning-date-filter]")
  // El grupo se llama «Próximos días, incluye las vencidas» (ya no hay un rótulo visible encima) y sus botones, «7 días», «30 días» y «90 días».
  const shortcuts = filters.getByRole("group", { name: "Próximos días, incluye las vencidas", exact: true })
  const shortcut = (days: number) => shortcuts.getByRole("button", { name: `${days} días`, exact: true })
  const rowOf = (plate: string) => row(planningTable(page, "h"), plate)
  const summary = page.locator("[data-planning-summary]")
  const stat = (name: string) => summary.getByRole("link", { name: new RegExp(`^${name}`) })

  await page.goto(urlA("planificacion", { unidad: "h" }))
  await ready(page)
  // Sin fecha filtrada: la máquina vencida, la próxima, las dos que están al día (la del flujo y la declarada atrasada, a 50 h de su hito) y la sin
  // pauta. Sus fechas salen de las lecturas de los últimos 30 días.
  for (const machine of [FLOW.late, FLOW.ok, EX.machine, EX.late, QA.m1]) await expect(rowOf(machine.plate)).toBeVisible()
  await expect(stat("Equipos controlados")).toContainText("5")
  await expect(stat("Vencidas")).toContainText("1")
  await expect(stat("Próximas")).toContainText("1")
  await expect(stat("Al día")).toContainText("2")
  await expect(stat("Sin próxima calculada")).toContainText("1")
  // Ya venció (faltan −100 h): la fecha estimada parte de la última lectura (hace 2 días) y retrocede 100 h ÷ 5,6 h/día = 18 días.
  await expect(rowOf(FLOW.late.plate)).toContainText(`desde ≈ ${dmy(chileDay(-20))}`)
  await expect(rowOf(FLOW.late.plate)).toContainText("≈ 5,6 h/día")
  await expect(rowOf(FLOW.late.plate)).toContainText("Vencida")
  // Sin lecturas recientes no hay estimación y la tabla dice por qué.
  // «Fecha estimada» es la última de las ocho columnas (crítica P2, 2026-12-01).
  await expect(rowOf(EX.machine.plate).getByRole("cell").nth(7)).toContainText("—")
  await expect(rowOf(EX.machine.plate).getByRole("cell").nth(7).locator("[title]").first()).toHaveAttribute("title", /Sin lecturas suficientes/)

  // «Próximos 30 días» fija sólo el término: la vencida (fecha pasada) sigue dentro; la que está al día (≈ 40 días) y las sin fecha, fuera.
  await shortcut(30).click()
  await expect.poll(() => param(page, "fecha_hasta")).toBe(chileDay(30))
  expect(param(page, "fecha_desde")).toBeNull()
  await expect(shortcut(30)).toHaveAttribute("aria-pressed", "true")
  await expect(shortcut(7)).toHaveAttribute("aria-pressed", "false")
  await expect(chip(page, "Próxima mantención")).toContainText(`hasta ${dmy(chileDay(30))}`)
  await expect(rowOf(FLOW.late.plate)).toBeVisible()
  await expect(rowOf(FLOW.ok.plate)).toHaveCount(0)
  await expect(rowOf(EX.machine.plate)).toHaveCount(0)
  await expect(rowOf(EX.late.plate)).toHaveCount(0)
  await expect(rowOf(QA.m1.plate)).toHaveCount(0)
  await expect(stat("Equipos controlados")).toContainText("1")
  await expect(stat("Vencidas")).toContainText("1")

  // El estado de la tira se combina con la fecha (y se quita con un segundo clic, dejando la fecha).
  await stat("Vencidas").click()
  await expect.poll(() => param(page, "estado")).toBe("vencida")
  await expect(rowOf(FLOW.late.plate)).toBeVisible()
  await stat("Vencidas").click()
  await expect.poll(() => param(page, "estado")).toBeNull()
  expect(param(page, "fecha_hasta")).toBe(chileDay(30))

  // 90 días trae también la que está al día; un segundo clic en el vigente quita el atajo.
  await shortcut(90).click()
  await expect.poll(() => param(page, "fecha_hasta")).toBe(chileDay(90))
  await expect(rowOf(FLOW.ok.plate)).toBeVisible()
  await expect(rowOf(FLOW.late.plate)).toBeVisible()
  await shortcut(90).click()
  await expect.poll(() => param(page, "fecha_hasta")).toBeNull()
  await expect(rowOf(QA.m1.plate)).toBeVisible()

  // El chip quita las dos fechas de una vez.
  await shortcut(7).click()
  await expect.poll(() => param(page, "fecha_hasta")).toBe(chileDay(7))
  await chip(page, "Próxima mantención").getByRole("button", { name: "Eliminar filtro Próxima mantención" }).click()
  await expect.poll(() => param(page, "fecha_hasta")).toBeNull()

  // La fecha de referencia («Filtrar por fecha de») y el rango viven en «Más filtros de planificación» (UI-PAN-10); los atajos, en la barra.
  // Elegir en la hoja y cerrarla con «Listo» antes de mirar la barra: abierta, la hoja la esconde a los lectores de pantalla.
  const inMoreFilters = async (action: (sheet: Locator) => Promise<void>) => {
    await page.getByRole("button", { name: /^Más filtros/ }).click()
    const sheet = page.getByRole("dialog", { name: "Más filtros de planificación" })
    await expect(sheet).toBeVisible()
    await action(sheet)
    await sheet.getByRole("button", { name: "Listo", exact: true }).click()
    await expect(sheet).toBeHidden()
  }

  // Filtrar por la ÚLTIMA mantención: el rango es de otra fecha, los atajos de «próximos días» no aplican y la vencida (hace 90 días) entra.
  await inMoreFilters((sheet) => sheet.getByRole("button", { name: "Última mantención", exact: true }).click())
  await expect.poll(() => param(page, "fecha")).toBe("ultima")
  await expect(shortcuts).toHaveCount(0)
  await page.goto(urlA("planificacion", { unidad: "h", fecha: "ultima", fecha_desde: chileDay(-100), fecha_hasta: chileDay(-60) }))
  await ready(page)
  await expect(rowOf(FLOW.late.plate)).toBeVisible()
  await expect(rowOf(FLOW.ok.plate)).toHaveCount(0)
  await expect(chip(page, "Última mantención")).toContainText(`${dmy(chileDay(-100))} al ${dmy(chileDay(-60))}`)
  await inMoreFilters((sheet) => sheet.getByRole("button", { name: "Próxima mantención (estimada)", exact: true }).click())
  await expect.poll(() => param(page, "fecha")).toBeNull()
  expect(param(page, "fecha_desde")).toBeNull()
  expect(param(page, "fecha_hasta")).toBeNull()
  await expect(shortcuts).toBeVisible()
})

test("Planificación: «Faltantes» y «¿Se hizo a tiempo?» son filtros por equipo que no se filtran a sí mismos", async ({ page }) => {
  await page.goto(urlA("planificacion", { unidad: "h" }))
  await ready(page)
  const remaining = barsOf(page, "Avance hacia la próxima mantención por equipo")
  const timing = page.getByRole("group", { name: /^Diferencia entre cuando tocaba y cuando se hizo/ })
  const rowOf = (plate: string) => row(planningTable(page, "h"), plate)

  // «Faltantes»: lo vencido arriba, con la cifra escrita; el sin pauta (M1) no se dibuja. Son cuatro: la vencida, la de la regla vigente, la que
  // está al día del flujo y la declarada atrasada (X6, a 50 h de su hito).
  const buttons = remaining.getByRole("button")
  await expect(buttons.first()).toHaveAccessibleName(new RegExp(`^${FLOW.late.code}: pasada por 100 h`))
  await expect(buttons).toHaveCount(4)
  await expect(remaining.getByRole("button", { name: new RegExp(`^${QA.m1.code}`) })).toHaveCount(0)
  await expect(remaining.getByRole("button", { name: new RegExp(`^${EX.machine.code}: faltan 20 h`) })).toBeVisible()
  // «¿A tiempo?»: la vencida se hizo a tiempo (tocaba y se hizo a las 3.000 h); la máquina de la regla vigente, 20 h tarde.
  await expect(barOf(timing, FLOW.late.code)).toContainText("A tiempo")
  await expect(barOf(timing, EX.machine.code)).toContainText("20 h tarde")
  // Los dos gráficos hablan de los mismos equipos: «¿a tiempo?» trae las mismas filas que «Faltantes» y en el mismo orden (lo más vencido arriba).
  const rowCodes = (group: Locator) => group.getByRole("button").evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("aria-label") ?? "").split(":")[0]))
  expect(await rowCodes(timing)).toEqual(await rowCodes(remaining))

  const lateBar =remaining.getByRole("button", { name: new RegExp(`^${FLOW.late.code}`) })
  await lateBar.click()
  await expect.poll(() => param(page, "x_equipo")).toBe(FLOW.late.id)
  await expect(lateBar).toHaveAttribute("aria-pressed", "true")
  await expect(chip(page, "Patente")).toContainText(FLOW.late.plate)
  await expect(barOf(timing, FLOW.late.code)).toHaveAttribute("aria-pressed", "true")
  // Ninguno se filtra a sí mismo ni la tabla: siguen completos y sólo se resalta el elegido.
  await expect(buttons).toHaveCount(4)
  await expect(rowOf(FLOW.ok.plate)).toBeVisible()
  await expect(rowOf(FLOW.late.plate)).toHaveAttribute("data-selected", "true")
  await lateBar.click()
  await expect.poll(() => param(page, "x_equipo")).toBeNull()

  // El camino de la otra barra y de la fila entera.
  await barOf(timing, EX.machine.code).click()
  await expect.poll(() => param(page, "x_equipo")).toBe(EX.machine.id)
  await rowOf(EX.machine.plate).getByRole("cell").nth(1).click()
  await expect.poll(() => param(page, "x_equipo")).toBeNull()
})

test("Planificación: la patente lleva al historial de mantenciones del equipo y «atrás» vuelve al panel con sus filtros", async ({ page }) => {
  await page.goto(urlA("planificacion", { unidad: "h", estado: "vencida" }))
  await ready(page)
  const link = row(planningTable(page, "h"), FLOW.late.plate).getByRole("link", { name: new RegExp(FLOW.late.code) })
  await expect(link).toHaveAttribute("href", new RegExp(`/mantencion/registros/historicos\\?.*equipo=${FLOW.late.id}`))
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/historicos\\?.*equipo=${FLOW.late.id}`))
  await page.goBack()
  await expect(page).toHaveURL(/\/mantencion\/panel\?/)
  expect(paramsOf(page)).toMatchObject({ pestana: "planificacion", unidad: "h", estado: "vencida", faena: QA.wsA.id })
  await expect(row(planningTable(page, "h"), FLOW.late.plate)).toBeVisible()
})

test("la matriz muestra las 8 pautas más recientes de un equipo con diez, en orden, y ni una más", async ({ page }) => {
  await page.goto(tabUrl("preventivo", { equipo: EX.matrix.id }))
  await ready(page)
  const matrix = matrixOf(page)
  const newest = [...MATRIX_DAYS].reverse().slice(0, 8).map(dmy)
  const headers = await matrix.getByRole("columnheader").allInnerTexts()
  expect(headers[0]).toBe("Ítem")
  // Columnas de la más reciente (30-10) a la octava (09-10); las del 06-10 y 03-10 quedan fuera.
  expect(headers.slice(1).map((text) => /\d{2}-\d{2}-\d{4}/.exec(text)?.[0])).toEqual(newest)
  // El encabezado de cada pauta nombra al equipo por su código (la patente ya no va ahí; UI-TRV-2).
  for (const text of headers.slice(1)) expect(text).toContain(EX.matrix.code)
  // Con más pautas que columnas, el resumen dice cuántas se muestran de cuántas.
  await expect(page.getByText("Las últimas 8 de 10 pautas del período · 2 ítems", { exact: true })).toBeVisible()
  // El ítem propio de las dos pautas excluidas no aparece, ni como fila ni como celda; tampoco el aviso de «sin detalle».
  await expect(matrix.getByText(EX.oldItem)).toHaveCount(0)
  await expect(matrix.getByRole("img", { name: rx(EX.oldItem) })).toHaveCount(0)
  await expect(page.getByText(/no traen detalle por ítem/)).toHaveCount(0)
  // Las diez pautas existen y cuentan en el cumplimiento: la tabla por equipo dice 10; el tope es de la matriz, no de los datos.
  const cells = row(equipmentTable(page), EX.matrix.plate).getByRole("cell")
  await expect(cells.nth(3)).toHaveText("10")
  await expect(cells.nth(2)).toContainText("75%")
  // Las 8 columnas se pueden fijar: el embudo de la columna del 30-10 filtra y deja sólo su pauta en la tabla.
  await funnelOf(matrix, `Filtrar el panel por la pauta del ${newest[0]} de ${EX.matrix.code}`).click()
  await expect.poll(() => param(page, "x_check")).toBe(`h:qa-e2e-looker-check-x2-${MATRIX_DAYS.at(-1)}`)
  await expect(cells.nth(3)).toHaveText("1")
})

test("el % de un mes es el promedio de los % de cada pauta, no el cociente de los totales", async ({ page }) => {
  // Septiembre del equipo extra: una pauta 2 de 2 (100 %, con 5 «No aplica») y otra 1 de 5 (20 %). Promedio 60 %; cociente 3/7 = 43 %.
  await page.goto(tabUrl("preventivo", {}, SEPTEMBER))
  await ready(page)
  // El período es de un solo mes: el gráfico no dibuja una columna aislada, dice la cifra en una línea (R3, crítica 2026-12-01).
  const month = frameOf(page, "Cumplimiento por mes")
  await expect(month).toContainText("60%")
  await expect(month).toContainText("de cumplimiento en sept 2026 · 2 pautas")
  // Dos pautas son pocas (bajo la muestra mínima): la faena y el mecánico del equipo salen como «Pocas pautas», sin porcentaje.
  const worksite = frameOf(page, "Cumplimiento por faena y mecánico")
  await expect(worksite).toContainText("Pocas pautas")
  await expect(worksite).toContainText(`${QA.wsA.name} · ${EX.mechanicX} · 2 pautas`)
  const cells = row(equipmentTable(page), EX.matrix.plate).getByRole("cell")
  await expect(cells.nth(2)).toHaveText("60%")
  await expect(cells.nth(3)).toHaveText("2")
  await expect(page.getByText("43%")).toHaveCount(0)
  // Las dos pautas también son las dos columnas de la matriz.
  const dates = (await matrixOf(page).getByRole("columnheader").allInnerTexts()).slice(1).map((text) => /\d{2}-\d{2}-\d{4}/.exec(text)?.[0])
  expect(dates).toEqual(["22-09-2026", "08-09-2026"])
})

test("el detalle por equipo de horas muestra tocaba, se hizo, actual, próxima y faltan de la máquina según la regla vigente", async ({ page }) => {
  const expected = machinePlanning(machineIntervals)
  // La regla (schedule.ts / status.ts): punto = máx(base, redondeo(4.520 / 300) × 300) = 4.500; próxima = punto + base = 4.800; con 4.780 faltan 20.
  expect(machineIntervals.join(",")).toBe("300,600,900,1200")
  expect(expected).toMatchObject({ programmed: 4500, real: 4520, current: 4780, next: 4800, delta: -20, remaining: 20 })

  await page.goto(urlA("planificacion", { unidad: "h", equipo: EX.machine.id }))
  await ready(page)
  const table = planningTable(page, "h")
  const headers = (await table.getByRole("columnheader").allInnerTexts()).map((text) => text.trim())
  // Ocho columnas (crítica P2, 2026-12-01): «Estado» junto al equipo y tocaba/se hizo dentro de «¿A tiempo?».
  expect(headers).toEqual([
    "Equipo", "Estado", "Última mantención", "¿La última fue a tiempo?", "Lectura actual (h)", "Próxima a los (h)", "Faltan (h)", "Fecha estimada",
  ])
  const machine = row(table, EX.machine.plate)
  await expect(machine).toHaveCount(1)
  const cells = (await machine.getByRole("cell").allInnerTexts()).map((text) => text.trim())
  expect(cells).toHaveLength(headers.length)
  const at = (header: string) => cells[headers.indexOf(header)]!
  expect(at("Equipo")).toContain(EX.machine.plate)
  expect(at("Equipo")).toContain(EX.machine.code)
  expect(at("Equipo")).toContain(QA.wsA.name)
  expect(at("Última mantención")).toContain(MACHINE_PRIOR.date.split("-").reverse().join("-"))
  expect(at("Última mantención")).toContain("Declarada")
  expect(at("Última mantención")).toContain(`Cada ${MACHINE_PRIOR.interval} h`)
  // «¿A tiempo?»: el veredicto y, debajo, «Tocaba A · se hizo B».
  const [verdict, when] = at("¿La última fue a tiempo?").split("\n").map((line) => line.trim())
  expect(verdict).toBe("Última: 20 h tarde")
  const [tocaba, hecha] = when!.split("·")
  expect(num(tocaba!)).toBe(expected.programmed)
  expect(num(hecha!)).toBe(expected.real)
  expect(num(at("Lectura actual (h)"))).toBe(expected.current)
  expect(num(at("Próxima a los (h)"))).toBe(expected.next)
  expect(num(at("Faltan (h)"))).toBe(expected.remaining)
  expect(at("Estado")).toBe(expected.situation === "Por vencer" ? "Próxima" : expected.situation)
  // El detalle de cada cifra va en su `title`: tocaba/se hizo en «¿A tiempo?», lo que falta en «Faltan».
  await expect(machine.getByRole("cell").nth(headers.indexOf("¿La última fue a tiempo?"))).toHaveAttribute("title", "Tocaba a los 4.500 h y se hizo a los 4.520 h")
  await expect(machine.getByRole("cell").nth(headers.indexOf("Faltan (h)"))).toHaveAttribute("title", "faltan 20 h")
  // El gráfico de «¿a tiempo?» dice lo mismo que la tabla, y la tabla trae sólo la fila del equipo pedido.
  await expect(barOf(page.getByRole("group", { name: /^Diferencia entre cuando tocaba/ }), EX.machine.code)).toContainText("20 h tarde")
  await expect(table.getByRole("row")).toHaveCount(2)
})

test("una mantención atrasada más de medio intervalo sale TARDE y en rojo (antes salía «antes» en verde), medida contra el hito guardado", async ({ page }) => {
  // La declarada de QA-LK-X6: tocaba el 4.500 y se hizo a las 4.700 (200 h tarde; medio intervalo base son 150 h). El redondeo viejo la subía al 4.800.
  await page.goto(urlA("planificacion", { unidad: "h", equipo: EX.late.id }))
  await ready(page)
  const table = planningTable(page, "h")
  const headers = (await table.getByRole("columnheader").allInnerTexts()).map((text) => text.trim())
  const late = row(table, EX.late.plate)
  await expect(late).toHaveCount(1)
  const cells = (await late.getByRole("cell").allInnerTexts()).map((text) => text.trim())
  const at = (header: string) => cells[headers.indexOf(header)]!
  // «¿A tiempo?»: el veredicto y, debajo, «Tocaba A · se hizo B» (antes, dos columnas aparte).
  const [verdict, when] = at("¿La última fue a tiempo?").split("\n").map((line) => line.trim())
  expect(verdict).toBe("Última: 200 h tarde")
  const [tocaba, hecha] = when!.split("·")
  expect(num(tocaba!)).toBe(LATE_PRIOR.milestone)
  expect(num(hecha!)).toBe(LATE_PRIOR.reading)
  // La próxima es el hito siguiente al cubierto: 4.800, no el 5.100 que daba el redondeo.
  expect(num(at("Próxima a los (h)"))).toBe(4800)
  const timingCell = late.getByRole("cell").nth(headers.indexOf("¿La última fue a tiempo?"))
  await expect(timingCell).toHaveAttribute("title", "Tocaba a los 4.500 h y se hizo a los 4.700 h")
  // «Tarde» en rojo: el texto va dentro del tono de peligro, no el de «a tiempo».
  await expect(timingCell.getByText("200 h tarde").locator("xpath=ancestor-or-self::*[contains(@class, 'danger-ink')][1]")).toHaveCount(1)
  await expect(barOf(page.getByRole("group", { name: /^Diferencia entre cuando tocaba/ }), EX.late.code)).toContainText("200 h tarde")
})

test("el teclado opera las barras de faena + mecánico y la leyenda del gráfico combinado con Enter y Espacio, y el ranking de conductores (enlaces) con Enter", async ({ page }) => {
  /** Enter fija y Enter quita; Espacio fija y Espacio quita. `aria-pressed`, la URL y el foco acompañan cada paso. */
  async function operate(control: Locator, keys: string[]) {
    for (const key of ["Enter", "Space"]) {
      await expect(control).toHaveAttribute("aria-pressed", "false")
      await page.keyboard.press(key)
      for (const name of keys) await expect.poll(() => param(page, name), `${key} fija ${name}`).not.toBeNull()
      await expect(control).toHaveAttribute("aria-pressed", "true")
      await expect(control).toBeFocused()
      await page.keyboard.press(key)
      for (const name of keys) await expect.poll(() => param(page, name), `${key} quita ${name}`).toBeNull()
      await expect(control).toHaveAttribute("aria-pressed", "false")
    }
  }

  await page.goto(tabUrl("preventivo"))
  await ready(page)
  await test.step("barra de faena + mecánico", async () => {
    const bar = barOf(barsOf(page, "Cumplimiento por faena y mecánico"), `${QA.wsB.name} · ${QA.mechanicB}`)
    // El h2 «¿Se cumplen las pautas?» es sólo para lectores de pantalla (1 px, no se puede pulsar): se parte del título visible del primer gráfico.
    await tabTo(page, page.getByRole("heading", { name: "Cumplimiento por mes", exact: true }), bar)
    await operate(bar, ["x_faena", "x_mecanico"])
    // Lo que fija es la dupla: la faena B y su mecánico (no un valor cualquiera).
    await page.keyboard.press("Enter")
    await expect.poll(() => param(page, "x_faena")).toBe(QA.wsB.id)
    expect(param(page, "x_mecanico")).toBe(QA.mechanicB)
    await expect(chip(page, "Mecánico").filter({ hasText: QA.mechanicB })).toBeVisible()
    await page.keyboard.press("Enter")
    await expect.poll(() => param(page, "x_faena")).toBeNull()
  })

  await page.goto(tabUrl("correctivo"))
  await ready(page)
  // El ranking de conductores filtra y enlaza (UI-PAN-42): cada fila es un ENLACE, que se activa con Enter (no con Espacio) y
  // cuyo elegido lleva `aria-current="true"` en vez de `aria-pressed`. Enter fija el filtro; Enter de nuevo lo quita.
  await test.step("barra de conductor (enlace)", async () => {
    const driver = rankLinkOf(barsOf(page, "Horas trabajadas por conductor"), QA.driverA.name)
    // Ídem: el h2 «¿Dónde se concentra el trabajo?» es sr-only; se parte del título visible del primer gráfico de la sección.
    await tabTo(page, page.getByRole("heading", { name: "Horas y registros por equipo", exact: true }), driver)
    await expect(driver).not.toHaveAttribute("aria-current", /./)
    await page.keyboard.press("Enter")
    await expect.poll(() => param(page, "x_conductor"), "Enter fija x_conductor").toBe(QA.driverA.name)
    await expect(driver).toHaveAttribute("aria-current", "true")
    await expect(chip(page, "Conductor").filter({ hasText: QA.driverA.name })).toBeVisible()
    // La navegación es un `replace` sin mover el scroll: el foco tiene que seguir en el enlace.
    await expect(driver).toBeFocused()
    await page.keyboard.press("Enter")
    await expect.poll(() => param(page, "x_conductor"), "Enter quita x_conductor").toBeNull()
    await expect(driver).not.toHaveAttribute("aria-current", /./)
    await expect(chip(page, "Conductor")).toHaveCount(0)
    await expect(driver).toBeFocused()
  })

  // La leyenda del gráfico combinado SÍ es interactiva: son botones con `aria-pressed` (un clic o Enter/Espacio fijan `x_equipo`).
  await test.step("leyenda del gráfico combinado", async () => {
    // La leyenda nombra cada equipo por su código (no por la patente; UI-TRV-2).
    const legend = page.getByRole("button", { name: QA.b1.code, exact: true })
    await tabTo(page, page.getByRole("heading", { name: "Horas y registros por equipo", exact: true }), legend)
    await operate(legend, ["x_equipo"])
    await page.keyboard.press("Space")
    await expect.poll(() => param(page, "x_equipo")).toBe(QA.b1.id)
    await expect(chip(page, "Patente").filter({ hasText: QA.b1.plate })).toBeVisible()
    await page.keyboard.press("Space")
    await expect.poll(() => param(page, "x_equipo")).toBeNull()
  })
  expect(param(page, "desde")).toBe(new URLSearchParams(PERIOD).get("desde"))
})
