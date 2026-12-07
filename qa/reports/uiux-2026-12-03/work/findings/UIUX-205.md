# UIUX-205 — «Cuánto tardan los destinos en confirmar»: el marcador P90 de `RankedList` cruza el texto del detalle

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6863-6884._

---

#### UIUX-205 — «Cuánto tardan los destinos en confirmar»: el marcador P90 de `RankedList` cruza el texto del detalle

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Gráficos» (la respuesta se lee sin obstáculos; tokens/legibilidad); `components/AGENTS.md` (primitivo compartido)

**Rutas afectadas:** `/bodega/guias`

**Archivo y líneas:**
`app/(app)/bodega/guias/guide-charts.tsx:88-105` (`RankedList mode="share"` con `detail`); `components/ui/ranked-list.tsx:205-217,221-226` (la barra `absolute` con `border-r-2` cuando `fraction ≥ 0.25` se dibuja detrás de toda la fila, también detrás de valor y `detail`, alineados a la derecha)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (recorte a 2×): en la fila «Cholguan - Arauco» el borde derecho de la barra (`border-r-2`, visible desde `fraction ≥ 0.25`) atraviesa «n = 7 · P9|0 desde 10 guías»; en «Biodiversa» la barra mínima toca la «B» del rótulo.

**Impacto concreto:** el detalle (la base «n = 7») es justo la salvedad estadística que el diseño exige leer; con la línea encima se lee «P9 0».

**Corrección:** en `RankedList`, dibujar la barra en una pista propia bajo el texto (o limitar el ancho de la barra al ancho de la columna de rótulo) y reservar una columna aparte para `detail`.

**Novedad:** Nuevo

**Origen:** OPE-27
