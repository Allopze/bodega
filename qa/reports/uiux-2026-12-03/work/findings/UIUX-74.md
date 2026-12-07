# UIUX-74 — Las señales de cabecera («Urgencia crítica», «Facturación pendiente») no existen bajo 1024 px

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3640-3661._

---

#### UIUX-74 — Las señales de cabecera («Urgencia crítica», «Facturación pendiente») no existen bajo 1024 px

**Severidad:** Medium

**Regla incumplida:** A1 (cifra accionable) · app/AGENTS.md regla 2 (`headerActions` sólo TopBar de escritorio) · TB6/faena (la tarjeta es la unidad principal)

**Rutas afectadas:** `/solicitudes`, `/compras`

**Archivo y líneas:**
`app/(app)/solicitudes/page.tsx:213,294` y `app/(app)/compras/page.tsx:363` (`headerActions={<HeaderSignals …/>}`); `components/ui/page-header.tsx:96-104` (el bloque móvil sólo pinta `actions`, y es `lg:hidden`); `components/layout/top-bar.tsx:296-300` (`header.actions` en `hidden … lg:flex`); `components/ui/header-signals.tsx:33` («el cuerpo cubre los breakpoints menores»).

**Evidencia:** [ejecución] A 390 px, `/compras` (admin) no muestra ninguna señal (`signals: []`), mientras que a 1440 px muestra «17 Facturación pendiente». `/solicitudes` en 390 px tampoco muestra «Urgencia crítica» aunque la base tiene 4 solicitudes críticas. Capturas: `qa/reports/uiux-2026-12-03/ADQ-02-compras-mobile.png`, `…/ADQ-02-solicitudes-mobile.png`. El comentario de `header-signals.tsx` promete una cobertura que estas dos pantallas no implementan.

**Impacto concreto:** en teléfono y tablet la persona de Compras no ve que hay 17 OC recibidas sin factura (el trabajo que la señal existe para empujar) ni la de Solicitudes que hay urgencias críticas; además `?factura=pendiente` queda sin ninguna vía de entrada visible salvo editar la URL.

**Corrección:** en la capa compartida: que `PageHeader` renderice `headerActions` también bajo `lg` (p. ej. fila bajo el título) cuando es `HeaderSignals`, o que `HeaderSignals` exporte una variante `inline` y las páginas la pongan en el cuerpo `lg:hidden`. Así deja de depender de que cada página recuerde duplicarla.

**Novedad:** Nuevo

**Origen:** ADQ-03
