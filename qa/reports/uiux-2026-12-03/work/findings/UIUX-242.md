# UIUX-242 — Nombres distintos para lo mismo: «Matriz IPER» (menú), «Matriz de riesgos»/«MIPER RE-04» (páginas) y «Medidas»/«Acciones pendientes»/«Hallazgo»/«Acciones correctivas» en PDTP

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7776-7797._

---

#### UIUX-242 — Nombres distintos para lo mismo: «Matriz IPER» (menú), «Matriz de riesgos»/«MIPER RE-04» (páginas) y «Medidas»/«Acciones pendientes»/«Hallazgo»/«Acciones correctivas» en PDTP

**Severidad:** Low

**Regla incumplida:** Checklist: terminology consistency

**Rutas afectadas:** /prevencion/miper, /prevencion/miper/[id], /prevencion/pdtp, /prevencion/pdtp/acciones

**Archivo y líneas:**
app/(app)/prevencion/miper/miper-home.tsx:238 («Matriz de riesgos», «MIPER · RE-04»); app/(app)/prevencion/miper/[id]/miper-workspace.tsx:161-166; app/(app)/prevencion/pdtp/acciones/page.tsx:91-98 (título «Medidas del programa», migas «Medidas»); app/(app)/prevencion/pdtp/acciones/acciones-table.tsx:106 («Acciones correctivas PDTP»), :113 («Sin acciones»); app/(app)/prevencion/pdtp/page.tsx:411 (tile «Acciones pendientes»); breadcrumb de acciones omite «Prevención» (acciones/page.tsx:94-98) a diferencia de /pdtp

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-miper-ws.jpg: menú «Matriz IPER» activo, título «Matriz de riesgos · Biodiversa 2026», miga «MIPER»; qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg: menú «Medidas», título «Medidas del programa», migas «Inicio / Programa de trabajo / Medidas» (sin «Prevención»).

**Impacto concreto:** quien busca «acciones correctivas» en PDTP no sabe que son «Medidas»; «IPER» y «MIPER» parecen dos documentos.

**Corrección:** un solo término por concepto en menú, título, miga y tile (p. ej. «Matriz de riesgos (MIPER)», «Acciones correctivas»).

**Novedad:** Nuevo

**Origen:** PV1-23
