# UIUX-87 — `/bodega/guias`: en el teléfono la primera guía por confirmar queda a 1.158 px, bajo dos gráficos de análisis y tres filas de filtros

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3949-3970._

---

#### UIUX-87 — `/bodega/guias`: en el teléfono la primera guía por confirmar queda a 1.158 px, bajo dos gráficos de análisis y tres filas de filtros

**Severidad:** Medium

**Regla incumplida:** A3 (la página es la lista), test de los 5 segundos, TB6 (en vistas de faena la tarjeta es la unidad principal)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/page.tsx:148-163,165-188` (`GuideFilters` → `GuideCharts` → tabla); `app/(app)/bodega/guias/guide-charts.tsx:70-130`

**Evidencia:** [ejecución] admin, 390×844, `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` y sonda propia (`article` de la primera guía: `top = 1158 px`, viewport 844): título, descripción de 3 líneas, buscador, tres selects/fechas en 3 filas, el gráfico «Cuánto tardan los destinos en confirmar» (~480 px) y «Antigüedad de las guías por confirmar» ocupan toda la primera pantalla y media. En escritorio (`shots/admin-desktop/bodega__guias.jpg`) la tabla arranca a y=553.

**Impacto concreto:** la tarea del supervisor de faena es confirmar lo que llegó; abre la pantalla y no ve ninguna guía hasta desplazar ~1,4 pantallas. Los gráficos (mediana y P90 por destino) son para la oficina.

**Corrección:** en móvil poner la lista antes que los gráficos (o plegar «Análisis» en un `<details>` cerrado) y dejar la tira de antigüedad como filtro de la lista; mantener el orden actual desde `lg`.

**Novedad:** Nuevo

**Origen:** OPE-32
