# UIUX-88 — Una carga «pendiente» no se puede reintentar ni ver: sólo hay un contador gris de 14 px y el formulario se reinicia

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3972-3993._

---

#### UIUX-88 — Una carga «pendiente» no se puede reintentar ni ver: sólo hay un contador gris de 14 px y el formulario se reinicia

**Severidad:** Medium

**Regla incumplida:** Interfaces de terreno (estados pendiente/error/reintento; que nada se pierda al fallar la red); A4/feedback de mutación (checklist: «mutation success/error feedback»)

**Rutas afectadas:** `/tae`

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:122-136` (`syncPending` sólo corre al abrir y al cambiar `online`), `app/(public)/tae/tae-form.tsx:196` (único indicador), `components/combustibles/field-load/field-load-wizard.tsx:248-251` (toast + `startOver()`), `app/(public)/tae/tae-outbox.tsx` (sólo lista las `failed`)

**Evidencia:** [ejecución] Sin red se envía una carga: vuelve a «Paso 1 de 6» con un toast y la única huella es «Sin conexión · 1 pendiente(s)» en `text-sm` gris bajo el título (`CMB1-tae-offline-encolada-t6-mobile.png`). Al volver la red con el servidor respondiendo 503 el encabezado pasa a «Conectado · 1 pendiente(s)» y se contaron **0** botones de reintento (`getByRole('button', {name:/enviar ahora|reintentar/i})`): `CMB1-tae-pendiente-503-mobile.png`. `grep` de `setInterval|visibilitychange|Enviar ahora` en la PWA: sin resultados; el único reintento es el evento `online`, la apertura y la sincronización en segundo plano del service worker (no existe en Safari/iOS).

**Impacto concreto:** tras un 503 o una caída del servidor con el teléfono «conectado» la carga queda en la cola indefinidamente y el trabajador no puede saberlo ni empujarla; en iOS la cola sólo se vacía al reabrir la app. Cada carga encolada lleva 4 fotos que ocupan el almacenamiento del teléfono sin que nadie lo vea.

**Corrección:** en `TaeForm` una franja visible (no sólo texto) cuando `pendingCount > 0`: «N cargas sin enviar» con botón `Enviar ahora` (llama a `syncPending`) y reintento automático cada 30–60 s mientras `navigator.onLine`; tras encolar, mostrar una pantalla de confirmación «Guardada en este teléfono, falta enviarla» en vez de volver al paso 1; listar las pendientes en `TaeOutbox` con fecha y equipo.

**Novedad:** Nuevo

**Origen:** CMB1-02
