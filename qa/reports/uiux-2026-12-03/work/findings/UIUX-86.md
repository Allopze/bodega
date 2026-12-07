# UIUX-86 — Bodega en el teléfono: pestañas de 35 px, chips de cobertura de 32 px, menú de fila de 22–41 px de ancho y nombre del producto de 19 px de alto

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3926-3947._

---

#### UIUX-86 — Bodega en el teléfono: pestañas de 35 px, chips de cobertura de 32 px, menú de fila de 22–41 px de ancho y nombre del producto de 19 px de alto

**Severidad:** Medium

**Regla incumplida:** TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil; vistas de faena: la tarjeta es la unidad principal); WCAG 2.2 2.5.8

**Rutas afectadas:** `/bodega`, `/bodega/documentos` (las pestañas), `/bodega?vista=kardex`

**Archivo y líneas:**
`app/(app)/bodega/bodega-view-tabs.tsx:76-81` (`px-3.5 pb-2.5 pt-1 text-sm`, sin `min-h-11`); `components/charts/share-bar.tsx:97` (`min-h-8` sin variante móvil: leyenda «7 a 30 días 1», «Sin consumo 109»…, usada por `stock-coverage-strip.tsx:94`); `app/(app)/bodega/stock-row-menu.tsx:41-48` (`h-11 w-11` sin `shrink-0` dentro de `flex items-start justify-between` con un bloque `min-w-0`); `app/(app)/bodega/stock-table.tsx:276-292` (`ProductName`: enlace `inline-flex … text-sm` sin altura mínima)

**Evidencia:** [ejecución] crawl propio, admin 390×844, `/bodega` (237 blancos < 44 px): `Stock 57x35`, `Movimientos724 125x35`, `Documentos 98x35`; `7 a 30 días1 94x32`, `Más de 30 días14 122x32`, `Datos insuficientes10 143x32`, `Sin consumo109 119x32`; `Acciones para Filtro Activex… 22x44`, `… 24x44`, `… 41x44` (el botón «⋯» se encoge hasta el ancho del ícono); nombre del producto `Barbiquejo Gancho Plastico C/Mentonera 238x19`, `Guante Cabritilla Activex con Forro 204x19`; en el kárdex móvil (`/bodega?vista=kardex`, 25 tarjetas) el enlace al documento `EntregaENT-2026-0240 106x31`, `RecepciónREC-2026-0099 106x31`, `Guía de despachoGDI-000053 108x31` (`kardex-table.tsx:46-79`).

**Impacto concreto:** en la bodega el teléfono es el dispositivo; el menú «⋯» de cada producto (Ajustar, Dar de baja, Entregar, Ver movimientos) mide 22–41 px de ancho y el enlace que lleva al kárdex del producto 19 px de alto: con guantes se falla y se abre otra fila. Las pestañas Stock/Movimientos/Documentos, que cambian de vista, miden 35 px.

**Corrección:** `min-h-11 sm:min-h-0` en las pestañas y en el `itemClass` de `ShareBar` (primitivo compartido; arregla Panel, Guías y Stock), `shrink-0` en el botón del menú de fila y `min-h-11 inline-flex items-center` en `ProductName` bajo `md`.

**Novedad:** Nuevo

**Origen:** OPE-30
