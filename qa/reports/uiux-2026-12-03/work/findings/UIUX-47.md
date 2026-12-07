# UIUX-47 — `ConfirmDialog` con motivo: textarea crudo con borde de 1,25:1, 13 px, y el diálogo se puede cerrar con la acción en curso

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2957-2985._

---

#### UIUX-47 — `ConfirmDialog` con motivo: textarea crudo con borde de 1,25:1, 13 px, y el diálogo se puede cerrar con la acción en curso

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Input (borde `--color-border-control`, WCAG 1.4.11); AGENTS.md raíz («ALWAYS use `Field`»); components/AGENTS.md (Field/Textarea compartidos); Prioridad: integridad de datos (cerrar mientras `loading`)

**Rutas afectadas:** todo `ConfirmDialog` con `reasonLabel` (anular OT y registros de Mantención, anulaciones de OC/guía, bajas); componente en `components/ui/confirm-dialog.tsx`

**Archivo y líneas:**
components/ui/confirm-dialog.tsx:113-133 (motivo), 104-105 (`Dialog` con `onOpenChange` sin guarda), 136-150 (pie)

**Evidencia:** [sólo estático]
```
<textarea id="confirm-reason" rows={3} ...
  className="w-full rounded-(--radius-md) border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm" />
{!reasonOk && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Mínimo {REASON_MIN_LENGTH} caracteres.</p>}
<Dialog open={open} onOpenChange={onOpenChange}> ... <Button variant="secondary" disabled={loading}>
```
`--color-border` mide 1,25:1 sobre blanco (calculado desde los tokens; el control exige ≥ 3:1: `--color-border-control` 3,37:1). `text-sm` (13 px) en móvil dispara el zoom de iOS; el aviso de mínimo no está enlazado por `aria-describedby` ni el campo trae `aria-invalid`. «Cancelar» se deshabilita con `loading` pero Esc, el overlay y la X siguen llamando a `onOpenChange(false)`.

**Impacto concreto:** el campo donde se escribe el motivo de un acto irreversible es el menos visible de la pantalla (sin borde legible) y en el teléfono salta de zoom; cerrar con Esc mientras la mutación corre deja a la persona sin saber si la anulación se aplicó (el toast llega con el diálogo ya cerrado).

**Corrección:** en `confirm-dialog.tsx` sustituir el `<label>/<textarea>` por `Field` + `Textarea` (`helper` «Mínimo {n} caracteres.» visible, `error` cuando corresponda; hereda borde de control, 16 px móvil y `aria-describedby`), y pasar `onOpenChange={(next) => { if (!loading) onOpenChange(next) }}` con `onEscapeKeyDown`/`onInteractOutside` en `preventDefault` mientras `loading`.

**Novedad:** Ya reportado (AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md SIM-TRV-6, sólo el uso de `<label>/<textarea>` crudo y el aviso «Mínimo»; sigue vigente). Nuevo: borde 1,25:1, 13 px en móvil y cierre durante `loading`.

**Origen:** PRI-05
