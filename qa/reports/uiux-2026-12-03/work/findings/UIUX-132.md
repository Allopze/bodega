# UIUX-132 — Reportar incidente (autenticado): formulario largo para una «captura rápida», etiquetas sin `Field` y obligatorios sin marca

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5020-5041._

---

#### UIUX-132 — Reportar incidente (autenticado): formulario largo para una «captura rápida», etiquetas sin `Field` y obligatorios sin marca

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form standards» (ALWAYS `Field` con `required`/`error`/`helper`); interfaces de faena (pocos pasos); WCAG 2.2 3.3.2 y 1.3.1

**Rutas afectadas:** /prevencion/incidentes/reportar, /prevencion/incidentes/re20-offline (reutiliza el formulario)

**Archivo y líneas:**
app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:297-379 (`<Label>` + `<div className="space-y-2">` a mano; «Ocurrencia» :315, «Conocimiento» :322, «Gravedad real» :340 y «Gravedad potencial» :354 son `<Label>` sin `htmlFor`), :366-370 (`required` condicional de «Medidas inmediatas» y casilla «Operación suspendida» sin sugerir nada para grave/fatal)

**Evidencia:** [código] al menos 9 controles obligatorios (faena, empresa, tipo, 2 fechas, 2 horas, lugar y relato; más medidas inmediatas y 2 de la persona según el caso) en una sola página para una pantalla que se describe como «Captura rápida móvil» (page.tsx: description); `occurredDate`/`knownDate` usan `DatePicker` sin `ariaLabel` y su `<Label>` no los asocia; ninguno de los `required` muestra `*`; al elegir «Grave» o «Fatal» el campo «Medidas inmediatas» pasa a obligatorio sin aviso y «Operación suspendida» no se marca.

**Impacto concreto:** quien reporta desde una faena rellena el doble de campos que el canal público (5) y descubre al enviar —por el aviso nativo— que «Medidas inmediatas» era obligatoria; el lector de pantalla anuncia dos controles de fecha sin nombre.

**Corrección:** usar `Field` (con `required`) en cada campo; fijar «Conocimiento = Ocurrencia» por defecto dentro de un `<details>` «Si lo supiste después»; al elegir grave/fatal mostrar un `Callout` («Suspende la operación y documenta medidas inmediatas») y preseleccionar «Operación suspendida».

**Novedad:** Nuevo

**Origen:** PV2-23
