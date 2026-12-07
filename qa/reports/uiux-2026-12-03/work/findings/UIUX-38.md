# UIUX-38 — «Meta de ralentí» es una configuración global que puede cambiar un rol de una sola faena

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2685-2721._

---

#### UIUX-38 — «Meta de ralentí» es una configuración global que puede cambiar un rol de una sola faena

**Severidad:** Medium

**Ajuste de severidad:** El agente de autorización lo marcó High; el agente principal lo baja a Medium: la acción deja `recordAudit` y sólo altera un umbral de coloreo calculado al leer, sin tocar datos de negocio.

**Regla incumplida:** Prioridad: autorización (alcance de faena); app/(app)/AGENTS.md TB3 («lo decide el servidor … con el alcance de faenas»).

**Rutas afectadas:** `/flota/turnos`

**Archivo y líneas:**
- `app/(app)/flota/turnos/actions.ts:150-163` (`setIdleTargetAction`: sólo `flota:manage_shifts` + interruptor del submódulo; el alcance `actorOf` no se usa)
- `lib/services/fleet-shifts.ts:345-364` (`setIdleTarget` escribe `system_settings["fleet.shifts.idle_target"]`, una sola clave para todas las faenas)
- `app/(app)/flota/turnos/idle-target-form.tsx:12,29,41` («la misma para todos los equipos») y `equipment-grid-view.tsx:118,235,240-246` (`{canManage && <IdleTargetSection …/>}`: se pinta a todo titular de `flota:manage_shifts`)
- `modules/flota/manifest.ts:147-148` (`flota:manage_shifts` → `administrador` y `admin_contrato`); `lib/auth/role-scope.ts:2-12` (`admin_contrato` es rol de faena)

**Evidencia:** [sólo estático]
```
// fleet-shifts.ts:345-352
export async function setIdleTarget(actor: ShiftActor, pct: number): Promise<SimpleResult> {
  ...
  await tx.insert(systemSettings).values({ key: IDLE_TARGET_SETTING_KEY, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, ... } })
// idle-target-form.tsx:12-14  «la misma para todos los equipos … re-evalúa «En meta» / «Sobre meta» de todos los turnos»
```

**Impacto concreto:** el administrador de contrato de una faena cambia el umbral con que se colorea y se evalúa el ralentí de TODAS las faenas (el estado se calcula al leer),
y con él los indicadores que las jefaturas comparan. Es el único permiso de un rol acotado a faena que escribe una configuración global.

**Corrección:** separar la meta del permiso operativo: en `setIdleTarget` exigir alcance global (`actor.scope === "all"`) o un permiso propio (p. ej. `flota:configure_shifts`
sólo para administrador/jefatura), y en `equipment-grid-view.tsx` pintar `IdleTargetSection` sólo cuando la sesión lo cumpla (la UI refleja, no decide).

**Novedad:** Nuevo.

**Origen:** AUT-02
