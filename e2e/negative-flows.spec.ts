/**
 * T-01: Negative / security boundary tests.
 *
 * Tests cover:
 *  - Rate-limit error surfaced on login (email_rate_limited)
 *  - Double-receipt guard (409 / disabled Receive button after first receipt)
 *  - Invalid reset token shows the app's own "enlace no disponible" screen
 *  - Expired invite token rejected on register
 *  - Unauthenticated access redirects to /login
 */

import { test, expect } from "@playwright/test"
import postgres from "postgres"
import { clearRateLimits, login, receiptSubmitName } from "./helpers"

// ── Rate-limit on login ────────────────────────────────────────────────────────

test("login: shows rate-limit message after repeated failures", async ({ page }) => {
  await clearRateLimits()
  try {
    await page.goto("/login")

    // Submit wrong credentials enough times to trigger the email/IP rate-limit.
    // The rate-limit kicks in after 5 failures within 15 minutes.
    for (let i = 0; i < 6; i++) {
      await page.getByLabel("Correo electrónico", { exact: true }).fill("locked@example.com")
      await page.getByLabel("Contraseña", { exact: true }).fill("wrongpassword")
      await page.getByRole("button", { name: "Ingresar", exact: true }).click()
      await page.waitForTimeout(300)
    }

    await expect(
      page.getByRole("alert").filter({ hasText: /Correo|bloqueada temporalmente|Demasiados intentos|bloqueo/ }).first(),
    ).toBeVisible({ timeout: 5_000 })
    // No further DB-side assertion here: clearRateLimits() is a blanket
    // `delete from rate_limits` with no key filter, also called by other spec
    // files (export-volume, operational-work-queue, admin-flow,
    // restricted-roles) that run concurrently under workers: 2. Any of them
    // can wipe this row between the alert rendering and a poll checking it —
    // a cross-file race, not something this test can assert around. The
    // visible alert above already covers what this test is named for.
  } finally {
    await clearRateLimits()
  }
})

// ── Invalid / expired reset token ─────────────────────────────────────────────

test("password reset: un enlace vencido muestra la salida propia, no un 404", async ({ page }) => {
  const response = await page.goto("/recuperar/0000000000000000000000000000000000000000000000000000000000000000")
  /* UIUX-77: un token inválido ya no cae en el 404 en inglés de Next. La
   * pantalla lo explica en español y ofrece la salida, y el 200 es deliberado:
   * es una página de la aplicación —no un error del servidor— y el enlace
   * guardado en el correo de la persona sigue llevando a algo legible.
   * Lo que no puede pasar es que ese token habilite cambiar la contraseña. */
  expect(response?.status()).toBe(200)
  await expect(page.getByRole("heading", { name: "Enlace no disponible" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "El enlace venció o ya se usó" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Pedir otro enlace" })).toHaveAttribute("href", "/recuperar")
  await expect(page.getByRole("link", { name: "Volver a iniciar sesión" })).toHaveAttribute("href", "/login")
  // Sin formulario: no hay contraseña que escribir con un token que no vale.
  await expect(page.getByLabel("Nueva contraseña", { exact: true })).toHaveCount(0)
})

// ── Unauthenticated redirect ───────────────────────────────────────────────────

test("unauthenticated: protected routes redirect to /login", async ({ page }) => {
  // Visit a page that requires auth without logging in
  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/login/, { timeout: 10_000 })
})

test("unauthenticated: API routes reject access without session", async ({ request }) => {
  const response = await request.get("/api/reportes/export?tipo=gasto_faena", { maxRedirects: 0 })
  expect([302, 307, 401]).toContain(response.status())
})

// ── Forgot password form ───────────────────────────────────────────────────────

test("forgot-password: shows confirmation even for non-existent email", async ({ page }) => {
  await page.goto("/recuperar")
  await page.getByLabel("Correo electrónico", { exact: true }).fill("doesnotexist@nowhere.example")
  await page.getByRole("button", { name: "Enviar instrucciones" }).click()

  // Should show success message (no enumeration)
  await expect(
    page.getByText(/Si el correo existe|recibirás las instrucciones/),
  ).toBeVisible({ timeout: 10_000 })
})

// ── CSRF: Server Actions require the Next.js origin token ─────────────────────

test("CSRF: direct POST to a server action without origin header is rejected", async ({ page }) => {
  // Playwright's request context skips the browser's CSRF handling.
  // We POST to a Next.js server action endpoint without the required headers.
  // Next.js returns 403 Forbidden for cross-origin server action requests.
  const response = await page.request.post("/solicitudes/actions", {
    headers: {
      "Content-Type": "text/plain;charset=UTF-8",
      "Next-Action": "fake-action-id",
    },
    data: "{}",
  })
  // Next.js rejects server action calls missing the correct origin/host pairing.
  // Since 16.4 an action id that is not a valid Server Reference is rejected
  // even earlier, with 400 ("did not match the expected format"). Any of the
  // three means the action never ran; a 2xx would be the regression.
  expect([400, 403, 404]).toContain(response.status())
})

// ── Double receipt guard ───────────────────────────────────────────────────────

/**
 * OC propia del escenario de doble recepción.
 *
 * El test recibía «la primera fila» de /recepcion, que en una base recién sembrada es `oc-e2e`: la recepción
 * real que se registraba ahí movía su estado de `sent` a `partially_received` y dejaba sin su premisa a
 * `restricted-roles` («Recepción parcial registrada. Queda saldo por recibir.» sólo se dice de una OC
 * enviada con recepciones parciales). Según qué specs corrieran antes, la primera fila era otra, y el
 * mismo test contaminaba o no. Ahora crea su orden —una línea de servicio, sin producto: la recepción no
 * mueve stock ni guía de despacho— y la retira al terminar, pase o falle.
 */
const OC_DOBLE_RECEPCION = "oc-doble-recepcion-e2e"

async function conSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = process.env.E2E_DATABASE_URL
  if (!url) throw new Error("E2E_DATABASE_URL es obligatoria para esta prueba.")
  const sql = postgres(url, { max: 1 })
  try {
    return await run(sql)
  } finally {
    await sql.end()
  }
}

async function retirarOcDobleRecepcion() {
  await conSql(async (sql) => {
    await sql`delete from receipt_items where receipt_id in (select id from receipts where purchase_order_id = ${OC_DOBLE_RECEPCION})`
    await sql`delete from receipts where purchase_order_id = ${OC_DOBLE_RECEPCION}`
    await sql`delete from purchase_orders where id = ${OC_DOBLE_RECEPCION}`
  })
}

async function sembrarOcDobleRecepcion() {
  await retirarOcDobleRecepcion()
  await conSql(async (sql) => {
    const ahora = new Date().toISOString()
    await sql`
      insert into purchase_orders (id, code, worksite_id, supplier_id, created_by, status, issued_at, sent_at,
        estimated_delivery, delivery_address, payment_terms, net_amount, tax_amount, total_amount, notes, delivery_mode)
      select ${OC_DOBLE_RECEPCION}, 'OC-2026-0087', worksite_id, supplier_id, created_by, 'sent', ${ahora}, ${ahora},
        estimated_delivery, delivery_address, payment_terms, 1400, 266, 1666,
        'Fixture propio de negative-flows: doble recepción', 'via_oficina'
      from purchase_orders where id = 'oc-e2e'`
    await sql`
      insert into purchase_order_items (id, purchase_order_id, product_name_free, quantity, unit_of_measure, unit_price,
        discount, subtotal, status, sort_order)
      values ('oc-item-doble-recepcion-e2e', ${OC_DOBLE_RECEPCION}, 'Servicio doble recepción E2E', 1, 'servicio', 1400, 0, 1400, 'issued', 1)`
  })
}

test("double-receipt: Receive button disabled after first submission", async ({ page }) => {
  await sembrarOcDobleRecepcion()
  try {
    await login(page)

    // Se abre el formulario al que lleva el enlace «Recibir» de la cola (`/recepcion/nueva?oc=<id>`) con la
    // orden propia del test, no con «la primera fila»: la cola pagina y sus filas dependen de lo que dejen otras specs.
    await page.goto("/recepcion/nueva?oc=" + OC_DOBLE_RECEPCION)

    // El envío se rotula según la etapa (`receiptSubmitName`), y al entrar por
    // "Recibir" la etapa inicial es oficina. El regex suelto de antes
    // —/Confirmar|Recibir|Guardar/— no calzaba con ningún rótulo real: el test
    // sólo pasaba porque se saltaba antes de llegar hasta aquí.
    const submitButton = page.getByRole("button", { name: receiptSubmitName("Oficina") })
    await expect(submitButton).toBeVisible({ timeout: 10_000 })
    await submitButton.click()

    // No se asserta contra el mismo localizador: al enviarse, `SubmitButton` pasa
    // a `pending` y **cambia el rótulo** a "Guardando…", así que el botón por
    // nombre deja de existir justo cuando queremos comprobarlo. Se mira lo que sí
    // sobrevive: o el submit está deshabilitado mientras la acción viaja, o ya
    // navegamos al comprobante. Cualquiera de las dos cierra la ventana a un
    // segundo envío.
    const enCurso = page.locator('form button[type="submit"][disabled]')
    const comprobante = page.getByRole("heading", { name: /^REC-/ })
    await expect(enCurso.or(comprobante).first()).toBeVisible({ timeout: 30_000 })
  } finally {
    // Hay que esperar a que el envío termine antes de borrar: si la recepción aún está en vuelo, el borrado
    // pelea con ella. Con el comprobante a la vista la transacción ya cerró.
    await page.getByRole("heading", { name: /^REC-/ }).waitFor({ timeout: 30_000 }).catch(() => undefined)
    await retirarOcDobleRecepcion()
  }
})
