# UIUX-10 — La PWA de terreno no tiene tiempo límite en ninguna de sus tres llamadas de red: con señal «colgada» el formulario queda bloqueado sin salida

Severidad: High · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 977-998._

---

#### UIUX-10 — La PWA de terreno no tiene tiempo límite en ninguna de sus tres llamadas de red: con señal «colgada» el formulario queda bloqueado sin salida

**Severidad:** High

**Regla incumplida:** Interfaces de terreno (mala conectividad: estados pendiente/error/reintento); Prioridad: correcto comportamiento de negocio; WCAG 2.2 2.2.1 (límites de tiempo/sin salida) y 3.3.4

**Rutas afectadas:** `/tae` (formulario y envío), `/tae/acceso/[accessToken]` y `/tae/access/[accessToken]` (activación)

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:83` (validación del acceso al abrir, `fetch` con `signal` que sólo se aborta al desmontar); `app/(public)/tae/tae-submitter.ts:87` (`fetch("/api/tae/submit")` sin `signal` ni tiempo máximo); `app/(public)/tae/access/[accessToken]/access-activation.tsx:80-85`; `app/(public)/tae/tae-form.tsx:161` (spinner sin texto); `components/combustibles/field-load/field-load-wizard.tsx:282,336` (`Atrás` y `Enviando…` deshabilitados mientras `submitting`)

**Evidencia:** [ejecución] Con `/api/tae/submit` sin responder (el caso típico del faena: hay barras pero no pasa tráfico), a los 12 s la pantalla «Revisar y enviar» queda con `Atrás` y `Enviando…` deshabilitados y ningún botón de cancelar ni «Guardar y enviar después»: `CMB1-tae-envio-colgado-mobile.png`. `createPublicSubmitter` sólo encola cuando `fetch` **lanza**; un `fetch` que no termina nunca llega a ese `catch`. Lo mismo al abrir: `TaeForm` espera la respuesta de `/api/tae/access` antes de mostrar nada y sólo lee la configuración guardada (`getTaeAccessConfig`) si el `fetch` falla (líneas 96-111): con la configuración ya en el teléfono la persona ve un spinner (`CircleNotch` sin texto ni `role="status"`) hasta que el navegador corta la conexión. Con la configuración ya guardada en IndexedDB y `/api/tae/access` sin responder, a los 15 s el documento tiene `innerText` vacío, un `svg.animate-spin` y 0 botones: pantalla en blanco con un círculo (`CMB1-tae-acceso-colgado-mobile.png`).

**Impacto concreto:** el operador que carga combustible con 4 fotos pesadas en una faena con cobertura intermitente no puede volver atrás, corregir ni dejar la carga en cola: sólo cerrar la app. No pierde lo tecleado (hay borrador), pero la tarea queda bloqueada minutos y es lo que más se repite en terreno.

**Corrección:** en `createPublicSubmitter`/`sendQueued` envolver el `fetch` con `AbortSignal.timeout(20_000)` (o `AbortController`) y tratar el aborto como error de red (encolar y devolver `queued`); mostrar bajo «Enviando…» un botón «Guardar y enviar después». En `TaeForm`, mostrar de inmediato la configuración guardada (`getTaeAccessConfig`) y validar el acceso en segundo plano con el mismo tiempo máximo; añadir `role="status"` y un texto («Abriendo el formulario…») al spinner de `tae-form.tsx:161` y de `access-activation.tsx`.

**Novedad:** Nuevo

**Origen:** CMB1-01
