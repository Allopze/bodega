# UIUX-03 — Doce `var(--color-*)` y un `--shadow-modal` que no existen en el tema: texto ilegible, tarjetas transparentes y hover/foco que no se aplican

Severidad: High · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 718-802._

---

#### UIUX-03 — Doce `var(--color-*)` y un `--shadow-modal` que no existen en el tema: texto ilegible, tarjetas transparentes y hover/foco que no se aplican

**Severidad:** High

**Regla incumplida:** DESIGN.md §Reglas de uso («Siempre `var(--color-*)` del tema»), app/AGENTS.md regla 8 (cita justamente `--color-primary-contrast` como el peor bug de contraste), WCAG 2.2 1.4.3

· DESIGN.md «Tokens, no hardcodes» / «Reglas de uso» (sólo tokens del tema); Checklist: responsive/visual defects

· DESIGN.md § Color («Nunca hardcodear; siempre var(--color-*) del tema»: el token no está en `@theme`); app/AGENTS.md regla 8

· DESIGN.md «Reglas de uso» (sólo tokens del tema); app/AGENTS.md regla 8 (el bug de `--color-primary-contrast` nació igual); DESIGN.md «Accesibilidad» (foco visible: contorno de 2 px en `--color-primary`)

· DESIGN.md § Color («Nunca hardcodear… siempre `var(--color-*)` del tema»); WCAG 2.2 1.4.3/2.5.8

**Rutas afectadas:** chip activo de `HeaderSignals` (sólo las 3 que pasan `active`: `/solicitudes?…urgencia`, `/compras?factura=pendiente`, `/mantencion/notas-pedido`; las otras 5 que lo usan —`/admin/faenas`, `/admin/equipos`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/notificaciones`— nunca lo activan), `/prevencion/faenas/[worksiteId]`, `/prevencion/cphs/[committeeId]`(+`/certificacion`), `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/permisos/[permitId]`, `/prevencion/emergencias/[planId]`, `/prevencion/ppa`, `/ppa` (pública), `/admin/backups`, `/admin/suplencias`, `/prevencion/campanas`, `/admin/plantillas`, `/facturacion` y `/facturacion/cobranza`, `/soporte/[id]`

Además (PV1-03): /prevencion/permisos/[permitId] (rejilla de datos), /prevencion/ppa (tarjetas móviles), /prevencion/ppa/[id] (botones de decisión), /prevencion/campanas, /prevencion/pdtp/aplicabilidad, /prevencion/capacitacion (celda neutra), componentes `components/prevention/program-slot-list.tsx`. Fuera de mi alcance pero con el mismo defecto: components/ui/file-dropzone.tsx:73 (primitivo compartido), app/(public)/layout.tsx:29, emergencias/[planId], cphs/[committeeId], faenas/[worksiteId], higiene/grupos|programas.

Además (PV2-05): /prevencion/emergencias/[planId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/cphs/[committeeId], /prevencion/cphs/[committeeId]/certificacion, /prevencion/faenas/[worksiteId], /ppa (SiNo y recuadro de faena), layout de (public) (+ /prevencion/permisos y /prevencion/ppa/[id], fuera de mi lista)

Además (ADM-25): /admin/backups, /admin/folios, /admin/suplencias, /admin/plantillas, /admin/productos (previsualización de variantes EPP), /soporte/[id]

Además (PRI-20): cualquier ruta si el layout raíz falla (no reproducible sin forzar el error)

**Archivo y líneas:**
(token → usos; todos verificados con `rg -n -e '--color-<token>\b'`):
- `--color-primary-foreground`: `components/ui/header-signals.tsx:70`
- `--color-surface-1` (17): `app/(public)/layout.tsx:29`; `app/(public)/ppa/ppa-form-steps.tsx:75`; `app/(public)/ppa/ppa-form-sino.tsx:32`; `components/ui/file-dropzone.tsx:73`; `app/(app)/prevencion/faenas/[worksiteId]/worksite-profile.tsx:74`; `…/higiene/programas/[programId]/program-detail.tsx:81`; `…/higiene/grupos/[groupId]/group-detail.tsx:95`; `…/cphs/[committeeId]/committee-detail.tsx:143`; `…/cphs/[committeeId]/certificacion/certification-panel.tsx:164`; `…/permisos/[permitId]/permit-detail.tsx:211`; `…/emergencias/[planId]/plan-detail.tsx:120`; `…/ppa/ppa-list.tsx:323`; `…/ppa/[id]/review-panel.tsx:178`, `:179`; `app/(app)/admin/productos/epp-variant-preview.tsx:44`
- `--color-surface-hover`: `app/(app)/admin/suplencias/suplencias-client.tsx:191`; `app/(app)/prevencion/campanas/campanas-client.tsx:158`
- `--color-surface-muted`: `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573`; `components/prevention/program-slot-list.tsx:244`; `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198`
- `--color-warning-border`: `app/(app)/admin/suplencias/suplencias-client.tsx:154`; `app/(app)/facturacion/page.tsx:339` (este con `var(--color-border)` de respaldo)
- `--color-warning-soft`: `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:270` (con respaldo)
- `--color-text-secondary`: `app/(app)/admin/backups/backup-settings-form.tsx:129`
- `--color-focus-ring`: `app/(app)/admin/backups/backup-settings-form.tsx:147`; `…/backup-destinations-form.tsx:96`
- `--color-bg-subtle`: `app/(app)/soporte/[id]/page.tsx:88`
- `--color-primary-shade`: `app/(app)/admin/plantillas/template-list.tsx:200`
- `--color-neutral-100`: `app/global-error.tsx:22`
- `--shadow-modal`: `app/(app)/admin/folios/sequence-list.tsx:143`
- Clase sin token: `stroke-muted` en `app/(app)/combustibles/fuel-charts.tsx:57`, `:101`

Además (PV1-03): app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:211; app/(app)/prevencion/ppa/ppa-list.tsx:323; app/(app)/prevencion/ppa/[id]/review-panel.tsx:178-179; app/(app)/prevencion/campanas/campanas-client.tsx:158 (`--color-surface-hover`); app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198 (`--color-surface-muted`); app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573; components/prevention/program-slot-list.tsx:244; app/globals.css (no define ninguno de los tres: `grep -- "--color-surface-1" app/globals.css` → 0)

Además (PV2-05): app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:117-120 (patrón `gap-px bg-[var(--color-border)]` con celdas `bg-[var(--color-surface-1)]`); higiene/grupos/[groupId]/group-detail.tsx:95; higiene/programas/[programId]/program-detail.tsx:81; cphs/[committeeId]/committee-detail.tsx:143; cphs/[committeeId]/certificacion/certification-panel.tsx:164; faenas/[worksiteId]/worksite-profile.tsx:74; app/(public)/layout.tsx:29; app/(public)/ppa/ppa-form-sino.tsx:32; app/(public)/ppa/ppa-form-steps.tsx:75; components/ui/file-dropzone.tsx:73

Además (ADM-25): app/(app)/admin/backups/backup-settings-form.tsx:129 (`--color-text-secondary`), 147 (`--color-focus-ring` ×3); app/(app)/admin/backups/backup-destinations-form.tsx:96 (`--color-focus-ring` ×3); app/(app)/admin/folios/sequence-list.tsx:143 (`--shadow-modal`); app/(app)/admin/suplencias/suplencias-client.tsx:154 (`--color-warning-border`), 191 (`--color-surface-hover`); app/(app)/admin/productos/epp-variant-preview.tsx:44 (`--color-surface-1`); app/(app)/admin/plantillas/template-list.tsx:200 (`--color-primary-shade`); app/(app)/soporte/[id]/page.tsx:88 (`--color-bg-subtle`)

Además (PRI-20): app/global-error.tsx:22 (`background: "var(--color-neutral-100)"`), 18-25 (botón de 0,5 rem × 1,25 rem, 14 px), 47-61

**Evidencia:** [ejecución] (1) `/compras?factura=pendiente` como `admin` 1440×900: el chip activo «17 Facturación pendiente» tiene `color: lab(5.25 …)` (= el texto heredado, casi negro) sobre `background-color: lab(33.4 -34 8.9)` (#005c3f): contraste calculado 2,32:1 (AA exige 4,5:1). Captura: `qa/reports/uiux-2026-12-03/SCN-07-header-signals-active-desktop.png`. (2) `/prevencion/faenas/faLSIoq49ZGIcNokdzZ6s`: las 4 celdas de datos clave miden `background-color: rgba(0, 0, 0, 0)` dentro de `bg-[var(--color-border)] gap-px`, así que toda la franja se pinta como una losa gris en vez de cuatro celdas blancas con línea fina: `qa/reports/uiux-2026-12-03/SCN-07-surface-1-faena-desktop.png`. Comando de reproducción: extraer todos los `var(--color-*)` usados (`rg -o 'var\((--color-[a-z0-9-]+)'`) y restarle los `--color-*:` de `app/globals.css`.

Evidencia adicional (PV1-03): [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: la rejilla «Estado / Tipo / Faena / Lugar / Supervisor…» sale como un bloque gris sólido (las celdas `bg-[var(--color-surface-1)]` quedan transparentes sobre el `bg-[var(--color-border)]` del contenedor `gap-px`). `permit-detail.tsx:211: <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">`. Barrido de tokens no definidos sobre los archivos del área: sólo esos tres.

Evidencia adicional (PV2-05): [ejecución/código] `grep -rn "surface-1" --include=*.css .` → vacío; `app/globals.css` define sólo `--color-surface`, `-2`, `-3`. El layout público computa `background-color: rgba(0,0,0,0)` en su contenedor (`PV2-publico-reportar-mobile.png`). En las fichas, la grilla de «datos de cabecera» usa el truco `gap-px` sobre fondo `--color-border`: con celdas transparentes toda la franja sale gris `#e5e5e5` en vez de celdas blancas con hairline. Verificado a la vista en `/prevencion/higiene/grupos/expgr-3-…` (`qa/reports/uiux-2026-12-03/PV2-higiene-grupo-desktop.png`: losa gris continua con seis datos); en las demás fichas es el mismo patrón [sólo estático].

Evidencia adicional (ADM-25): [ejecución] `grep -c -- "--<token>:" app/globals.css` → 0 para los ocho; barrido de todas las `var(--…)` de `admin/ perfil/ soporte/ pendientes/ components/admin` contra `app/globals.css`. Medición en /admin/backups con el campo «Días de retención» enfocado: `box-shadow` = anillo de 1 px en color de texto (cae a `currentColor`), `border-color` sin cambio (`oklab(0.90…)` = `--color-border`), i.e. no se aplica el anillo/borde de foco de la marca y el foco queda como una línea fina oscura; el modal de folios no tiene sombra; el cuadro «Invitación pendiente de entrega» de suplencias pierde su borde de advertencia; no hay hover en las filas de suplencias ni en «Editar» de plantillas, ni cebra en la vista previa EPP.

Evidencia adicional (PRI-20): [sólo estático] `grep -rn "neutral-100" app components lib` → sólo esa línea; `--color-neutral-100` no existe en `app/globals.css` (el tema define `--color-surface-2/3`, no `neutral-*`). La declaración es inválida en tiempo de cálculo: el botón queda sin fondo. El componente reemplaza al layout raíz, así que además `next/font` (Exo/Myriad) no se aplica (usa `system-ui`) y no hay `<h1>`: el título es un `<p>`.

**Impacto concreto:** el chip de filtro activo de ~8 bandejas (el que dice «Quitar filtro») es casi ilegible para quien acaba de aplicarlo; 7 fichas de Prevención muestran sus datos clave como una losa gris sin separaciones; el hover de filas de Suplencias y Campañas no existe; el borde de advertencia de Suplencias cae a `currentColor`; los campos de Backups pierden su estado de foco; el botón «Guardar» de Plantillas pierde su hover.

También (PV1-03): la ficha del permiso de trabajo —documento de seguridad crítico— abre con una franja gris plana que no se parece al resto de la plataforma; en PPA las opciones de decisión desactivadas pierden su fondo de «deshabilitado»; las tarjetas móviles del PPA quedan sin fondo.

También (PV2-05): la cabecera de seis fichas de detalle se ve como una losa gris sin separación de celdas (contradice «pozo blanco»); el error es silencioso porque `var()` inválido no avisa. Cualquier `hover` queda sin base.

También (ADM-25): el foco de los campos de respaldo es 1 px frente a los 2 px verde del resto; los demás son retoques visuales perdidos, pero muestran que no hay una guarda que detecte tokens inexistentes (no encontré ninguna en `components/__tests__`).

También (PRI-20): la pantalla de «error crítico» —la única que ve quien no puede ni cargar el shell— muestra un botón «Recargar» sin relleno, de ≈ 34 px de alto (bajo 44 px en teléfono) y sin encabezado para el lector.

**Corrección:** (1) `header-signals.tsx:70` → `text-white` (o `<Button variant="primary">` como pide la regla 8); (2) sustituir `--color-surface-1` por `--color-surface` (celdas blancas) o declarar el token en `@theme`; `surface-hover`/`surface-muted`/`bg-subtle`/`neutral-100`/`primary-shade` → `--color-surface-2`/`--color-surface-3`/`--color-primary-strong`; `warning-border`/`warning-soft` → `--color-warning-line`/`--color-warning-tint`; `text-secondary` → `--color-text-muted`; `focus-ring` → `--color-primary`; `--shadow-modal` → `--shadow-lg`; `stroke-muted` → `[&_line]:stroke-[var(--color-border)]`; (3) test que falle cuando un `var(--color-…)`/`--shadow-…` usado no esté definido (como `design-tokens-contrast.test.ts` para los pares): hoy el escaneo da 12 + 1, cualquiera nuevo debe romper el CI.

Variante (PV1-03): definir los alias en `@theme` (o reemplazar por `--color-surface`/`--color-surface-2`) y agregar una guarda tipo `design-tokens-contrast.test.ts` que falle cuando un `var(--color-*)` no exista en `app/globals.css`.

Variante (PV2-05): reemplazar por `--color-surface` (o definir `--color-surface-1` en `@theme` si se quiere un nivel intermedio) y agregar a `components/__tests__/ui-primitives-no-literal-colors.test.ts` una prueba que falle con `var(--color-*)` no definido en `globals.css`.

Variante (ADM-25): reemplazar por tokens reales (`--color-primary`/`--color-primary-line` para el foco —o la clase global `focus-visible`—, `--color-warning-line`, `--color-surface-2`, `--color-primary-strong`, `--color-text-muted`, `--shadow-lg`) y agregar a `components/__tests__/design-tokens-*.test.ts` un escaneo que falle ante `var(--x)` sin definición en `globals.css`.

Variante (PRI-20): `global-error.tsx` → fondo `var(--color-surface-2)` (o un hex documentado si el CSS global no se carga aquí), `minHeight: 44`, `<h1>` en lugar del `<p>` del título y `role="alert"` en el contenedor. El texto ya dice «recarga la página»; ver también UI-TRV-4 (AUDITORIA_UI_MANTENCION_2026-11-28.md) por el contenido.

**Novedad:** Ya reportado en parte — SCN-08: Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30 línea 398, sólo `--color-surface-1` en Inspecciones, «sigue vigente» y ampliado a 17 usos); el resto Nuevo | PV1-03: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, marcado resuelto sólo para Inspecciones) — sigue vigente en las rutas listadas | PV2-05: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, sigue vigente; el reporte previo decía «la captura no demuestra un defecto perceptible», aquí sí hay efecto visible en 6 fichas de Prevención y en el PPA público). El resto: Nuevo.

**Verificación del agente principal:** Verificado por el agente principal: `grep -e '--color-<token>\s*:'` sobre `app/` y `components/` → 0 definiciones para los 11 tokens citados; `--color-surface-1` tiene 15 usos en TS/TSX.

**Origen:** SCN-08, PV1-03, PV2-05, ADM-25, PRI-20
