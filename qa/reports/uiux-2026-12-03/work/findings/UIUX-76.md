# UIUX-76 — La ficha de OC deja la acción siguiente (Emitir, Registrar recepción, Adjuntar factura) bajo todo el contenido en móvil

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3686-3707._

---

#### UIUX-76 — La ficha de OC deja la acción siguiente (Emitir, Registrar recepción, Adjuntar factura) bajo todo el contenido en móvil

**Severidad:** Medium

**Regla incumplida:** Test de los 5 segundos / «qué acción se espera de él» · TB6 (vistas de faena)

**Rutas afectadas:** `/compras/[id]` (patrón compartido por `/recepcion/[id]`)

**Archivo y líneas:**
`app/(app)/compras/[id]/page.tsx:644-855` (grid `lg:grid-cols-[minmax(0,1fr)_320px]`: en una columna el `<aside>` con `OcReceptionCta`, `OcInvoiceCta` y `OcActions` queda después de las pestañas); `app/(app)/recepcion/[id]/page.tsx:312-427` (idem).

**Evidencia:** [ejecución] A 390 px, la primera pantalla de una OC cerrada es: título, tira de expediente, «Seguimiento del pedido» con 5 etapas apiladas (≈330 px) y la lista de ítems; ni el estado de la OC (`StateBadge` vive en el aside, `page.tsx:780`) ni el CTA aparecen sin desplazarse. Captura: `ADQ-26-compras-detalle-mobile.png`. (El `RequestProgressPanel` ya acepta `action`: la ficha de solicitud sí pone ahí su CTA, `solicitudes/[id]/page.tsx:576`.)

**Impacto concreto:** la persona de recepción en faena abre la OC desde `/recepcion` y tiene que desplazarse varias pantallas para encontrar «Registrar recepción»; con una OC en borrador, «Emitir OC» queda al final de una lista larga.

**Corrección:** pasar el CTA principal (`OcReceptionCta`/`OcInvoiceCta`) como `action` del `RequestProgressPanel` (como en la ficha de solicitud) o reordenar el aside antes de las pestañas bajo `lg`, y mostrar el `StateBadge` en `PageHeader.actions` (que sí se ve en móvil).

**Novedad:** Nuevo

**Origen:** ADQ-09
