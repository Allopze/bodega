# UIUX-255 — «Revisar accesos sensibles» se muestra a quien no puede abrirlo

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8076-8097._

---

#### UIUX-255 — «Revisar accesos sensibles» se muestra a quien no puede abrirlo

**Severidad:** Low

**Regla incumplida:** Prioridad: autorización / paridad ruta–navegación (AGENTS.md «Authorization and Navigation Parity»: lo que se muestra debe corresponder a lo permitido; la UI no es frontera pero no debe ofrecer callejones sin salida)

**Rutas afectadas:** /prevencion/documentacion/regularizacion → /prevencion/privacidad/auditoria

**Archivo y líneas:**
app/(app)/prevencion/documentacion/regularizacion/page.tsx:39-41 (`<Link href="/prevencion/privacidad/auditoria">` incondicional; la página sólo exige `prevention:docs:publish`, :19); app/(app)/prevencion/privacidad/auditoria/page.tsx:20 (`can(session, "prevention:privacy:audit")` o `/forbidden`); modules/prevention/manifest.ts:911-913 (`prevention:privacy:audit` sólo para `jefa_chome` y `administrador`) frente a `docs:publish` = administrador, jefa_chome y prevencionista (lib/__tests__/prevention-rbac.test.ts:280)

**Evidencia:** [código + semillas RBAC] un `prevencionista` ve el botón «Revisar accesos sensibles» en Regularización y aterriza en `/forbidden`. El servidor sí protege la ruta (no hay fuga), el defecto es el enlace.

**Impacto concreto:** callejón sin salida en una pantalla de trabajo diario del prevencionista; además enseña que existe una auditoría a la que no tiene acceso.

**Corrección:** `{can(session, "prevention:privacy:audit") && <Button asChild …>}` en la cabecera de Regularización.

**Novedad:** Nuevo

**Origen:** PV2-33
