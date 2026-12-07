# UIUX-243 — PPA: la tira de cifras no dice su ventana («Total 211», «9,5 %») mientras los gráficos son «últimos 12 meses»

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7799-7820._

---

#### UIUX-243 — PPA: la tira de cifras no dice su ventana («Total 211», «9,5 %») mientras los gráficos son «últimos 12 meses»

**Severidad:** Low

**Regla incumplida:** DESIGN.md Gráficos («una base de fecha por magnitud, dicha en pantalla»; «una tasa nunca va sin su n»)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-metric-bar.tsx:34-47; app/(app)/prevencion/ppa/page.tsx:50-60

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: tira «Total PPA 211 · Tasa de detención 9,5 % (20 de 211)» vs. gráfico «14 de 181 PPA detenidos entre enero y noviembre: 7,7 %» y ranking «últimos 12 meses». Las tres cifras de «tasa» difieren (9,5 / 7,7 / 10 %) sin que la pantalla diga que miden períodos distintos.

**Impacto concreto:** la jefatura compara 9,5 % y 7,7 % y concluye que el sistema se contradice.

**Corrección:** rotular la ventana en cada cifra («Histórico», «Últimos 12 meses») o usar la misma ventana en toda la pantalla.

**Novedad:** Nuevo

**Origen:** PV1-24
