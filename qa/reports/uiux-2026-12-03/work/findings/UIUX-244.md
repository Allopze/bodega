# UIUX-244 — El espacio de trabajo MIPER cae al error genérico «Algo salió mal» con una ronda de revisión malformada, sin migas ni salida al módulo

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7822-7843._

---

#### UIUX-244 — El espacio de trabajo MIPER cae al error genérico «Algo salió mal» con una ronda de revisión malformada, sin migas ni salida al módulo

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Estados de UI» (Error → ErrorState con causa + reintentar), Método 10; «verificar con datos»

**Rutas afectadas:** /prevencion/miper/[id]

**Archivo y líneas:**
lib/services/miper/queries.ts:128-131 (`diffSnapshots(baseline, round.snapshot as MiperSnapshot)`), lib/prevention/miper/snapshot.ts:93-100 (`for (const current of after.entries)`)

**Evidencia:** [ejecución] 2 de las 3 matrices de la BD de auditoría (`riskmatrix-XgYPFRBJpFZ9MhBC9jzMW`, `riskmatrix-yPjYVrnN_9x6phcfu39QR`) abren «Algo salió mal»; consola: `TypeError: after.entries is not iterable at diffSnapshots`. Causa: sus `prevention_risk_review_rounds.snapshot` son `{"matriz": …, "origen": "dev-seed"}` (datos sembrados, sin `entries`). La tercera matriz (sin ronda) abre bien. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__miper__riskmatrix-XgYPFRBJpFZ9MhBC9jzMW.jpg: sin título, sin migas, botones «Intentar de nuevo / Reportar error / Volver al inicio».

**Impacto concreto:** en datos reales los snapshots salen de la aplicación, así que el riesgo es bajo, pero un solo registro dañado deja inutilizable todo el espacio de trabajo (matriz, plan, historial) y la salida es el Inicio de la plataforma, no MIPER.

**Corrección:** validar la forma del snapshot antes de diferenciar (y degradar sólo el panel de revisión); en el `error.tsx` de `prevencion/miper/[id]` conservar el `PageHeader` con miga y un «Volver a MIPER».

**Novedad:** Nuevo

**Origen:** PV1-28
