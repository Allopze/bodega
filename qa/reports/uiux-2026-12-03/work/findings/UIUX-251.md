# UIUX-251 — Jerga interna en avisos de Indicadores e Incidentes («Motor canónico», «Drill-down canónico») y dos acciones por fila en el cálculo mensual

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7984-8005._

---

#### UIUX-251 — Jerga interna en avisos de Indicadores e Incidentes («Motor canónico», «Drill-down canónico») y dos acciones por fila en el cálculo mensual

**Severidad:** Low

**Regla incumplida:** A4/A6 (lenguaje de usuario); TB4

**Rutas afectadas:** /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/incidentes (con `?indicator=`)

**Archivo y líneas:**
app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:90 («Motor canónico · {faena}. DS 44 art. 73 · fórmula {versión}») y :147 (botón ghost «Cargar/Editar denominador» + «Cerrar período» por fila); app/(app)/prevencion/indicadores-material-ambiental/material-environmental-dashboard.tsx:66 («Conteo canónico de eventos»); app/(app)/prevencion/incidentes/incident-list.tsx:108 («<strong>Drill-down canónico:</strong> …»)

**Evidencia:** [código]

**Impacto concreto:** «canónico», «drill-down» y «fórmula v…» no son vocabulario del prevencionista; el aviso de Indicadores usa `role="status"` fijo en pantalla.

**Corrección:** «Cálculo según DS 44, art. 73» / «Viene de Indicadores · accidentabilidad, enero–marzo 2026» + «Quitar filtro»; dejar una acción TB3 por fila y el resto en `RowActions`.

**Novedad:** Nuevo

**Origen:** PV2-25
