# UIUX-212 — PWA de terreno: lenguaje y detalles de la interfaz que no están pensados para quien carga con guantes y poca alfabetización digital

Severidad: Low · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7029-7050._

---

#### UIUX-212 — PWA de terreno: lenguaje y detalles de la interfaz que no están pensados para quien carga con guantes y poca alfabetización digital

**Severidad:** Low

**Regla incumplida:** Interfaces de terreno (lenguaje claro; blancos ≥ 44 px; `inputmode`/teclados correctos); DESIGN.md § Accesibilidad; app/AGENTS.md regla 8 (tokens, nada de `slate-*`)

**Rutas afectadas:** `/tae`, `/tae/resultado/[token]`, `/tae/acceso/[accessToken]`

**Archivo y líneas:**
`app/(public)/tae/tae-form.tsx:196` («1 pendiente(s)», «1 rechazada(s)» con paréntesis para el plural; título «Carga TAE»), `components/combustibles/field-load/step-seals.tsx:32` (número de sello `BigInput` sin `inputMode` ni `enterKeyHint`, abre el teclado de letras), `components/combustibles/field-load/step-vehicle.tsx:59-61` (`role="listbox"`/`role="option"` con `aria-selected={false}` fijo sobre botones, sin navegación por flechas), `components/combustibles/field-load/step-header.tsx:26` (el `h2` «Equipo» repite lo que dice el `h3` de abajo «¿A qué equipo le cargaste?»), `app/(public)/tae/resultado/[token]/tae-result-actions.tsx:86,103,109,110` (botones `size="lg"` de 44 px y avisos clave —por qué «Finalizar» está bloqueado— en `text-xs`, mientras el formulario usa botones de 56 px y texto de 16–20 px), `app/(public)/tae/layout.tsx:18-20` (`border-slate-200 bg-white text-slate-950 text-slate-600`, colores literales)

**Evidencia:** [ejecución] captura `CMB1-tae-offline-encolada-t6-mobile.png` («Sin conexión · 1 pendiente(s)»); medición en 390 px: todos los controles del formulario miden 56 px de alto (`BigButton`, `BigInput`, opciones), sin blancos < 44 px en los pasos 1–2 (`CMB1-tae-paso1-mobile.png`, `CMB1-tae-paso2-mobile.png`); [sólo estático] el resto.

**Impacto concreto:** «TAE» y «pendiente(s)» se leen como jerga a quien no sabe qué es una carga TAE; el aviso que explica por qué no se puede finalizar es del tamaño más chico de la pantalla; un lector de pantalla anuncia «opción, no seleccionada» en todos los equipos y no hay flechas.

**Corrección:** «1 carga sin enviar» / «2 cargas sin enviar» con `countOf` (ya existe en `lib/utils`), «Carga de combustible» como título (TAE sólo en el detalle); `inputMode="numeric"`/`enterKeyHint="next"` en los sellos; quitar `role="listbox"/"option"` (son botones: `aria-pressed` o simplemente lista de botones); unificar `BigButton` y `text-base` en `TaeResultActions`; tokens (`--color-border`, `--color-surface`) en el `layout`.

**Novedad:** Nuevo

**Origen:** CMB1-20
