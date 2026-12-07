# UIUX-229 — Equipos tiene acciones por fila («Crear OT», «Ver OT-…») pero ningún filtro «Requiere tu atención (N)»

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7442-7463._

---

#### UIUX-229 — Equipos tiene acciones por fila («Crear OT», «Ver OT-…») pero ningún filtro «Requiere tu atención (N)»

**Severidad:** Low

**Regla incumplida:** TB5 · A2 (4–6 filtros primarios: el filtro estructurado debe ser el primero)

**Rutas afectadas:** `/mantencion/equipos`

**Archivo y líneas:**
`components/mantencion/jefatura/equipos/equipment-filters.tsx:78-138`; `app/(app)/mantencion/equipos/page.tsx:84-140`; `components/mantencion/jefatura/equipos/equipment-table.tsx:95-116`

**Evidencia:** [sólo estático] `grep -rn "Requiere tu atención" components app lib` no devuelve ningún archivo del repositorio; la barra de Equipos ofrece búsqueda, faena, tipo, pauta y «Estado de mantención» (un `Select` con 7 estados: Vencida, Próxima, Sin información de preventiva, Al día, Sin lecturas, Sin pauta, Dado de baja) y deja «vencida/próxima» como un valor más de la lista.

**Impacto concreto:** quien entra a Equipos para saber qué atender hoy debe abrir el desplegable y elegir «Vencida», luego «Próxima» por separado; la cifra de «Falta completar» arriba cuenta otras cosas (sin pauta, sin lecturas, sin incorporar). El contador de la acción visible («Crear OT») no existe como filtro, así que lo accionable y lo filtrable no cuadran (TB5).

**Corrección:** `SegmentedControl` `Todos · Requiere tu atención (N)` como primer control de `EquipmentFilters`, con la misma condición que `offersWorkOrderAction` (vencida o próxima y activo), calculada en la página con el alcance de quien mira (como `dueVehicleIds`). El resto de las listas de Mantención cumplen la intención de TB5 con sus pestañas por etapa (A5).

**Novedad:** Nuevo

**Origen:** MAN-10
