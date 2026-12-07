# UIUX-25 — `Field` reimplementado cinco veces y ≥ 50 `<label>` sueltos: rótulos sin asociar al campo, errores sin `aria-describedby` ni `role="alert"` (Facturación, Perfil, Suplencias, Combustibles)

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2018-2120._

---

#### UIUX-25 — `Field` reimplementado cinco veces y ≥ 50 `<label>` sueltos: rótulos sin asociar al campo, errores sin `aria-describedby` ni `role="alert"` (Facturación, Perfil, Suplencias, Combustibles)

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Form Operation Pattern»: «ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers» · components/AGENTS.md «Fix Shared UI Problems at the Correct Layer»

· AGENTS.md §Form standards («ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers»); Reuse Before Creating

· AGENTS.md «ALWAYS use `Field` from `@/components/ui/field`… never unaccessible `<label>` wrappers»; DESIGN.md § Field + Label

· AGENTS.md raíz («ALWAYS use `Field` … Never … unaccessible `<label>` wrappers»); WCAG 2.2 1.3.1, 3.3.2 y 4.1.2

· WCAG 2.2 1.3.1 / 3.3.2; AGENTS.md §Form standards (`Field` con `Label` accesible)

· `AGENTS.md` «ALWAYS use `Field` … Never create unaccessible `<label>` wrappers»; app/AGENTS.md regla 8 (naranja `signal` es sólo para pendientes); WCAG 2.2 3.3.1/4.1.3

· `AGENTS.md` «ALWAYS use `Field`»; WCAG 2.2 1.3.1/3.3.2/4.1.3; Checklist: mutation success feedback; app/AGENTS.md regla 2 (`PageHeader` con breadcrumb); A6 (nombres de pantalla sin jerga)

**Rutas afectadas:** `/facturacion/propuestas` (diálogo «Nueva propuesta» y Observar/Rechazar), `/facturacion/clientes`, `/facturacion/cobranza` (registrar gestión/pago, descartar sugerencia), `/facturacion/facturas/[id]`, `/facturacion/pendientes` (mismo diálogo), `/facturacion/sincronizacion`

Además (SCN-14): `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/admin/flota-catalogos/estanques-combustible`, `/perfil`, `/admin/folios`, `/compras/[id]`, `/combustibles/fuentes`, `/prevencion/pdtp/[programId]/editar`

Además (CMB2-11): `/combustibles/cargas/factura/[id]`

Además (CMB1-12): `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`

Además (SCN-38): `/combustibles/fuentes/agregar/planilla`, `/combustibles/fuentes/agregar/tarjeta` (importadores `/combustibles/importar`)

Además (ADM-21): /perfil

Además (ADM-22): /admin/suplencias

**Archivo y líneas:**
`app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-391`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-307`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-335`, `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290` (cuatro `function Field` locales casi idénticos: `<label className="block"><span>…</span>{children}</label>`); además `<label>` a mano en `propuestas/proposal-actions.tsx:157,200`, `cobranza/suggestions-panel.tsx:146`, `sincronizacion/sync-controls.tsx:161,172,186`, `propuestas/proposal-dialog.tsx:259-274`. Sólo `facturas/invoice-filters.tsx:9` y `sincronizacion/chipax-settings-dialog.tsx:18` importan el `Field` compartido.

Además (SCN-14): `app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-389`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-306`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-334` (tres copias idénticas de `function Field({label,hint,required,children})`), `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290`, `app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:109`; `<label>` sueltos: `app/(app)/perfil/password-change-form.tsx:24`, `:40`, `:57`; `app/(app)/facturacion/sincronizacion/sync-controls.tsx:161`, `:172`, `:186`; `app/(app)/facturacion/propuestas/proposal-actions.tsx:157`, `:200`; `app/(app)/admin/folios/sequence-list.tsx:165`, `:177`; `app/(app)/compras/[id]/oc-actions.tsx:140`, `:206`; `app/(app)/prevencion/pdtp/[programId]/editar/apply-preset-dialog.tsx:100`, `:111`, `:125`, `:134`, `:431`, `:445`

Además (CMB2-11): `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:155-180`, `:205-336` (20 pares `<div className="space-y-2"><Label …/>`), errores en `:158`, `:163`, `:178`, `:263`, `:268`, `:284`; `:318-320` (`Label className="text-lg font-semibold"` + `Input … text-lg font-semibold`)

Además (CMB1-12): `app/(app)/combustibles/importar/import-wizard.tsx:221-243` (`Faena`, `Período desde`, `Período hasta`, `Notas (opcional)` con `<Label className="text-xs">` sin `htmlFor`), `app/(app)/combustibles/importar/operations-import-wizard.tsx:224-227`

Además (SCN-38): `app/(app)/combustibles/importar/operations-import-wizard.tsx:225-226`; `app/(app)/combustibles/importar/import-wizard.tsx:242-243`

Además (ADM-21): app/(app)/perfil/password-change-form.tsx:24,40,57 (`<label htmlFor … className="text-xs font-medium text-[var(--color-text-subtle)]">`), 34-36,51-53,68-70 (errores en `<p className="text-xs text-[var(--color-signal-ink)]">` sin `role="alert"`, sin `aria-invalid` ni `aria-describedby`); app/(app)/perfil/page.tsx:34 (contenido en `max-w-lg` dentro de `PageContainer` ancho)

Además (ADM-22): app/(app)/admin/suplencias/suplencias-client.tsx:246,261,269,278 (`<Label>` sin `htmlFor` y sin `id` en `Select`/`Input`), 82-96,109-126 (éxito = `router.refresh()` en 96,114,126, sin toast), 147-151 (error en `div` sin `role="alert"`, arriba de la tabla), 138 (`title="Cuentas temporales de suplencia (R7)"`), 141,172 (`className="bg-[var(--color-primary)] text-white"` sobre `Button`); app/(app)/admin/suplencias/page.tsx:12,19 (`title … (R7)`, `redirect("/admin")` sin permiso en vez de `/forbidden`; ningún `Breadcrumbs`)

**Evidencia:** [sólo estático] El `Field` local no soporta `error` con `role="alert"`, no enlaza `hint` por `aria-describedby`, y envuelve `Select`/`OptionSelect` (que son botones) en un `<label>`, con lo que el clic en la etiqueta no enfoca el control; `required` sólo pinta un asterisco sin `aria-required`. Los botones de envío también son `<button className={cn(buttonVariants(), "w-full")}>` (`propuestas/proposal-actions.tsx:163,208`), sin el estado `loading`/`aria-busy` de `Button`.

Evidencia adicional (SCN-14): [sólo estático]
```
proposal-dialog.tsx:371  function Field({ label, hint, required, children }: {…}) {
proposal-dialog.tsx:380    <label className="block"><span className="mb-0.5 block text-xs font-medium …">{label}{required && …
```
Las 5 copias envuelven el control en `<label>` sin `aria-describedby` ni `role="alert"` para errores, con rótulo `text-xs` (el `Field` oficial usa `text-sm`). `rg '<label\b'`: 113 (fuera de `components/ui`, ≈ 54 con clases de rótulo a mano).

Evidencia adicional (CMB2-11): [sólo estático] `<p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors…[0]}</p>` sin `role`, sin `id` y sin `aria-describedby` en el input; el `*` de obligatorio va como texto dentro del `Label` («Fecha *»), no con `required`. El alta (`pagos/nueva/new-fuel-load-form.tsx`) sí usa `Field` con `error`, `helper` y `required`.

Evidencia adicional (CMB1-12): [ejecución] `crawl.ndjson` `unlabeledInputs`: `{"sel":"input.flex.h-11","placeholder":"Ej: reporte semanal","type":"text"}` en `/combustibles/fuentes/agregar/tarjeta` y `{"placeholder":"Ej: consolidado octubre-junio"}` en `/combustibles/fuentes/agregar/planilla`. El `Select` de «Faena» sólo tiene `aria-label="Selecciona faena"` (no el rótulo visible) y los dos `DatePicker` no están ligados a su `Label`.

Evidencia adicional (SCN-38): [ejecución] `crawl.ndjson` `unlabeledInputs`: `input.flex.h-11 type=text ph="Ej: consolidado octubre-junio"` y `ph="Ej: reporte semanal"`.
```
<Label className="text-xs">Notas (opcional)</Label>
<Input value={notas} onChange={…} placeholder="Ej: reporte semanal" />
```

Evidencia adicional (ADM-21): [sólo estático] Los tres campos usan `Input` con `required`/`minLength={8}` nativos y `fieldErrors` del servidor pintados en `signal-ink`; la regla mínima de 8 caracteres sólo se conoce al fallar.

Evidencia adicional (ADM-22): [ejecución] Al abrir «Nueva suplencia» las etiquetas leídas del diálogo no tienen `htmlFor` y los `input` no tienen `id`/`aria-labelledby` (`<label for>` = null en los cuatro; los dos `input` sin `id`/`aria-label`/`aria-labelledby`); captura `qa/reports/uiux-2026-12-03/ADM-suplencias-dialogo-desktop.png`. [sólo estático] Tras crear la cuenta el diálogo se cierra y, salvo que el SMTP falle, no hay ningún mensaje de que se envió la invitación; «+15 días» y «Revocar» tampoco confirman el resultado.

**Impacto concreto:** cualquier mejora del `Field` compartido (mensajes de error, altura táctil en móvil, descripción accesible) no llega a los formularios de cobro, que son los que más datos financieros capturan (montos de pago, motivos de descarte); un error del servidor sale sólo como toast.

También (SCN-14): formularios de Facturación (cobranza, propuestas, contratos) que no anuncian errores de campo al lector de pantalla y no comparten tipografía de rótulo con el resto; un error de validación del servidor no se asocia al campo.

También (CMB2-11): un lector de pantalla no anuncia el error al enviar ni lo asocia al campo; la edición y el alta de la misma entidad se ven y se comportan distinto.

También (CMB1-12): un lector de pantalla anuncia «cuadro de edición» sin nombre; al tocar el rótulo «Notas» en móvil no se enfoca el campo.

También (SCN-38): el `Label` no lleva `htmlFor` ni envuelve al `Input`: el lector de pantalla anuncia un campo de texto sin nombre (sólo el ejemplo del placeholder).

También (ADM-21): quien cambia su contraseña con un lector de pantalla no oye el error ni sabe a qué campo pertenece; el color naranja de «pendiente» se usa para un error y no se distingue de un aviso. La regla de longitud no se ve antes de teclear.

También (ADM-22): con lector de pantalla los cuatro campos del diálogo se anuncian sin nombre; el administrador no sabe si la invitación salió; «(R7)» es un código de requisito interno visible para todos; sin permiso `admin:users` el usuario cae silenciosamente en `/admin`.

**Corrección:** borrar los cuatro `Field` locales y migrar a `@/components/ui/field` (`label`, `htmlFor`, `helper`, `error`, `required`); usar `Button loading` en los envíos. El arreglo es mecánico y va en la capa compartida de formularios.

Variante (SCN-14): reemplazar las 5 funciones locales por `import { Field } from "@/components/ui/field"` (mismas props `label/hint/required`; `htmlFor` o control único), y cada `<label>`+`<Input>` por `Field`; la regla `no-restricted-imports` ya prohíbe `form-kit`: añadir una `no-restricted-syntax` sobre `FunctionDeclaration[id.name=/^(Field|FormField)$/]` fuera de `components/ui/field.tsx`.

Variante (CMB2-11): reemplazar por `Field` (con `error`, `required`) igual que el alta; el «Total» destacado va como `Field` con valor `font-semibold`, no con `Label text-lg`.

Variante (CMB1-12): `Field label="Notas (opcional)" htmlFor=…` (y lo mismo con Faena y período) como ya hace `control/importar/import-wizard.tsx:131-139`.

Variante (SCN-38): `<Field label="Notas (opcional)"><Input … /></Field>` (genera la asociación).

Variante (ADM-21): `Field` (con `error` y `helper="Mínimo 8 caracteres"`) para los tres campos; `error` usa `--color-danger-ink` por construcción; usar `PageContainer width="form"` en lugar del `max-w-lg` local.

Variante (ADM-22): `Field` con `Select`/`Input` (id y `htmlFor` correctos); toast de éxito con el destinatario («Invitación enviada a x@y.cl»); `role="alert"` en el error; quitar «(R7)»; `requirePermission("admin:users")` + `/forbidden`; `Breadcrumbs` como el resto de `/admin`.

**Novedad:** Ya reportado en parte — SCN-14: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `copec-sync-status.tsx`, `vehicle-form.tsx`, `tae-import-report-form.tsx`, `transfer-equipment-list.tsx`; «sigue vigente»); las 5 copias de `Field` y el resto Nuevo. El resto: Nuevo.

**Origen:** ADQ-17, SCN-14, CMB2-11, CMB1-12, SCN-38, ADM-21, ADM-22
