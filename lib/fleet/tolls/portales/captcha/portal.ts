import { resolve } from "node:path"
import type { BrowserContext, Page } from "patchright"
import { DIR_DATA } from "../config"
import {
  captchaLocalHabilitado,
  hayMotorCaptcha,
  intentosCaptchaPorDefecto,
  modoCaptchaPorDefecto,
} from "./config"
import { esperarWidgetRecaptcha, resolverCaptcha } from "./recaptcha_v2"
import type { ViaCaptcha } from "./tipos"

export interface ContextoCaptchaPortal {
  page: Page
  browserContext: BrowserContext
  log: (mensaje: string) => void
  guardarEvidencia?: (etiqueta: string) => Promise<string | null>
}

export interface OpcionesCaptchaPortal {
  clave: string
  etiqueta: string
  intentos?: number
  dirTrabajo?: string
  timeoutWidgetMs?: number
}

export interface ResultadoCaptchaPortal {
  ok: boolean
  bloqueado: boolean
  via: ViaCaptcha | null
  intentado: boolean
}

async function guardarEvidenciaBestEffort(ctx: ContextoCaptchaPortal, etiqueta: string): Promise<void> {
  try {
    await ctx.guardarEvidencia?.(etiqueta)
  } catch {
    // La evidencia es un extra de diagnóstico: un fallo no debe romper el login.
  }
}

/**
 * Intenta resolver el reCAPTCHA v2 de ingreso de un portal de peajes con el
 * motor local compartido.
 *
 * Nunca lanza por un fallo del captcha: devuelve el resultado para que el
 * adaptador decida si continúa con el flujo manual o automático. Si el motor
 * no está instalado o está desactivado no toca la página.
 */
export async function resolverCaptchaDeIngreso(
  ctx: ContextoCaptchaPortal,
  opciones: OpcionesCaptchaPortal,
): Promise<ResultadoCaptchaPortal> {
  const { clave, etiqueta } = opciones

  if (!captchaLocalHabilitado() || !hayMotorCaptcha()) {
    return { ok: false, bloqueado: false, via: null, intentado: false }
  }

  const aparece = await esperarWidgetRecaptcha(ctx.page, opciones.timeoutWidgetMs ?? 30_000)
  if (!aparece) {
    ctx.log(`${etiqueta}: el widget de reCAPTCHA no cargó; se continúa con el flujo normal`)
    await guardarEvidenciaBestEffort(ctx, `captcha-local-${clave}`)
    return { ok: false, bloqueado: false, via: null, intentado: false }
  }

  const resultado = await resolverCaptcha(ctx.page, ctx.browserContext, {
    etiqueta,
    log: ctx.log,
    dirTrabajo: opciones.dirTrabajo ?? resolve(DIR_DATA, "captcha", clave),
    intentos: opciones.intentos ?? intentosCaptchaPorDefecto(3),
    modo: modoCaptchaPorDefecto(),
  })

  if (resultado.ok) {
    ctx.log(`${etiqueta}: CAPTCHA resuelto en local (vía ${resultado.via ?? "desconocida"})`)
  } else {
    ctx.log(
      `${etiqueta}: el motor local no pudo resolver el CAPTCHA` +
        (resultado.bloqueado ? " (Google bloqueó las consultas automatizadas)" : ""),
    )
    await guardarEvidenciaBestEffort(ctx, `captcha-local-${clave}`)
  }

  return {
    ok: resultado.ok,
    bloqueado: resultado.bloqueado,
    via: resultado.via,
    intentado: true,
  }
}
