# UIUX-143 — Acciones exportadas sin ninguna comprobación (código muerto alcanzable)

Severidad: Low · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5356-5387._

---

#### UIUX-143 — Acciones exportadas sin ninguna comprobación (código muerto alcanzable)

**Severidad:** Low

**Regla incumplida:** Prioridad: autorización; data-security.md:281-291 (id removido del bundle ≠ autorización); app/(app)/AGENTS.md TB3.

**Rutas afectadas:** ninguna pantalla las usa (0 referencias en `app/`, `components/`, `lib/`).

**Archivo y líneas:**
- `app/(app)/combustibles/cargas/actions.ts:31-37` `resolveEntityWorksite(entityType, entityId)`: devuelve faena y rótulo «código · litros» de cualquier carga/TAE/registro por id, sin sesión
- `app/(app)/admin/parametros-operativos/actions.ts:45-47` `getOperationalSettingsAction()`: lee los parámetros operativos sin sesión
- `app/(app)/admin/pdtp-catalogos/actions.ts:178-180` `loadAdminRoleSlugsAction()`: lista los slugs de rol sin sesión
- `app/(app)/combustibles/actions-module/export.ts:21` `optionalNumber` y `app/(app)/combustibles/actions-module/loads.ts:142` `dbErrMsg`: helpers puros exportados como acciones (sin datos)

**Evidencia:** [sólo estático]
```
// cargas/actions.ts:31-37
export async function resolveEntityWorksite(entityType: string, entityId: string) {
  const ctx = await resolveFuelLogEntity(entityType, entityId)
  return ctx && ctx.worksiteId ? { worksiteId: ctx.worksiteId, worksiteName: ctx.worksiteName, label: ctx.label } : null
}
```

**Impacto concreto:** baja mientras Next quite los ids no referenciados; si alguien los referencia mañana (o el id se filtra) son lecturas sin sesión, y `resolveEntityWorksite` revela a qué faena y equipo pertenece una carga ajena.

**Corrección:** borrarlas (no tienen llamadores) y mover `optionalNumber`/`dbErrMsg` a un módulo sin `"use server"`; si alguna se conserva, `guardPermission(...)` + `canAccessWorksite` antes de leer.

**Novedad:** Nuevo.

**Origen:** AUT-07
