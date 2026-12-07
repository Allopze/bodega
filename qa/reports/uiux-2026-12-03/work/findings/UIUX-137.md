# UIUX-137 — Insignias de estado armadas a mano (`<span class="rounded-full bg-…-tint">`) en vez de `Badge`/`StateBadge`/`MetaBadge`

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5137-5174._

---

#### UIUX-137 — Insignias de estado armadas a mano (`<span class="rounded-full bg-…-tint">`) en vez de `Badge`/`StateBadge`/`MetaBadge`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Badge («un solo tratamiento tipográfico para todas las variantes»); `no-raw-badge-variant-map` (sólo mira `<Badge variant>`)

· components/AGENTS.md («Reuse Before Creating», un solo tratamiento tipográfico de `Badge`) · DESIGN.md Badge · A5 (una dimensión, una representación)

**Rutas afectadas:** `/compras` (lista), `/solicitudes/nueva` y edición (editor de ítems), `/seguimiento/[itemId]`, `/seguimiento`, `/admin/usuarios`, `/admin/productos`, `/prevencion/ppa/[id]`

Además (ADQ-20): `/compras`, `/aprobaciones`, `/solicitudes/[id]` (editor de ítems)

**Archivo y líneas:**
`app/(app)/compras/oc-list-rows.tsx:30`, `:33`, `:36`, `:172`; `app/(app)/solicitudes/item-editor.tsx:194`, `:270`; `app/(app)/solicitudes/request-form.tsx:277`; `app/(app)/seguimiento/[itemId]/trazabilidad-item-tables.tsx:364`, `:401`; `components/states/request-progress-panel.tsx:37`; `app/(app)/admin/usuarios/permission-section.tsx:45`; `app/(app)/admin/productos/epp-variant-preview.tsx:24`; `app/(app)/prevencion/ppa/[id]/revoke-token-button.tsx:19`

Además (ADQ-20): `app/(app)/compras/oc-list-rows.tsx:30,33,36,166,172` (cinco `<span className="inline-flex … rounded-full bg-…-tint …">`: «Factura pendiente de conciliar», «Facturación parcial», «Recepción pendiente», contador de facturas, «Sin factura»), `app/(app)/aprobaciones/request-group.tsx:121` («N pendientes»), `app/(app)/solicitudes/item-editor.tsx:194,270` (insignias de producto inactivo).

**Evidencia:** [sólo estático]
```
oc-list-rows.tsx:30  <span className="inline-flex items-center rounded-full bg-warning-tint px-2 py-0.5 text-xs font-medium text-warning-ink">Factura pendiente de conciliar</span>
oc-list-rows.tsx:172 <span className="… bg-signal-tint … text-signal-ink">Sin factura</span>
```

Evidencia adicional (ADQ-20): [sólo estático] Cada una repite colores y tamaños (`px-2 py-0.5 text-xs`, `px-1.5 py-px text-2xs`) en vez de `MetaBadge meta={{ label, variant }}`; en la lista de OC conviven en una misma fila el `StateBadge` de la OC y estas píldoras de factura con tamaños distintos.

**Impacto concreto:** la bandeja de Compras muestra «Sin factura», «Factura pendiente de conciliar», «Facturación parcial» y «Recepción pendiente» con pills propios (mismo tono que `Badge` hoy, pero ajustes de `Badge` —tamaño, punto, tono— no los alcanzan); el enlace entre estado y color lo decide cada archivo.

También (ADQ-20): cualquier ajuste del `Badge` (contraste, punto, tamaño) no las alcanza y las filas de la bandeja de Compras mezclan tres alturas de píldora.

**Corrección:** `<Badge variant="warning|info|signal|neutral">` (o `StateBadge`); un `no-restricted-syntax` sobre `bg-*-tint`+`text-*-ink` en `span` fuera de `components/ui/badge.tsx`.

Variante (ADQ-20): reemplazarlas por `MetaBadge` (variantes `warning`, `info`, `neutral`, `signal`) y, en el caso del contador, un `Badge variant="neutral"`.

**Novedad:** Nuevo

**Origen:** SCN-19, ADQ-20
