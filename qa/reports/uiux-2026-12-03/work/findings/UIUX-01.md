# UIUX-01 — Los formularios `useActionState` no atrapan el rechazo de la acción: sin conexión, el error boundary reemplaza la pantalla y se pierde lo tecleado (Bodega, TI, Recepción, Entrega, Solicitud)

Severidad: High · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 630-669._

---

#### UIUX-01 — Los formularios `useActionState` no atrapan el rechazo de la acción: sin conexión, el error boundary reemplaza la pantalla y se pierde lo tecleado (Bodega, TI, Recepción, Entrega, Solicitud)

**Severidad:** High

**Regla incumplida:** Prioridad: integridad de datos / UX en mala conectividad (punto 8 del encargo: «que no se pierda lo tecleado al fallar la red»); contrato de `useOperation` (`lib/hooks/use-operation.ts`)

· punto 8 del encargo (interfaces de faena: mala conectividad, que no se pierda lo tecleado al fallar la red) · AGENTS.md «Form Operation Pattern» (`useActionState` para `<form action>`) · `lib/hooks/use-operation.ts` (su propio comentario describe el problema)

**Rutas afectadas:** `/bodega` (hoja «Registrar movimiento»: Ajuste, Baja o merma, Conteo físico), `/bodega/guias/[id]/editar`, `/ti/asignaciones`, `/ti/activos`, `/ti/activos/[id]`, `/ti/bajas`, `/ti/mantenciones`, `/ti/licencias`, `/ti/accesos`, `/ti/garantias`, `/ti/tickets/[id]`, `/flota/conductores`, `/flota/[id]/flota` (vencimientos, contrato, uso personal, documentos), `/flota/monitoreo` (OnWay)

Además (ADQ-27): `/recepcion/nueva`, `/entregas` (hoja «Registrar entrega»), `/solicitudes/nueva`, `/solicitudes/[id]`

**Archivo y líneas:**
`app/(app)/bodega/adjust-panel.tsx:42-54`; `app/(app)/bodega/discard-panel.tsx:49-60`; `app/(app)/bodega/physical-inventory-panel.tsx:57-71`; `app/(app)/bodega/guias/guide-form.tsx:72`; `app/(app)/ti/asignaciones/assignment-sheet.tsx:82-96`; `app/(app)/ti/asignaciones/return-sheet.tsx:64`; `app/(app)/ti/asignaciones/transfer-sheet.tsx:69`; `app/(app)/ti/bajas/retirement-sheet.tsx:75`; `app/(app)/ti/mantenciones/maintenance-sheet.tsx:54`; `app/(app)/ti/activos/asset-form-sheet.tsx:42`; `app/(app)/ti/licencias/license-sheet.tsx:64`; `app/(app)/flota/conductores/driver-license-sheet.tsx:170`; `app/(app)/flota/[id]/vehicle-expiries-sheet.tsx:79`; `app/(app)/flota/[id]/flota/change-contract-sheet.tsx:59`; `app/(app)/flota/[id]/flota/personal-use-sheet.tsx:48` (15 verificados; `grep -rl useActionState` lista 29 archivos en las cuatro áreas y ninguno tiene `try/catch` alrededor de la acción)

Además (ADQ-27): `app/(app)/recepcion/receipt-form.tsx:103` (`useActionState(registerReceiptAction…)` sin envoltorio), `app/(app)/entregas/delivery-form.tsx:136-153` (el envoltorio `async (prev, formData) => { const result = await registerWorkerDeliveryAction(…)` no tiene `try/catch`), `app/(app)/solicitudes/use-request-form.ts:257-260` (cuatro `useActionState`); frente a `lib/hooks/use-operation.ts:81-97` («el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito»); `app/(app)/error.tsx` y `app/(app)/entregas/error.tsx` como destino de la excepción.

**Evidencia:** [sólo estático]
```
// adjust-panel.tsx:42-43 (igual en las otras 14)
const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
  const result = await adjustStockAction(prev, formData)   // sin try/catch
```
El propio repositorio documenta el defecto y lo resolvió sólo en `useOperation`: `use-operation.ts:82` «el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito». Las acciones de arriba no pasan por ese hook.

Evidencia adicional (ADQ-27): [sólo estático] (no se reprodujo: exige enviar el formulario con la red caída). En React 19 una acción que lanza —el caso típico es `fetch failed` sin conexión— se propaga al `error.tsx` más cercano, que desmonta el formulario; «Intentar de nuevo» (`reset`) lo remonta vacío. `useOperation` ya resuelve esto (devuelve `offline` y deja el formulario montado) y el módulo de Combustible tiene borrador y cola sin conexión (`components/combustibles/field-load/use-field-draft.ts`, `components/pwa/offline-banner.tsx`), pero los tres formularios con más uso en faena no.

**Impacto concreto:** el bodeguero en faena (señal intermitente) que pulsa «Registrar ajuste», «Registrar baja» o «Cerrar conteo» y pierde la red en ese instante recibe la pantalla de error de la página, no un aviso en la hoja. En el conteo físico (hasta cientos de cantidades tecleadas en estado local) se pierde todo lo contado desde el último «Guardar borrador»; en TI se pierde un acta de entrega con fotos ya subidas (que además se descartan, ver OPE-14).

También (ADQ-27): el bodeguero que digita 12 líneas de recepción o de entrega con una señal intermitente ve «Algo salió mal» y pierde todo; no hay estado «sin conexión, reintenta» ni borrador local, y la recepción registra stock (no se puede «rehacer» sin riesgo de duplicar si el primer envío sí llegó).

**Corrección:** capa compartida. Un hook `useFormAction` (o extender `useOperation` con una variante para `<form action>`) que envuelva la acción en `try/catch`, devuelva `{ ok:false, offline:true, message:"Sin conexión…" }` y deje el formulario montado; reemplazar el `useActionState(async …)` crudo en los 29 archivos. Mientras tanto, cada panel de bodega debe atrapar el rechazo igual que lo hace `run()`.

Variante (ADQ-27): envolver la acción de `useActionState` en un `try/catch` compartido (`runFormAction` en `lib/hooks/`, el mismo `isOfflineFailure` de `useOperation`) que devuelva `{ ok:false, message:"Sin conexión: tus datos siguen aquí, reintenta" }`; añadir `OfflineBanner` y persistir en `sessionStorage` las cantidades de `ReceiptForm`/`DeliveryForm` (patrón de `use-field-draft.ts`); […]

**Novedad:** Nuevo

**Origen:** OPE-01, ADQ-27
