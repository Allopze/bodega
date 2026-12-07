# UIUX-62 — Estado de cuenta de combustible: la tabla de pagos no tiene envoltorio de scroll y la página entera se desplaza 29 px en el teléfono

Severidad: Medium · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3364-3385._

---

#### UIUX-62 — Estado de cuenta de combustible: la tabla de pagos no tiene envoltorio de scroll y la página entera se desplaza 29 px en el teléfono

**Severidad:** Medium

**Regla incumplida:** WCAG 1.4.10 Reflow (AA: sin scroll horizontal de la página a 320–390 px); TB6 (lista sin tarjeta móvil); `components/ui/table.tsx:100-111` documenta que el recorte lo aporta `TableRoot`/`TableRegion` (auditoría 2026-07-24, A-7: «676px de scroll horizontal en un viewport de 390px»)

**Rutas afectadas:** `/combustibles/pagos/estados/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:87-110` (`<Card>` → `<CardContent>` → `<Table>` sin `TableRoot`, columnas Fecha / Monto / Método / Comprobante); `components/ui/table.tsx:88-117` (el `overflow-x-auto` vive en `TableRegion`, no en `Table`)

**Evidencia:** [ejecución] sonda a 390×844 como administrador en `/combustibles/pagos/estados/dev-fuel-stmt-00006`: `main.scrollWidth = 419` sobre `clientWidth = 390` con `overflow-x: visible`; el elemento más externo que pasa el borde es `table.w-full.caption-bottom` de 382 px (`right = 419`), hijo directo de `div.px-5.pb-5`. El rastreo lo guardó como `wellOverflowX = 29` en `crawl.ndjson`.

**Impacto concreto:** al arrastrar con el dedo toda la pantalla del estado de cuenta se mueve de lado y la columna «Comprobante» queda cortada contra el borde, justo donde quien paga necesita leer el número de transferencia; no hay tarjeta móvil de pagos.

**Corrección:** envolver la tabla con `TableRoot framed={false}` (da recorte, región enfocable y radio) o reemplazarla por `DataTable` con `renderMobileCard` (fecha + monto + método/comprobante). Una prueba que falle cuando un `<Table>` no descienda de `TableRoot`/`DataTable` evita el resto (hay ≥ 30 usos con envoltorio local, ver PV2-07).

**Novedad:** Nuevo

**Origen:** PRC-03
