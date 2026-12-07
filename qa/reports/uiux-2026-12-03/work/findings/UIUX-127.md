# UIUX-127 — Incidentes: la alerta de plazo vencido no llega a la fila y la tarjeta móvil lleva seis datos más un botón «Ver»

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4905-4926._

---

#### UIUX-127 — Incidentes: la alerta de plazo vencido no llega a la fila y la tarjeta móvil lleva seis datos más un botón «Ver»

**Severidad:** Medium

**Regla incumplida:** TB3, TB4 («el detalle se abre con clic en la fila, no con un botón Ver»), TB6 (identidad + señal + máx. dos datos), TB5

**Rutas afectadas:** /prevencion/incidentes

**Archivo y líneas:**
app/(app)/prevencion/incidentes/incident-list.tsx:45 (`hasOverdueNotifications` está en el tipo y nunca se lee), :90 (tile «Plazos atrasados»), :146-163 (`renderMobileCard` con Faena, Empresa, Ocurrió, Gravedad, Ubicación + `actions={<Button>Ver incidente`)

**Evidencia:** [código] `grep hasOverdueNotifications incident-list.tsx` → sólo la declaración del tipo (línea 45). El tile «Plazos atrasados · DIAT/DIEP/autoridad» filtra por `?quick=overdue`, pero las filas resultantes no muestran cuál plazo venció ni ofrecen «Registrar DIAT». La tarjeta móvil repite Faena/Empresa/Ocurrió/Gravedad/Ubicación.

**Impacto concreto:** el supervisor filtra «Plazos atrasados» y recibe filas idénticas a las demás; el plazo legal (DIAT/DIEP) es la condición que más importa de la lista. En móvil la tarjeta pasa de largo de lo que importa.

**Corrección:** mostrar en la celda de Estado una insignia/acción TB3 («Registrar DIAT», «Notificar Seremi») cuando `hasOverdueNotifications`; reducir la tarjeta a código + tipo, gravedad/estado y fecha; quitar el botón «Ver incidente» (la identidad ya enlaza); ofrecer `Todos · Requiere tu atención (N)` (TB5).

**Novedad:** Nuevo (el buzón truncado a 20 de `PublicIncidentReportsPanel` es Ya reportado: AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md INC-09, sigue vigente: `listPublicIncidentReports({ ..., limit: 20 })` en public-reports-panel.tsx:19 y el contador `String(reports.length)` en :26)

**Origen:** PV2-11
