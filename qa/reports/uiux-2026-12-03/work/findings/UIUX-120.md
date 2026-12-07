# UIUX-120 — Ficha del programa PDTP: seis bloques apilados antes de las actividades, jerga de sistema («Libro de cumplimiento», «reintento», mensaje de error crudo) y título largo que trunca la miga

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4744-4765._

---

#### UIUX-120 — Ficha del programa PDTP: seis bloques apilados antes de las actividades, jerga de sistema («Libro de cumplimiento», «reintento», mensaje de error crudo) y título largo que trunca la miga

**Severidad:** Medium

**Regla incumplida:** 5-second test, A3, A4/lenguaje de usuario, DESIGN.md TopBar (miga legible)

**Rutas afectadas:** /prevencion/pdtp/[programId]

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/page.tsx (bloques: preparación, toma de conocimiento, libro de cumplimiento, estado del programa, hoja/faena/vista, control de cambios); app/(app)/prevencion/pdtp/[programId]/fulfillment-backlog-panel.tsx

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1.jpg (1440×900): la primera pantalla muestra «Actividades listas para ejecutar 80 de 82» y «Toma de conocimiento» (7 filas «0 de N»); «Libro de cumplimiento: 751 hechos esperando que el programa esté vigente · 40 eventos pendientes de reintento» con «Último error: Sin programa PDTP vigente que cubra la faena Santa Fe para higiene y vigilancia del 26-10-2026…»; el estado «Enviar a revisión» deshabilitado aparece recién en el cuarto bloque; la miga queda como «In… / Preven… / Programa de t… / Programa de Trabajo Preventivo S…» por el título largo más tres acciones.

**Impacto concreto:** la jefatura que debe activar el programa no ve cuál es el siguiente paso; el mensaje de error técnico se expone sin acción; la miga es ilegible a 1440 px.

**Corrección:** abrir con «Estado del programa» + una sola acción siguiente; plegar Toma de conocimiento, Libro y Control de cambios; traducir el error a «Hay 751 hechos guardados que se acreditarán al activar el programa»; título de página corto (el nombre completo va en la descripción).

**Novedad:** Nuevo

**Origen:** PV1-25
