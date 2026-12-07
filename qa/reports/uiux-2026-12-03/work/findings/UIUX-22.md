# UIUX-22 — `Checkbox` compartido mide 16×24 px en el teléfono: las casillas de selección de fila y de tarjeta no cumplen el blanco de 44 px

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1877-1910._

---

#### UIUX-22 — `Checkbox` compartido mide 16×24 px en el teléfono: las casillas de selección de fila y de tarjeta no cumplen el blanco de 44 px

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 2.5.8 Target Size (Minimum) — 24×24 CSS px; criterio del proyecto: blancos ≥ 44 px en móvil (Checklist «keyboard accessibility», UI Audit)

· DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile») · punto 9 del encargo (blancos ≥ 44 px)

**Rutas afectadas:** `/combustibles/revisar` (selección en lote de cargas y de grupos de casos; verificada a 390 px); mismo primitivo en `/combustibles/cargas` (selección para exportar, escritorio), `/compras`, `/aprobaciones`, `/admin/productos`, `/admin/trabajadores`, `/prevencion/*` y `/mantencion/*` (31 usos de `labelHidden` en `app/` y `components/`)

Además (MAN-13): `/mantencion/equipos/incorporar` (la casilla de cada tarjeta móvil), `/mantencion/notas-pedido` (casilla de la tarjeta móvil y «Elegir todas»), `/mantencion/equipos` («En taller», «Mostrar dados de baja» en «Más filtros»), `/mantencion/pautas/[id]` (características de la condición), `/mantencion/equipos/nuevo` y la ficha `/flota/[id]/mantencion` («Editar plan»)

**Archivo y líneas:**
`components/ui/checkbox.tsx:26-50` (`<label className="flex min-h-6 …">` + `<input className="h-4 w-4 …">` + etiqueta `sr-only`); usos en este módulo: `components/combustibles/inbox/inbox-list.tsx:103-108`, `components/combustibles/inbox/case-group-list.tsx:140-146`, `app/(app)/combustibles/cargas/bitacora-table.tsx:242`, `:253`

Además (MAN-13): `components/ui/checkbox.tsx:25-45`; consumidores: `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:389,427,455`, `components/mantencion/jefatura/notas-pedido/note-lines-select.tsx:108-125`, `components/mantencion/jefatura/equipos/equipment-filters.tsx:99-117`, `components/mantencion/jefatura/equipos/equipment-features-fields.tsx:39-46`

**Evidencia:** [ejecución] sondeo a 390×844 de `/combustibles/revisar?periodo=2026-10`: 50 elementos `input[type=checkbox]` de 16×16 px (`small` del sondeo). El comentario del primitivo reconoce que sube el objetivo «al mínimo de 24px» sólo en alto (`min-h-6`) «sin agrandar la casilla (16px)»; con `labelHidden` la etiqueta es `sr-only`, así que el ancho pulsable queda en 16 px. Captura `qa/reports/uiux-2026-12-03/CMB2-revisar-mobile.png`: la casilla de la fila es el cuadrado de 16 px sobre la insignia.

Evidencia adicional (MAN-13): [ejecución] admin, 390 px, `input.closest('label')`: en `/mantencion/equipos/incorporar` las 23 casillas de selección de las tarjetas miden 16×24 (el `label`); en `/mantencion/equipos` («Más filtros») «En taller» 67×24 y «Mostrar dados de baja» 141×24; en `/mantencion/registros` las 25 casillas miden 44×44 porque ese archivo las agranda a mano. El `<label>` es `flex min-h-6` (24 px) con la casilla de 16 px (`h-4 w-4`); el contenedor `min-h-11` de `equipment-filters.tsx:99` mide 44 px pero la zona pulsable es la del `label`, de 24 px. Las casillas de Registros sí lo resuelven a mano (`records-table.tsx:197`, `[&>label]:size-11`).

**Impacto concreto:** quien decide cargas en lote desde el teléfono o una tablet con guantes falla al marcar la fila y marca la vecina (cada tarjeta mide ~250 px, pero la casilla es del tamaño de una letra); en escritorio con ratón no hay problema.

También (MAN-13): seleccionar líneas de una nota o activar «En taller» con el pulgar exige acertar un blanco de 24 px; el error de un toque cambia el filtro o marca una línea que luego se resuelve en lote («Reservar de bodega», «Enviar a compra»).

**Corrección:** en el primitivo, `labelHidden` pasa a un área de toque de 44×44 en móvil (`min-h-11 min-w-11 justify-center sm:min-h-6 sm:min-w-6`, el `<input>` queda en 16 px visibles); una sola corrección cubre las 31 apariciones.

Variante (MAN-13): `Checkbox` con `min-h-11 sm:min-h-6` (el mismo patrón de `Button` y `StageTabs`); retirar el parche local de Registros.

**Novedad:** Ya reportado en parte — MAN-13: Ya reportado (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-NP-19, cierre «Parcial: la casilla no (primitivo `Checkbox`)») — sigue vigente y es de la capa compartida. El resto: Nuevo.

**Origen:** CMB2-25, MAN-13
