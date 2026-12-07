# UIUX-111 — /prevencion/pdtp/actividades abre con cinco filas de controles antes de la primera actividad (muro de filtros)

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4535-4556._

---

#### UIUX-111 — /prevencion/pdtp/actividades abre con cinco filas de controles antes de la primera actividad (muro de filtros)

**Severidad:** Medium

**Regla incumplida:** A2 (4–6 filtros primarios + «Más filtros»), 5-second test; DESIGN.md A2 (controles con rótulo adentro, nunca eyebrow encima)

**Rutas afectadas:** /prevencion/pdtp/actividades (también /prevencion/pdtp/[programId], que repite Hoja/Faena/Vista y los chips por faena)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:127-262; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:406-444; app/(app)/prevencion/pdtp/actividades/page.tsx:220-228; app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg (1440×900): fila 1 Faena · Período · Hoja · «Más filtros» · Vista; fila 2 seis píldoras informativas por faena («Biodiversa: Plan 319 · ejecutado 409 (exigible)»); fila 3 siete chips de estado (incluidos «No realizadas 0» y «En cero 0») + conmutador de densidad + «Cifras: Histórico completo | Exigible desde activación»; fila 4 «Ver todos los meses (2/12)»; fila 5 párrafo explicativo. La primera actividad empieza en y≈487 de 900. Las píldoras por faena parecen filtros pero no son interactivas.

**Impacto concreto:** la persona que debe registrar una ejecución (supervisor/jefe) llega a la tabla tras ~10 controles; 2 de los 7 chips muestran 0 y «En cero» se superpone con Pendientes + Atrasadas (el contador no suma a «Todas»), lo que obliga a razonar para entender las cifras.

**Corrección:** dejar como primarios Faena, Período, Hoja y el segmentado de estado reducido (Todas · Pendientes · Atrasadas · Ejecutadas, con contador) —A5—; mover densidad, «Cifras» y meses a un menú «Opciones de tabla»/«Más filtros (N)»; convertir las píldoras por faena en una columna o en el detalle expandible de cada fila; ocultar chips con 0 o agruparlos en «Otros».

**Novedad:** Nuevo

**Origen:** PV1-04
