# UIUX-12 — Pantallas PDTP que exigen «programa activo» son callejones sin salida cuando existe un borrador; el CTA «Crear programa» lleva a «El programa 2026 ya existe»

Severidad: High · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1023-1045._

---

#### UIUX-12 — Pantallas PDTP que exigen «programa activo» son callejones sin salida cuando existe un borrador; el CTA «Crear programa» lleva a «El programa 2026 ya existe»

**Severidad:** High

**Regla incumplida:** A4 (EmptyState con CTA real que resuelve), 5-second test, Checklist: empty state + real CTA

**Rutas afectadas:** /prevencion/pdtp/acciones, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas (acción de cabecera «Crear programa» con un programa del año ya existente), /prevencion/constancias (`EmptyState «No hay un programa activo»` sin botón: constancias-workbench.tsx:62-64), /prevencion/pdtp/obligaciones (ver PV1-15), /prevencion/pdtp/nuevo (callout de destino)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/acciones/page.tsx:102-103; app/(app)/prevencion/pdtp/aplicabilidad/page.tsx:49-54; app/(app)/prevencion/pdtp/cobertura/page.tsx:33-42; app/(app)/prevencion/pdtp/plantillas/page.tsx:34; app/(app)/prevencion/pdtp/nuevo/create-form.tsx:104-113

**Evidencia:** [ejecución] BD: un único programa `pdtp-2026-v1` en `draft` (el mismo estado que la auditoría funcional documenta en producción, PDTP-00). Capturas: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg → sólo `<p>` «No hay un programa PDTP activo para 2026.» (sin EmptyState ni botón); qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aplicabilidad.jpg → «Sin programa preventivo activo para 2026 / Crear programa». Ese botón apunta a `/prevencion/pdtp/nuevo`, cuyo formulario responde `Callout «El programa 2026 ya existe»` (create-form.tsx:105).
`acciones/page.tsx:103: <p className="text-sm text-(--color-text-muted)">No hay un programa PDTP activo para {year}.</p>`

**Impacto concreto:** hoy en producción tres de los ítems del menú PDTP (Medidas, Aplicabilidad, Cobertura MIPER y legal) muestran «no hay programa» o mandan a crear uno que ya existe; la jefatura no encuentra que lo que falta es **activar** el borrador (su acción real está en /pdtp/[programId]). Un prevencionista entiende «Medidas = 0».

**Corrección:** un solo componente compartido `PdtpNoActiveProgramState` que reciba el estado del año (ninguno / borrador / en revisión) y diga «El programa 2026 (v1) está en borrador y aún no se activa» con CTA «Abrir el programa» (`/prevencion/pdtp/${id}`) para quien puede gestionarlo; «Crear programa» sólo cuando no existe ninguno. Usarlo en las cuatro rutas; en `acciones/page.tsx` reemplazar el `<p>` por `EmptyState`.

**Novedad:** Nuevo (la causa funcional es AUDITORIA-FUNCIONAL-PREVENCION PDTP-00; el callejón de la interfaz no está descrito)

**Origen:** PV1-02
