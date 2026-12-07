# UIUX-112 — PPA: la tira de pestañas mezcla dos dimensiones (resultado y estado) y los contadores no suman; dos pestañas sin contador

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4558-4579._

---

#### UIUX-112 — PPA: la tira de pestañas mezcla dos dimensiones (resultado y estado) y los contadores no suman; dos pestañas sin contador

**Severidad:** Medium

**Regla incumplida:** A5 (una dimensión = una representación; los contadores van sobre las pestañas), A6 (abreviaturas)

**Rutas afectadas:** /prevencion/ppa

**Archivo y líneas:**
app/(app)/prevencion/ppa/ppa-list.tsx:23-32 (QUICK_FILTERS), :149-186 (pestañas `aria-pressed` hechas a mano)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: «Todos 211 · Por revisar 5 · Detenidos 20 · Autorizados 3 · Rechazados 2 · Aprob. auto 191 · En corrección · Cerrados». 5+20+3+2+191 = 221 ≠ 211: «Detenidos» (resultado) se solapa con Por revisar/Autorizados/Cerrados (la tabla muestra filas «Detenido» con estado «Cerrado»). «En corrección» y «Cerrados» no tienen contador; «Aprob. auto» es una abreviatura sin `title`.

**Impacto concreto:** la cifra de la pestaña no responde «cuántos hay en este estado»; quien suma las pestañas no cuadra con «Todos». El tile «Tasa de detención 20 de 211» y la pestaña «Detenidos 20» repiten además la misma cifra.

**Corrección:** dejar una sola dimensión en las pestañas (estado del flujo: Por revisar · En corrección · Autorizados · Rechazados · Cerrados · Aprobados automáticamente) con contador en todas, y «Detenidos» como filtro aparte («Sólo trabajos detenidos») en la barra; escribir «Aprobados automáticamente» o poner `title`. Evaluar usar `StageTabs`/`Tabs` de `components/ui/` en vez de botones propios.

**Novedad:** Nuevo (A5 cita esta pantalla como referencia: la referencia misma incumple)

**Origen:** PV1-08
