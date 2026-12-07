# UIUX-228 — Los contadores de las pestañas por etapa se escriben sin separador de miles (`2356`, no `2.356`)

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7415-7440._

---

#### UIUX-228 — Los contadores de las pestañas por etapa se escriben sin separador de miles (`2356`, no `2.356`)

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Tipografía («Una cifra se pasa como número… en es-CL (`2.246`, nunca `2246`)»)

**Rutas afectadas:** `/mantencion/registros` (pestañas «Por revisar», «Observados», «Revisados»), `/mantencion/ot`, `/mantencion/notas-pedido`, `/mantencion/repuestos`, `/mantencion/catalogos` (todas usan `StageTabs`); además Solicitudes, Compras, Recepción y Prevención (capa, incidentes, capacitación)

**Archivo y líneas:**
`components/ui/stage-tabs.tsx:96-105`

**Evidencia:** [sólo estático]
```
{tab.count !== undefined && (<span ...>{" "}{tab.count}</span>)}      // stage-tabs.tsx:96-105: número crudo, sin `formatNumber`
```
Datos: `mant_records` = 843 en la base de auditoría (100 por revisar); producción tiene más. En Registros la pestaña «Revisados» (`buildReviewTabs`, `registros/page.tsx:66-72`; «Todos» no lleva contador) es la que primero cruza los mil.

**Impacto concreto:** al pasar de 999 registros revisados la pestaña dirá «Revisados 1234» mientras el resto de la plataforma escribe `1.234`; dos formatos de cifra en la misma pantalla (hoy no se ve con la base mock: ninguna pestaña llega a 1.000).

**Corrección:** `StageTabs` formatea con `formatNumber` (es-CL) en el contador y deja el número crudo sólo en el nombre accesible si hace falta. Un solo cambio en el primitivo cubre todas las pantallas que lo usan (13 archivos).

**Novedad:** Nuevo

**Origen:** MAN-09
