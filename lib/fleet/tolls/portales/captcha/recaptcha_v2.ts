import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import type { BrowserContext, Frame, Page } from "patchright"
import { DIR_DATA } from "../config"
import { mensajeError } from "../dominio/errores"
import {
  ffmpegBin,
  hayClasificadorVision,
  hayTranscriptor,
  intentosCaptchaPorDefecto,
  modoCaptchaPorDefecto,
  pythonPorDefecto,
  transcriptorPorDefecto,
} from "./config"
import { siguienteCanal } from "./estrategia"
import {
  actualizarTablero4x4,
  registrarEventoImagen,
  type ResultadoImagen,
} from "./metricas_imagenes"
import type {
  CanalCaptcha,
  ModoCaptcha,
  OpcionesCaptcha,
  OpcionesVision,
  ResultadoCaptcha,
  ViaCaptcha,
} from "./tipos"
import {
  archivarTablero4x4Visible,
  gridDelTablero,
  resolverDesafioImagenes,
  type ResultadoDesafioImagenes,
} from "./vision"

export {
  captchaLocalHabilitado,
  hayClasificadorVision,
  hayMotorCaptcha,
  hayTranscriptor,
  intentosCaptchaPorDefecto,
  modoCaptchaPorDefecto,
  pythonPorDefecto,
  pythonVision,
  rutaModeloVision,
  scriptVision,
  transcriptorPorDefecto,
} from "./config"
export type {
  CanalCaptcha,
  ModoCaptcha,
  OpcionesCaptcha,
  OpcionesVision,
  ResultadoCaptcha,
  ViaCaptcha,
} from "./tipos"

/**
 * Resolución automática del reCAPTCHA v2 mediante sus desafíos de audio e
 * imágenes (modelo ONNX local).
 *
 * Flujo (todo local y gratuito):
 *  1. Se marca la casilla del widget.
 *  2. Si el portal escala a un desafío de imágenes, se resuelve con el
 *     clasificador ONNX local cuando está disponible.
 *  3. Si no, se pide el audio y se transcribe con faster-whisper (offline).
 *  4. Se envía la respuesta y se obtiene el token `g-recaptcha-response`.
 *
 * Requisitos: `ffmpeg` en el PATH y un intérprete Python con `faster-whisper`
 * y `numpy` (o `onnxruntime`, `numpy` y `Pillow` para imágenes). Variables:
 * `CAPTCHA_PYTHON`, `CAPTCHA_TRANSCRIBER`, `CAPTCHA_VISION_*`.
 */

/** Longitud del token `g-recaptcha-response` presente en la página. */
export async function tokenRecaptcha(page: Page): Promise<number> {
  let mayor = 0
  try {
    const len = await page.evaluate(() => {
      const el = document.querySelector('textarea[name="g-recaptcha-response"]') as HTMLInputElement | null
      return el ? el.value.length : 0
    })
    mayor = Math.max(mayor, len)
  } catch {
    // La página puede estar navigando: se revisan los frames.
  }

  for (const frame of page.frames()) {
    if (!frame.url().includes("recaptcha")) continue
    const len = await frame
      .locator("#recaptcha-token")
      .getAttribute("value")
      .then((v) => v?.length ?? 0)
      .catch(() => 0)
    mayor = Math.max(mayor, len)
  }

  return mayor
}

/**
 * Lee el token del reCAPTCHA desde la página principal.
 *
 * La fuente es `grecaptcha.getResponse()`: con la página mínima (interceptada)
 * el textarea `g-recaptcha-response` no existe, porque es el portal real quien
 * lo tiene. El widget guarda la respuesta en su callback.
 */
export async function tokenDesdeWidget(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const g = (window as unknown as {
        grecaptcha?: { getResponse?: () => string }
        __prtToken?: string
      }).grecaptcha
      try {
        const directo = g?.getResponse?.()
        if (directo && directo.length > 20) return directo
      } catch {
        // El widget puede no estar listo.
      }
      const guardado = (window as unknown as { __prtToken?: string }).__prtToken
      return guardado && guardado.length > 20 ? guardado : ""
    })
    .catch(() => "")
}

/**
 * Lee el token del reCAPTCHA revisando todos los campos DOM del widget.
 *
 * Los portales pueden montar varios widgets o usar campos con id
 * `g-recaptcha-response-*`; se devuelve el valor más largo (> 20) y, si
 * ninguno sirve, se cae a `grecaptcha.getResponse()` / `__prtToken`.
 */
export async function leerToken(page: Page): Promise<string> {
  const desdeDom = await page
    .evaluate(() => {
      const selectores = [
        'textarea[name="g-recaptcha-response"]',
        'input[name="g-recaptcha-response"]',
        'textarea[id^="g-recaptcha-response"]',
        'input[id^="g-recaptcha-response"]',
      ]
      let mayor = ""
      for (const selector of selectores) {
        const campos = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(selector)
        for (const campo of campos) {
          const valor = typeof campo.value === "string" ? campo.value : ""
          if (valor.length > mayor.length) mayor = valor
        }
      }
      return mayor
    })
    .catch(() => "")
  if (desdeDom.length > 20) return desdeDom
  return tokenDesdeWidget(page)
}

/**
 * true si el reCAPTCHA quedó validado.
 *
 * La señal es el token disponible en el widget: cuando Google acepta la
 * respuesta, `getResponse()` devuelve el token y la casilla queda marcada
 * (`recaptcha-checkbox-checked`).
 */
export async function hayTokenVerificado(page: Page): Promise<boolean> {
  if ((await leerToken(page)).length > 20) return true

  // Alternativa: la casilla marcada en el frame `anchor`.
  for (const frame of page.frames()) {
    if (!frame.url().includes("recaptcha")) continue
    if (!frame.url().includes("anchor")) continue
    const marcada = await frame
      .locator("#recaptcha-anchor.recaptcha-checkbox-checked")
      .count()
      .catch(() => 0)
    if (marcada > 0) return true
  }
  return false
}

/**
 * Estado del panel de audio del reCAPTCHA.
 *
 * - "listo": el panel ofrece la descarga del audio.
 * - "bloqueado": Google no habilitó el canal de audio para este desafío
 *   (aparece el aviso "doscaptcha"): hay que recargar el desafío.
 * - "multi": el portal pide más soluciones ("Multiple correct solutions
 *   required"): la respuesta anterior fue aceptada, hay que seguir.
 * - "sin-audio": el panel todavía no montó la descarga.
 */
export type EstadoAudio = "listo" | "bloqueado" | "multi" | "sin-audio"

/**
 * Evalúa el panel del desafío dentro de su frame.
 *
 * El enlace `.rc-audiochallenge-tdownload-link` es la señal fiable de que el
 * audio está disponible; `#audio-source` puede conservar el src del desafío
 * anterior. Cuando Google bloquea el canal de audio aparece el aviso
 * `.rc-doscaptcha-header-text`.
 */
export async function estadoAudio(desafio: Frame): Promise<{ estado: EstadoAudio; url: string | null }> {
  const info = await desafio
    .evaluate(() => {
      const aviso = document.querySelector(
        ".rc-doscaptcha-header-text, .rc-doscaptcha-body-text",
      ) as HTMLElement | null
      const bloqueado = Boolean(aviso && aviso.offsetParent !== null)
      const mensaje = [
        document.querySelector(".rc-audiochallenge-error-message")?.textContent ?? "",
        document.querySelector(".rc-doscaptcha-body-text")?.textContent ?? "",
      ]
        .join(" ")
        .trim()
      const multi = /multiple correct|solve more|more solutions/i.test(mensaje) && !bloqueado

      const enlace = document.querySelector(".rc-audiochallenge-tdownload-link") as HTMLAnchorElement | null
      const source = document.querySelector("#audio-source") as HTMLAudioElement | null
      return {
        bloqueado,
        multi,
        url: enlace?.href || source?.src || null,
      }
    })
    .catch(() => ({ bloqueado: false, multi: false, url: null }))

  if (info.bloqueado) return { estado: "bloqueado", url: null }
  if (info.multi) return { estado: "multi", url: null }
  if (info.url) return { estado: "listo", url: info.url }
  return { estado: "sin-audio", url: null }
}

/**
 * Detecta el bloqueo de Google por consultas automatizadas.
 *
 * Google corta el desafío con el aviso «es posible que tu red o computadora
 * estén enviando consultas automatizadas… no podemos procesar tu solicitud».
 * En ese estado no hay captcha que resolver: cada reintento alarga el bloqueo.
 */
export async function bloqueoPorAutomatizacion(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    if (!frame.url().includes("recaptcha")) continue
    const texto = await frame.evaluate(() => document.body.innerText ?? "").catch(() => "")
    if (/consultas automatizadas|no podemos procesar tu solicitud/i.test(texto)) return true
  }
  return false
}

/**
 * Espera el veredicto del portal tras enviar una respuesta.
 *
 * Devuelve true en cuanto hay token válido. Si el portal muestra un error
 * (respuesta rechazada), corta en el acto: no gasta el resto del plazo.
 */
async function esperarVeredicto(page: Page, panel: Frame, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await hayTokenVerificado(page)) return true
    const rechazo = await panel
      .evaluate(() => {
        const error = document.querySelector(".rc-audiochallenge-error-message")
        if (error && (error as HTMLElement).offsetParent !== null) {
          return (error.textContent ?? "").trim()
        }
        return ""
      })
      .catch(() => "")
    if (rechazo) return false
    await page.waitForTimeout(300).catch(() => {})
  }
  return false
}

async function esperarVeredictoImagenes(page: Page, panel: Frame, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await hayTokenVerificado(page)) return true
    const rechazo = await panel
      .evaluate(() => {
        const selectores = [
          ".rc-imageselect-error-select-more",
          ".rc-imageselect-error-dynamic-more",
          ".rc-imageselect-incorrect-response",
        ]
        for (const sel of selectores) {
          const error = document.querySelector(sel)
          if (error && (error as HTMLElement).offsetParent !== null) {
            const txt = (error.textContent ?? "").trim()
            if (txt) return txt
          }
        }
        return ""
      })
      .catch(() => "")
    if (rechazo) return false
    await page.waitForTimeout(300).catch(() => {})
  }
  return false
}

/**
 * Espera a que el panel de audio esté listo.
 *
 * Distingue tres desenlaces: el audio disponible, el canal bloqueado por Google
 * (hay que recargar el desafío) y el panel que aún no montó.
 */
export async function esperarAudio(desafio: Frame, timeoutMs = 12_000): Promise<{ estado: EstadoAudio; url: string | null }> {
  const deadline = Date.now() + timeoutMs
  let ultimo: { estado: EstadoAudio; url: string | null } = { estado: "sin-audio", url: null }
  while (Date.now() < deadline) {
    ultimo = await estadoAudio(desafio)
    if (ultimo.estado !== "sin-audio") return ultimo
    await new Promise((r) => setTimeout(r, 300))
  }
  return ultimo
}

/**
 * Espera el panel de audio releyendo el `bframe` vigente en cada vuelta.
 *
 * Al pulsar el botón de audio, reCAPTCHA reemplaza el iframe: la referencia
 * anterior queda desprendida y `evaluate` falla en silencio, por lo que el
 * sondeo debe volver a buscar el frame del desafío en `page.frames()`.
 */
export async function esperarAudioEnPagina(page: Page, timeoutMs = 12_000): Promise<{ estado: EstadoAudio; url: string | null }> {
  const deadline = Date.now() + timeoutMs
  let ultimo: { estado: EstadoAudio; url: string | null } = { estado: "sin-audio", url: null }
  while (Date.now() < deadline) {
    const desafio = frameDesafio(page)
    if (desafio) ultimo = await estadoAudio(desafio)
    if (ultimo.estado !== "sin-audio") return ultimo
    await new Promise((r) => setTimeout(r, 300))
  }
  return ultimo
}

/**
 * Espera a que aparezca un token válido, en lugar de dormir un tiempo fijo.
 * Corta en cuanto el portal lo entrega.
 */
export async function esperarToken(page: Page, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await hayTokenVerificado(page)) return true
    await page.waitForTimeout(400).catch(() => {})
  }
  return false
}

/**
 * Espera a que el widget de reCAPTCHA esté operativo.
 *
 * La señal observable es la casilla `#recaptcha-anchor` dentro del iframe de
 * Google: el widget se crea con `grecaptcha.render()`, pero esa API no queda
 * expuesta en el ámbito principal de la página (sí el iframe), así que la
 * comprobación se hace sobre el frame.
 */
export async function esperarWidgetRecaptcha(page: Page, timeoutMs = 40_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      for (const frame of page.frames()) {
        if (!frame.url().includes("recaptcha")) continue
        const elemento = await frame.locator("#recaptcha-anchor").count().catch(() => 0)
        if (elemento > 0) return true
      }
    } catch {
      // Contexto destruido durante la carga: se reintenta.
    }
    await page.waitForTimeout(500).catch(() => {})
  }
  return false
}

function frameDesafio(page: Page): Frame | undefined {
  return page.frames().find((f) => f.url().includes("recaptcha") && f.url().includes("bframe"))
}

/**
 * Espera a que el frame del desafío muestre el tablero de imágenes.
 *
 * Google reemplaza el contenido del `bframe` al pasar del audio al tablero, y
 * puede tardar en montarlo. Se busca el frame que ya tiene la consigna en vez
 * de quedarse con la primera referencia, que puede ser el panel de audio viejo.
 */
async function esperarPanelImagenes(page: Page, timeoutMs = 8_000): Promise<Frame | undefined> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (!frame.url().includes("recaptcha") || !frame.url().includes("bframe")) continue
      const tieneConsigna = await frame
        .locator(".rc-imageselect-desc-wrapper, .rc-imageselect-desc-no-canonical")
        .count()
        .catch(() => 0)
      if (tieneConsigna > 0) return frame
    }
    await page.waitForTimeout(300).catch(() => {})
  }
  return undefined
}

/**
 * Frame de la casilla del reCAPTCHA.
 *
 * Google crea más de un frame `anchor` y solo uno tiene la casilla montada:
 * hay que buscar el que responde, no quedarse con el primero.
 */
async function frameCasillaReal(page: Page): Promise<Frame | undefined> {
  for (const frame of page.frames()) {
    if (!frame.url().includes("recaptcha")) continue
    if (!frame.url().includes("anchor")) continue
    const elemento = await frame.locator("#recaptcha-anchor").count().catch(() => 0)
    if (elemento > 0) return frame
  }
  return page.frames().find((f) => f.url().includes("recaptcha") && f.url().includes("anchor"))
}

function frameCasilla(page: Page): Frame | undefined {
  return page.frames().find((f) => f.url().includes("recaptcha") && f.url().includes("anchor"))
}

/**
 * Descarta los tokens de una consulta anterior y reinicia el widget.
 *
 * El textarea `g-recaptcha-response` (y los campos equivalentes de widgets
 * explícitos o múltiples) conserva el token válido del último reCAPTCHA
 * aceptado. Si se reenvía, Google rechaza la validación y el portal devuelve la
 * ficha vacía. Se limpia solo al inicio de cada consulta, nunca después de
 * validar (ahí el token es el bueno).
 */
export async function reiniciarCaptcha(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const selectores = [
        'textarea[name="g-recaptcha-response"]',
        'input[name="g-recaptcha-response"]',
        'textarea[id^="g-recaptcha-response"]',
        'input[id^="g-recaptcha-response"]',
      ]
      for (const selector of selectores) {
        const campos = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(selector)
        for (const campo of campos) campo.value = ""
      }
      const g = (window as unknown as { grecaptcha?: { reset?: () => void } }).grecaptcha
      try {
        if (g && typeof g.reset === "function") g.reset()
      } catch {
        // El widget puede no estar listo o no exponer reset: se ignora.
      }
    })
    .catch(() => {})
  await page.waitForTimeout(300).catch(() => {})
}

/** true si la casilla del reCAPTCHA quedó en error tras un desafío fallido. */
export async function casillaEnError(page: Page): Promise<boolean> {
  const casilla = frameCasilla(page)
  if (!casilla) return false
  return casilla
    .locator(".rc-anchor-error, [id*='error']")
    .count()
    .then((n) => n > 0)
    .catch(() => false)
}

/** Transcribe el WAV con faster-whisper y devuelve el texto en mayúsculas. */
function transcribirAudio(rutaWav: string, opciones: OpcionesCaptcha): string {
  const script = opciones.transcriptor ?? transcriptorPorDefecto()
  const python = opciones.python ?? pythonPorDefecto()
  const salida = execFileSync(python, [script, rutaWav], { encoding: "utf8", timeout: 180_000 })
  return salida.trim().toUpperCase()
}

/**
 * Intenta resolver el reCAPTCHA actual de la página.
 */
export async function resolverCaptcha(
  pagina: Page,
  context: BrowserContext,
  opciones: OpcionesCaptcha = {},
): Promise<ResultadoCaptcha> {
  const log = opciones.log ?? (() => {})
  const etiqueta = opciones.etiqueta?.trim() || "CAPTCHA"
  const intentos = opciones.intentos ?? intentosCaptchaPorDefecto(3)
  const modo: ModoCaptcha = opciones.modo ?? modoCaptchaPorDefecto()
  const dirTrabajo = opciones.dirTrabajo ?? resolve(DIR_DATA, "captcha")
  const vision: OpcionesVision = { dirTrabajo, ...(opciones.vision ?? {}) }
  const dirVision = vision.dirTrabajo ?? dirTrabajo
  let page = pagina

  const usaAudio = hayTranscriptor(opciones)
  const usaImagenes = hayClasificadorVision(vision)

  const exito = (via: ViaCaptcha): ResultadoCaptcha => ({
    ok: true,
    pagina: page,
    via,
    bloqueado: false,
  })

  const fallo = async (): Promise<ResultadoCaptcha> => ({
    ok: false,
    pagina: page,
    via: null,
    bloqueado: await bloqueoPorAutomatizacion(page),
  })

  const registrarImagen = (
    resultado: ResultadoDesafioImagenes,
    estado: ResultadoImagen,
    duracionMs: number,
  ): void => {
    registrarEventoImagen({
      fecha: new Date().toISOString(),
      portal: etiqueta,
      grid: resultado.grid,
      consigna: resultado.consigna,
      objetivo: resultado.objetivo,
      indices: resultado.indices,
      resultado: estado,
      duracionMs,
      confianzaMax: resultado.confianzaMax,
      detalle: resultado.detalle,
      archivo4x4: resultado.archivo4x4?.id,
    })
    if (resultado.archivo4x4) {
      actualizarTablero4x4(dirVision, resultado.archivo4x4.id, {
        resultado: estado,
        indices: resultado.indices,
        confianzaMax: resultado.confianzaMax,
        detalle: resultado.detalle,
      })
    }
  }

  const intentarPorImagenes = async (): Promise<boolean> => {
    const panel = frameDesafio(page)
    if (!panel) return false
    // Si estábamos en el panel de audio bloqueado, volver al tablero de imágenes
    const btnImagen = panel.locator("#recaptcha-image-button")
    if ((await btnImagen.count().catch(() => 0)) > 0 && (await btnImagen.isVisible().catch(() => false))) {
      await btnImagen.click({ timeout: 10_000 }).catch(() => {})
    }
    const panelActual = await esperarPanelImagenes(page)
    if (!panelActual) return false

    const inicio = Date.now()
    const resultado = await resolverDesafioImagenes(panelActual, context, vision, log, etiqueta)
    if (!resultado.marcado) {
      registrarImagen(resultado, resultado.motivo ?? "error_marcado", Date.now() - inicio)
      log(`${etiqueta}: no se pudo preparar el desafío de imágenes; se recarga`)
      await panelActual.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(2_000)
      return false
    }

    await panelActual.locator("#recaptcha-verify-button").click({ timeout: 15_000 }).catch(() => {})
    if (await esperarVeredictoImagenes(page, panelActual, 12_000)) {
      registrarImagen(resultado, "aceptado", Date.now() - inicio)
      return true
    }

    registrarImagen(resultado, "rechazado", Date.now() - inicio)
    log(`${etiqueta}: el portal rechazó el desafío de imágenes; se recarga`)
    const actual = frameDesafio(page)
    await actual?.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
    await page.waitForTimeout(1_500)
    return false
  }

  // 0) Limpiar el widget. Un token de una consulta anterior hace que Google
  // rechace la nueva validación y el portal devuelva la ficha vacía.
  await reiniciarCaptcha(page)

  // 1) Marcar la casilla. A veces el portal concede el token sin desafío.
  const casilla = await frameCasillaReal(page)
  if (!casilla) {
    log(`${etiqueta}: el widget de reCAPTCHA no cargó en la página`)
    return fallo()
  }
  // Click de Playwright sobre la casilla. El click sintético vía `evaluate()`
  // no dispara la misma secuencia en este widget (OOPIF de Google) y deja el
  // panel de audio sin montar.
  await casilla.locator("#recaptcha-anchor").click({ timeout: 20_000 }).catch((e) => {
    log(`${etiqueta}: no se pudo marcar la casilla: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`)
  })
  // Se espera al token; si no llega, se pasa al desafío.
  if (await esperarToken(page, 6_000)) return exito("instantaneo")

  // 2) Desafío de imágenes o audio → transcripción local.
  mkdirSync(dirTrabajo, { recursive: true })
  const mp3 = resolve(dirTrabajo, "captcha.mp3")
  const wav = resolve(dirTrabajo, "captcha.wav")
  // Una vez que Google bloquea el audio del perfil, los reintentos se resuelven
  // con el tablero de imágenes en lugar de insistir con el mismo canal.
  let audioBloqueado = false
  let ultimoCanal: CanalCaptcha | null = null

  for (let intento = 1; intento <= intentos; intento++) {
    // Bloqueo de Google por automatización: no hay captcha que resolver y cada
    // reintento alarga el bloqueo. Se aborta en el acto.
    if (await bloqueoPorAutomatizacion(page)) {
      log(`${etiqueta}: Google bloqueó las consultas automatizadas; hay que esperar antes de reintentar`)
      return { ok: false, pagina: page, via: null, bloqueado: true }
    }

    // El frame del desafío se relee en cada vuelta: al recargar el desafío,
    // Google reemplaza el iframe y la referencia anterior queda obsoleta.
    const desafio = frameDesafio(page)
    if (!desafio) {
      // Sin panel de desafío: recargar el widget y volver a marcar la casilla.
      const actual = await frameCasillaReal(page)
      await actual?.locator("#recaptcha-anchor").click({ timeout: 15_000 }).catch(() => {})
      if (await esperarToken(page, 6_000)) return exito("instantaneo")
      continue
    }

    // El portal entrega casi siempre el tablero de imágenes. En modo automático
    // y con el tablero ya montado se prefiere visión; en 4×4 se prefiere audio
    // (el modelo de 14 clases es poco fiable con casillas de 1/16).
    let tableroDisponible = false
    let grid: 3 | 4 | undefined
    if (usaImagenes && modo === "auto") {
      const panelImagenes = await esperarPanelImagenes(page, 2_000)
      tableroDisponible = Boolean(panelImagenes)
      if (panelImagenes) {
        grid = await gridDelTablero(panelImagenes)
        if (grid === 4 && usaAudio && !audioBloqueado) {
          await archivarTablero4x4Visible(panelImagenes, context, vision, etiqueta)
        }
      }
    }

    const canal = siguienteCanal({
      modo,
      hayAudio: usaAudio,
      hayVision: usaImagenes,
      audioBloqueado,
      tableroDisponible,
      ultimoCanal,
      grid,
    })
    if (!canal) break

    if (canal === "vision") {
      if (await intentarPorImagenes()) return exito("imagenes")
      ultimoCanal = "vision"
      continue
    }

    // Camino de audio: se pulsa el botón de audio y se transcribe con faster-whisper.
    // Si Google bloquea el canal de audio ("doscaptcha") y el clasificador de visión
    // está disponible, el siguiente intento usa el tablero de imágenes.
    let fuente: string | null = null
    let bloqueos = 0
    for (let pulso = 1; pulso <= 6 && !fuente; pulso++) {
      const actual = frameDesafio(page)
      if (!actual) break
      const boton = actual.locator("#recaptcha-audio-button")
      if ((await boton.count()) === 0) {
        await actual.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
        await page.waitForTimeout(2_000)
        continue
      }
      await boton.click({ timeout: 15_000, force: true }).catch(() => {})

      const panel = await esperarAudioEnPagina(page, 12_000)
      if (panel.estado === "listo" && panel.url) {
        fuente = panel.url
        break
      }
      if (panel.estado === "multi") {
        // La respuesta anterior fue aceptada pero el portal pide más soluciones:
        // es progreso, no un fallo. Se sigue con otro audio.
        log(`${etiqueta}: el portal pide más soluciones; se continúa`)
      }
      if (panel.estado === "bloqueado") {
        bloqueos++
        audioBloqueado = true
        log(`${etiqueta}: Google bloqueó el canal de audio de este desafío; se usará el tablero de imágenes`)
        // Google bloquea el audio según la confianza del navegador. Tras varios
        // bloqueos conviene rotar el perfil, no solo recargar el desafío.
        if (bloqueos >= 3 && opciones.alBloquearAudio) {
          log(`${etiqueta}: se rota el navegador para habilitar el canal de audio`)
          page = await opciones.alBloquearAudio()
          // Con la página nueva hay que volver a marcar la casilla.
          const nueva = await frameCasillaReal(page)
          await nueva?.locator("#recaptcha-anchor").click({ timeout: 20_000 }).catch(() => {})
          if (await esperarToken(page, 6_000)) return exito("instantaneo")
          bloqueos = 0
          audioBloqueado = false
        }
        // Se recarga para que el siguiente intento lea un tablero limpio.
        await frameDesafio(page)?.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
        await page.waitForTimeout(2_000)
        break
      }
      await frameDesafio(page)?.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(2_000)
    }
    if (!fuente) {
      if (!audioBloqueado) log(`${etiqueta}: no se obtuvo el audio del captcha tras varios desafíos`)
      const actual = await frameCasillaReal(page)
      await actual?.locator("#recaptcha-anchor").click({ timeout: 15_000 }).catch(() => {})
      if (await esperarToken(page, 6_000)) return exito("instantaneo")
      ultimoCanal = "audio"
      continue
    }

    const url = fuente.startsWith("http") ? fuente : `https://www.google.com${fuente}`
    const respuesta = await context.request.get(url)
    if (!respuesta.ok()) {
      log(`${etiqueta}: no se pudo descargar el audio del captcha (HTTP ${respuesta.status()})`)
      await frameDesafio(page)?.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(2_000)
      ultimoCanal = "audio"
      continue
    }
    const bytesAudio = await respuesta.body()
    writeFileSync(mp3, bytesAudio)
    log(`${etiqueta}: audio del captcha descargado (${Math.round(bytesAudio.length / 1024)} KB)`)

    try {
      execFileSync(ffmpegBin(), ["-y", "-v", "error", "-i", mp3, "-ar", "16000", "-ac", "1", "-f", "wav", wav], {
        stdio: "ignore",
      })
    } catch {
      log(`${etiqueta}: ffmpeg no pudo convertir el audio del captcha`)
      return fallo()
    }

    let texto = ""
    try {
      texto = transcribirAudio(wav, opciones)
    } catch (err) {
      log(`${etiqueta}: no se pudo transcribir el audio del captcha: ${mensajeError(err)}`)
      ultimoCanal = "audio"
      continue
    }

    if (!texto) {
      // El transcriptor no devolvió texto: puede ser audio mudo, ruido o una
      // alucinación descartada. Se pide otro desafío en vez de enviar vacío.
      log(`${etiqueta}: la transcripción vino vacía; se pide otro desafío`)
      await frameDesafio(page)?.locator("#recaptcha-reload-button").click({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(2_000)
      ultimoCanal = "audio"
      continue
    }

    log(`${etiqueta}: transcripción «${texto}»`)
    // El frame se relee: al recargar el desafío, Google reemplaza el iframe.
    const panel = frameDesafio(page)
    if (!panel) {
      ultimoCanal = "audio"
      continue
    }
    await panel.locator("#audio-response").fill(texto)
    await page.waitForTimeout(300)
    await panel.locator("#recaptcha-verify-button").click({ timeout: 15_000 }).catch(() => {})

    // Fail-fast: se espera el token o el rechazo del portal.
    if (await esperarVeredicto(page, panel, 10_000)) {
      log(`${etiqueta}: captcha resuelto por audio (intento ${intento}/${intentos})`)
      return exito("audio")
    }

    // La transcripción no fue aceptada: se recarga el desafío para obtener uno nuevo.
    log(`${etiqueta}: el portal rechazó la transcripción del captcha; se recarga el desafío`)
    const actual = await frameCasillaReal(page)
    await actual?.locator("#recaptcha-anchor").click({ timeout: 15_000 }).catch(() => {})
    if (await esperarToken(page, 6_000)) return exito("instantaneo")
    ultimoCanal = "audio"
  }

  return fallo()
}
