# UIUX-130 — Auditoría de accesos sensibles: el «actor» es un ID, la acción y el dominio son códigos y no hay estado vacío

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4974-4995._

---

#### UIUX-130 — Auditoría de accesos sensibles: el «actor» es un ID, la acción y el dominio son códigos y no hay estado vacío

**Severidad:** Medium

**Regla incumplida:** A6 (nunca el valor crudo de un enum/ID), A4 (estado vacío con significado + CTA), Checklist «empty state»

**Rutas afectadas:** /prevencion/privacidad/auditoria

**Archivo y líneas:**
app/(app)/prevencion/privacidad/auditoria/page.tsx:53-59 y :77-87 (`entry.domain`, `entry.action`, `entry.actorUserId ?? "sistema"`, `entry.dataClass · entry.confidentiality`, en `font-mono`); :40 (botón primario armado a mano con `<Link className="inline-flex h-8 … bg-[var(--color-primary)]">` en vez de `Button asChild`)

**Evidencia:** [código] las dos tablas se pintan con `.map` sin ramas para 0 filas (sólo cabeceras); `actorUserId` es el id de usuario sin resolver a nombre; `domain`/`action` salen como `health`, `view_clinical` etc. [sólo estático para datos: la base mock no trae filas de auditoría sensibles visibles en la visita]. El botón de página mide 32 px y no usa el primitivo.

**Impacto concreto:** quien revisa «quién abrió datos clínicos» ve identificadores opacos y snake_case; no puede completar la revisión sin consultar la base. Una auditoría vacía parece una tabla rota.

**Corrección:** resolver `actorUserId` a nombre/rol (como en la bitácora de TI), mapear `domain`/`action`/`dataClass` con catálogos en español + `Badge`, `EmptyState` «Sin accesos sensibles en el período», `Button asChild` para el enlace de cabecera. (La truncación a 500 filas y los duplicados: Ya reportado PRIV-04.)

**Novedad:** Nuevo

**Origen:** PV2-16
