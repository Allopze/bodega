import { expect, test, type Page } from "@playwright/test"
import ExcelJS from "exceljs"
import { expectPageTitle, selectRadixById } from "./helpers"
import { chileDay, dayMonthYear, asJefe, trackConsole, withSql, fichaValue, planValue, idFromPath, fillEquipmentForm, importWorkbook } from "./mantencion-3-helpers"

/** «Más acciones» de la ficha: en «Más acciones» van «Editar plan», «Editar vehículo», «Propietario» y «Exportar Excel» (UI-FIC-7). La cabecera existe dos veces: se usa la visible. */
async function openFichaMore(page: Page) {
  await page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true }).click()
}

/** «Más filtros de equipos» de la lista (UI-EQ-3): «En taller» y «Mostrar dados de baja» viven ahí. */
async function openEquipmentMoreFilters(page: Page) {
  await page.getByRole("button", { name: /^Más filtros/ }).click()
}

/**
 * §16 E2E 6 · Jefatura de mantención: equipos (sigue en `mantencion-3b-pautas.spec.ts`).
 *
 * Con estado y en orden: corre después de la spec de jefatura (`mantencion-2-jefatura`)
 * y sólo depende de la carga inicial (120 equipos, las pautas «Camiones y tractos» y
 * «Maquinaria pesada») y de la cuenta `jefe.mant@e2e.chome.cl`. Todo lo que crea lleva
 * el prefijo `QA-` / `QA ` para reconocerlo, y al final deja los equipos de prueba
 * dados de baja.
 *
 * E2E 6 (equipos): alta con faena nueva escrita con otra tilde (se reutiliza la
 * existente), edición, importación con vista previa (filas válidas y con error) y baja.
 * E2E 7 (pautas): crear copiando otra, agregar un intervalo y un ítem, quitar con
 * «Deshacer», asignar equipos con el resumen de cambios, y comprobar que la app del
 * mecánico recibe la pauta nueva; por último eliminarla.
 *
 * Los locators siguen «Locators in this repository» de AGENTS.md: `getByRole`
 * (ignora los nodos ocultos de las vistas duplicadas) y `exact: true` cuando un
 * rótulo es prefijo de otro. Las versiones y los snapshots de las pautas se leen de la
 * base: la pantalla no muestra la versión en un nodo visible a todos los anchos.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(180_000)

const ids = { eq1: "", eq2: "", im1: "" }

test.describe("E2E 6 · Equipos", () => {
  test("la lista ordena por estado, filtra por la URL y pagina con «Mostrar 50 más»", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto("/mantencion/equipos")
    await expectPageTitle(page, "Equipos")
    // La carga inicial deja tres camiones de Biodiversa «Próximos» (39.900 km): encabezan la lista
    // (salvo que alguna spec anterior haya dejado equipos vencidos, que van antes).
    await expect(page.getByRole("row").nth(1)).toContainText(/Vencida|Próxima/)
    await expect(page.getByText(/^Mostrando 50 de \d+ equipos$/)).toBeVisible()
    await page.getByRole("button", { name: "Mostrar 50 más", exact: true }).click()
    await expect(page.getByText(/^Mostrando 100 de \d+ equipos$/)).toBeVisible()

    // Los encabezados ordenables anuncian su orden; el tercer clic vuelve al orden por estado.
    const faenaHeader = page.getByRole("columnheader", { name: /Faena/ })
    await page.getByRole("button", { name: /^Ordenar por Faena/ }).click()
    await expect(faenaHeader).toHaveAttribute("aria-sort", "ascending")
    await page.getByRole("button", { name: /^Ordenar por Faena/ }).click()
    await expect(faenaHeader).toHaveAttribute("aria-sort", "descending")
    await page.getByRole("button", { name: /^Ordenar por Faena/ }).click()
    await expect(faenaHeader).not.toHaveAttribute("aria-sort", /./)

    // El estado viaja en la URL (el panel enlaza así) y se lee en su selector de la barra: no se repite en un chip, pero sigue contando
    // como filtro activo y «Limpiar filtros» lo quita.
    await page.goto("/mantencion/equipos?estado=proxima")
    await expect(page.getByRole("combobox", { name: "Estado de mantención", exact: true })).toContainText("Próxima")
    await expect(page.getByRole("button", { name: "Eliminar filtro Estado de mantención", exact: true })).toHaveCount(0)
    await expect(page.getByRole("row").nth(1)).toContainText("Próxima")
    await page.getByRole("button", { name: "Limpiar filtros", exact: true }).click()
    await expect(page).not.toHaveURL(/estado=/)
    expect(errors).toEqual([])
  })

  test("agrega un equipo en una faena existente: el formulario ya no ofrece crear faenas (M12)", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto("/mantencion/equipos")
    // Un solo botón de alta que pregunta cómo: «Agregar equipos» → «Nuevo equipo».
    await page.getByRole("button", { name: "Agregar equipos", exact: true }).click()
    await page.getByRole("dialog", { name: "¿Cómo quieres agregar equipos?" }).getByRole("link", { name: /^Nuevo equipo/ }).click()
    await expectPageTitle(page, "Nuevo equipo")
    const worksitesBefore = await withSql(async (sql) => Number((await sql`select count(*) as n from worksites`)[0]?.n))
    // Sólo faenas que ya existen: la opción «Nueva faena…» se retiró para no reabrir el riesgo de duplicados.
    await page.locator("#eq-worksite").click()
    await expect(page.getByRole("option", { name: "Nueva faena…" })).toHaveCount(0)
    await page.keyboard.press("Escape")

    // La unidad se pregunta al dar de alta (2026-11-26): parte con la de su tipo y manda las pautas que se ofrecen.
    // QA-EQ1 sigue siendo un equipo por km de Cholguan —lo que las pautas de 3b asignan y cambian—: una camioneta, de odómetro.
    await fillEquipmentForm(page, {
      code: "qa-eq1", plate: "zzzb 71", type: /^Camioneta$/, brand: "Scania", model: "R450", year: "2021",
      worksite: "Cholguan", reading: "12.345",
    })
    await expect(page.locator("#eq-unit")).toContainText("Kilómetros")
    // Con horas, sólo se ofrecen pautas en horas; al volver a kilómetros, la pauta que se había elegido se suelta.
    await selectRadixById(page, "eq-unit", "Horas")
    await page.locator("#eq-schedule").click()
    await expect(page.getByRole("option", { name: /^Camiones y tractos/ })).toHaveCount(0)
    await page.getByRole("option", { name: /^Maquinaria pesada/ }).click()
    await selectRadixById(page, "eq-unit", "Kilómetros")
    await expect(page.locator("#eq-schedule")).toContainText("Sin pauta")
    await selectRadixById(page, "eq-schedule", /^Camiones y tractos/)
    await page.getByRole("button", { name: "Crear equipo", exact: true }).click()

    await expect(page).toHaveURL(/\/flota\/[^/?]+\/mantencion/)
    ids.eq1 = idFromPath(page)
    await expect(page.getByText(/Equipo QA-EQ1 creado/)).toBeVisible()
    await expectPageTitle(page, "QA-EQ1")
    // El código se normalizó y la patente quedó con guion; la faena es la elegida y no se creó ninguna.
    // La identidad va en la cabecera de la ficha; la tarjeta de Mantención dice lo suyo (paso 4b).
    await expect(page.getByRole("banner")).toContainText("ZZZB-71")
    // Desde 1fa0a6d7c (2026-12-16) la faena no va en el subtítulo de la cabecera: es un dato de la ficha, «Faena registrada».
    await expect(fichaValue(page, "Faena registrada")).toHaveText("Cholguan")
    await expect(fichaValue(page, "Pauta")).toHaveText("Camiones y tractos")
    expect(await withSql(async (sql) => Number((await sql`select count(*) as n from worksites`)[0]?.n))).toBe(worksitesBefore)
    // El historial dice que se creó, con fecha y autor en una línea.
    await expect(page.getByRole("heading", { name: "Cambios en la ficha" })).toBeVisible()
    await expect(page.getByText("Equipo creado", { exact: true })).toBeVisible()
    expect(errors).toEqual([])
  })

  test("agrega un equipo «Sin patente» en Biodiversa y sin pauta, y rechaza una patente repetida", async ({ page }) => {
    await asJefe(page)
    await page.goto("/mantencion/equipos/nuevo")
    // Repetir la patente de QA-EQ1 se rechaza con el equipo que ya la tiene.
    // El tipo no lleva la unidad en su rótulo: la unidad es un campo aparte, que parte con la del tipo (aquí, kilómetros).
    await fillEquipmentForm(page, { code: "QA-EQ2", plate: "ZZZB-71", type: /^Camión$/, brand: "Scania", model: "R450", year: "2020", worksite: "Biodiversa" })
    await page.getByRole("button", { name: "Crear equipo", exact: true }).click()
    await expect(page.getByText(/La patente ZZZB-71 ya está en el equipo QA-EQ1/)).toBeVisible()
    await expect(page).toHaveURL(/\/mantencion\/equipos\/nuevo/)

    await page.getByLabel("Sin patente", { exact: true }).check()
    await expect(page.getByRole("textbox", { name: "Patente", exact: true })).toBeDisabled()
    await page.getByRole("button", { name: "Crear equipo", exact: true }).click()
    await expect(page).toHaveURL(/\/flota\/[^/?]+\/mantencion/)
    ids.eq2 = idFromPath(page)
    // Código y patente coinciden: la cabecera nombra el código y dice que no tiene patente.
    await expectPageTitle(page, "QA-EQ2")
    await expect(page.getByRole("banner")).toContainText("Sin patente")
    await expect(fichaValue(page, "Pauta")).toHaveText("Sin pauta")
  })

  test("un camión se puede dar de alta en horas: la unidad elegida queda en el perfil y la pauta es de esa unidad", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto("/mantencion/equipos/nuevo")
    await fillEquipmentForm(page, { code: "QA-EQ3", plate: "ZZZD 73", type: /^Camión$/, brand: "Scania", model: "R500", year: "2022", worksite: "Cholguan" })
    // «Camión» es un tipo de odómetro: la unidad parte en kilómetros. Los camiones de producción miden en horas, así que se cambia.
    await expect(page.locator("#eq-unit")).toContainText("Kilómetros")
    await selectRadixById(page, "eq-unit", "Horas")
    await expect(page.getByText("El tipo se mide en kilómetros; este equipo se mide en horas.")).toBeVisible()
    await selectRadixById(page, "eq-schedule", /^Maquinaria pesada/)
    await page.getByRole("button", { name: "Crear equipo", exact: true }).click()

    await expect(page).toHaveURL(/\/flota\/[^/?]+\/mantencion/)
    const id = idFromPath(page)
    await expectPageTitle(page, "QA-EQ3")
    await expect(fichaValue(page, "Pauta")).toHaveText("Maquinaria pesada")
    // La unidad es del perfil de Mantención: el medidor de Combustible sigue siendo el del tipo (odómetro).
    const [row] = await withSql(async (sql) => sql`
      select p.unit, v.meter_type, s.name as schedule from mant_equipment_profiles p
      join fuel_vehicles v on v.id = p.vehicle_id left join mant_schedules s on s.id = p.schedule_id where p.vehicle_id = ${id}`)
    expect(row).toMatchObject({ unit: "h", meter_type: "odometer", schedule: "Maquinaria pesada" })
    expect(errors).toEqual([])
    // Equipo de prueba: se deja de baja para que no cuente en las specs que siguen (como los demás QA-).
    await withSql(async (sql) => {
      await sql`update fuel_vehicles set is_active = false where id = ${id}`
      await sql`update mant_equipment_profiles set retired_reason = 'Equipo de prueba E2E' where vehicle_id = ${id}`
    })
  })

  test("la identidad se edita en «Editar vehículo», con las reglas de Mantención, y el historial lo cuenta", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto(`/mantencion/equipos/${ids.eq1}`)
    // «Editar plan de mantención» ya no trae la identidad: sólo pauta, lectura inicial y baja (paso 4b).
    await openFichaMore(page)
    await page.getByRole("menuitem", { name: "Editar plan de mantención", exact: true }).click()
    const plan = page.getByRole("form", { name: "Editar plan de mantención" })
    await expect(plan.getByRole("combobox", { name: /^Pauta de mantención/ })).toBeVisible()
    await expect(plan.getByRole("textbox", { name: "Modelo", exact: true })).toHaveCount(0)
    await plan.getByRole("button", { name: "Cancelar", exact: true }).click()
    // El menú con el que se abrió el plan sigue en pantalla ~150 ms mientras se cierra (su capa sigue activa): un clic en
    // «Más acciones» en ese lapso lo abre y lo cierra al tiro. Se espera a que desaparezca antes de reabrirlo.
    await expect(page.getByRole("menu")).toHaveCount(0)

    await openFichaMore(page)
    await page.getByRole("menuitem", { name: "Editar vehículo", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "Editar vehículo" })
    await expect(sheet.getByText(/Está en Mantención/)).toBeVisible()
    // La marca es la de la lista de Mantención, no un texto libre.
    await expect(sheet.getByRole("combobox", { name: /^Marca/ })).toContainText("Scania")
    await sheet.getByRole("textbox", { name: "Modelo", exact: true }).fill("R500")
    // La faena ya no se edita aquí: sólo cambia por «Trasladar equipos» (2026-11-18).
    await expect(page.locator("#v-worksite")).toHaveCount(0)
    // Un equipo creado en Mantención no trae productos compatibles: el padrón los pide y lleva a su pestaña.
    await sheet.getByRole("button", { name: "Guardar cambios", exact: true }).click()
    await expect(sheet.getByRole("tab", { name: /^Combustible/ })).toHaveAttribute("aria-selected", "true")
    await sheet.getByLabel(/Diésel$/).check()
    await sheet.getByRole("button", { name: "Guardar cambios", exact: true }).click()

    await expect(page.getByText("Vehículo actualizado")).toBeVisible()
    await expect(sheet).toHaveCount(0)
    await expect(fichaValue(page, "Faena registrada")).toHaveText("Cholguan")
    await expect(page.getByText(/Editado en Vehículos · Modelo: R450 → R500/)).toBeVisible()
    await expect(page.getByText(/Faena: Cholguan → /)).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("la plantilla de importación es un Excel con la hoja Equipos y las listas vigentes", async ({ page }) => {
    await asJefe(page)
    await page.goto("/mantencion/equipos/importar")
    await expectPageTitle(page, "Importar equipos")
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Descargar plantilla (.xlsx)", exact: true }).click(),
    ])
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile((await file.path()) as string)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Equipos", "Listas", "Instrucciones"])
    expect(workbook.getWorksheet("Equipos")?.getRow(1).getCell(1).value).toBe("Código")
    expect(file.suggestedFilename()).toBe("plantilla-equipos-mantencion.xlsx")
  })

  test("importa con vista previa: filas válidas, con error y cambios sobre un equipo existente", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto("/mantencion/equipos/importar")
    const readingDate = chileDay(-5)
    const buffer = await importWorkbook([
      ["QA-IM1", "ZZZC-72", "Camión", "Scania", "P360", 2020, "Biodiversa", "Camiones y tractos", 40100, dayMonthYear(readingDate)], // nuevo, válido
      ["QA-IM2", "XXX-999", "Camión", "Marca inexistente", null, null, "Biodiversa", null, null, null], // dos errores
      ["QA-EQ1", null, null, null, "R600", null, null, null, null, null], // existente: sólo cambia el modelo
    ])
    await page.locator("#equipment-import-file").setInputFiles({
      name: "equipos-qa.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
    })

    await expect(page.getByRole("heading", { name: "3. Revisa y confirma" })).toBeVisible()
    await expect(page.getByText("1 equipo nuevo · 1 por actualizar · 1 fila con error")).toBeVisible()
    const preview = page.getByRole("region", { name: "Vista previa de la importación" })
    await expect(preview.getByRole("row").filter({ hasText: "QA-IM2" })).toContainText("Con error")
    await expect(preview.getByRole("row").filter({ hasText: "QA-IM2" })).toContainText(/patente válida/)
    // Una marca que no está en la lista ya no es error: se ofrece crearla con su casilla (plan 2, 2026-11-12).
    await expect(preview.getByRole("row").filter({ hasText: "QA-IM1" })).toContainText("Nuevo")
    await expect(preview.getByRole("row").filter({ hasText: "QA-EQ1" })).toContainText("Modelo: R500 → R600")
    // La vista previa no escribe nada.
    expect(await withSql(async (sql) => (await sql`select 1 from fuel_vehicles where code = 'QA-IM1'`).length)).toBe(0)

    await page.getByRole("button", { name: "Importar 2 equipos", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Importación lista" })).toBeVisible()
    await expect(page.getByText("1 equipo creado · 1 actualizado · 1 fila con error")).toBeVisible()

    const imported = await withSql(async (sql) => sql`
      select v.id, v.plate, v.model, p.initial_reading::float8 as initial_reading, p.initial_reading_date, p.schedule_id
      from fuel_vehicles v join mant_equipment_profiles p on p.vehicle_id = v.id where v.code = 'QA-IM1'`)
    expect(imported).toHaveLength(1)
    ids.im1 = imported[0]!.id as string
    expect(imported[0]).toMatchObject({ plate: "ZZZC-72", model: "P360", initial_reading: 40100, initial_reading_date: readingDate })
    expect(await withSql(async (sql) => (await sql`select 1 from fuel_vehicles where code = 'QA-IM2'`).length)).toBe(0)
    expect(await withSql(async (sql) => (await sql`select model from fuel_vehicles where code = 'QA-EQ1'`)[0]?.model)).toBe("R600")
    // Cada fila escrita quedó en el historial con la acción «import» y hay una auditoría de la importación.
    expect(await withSql(async (sql) => (await sql`select 1 from mant_equipment_history where vehicle_id = ${ids.im1} and action = 'import'`).length)).toBe(1)
    expect(await withSql(async (sql) => (await sql`select 1 from audit_log where entity_type = 'mant_equipment_import'`).length)).toBeGreaterThan(0)
    expect(errors).toEqual([])
  })

  test("la búsqueda de la barra superior encuentra el equipo importado", async ({ page }) => {
    await asJefe(page)
    await page.goto("/mantencion/equipos")
    await page.getByRole("searchbox", { name: "Buscar equipos por código, patente, marca o faena", exact: true }).fill("qa-im")
    await expect(page.getByRole("link", { name: "QA-IM1", exact: true })).toBeVisible()
    await expect(page.getByRole("link", { name: "QA-EQ1", exact: true })).toHaveCount(0)
  })

  test("da de baja un equipo con motivo y lo reactiva; las bajas no salen por defecto", async ({ page }) => {
    const errors = trackConsole(page)
    await asJefe(page)
    await page.goto(`/mantencion/equipos/${ids.im1}`)
    await openFichaMore(page)
    await page.getByRole("menuitem", { name: "Editar plan de mantención", exact: true }).click()
    await page.getByRole("radio", { name: "Dado de baja", exact: true }).check()
    // Dar de baja pide confirmar antes de enviar (UI-FIC-1): el diálogo repite el motivo escrito y la baja sólo sigue si se acepta.
    const confirmarBaja = () => page.getByRole("dialog", { name: "¿Dar de baja QA-IM1?" }).getByRole("button", { name: "Dar de baja", exact: true }).click()
    // Sin motivo no se da de baja: el formulario marca el campo y no abre la confirmación (el servidor valida igual).
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click()
    await expect(page.getByText(/Explica el motivo de la baja en al menos 10 caracteres/)).toBeVisible()
    await expect(page.getByRole("dialog", { name: "¿Dar de baja QA-IM1?" })).toHaveCount(0)
    await page.getByRole("textbox", { name: "Motivo de la baja", exact: true }).fill("Vendido a un tercero")
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "¿Dar de baja QA-IM1?" }).getByText("Vendido a un tercero")).toBeVisible()
    await confirmarBaja()
    await expect(page.getByText("Cambios guardados en QA-IM1.")).toBeVisible()
    await expect(planValue(page, "Estado")).toHaveText("Dado de baja · Vendido a un tercero")
    await expect(page.getByText(/Dado de baja: Vendido a un tercero/)).toBeVisible()

    await page.goto("/mantencion/equipos")
    await page.getByRole("searchbox", { name: "Buscar equipos por código, patente, marca o faena", exact: true }).fill("qa-im1")
    await expect(page.getByRole("link", { name: "QA-IM1", exact: true })).toHaveCount(0)
    await openEquipmentMoreFilters(page)
    await page.getByLabel("Mostrar dados de baja", { exact: true }).check()
    // La hoja de filtros tapa la lista mientras está abierta: se cierra antes de mirar las filas.
    await page.keyboard.press("Escape")
    await expect(page).toHaveURL(/bajas=1/)
    await expect(page.getByRole("row").filter({ hasText: "QA-IM1" })).toContainText("Dado de baja")

    // «En taller» tiene su casilla junto a «Mostrar dados de baja» (antes sólo llegaba desde la cifra del Panel) y viaja en la URL.
    await openEquipmentMoreFilters(page)
    await page.getByLabel("En taller", { exact: true }).check()
    await expect(page).toHaveURL(/taller=1/)
    await expect(page).toHaveURL(/bajas=1/)
    await page.getByLabel("En taller", { exact: true }).uncheck()
    await page.keyboard.press("Escape")
    await expect(page).not.toHaveURL(/taller=1/)

    // Reactivar lo devuelve a la lista normal.
    await page.goto(`/mantencion/equipos/${ids.im1}`)
    await openFichaMore(page)
    await page.getByRole("menuitem", { name: "Editar plan de mantención", exact: true }).click()
    await page.getByRole("radio", { name: "Activo", exact: true }).check()
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click()
    // Mientras el formulario sigue abierto «Estado» tampoco se ve: sin esperar el aviso, el toHaveCount(0) pasaba antes de que
    // el guardado terminara y la consulta leía el historial sin la reactivación (CI 569 y 571).
    await expect(page.getByText("Cambios guardados en QA-IM1.")).toBeVisible()
    // «Estado» de la ficha sólo se muestra dado de baja (SIM-FIC-3): reactivado, el campo desaparece.
    await expect(planValue(page, "Estado")).toHaveCount(0)
    await expect.poll(() => withSql(async (sql) => (await sql`select action from mant_equipment_history where vehicle_id = ${ids.im1} order by created_at desc, id desc limit 2`).map((row) => row.action))).toEqual(["reactivate", "retire"])
    expect(errors).toEqual([])
  })
})
