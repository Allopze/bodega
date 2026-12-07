# UIUX-210 — Integraciones: la tarjeta afirma «Se actualiza cada mañana» mientras su propio dato dice «Actualización diaria: Desactivada»

Severidad: Low · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6983-7004._

---

#### UIUX-210 — Integraciones: la tarjeta afirma «Se actualiza cada mañana» mientras su propio dato dice «Actualización diaria: Desactivada»

**Severidad:** Low

**Regla incumplida:** Prioridad: correcto comportamiento de negocio (texto que no corresponde al estado); A4/terminología consistente

**Rutas afectadas:** `/combustibles/ajustes/integraciones`

**Archivo y líneas:**
`app/(app)/combustibles/ajustes/integraciones/page.tsx:87,98` (`summary` fijo), `:56` (`config.syncEnabled ? "Activada" : "Desactivada"`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__integraciones.jpg`: tarjeta VisionLink con «Se actualiza cada mañana hacia las 06:00 con la telemetría de los equipos…» y, tres líneas debajo, «Credenciales: Sin configurar · Actualización diaria: Desactivada»; la de Copec dice «Activada» con credenciales «Sin configurar» y la insignia «Sin corridas».

**Impacto concreto:** la jefatura lee que la telemetría llega sola cuando la integración está apagada o sin credenciales; es el mismo síntoma que hace buscar «¿por qué no hay datos de motor en vacío?».

**Corrección:** construir el `summary` desde el estado: activa y con credenciales → texto actual; sin credenciales → «Sin credenciales: no se actualiza»; desactivada → «Desactivada: cuando la actives se actualizará cada mañana hacia las 06:00».

**Novedad:** Nuevo

**Origen:** CMB1-18
