# UIUX-71 — Respaldos: la configuración se carga en el cliente y desaparece si falla, la «hora UTC» está mal descrita, los cambios no se auditan y los errores llegan en inglés

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3571-3592._

---

#### UIUX-71 — Respaldos: la configuración se carga en el cliente y desaparece si falla, la «hora UTC» está mal descrita, los cambios no se auditan y los errores llegan en inglés

**Severidad:** Medium

**Regla incumplida:** DESIGN.md «Estados de UI» (carga/error); Checklist: loading feedback, mutation feedback; Prioridad: correcto comportamiento de negocio (texto que no corresponde al dato); TB3 (`recordAudit`)

**Rutas afectadas:** /admin/backups

**Archivo y líneas:**
app/(app)/admin/backups/backup-settings-form.tsx:69 (`getBackupConfigAction().then(setConfig).catch(() => setConfig(null))`), 108 (`if (!config) return null`), 30-34 (`label: "Hora UTC del backup"`, descripción «0 = medianoche UTC, 3 = madrugada Chile»), 102 (`err.message` del servidor), 147 (`focus:ring-[var(--color-focus-ring)]`, ver ADM-25); app/(app)/admin/backups/page.tsx:33-37 (el servidor ya tiene `backupConfig` y lo pasa sólo a `BackupDestinationsForm`), 62 (enlace «Revisar configuración» → `#backup-settings`); lib/services/backups.ts:245-305 (`updateBackupConfig`: `throw new Error("retentionDays must be 1-365")`, sin `recordAudit`); app/(app)/admin/backups/actions.ts:221-228

**Evidencia:** [ejecución] La descripción literal en pantalla es «Hora del backup diario (0 = medianoche UTC, 3 = madrugada Chile)» (captura `qa/reports/uiux-2026-12-03/ADM-backups-config-desktop.png`): 03:00 UTC son las 23:00–00:00 en Chile (UTC−4/−3), no la madrugada; la madrugada chilena es 06:00–07:00 UTC. [ejecución] En la captura móvil (`qa/reports/uiux-2026-12-03/ADM-backups-mobile.png`, a los ~2 s) la sección «Configuración de respaldos» aún no existe entre las tarjetas de estado y «Destinos de respaldo» y aparece después, desplazando el contenido. [sólo estático] Si la lectura inicial falla, la sección entera desaparece sin mensaje y el enlace de la alerta «Aún no existe un respaldo verificable» apunta a un ancla inexistente; al guardar un valor fuera de rango el usuario ve el texto de excepción inglés (en producción Next lo enmascara a un mensaje genérico); `grep -n recordAudit lib/services/backups.ts` → vacío: cambiar retención (borra respaldos antiguos) o el destino no queda en la bitácora; cada campo se guarda con un botón «Guardar» de 11 px y el mensaje «Guardado» no dice cuál.

**Impacto concreto:** el administrador que quiere el respaldo «en la madrugada» elige 3 y lo programa a medianoche (23:00–00:00 en Chile), no a las 3 de la mañana; bajar «Días de retención» a 1 elimina respaldos sin confirmar ni dejar rastro; con la lectura caída no hay forma de ver ni corregir la política.

**Corrección:** pasar `backupConfig` desde la página (ya cargado en servidor) y quitar el `useEffect`; mostrar la hora en Chile (`HH:mm America/Santiago`) con conversión visible («03:00 UTC = 23:00 en Chile») o guardar la hora local; usar `Field`+`Input`+`Button`; validar en el servidor con mensajes en español y `recordAudit` con `oldState/newState`; `ConfirmDialog` al reducir la retención («Se eliminarán los respaldos de más de N días en la próxima corrida»).

**Novedad:** Nuevo (`BCK-001/002` de `registro-hallazgos.md` tratan de la vigilancia del estado, no de este formulario)

**Origen:** ADM-17
