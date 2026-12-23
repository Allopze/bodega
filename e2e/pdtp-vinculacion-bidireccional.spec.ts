import { test, expect, type Page } from "@playwright/test"
import postgres from "postgres"
import { login, setPdtpResponsable } from "./helpers"

/**
 * E2E: vinculación bidireccional entre actividades del PDTP e instrumentos.
 *
 * Los dos órdenes del encargo, sobre el borrador anual del fixture
 * (`pdtp-draft-e2e`, 2027) y el catálogo de Capacitación:
 *
 *   1. Actividad primero: la prevencionista planifica «Capacitar conductores en
 *      manejo defensivo» sin curso; la actividad queda «Pendiente de
 *      vinculación». Después crea el curso en Capacitación y lo vincula desde la
 *      ficha del curso. El Centro de vinculaciones del programa lo muestra.
 *   2. Instrumento primero: el curso existe sin vínculos; al crear la actividad
 *      se elige «Vincular ahora» y el curso. La ficha del curso, recargada,
 *      muestra la actividad.
 *
 * Cada corrida usa nombres propios (`RUN`) para no chocar con datos de una
 * corrida anterior sobre la misma base. La cuenta de personas distintas
 * (18 de 20) la prueba `pdtp-training-coverage.test.ts`: un borrador no
 * acredita hechos, y sembrar veinte asistencias por pantalla no agrega nada.
 */

const RUN = Date.now().toString(36).toUpperCase()
const PROGRAM_ID = "pdtp-draft-e2e"
const EDITOR = `/prevencion/pdtp/${PROGRAM_ID}/editar`
const CENTRO = `/prevencion/pdtp/${PROGRAM_ID}/habilitacion?pestana=actividades`
const CURSOS = "/prevencion/capacitacion?vista=cursos"
const RESPONSIBLE_SLUG = "pdtp-resp-vinculacion-e2e"
const RESPONSIBLE_NAME = "Prevencionista E2E vinculación"

function openDb() {
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL es requerido")
  return postgres(databaseUrl, { max: 1 })
}

async function elegirEnSelect(page: Page, nombre: string | RegExp, opcion: string | RegExp) {
  await page.getByRole("combobox", { name: nombre }).click()
  await page.getByRole("option", { name: opcion }).click()
}

/** Abre «Agregar actividad» y contesta la parte común: actividad nueva que se comprueba con una capacitación. */
async function actividadNuevaDeCapacitacion(page: Page, input: { title: string; description: string; code?: string }) {
  await page.goto(`${EDITOR}?agregar=1`)
  const creador = page.getByRole("dialog", { name: "Agregar actividad" })
  await creador.getByRole("button", { name: "Escribir una nueva" }).click()
  // Los rótulos llevan la marca de obligatorio: se ubican por el id estable.
  await creador.locator("#pdtp-creator-title").fill(input.title)
  await creador.locator("#pdtp-creator-description").fill(input.description)
  await setPdtpResponsable(page, RESPONSIBLE_NAME)
  await elegirEnSelect(page, /¿Cómo sabremos que se cumplió\?/, "Con una capacitación")
  // La guía y el código son opcionales y van plegados.
  await creador.getByText("Ajustar detalles").click()
  await creador.locator("#pdtp-creator-guidance").fill("Curso teórico-práctico con evaluación al cierre.")
  if (input.code) await creador.locator("#pdtp-creator-code").fill(input.code)
  const acredita = creador.getByRole("region", { name: "¿Ya existe el curso?" })
  await expect(acredita).toBeVisible()
  return { creador, acredita }
}

/** Mide por cobertura de personas: quienes conducen, meta 90 %. */
async function medirConductoresAl90(page: Page) {
  const exige = page.getByRole("region", { name: "¿Qué se exige?" })
  await exige.getByRole("radio", { name: /Llegar a un % de personas/ }).click()
  await elegirEnSelect(page, /¿Qué personas\?/, "Personas con capacidades")
  await exige.getByRole("button", { name: "Conduce vehículos" }).click()
  await exige.locator("#creator-target").fill("90")
}

async function crearCurso(page: Page, nombre: string) {
  await page.goto(CURSOS)
  await page.getByRole("link", { name: "Nuevo curso" }).first().click()
  const dialogo = page.getByRole("dialog", { name: "Nuevo curso" })
  await expect(dialogo).toBeVisible()
  await dialogo.getByLabel("Nombre del curso").fill(nombre)
  await dialogo.getByRole("button", { name: "Crear curso" }).click()
  // Al crear se abre la ficha del curso, con su sección «Programa preventivo».
  const ficha = page.getByRole("dialog").filter({ hasText: "Programa preventivo" })
  await expect(ficha).toBeVisible({ timeout: 20_000 })
  return ficha
}

test.describe("PDTP — vinculación bidireccional con Capacitación", () => {
  // El fixture no trae catálogo de responsables y el servidor exige uno real:
  // el mismo arreglo que `pdtp-asignacion-nominal.spec.ts`.
  test.beforeAll(async () => {
    const sql = openDb()
    try {
      await sql`
        insert into pdtp_responsible_catalog (slug, display_name, role_name, kind, is_active)
        values (${RESPONSIBLE_SLUG}, ${RESPONSIBLE_NAME}, 'administrador', 'rbac_role', true)
        on conflict (slug) do nothing
      `
    } finally {
      await sql.end()
    }
  })

  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("actividad primero: queda pendiente y se vincula después desde el curso", async ({ page }) => {
    const titulo = `Capacitar conductores ${RUN}`
    // Sin código: el servidor lo genera desde el título.
    const { creador, acredita } = await actividadNuevaDeCapacitacion(page, {
      title: titulo,
      description: "Capacitar al 90 % de los conductores en manejo defensivo",
    })
    // Con un curso que elegir, «Todavía no, elijo después» viene marcado.
    await expect(acredita.getByRole("radio", { name: /Todavía no, elijo después/ })).toHaveAttribute("aria-checked", "true")
    await medirConductoresAl90(page)
    await creador.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(creador).toBeHidden({ timeout: 20_000 })

    // La actividad aparece en el editor con su aviso, sin bloquear nada.
    const filaEditor = page.getByRole("row").filter({ hasText: titulo })
    await expect(filaEditor).toBeVisible({ timeout: 20_000 })
    await expect(filaEditor.getByText("Pendiente de vinculación")).toBeVisible()

    // Semanas después: Capacitación crea el curso y lo vincula a la actividad.
    const curso = `Manejo defensivo ${RUN}`
    const ficha = await crearCurso(page, curso)
    await ficha.getByRole("button", { name: "Vincular actividad" }).click()
    const vincular = page.getByRole("dialog", { name: "Vincular actividad" })
    await expect(vincular).toBeVisible()
    await elegirEnSelect(page, "Año del programa", "2027")
    await vincular.getByLabel("Buscar actividad").fill(RUN)
    const opcion = vincular.getByRole("radio", { name: new RegExp(titulo) })
    await expect(opcion).toBeVisible({ timeout: 15_000 })
    // El radio es visualmente oculto (`sr-only`): la persona hace clic en su tarjeta.
    await vincular.locator("label").filter({ hasText: titulo }).click()
    await expect(opcion).toBeChecked()
    await vincular.getByRole("button", { name: "Vincular", exact: true }).click()
    await expect(vincular).not.toBeVisible({ timeout: 20_000 })
    await expect(ficha.getByText(titulo)).toBeVisible({ timeout: 15_000 })

    // Recargar la ficha del curso conserva el vínculo.
    await page.reload()
    await expect(page.getByRole("dialog").filter({ hasText: "Programa preventivo" }).getByText(titulo)).toBeVisible({ timeout: 20_000 })

    // La misma relación se ve desde el programa, en el Centro de vinculaciones.
    await page.goto(CENTRO)
    const filaCentro = page.getByRole("row").filter({ hasText: titulo })
    await expect(filaCentro).toBeVisible({ timeout: 20_000 })
    // El curso se nombra como enlace a su ficha (y además en el motivo del estado).
    await expect(filaCentro.getByRole("link", { name: new RegExp(curso) })).toBeVisible()
    await expect(filaCentro.getByText("Pendiente de vinculación")).toHaveCount(0)
  })

  test("instrumento primero: el curso existente se elige al crear la actividad", async ({ page }) => {
    const curso = `Uso de extintores ${RUN}`
    const ficha = await crearCurso(page, curso)
    await expect(ficha.getByText(/no está vinculad|Sin vincular|todavía no/i).first()).toBeVisible()
    await page.keyboard.press("Escape")

    const titulo = `Controlar extintores ${RUN}`
    const { creador, acredita } = await actividadNuevaDeCapacitacion(page, {
      code: `PDT-CAP-EXTINTORES-${RUN}`,
      title: titulo,
      description: "Capacitar a la dotación en el uso de extintores",
    })
    await creador.getByRole("radio", { name: /Se repite/ }).click()
    await acredita.getByRole("radio", { name: /Sí, elegir ahora/ }).click()
    await acredita.getByRole("button", { name: "Elegir curso" }).click()
    const selector = page.getByRole("dialog", { name: "Elegir curso" })
    await expect(selector).toBeVisible()
    await selector.getByLabel("Buscar curso").fill(RUN)
    await selector.getByRole("button", { name: new RegExp(curso) }).click()
    await expect(acredita.getByText(curso)).toBeVisible()
    await creador.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(creador).toBeHidden({ timeout: 20_000 })

    // Ya vinculada: la fila no pide nada (TB2: sólo se marca lo que se sale).
    const filaEditor = page.getByRole("row").filter({ hasText: titulo })
    await expect(filaEditor).toBeVisible({ timeout: 20_000 })
    await expect(filaEditor.getByText("Pendiente de vinculación")).toHaveCount(0)

    // Volver al instrumento: la ficha del curso, recargada, muestra la actividad.
    await page.goto(`${CURSOS}&q=${encodeURIComponent(RUN)}`)
    await page.getByRole("link", { name: curso }).first().click()
    const fichaRecargada = page.getByRole("dialog").filter({ hasText: "Programa preventivo" })
    await expect(fichaRecargada.getByText(titulo)).toBeVisible({ timeout: 20_000 })
    await page.reload()
    await expect(page.getByRole("dialog").filter({ hasText: "Programa preventivo" }).getByText(titulo)).toBeVisible({ timeout: 20_000 })
  })
})
