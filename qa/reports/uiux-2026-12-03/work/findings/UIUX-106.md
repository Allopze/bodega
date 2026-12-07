# UIUX-106 — La app del mecánico dice «Necesitas señal para entrar» cuando la plataforma sólo está lenta: la sonda de 5 s decide y no se intenta registrar el teléfono

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4393-4420._

---

#### UIUX-106 — La app del mecánico dice «Necesitas señal para entrar» cuando la plataforma sólo está lenta: la sonda de 5 s decide y no se intenta registrar el teléfono

**Severidad:** Medium

**Regla incumplida:** Checklist: «loading feedback» / interfaces de faena con mala conectividad (punto 8 del encargo) · app/AGENTS.md (mensajes que corresponden a la causa)

**Rutas afectadas:** `/m/mantencion` (primer ingreso en un teléfono; también tras vaciar datos del navegador)

**Archivo y líneas:**
`lib/mantencion/client/freshness.ts:39-40,86-90`; `lib/mantencion/client/bootstrap.ts:79-81,116`; `components/mantencion/app/boot-screens.tsx:20-23`; `components/mantencion/app/mant-app.tsx:220`

**Evidencia:** [ejecución, reproducido a propósito] mecánico, 390 px, servidor sano: con `page.route` retrasando 7 s SÓLO la sonda `HEAD /api/mantencion/dispositivo`, la app mostró «Necesitas señal para entrar · La primera vez que entras en este teléfono hace falta señal» con el navegador en línea; el registro de peticiones a `/api/mantencion/*` contiene una sola entrada, el `HEAD` (abortado: `net::ERR_ABORTED`), y ningún `POST /api/mantencion/dispositivo`: la app nunca intentó registrar el teléfono. Captura: `qa/reports/uiux-2026-12-03/MAN-pwa-necesita-senal-mobile.png`. Se observó lo mismo, sin simulación, al cargar la ruta con el `next dev` saturado (dos cargas seguidas; el servidor registró `HEAD … 204 in 3.2s`, `next-dev.log:1276`).
```
const PROBE_TIMEOUT_MS = 5_000                                   // freshness.ts:39
if (last.kind !== "offline" || last.timedOut) break             // :89  (tras un tiempo agotado no reintenta)
const needsCredential = input.fresh && (!sessionAccount || ...) // bootstrap.ts:79 (sin sonda ok → fresh=false → no registra)
if (!target && !blocker) blocker = serverDown ? "server-down" : "needs-signal"   // :116
```

**Impacto concreto:** en el primer uso (el único momento en que se exige señal) una conexión de 3G/limitada en faena que tarde más de 5 s en contestar una petición `HEAD` deja al mecánico en un callejón: la app declara «sin señal» sin haber intentado registrar el dispositivo (la petición real tiene 45 s de plazo, `api.ts:44`), «Reintentar» recarga toda la página y repite la misma apuesta de 5 s. Es el mismo síntoma que `qa/reports/mantencion-auditoria-2026-11-16.md` APP-1 describió para el reloj del teléfono: el arreglo cambió la causa (ahora un umbral de 5 s) pero no el efecto.

**Corrección:** en `bootstrapDevice`, cuando NO hay ninguna cuenta guardada y la sonda dio `offline` por tiempo agotado, intentar `register()` igualmente (su plazo es 45 s y distingue 5xx/red) y sólo declarar `needs-signal` si ese intento falla por red; o subir el plazo de la sonda a 15–20 s cuando no hay cuenta. El texto debe distinguir «sin señal» de «la plataforma tarda»: `NeedSignal` hoy sólo sabe decir lo primero.

**Novedad:** Nuevo (variante residual de APP-1, `qa/reports/mantencion-auditoria-2026-11-16.md`)

**Origen:** MAN-02
