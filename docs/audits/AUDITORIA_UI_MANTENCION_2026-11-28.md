# Auditoría UI/UX de Mantención — 2026-11-28

- **Commit y rama:** `52442405c` en `main` (sólo lectura; ningún archivo rastreado se modificó).
- **Fecha:** 2026-11-28.
- **Comandos y pasadas:** `npm run typecheck` pasa · `npm run lint` pasa · vitest de los 112 archivos de test del módulo (`components/mantencion`, `app/(app)/mantencion`, `app/(mecanico)`, `app/(print)/mantencion`) y de las guardas `chart-guard`, `modal-alto-estable`, `design-tokens-contrast`, `mantencion-*-ui` pasa (3.231 pruebas) · `npm run test` completo, `npm run test:pglite` y `npm run test:e2e` no ejecutados (preferencia del usuario de verificación proporcional; los cubre el CI antes del deploy) · navegador: base E2E desechable `bodega_e2e_uimant` con `next dev` propio, 69 rutas × 1440/1280/390/360, roles jefe_mantencion, supervisor_mantencion, admin_contrato, jefa_chome, mecánico (PWA con PIN) y sin permisos del módulo, con consola, red, desborde, axe WCAG 2.2 A/AA, teclado y 8 tareas cronometradas: 0 errores de consola, 0 respuestas ≥400, 31 hallazgos reproducidos (fusionados abajo); capturas, tareas y resumen por ruta en `audit/mantencion-ui-2026-11-28/` (`tareas-y-rutas.md`) · regresión de los 6 informes previos: 71 abiertos (fusionados abajo, con su ID original entre paréntesis) y 56 cerrados verificados · no se pudo probar: arranque en frío sin red de la PWA (el service worker sólo se registra en build de producción), lector de pantalla real, subida de archivos a los importadores.
- **Skills:** `allopze-ui-ux`, `web-ai-slop` y `react-doctor` (leídas desde `.claude/skills/` por los agentes de lectura); `impeccable` no se invocó. `PROMPT-reajuste-panel-mantencion.md` ya no existe: el reajuste del Panel está fusionado (acf730efe) y el Panel se auditó como cualquier pantalla.

Hallazgos: 269 — Critical 1 · High 11 · Medium 99 · Low 140 · Informational 18. UI-NP-35 se agregó el 2026-11-29 a partir de `/impeccable critique` del mockup.

## Critical

### UI-EQ-1 — «Nuevo equipo» con un código o patente que ya está en la flota sobrescribe en silencio la identidad del vehículo, puede trasladarlo de faena y dice «Equipo X creado.»
- **Severidad · Categoría · Tamaño:** Critical · Bug · L
- **Dónde:** /mantencion/equipos/nuevo, rol `mant:equipment:manage` (con `flota:transfer` además traslada), pantalla todas; `components/mantencion/jefatura/equipos/equipment-form.tsx:87-121`, `app/(app)/mantencion/equipos/actions.ts:93-110`, `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:83-88`, `lib/services/mantencion/equipment.ts:154-183,250`, `lib/services/mantencion/equipment-resolve.ts:673-690`
- **Evidencia (leído en código):**
  ```
  // equipment-resolve.ts:683  (código O patente que calza => incorpora ese vehículo)
  const candidate = codeHits[0] ?? plateHits[0] ?? null
  // equipment.ts:183  (origin "create": se pisan code, plate, type, brand, model, year de fuel_vehicles)
  await tx.update(fuelVehicles).set({ ...(origin === "fleet" ? fleetSafe : sharedWithoutWorksite), updatedAt: now })...
  // equipment.ts:154  (otra faena => transferVehiclesTx)   equipment.ts:250  message "El vehículo ya estaba en la flota..." (se descarta)
  // actions.ts:109   redirect(`${vehicleFichaHref(vehicleId, "mantencion")}?creado=1`)
  // equipment-detail-view.tsx:86   toast.success(`Equipo ${data.code} creado.`)
  ```
- **Impacto concreto:** quien escribe un código de un vehículo que ya existe (la página y «Agregar equipos» lo invitan: «Si ya está en la flota, se incorpora sin duplicarlo») no ve el vehículo existente ni qué se va a cambiar. Los datos del formulario ganan sobre el padrón compartido con Flota, Combustible, GPS y Copec (código, patente, tipo, marca, modelo, año) y, si la faena elegida difiere, el equipo se traslada con el motivo «Incorporación a Mantención de equipos». Un código tecleado con patente de otro vehículo incorpora ese vehículo y le cambia el código. El mensaje del servicio se pierde por el `redirect` y el toast dice «creado». El importador sí lo prohíbe (`equipment-import.ts:164-176`, «la planilla no cambia el tipo / la patente / la faena») y «Incorporar desde la flota» conserva la marca; sólo este formulario pisa. Queda rastro en el historial del equipo y en auditoría, pero nadie lo ve. Es Critical porque la UI induce a guardar un dato errado sobre el padrón compartido; antes de corregir, revisar `mant_equipment_history` con resumen «Equipo incorporado a la mantención desde la flota · …».
- **Corrección:** (1) al salir del campo «Código interno» (y «Patente») consultar si calza con un vehículo de la flota y mostrar un `Callout` «KA-115 ya está en la flota (Santa Fe · Camión · DZTH-66). Se incorporará a Mantención; sus datos de flota no cambian.» con los campos de identidad y la faena bloqueados y el enlace «Trasladar equipos»; (2) en el servicio, para `origin: "create"` aplicar el mismo `fleetConflicts` del importador (rechazar si tipo/patente/faena/código difieren) en vez de sobrescribir; (3) `redirect` con `?incorporado=1` y toast «KA-115 ya estaba en la flota: se incorporó a Mantención.» Pregunta cerrada: «¿Al incorporar por «Nuevo equipo» un vehículo que difiere de la flota debe rechazarse como en la importación (recomendado) o puede trasladarse/sobrescribirse como hoy?»
- **Fuera de UI:** servidor — `applyCreate`/`resolveEquipment` (conflictos con la flota) y `createEquipmentAction` (parámetro del redirect). Sin esquema ni permisos.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-1)

## High

### UI-PAN-1 — Los atajos «Próximos N días» dicen incluir las vencidas, pero descartan las vencidas sin fecha estimada (y las cifras de la tira no lo avisan)
- **Severidad · Categoría · Tamaño:** High · Bug · L
- **Dónde:** `/mantencion/panel?pestana=planificacion`, roles con `mant:records:view_*`, escritorio y móvil; `lib/services/mantencion/looker/planning.ts:92-99` y `:105-116`, `planning-estimate.ts:69-71`, `components/mantencion/panel/looker/planning-date-filter.tsx:67-78`, `filter-hrefs.ts:164-187`
- **Evidencia (leído en código y reproducido):**
  ```
  // planning.ts matchesDateRange
  const date = filters.dateField === "ultima" ? row.lastDate : row.estimatedDate
  if (!date) return false          // con algún extremo activo, sin fecha estimada = fuera
  // planning-estimate.ts: sin lecturas en 30 días -> { estimatedDate: null, note: "Sin lecturas suficientes…" }
  // planning-date-filter.tsx: eyebrow="Atajos (incluyen las vencidas)"
  ```
  `counts` se calcula DESPUÉS de filtrar por fecha (`buildPlanningData`, `counts.total = rows.length`), así que «Vencidas» también pierde esas filas. Los tests (`planning.test.ts:205-209`) sólo cubren vencidas CON `estimatedDate`.
  Reproducido: sin filtro `controlados 114 · vencidas 5 · próximas 20 · al día 67`; con «Próximos 7 días» (`fecha_hasta=2026-12-05`) `controlados 2 · vencidas 0 · próximas 2` (30 días `7 · 0 · 3`; 90 días `16 · 0 · 3`; en km `12 · 0 · 1 · 7` pasa a `1 · 0 · 0 · 1` con 90 días) y las dos filas que sobreviven en horas (WA-3604 «≈ 28-11-2026», UD-1187 «≈ 03-12-2026») son las únicas con fecha estimada; la columna «Estimación GPS» está en «—» para las vencidas — captura `audit/mantencion-ui-2026-11-28/tareas/T6-proximos-7-dias-h.png` (contra `audit/mantencion-ui-2026-11-28/tareas/T6-h-sin-filtro.png`)
- **Impacto concreto:** un equipo vencido por la lectura oficial pero sin lecturas en los últimos 30 días (justo el que nadie está actualizando) desaparece de la tabla, de los dos gráficos y del conteo «Vencidas» en cuanto se pulsa «Próximos 7/30/90 días». La jefatura lee «3 vencidas» y hay 6: planifica sin los más atrasados. El rótulo del atajo promete lo contrario. Con «Próximos 7 días» la tira pasó de 5 vencidas y 20 próximas a 0 y 2 (tarea «qué preventivas vencen esta semana»): también se pierden casi todas las próximas.
- **Corrección:** con `dateField === "proxima"`, aceptar siempre las filas con `remaining <= 0` aunque `estimatedDate` sea `null`; las demás filas sin fecha (sin lecturas o sin pauta) no entran, pero la tira debe decir «N equipos sin fecha estimada no entran en este rango» (texto bajo la tira, sólo con rango activo). Agregar el caso `remaining: -500, estimatedDate: null` a `planning.test.ts`. Si no se corrige de inmediato, el rótulo del grupo debe decir «Atajos (sólo equipos con fecha estimada)». Pregunta cerrada: «¿Las vencidas y próximas sin fecha estimada entran siempre a los atajos (A) o se separan en una fila «Sin fecha estimada (N)» bajo la tabla (B)?»
- **Fuera de UI:** servidor — `matchesDateRange` y `buildPlanningData` (conteo de excluidos).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-1)

### UI-OT-10 — «Fecha y hora de ingreso/salida/recepción» no queda asociada al control: el nombre accesible es «Fecha» y «Hora»
- **Severidad · Categoría · Tamaño:** High · Error · M
- **Dónde:** /mantencion/ot/[id] → «Registrar ingreso», «Registrar salida», «Recibir equipo», «Dar conformidad», roles `jefe_mantencion`, `mecanico`, `admin_contrato`, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:262-264,507-509,567-569`; primitiva `components/ui/date-time-picker.tsx:60-90`, `components/ui/field.tsx:144-148`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:262-263
  <Field label="Fecha y hora de ingreso" htmlFor="ot-entry-at" required>
    <DateTimePicker id="ot-entry-at" value={entryAt} onChange={setEntryAt} />
  // date-time-picker.tsx: los ids reales son `${id}-date` y `${id}-time`; las etiquetas internas son aria-label="Fecha" / "Hora"
  // y sólo se reenvía `aria-describedby`; el `aria-labelledby` que Field inyecta (field.tsx:146-148) se descarta.
  ```
- **Impacto concreto:** el `<label for="ot-entry-at">` no apunta a ningún elemento (WCAG 1.3.1, 4.1.2). Un lector de pantalla anuncia dos campos sueltos «Fecha» y «Hora» y el clic en la etiqueta no enfoca nada; el error de campo tampoco queda enlazado. Es el campo principal de las cuatro etapas de la OT.
- **Corrección:** en `DateTimePicker`, envolver en `role="group"` con `aria-labelledby` (el que inyecta `Field`) y nombrar las partes con la etiqueta: «Fecha de ingreso» / «Hora de ingreso» (prop `label` o derivada); alinear los ids con `htmlFor`. Comparten la primitiva: Combustibles (`otro-dia.tsx`, `cycle-workbench.tsx`), TI (tres hojas de asignaciones) y Prevención (`plan-detail.tsx`, `cgrd-workbench.tsx`, `re20/fields.tsx`).
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-NP-1 — «Anular nota» es la única acción de una nota «En compra» y el servidor siempre la rechaza
- **Severidad · Categoría · Tamaño:** High · Bug · L
- **Dónde:** `/mantencion/notas-pedido/[id]`, rol jefe_mantencion / supervisor_mantencion / admin_contrato (`mant:np:manage`), pantalla todas; `lib/services/mantencion/parts-notes/transitions.ts:52-56,76-86,157,238-248`, `components/mantencion/jefatura/notas-pedido/note-header-actions.tsx:54-58,88-103`, `lib/services/mantencion/parts-notes/query.ts:216`, `lib/__tests__/np-transiciones-pglite.test.ts:68-69`
- **Evidencia (leído en código):**
  ```
  anular: { ... from: ["enviada","aceptada","en_espera","en_gestion","en_compra","recibida_parcial"], to: "anulada", reason: true ... }
  expect(allowedNoteActions("en_compra", manage, open)).toEqual(["anular"])
  // assertNoteCanBeVoided:
  if (item.resolution === "en_compra" && !allPurchasesDead(liveness))
    throw new NoteRefusal(`«${item.description}» tiene una compra en curso: anula esa solicitud antes de anular la nota ${code}.`)
  ```
- **Impacto concreto:** Aceptar una nota la manda sola a compra (D30), así que el estado normal después de «Aceptar y enviar a compra» es `en_compra`, y ahí el encabezado ofrece sólo «Anular nota». La persona abre el diálogo, escribe un motivo de 5 letras, confirma y recién ahí lee que debe anular antes la solicitud (que el diálogo no enlaza ni nombra). Lo mismo con `recibida_parcial` y con cualquier nota que tenga una línea «desde stock». Una nota aceptada por error no se puede deshacer desde su propia ficha y el botón induce a creer que sí.
- **Corrección:** que `getPartsNote` calcule el impedimento (línea apartada del stock o compra viva, el mismo `assertNoteCanBeVoided` en modo lectura) y lo entregue junto a `actions`; la UI muestra «Anular nota» deshabilitado con el motivo visible bajo el botón: «Tiene una compra en curso (SOL-0123): anula esa solicitud primero» con el código como enlace a `/solicitudes/<id>` (o a la reserva a liberar en la OT). Mínimo: que `description` del diálogo `anular` diga el requisito antes de pedir el motivo. Pregunta de producto: ¿«Anular nota» con compra viva debe anular él mismo la solicitud (A) o seguir exigiendo hacerlo antes en Solicitudes (B)?
- **Fuera de UI:** servidor — `getPartsNote`/`allowedNoteActions` reciben el hecho «reserva o compra viva» (hoy el test fija `en_compra → ["anular"]`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-1)

### UI-NP-2 — `parseQty` lee «1.500» como 1,5 mientras el formulario de nueva nota y la PWA lo leen como 1.500
- **Severidad · Categoría · Tamaño:** High · Bug · S
- **Dónde:** `/mantencion/notas-pedido/[id]` (Reservar de bodega), `/mantencion/ot/[id]` (Liberar, registro web con reservas), rol jefatura, pantalla todas; `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:339-342`, `note-line-actions.tsx:41`, `ot-parts-overview.tsx:29`, `record-stock-parts.ts:36,58,78,88`; contraste `new-note-draft.ts:170-174`, `lib/mantencion/normalize.ts:118-126`
- **Evidencia (leído en código):**
  ```
  parseQty:            Number(text.trim().replace(",", "."))             // «1.500» → 1.5
  parseLocaleNumber:   «40.312» → 40312 (punto de miles)                 // usado por Nueva nota y la PWA
  ```
- **Impacto concreto:** el mismo número escrito da cifras distintas según la pantalla. Quien reserva o libera «1.000» (mil unidades de un consumible) obtiene 1 y el diálogo no marca error si hay stock; sólo queda la frase «Reservas 1 de 1.000: el saldo (999) queda como una línea pendiente nueva», que se lee tarde. En el registro web, `stockLineMax`/`capStockQuantity` calculan con la misma interpretación errónea.
- **Corrección:** hacer que `parseQty` use `parseLocaleNumber` (devolver 0 si es `null`/`"invalid"`) y que `qtyInputText` siga escribiendo con coma; cubrir «1.500», «1,5», «1.500,5» en `parts-notes-inbox.test.tsx`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-FIC-1 — «Dado de baja» desactiva el vehículo en toda la plataforma, el texto sólo habla de la app del mecánico y se guarda sin confirmar
- **Severidad · Categoría · Tamaño:** High · Poco intuitivo · M
- **Dónde:** /flota/[id]/mantencion (modo «Editar plan de mantención»), rol `mant:equipment:manage`, escritorio y móvil; `components/mantencion/jefatura/equipos/equipment-status-fields.tsx:21-39`, `components/mantencion/jefatura/equipos/equipment-plan-form.tsx:80-85`, `lib/services/mantencion/equipment.ts:349-360`
- **Evidencia (leído en código):**
  ```
  // equipment-status-fields.tsx:38
  helper="El equipo deja de aparecer en la app del mecánico; sus registros se conservan."
  // equipment.ts:351
  await tx.update(fuelVehicles).set({ isActive: false, updatedAt: now }).where(eq(fuelVehicles.id, vehicleId))
  ```
- **Impacto concreto:** marcar «Dado de baja» y «Guardar cambios» deja inactivo el vehículo en Flota (estado «Inactivo»), sale de los selectores de Combustible y OT, y nadie confirma. La jefatura de mantención cree que «saca el equipo de la app» y puede apagar sin querer un camión que Operaciones sigue usando. Un teléfono sin señal con un registro en cola de ese equipo tampoco recibe aviso. Reactivar existe (radio «Activo») pero no se dice.
- **Corrección:** al guardar con `retired` cambiando de false a true, abrir `ConfirmDialog variant="destructive"` con título «¿Dar de baja KA-115?» y texto «El vehículo queda inactivo en toda la plataforma (Flota, Combustible, órdenes de trabajo y app del mecánico). Sus registros se conservan. Puedes reactivarlo desde esta misma pantalla.» y el motivo ya escrito a la vista. Cambiar el helper de `eq-retiredReason` al mismo texto corto. Pregunta cerrada: «¿La baja desde Mantención debe desactivar el vehículo en toda la plataforma (hoy) o sólo en Mantención?» (si es B, toca servidor: separar `mant_equipment_profiles` de `fuel_vehicles.is_active`.)
- **Fuera de UI:** ninguno para el diálogo y el texto; servidor sólo si se decide B.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-1)

### UI-APP-1 (EQ-5) — Teclear una lectura de 5 o más dígitos deja el campo en «Lectura inválida» (regresión de un arreglo previo)
- **Severidad · Categoría · Tamaño:** High · Bug · M
- **Dónde:** `/m/mantencion` (paso «Lectura» de preventiva y correctiva, y «Registrar ingreso a taller» de la OT), rol Mecánico, pantalla móvil. Mismo defecto en el PC: registrar desde la OT y diálogos de ingreso (`/mantencion/ot/[id]`, jefatura). `lib/mantencion/format.ts:57-103` (en especial 84-89), `components/mantencion/app/step-lectura.tsx:55-58`, `components/mantencion/app/ot-entry-form.tsx:131-132`, `components/mantencion/jefatura/ot/record/record-step-lectura.tsx:150-158`, `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:281`
- **Evidencia (reproducido):**
  ```
  // step-lectura.tsx:55-58 — el campo muestra el texto con miles y recibe de vuelta ese mismo texto + la tecla nueva
  <input id="lect" inputMode="decimal" value={typed.text} …
    onChange={(event) => dispatch({ type: "patch", patch: { readingText: parseReadingInput(event.target.value).stored } })} />
  // format.ts:84-89 (commit 09416506a, EQ-5) — «4.0312» no agrupa de a tres
  } else if (THOUSANDS_GROUPS.test(cleaned)) { integerPart = cleaned } else { return invalid }
  ```
  Reproducido: con `Intl.NumberFormat("es-CL")`, `4031` se pinta «4.031»; al teclear el 5.º dígito el campo recibe «4.0312» y `parseReadingInput` devuelve `{ invalid: true, text: "4.0312" }`. Lo mismo con 6 y 7 dígitos («1.23456»). Los tests de `format.test.ts` sólo prueban el valor completo («40312») o «5.4005» como inválido, nunca el tecleo dígito a dígito (`fireEvent.change` con el número entero).
- **Impacto concreto:** Todo odómetro de camión (≥10.000 km) y todo horómetro de 5 dígitos, que son casi todas las lecturas, muestra «Lectura inválida: revisa los puntos y comas.» desde el 5.º dígito, con el número deformado («4.0312»). No guarda un dato errado, pero la tarea principal del paso se vuelve confusa: un mecánico con baja alfabetización no sabe que debe borrar el punto del medio. El mismo problema afecta a quien registra desde el PC.
- **Corrección:** Distinguir tecleo de pegado: en el `onChange` de los cuatro campos, si `next` empieza con el texto formateado actual (`typed.text`), guardar `typed.stored + next.slice(typed.text.length)` y recién entonces llamar a `parseReadingInput`; dejar `invalid` sólo para lo pegado o editado en medio. Lo natural es un helper único en `lib/mantencion/format.ts` (p. ej. `readingFromTyping(previous, next)`) y usarlo en los cuatro sitios; agregar un test que teclee «4», «0», «3», «1», «2» uno por uno. Declarar el uso compartido: preventiva/correctiva de la app, «Registrar ingreso» de la app, registrar desde el PC y diálogos de OT de jefatura.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-2 (APP-10) — El botón «atrás» de Android saca de la app en pleno registro: las pantallas y hojas no tienen entrada en el historial
- **Severidad · Categoría · Tamaño:** High · Poco intuitivo · M
- **Dónde:** `/m/mantencion`, rol Mecánico, pantalla móvil (PWA instalada). `components/mantencion/app/mant-app.tsx:27,52,180-196`, `components/mantencion/app/dialog.tsx:203-260` (`Sheet`), `components/mantencion/app/flow-screen.tsx:110` (`back`). La única llamada a `history` en el alcance es `use-correction-link.ts:37` (`replaceState` para limpiar `?corregir=`); no hay `pushState` ni `popstate`.
- **Evidencia (leído en código y reproducido):**
  ```
  type Screen = { name: "home" } | { name: "flow"; draft: FlowDraft } | { name: "done"; itemId: string }
  const [screen, setScreen] = useState<Screen>({ name: "home" })   // el paso vive en el reductor, la hoja en useState: ninguno toca la URL
  ```
  `grep -rn "popstate\|pushState"` sobre `components/mantencion/app` y `lib/mantencion/client` (sin tests) no devuelve nada.
  Reproducido: en el paso 3 de una preventiva el botón «Paso anterior» vuelve al paso 2, pero `page.goBack()` (el atrás de Android) no retrocede un paso: abandona la página del flujo (en la prueba, a `about:blank`, porque la app no había apilado ninguna entrada); el borrador queda guardado («Preventiva sin terminar · Seguir») y la persona no lo sabe hasta volver (`pwa-r1.mjs`) — captura del borrador intacto `audit/mantencion-ui-2026-11-28/app/r1-tras-recargar.png`
- **Impacto concreto:** El gesto o botón «atrás» es lo primero que toca un mecánico. En el paso 3 de 5 de una preventiva, «atrás» no vuelve al paso 2: cierra la app (o vuelve a la pantalla de Entrar). Con una hoja abierta (OT, taller, observación) pasa igual. El borrador sí queda guardado (`pagehide` y `visibilitychange` hacen `flush`), pero la persona cree que perdió el registro y vuelve a empezar o descarta.
- **Corrección:** Un efecto en `MantApp` que haga `history.pushState` al entrar a `flow`/`done` y al abrir una hoja o diálogo, y un `popstate` que ejecute lo mismo que el botón de arriba: en el flujo `back()` (o `requestExit` en el primer paso, que ya guarda el borrador), en hojas y diálogos su `onClose`/`onCancel` (respetando `useSheetGuard`). Estado inicial `replaceState` con `{ screen: "home" }` para que «atrás» desde Inicio siga saliendo de la app.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-3 — Una foto quitada o repetida se borra del teléfono antes de que el borrador guardado deje de referenciarla, y «Firmar y guardar» no comprueba que las fotos existan
- **Severidad · Categoría · Tamaño:** High · Bug · M
- **Dónde:** `/m/mantencion`, pasos «Fotos» y «Equipo», rol Mecánico, pantalla móvil. `components/mantencion/app/photo-slot.tsx:30-43,105`, `components/mantencion/app/step-equipo.tsx:30-37`, `lib/mantencion/client/drafts.ts:74-100` (autosave con 400 ms), `components/mantencion/app/mant-app.tsx:187` (`onResume` sin `dropMissingPhotos`), `components/mantencion/app/flow-screen.tsx:114-139` (`sign`), `lib/mantencion/client/sync-engine.ts:143-161`
- **Evidencia (leído en código):**
  ```
  // photo-slot.tsx:33-35 — se despacha el cambio (el guardado va 400 ms después) y se borra el blob viejo YA
  onChange(id)
  if (previous) void releasePhoto(previous)
  // flow-screen.tsx:123-129 — buildRecord no mira IndexedDB; el blob que falte se descubre al sincronizar
  const built = buildRecord(draft, { row, deviceId, appVersion, … })
  await commitRecord(newRecordItem({ …, photoIds: built.photoIds }), …)
  // sync-engine.ts:159-160
  await markRejected(item.id, "Faltan fotos en el teléfono. Corrige el registro y vuelve a sacarlas.", "photos")
  ```
- **Impacto concreto:** Entre `releasePhoto` y el autoguardado, el borrador en disco apunta a un blob que ya no existe. Si la app se cierra en esa ventana (batería, el sistema mata el proceso al volver de la cámara), al «Seguir» el paso dice «Lista» con un cuadro gris vacío (`usePhotoUrl` devuelve `null`), la foto nueva queda huérfana (se limpia a los 3 días) y el mecánico firma sin saberlo. Como `sign` tampoco valida los blobs, el registro queda «Por corregir» horas después, cuando ya no está junto al equipo para repetir la foto del filtro o del sticker. Sólo `draftFromRejected` aplica `dropMissingPhotos` (APP4-7); el camino «Seguir» no.
- **Corrección:** (1) Soltar los blobs sólo después de persistir el borrador que ya no los usa: llamar `await saver.flush()` antes de `releasePhoto` en `PhotoSlot` (quitar/repetir), `PhotoGrid` y `StepEquipo.confirm`. (2) En `onResume` pasar el borrador por `dropMissingPhotos`, como `fixRejected`. (3) En `sign()`, antes de `commitRecord`, `getPhotos(built.photoIds)`; si falta alguna, quitarla del borrador y volver al paso «Fotos» con «Falta la foto de los filtros usados.» (o «Falta al menos una foto.»).
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-10 — En la app, el borde naranja del campo «No realizado» mide 2,35:1 y los bordes de botones secundarios, chips y segmentos sin marcar 1,58:1 (WCAG 1.4.11)
- **Severidad · Categoría · Tamaño:** High · Error · S
- **Dónde:** `/m/mantencion`, paso «Pauta» (motivo) y todos los pasos (botones, chips, segmentos, selectores), rol Mecánico, pantalla móvil; `app/(mecanico)/mant-screens.css:47,72,76,127` (`.mot .inp`, `.tri button`), `app/(mecanico)/mant-app.css:79,109,113,152` (`#c9cfcc`)
- **Evidencia (leído en código):**
  ```
  mant-screens.css:76  .mot .inp { min-height: 48px; font-size: 15px; border-color: var(--or); }   /* --or = #f39200 */
  mant-app.css:79      .btns { ... border: 1px solid #c9cfcc; ...}   (igual en .chip, .seg button, .dbtn, .ivchips button, .tri button, .pinpad button)
  ```
  `#f39200` sobre blanco 2,35:1; `#c9cfcc` sobre blanco 1,58:1 y sobre `--bg` `#f5f7f6` 1,47:1. Los demás campos (`.inp`, `.search`, `.stepper`, `.lect`) usan `--gr` o `--ink` (≥8:1).
- **Impacto concreto:** El motivo es obligatorio para guardar un «No realizado» y es el único campo de texto de la app cuyo borde se pierde con sol (WCAG 1.4.11 pide 3:1 al límite de un campo; sólo tiene ese borde y un placeholder gris). Los botones sin marcar de los segmentos y los chips tampoco se distinguen del fondo `--bg` (1,47:1) aunque su texto sí cumple.
- **Corrección:** `.mot .inp { border-color: var(--ord); }` (`--ord` `#8a4b00` ya existe, mide 6,80:1 y hoy no se usa) o quitar la regla y dejar el `var(--gr)` del campo (con un acento naranja de 4 px a la izquierda si se quiere conservar la señal); los bordes de `.btns`, `.chip`, `.seg button`, `.tri button`, `.dbtn`, `.ivchips button` y `.pinpad button` pasan de `#c9cfcc` a `var(--mu)` (`#64696e`: 5,54:1 sobre blanco, 5,15:1 sobre `--bg`). Sin cambios de layout.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-10)

### UI-APP-37 — En dos hojas de la app el botón principal queda aplastado a 19 px y su texto se sale del botón («Enviar pedido», «Registrar salida de taller»)
- **Severidad · Categoría · Tamaño:** High · Bug · S
- **Dónde:** `/m/mantencion`, rol mecánico, móvil 390 y 360; hoja «Pedir repuestos» (`components/mantencion/app/parts-note-sheet.tsx:123`, botón «Enviar pedido») y hoja de la OT con la OT en taller (`components/mantencion/app/ot-sheet.tsx:242`, botón «Registrar salida de taller»); `app/(mecanico)/mant-app.css:162` (`.sheet`, flex en columna con `overflow:auto`), `:77` (`.btnp { height: 56px }`), `:72` (`.body > * { flex-shrink: 0 }`, el remedio que ya existe pero sólo en las pantallas del flujo)
- **Evidencia (reproducido):**
  ```
  /* mant-app.css:162 */ .sheet { … display: flex; flex-direction: column; gap: 14px; max-height: 92%; overflow: auto; }
  /* mant-app.css:77  */ .btnp  { width: 100%; height: 56px; … }
  /* mant-app.css:72  */ .body > * { flex-shrink: 0; }       /* sólo `.body`, no `.sheet` */
  ```
  Reproducido (`pwa-axe.mjs`, `pwa-notes.mjs`): `Enviar pedido box {"x":20,"y":739.3,"width":350,"height":19}` a 390 y `{"width":320,"height":19}` a 360; «Registrar salida de taller:19» frente a 52 de los demás botones de la hoja; el pill verde mide 19 px y la palabra «Enviar pedido» lo desborda — capturas `audit/mantencion-ui-2026-11-28/app/np3-enviar.png`, `audit/mantencion-ui-2026-11-28/app-390/03-pedir-repuestos-enviar.png`, `audit/mantencion-ui-2026-11-28/app-360/03-pedir-repuestos-enviar.png`, `audit/mantencion-ui-2026-11-28/app/ot-hoja.png`
- **Impacto concreto:** la acción que cierra el pedido de repuestos y la que registra la salida del equipo son las más difíciles de tocar de la pantalla (19 px contra los 52–56 px que pide `docs/mantencion/ESPECIFICACION.md:134`) y con guantes se falla; además parecen deshabilitadas o rotas.
- **Corrección:** en `mant-app.css`, `.sheet > * { flex-shrink: 0; }` (la misma regla de `.body > *`) o, más acotado, `.btnp { flex-shrink: 0; min-height: 56px }`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-37](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-37)

### UI-TRV-14 — El selector de fecha compartido no se puede usar con teclado: al abrir el calendario el foco se queda en el botón y las flechas no mueven nada
- **Severidad · Categoría · Tamaño:** High · Error · M
- **Dónde:** `/mantencion/ot` («Pedida desde/hasta»), `/mantencion/registros` («Desde/Hasta»), `/mantencion/notas-pedido` («Creada desde/hasta») y el diálogo «Registrar ingreso» de una OT (campo obligatorio «Entrega estimada*»), rol jefe_mantencion, escritorio; primitiva compartida `components/ui/date-picker.tsx:131-135`
- **Evidencia (reproducido):**
  ```
  // date-picker.tsx:131-135
  <PopoverContent className="w-auto p-0" align="start"
    // Prevent popover from stealing aria focus from trigger on open
    onOpenAutoFocus={(e) => e.preventDefault()}>
  ```
  Reproducido (`kb-date.mjs`): con el foco en «Entrega estimada» y Enter el calendario abre (`[role=grid]`) pero `document.activeElement` sigue en el botón; Tab va a «Cancelar» y «Cerrar», ArrowRight/ArrowDown no mueven nada y el Enter siguiente activa «Cerrar» (el diálogo se cierra sin fecha). En la lista de OT, Tab desde «Pedida desde» pasa a «Pedida hasta» y luego al contenido (`tabsFuera=30/30` en Registros) — captura `audit/mantencion-ui-2026-11-28/interact/_mantencion_ot__Pedida_desde.png`
- **Impacto concreto:** una persona que usa teclado (o lector de pantalla) no puede elegir ninguna fecha en jefatura; en «Registrar ingreso» no puede completar la OT porque la fecha es obligatoria y el campo no es un `<input>`. WCAG 2.1.1 (A).
- **Corrección:** quitar el `preventDefault` de `onOpenAutoFocus` y dejar que Radix lleve el foco al día seleccionado u hoy (react-day-picker navega con flechas y el `Popover` devuelve el foco al disparador con Esc); agregar a `components/ui/date-picker.test.tsx` un caso «Enter abre, ArrowRight mueve el foco, Esc lo devuelve al botón» y revisar los envoltorios (`ClearableDatePicker`, `DateRangePicker`, `DateTimePicker`). Primitiva compartida (tamaño M): `date-picker.tsx` lo importan 98 archivos `.tsx` sin pruebas, directo o por esos tres envoltorios: Prevención (42), Mantención (11), TI (9), Combustibles (9), Flota (7), Facturación (3), Bodega (3), Compras (2), Admin (2) y, de a uno, Solicitudes, Seguimiento, Recepción, Entregas, Contratos y `ExportDialog`; arreglarla corrige todos los módulos a la vez. Es la misma primitiva de UI-OT-10 (nombre accesible del `DateTimePicker`) y de UI-TRV-15 (contraste de los días vecinos): conviene un solo cambio.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

## Medium

### UI-PAN-2 — Preventivo y Correctivo no cuentan los registros firmados en la plataforma antes del 01-12-2026 y la pantalla no lo dice; «Hoy» sí los cuenta
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/panel?pestana=preventivo` y `?pestana=correctivo` (período por defecto «este mes»), todos los roles, todas las pantallas; `lib/services/mantencion/looker/preventive-checks.ts:151` y `:186`, `corrective-union.ts:96` y `:173`, `components/mantencion/panel/looker/corrective-panel.tsx:161`, `preventive-panel.tsx:91-95`; contraste con `lib/services/mantencion/indicators.ts:460-482` (sin corte)
- **Evidencia (leído en código):**
  ```
  // preventive-checks.ts (nativo)   gte(mantRecords.workDate, FORMS_CUTOVER_DATE)   // 2026-12-01
  // corrective-union.ts (registro)  gte(mantRecords.workDate, FORMS_CUTOVER_DATE)
  // corrective-panel.tsx:161  note="OT que ya entraron a taller y correctivas desde el corte; …"
  // indicators.ts loadRecordIndicators: cuenta todo registro vigente, sin FORMS_CUTOVER_DATE
  ```
- **Impacto concreto:** hoy es 28-11. Un mecánico cierra una pauta en la app el 26-11: «Hoy › Registros preventivos del período» la cuenta, pero «Preventivo» marca «Pautas cerradas 0» y «Sin pautas en el período», y la ficha del equipo no la muestra. Los registros nativos del 22 al 30 de noviembre quedan fuera de esas dos pestañas para siempre (los formularios los cubre el histórico sólo si alguien los importa). «Desde el corte» no dice qué corte ni qué fecha, y Preventivo no menciona la regla en ninguna parte.
- **Corrección:** en la nota de Correctivo y bajo la pregunta de Preventivo, texto final: «Hasta el 30-11-2026 cuentan los formularios importados; desde el 01-12-2026, los registros firmados en la plataforma. Un registro firmado antes de esa fecha se ve en Registros, no aquí.» (usar `FORMS_LAST_COUNTED_DATE` y `FORMS_CUTOVER_DATE` con `formatDate`, como `trinorma-sections.tsx:84-89`). Mostrarla sólo si el período toca noviembre o antes.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-2)

### UI-PAN-3 — La fecha estimada de Planificación nunca usa el GPS aunque la pantalla, el Excel y el informe de reajuste dicen que sí
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/panel?pestana=planificacion`, columna «Fecha estimada» y gráfico «Faltantes»; `lib/services/mantencion/looker/planning.ts:131-135` y `:36-44`, `lib/services/mantencion/fleet.ts:94`, `:171` y `:330`, `app/(app)/mantencion/equipos/page.tsx:46`, `lib/services/mantencion/looker/export-planning.ts` (nota «y, si es más nueva, la del GPS»)
- **Evidencia (leído en código):**
  ```
  // planning.ts
  const fleet = await loadFleet({ scope, today, ...(query.equipmentIds.length ? { vehicleIds: … } : {}) })   // sin includeGpsEstimate
  gps: row.gpsReading != null && row.gpsReadingAt ? { value: row.gpsReading, at: row.gpsReadingAt } : null
  // fleet.ts: gpsReading sólo se llena con options.includeGpsEstimate
  // equipos/page.tsx: includeGpsEstimate: canViewFleet
  ```
- **Impacto concreto:** la rama GPS de `estimateNextDate` es código muerto en el Panel. Un equipo con lectura oficial de hace 20 días y GPS al día se estima desde la lectura vieja (o sale «—» con «Sin lecturas suficientes en los últimos 30 días»), mientras «Equipos» sí usa el GPS: dos pantallas, dos fechas. La nota del Excel afirma algo que no ocurre.
- **Corrección:** pasar `includeGpsEstimate` a `loadFleet` en `loadPlanningData` sólo para quien tiene `flota:view` (calcular `can(session, "flota:view")` en `page.tsx`/`buildLookerExport` y llevarlo en `LookerContext`); sin el permiso, mantener hoy y quitar «o la del GPS» de las notas. Pregunta cerrada: «¿Se mantiene el GPS como ancla de la estimación (A) o se quita la mención en Excel y en el informe (B)?»
- **Fuera de UI:** servidor y permisos — `loadPlanningData`, `buildLookerExport`, `flota:view`.
- **Mockup:** sin cambio visual

### UI-PAN-4 (PAN4-7) — «Sin pauta o lectura» mezcla tres estados distintos y se llama de cuatro maneras; un equipo con pauta pero sin lectura o sin preventiva queda como «Sin pauta», y la causa sólo está en un `title` que en el teléfono no existe
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/panel?pestana=planificacion`, todos los roles, todas las pantallas; `components/mantencion/panel/looker/planning-summary.tsx:26`, `planning-tables.tsx:162-169`, `lib/services/mantencion/looker/planning-rules.ts:22-35`, `filter-chips.ts:7-12`, `lib/mantencion/status.ts:56`, `lib/mantencion/format.ts:147-155`
- **Evidencia (leído en código):**
  ```
  // planning-summary.tsx   label: "Sin pauta o lectura", secondary: "no se puede calcular"
  // planning-rules.ts      PLANNING_STATE_NAME.sin_dato = "Sin dato"            (columna Estado)
  // planning-tables.tsx    row.next == null ? "Sin pauta" : …  title="Sin pauta o sin preventiva"
  // status.ts              sin_preventiva -> remaining: null, nextReading: null   (tiene pauta y lectura)
  // format.ts              EQUIPMENT_STATE_LABEL.sin_preventiva = "Sin información de preventiva"
  ```
  `PlanningRow.state` ya trae el estado real (`planning.ts:66`) y `planningStateOf` lo ignora.
  `planning-tables.tsx:165-166`: `<TableCellNum … title={row.next == null ? "Sin pauta o sin preventiva" : undefined}>` y `{row.next == null ? "Sin pauta" : numberText(row.next, unit)}`; el estado real está en `planningStateOf(row)` (`:136`) y no se usa.
- **Impacto concreto:** un camión con pauta, 180.000 km y ninguna preventiva registrada (probablemente el más atrasado) aparece como «Sin pauta» en «Próxima a los», «Sin dato» en «Estado» y dentro de «Sin pauta o lectura» en la tira; «Hoy» y «Equipos» lo llaman «Sin información de preventiva». Quien lee la tira cree que falta cargar la pauta, cuando falta la preventiva de partida. Además cae fuera de cualquier filtro de fechas (UI-PAN-1). La causa real sólo aparece al pasar el cursor sobre la celda y, en un teléfono, nunca.
- **Corrección:** en la tabla y en la tarjeta móvil mostrar `EQUIPMENT_STATE_LABEL[row.state]` en «Estado» y «Próxima a los» («Sin información de preventiva», «Sin lecturas», «Sin pauta»); renombrar la cifra de la tira y el chip a «Sin cálculo» con `secondary` «sin pauta, lectura o preventiva»; corregir el `title` de «Faltan» a «Sin pauta, sin lectura o sin preventiva».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-4)

### UI-PAN-5 — «Saber qué preventivas vencen esta semana» no tiene un camino directo: no hay «Esta semana», «Próximas» no es una ventana de tiempo y hay que repetirlo por unidad
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** `/mantencion/panel` (Hoy) y `?pestana=planificacion`, jefatura de mantención, escritorio; `components/mantencion/panel/looker/planning-date-filter.tsx:15-23` y `:67-78`, `planning-summary.tsx:24`, `lib/services/mantencion/looker/filter-hrefs.ts:164-187`, `components/mantencion/jefatura/panel/panel-today.tsx:45-86`
- **Evidencia (leído en código):**
  ```
  // upcomingPresets: "Este mes" | "Mes siguiente" | "Próximos 3 meses" | "Próximos 12 meses"
  // DATE_SHORTCUT_DAYS = [7, 30, 90]   // sólo fijan fecha_hasta: entran TODAS las vencidas, de cualquier antigüedad
  // planning-summary.tsx  "Próximas": `dentro del ${NEXT_THRESHOLD*100} % final`  (15 % del intervalo, no calendario)
  // PanelToday: órdenes por asignar, equipos en taller, registros por revisar, notas de pedido; ninguna cifra de preventivas por vencer
  ```
- **Impacto concreto:** camino real: Panel › Planificación › «Próximos 7 días» (3 pasos) y recién ahí hay una tabla que mezcla lo vencido hace meses con lo que vence esta semana; para separarlas hay que ordenar «Fecha estimada» e ignorar las filas «desde ≈…», o fijar a mano un rango hoy…hoy+6 en `PeriodControl`. «Próximas» sirve de poco como respuesta: un equipo de uso intenso puede vencer en 3 días y figurar «Al día». Camiones (km) y máquinas (h) son pestañas de unidad: hay que repetir todo con «Por horas». «Hoy» no muestra ninguna cifra de preventivas vencidas ni próximas (sólo el gráfico «Estado de las pautas hoy», que enlaza a Equipos sin ventana de fechas).
- **Corrección:** agregar a `upcomingPresets` «Esta semana» (de hoy a hoy + 6) y a los atajos un «Sin vencidas» (o un segundo clic en «Vencidas» de la tira que las excluya) para ver sólo lo que vence en el rango. Pregunta cerrada: «¿«Esta semana» son los próximos 7 días corridos (A) o la semana calendario lunes a domingo (B)?». Pregunta cerrada para «Hoy»: «¿Se agrega «Vencen en 7 días» (km y horas juntas, con enlace a Planificación filtrada) como cuarta cifra de la franja en lugar de «Notas de pedido por resolver» (A) o queda sólo el preset en Planificación (B)?» La opción A toca servidor (`loadPautaState`).
- **Fuera de UI:** ninguno para el preset; servidor para la cifra de «Hoy» (suma de ambas unidades en `loadPautaState`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-5)

### UI-PAN-6 — «¿Se hizo a tiempo?» mide contra el múltiplo del intervalo más cercano: un servicio hecho más de medio intervalo tarde sale como «antes» y en verde
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/panel?pestana=planificacion`, gráfico «¿Se hizo a tiempo la última mantención?» y columnas «Tocaba a los», «Se hizo a los», «¿A tiempo?»; `planning.ts:34` y `:63`, `lib/mantencion/schedule.ts:24`, `lib/mantencion/status.ts:59-61`, `planning-rules.ts:60-73`
- **Evidencia (leído en código):**
  ```
  // planning.ts
  const programmed = last && row.intervals.length ? suggestInterval(row.intervals, last.reading, row.cyclic).point : null
  delta: programmed != null && real != null ? programmed - real : null
  // schedule.ts  const point = Math.max(base, Math.round(reading / base) * base)
  ```
- **Impacto concreto:** con base 10.000 km y el servicio de los 20.000 hecho a los 25.100 km, `round(2,51)=3` → «tocaba a los 30.000»: la fila dice «4.900 km antes» con barra verde, cuando el anterior (a los 10.000) fijaba 20.000 y se hizo 5.100 km tarde. El peor atraso posible (más de la mitad del intervalo) se muestra como adelanto; el desvío nunca pasa de ±base/2. Lo mismo salta la «próxima» (25.100 → 40.000).
- **Corrección:** medir contra lo que debía hacerse según la mantención ANTERIOR: `tocaba = suggestInterval(anterior.lectura).point + base` (o `base` si no hay anterior), con `row.recentPreventives[1]`, que `loadFleet` ya trae. Pregunta cerrada: «¿«Tocaba a los» pasa a ser el punto de la mantención anterior + base (A) o se deja el redondeo y se avisa «más de medio intervalo» cuando el desvío lo supera (B)?»
- **Fuera de UI:** servidor — `toPlanningRow`; confirmar con negocio que la regla 6 (`status.ts`) debe seguir el mismo criterio.
- **Mockup:** sin cambio visual

### UI-PAN-7 — La misma OT suma horas en Correctivo y no en «Hoy»; «Horas hombre» y «Horas de trabajo» son dos nombres con dos reglas
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/panel` (Hoy › «Trabajos de mantención › Horas hombre») y `?pestana=correctivo` («Horas de trabajo»); `lib/services/mantencion/maintenance-work.ts:306` y `:342`, `lib/services/mantencion/looker/corrective-union.ts:119`, `app/(app)/mantencion/panel/trinorma-sections.tsx:144-152`, `components/mantencion/panel/looker/corrective-panel.tsx:26-30`
- **Evidencia (leído en código):**
  ```
  // maintenance-work.ts (OT)   laborHours: mantWorkOrders.laborHours
  // corrective-union.ts (OT)   hours: coalesce(mant_work_orders.labor_hours, (select c.hours from mant_record_correctives c … r.work_order_id = …))
  ```
  En «Hoy» el registro enlazado a una OT que cuenta no es fila propia (`recordCountsOnItsOwnSql`), así que sus horas no entran nunca.
- **Impacto concreto:** una OT correctiva cerrada sin horas propias pero con un registro firmado de 6 h muestra «6 h» en Correctivo y «sin horas» en «Hoy» («N trabajos sin ellas»). Con el mismo período y faena las dos pestañas suman distinto y se llaman distinto.
- **Corrección:** una sola regla (la de Correctivo, con el respaldo del registro) en `maintenance-work.ts`, y un solo nombre: «Horas hombre» en ambas pestañas (texto de la cifra de Correctivo: «Horas hombre», `secondary` «Las que declara cada trabajo»).
- **Fuera de UI:** servidor — `loadMaintenanceWork` (mismo `coalesce` que la unión).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-7)

### UI-PAN-8 — Tres cifras de «tiempo parado» en la misma pantalla, con bases distintas y sin explicar la diferencia
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/panel` (Hoy); `components/mantencion/jefatura/panel/panel-today.tsx:56-65` («Equipos en taller»), `app/(app)/mantencion/panel/trinorma-sections.tsx:135-143` («Días en taller»), `indicators-sections.tsx:388-397` («Días fuera de servicio»), `lib/services/mantencion/maintenance-work.ts:343`
- **Evidencia (leído en código):**
  ```
  // «Días en taller»: suma de (ingreso → salida) de los trabajos cuyo INGRESO cae en el período; OT abierta: hasta HOY
  //   workshopDays: open ? workshopDaysBetween(row.entryDay, filter.today) : …
  // «Días fuera de servicio»: días-equipo en `mantencion` o `fuera_servicio` DENTRO del período (traslape de intervalos)
  // «Equipos en taller»: equipos con trabajo abierto hoy
  ```
- **Impacto concreto:** para enero, una OT que entró el 20-01 y sigue en taller hoy aporta ~300 días a «Días en taller» de enero, mientras «Días fuera de servicio» de enero cuenta sólo 11. El jefe ve «Días en taller 412» y «Días fuera de servicio 86,5» para el mismo período y no sabe cuál usar para disponibilidad.
- **Corrección:** acotar «Días en taller» al período (`min(salida u hoy, período.hasta)`) o renombrarlo «Días en taller de los trabajos que ingresaron» y dejar en el `secondary` de «Días fuera de servicio» «Es la medida de disponibilidad: sólo cuenta los días dentro del período». Pregunta cerrada: «¿Se acota «Días en taller» al período (A) o se conserva y se rotula por ingreso (B)?»
- **Fuera de UI:** ninguno para B; servidor para A (`maintenance-work.ts`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-8)

### UI-PAN-9 — Las tiras de cifras no son accionables en Correctivo, Preventivo y buena parte de «Hoy», y la de Planificación trae 5 cifras (A1)
- **Severidad · Categoría · Tamaño:** Medium · Error · L
- **Dónde:** `components/mantencion/panel/looker/corrective-panel.tsx:16-47` y `:83`, `preventive-panel.tsx:21-30` y `:89`, `app/(app)/mantencion/panel/trinorma-sections.tsx:126-152` y `:325-354`, `planning-summary.tsx:20-28`
- **Evidencia (leído en código):**
  ```
  // correctiveStatBar / preventiveStatBar: ningún SummaryStat lleva `href`
  // trinorma-sections: «Correctivas», «Días en taller», «Horas hombre», «Checklist de pauta», «Hallazgos…»: sin `href`
  // planning-summary.tsx: cells() devuelve 5 (total + 4 estados)
  ```
  `app/(app)/AGENTS.md` A1: tira compacta, «máximo 4 por sección, cada una accionable».
- **Impacto concreto:** «Sin foto de respaldo» (naranja) y «Pautas con fotos incompletas» (rojo) son exactamente lo que se quiere ver como lista y no hacen nada al pulsarlas; en Planificación la quinta cifra («Equipos controlados») sólo sirve para quitar el filtro de estado, que ya quitan el chip y un segundo clic.
- **Corrección:** enlazar cada cifra a su subconjunto: «Trabajos correctivos» → Historial de mantenciones con `tipo=correctiva`, período y faena; «Pautas cerradas» → Registros con `tipo=P`; «Sin foto…» y «fotos incompletas» → filtro cruzado nuevo `x_foto=sin` (servidor). En Planificación, quitar «Equipos controlados» como celda (su total pasa al `secondary` de la tira o al `caption` de la tabla).
- **Fuera de UI:** servidor para `x_foto` (parámetro nuevo en `filters.ts`, `corrective-union.ts` y `preventive-checks.ts`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-9)

### UI-PAN-10 — La barra de filtros de Planificación muestra 7 controles sin «Más filtros (N)» (A2)
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** `/mantencion/panel?pestana=planificacion`, escritorio y móvil; `components/mantencion/panel/looker/filter-bar.tsx:118-171`, `planning-date-filter.tsx:43-80`, `app/(app)/mantencion/panel/page.tsx:92-94`
- **Evidencia (leído en código):**
  ```
  // FilterToolbar sin overflowFilters. Visibles en Planificación (fecha=proxima):
  // Unidad de control · Filtrar por fecha de · Entre estas fechas · Atajos (3 botones) · Faena · Equipo · Frecuencia
  ```
- **Impacto concreto:** siete grupos en tres filas antes del primer dato; el tablero «tiene que pasar el test de los 5 segundos» y aquí lo primero que se ve son controles. Correctivo y Preventivo cumplen con 5.
- **Corrección:** pasar «Frecuencia» y el par «Filtrar por fecha de» + «Entre estas fechas» a `FilterToolbar overflowFilters` con `activeCount` (frecuencia + fechas activas), título de la hoja «Más filtros de planificación»; dejar visibles Unidad, Atajos, Faena y Equipo.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-10)

### UI-PAN-11 — «Horas y registros por equipo» no tiene alternativa en datos: las píldoras no traen las cifras y ningún gráfico de las tres pestañas ofrece «Ver datos»
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** `/mantencion/panel?pestana=correctivo` (también meses de Correctivo y Preventivo), lector de pantalla y teclado; `components/charts/hours-records-combo-chart.tsx:56-60` y `:114-134`, `components/mantencion/panel/looker/corrective-panel.tsx:93-120`, `monthly-work-chart.tsx`, `monthly-compliance-chart.tsx`; `DESIGN.md` («Cada gráfico tiene nombre accesible y una alternativa en datos»)
- **Evidencia (leído en código):**
  ```
  // combo: <ChartContainer role="img" aria-label="… Barras: horas trabajadas; línea: número de registros.">
  // píldoras: <button aria-pressed>{point.label}</button>     // sólo el nombre del equipo
  // grep ChartDataTable en components/mantencion/panel y en los 3 charts: sin resultados
  ```
- **Impacto concreto:** quien no ve el dibujo oye «Horas y registros por equipo» y una lista de patentes sin una sola cifra; el número exacto sólo está en el tooltip del puntero. Los gráficos de «Hoy» sí traen «Ver datos» con descarga a Excel; los de las otras tres pestañas, no.
- **Corrección:** en `CorrectivePanel` y `PreventivePanel` (componentes de servidor) agregar `ChartDataTable` bajo cada gráfico (`caption` «Horas y registros por equipo», encabezados «Equipo», «Horas», «Registros»; mensual: «Mes», «Trabajos»/«Cumplimiento», «Pautas») con `excel={{ permission: "mant:export" }}` cuando `can(session,"mant:export")`, y poner la cifra en la píldora del combinado («HJKL-12 · 38,5 h · 6 registros»).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-11)

### UI-PAN-12 — «Hoy» y las otras tres pestañas implementan faena, período y equipo con controles y lugares distintos; al cambiar de pestaña se pierde el equipo y una faena múltiple se vuelve «todas»
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** `/mantencion/panel` ↔ `?pestana=…`, todos los roles; `app/(app)/mantencion/panel/hoy-tab.tsx:66-68`, `:194-208`, `:225`, `app/(app)/mantencion/panel/page.tsx:91-94`, `components/mantencion/panel/looker/filter-bar.tsx:129-170`, `lib/services/mantencion/looker/filter-hrefs.ts:117` y `:123-137`, `components/mantencion/jefatura/panel/panel-equipment-filter.tsx`
- **Evidencia (leído en código):**
  ```
  // Hoy: faena y período en PageHeader.actions (BoardHeaderActions, faena única), equipo = Combobox propio (?equipo=<id>)
  // Looker: faena/equipo/frecuencia = MultiSelectPopover (?faena=a,b), período dentro de .mant-looker
  // TAB_CARRY_PARAMS = ["unidad","desde","hasta","faena"]      // `equipo` no viaja
  // hoy-tab: worksites.find((item) => item.id === requested)   // requested = "a,b" -> undefined -> todas
  ```
- **Impacto concreto:** el período salta de la barra superior al pozo; el equipo elegido en «Hoy» desaparece al abrir Correctivo sin aviso; dos faenas elegidas en Planificación y un clic en «Hoy» vuelven a «Todas las faenas». «Hoy» tiene una sola faena, las demás varias.
- **Corrección:** una sola barra de filtros para las cuatro pestañas (`LookerFilterBar` también en «Hoy», sin las partes que «Hoy» no usa) y `tabHref` que lleve `equipo`; mientras tanto, en «Hoy» tomar la primera faena de la lista (`requested.split(",")[0]`) y mostrar un aviso «Hoy mira una sola faena».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-12)

### UI-PAN-13 — Al filtrar o hacer clic en un gráfico no hay ninguna señal visual de que el servidor está recalculando
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** pestañas Planificación, Correctivo y Preventivo, escritorio y móvil; `components/mantencion/panel/looker/filter-bar.tsx:117`, `filter-toggle.tsx:42`, `cross-filter-row.tsx:32`, `planning-date-filter.tsx:44`, `app/globals.css` (sin regla `aria-busy`); `app/(app)/mantencion/panel/loading.tsx`
- **Evidencia (leído en código):**
  ```
  aria-busy={pending || undefined}      // en cuatro componentes; ningún estilo lo lee
  startTransition(() => router.replace(href, { scroll: false }))   // el contenido viejo se queda hasta que llega el nuevo
  ```
  Planificación recarga `loadFleet` completo en cada clic.
- **Impacto concreto:** pulsar un equipo, un mes o «Próximos 7 días» no cambia nada en pantalla durante 1–3 s; la persona repite el clic y lo deshace (cada clic sobre la selección vigente la quita).
- **Corrección:** una prop `pending` compartida (contexto de `LookerFilterBar`/`useCrossFilter`) que baje la opacidad de `.mant-looker` a `opacity-60` con `transition-opacity` y deshabilite `pointer-events` mientras dure la transición; `aria-busy` en el contenedor de datos.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-13](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-13)

### UI-PAN-14 — Planificación antepone tres capas de texto fijo y repite las mismas frases (IA-slop)
- **Severidad · Categoría · Tamaño:** Medium · IA-slop · S
- **Dónde:** `/mantencion/panel?pestana=planificacion`; `app/(app)/mantencion/panel/planificacion-tab.tsx:23-33`, `:86-88`, `:92`, `:119`, `:127`, `components/mantencion/panel/looker/panel-tabs.tsx:16-20`, `planning-tables.tsx:121-128`
- **Evidencia (leído en código y reproducido):**
  ```
  // TAB_QUESTION.planificacion: "… Estado de hoy de cada equipo, sin período."
  // <p text-xs>: "Estado de hoy de cada equipo, sin período: cada fila muestra su última mantención … La próxima es el punto en que tocaba … aunque se haya hecho tarde. Si el jefe de mantención ajustó el intervalo, la fila lo marca con un lápiz…"
  // PlanningTable note: "… La próxima se calcula desde el punto que tocaba, aunque se haya hecho tarde. La fecha estimada usa el uso diario de los últimos 30 días."
  // + descripción bajo cada h2 y bajo cada ChartFrame
  ```
  Contra `DESIGN.md` («ningún párrafo bajo un gráfico: lo que hay que advertir va a «Ver datos» o a la descripción»).
  Reproducido: Planificación abre con «Estado de hoy de cada equipo, sin período: cada fila muestra su última mantención, por antigua que sea. La próxima es el punto en que tocaba la última mantención + el intervalo base de la pauta, aunque se haya hecho tarde. Si el jefe de mantención ajustó el intervalo, la fila lo marca con un lápiz y el motivo.» (3 líneas sobre las cifras), más la bajada de cada gráfico y la frase bajo el título de cada pestaña («¿Qué se rompió, en qué equipo y cuánto trabajo costó en el período?»): 120–150 px antes de la primera cifra — capturas `audit/mantencion-ui-2026-11-28/desk/03-panel-planificacion.png`, `audit/mantencion-ui-2026-11-28/desk/04-panel-correctivo.full.png`
- **Impacto concreto:** antes de la primera fila se leen ≈12 líneas de explicación, dos veces la regla de la «próxima» y dos veces «sin período»; la tira de cifras queda bajo el fold en un portátil de 768 px de alto.
- **Corrección:** borrar el `<p>` de `planificacion-tab.tsx:86-88` y el `note` de la tabla (`:127`); dejar la pregunta de `TAB_QUESTION` y mover «La próxima = punto en que tocaba + intervalo base» a la `description` de «Faltantes para la próxima mantención» y la del lápiz al `title` del ícono; quitar la descripción de las dos `PanelSection` (el `h2` ya es la pregunta).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-14](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-14)

### UI-PAN-15 — «Cumplimiento por faena y mecánico» ordena por menor % sin mostrar cuántas pautas hay detrás (el `n` sólo está en el `title`)
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/mantencion/panel?pestana=preventivo`, escritorio y móvil; `components/mantencion/panel/looker/preventive-panel.tsx:75-84` y `:107-128`, `cross-filter-bars.tsx:98` y `:126-132`, `lib/services/mantencion/looker/preventive-summary.ts:73-77`; `DESIGN.md` («Una tasa o un plazo nunca va sin su `n`… dice «datos insuficientes»»)
- **Evidencia (leído en código):**
  ```
  detail: plural(bucket.checks, "pauta", "pautas"),         // sólo llega a title={`${fullLabel} · ${item.detail}`}
  // orden: compareLowestFirst -> el % más bajo primero; un grupo con 1 pauta al 0 % encabeza el gráfico
  ```
- **Impacto concreto:** un mecánico con una pauta mal cerrada (0 %) aparece al tope sobre otro con 40 pautas al 62 %; en móvil y con teclado no hay forma de ver el tamaño de la muestra. Se juzga a una persona con un `n` de 1.
- **Corrección:** texto visible «62 % · 40 pautas» (`format` de `CrossFilterBars`) y, bajo 3 pautas, «Pocas pautas» en lugar del %, ordenándolas al final. Pregunta cerrada: «¿Desde cuántas pautas se muestra el % (3 o 5)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-15)

### UI-PAN-16 — Las columnas de lectura de la tabla de Planificación y su tarjeta móvil no dicen km ni horas
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/panel?pestana=planificacion`, escritorio y móvil; `components/mantencion/panel/looker/planning-tables.tsx:26-31`, `:107-116`, `:157-167`, `:190-203`
- **Evidencia (leído en código):**
  ```
  function numberText(value, unit) { return value == null ? "—" : `${formatQty(value, …)}` }   // sin unidad
  { key: "programmed", label: "Tocaba a los", … }  { key: "real", label: "Se hizo a los" … }
  { key: "current", label: "Lectura actual" … }    { key: "next", label: "Próxima a los" … }
  <h3 className="sr-only">{title}</h3>              // «Detalle por equipo · kilómetros» sólo para lectores de pantalla
  ```
  El Excel de la misma hoja sí rotula `Lectura actual (km)` (`export-planning.ts`).
- **Impacto concreto:** «Lectura actual 12.345» y «Próxima a los 14.000» no dicen km u horas; el selector de unidad queda arriba, fuera de vista al bajar a la tabla, y la tarjeta móvil («Tocaba / se hizo 400.000 / 414.394») tampoco.
- **Corrección:** encabezados «Tocaba a los (km)», «Se hizo a los (km)», «Lectura actual (km)», «Próxima a los (km)» con `symbol`, y la unidad en cada `dd` de la tarjeta móvil; mostrar el `h3` «Detalle por equipo · kilómetros» en lugar de dejarlo `sr-only`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-16](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-16)

### UI-PAN-17 — La paleta de marca existe en tres versiones con valores distintos: las barras del Panel usan `--mant-green`/`--mant-orange` (hex; el naranja mide 2,06:1), el color ignora el tono y ni DESIGN.md ni la guarda de gráficos las cubren
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** /mantencion/panel (Planificación, Preventivo, Correctivo), rol jefatura, escritorio y móvil; y toda la plataforma para la declaración de paleta; `app/globals.css:36,44,50,87,93` (tokens), `app/globals.css:627-638` (`.mant-looker`), `components/mantencion/panel/looker/cross-filter-bars.tsx:80-86,118`, `compliance-bar.tsx:22`, `app/(app)/mantencion/panel/page.tsx:91`, `planificacion-tab.tsx:102`, `components/charts/bullet-bar.tsx:39-43`, `app/(mecanico)/mant-app.css:7-23` (`.mant`), `DESIGN.md:222-233`, `docs/mantencion/ESPECIFICACION.md:219-223`, hojas de impresión `app/(print)/mantencion/**/*-print-styles.ts`
- **Evidencia (leído en código):**
  ```
  .mant-looker { --mant-green: #27894d; --mant-amber: #ffd51e; --mant-orange: #f39200; --mant-gray: #4b4f54; --mant-black: #1d1d1b; --mant-bg: #f5f7f6; }
  // cross-filter-bars.tsx:81-86
  const late = negative && item.tone !== "ok"
  const color = mode === "delta" ? late ? "var(--mant-orange)" : "var(--mant-green)" : mode === "percent" ? "var(--mant-green)" : item.color ?? "var(--mant-green)"
  // DESIGN.md: la paleta `.mant` «No es un modelo para pantallas de (app)»
  ```
  Verde de «cumple»: `--color-primary` `#005c3f` (tokens, gráficos de Indicadores), `--mant-green` `#27894d` (barras del Panel), `--g` `#27894d` y `--gi` `#1e6e3e` (app), `#14532d` (impresos). Naranja: `--color-signal` `#e78400`, `--mant-orange`/`--or` `#f39200`, `#8a4300` (impresos). Ámbar de la app `#ffd21e` frente a `#ffd51e` en `ESPECIFICACION.md:219` y en el Panel. Contraste calculado: `#f39200` sobre la pista `--color-surface-3` 2,06:1 y sobre blanco 2,35:1 (el repo exige 3:1 a las series: `design-tokens-contrast.test.ts`); `#27894d` sobre la pista 3,84:1. Definidos y sin uso: `.mant --gl`, `--ort`, `--ord` (`mant-app.css:10,15,16`) y `--mant-amber`, `--mant-gray`, `--mant-black` (`globals.css:633,635,636`). `chart-guard.test.ts` sólo escanea archivos con `recharts` y `components/charts/`.
- **Impacto concreto:** En el mismo bloque «¿Se cumplen las pautas?», «Cumplimiento por mes» pinta en `--color-primary` (#005c3f) y «Cumplimiento por faena y mecánico» en #27894d: dos verdes lado a lado. En Planificación el gráfico «Faltan» pinta «bien» en `#005c3f` y «alerta» en café `#773100`, y «¿Se hizo a tiempo?» pinta «bien» en `#27894d` y «tarde» en naranja `#f39200`. Una mantención atrasada «rojo más tarde» (`timingTone` = danger) se dibuja del mismo naranja claro que una atrasada 1 %, con la cifra en rojo al lado. Nadie puede decir cuál es «el verde de Chome» al tocar un estilo, y ningún test lo detecta.
- **Corrección:** Pregunta cerrada: «¿Las barras del Panel y la app salen de los tokens (A: ok = `CHART_COLORS.brand`, warn = `var(--color-signal-ink)`, danger = `CHART_COLORS.danger`, mapeados por `item.tone`; `.mant-looker` y `.mant` pasan a alias de los tokens) o se mantiene la paleta del mockup (B: `--mant-*` y `.mant` declaradas en DESIGN.md como excepción documentada con sus valores, naranja subido a ≥3:1 y `--am` corregido a `#ffd51e`)?» Con A: `cross-filter-bars.tsx:83-86` elige el color por `item.tone`, `compliance-bar.tsx:22` usa `var(--color-chart-1)`, `--mant-green` → `var(--color-chart-1)`, `--mant-orange` → `var(--color-signal)` (con el borde `--color-signal-ink` que ya tiene), `--mant-bg` → `var(--color-surface-2)`, se borra el bloque `.mant-looker` y el texto de `planificacion-tab.tsx:102` pasa a «Verde: a tiempo o antes. Ámbar: algo tarde. Rojo: muy tarde.». En ambos casos: borrar los seis tokens sin uso, actualizar `ESPECIFICACION.md` §14 (pide «correctiva #f39200» y «Próxima #c99a00», que el módulo no implementa) y cubrir la paleta con test (ver UI-TRV-13). Otros módulos: `CrossFilterBars` y `ComplianceBar` sólo los usa el Panel.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-17](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-17)

### UI-PAN-18 (PAN4-1) — Pulsar la patente de un equipo trasladado fija su faena ACTUAL y deja en cero lo hecho en la anterior
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/panel?pestana=correctivo|preventivo`, jefatura; `lib/services/mantencion/looker/filters.ts:222-228`, `lib/services/mantencion/looker/resolve.ts:124`
- **Evidencia (leído en código):**
  ```
  } else if (cross.equipment && !ignored.has("equipment")) { …
      equipmentIds = [cross.equipment.id]
      worksiteIds = [cross.equipment.worksiteId]    // = fuel_vehicles.worksite_id actual
  ```
  y las consultas filtran por la faena del trabajo (`mantRecords.worksiteId`, `mantWorkOrders.worksiteId`).
- **Impacto concreto:** un camión que pasó de Pacífico a Flor del Laja aparece en «Cumplimiento por patente» con sus pautas; al pulsarlo, la matriz, las barras por mes y los trabajos quedan en cero y dicen «No hay pautas…».
- **Corrección:** con un equipo elegido no pisar `worksiteIds`: el equipo ya acota por sí solo.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-19 (PAN4-2) — En «Hoy», el enlace a un equipo que trabajó en la faena elegida pero hoy está en otra se ignora en silencio
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/panel` pestaña Hoy, «Equipos con más correctivas», jefatura; `app/(app)/mantencion/panel/hoy-tab.tsx:57-60`, `lib/services/mantencion/maintenance-work.ts:733-741`
- **Evidencia (leído en código):** `resolvePanelEquipment(viewer, worksiteId, vehicleId)` consulta `fuel_vehicles` con `worksiteScopeSqlFor(scope, fuelVehicles.worksiteId, worksiteId)`: un equipo que hoy está en otra faena devuelve `null`.
- **Impacto concreto:** el ranking dice «KA-122: 3 correctivas» en la faena A; el clic abre `?faena=A&equipo=KA-122`, el equipo se descarta y se ve toda la faena A sin ningún aviso.
- **Corrección:** validar el equipo contra el alcance del usuario (no contra la faena elegida) y no pisar la faena, o avisar «Ese equipo ya no está en esta faena».
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-20 (PAN4-3) — Una faena cerrada con historial no se puede elegir y sus enlaces se descartan
- **Severidad · Categoría · Tamaño:** Medium · Bug · M
- **Dónde:** `/mantencion/panel` (todas las pestañas), Excel y PDF del informe; `lib/services/mantencion/panel.ts:98-106`, `app/(app)/mantencion/panel/hoy-tab.tsx:54-56`, `lib/services/mantencion/looker/resolve.ts:63`
- **Evidencia (leído en código):** `loadPanelWorksites` filtra `eq(worksites.isActive, true)`; `hoy-tab.tsx` descarta `?faena=` si no está en esa lista (`worksites.find((item) => item.id === requested)`). El Historial sí ofrece las cerradas, rotuladas (`history-options.ts`).
- **Impacto concreto:** «Hoy» muestra la barra «Pacífico 12 días» y su enlace lleva a `?faena=<Pacífico>`; la página lo ignora y muestra todas las faenas con el título «todas las faenas». Pacífico y Fábrica de Puertas se cerraron el 25-11 y tienen historial.
- **Corrección:** ofrecer en el selector las inactivas con historial, rotuladas «(inactiva)», como hace el Historial (`loadHistoryWorksites`).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-20](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-20)

### UI-PAN-21 (PAN4-5) — «Checklist de pauta (formularios)» de «Hoy» no aplica el corte del 01-12 y promedia el porcentaje declarado
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/panel` pestaña Hoy, franja de formularios, y PDF del informe; `lib/services/mantencion/maintenance-work.ts:760-779`, `app/(app)/mantencion/panel/hoy-tab.tsx:142`, `app/(app)/mantencion/panel/trinorma-sections.tsx:325-335`
- **Evidencia (leído en código):** `loadScheduleCompliance` cuenta `mantHistoricalScheduleChecks` por `SCHEDULE_DATE` entre `from` y `to` sin la condición de corte que sí lleva `looker/preventive.ts` (`FORMS_CUTOVER`), y promedia `compliance` (`avg(...)`).
- **Impacto concreto:** desde el 01-12 la pestaña Preventivo ignora las pautas de formularios y cuenta los registros nativos, y «Hoy» sigue promediando formularios sin ver ningún registro nativo: dos cifras distintas para «cumplimiento de pautas».
- **Corrección:** misma regla en los dos lados, o rotular la cifra «sólo formularios, hasta el {fecha}» con `formatDate(FORMS_LAST_COUNTED_DATE)`.
- **Fuera de UI:** servidor — `maintenance-work.ts` (`loadScheduleCompliance`)
- **Mockup:** sin cambio visual

### UI-OT-1 — «Exportar Excel» se dibuja para quien no tiene `mant:export` y siempre falla (mecánico)
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /mantencion/ot, rol `mecanico` (`mant:ot:execute`, sin `mant:export`), escritorio y móvil; `app/(app)/mantencion/ot/page.tsx:120`, `app/(app)/mantencion/ot/actions.ts:80-84`
- **Evidencia (leído en código):**
  ```tsx
  // page.tsx:120 (sin condición)
  <OtExportButton filters={exportFilters} />
  // actions.ts:83-84
  const exportGuard = await guardPermission("mant:export", PATH)
  if (exportGuard.error) return exportGuard.error
  ```
  El manifiesto (`modules/mantencion-equipos/manifest.ts`) da `mant:export` a admin_contrato, jefa_chome, jefe_mantencion y supervisor_mantencion, no a `mecanico`; éste sí entra a la lista (`page.tsx:51`). Registros, Pautas, Equipos y Panel envuelven su botón con `can(session, "mant:export")` (p. ej. `pautas/page.tsx:35`).
- **Impacto concreto:** el mecánico ve un «Exportar Excel» que sólo le devuelve «No tienes permisos…». Control que no hace nada para su rol.
- **Corrección:** `{can(session, "mant:export") && <OtExportButton filters={exportFilters} />}` en `page.tsx:120`; si no queda ninguna acción en `actions`, el `div` contenedor tampoco se dibuja.
- **Fuera de UI:** ninguno (el servidor ya valida; es sólo la visibilidad).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-1)

### UI-OT-2 — Tras un conflicto de versión, once acciones reenvían con la versión nueva y pisan sin mostrar el cambio; «Editar orden» y «Corregir tipo de acción» sí la congelan
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** /mantencion/ot/[id], roles `jefe_mantencion`, `admin_contrato`, `mecanico`, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:84-101` (y `:119-613`), `ot-actions.tsx:150,170-176,354-358`, `edit-ot-sheet.tsx:84-87`, `ot-action-dialogs.tsx:650`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:95-97 — error de conflicto: se refresca y el diálogo sigue abierto con `base` vivo
  (result) => { if (/otra sesi[oó]n|cambi[oó]/i.test(result.message ?? "")) router.refresh() },
  // edit-ot-sheet.tsx:87 y ot-action-dialogs.tsx:650 — estos dos congelan la versión
  const [expectedVersion] = React.useState(version)
  // lib/services/mantencion/work-orders/core.ts:40
  export const STALE_MESSAGE = "La OT cambió en otra sesión. Recarga antes de continuar."
  ```
  Asignar, Registrar/Corregir ingreso, Entrega estimada, Marcar ítems, Salida, Recepción, Conformidad, Rechazar, Reabrir, Desasignar y Anular envían `base.expectedVersion = props.version`; tras el `router.refresh()` esa prop ya es la nueva.
- **Impacto concreto:** dos sesiones sobre la misma OT: A recibe «cambió en otra sesión», la página se refresca detrás del modal y, al volver a pulsar, la acción pasa con la versión nueva sin que A haya visto qué hizo B (p. ej. B ya asignó al mecánico X y A reasigna a Y). La política además es contradictoria dentro de la misma pantalla: dos diálogos protegen contra eso a propósito y el resto no. El texto «Recarga antes de continuar» pide recargar algo que la app ya refrescó.
- **Corrección:** decidir una sola política. Propuesta: congelar `expectedVersion` al abrir en `useOtAction` (como ya hacen Editar y Corregir) y, ante el conflicto, mostrar dentro del diálogo «La orden cambió mientras la tenías abierta. Cierra este cuadro y vuelve a abrirlo para ver lo nuevo.» con un botón «Cerrar y ver los cambios»; acotar la expresión regular a `otra sesi[oó]n` (hoy `cambi[oó]` también dispara el refresco con cualquier mensaje que contenga «cambio»).
- **Fuera de UI:** ninguno (el texto de `STALE_MESSAGE` en servidor puede alinearse después, opcional).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-2)

### UI-OT-3 (OT4-11) — «Rechazar» y «Reabrir» no dicen que borran salida, recepción y conformidad, que el equipo vuelve a «En mantención» ni que lo reservado se liberó y no vuelve
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** /mantencion/ot/[id], roles `admin_contrato`, `jefe_mantencion` (rechazar/reabrir), escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:600-604`, servicio `lib/services/mantencion/work-orders/transitions.ts:538-543,565-578,687-690`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:601-603
  ? "La orden vuelve a «En taller» con el mismo mecánico, que verá tu motivo. Avisamos a la jefatura de mantención."
  : "La orden cerrada vuelve a «En taller»."
  // transitions.ts:538-543 — CLEARED: workshopExitAt, finishedAt, receivedAt, receiverName, faenaReceivedAt, faenaReceiverName, closedAt = null
  // transitions.ts:578 — markVehicleInWorkshop(... "Devuelta a taller")
  // transitions.ts:475 — tras devolver exige «una correctiva o preventiva nueva desde esta OT antes de terminar»
  ```
  `releaseWorkOrderAllocationsTx` libera lo reservado al conformar y reabrir no reserva de nuevo (`lib/services/mantencion/parts/release.ts:22-26`).
- **Impacto concreto:** Quien rechaza o reabre cree que sólo cambia la etiqueta de estado. En realidad se borran de la orden la fecha de salida y las dos recepciones (sólo quedan en el movimiento), el equipo vuelve a figurar en mantención en Flota, el mecánico tendrá que volver a registrar el trabajo y la salida, y los repuestos que tenía reservados ya no están y nadie le dice por qué. Un rechazo en «Por conformidad» borra además la recepción que ya había dado otra persona.
- **Corrección:** Descripción de Rechazar: «La orden vuelve a «En taller» con el mismo mecánico, que verá tu motivo. Se borran la salida de taller y las recepciones registradas (quedan en los movimientos), el equipo vuelve a figurar en mantención y habrá que registrar de nuevo el trabajo y la salida.» Reabrir: «La orden cerrada vuelve a «En taller». Se borran la salida, la recepción y la conformidad (quedan en los movimientos), el equipo vuelve a figurar en mantención y lo reservado se liberó al cerrar y no se vuelve a reservar: pídelo de nuevo.» Ambos sin «se deshace», porque no se deshace: hay que repetir las etapas.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-3)

### UI-OT-4 — «Dar conformidad» no avisa que acredita la acción correctiva (CAPA) y cierra el hallazgo; ese aviso vive como párrafo permanente en el aside
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** /mantencion/ot/[id], rol `admin_contrato` (`mant:ot:conform`), OT que nació de una inspección, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:555-566`, `ot-actions.tsx:327,347`, `ot-aside.tsx:156`
- **Evidencia (leído en código):**
  ```tsx
  // ot-actions.tsx:327 — la conformidad sólo recibe `reservedUnused`
  <ReceiptDialog {...dialogProps} mode="conform" defaultName={props.actorName} reservedUnused={props.reservedUnused ?? null} />
  // ot-actions.tsx:347 — Anular sí suma el aviso de CAPA
  ...${props.hasInspectionCapa ? ` ${INSPECTION_CAPA_VOID_NOTICE}` : ""}
  // ot-aside.tsx:156
  <p className="mt-1 text-xs ...">Al dar la conformidad en faena, la acción correctiva se acredita y el hallazgo se cierra.</p>
  ```
- **Impacto concreto:** al dar la conformidad se escribe evidencia en Prevención (acredita la CAPA) y se cierra el hallazgo, un efecto en otro módulo que la persona no ve en el momento de decidir; sólo lo lee, si baja hasta el aside, antes de pulsar. Anular sí lo dice en su diálogo: el mismo dato se trata distinto según la acción.
- **Corrección:** pasar `hasInspectionCapa` a `ReceiptDialog` y, en `mode="conform"`, mostrar un `Callout tone="info"`: «Nació de un hallazgo de inspección: al dar la conformidad se acredita su acción correctiva (CAPA) y el hallazgo se cierra.»; borrar el párrafo permanente de `ot-aside.tsx:156`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-4)

### UI-OT-5 — Enter en cualquier campo de una línea de «Nueva orden» o «Editar orden» crea o guarda la orden sin terminar de llenarla
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /mantencion/ot (Nueva orden, desde el encabezado y desde el vacío) y /mantencion/ot/[id] (Editar orden), roles `jefe_mantencion`, `admin_contrato`, escritorio y móvil; `components/mantencion/jefatura/ot/new-ot-sheet.tsx:74,133,220`, `edit-ot-sheet.tsx:115`, `ot-item-list-editor.tsx:64-70`, `ot-request-fields.tsx:223-225`
- **Evidencia (leído en código):**
  ```tsx
  // new-ot-sheet.tsx:74 y 133 — el ref se declara y se pega al <form>, pero no se usa en ninguna parte
  const formRef = React.useRef<HTMLFormElement>(null)
  <form ref={formRef} action={formAction} ...>
  // new-ot-sheet.tsx:220 — con equipo elegido el botón de envío está activo
  <SubmitButton label="Crear orden" ... disabled={!values.vehicleId || !clientRequestId} />
  ```
  `OtItemListEditor` y «Solicitante» son `<Input>` dentro del `<form>`; ninguno intercepta Enter. El hook que resuelve esto existe (`lib/hooks/use-enter-advances-fields.ts`) y el `formRef` muerto sugiere que se pensó usarlo.
- **Impacto concreto:** quien escribe los trabajos anexos y pulsa Enter para pasar a la línea siguiente envía el formulario: se crea la OT con una sola línea, se consume un folio, se avisa a Mantención y se navega al detalle. Corregirlo exige «Editar orden» o anular y perder el folio.
- **Corrección:** en `OtItemListEditor`, `onKeyDown` en las líneas: Enter agrega una línea nueva (`onChange([...items, ""])`) y enfoca la siguiente; en el resto de los `<Input>` del formulario, `useEnterAdvancesFields(formRef)` (en `EditOtSheet` falta además el `ref`). Quitar el `formRef` si no se adopta.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-OT-6 (NAV-12) — «Nueva orden», «Editar orden» y los diálogos con texto largo (salida, motivo de rechazo o reapertura) se descartan sin confirmar con Esc o un clic fuera
- **Severidad · Categoría · Tamaño:** Medium · Faltante · M
- **Dónde:** /mantencion/ot, /mantencion/ot/[id] y /flota/[id]/mantencion, roles `jefe_mantencion`, `admin_contrato`, `mecanico`, escritorio y móvil; `components/mantencion/jefatura/ot/new-ot-sheet.tsx:89-95,128-132`, `edit-ot-sheet.tsx:113`, `ot-action-dialogs.tsx:499-501` (Salida: «Trabajo realizado» hasta 4.000 caracteres), `:584-597` (motivo de rechazo o reapertura)
- **Evidencia (leído en código):**
  ```tsx
  // new-ot-sheet.tsx:128,132 — se cierra con cualquier onOpenChange(false)
  <Sheet open={open} onOpenChange={onOpenChange}>
  <SheetContent className="sm:max-w-xl">
  // edit-ot-sheet.tsx:113
  <Sheet open={open} onOpenChange={(next) => { if (!operation.pending) onOpenChange(next) }}>
  // el registro desde el PC sí lo protege (ot-record-sheet.tsx:192, 133-137, 220-229)
  <SheetContent stableHeight ... onInteractOutside={(event) => event.preventDefault()}>
  ```
  `NewWorkOrderCta` y `EditOtSheet` no comparan lo escrito con lo inicial; el registro desde el PC hace `hasTyped(draft)` + `ConfirmDialog`.
- **Impacto concreto:** Un clic fuera del modal o un Esc accidental borra la descripción, hasta 24 líneas de trabajos y las observaciones de una orden nueva (en «Editar orden», los cambios), y lo mismo con el texto de la salida o el motivo de un rechazo; reabrir «Nueva orden» además reinicia los valores. El registro desde el PC, en cambio, avisa, y la app del mecánico también protege el cierre con cambios (`components/mantencion/app/ot-sheet.tsx`, `parts-note-sheet.tsx`).
- **Corrección:** mismo patrón del registro: `onInteractOutside={(e) => e.preventDefault()}` y, al cerrar con valores distintos de `initialValues(props)` / `toFormValues(request)`, `ConfirmDialog` «¿Descartar los cambios?» — «Lo que escribiste se pierde.» (confirmar «Descartar», cancelar «Seguir editando»). En `FinishDialog` y `ReasonDialog`, igual si hay texto escrito.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-6)

### UI-OT-7 — «Días en taller» muestra «—» en el detalle y en el impreso de una OT que está en taller, mientras la lista dice «3 días»
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /mantencion/ot (lista) vs /mantencion/ot/[id] y el PDF, todos los roles con acceso, todas las pantallas; `components/mantencion/jefatura/ot/ot-table.tsx:27-30,139`, `ot-sections.tsx:177`, `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:65`, servicio `lib/services/mantencion/work-orders/query.ts:121-136`
- **Evidencia (leído en código):**
  ```tsx
  // ot-table.tsx:27-30 (lista): días hasta hoy
  function daysText(row) { if (row.daysInWorkshop == null) return "—"; return row.daysInWorkshop === 0 ? "Desde hoy" : plural(...) }
  // ot-sections.tsx:177 (detalle) y ot-document.tsx:65 (impreso): el otro campo
  <DetailItem layout="stacked" label="Días en taller" value={daysStoppedText(detail.daysStopped)} mono />
  // query.ts:130-135 — daysStoppedOf devuelve null mientras el último tramo siga abierto
  if (!last || last.endAt === null) return null
  ```
  `detail` ya trae `daysInWorkshop` (hereda la fila de la lista, `query.ts:427` `...list`) y no se usa.
- **Impacto concreto:** la misma etiqueta «Días en taller» dice «3 días» en la lista y «—» en el detalle de esa misma orden mientras el equipo sigue en taller, que es justo cuando importa. En el impreso, el bloque «Resultado» dice «· 3 días en taller» y la grilla de abajo «—».
- **Corrección:** en detalle e impreso, `value={detail.status === "en_ejecucion" ? `${daysText(detail)} (sigue en taller)` : daysStoppedText(detail.daysStopped)}`; extraer una sola función de texto de días (hoy hay `daysText` en `ot-table.tsx`, `daysStoppedText` en `ot-labels.ts` y el `plural` local del impreso).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-7)

### UI-OT-8 — Lecturas del equipo sin unidad visible: el Avance dice «Kilómetro 120.500» y los campos de lectura no llevan unidad
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** /mantencion/ot/[id] (Avance, «Registrar ingreso», «Registrar correctiva/preventiva»), roles `jefe_mantencion`, `mecanico`, `admin_contrato`, escritorio; `components/mantencion/jefatura/ot/ot-sections.tsx:85-86`, `ot-action-dialogs.tsx:266-284`, `record/record-step-lectura.tsx:144-160`
- **Evidencia (leído en código y reproducido):**
  ```tsx
  // ot-sections.tsx:85-86
  entry.odometer != null && `Kilómetro ${formatNumber(entry.odometer)}`,
  entry.hourmeter != null && `Horómetro ${formatNumber(entry.hourmeter)}`,
  // record-step-lectura.tsx:145,149 — la unidad sólo aparece en la ayuda y sólo si hay lectura previa
  label={unit === "km" ? "Odómetro actual" : "Horómetro actual"}
  helper={last ? `Última lectura registrada: ${formatReading(last.value, unit)} · ...` : "No hay lecturas anteriores de este equipo."}
  ```
  El impreso de la misma OT escribe «Kilometraje … km» y «Horómetro … h» (`ot-document.tsx:104-105`).
  Reproducido: OT-BIO-0006 muestra «Taller interno (interno) · Kilómetro 403.400» y OT-PAC-0011 «Operador FRIZ HERRERA FREDY E. · Horómetro 11.489»; en la ficha y las listas la misma lectura es «403.450 km» y «11.489 h» — captura `audit/mantencion-ui-2026-11-28/desk/14-ot-en-ejecucion-det.full.png`
- **Impacto concreto:** «Kilómetro 120.500» se lee como un punto kilométrico, no como un odómetro. En el ingreso y el registro, el campo numérico no dice km ni h; con un equipo sin lecturas previas no hay ninguna unidad a la vista (ESPECIFICACION §14: «unidades siempre visibles»).
- **Corrección:** Avance: `Odómetro ${formatReading(entry.odometer, "km")}` y `Horómetro ${formatReading(entry.hourmeter, "h")}` (`formatReading` ya agrega la unidad). Campos: mostrar la unidad junto al valor (sufijo «km»/«h» dentro del `Field`, o en la etiqueta: «Odómetro al ingresar (km)», «Horómetro actual (h)»).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-8)

### UI-OT-9 — «Revisar y firmar» del registro desde el PC no avisa que, al firmar, el registro no se puede editar (la app del mecánico sí)
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** /mantencion/ot/[id] → «Registrar trabajo» → último paso, roles `jefe_mantencion`, `mecanico` (`mant:ot:execute` + `mant:app:use`), escritorio y móvil; `components/mantencion/jefatura/ot/record/ot-record-sheet.tsx:205-217`, `record/record-step-fotos-revisar.tsx:160-215`, cotejo con `components/mantencion/app/flow-screen.tsx:148`
- **Evidencia (leído en código):**
  ```tsx
  // flow-screen.tsx:148 (PWA)
  : name === "revisar" ? `Firmas como ${account.name}. Después de guardar no se puede editar.` : null
  // ot-record-sheet.tsx:213 (PC): sólo el botón
  <Button type="button" variant="primary" loading={op.pending} onClick={sign}>Firmar y guardar</Button>
  ```
  `RecordStepRevisar` recibe `userName` pero sólo lo usa para «Hecho por» en la correctiva (`:195`); no hay frase de firma.
- **Impacto concreto:** el registro firmado es un documento inmutable con folio (ESPECIFICACION §9, §8.13: sólo se anula). Desde el PC no hay constancia de que firmar es definitivo ni de a nombre de quién se firma, y el mismo flujo en el teléfono sí lo dice.
- **Corrección:** bajo el resumen de `RecordStepRevisar`, `<p className="text-sm text-[var(--color-text-muted)]">Firmas como {userName}. Después de guardar no se puede editar.</p>`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-9)

### UI-OT-11 (OT4-5, OTN-7) — «Tipo de acción» sin definir tiene tres o cuatro nombres («Sin clasificar», «No informado», «Sin definir») y una correctiva deducida de la casilla se lee como declarada
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/ot`, `/mantencion/ot/[id]`, «Nueva orden»/«Corregir tipo de acción» y Excel de OT (jefatura), frente a `/mantencion/registros/historicos`, el Panel y los Excel de Historial; `components/mantencion/jefatura/ot/ot-labels.ts:60-63`, `ot-request-fields.tsx:178`, `ot-action-dialogs.tsx:694`, `ot-sections.tsx:172`, `lib/mantencion/action-type.ts:16,55-60`, `lib/services/mantencion/work-orders/query.ts:434`, `work-orders/export.ts:37-38`, `components/mantencion/historial/action-type-badge.tsx:10`, `lib/services/mantencion/export-history.ts:41`, `app/(app)/mantencion/panel/indicators-charts.tsx:461`
- **Evidencia (leído en código):**
  ```
  ot-labels.ts:62          return type === "sin_clasificar" ? "No informado" : ACTION_TYPE_LABELS[type]
  action-type.ts:16        sin_clasificar: "Sin clasificar"
  ot-request-fields.tsx:178  emptyLabel={actionTypeRequired ? undefined : "Sin definir"}
  ot-sections.tsx:172      <DetailItem label="Tipo de acción" value={actionTypeText(detail.effectiveActionType)} />
  ```
  `effectiveActionType = workOrderActionType(ot)` devuelve «correctiva» si `actionType` es nulo y sólo está marcada Reparación (`action-type.ts:55-60`), y la ficha lo pinta igual que un tipo declarado.
- **Impacto concreto:** una OT sin tipo dice «Tipo de acción: Correctiva» en la ficha y el PDF; el diálogo de corrección de esa misma OT dice «Sin definir» y el historial «Correctiva → No informado». Quien clasifica no sabe si «Correctiva» es lo que alguien declaró o lo que adivinó la casilla, y el Panel la cuenta como correctiva. El filtro «Tipo» y la leyenda del Panel y del Historial hablan de «Sin clasificar».
- **Corrección:** Un solo nombre en ficha, formulario y diálogo; en la ficha, rotular lo deducido: «Correctiva (según la casilla Reparación)». Pregunta cerrada: «¿«Sin clasificar» en toda la pantalla, el Panel y el Historial, y «No informado» sólo en el Excel de OT (A, así lo pidió Trinorma para las OT anteriores), o «No informado» en todas partes (B: `ACTION_TYPE_LABELS.sin_clasificar = "No informado"` y se borran `actionTypeText` y `ACTION_TYPE_LABELS_EXPORT`)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-11)

### UI-OT-12 (OT4-1) — El aviso «Esta orden fue devuelta» muestra el motivo viejo tras una reapertura y sigue visible cuando la OT ya volvió a «Por recibir»
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/ot/[id]`, jefatura, escritorio; `components/mantencion/jefatura/ot/ot-sections.tsx:455-463`
- **Evidencia (leído en código):**
  ```
  if (detail.rejectionCount === 0 || detail.status === "cerrada" || detail.status === "anulada") return null
  const last = sortEventsNewestFirst(detail.events).find((event) => event.type === "rejected")
  ```
  Sólo mira `rejected`; el teléfono ya lee también `reopened` y sólo con la OT «En taller» (`work-orders/catalog-items.ts:46-50`).
- **Impacto concreto:** una OT rechazada con el motivo A, corregida, cerrada y reabierta con el motivo B dice «Motivo: A»; y una OT reabierta sin rechazo previo no muestra aviso. Con la OT ya terminada de nuevo («Por recibir», «Por conformidad») sigue diciendo «fue devuelta una vez», como si todavía hubiera algo que corregir.
- **Corrección:** buscar el último evento `rejected` o `reopened`, con su rótulo (`otEventLabel`), y mostrar el aviso sólo con `detail.status === "en_ejecucion"`, igual que `lastRejection` del teléfono.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-12)

### UI-OT-13 (NAV-8, OTN-8) — «Por asignar» y «Asignadas» dibujan 3 a 5 de 9 columnas vacías o repetidas, no muestran cuándo se pidió ni quién, y la lista no muestra ni filtra el tipo de acción
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** /mantencion/ot?estado=solicitada y ?estado=asignada, todos los roles, escritorio; `components/mantencion/jefatura/ot/ot-table.tsx:65,108-139`, `app/(app)/mantencion/ot/page.tsx:174`
- **Evidencia (leído en código):**
  ```
  <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{row.workshopEntryAt ? formatDateTime(row.workshopEntryAt) : <span className={QUIET}>—</span>}</TableCell>
  <TableCell className="text-sm"><EstimateCell row={row} /></TableCell>   {/* «—» sin entrega estimada */}
  <TableCell className="whitespace-nowrap">{daysText(row)}</TableCell>     {/* «—» sin días */}
  ```
  `OtTable({ rows })` no recibe la pestaña y dibuja siempre `Folio, Equipo, Faena, Tipo, Estado, Mecánico, Ingreso, Entrega estimada, Días en taller`. `WorkOrderListRow` ya trae `requestDate` y `requesterName` (`work-orders/types.ts:55-56`) y la tabla no los usa; «Tipo» es `workOrderTypeText` (Reparación/Mantención), no el tipo de acción. Las tarjetas móviles ya ocultan lo que la OT no tiene (`ot-table.tsx:82-97`).
- **Impacto concreto:** En la pestaña donde se decide a quién asignar, «Estado» repite «Por asignar» en todas las filas, «Mecánico» dice «Sin asignar» y tres columnas dicen «—»: hay que barrer columnas vacías para encontrar folio, equipo y tipo. No se ve cuánto lleva esperando cada pedido ni quién lo pidió, y tampoco se pueden ver ni filtrar correctivas contra preventivas (el Panel sí las separa).
- **Corrección:** `OtTable` recibe `tab`: en «Por asignar» y «Asignadas» omite Ingreso, Entrega estimada y Días en taller (y Estado y Mecánico en «Por asignar»); en «Por asignar» muestra «Pedida el», «Hace» (días) y «Solicitante»; en el resto de las pestañas queda como está. Agregar «Tipo de acción» como columna y como filtro en «Más filtros» (el filtro es opcional y toca `work-orders/query.ts`).
- **Fuera de UI:** ninguno para las columnas (la fila ya trae los datos); servidor sólo para el filtro por tipo de acción (`work-orders/query.ts`), opcional.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-13](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-13)

### UI-OT-18 (UI-3) — El detalle de la OT dibuja bloques vacíos con texto de relleno: «Trabajos anexos» y «Mantenciones solicitadas» («No hay líneas en esta lista.»), «Repuestos» («Sin solicitudes de compra»), «Observaciones», «Registros y origen» y filas «—»
- **Severidad · Categoría · Tamaño:** Medium · IA-slop · S
- **Dónde:** /mantencion/ot/[id] (estados asignada y en ejecución), todos los roles, escritorio y móvil; `components/mantencion/jefatura/ot/ot-sections.tsx:209-251,315,398,417-425`, `components/mantencion/jefatura/ot/ot-aside.tsx:120`, `app/(app)/mantencion/ot/[id]/page.tsx:174-175,186`
- **Evidencia (leído en código y reproducido):**
  ```tsx
  // ot-sections.tsx:211 — sólo se oculta la lista de anexos
  if (kind === "anexo" && !detail.repair && items.length === 0) return null
  // :215-216 → <Pending>No hay líneas en esta lista.</Pending>
  // :419-422 → <Pending>Sin observaciones.</Pending>
  ```
  La auditoría 2026-11-13 (M6) eliminó cuatro tarjetas «Aún no…»; éstas siguen el mismo patrón (en el navegador son cinco bloques en la OT en ejecución, no dos).
  Reproducido: OT-PAC-0011 (en taller, sin ítems ni compras): tarjeta «Trabajos anexos (reparación)» con «No hay líneas en esta lista.», tarjeta «Mantenciones solicitadas o asignadas en taller» con la misma frase, tarjeta «Repuestos» con subtítulo y un estado vacío de 120 px con botón («Sin solicitudes de compra… Solicitar compra») más «Declarados en los registros · Ningún registro enlazado declara repuestos.», en el lateral «Registros y origen · Todavía no hay registros enlazados. El mecánico los firma desde su app o desde esta página.» y «Especialidades —», «Horas hombre —», «Días en taller —» en «Datos de la orden»: más de un tercio del alto de la página es información de que no hay nada — captura `audit/mantencion-ui-2026-11-28/desk/14-ot-en-ejecucion-det.full.png`
- **Impacto concreto:** En el navegador el relleno ocupa más de un tercio del alto de la página y el scroll para revisar el estado real se duplica; la acción que sí importa («Registrar trabajo», «Registrar salida») queda arriba. Una reparación pura muestra una tarjeta de mantenciones con el título largo del talonario y «No hay líneas en esta lista.»; el anexo con Reparación sin ítems hace lo mismo y todas las OT sin observaciones muestran una tarjeta con «Sin observaciones.». Son tarjetas de relleno que no deciden nada y alargan la página (la solicitud ya dice qué pidió en «Datos de la orden»).
- **Corrección:** `if (items.length === 0) return null` en la sección de ítems (para anexo y mantención, sin condición por tipo) y `if (!detail.observations) return null` en `OtObservationsSection`; «Repuestos» se pliega a una línea «Sin compras ni consumos» con el botón «Solicitar compra» en `actions` (`ot-sections.tsx:315,398`); en el lateral se omite «Todavía no hay registros enlazados…» cuando no hay registros (`ot-aside.tsx:120`; el cómo se firman ya lo dice «Registrar trabajo») y las filas con «—» de «Datos de la orden» no se dibujan.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-18](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-18)

### UI-NP-3 — Al cambiar de pestaña queda el «Estado» exacto de la anterior y la pestaña sale vacía aunque su cifra sea mayor que 0
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/notas-pedido?estado=…`, rol jefatura / compras, pantalla todas; `components/ui/stage-tabs.tsx:47-54`, `app/(app)/mantencion/notas-pedido/page.tsx:80`, `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:89-94,106-129`, `parts-notes-filters.tsx:44,57,75-81`, `lib/services/mantencion/parts-notes/inbox.ts:159-164`
- **Evidencia (leído en código):**
  ```
  // StageTabs.hrefFor conserva TODOS los parámetros: new URLSearchParams(searchParams) + params.set("estado", …)
  // page.tsx:80  const filters = { ...parsePartsNoteFilters(raw), worksiteId }   (situacion se acepta si es uno de los nueve)
  // inbox.ts:159 const exact = filters.status ? statusCondition(filters.status) : undefined   → se suma a TAB_CONDITIONS
  // inbox.ts:164 countByTab(and(...base))  → el estado exacto NO entra en los conteos de las pestañas
  ```
- **Impacto concreto:** en «Por revisar» elige «Estado: En gestión» (afina), pasa a «Cerradas» (cifra, por ejemplo, 12) y ve «Ninguna nota coincide con los filtros» porque se evalúa `status = en_gestion AND cerrada`. El selector de la nueva pestaña tampoco ofrece ese valor (`STATUSES_BY_TAB`), así que sólo el chip delata la causa. Pierde tiempo creyendo que no hay notas cerradas; la propia página ya sabe que el estado y la antigüedad «no significan lo mismo allá» y los suelta en la señal de urgentes (`page.tsx:111-114`), pero no al cambiar de pestaña.
- **Corrección:** en `page.tsx` y en `PartsNotesFilters` ignorar un `situacion` que no esté en `STATUSES_BY_TAB[noteTab]` (no pasarlo a `listPartsNotes`, no dibujar su chip) y, de paso, descartar `antiguedad` si el gráfico de esa pestaña no se dibuja.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-NP-4 — La columna «Líneas pendientes» dice «0 de N» en tres de las cuatro pestañas
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido?estado=en_compra|en_recepcion|cerradas`, rol todos los que ven la bandeja, escritorio y móvil; `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:25,120-123,164-165`, `parts-notes-format.ts:248-250`, `lib/services/mantencion/parts-notes/inbox.ts:216-219`
- **Evidencia (leído en código):**
  ```
  // inbox.ts:216  // Las líneas pendientes sólo se piden donde se deciden (`por_revisar`): en las otras pestañas no queda ninguna por resolver.
  filters.tab === "por_revisar" ? loadPendingLines(noteIds) : Promise.resolve(new Map())
  // table:25   { key: "pendingLines", label: "Líneas pendientes" }
  // table:165  pendingLinesText(row.pendingLines.length, row.totalLines)   → "0 de 3"
  ```
- **Impacto concreto:** en «En compra», «En recepción» y «Cerradas» toda fila lee «0 de 3»: es siempre cero por construcción, no informa nada y además se confunde con «aún no llega nada». Quien mira «En recepción» necesita saber cuánto falta por llegar, que es justo lo que no se muestra. Además «2 de 3» no dice de qué es el 3 sin leer el encabezado.
- **Corrección:** en las pestañas distintas de «Por revisar» cambiar la columna por «Líneas» con el total («3 líneas», mono tabular) o, mejor, por «Llegó» (líneas llegadas de las esperadas) usando un conteo que ya calcula el servicio; en «Por revisar» dejar «Líneas pendientes» con el texto «2 de 3 pendientes». Una sola definición de columnas por pestaña en `parts-notes-table.tsx`.
- **Fuera de UI:** ninguno para el total (`totalLines` ya viene); si se elige «Llegó», servidor: `listPartsNotes` entrega las llegadas por nota.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-4)

### UI-NP-5 — «Por conciliar» no tiene dónde buscar: el código promete la barra superior y esa barra está apagada en la ruta
- **Severidad · Categoría · Tamaño:** Medium · Faltante · L
- **Dónde:** `/mantencion/notas-pedido?estado=por_conciliar`, rol `mant:np:manage`, pantalla todas; `components/mantencion/jefatura/notas-pedido/conciliation-list.tsx:29,92-105`, `parts-notes-filters.tsx:63,91-99`, `components/layout/top-bar.tsx:57,109`, `lib/services/mantencion/parts/conciliation.ts:219-222`
- **Evidencia (leído en código):**
  ```
  // conciliation-list.tsx:92  La búsqueda es la de la barra superior; el servidor ya recortó por faena y página.
  <DataTable searchKeys={SEARCH_KEYS} emptyTitle="Ningún repuesto coincide con la búsqueda" … />
  // top-bar.tsx:57  ROUTES_WITH_OWN_SEARCH = [..., "/mantencion/notas-pedido", ...]   → hidesShellSearch = true en toda la ruta
  // parts-notes-filters.tsx:91  {!onConciliation && ( <FilterSearchInput param="q" … /> )}
  // listPartsNotes… listPendingConciliation(viewer, filters: { worksiteId?, page?, pageSize? })   (sin texto)
  ```
- **Impacto concreto:** la pestaña, que paga 50 filas por página, no tiene ningún campo para buscar un folio de registro, una OT o un repuesto; el `searchKeys` del `DataTable` y su texto de vacío «Ningún repuesto coincide con la búsqueda» son inalcanzables. Con más de una página, conciliar un registro concreto obliga a paginar a mano.
- **Corrección:** dibujar en «Por conciliar» el mismo `FilterSearchInput param="q"` rotulado («Buscar por registro, orden o repuesto») y filtrar en servidor; quitar `searchKeys` y el comentario que lo atribuye a la barra superior.
- **Fuera de UI:** servidor — `listPendingConciliation` acepta `q` (registro, OT, faena, producto) y lo aplica antes de paginar.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-5)

### UI-NP-6 (NAV-3) — La misma acción se llama «Sacar de bodega» (y «apartear») en el lote y «Reservar de bodega» en la ficha
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido` (lote) y `/mantencion/notas-pedido/[id]` (línea), rol `mant:np:manage`, pantalla todas; `components/mantencion/jefatura/notas-pedido/bulk-lines-bar.tsx:34-38,134,147`, `note-line-actions.tsx:72,111,162`, `app/(app)/mantencion/notas-pedido/bulk-actions.ts:46-50`, `parts-notes-format.ts:271-276`, `lib/services/mantencion/parts-notes/bulk-lines.ts:78,83`, `components/mantencion/jefatura/notas-pedido/note-lines-select.tsx:41`
- **Evidencia (leído en código):**
  ```
  bulk-lines-bar.tsx:134   Sacar de bodega            |  DONE.bodega = ["sacada de bodega", "sacadas de bodega"]
  note-line-actions.tsx:162 Reservar de bodega        |  STAGE_TEXT.en_bodega = "Reservado"
  ```
  `bulk-lines-bar.tsx:147` description=`… no se compran ni se sacan de la bodega. …`;  `bulk-lines.ts:83` «… elígelo en el detalle de la nota para sacarlo de bodega.» La barra de lote se escribió después de unificar el verbo (arreglos del 26-11).
- **Impacto concreto:** es la misma decisión (apartar stock de la faena para la OT, sin movimiento de kárdex: ADR D8) con dos nombres; «sacada de bodega» además se lee como entrega física, y la ficha y el mecánico dicen «Reservado». Quien resuelve en lote no sabe si lo que hizo coincide con el botón de la ficha.
- **Corrección:** unificar en «Reservar de bodega»: botón del lote «Reservar de bodega», titular «2 líneas reservadas de bodega.», `DONE.bodega = ["reservada de bodega", "reservadas de bodega"]` (en el cliente y en `bulk-actions.ts`), título de la descripción de rechazo «no se compran ni se reservan de la bodega». Actualizar `bulk-lines-bar.test.tsx` y los textos de resultado del lote (`bulk-lines.ts:78,83`).
- **Fuera de UI:** ninguno (el texto de la acción del lote está en `bulk-actions.ts`, capa de UI).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-6)

### UI-NP-7 — Dos botones casi iguales en cada línea («Enviar a compra» y «Comprar») y, con una sola línea, las mismas salidas repetidas en la cabecera y en la línea: siete acciones
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** `/mantencion/notas-pedido/[id]`, rol jefe_mantencion / supervisor_mantencion / admin_contrato con `repuestos:create`, pantalla todas; `components/mantencion/jefatura/notas-pedido/note-line-actions.tsx:120-124,162-165`, `note-header-actions.tsx:18`, `bulk-lines-bar.tsx:137`, `app/(app)/mantencion/notas-pedido/[id]/page.tsx:30`
- **Evidencia (leído en código y reproducido):**
  ```
  {canManage && <Button … onClick={sendToPurchase}>Enviar a compra</Button>}        // arma, envía y aprueba (D30/D31)
  {buyHref && <Button asChild …><Link href={buyHref}>Comprar</Link></Button>}        // abre /solicitudes/nueva?tipo=repuestos&np=<id>
  ```
  Reproducido: NP-2026-0001/0007 muestra en la cabecera «Aceptar y enviar a compra · Poner en espera · Rechazar nota · Anular nota» y, en la única línea, «Reservar de bodega · Enviar a compra · Comprar · Rechazar»; «Aceptar y enviar a compra» y «Enviar a compra» son para el usuario la misma salida en una nota de una línea (la de cabecera se probó: dejó la nota «En compra» y creó REP-2026-0001 con 1 clic y sin confirmación), «Rechazar nota» y «Rechazar» se distinguen sólo por «nota» y «Comprar» (enlace a Solicitudes) convive con «Enviar a compra»: siete acciones para una línea — captura `audit/mantencion-ui-2026-11-28/tareas/T3-np-detalle.png`
- **Impacto concreto:** en la misma fila de acciones conviven un botón que compra ya (sin confirmación, por decisión del usuario) y otro que sólo abre un borrador de solicitud para editarlo; por el rótulo no se distinguen y quien busca «comprar» presiona el segundo, queda en un formulario de solicitud y deja la línea pendiente creyendo que la envió. Con una sola línea, además, puede rechazar toda la nota queriendo rechazar una línea.
- **Corrección:** dejar «Enviar a compra» como único rótulo de la acción inmediata y renombrar el otro a su resultado: «Armar solicitud…» (con `title`: «Abre la solicitud con esta línea para completarla antes de enviar»); mostrarlo `variant="ghost"`. Pregunta cerrada: ¿«Comprar» (revisar antes de enviar) sigue ofreciéndose a quien resuelve (A) o queda sólo para `mant:np:purchase` (B)? Con una sola línea pendiente, ocultar los botones de la línea y dejar los de la cabecera; con varias, dejar «Aceptar y enviar a compra» en la cabecera y renombrar los de la línea a «Enviar esta línea a compra» y «Rechazar esta línea», con «Comprar» (o «Armar solicitud…») en un menú «Más». Pregunta cerrada: «¿Con una sola línea pendiente se ocultan los botones de la línea y quedan los de la cabecera (A) o conviven con los nombres «Enviar esta línea a compra» y «Rechazar esta línea» (B)?»
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-7)

### UI-NP-8 — La misma cola se llama «Por revisar», «por resolver» y «Pendiente»
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** `/mantencion/notas-pedido`, `/mantencion/panel` (franja «Hoy»), «Mis pendientes», rol jefatura, pantalla todas; `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:28,33`, `components/mantencion/jefatura/panel/panel-today.tsx:80-84`, `lib/services/mantencion/work-queue-sources.ts:297,302`, `app/(app)/mantencion/notas-pedido/page.tsx:38`, `docs/mantencion/adr/0001-…md` (D14 aún dice pestaña «Pendientes»)
- **Evidencia (leído en código):**
  ```
  parts-notes-format.ts:33   por_revisar: "Por revisar"                                  // pestaña
  panel-today.tsx:80         label: "Notas de pedido por resolver"  → href …?estado=por_revisar
  work-queue-sources.ts:302  statusLabel: sql`'Pendiente'`   ·  subtitle: `${n} por resolver`   ·  ctaLabel: "Resolver nota"
  ```
- **Impacto concreto:** el Panel dice «por resolver» y el clic aterriza en una pestaña que dice «Por revisar»; «Mis pendientes» dice «Pendiente / Resolver nota». Son el mismo conjunto de notas con tres verbos, y «revisar» (mirar) no es lo que hace jefatura (resolver líneas), así que la cifra del Panel no se reconoce al llegar.
- **Corrección:** un solo nombre, «Por resolver»: `INBOX_TAB_LABELS.por_revisar = "Por resolver"` (el valor de URL `por_revisar` no cambia), vacío «No hay notas por resolver», y el rótulo de la cola `statusLabel` «Por resolver»; actualizar D14 del ADR y los comentarios de `inbox.ts`/`list-filters.ts`.
- **Fuera de UI:** servidor (opcional) — `statusLabel` de `notesBranch` en `work-queue-sources.ts:302` es texto generado en SQL.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-8)

### UI-NP-9 — Cantidades de la ficha de OT, de los diálogos de reserva/liberación y de «Por conciliar» sin unidad, y donde la hay sale el código crudo
- **Severidad · Categoría · Tamaño:** Medium · Error · L
- **Dónde:** `/mantencion/ot/[id]` (sección Repuestos), `/mantencion/notas-pedido/[id]`, `/mantencion/notas-pedido?estado=por_conciliar` y PWA, rol jefatura y mecánico, pantalla todas; `ot-parts-overview.tsx:48-49,94,114,145`, `note-line-actions.tsx:50,89,97-98,104`, `available-part-chips.tsx:29`, `conciliation-list.tsx:45,80,115,126`, `parts-note-detail.tsx:65`, `note-lines-select.tsx:173`, `components/mantencion/app/my-notes-sheet.tsx:28`, `components/mantencion/app/ot-parts-section.tsx:25`
- **Evidencia (leído en código):**
  ```
  ot-parts-overview.tsx:114   <span className="tabular-nums">{formatQty(part.remaining)} × {part.name}</span>      // sin mono, sin unidad
  note-line-actions.tsx:89    {formatQty(free)} libres en {worksiteName}                                           // sin unidad
  parts-note-detail.tsx:65    × {formatQty(line.quantity)}{line.unit && line.unit !== "unidad" ? ` ${line.unit}` : ""}   // código crudo: «2 bidon»
  lib/utils.ts:151            formatQty(n, unit)  → pluralizeUnit: «2 bidones»
  ```
  `WorkOrderAvailablePart.unit`, `CatalogPartsNoteLine.unit` y `PartsNoteStockOption.unit` ya llegan al cliente; `PendingConciliationRow` no trae unidad.
- **Impacto concreto:** «Reservado: 20», «12 libres en Santa Fe» o «Descontar ahora» sobre «× 5» no dicen si son litros, metros o unidades: quien reserva, libera o concilia decide una cantidad sin ver su unidad. Donde sí aparece, sale `bidon` (sin tilde ni plural) en vez de «2 bidones»; el listado de la OT y las cifras de la reserva ni siquiera usan la fuente mono con tabulares.
- **Corrección:** usar `formatQty(n, unit)` en todos esos sitios dentro de un `<span className="font-mono tabular-nums whitespace-nowrap">` (cifra+unidad no se parten), y pasar `part.unit`/`line.unit`/`option.unit`; en la PWA, la misma regla con el rótulo de unidad (`unitLabel`) en `ot-parts-section.tsx:25` y `my-notes-sheet.tsx:28`. Extraer una sola función (`quantityWithUnit`) que los reemplace.
- **Fuera de UI:** servidor — `PendingConciliationRow` (`lib/services/mantencion/parts/types.ts:291`) y `listPendingConciliation` agregan `unit`.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-9)

### UI-NP-10 — Una línea con llegada parcial se ve terminada: cadena toda «hecha» e insignia verde «Reservado»
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/notas-pedido/[id]` y `/mantencion/ot/[id]`, rol jefatura con OT, pantalla todas; `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:272-290,299-321`, `lib/services/mantencion/parts-notes/status.ts:139-151`, `lib/mantencion/client/parts-notes-model.ts:91` (PWA)
- **Evidencia (leído en código):**
  ```
  const complete = arrived > 0 && (usage ? used >= arrived : arrived >= line.quantity)   // con OT: basta usar lo que llegó
  // status.ts:146  case "en_compra": if (toCents(input.arrived) > 0) return "en_bodega"   // cualquier llegada = «Reservado» (success)
  // PWA:  const complete = line.arrived >= line.quantity
  ```
- **Impacto concreto:** pidió 5, llegaron 2 y se usaron 2 → la cadena dice «Llegó 2/5 → Usado 2/2» con los cuatro pasos en «hecho», sin paso actual en negrita, y la insignia es verde «Reservado»; la PWA marca la misma línea como incompleta («Llegó 2 de 5», tono info). La jefatura ve cerrado un pedido al que le faltan 3 y puede dejar de perseguir la compra.
- **Corrección:** en `lineProgress` exigir `arrived >= quantity` en ambos modos (`complete = arrived > 0 && arrived >= line.quantity && (!usage || used >= arrived)`) para que «Llegó 2/5» quede como paso actual; y que `stageMeta` devuelva «Llegó una parte» (`variant: "info"`) cuando `line.arrived < line.quantity`. Agregar el caso `quantity 5, arrived 2, used 2` a `parts-notes-inbox.test.tsx` (hoy sólo cubre 2/2).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-10)

### UI-NP-11 — Desde la OT en el PC no se puede pedir repuestos con una nota: sólo «Solicitar compra», y `/nueva?ot=` no tiene ningún enlace que lo use
- **Severidad · Categoría · Tamaño:** Medium · Faltante · M
- **Dónde:** `/mantencion/ot/[id]`, rol jefe_mantencion / supervisor_mantencion / admin_contrato con `mant:np:create`, pantalla escritorio; `components/mantencion/jefatura/ot/ot-sections.tsx:296-321`, `app/(app)/mantencion/ot/[id]/page.tsx:64-70`, `app/(app)/mantencion/notas-pedido/nueva/page.tsx:271-276`
- **Evidencia (leído en código):**
  ```
  ot-sections.tsx:316  description="Si hay que comprar un repuesto para esta orden, solicítalo desde aquí: la solicitud queda vinculada a la OT y al equipo."
  ot-sections.tsx:299  <Link href={partsRequestHref}>Solicitar compra</Link>     // /solicitudes/nueva?tipo=repuestos&ot=<id>
  nueva/page.tsx:274   `?ot=` abre el formulario con esa OT elegida …            // grep: ningún componente enlaza a /notas-pedido/nueva?ot= (sólo e2e)
  ```
- **Impacto concreto:** la sección «Repuestos» de la OT ofrece únicamente la vía directa de compra («solicítalo desde aquí»), que se salta la nota de pedido y con ella la opción de reservar de la bodega de la faena que el ADR define como primera salida (D2). Quien tiene `mant:np:create` y no `repuestos:create` no ve ningún camino para pedir desde la OT. El soporte de `?ot=` de la página nueva quedó huérfano.
- **Corrección:** agregar en `OtPartsRequestsSection` (acción de la `SectionCard` y en el vacío) un botón «Pedir repuestos» → `/mantencion/notas-pedido/nueva?ot=<id>` visible con `mant:np:create` y OT abierta, y reescribir el vacío: «Pide repuestos con una nota: jefatura los reserva de la bodega o los compra.» dejando «Solicitar compra» como secundario. Pregunta cerrada: ¿«Pedir repuestos» (nota) y «Solicitar compra» conviven en la OT (A) o la compra directa queda sólo en Solicitudes (B)?
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-11)

### UI-NP-12 — «Exportar Excel» de la bandeja abre un diálogo sin ningún control
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** `/mantencion/notas-pedido`, rol `mant:np:export`, pantalla todas; `components/mantencion/jefatura/notas-pedido/parts-notes-export-button.tsx:5-21`, `components/export-dialog.tsx:118-186`, `components/ui/export-button.tsx:98-121`
- **Evidencia (leído en código):**
  ```
  <ExportDialog endpoint="/api/mantencion/notas-pedido/export" title="Exportar notas de pedido" description={…} label="Excel" showDateRange={false} baseParams={params} />
  // ExportDialog: sin rango, sin faena, sin estados → sólo título + descripción + [Cancelar] [Descargar con ícono de filtro]
  ```
- **Impacto concreto:** un clic abre un modal que sólo repite lo que va a pasar y exige un segundo clic en «Descargar» (con un ícono de embudo); los filtros ya están en la URL de la página. Es un paso de más frente a `ExportLink` (descarga GET, mismo rótulo «Exportar Excel», ícono `EXPORT_ICON`, `secondary`) que el repo fija para este caso (`app/(app)/AGENTS.md`, A6).
- **Corrección:** cambiar a `ExportLink href={`/api/mantencion/notas-pedido/export?${query}`}` armando el query con `exportParamsOf`; la descripción de lo que trae el archivo («una fila por línea… el historial va en otra hoja») pasa a `aria-label`/`title` del enlace.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-12)

### UI-NP-13 — El estado de una nota de pedido se nombra, se pinta y se dibuja distinto en la app, la bandeja, la ficha del equipo, la ficha de la OT y el Excel
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** PWA «Mis notas» (`/m/mantencion`, rol mecánico) frente a `/mantencion/notas-pedido`, ficha de la nota, `/mantencion/equipos/[id]`, `/flota/[id]/mantencion`, ficha de la OT y Excel de notas, rol jefatura; `lib/mantencion/client/parts-notes-model.ts:67-81,93-97`, `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:210-233,272-289`, `note-status-badge.tsx:6-8`, `ot-parts-overview.tsx:87`, `components/mantencion/jefatura/equipos/equipment-parts-card.tsx:34`, `components/states/state-badge.tsx:75-99`, `lib/services/mantencion/parts-notes/export.ts:15,41-46`
- **Evidencia (leído en código):**
  ```
  // teléfono (parts-notes-model.ts:70-79)            // jefatura y Excel (parts-notes-format.ts:210-232)
  enviada: tone "wait" (ámbar)                       enviada: "signal" (naranja)
  en_espera: tone "wait" (ámbar)                     en_espera: "neutral"
  recibida_parcial: «Llegó una parte», "info"         recibida_parcial: «Recibida parcial», "success"
  anulada: tone "bad" (rojo)                         anulada: "neutral";  cerrada: "success"; aceptada, en_gestion: "info"
  Excel «Resolución»: «Pendiente» / «Desde stock» / «Rechazada»   (UI: «Pedido» / «Reservado» / «Rechazado»)
  ot-parts-overview.tsx:87     <span className="text-xs text-[var(--color-text-muted)]">{NOTE_STATUS_TEXT[note.status]}</span>   // texto plano
  equipment-parts-card.tsx:34  <Badge variant={NOTE_STATUS_TONE[note.status]} size="sm">…</Badge>                                    // Badge directo
  note-status-badge.tsx        <MetaBadge meta={{ label, variant: NOTE_STATUS_TONE[status] }} size="sm" />                           // bandeja y ficha
  ```
  El propio mapa dice «guía TRV-03: terminal = default, parcial = warning». El servicio de exportación importa el rótulo desde `components/mantencion/jefatura/...`.
- **Impacto concreto:** El mecánico ve su nota «Anulada» en rojo y «Llegó una parte»; jefatura la ve «Anulada» gris y «Recibida parcial» (y así sale en el Excel, donde la línea «Pedido» se llama «Pendiente»). La línea que jefatura marca «Reservado» el mecánico la ve «Llegó 2 de 5»: al hablar por teléfono no se entienden. Dentro de jefatura la misma nota aparece en tres formas (`NoteStatusBadge`, `Badge` suelto, texto plano sin tono): «Cerrada» es verde en la bandeja y gris plana en la OT; «Recibida parcial» (algo falta) sale verde de éxito; «Aceptada» y «En gestión» están en la pestaña de trabajo de jefatura pero van en azul de «espera de terceros», mientras el comentario del mapa dice que lo que espera a jefatura va en naranja.
- **Corrección:** Mover `NOTE_STATUS_TEXT`/`NOTE_STATUS_TONE` a `lib/mantencion/` (módulo puro, junto a `contracts.ts`) y que la app derive su `STATE_TEXT` de ahí; `equipment-parts-card.tsx:34` y `ot-parts-overview.tsx:87` pasan a `<NoteStatusBadge status={note.status} />`; ajustar el mapa (`cerrada` y `anulada` neutros, `recibida_parcial` `warning`); `RESOLUTION_TEXT` del Excel igual a `STAGE_TEXT` (Pedido / En compra / Reservado / Rechazado), sin paréntesis de rol. Preguntas cerradas: «¿«Recibida parcial» (A, igual que jefatura) o «Llegó una parte» (B, lenguaje del taller) en la app y en la web?»; «¿«Anulada» en gris (A) o en rojo (B) en ambas?»; «¿«En gestión» y «Aceptada» (líneas aún pendientes) pasan a naranja como «Enviada» (A) o se queda el azul y se corrige el comentario del mapa (B)?»
- **Fuera de UI:** servidor — el texto del Excel (`RESOLUTION_TEXT` en `lib/services/mantencion/parts-notes/export.ts:41`) y su import desde `components/`.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-13](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-13)

### UI-NP-14 (NP4-5) — Anular una recepción o una guía después de liberar a mano parte de la reserva falla con «Ya se usó en una orden de trabajo» sin que nada se haya usado
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** Bodega › Recepción (anular recepción) y Guías de despacho (anular guía), jefatura; `lib/services/mantencion/parts/allocations.ts:273-301,248`
- **Evidencia (leído en código):**
  ```
  contributions: … .where(and(bySource, eq(mantPartsAllocations.productId, input.productId), eq(…status, "activa")))   // sólo filas de ESA recepción/guía
  const cut = roundQty(Math.min(contributed, pending))
  const remaining = await allocationRemainingTx(tx, allocationId)
  if (toCents(remaining) < toCents(cut)) throw new Error(await consumerOf(tx, allocationId))
  ```
  La liberación manual escribe filas `source: "liberacion"` sin `receiptId` (`parts/release.ts:114-118`), así que no restan de `contributed`. Con una recepción que aportó 5 y 2 liberadas, `contributed = 5`, `remaining = 3` y se lanza `consumerOf`, que sin registros descontados devuelve «Ya se usó en una orden de trabajo.» (`allocations.ts:248`).
- **Impacto concreto:** jefatura libera 2 de 5 por error, luego descubre que la recepción era de otra OC y no puede anularla: el sistema afirma un consumo que no existe y la única salida es un ajuste de stock.
- **Corrección:** rebajar `min(contributed, remaining)` y dejar que la guarda del motor de stock decida si el resto está libre; decir «ya se usó» sólo cuando haya líneas `descontado`. Test PGlite: recepción 5, liberar 2, anular la recepción.
- **Fuera de UI:** servidor — `lib/services/mantencion/parts/allocations.ts` (`shrinkAllocationsForSourceTx`)
- **Mockup:** sin cambio visual

### UI-NP-15 (NAV-4) — El historial de la OT dice «Nota de pedido resuelta» por cada línea reservada o rechazada y no dice cuál repuesto ni cuánto
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/ot/[id]`, «Movimientos», jefatura; `components/mantencion/jefatura/ot/ot-labels.ts:31-32`, `components/mantencion/jefatura/ot/ot-aside.tsx:21-37,88-100`, `lib/services/mantencion/parts-notes/trail.ts:28-30`, `lib/services/mantencion/parts/allocations.ts:216-220`
- **Evidencia (leído en código):**
  ```
  ot-labels.ts:31  parts_note_resolved: "Nota de pedido resuelta",
  ot-labels.ts:32  parts_allocated: "Repuestos reservados para la orden",
  ```
  El evento guarda el detalle (`changeSet: { noteId, code, … }`, `{ productId, quantity, … }`) pero `changeText` sólo pinta `estimate_changed` y la clasificación; un rechazo muestra el motivo bajo la etiqueta «resuelta».
- **Impacto concreto:** al leer la OT, un rechazo de una línea se lee como resolución de la nota entera y una reserva no dice qué se reservó; hay que abrir la nota para saberlo.
- **Corrección:** etiquetas «Línea reservada», «Línea rechazada», «Línea enviada a compra» según el `changeSet`, con «2 × Filtro de combustible» y el código de la nota como enlace en la línea de detalle del evento.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-15)

### UI-NP-35 — «Enviada», «Urgente» y «Equipo detenido» comparten la misma píldora naranja, y en la cola «Por resolver» la columna «Estado» repite lo que ya dice la pestaña
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** /mantencion/notas-pedido (bandeja, todas las pestañas) y /mantencion/notas-pedido/[id], rol jefe_mantencion / supervisor_mantencion, todas las pantallas; `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:223-233` (`NOTE_STATUS_TONE`: `enviada: "signal"`), `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:36-43` (`NoteFlags`: `<Badge variant="signal" size="sm">{flag}</Badge>`), `components/mantencion/jefatura/notas-pedido/note-status-badge.tsx:6-8`
- **Evidencia (leído en código y reproducido):**
  ```
  // parts-notes-format.ts:224 — el estado «Enviada» usa el tono signal
  enviada: "signal",
  // parts-notes-table.tsx:42 — la bandera de prioridad usa el mismo Badge signal, al lado
  {flag && <Badge variant="signal" size="sm">{flag}</Badge>}
  ```
  Reproducido en la crítica del mockup (2026-11-29, `.impeccable/critique/2026-11-29T03-16-23Z__mockup-mantencion-2026-11-28-html.md`): en la pestaña de pendientes, «Enviada», «Por resolver», «Urgente» y «Equipo detenido» se dibujan como la misma píldora naranja de 11 px; la urgencia no se distingue de un estado normal.
- **Impacto concreto:** quien resuelve notas no ve de un vistazo cuál exige acción inmediata (equipo detenido) frente a una nota recién enviada: las cuatro se ven iguales. Dentro de la pestaña «Por resolver», la columna «Estado» repite la palabra de la pestaña o dice «Enviada», que el supervisor lee como otra cola. Contradice DESIGN.md (naranja = pendiente, urgencia sólo cuando hay acción real) y la regla A5 (una dimensión, una representación).
- **Corrección:** separar prioridad de estado. La prioridad («Equipo detenido», «Urgente») va con su propia forma junto al código de la nota —ícono `AlertTriangle` de lucide más texto en `text-[var(--color-danger-ink)]` para «Equipo detenido» y en `text-[var(--color-signal-ink)]` para «Urgente», sin píldora—; el estado dentro de una cola va en tono `neutral` (cambiar `enviada: "signal"` a `"neutral"` en `NOTE_STATUS_TONE`), y el naranja queda sólo para el contador de la pestaña. En la pestaña «Por resolver» la columna «Estado» se renombra «Etapa» y dice en qué punto está la nota («Enviada», «Aceptada»), nunca el nombre de la cola. Pregunta cerrada: ¿la prioridad va junto al código (A, recomendado) o en una columna «Prioridad» propia (B)?
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-35](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-35)

### UI-REG-1 — «Volver a la lista» desde la pestaña «Todos» cae en «Por revisar» y pierde la página
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/registros/[id]`, rol jefatura o supervisión con `mant:records:review`, pantalla todas; `app/(app)/mantencion/registros/page.tsx:81-88,110`, `lib/services/mantencion/records-filters.ts:201-218`, `app/(app)/mantencion/registros/[id]/page.tsx:36,43`
- **Evidencia (leído en código):**
  ```
  // page.tsx:110 (lista)
  if (!query.filters.review) listParams.set("revision", "todos")
  // records-filters.ts:208 (detalle): vuelve a escribir desde lo ya interpretado
  return { query, listQuery: recordQueryToParams(query).toString() }   // «todos» no es filtro: se pierde
  // records-panel-filters.test.ts:104
  expect(recordListHref("", 80)).toBe("/mantencion/registros?page=4")
  // page.tsx:87: sin `revision` en la URL
  redirect(hrefWith(params, { revision: canReview && !hasFilters ? "pendiente" : "todos" }))   // hrefWith borra `page`
  ```
- **Impacto concreto:** quien revisa en «Todos» (sin otros filtros), abre un registro y pulsa «Volver a la lista» o el migas «Registros firmados» aterriza en «Por revisar», página 1. Con «Todos» más un filtro conserva la pestaña, pero igual pierde la página. Lo mismo al terminar con «Marcar revisado y siguiente» cuando no quedan más (`queue.listHref`). La persona cree que sigue en la lista que dejó y revisa otro subconjunto.
- **Corrección:** que `recordListHref` agregue `revision=todos` cuando `listQuery` no trae `revision` (la misma convención de `page.tsx:110`) y que la redirección de `page.tsx:87` conserve `page` (`hrefWith` no debería borrarlo ahí). Actualizar el test de la línea 104.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REG-2 — El texto a medio escribir de «Observar» pasa de un registro al siguiente
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/registros/[id]`, rol jefatura o supervisión, escritorio; `components/mantencion/jefatura/registros/record-actions.tsx:55,85-89,147`, `app/(app)/mantencion/registros/[id]/page.tsx:73`, `components/ui/page-header.tsx:56-69`, `components/layout/top-bar.tsx:268-270`
- **Evidencia (leído en código):**
  ```
  const [text, setText] = React.useState("")                      // :55
  () => { setObserveOpen(false); setText("") }                   // :87 sólo en éxito
  <Button type="button" ... onClick={() => setObserveOpen(false)}>Cancelar</Button>   // :147 no limpia
  <RecordActions recordId={detail.id} ... />                      // page.tsx:73, sin key
  ```
  En escritorio las acciones viven en el TopBar (`{header.actions}` en una posición fija); con «Siguiente» o «Marcar revisado y siguiente» el componente es del mismo tipo en la misma posición y React conserva su estado.
- **Impacto concreto:** el supervisor escribe una observación para el registro A, cancela, pasa al B y al abrir «Observar» ve el texto de A ya cargado. Si pulsa «Enviar» sin releer, el mecánico del B recibe una corrección que no es suya y su registro queda «observado». (Inferido de la estructura de montaje; no ejecutado.)
- **Corrección:** `<RecordActions key={detail.id} …/>` en `page.tsx:73` y, además, limpiar `text` y `observe.setMessage("")` en el `onOpenChange` al cerrar.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REG-3 — «Observar» cierra el diálogo sin avisar que la observación se envió
- **Severidad · Categoría · Tamaño:** Medium · Faltante · S
- **Dónde:** `/mantencion/registros/[id]`, rol jefatura o supervisión, pantalla todas; `components/mantencion/jefatura/registros/record-actions.tsx:83-89`; el servicio responde `Observación enviada al mecánico (…)` en `lib/services/mantencion/record-lifecycle.ts:228`
- **Evidencia (leído en código):**
  ```
  observe.run(
    () => observeRecordAction({ recordId, text }),
    () => { setObserveOpen(false); setText("") },     // con onSuccess, useOperation no guarda mensaje
  )
  ```
  «Marcar revisado» sí hace `toast.success(result.message …)` (líneas 68-75).
- **Impacto concreto:** el diálogo desaparece y la única señal es que la insignia de la cabecera cambia a «Observado» tras la revalidación. Con conexión lenta se puede creer que no se envió y reenviar, dejando dos observaciones iguales para el mecánico.
- **Corrección:** en el `onSuccess` agregar `toast.success(result.message ?? "Observación enviada al mecánico.")`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-3)

### UI-REG-4 — La selección por lote deja elegir registros propios que el servidor va a saltar
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** `/mantencion/registros`, rol con `mant:records:review`, pantalla todas; `app/(app)/mantencion/registros/page.tsx:211`, `components/mantencion/jefatura/registros/record-selection.tsx:43,63-73,77-96`, `lib/mantencion/record-review-batch.ts:20-23`
- **Evidencia (leído en código):**
  ```
  rows={list.rows.map((row) => ({ id: row.id, status: row.status, review: row.review }))}   // sin autor
  export function isReviewableRecord(row) { return row.status !== "anulado" && row.review !== "revisado" }
  // record-lifecycle.ts:326: reason "propio" → «lo firmaste o ejecutaste tú»
  ```
  En el detalle sí se oculta el botón para lo propio (`[id]/page.tsx:80`, `!isOwnRecord(...)`); la lista no.
- **Impacto concreto:** «Seleccionar todos los de esta página» y la casilla de cada fila incluyen lo que la persona firmó o ejecutó. La barra dice «Marcar 12 como revisados» y el toast informa después «10 marcados; 2 los firmaste o ejecutaste tú». El conteo del botón no es el real.
- **Corrección:** pasar el id de la sesión al proveedor y no dibujar casilla ni contar los registros con `registeredById === sesión`. Eso cubre el caso común (firma propia); cubrir también «ejecutó» exige `executorUserId` en `RecordListRow`.
- **Fuera de UI:** servidor (opcional): `records-query.ts` debe devolver `executorUserId` por fila para cubrir el caso «ejecutó»
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-4)

### UI-REG-5 — El diálogo de «Anular» no dice que los repuestos vuelven a la bodega
- **Severidad · Categoría · Tamaño:** Medium · Faltante · S
- **Dónde:** `/mantencion/registros/[id]`, rol jefatura con `mant:records:void`, pantalla todas; `components/mantencion/jefatura/registros/record-actions.tsx:154-169`; efecto en `lib/services/mantencion/record-lifecycle.ts:98-121,168`
- **Evidencia (leído en código):**
  ```
  description="Queda visible como anulado y deja de contar en lecturas, estado de equipos y el Panel. No se puede deshacer."
  // servicio: reverseRecordStock → `ingreso_anulacion` en la bodega de la faena y cierra como «sin movimiento» las líneas pendientes
  ```
- **Impacto concreto:** quien anula una correctiva con repuestos descontados de bodega no sabe que se genera un ingreso de stock (ni que la anulación se rechaza si la faena de la bodega está cerrada). Anula por un error de lectura y mueve inventario sin saberlo.
- **Corrección:** agregar al texto «Si el registro descontó repuestos de la bodega, vuelven al stock.» (sin condicionar, el diálogo no conoce el dato). Mantener «No se puede deshacer.».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-5)

### UI-REG-6 — El estado «por revisar» de un registro dice «Pendiente» en el Excel y «Por revisar» en pantalla
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/registros` (pestaña, insignia) frente a los Excel de Registros y de historial del equipo, rol jefatura; `lib/mantencion/format.ts:159`, `lib/services/mantencion/export-records.ts:144`, `lib/services/mantencion/export-equipment-history.ts:110`, `components/mantencion/jefatura/shared/record-badges.tsx:22`, `app/(app)/mantencion/registros/page.tsx:63`
- **Evidencia (leído en código):**
  ```
  format.ts:159          export const REVIEW_LABEL = { pendiente: "Pendiente", observado: "Observado", revisado: "Revisado" }
  record-badges.tsx:22   return showPending ? <Badge variant="neutral" size="sm">Por revisar</Badge> : null
  registros/page.tsx:63  { value: "pendiente", label: "Por revisar", count: counts.pendiente, countTone: "signal" }
  ```
- **Impacto concreto:** quien filtra «Por revisar» en pantalla y exporta recibe una columna «Revisión» con «Pendiente»; «Pendiente» además se confunde con el «Folio pendiente» y con «pendiente de envío» de la app.
- **Corrección:** `REVIEW_LABEL.pendiente = "Por revisar"` y que `record-badges.tsx:22`, la pestaña de `registros/page.tsx:63` y los Excel lean `REVIEW_LABEL` (una sola fuente).
- **Fuera de UI:** ninguno (cambia el texto de una columna del Excel de Registros y de la hoja de vida del equipo).
- **Mockup:** sin cambio visual

### UI-REG-7 (REG4-3) — «Por revisar» incluye registros de un equipo trasladado que quien mira no puede revisar, y el lote responde «N no se encontraron»
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/registros?revision=pendiente`, supervisor de la faena de destino; `lib/services/mantencion/records-query.ts:53` y `access.ts:73-86` (la lista sigue al equipo trasladado), `components/mantencion/jefatura/registros/record-selection.tsx:36-60`, `app/(app)/mantencion/registros/page.tsx:218-224`, `lib/services/mantencion/record-lifecycle.ts:318-322`
- **Evidencia (leído en código):** `RecordSelectionProvider rows={list.rows.map((row) => ({ id, status, review }))}`: la fila no lleva si quien mira puede actuar. `markRecordsReviewed` salta con `no_encontrado` todo registro cuya faena no está en el alcance (`!canActOnRecord(visibility, record)`), y el contador de la pestaña cuenta esos registros.
- **Impacto concreto:** tras un traslado, el supervisor de destino ve en «Por revisar» (y en la cifra del Panel) registros de la faena de origen, los selecciona con «Seleccionar todos» y el lote falla en parte con un mensaje que no explica la causa; en el detalle el botón no aparece.
- **Corrección:** exponer `canAct` en `RecordListRow` (misma regla `canActOnRecord`), excluir esas filas de la selección y de `loadRecordReviewCounts`, y mostrarlas con «De otra faena: sólo lectura».
- **Fuera de UI:** servidor — `records-query.ts` (`listRecords`, `loadRecordReviewCounts`)
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-7)

### UI-REG-8 (UI4-4) — Registros firmados y el Historial dicen «Todas las faenas» a quien sólo ve las suyas
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/mantencion/registros`, `/mantencion/registros/historicos`, administrador de contrato y supervisor; `components/mantencion/jefatura/registros/records-filters.tsx:99`, `components/mantencion/historial/history-filters.tsx:85`
- **Evidencia (leído en código):** `emptyLabel="Todas las faenas"` en ambos; OT y Equipos reciben `allWorksitesLabel(...)` desde la página (`ot/page.tsx:149`, `equipos/page.tsx:127`) y dicen «Todas tus faenas» (`lib/auth/worksite-label.ts:16-17`).
- **Impacto concreto:** quien tiene alcance limitado lee que ve la empresa entera, contra la regla escrita en `lib/auth/worksite-label.ts:6-8`.
- **Corrección:** pasar `allWorksitesLabel={allWorksitesLabel(equipmentScope(viewer) === "all")}` desde `registros/page.tsx` y `historicos/page.tsx` como ya hacen Equipos y OT.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-8)

### UI-REG-24 — En Registros firmados la columna «Estado» dice «Cerrada» para una correctiva cuya OT sigue «Por recibir»
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/registros`, rol jefe_mantencion, escritorio y móvil; `components/mantencion/jefatura/registros/records-table.tsx:60-70` (`RecordState`)
- **Evidencia (reproducido):**
  ```
  // records-table.tsx:61-70
  if (row.kind === "P") { primary = row.notDoneCount > 0 ? <span …>{n} ítems no realizados</span> : <span className={QUIET}>Completa</span> }
  else if (row.workshop) { primary = <span …>En taller · {días}</span> }
  else { primary = <span className={QUIET}>Cerrada</span> }        // correctiva sin taller
  ```
  Reproducido: MC-STF-0081 (vinculada a OT-STF-0023, que en su detalle está «Por recibir») y MC-STF-0079 aparecen con «Cerrada»; las preventivas dicen «Completa» o «1 ítem no realizado»; las que están en el taller dicen «En taller · 3 días». La misma columna mezcla tres significados (estado del taller, completitud de la pauta y, en notas, revisión) y usa «Cerrada», que es un estado de OT — captura `audit/mantencion-ui-2026-11-28/desk/30-registros-por-revisar.png`
- **Impacto concreto:** jefatura lee «Cerrada» como «la OT está cerrada» y deja de mirar una orden que aún espera recepción o conformidad.
- **Corrección:** renombrar la rama sin taller de las correctivas a «Fuera de taller» (el equipo ya salió) y el encabezado de la columna a «Resultado»; no reusar palabras del ciclo de la OT («Cerrada», «Por recibir»). La misma función `RecordState` pinta la tarjeta móvil.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-24](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-24)

### UI-HIS-1 — La columna «Lectura» del Historial muestra el número crudo del formulario, sin unidad ni separador
- **Severidad · Categoría · Tamaño:** Medium · Error · L
- **Dónde:** `/mantencion/registros/historicos`, `/mantencion/registros/historicos/[id]`, ficha del equipo (línea de tiempo), todos los roles; `components/mantencion/historial/history-table.tsx:71,111`, `components/mantencion/historial/history-preview.tsx:82`, `app/(app)/mantencion/registros/historicos/[id]/page.tsx:124`, `components/mantencion/historial/equipment-timeline.tsx:47`; origen en `lib/services/mantencion/maintenance-work.ts:268`, `lib/services/mantencion/consolidated-workbook.ts:473`
- **Evidencia (leído en código):**
  ```
  reading: textOrNull(row.readingText),                 // maintenance-work.ts:268: texto tal cual del Excel
  readingText: text(row.get("ODOMETRO_HOROMETRO"))      // consolidated-workbook.ts:473: una columna para km y h
  // equipment-timeline.test.tsx:153: reading: "14568"  /  trinorma-consolidado-pglite.test.ts:125: readingText: "0"
  // los registros de la plataforma sí: formatReading(row.reading, ...) → «40.312 km» (maintenance-work.ts:471)
  ```
- **Impacto concreto:** en la misma columna conviven «40.312 km» (registro), «12.345 km · 1.234 h» (OT) y «14568» o «0» (formulario). Sin unidad no se sabe si 5400 son km o h, y un «0» (dato no informado) se lee como lectura real. Es la regla de unidad km/h visible de la especificación §14.
- **Corrección:** al armar la fila del historial, si el texto es numérico, formatearlo con `formatReading(valor, unidad del equipo)` (unidad de `effectiveUnitSql` del equipo vinculado) y mostrar «—» para «0» o vacío; si el equipo no está vinculado o el texto no es numérico, dejar el texto original con la nota «sin unidad».
- **Fuera de UI:** servidor: `maintenance-work.ts` (`loadHistoricalRows`) debe resolver la unidad del equipo y normalizar `readingText`
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-1)

### UI-HIS-2 — La cifra de trabajos aparece tres veces seguidas en el Historial (A5)
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/historicos`, vista «Historial», todos los roles, escritorio; `app/(app)/mantencion/registros/historicos/page.tsx:133,168`, `components/mantencion/historial/history-summary.tsx:60`
- **Evidencia (leído en código):**
  ```
  <p>{plural(ordered.length, "trabajo", "trabajos")} {periodText(effective)} …</p>      // page.tsx:168
  { key: "trabajos", label: "Trabajos", value: summary.total }                          // history-summary.tsx:60
  label: `Todos (${allTypes})`                                                          // page.tsx:133
  // summary.total = filas del período = ordered.length (maintenance-work.ts:687)
  ```
- **Impacto concreto:** «N trabajos del … al …», el tile «Trabajos N» y la pestaña «Todos (N)» dicen lo mismo en menos de 300 px. La regla A5 y el propio comentario de `HistorySummary` («los conteos por tipo no se repiten aquí») piden una sola representación; con un filtro de tipo activo, «Todos (N)» además difiere de las otras dos y confunde.
- **Corrección:** quitar el tile «Trabajos» de la tira (quedan «Horas hombre» y «Días en taller») y dejar la frase de arriba, que también cubre la vista «Equipos por mes».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-2)

### UI-HIS-3 (NAV-18) — El Historial apila tres controles segmentados (vista, tipo, agrupar) más cinco filtros y dos acciones antes de la primera fila, y «Agrupar» repite lo que ya hace la matriz «Equipos por mes»
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** `/mantencion/registros/historicos`, todos los roles, escritorio y móvil; `app/(app)/mantencion/registros/historicos/page.tsx:73-77,92,132-140,180-183`, `components/mantencion/historial/history-table.tsx:160-168`, `components/mantencion/historial/history-filters.tsx`
- **Evidencia (leído en código):**
  ```
  viewItems: «Historial» | «Equipos por mes» | «Respuestas de formularios · N por completar»
  typeItems: «Todos (N)» | «Correctivas (n)» | «Preventivas (n)» | «Predictivas (n)» | «Sin clasificar (n)»
  groupItems: «Sin agrupar» | «Por equipo» | «Por mes»      // sólo en la vista Historial
  ```
  «Por equipo» y «Por mes» agrupan filas por equipo y por mes, que es lo que ya hace la matriz «Equipos por mes» (equipo × mes). Entre el primer y el segundo control van además la barra de filtros, una frase, un desplegable y el resumen.
  Más `HistoryFilters` (cinco filtros), «Qué cuenta» y las acciones «Exportar Excel» e «Importar respuestas de formularios» (`historicos/page.tsx:127-136,164-166`).
- **Impacto concreto:** hay cuatro formas de cortar el mismo conjunto por equipo y mes (matriz, agrupar por equipo, agrupar por mes, filtro de equipo por enlace). La persona no sabe cuál usar, y «Agrupar» con paginación reparte un equipo entre páginas (el encabezado debe aclarar «en esta página»). Son tres niveles de control antes de la primera fila; la regla A5 («una dimensión, una representación») pide un solo control por dimensión.
- **Corrección:** Pregunta cerrada: «¿(A) quitar «Agrupar» y dejar la matriz «Equipos por mes» como única vista agregada, con la tabla ordenable; o (B) fundir vista y agrupación en un solo control «Ver como: Lista | Por equipo | Por mes | Equipos por mes»?» En ambos casos, mover el tipo de acción (Todos + cuatro tipos) a «Más filtros», de modo que quede un solo control segmentado antes de la primera fila.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-3)

### UI-HIS-4 — El período del Historial es un `Select` de tres opciones, contra la regla de período
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** `/mantencion/registros/historicos` y `/mantencion/registros` (filtros «Desde/Hasta»), todos los roles, escritorio y móvil; `components/mantencion/historial/history-filters.tsx:14-18,65-68,87-93`, `components/mantencion/jefatura/registros/records-filters.tsx:104-111`; regla en `DESIGN.md` § «Período: tres patrones» y `components/ui/period-control.tsx:12-22`
- **Evidencia (leído en código):**
  ```
  const PERIOD_OPTIONS = [{ value: "12m", label: "Últimos 12 meses" }, { value: "todo", label: "Todo el historial" }, { value: "personalizado", label: "Rango de fechas" }]
  <OptionSelect aria-label="Período del historial" ... onValueChange={changePeriod} />
  ```
  La regla: «Ventana móvil relativa a hoy → `SegmentedControl`»; «período de calendario → `PeriodControl` en `PageHeader.actions`». Dentro de Mantención ya hay otro control de ventana en el Panel (`SegmentedControl` 7 días / 30 días / Este mes / Todo).
- **Impacto concreto:** el mismo gesto («cuánto hacia atrás») se hace con un `SegmentedControl` en el Panel, con un `Select` en el Historial y con dos fechas sueltas en Registros. El `Select` esconde las opciones y al elegir «Rango de fechas» aparecen dos pickers que desplazan la barra.
- **Corrección:** ¿A o B? (A) Historial con `SegmentedControl` «12 meses | Todo | Rango» más los dos `DatePicker` cuando es rango, y Registros con `PeriodControl mode="range"` en `PageHeader.actions`; (B) declarar una excepción por escrito en `DESIGN.md` para filtros de fecha de listas. Hoy no hay ninguna de las dos.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-4)

### UI-HIS-5 — Si falla la importación del historial, el mensaje de error se pierde en un toast
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/registros/historicos/importar`, rol con `mant:equipment:manage` y `mant:records:view_all`, pantalla todas; `components/mantencion/jefatura/registros/historical-import-panel.tsx:24,155-159`; comportamiento de `lib/hooks/use-operation.ts` con `feedback: "toast"`
- **Evidencia (leído en código):**
  ```
  const commit = useOperation({ feedback: "toast" })                                   // :24
  {commit.message && commit.messageTone === "error" && <Callout tone="danger" role="alert" ...>}   // :159
  // use-operation.ts: con feedback "toast" el fallo llama toast.error y NO setMessage → commit.message siempre es ""
  ```
- **Impacto concreto:** el `Callout` de error de la línea 159 es código muerto. Un fallo como «No se pudo importar. No se guardaron cambios.» dura unos segundos en un toast, el panel vuelve a la vista previa con «Importar respuestas de formularios» habilitado y la persona puede reintentar sin haber leído el motivo, sobre una carga de hasta 10.000 filas.
- **Corrección:** usar `useOperation()` (modo mensaje) para `commit` y llamar `toast.success` en su `onSuccess`, para que el `Callout` persistente funcione; o quitar el `Callout` y mostrar `commit.message` bajo el botón.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-5)

### UI-HIS-6 — Identificar equipo y faena de una respuesta es definitivo y el formulario no lo dice
- **Severidad · Categoría · Tamaño:** Medium · Faltante · L
- **Dónde:** `/mantencion/registros/historicos/[id]`, rol con `mant:equipment:manage` y `mant:records:view_all`, pantalla todas; `components/mantencion/jefatura/registros/historical-link-form.tsx:22-25`; regla en `lib/services/mantencion/historical-import.ts:345`
- **Evidencia (leído en código):**
  ```
  <Callout tone="warning">Compara los datos originales antes de elegir. La asociación queda registrada con tu usuario.</Callout>
  <Button type="submit" loading={save.pending} disabled={!vehicleId && !worksiteId}>Guardar</Button>
  // servicio: if ((input.vehicleId && current.vehicleId) || ...) return { message: "El equipo o la faena ya estaba identificado. Recarga la página para revisarlo." }
  ```
- **Impacto concreto:** al guardar, el trabajo pasa a contar en el historial del equipo y en el Panel, y no existe camino en pantalla para corregir un equipo equivocado (el servicio rechaza cualquier cambio posterior). El botón «Guardar» y el aviso no dicen que es definitivo, y «conciliar» es de las acciones con consecuencias que el estándar pide confirmar.
- **Corrección:** ¿A o B? (A) agregar al aviso «Una vez guardado, no se puede cambiar desde la plataforma.» y un `ConfirmDialog` con el equipo y la faena elegidos y el verbo «Identificar»; (B) permitir re-identificar con motivo y bitácora (toca servidor).
- **Fuera de UI:** servidor (sólo en B): `historical-import.ts` `linkHistoricalRecord` debe aceptar un cambio con motivo
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-6)

### UI-HIS-15 — «Ver todo el historial de este equipo» abre un Historial vacío porque los registros firmados cuentan desde el 01-12-2026; la pantalla promete lo contrario y no lo explica
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/flota/[id]/mantencion` → `/mantencion/registros/historicos?equipo=…&periodo=todo`, rol jefe_mantencion, escritorio; `app/(app)/mantencion/registros/historicos/page.tsx:82` (descripción) y `:187-189` (vacío), `lib/services/mantencion/maintenance-work.ts:28-42,420-422` (el Historial cuenta registros firmados sólo desde el corte) y `:551-562` (`loadEquipmentTimeline`, la ficha, sin corte)
- **Evidencia (reproducido):**
  ```
  // historicos/page.tsx:82
  description="Todo lo que se le hizo a los equipos: formularios anteriores, órdenes de trabajo y registros firmados."
  // maintenance-work.ts:420-421   Historial (mode "panel")
  filter.mode === "panel" ? and(recordCountsOnItsOwnSql(), sql`${mantRecords.workDate} >= ${FORMS_CUTOVER_DATE}`)
  // maintenance-work.ts:422       línea de tiempo de la ficha (mode "timeline"): recordCountsOnItsOwnSql() sin corte
  ```
  Reproducido (`t5b.mjs`): KA-142 → la ficha lista 12 registros firmados (18 enlaces, cada uno repetido) y «Ver todo el historial» lleva a `Todos (0) · Correctivas (0) · Preventivas (0)`; KA-141 → 13 enlaces en la ficha y `Todos (1)`; TO-29 → 15 y `Todos (1)` (sólo la OT). El encabezado dice «Todo lo que se le hizo a los equipos: formularios anteriores, órdenes de trabajo y registros firmados.» y el vacío «No hay trabajos para mostrar · Prueba con otra búsqueda o quita los filtros» — captura `audit/mantencion-ui-2026-11-28/tareas/T5-historial-vacio-ka142.png`
- **Impacto concreto:** en la tarea «todo lo que se le hizo a un equipo el mes pasado» la ruta natural —ficha, «Ver todo el historial»— termina en cero trabajos para un equipo con 12 registros firmados, dos de ellos de noviembre; la persona concluye que el equipo no se mantuvo. La salida real es Registros firmados con filtro de equipo y fechas (5 clics más) o el listado sin período de la ficha. Es la misma regla de corte que UI-PAN-2 describe para el Panel.
- **Corrección:** hasta el corte, un aviso fijo sobre la tabla (con `equipo` o con un período que toque antes del 01-12): «Los registros firmados en la plataforma cuentan desde el 01-12-2026. Antes de esa fecha están en Registros firmados.» con enlace a `/mantencion/registros?equipo=…` (fechas con `FORMS_CUTOVER_DATE` y `formatDate`, como en UI-PAN-2); y la descripción: «Todo lo que se le hizo a los equipos: formularios anteriores y órdenes de trabajo; desde el 01-12-2026 también los registros firmados.» Pregunta cerrada: «¿El Historial de un equipo (`?equipo=`) cuenta lo mismo que la ficha, con los registros firmados anteriores al 01-12-2026 (A, toca servidor: usar `mode: "timeline"` con `equipo`), o sólo se avisa la diferencia (B)?»
- **Fuera de UI:** ninguno con B (la regla del corte es intencional y está documentada); servidor sólo con A.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-15)

### UI-EQ-2 (UI4-3, EQ-18) — «Incorporar desde la flota» depende del buscador de la barra superior, pero la barra lo oculta en esa ruta
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /mantencion/equipos/incorporar, rol `mant:equipment:manage`, escritorio y móvil; `components/layout/top-bar.tsx:82`, `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:36-41,52,83-88,245`
- **Evidencia (leído en código):**
  ```
  // top-bar.tsx:82   (comentario dice que sólo cubre «Importar» y la ficha)
  /^\/mantencion\/equipos\/[^/]+$/,
  // fleet-incorporation-panel.tsx:52
  const { searchQuery } = useSafeShellHeader()
  // :245   «Ningún vehículo coincide con la búsqueda o la faena elegida.»
  ```
- **Impacto concreto:** el patrón también calza `/mantencion/equipos/incorporar`, así que no hay caja de búsqueda y `searchQuery` queda siempre vacío. Con decenas de vehículos por incorporar sólo se puede filtrar por faena y recorrer la tabla a ojo; el mensaje vacío menciona una búsqueda que no existe. Lo único que cae es el tiempo, pero es la tarea de la pantalla.
- **Corrección:** en `top-bar.tsx` cambiar el patrón a `/^\/mantencion\/equipos\/(?!incorporar$)[^/]+$/` y actualizar su comentario («Importar» y la ficha). Otro módulo afectado: ninguno (sólo esa regex). Agregar `expect(hidesShellSearch("/mantencion/equipos/incorporar")).toBe(false)` en `components/layout/top-bar-own-search.test.ts` (hoy no cubre `/mantencion/equipos/*`). Alternativa: darle al panel su propio buscador rotulado «Código, patente o tipo».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-2)

### UI-EQ-3 — Los filtros de «Equipos» muestran 7 controles a la vez sin «Más filtros (N)»
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** /mantencion/equipos, roles con `flota:view` (7 controles; sin él, 6), escritorio y móvil; `components/mantencion/jefatura/equipos/equipment-filters.tsx:82-111`
- **Evidencia (leído en código):**
  ```
  <OptionSelect aria-label="Filtrar por faena" .../>   <OptionSelect aria-label="Filtrar por tipo de equipo" .../>
  <OptionSelect aria-label="Filtrar por pauta" .../>   <OptionSelect aria-label="Filtrar por estado de mantención" .../>
  {canViewGps && <OptionSelect aria-label="Filtrar por estimación GPS" .../>}
  <Checkbox id="eq-f-taller" label="En taller" .../>   <Checkbox id="eq-f-bajas" label="Mostrar dados de baja" .../>
  ```
- **Impacto concreto:** A2 pide 4-6 primarios y el resto tras «Más filtros (N)». En 1280 px la barra ocupa dos filas y en 390 px siete controles apilados empujan la lista bajo el pliegue. «Estimación GPS» además repite la dimensión de estado de «Mantención» (A5).
- **Corrección:** dejar primarios faena, tipo, pauta y «Mantención»; pasar «Estimación GPS», «En taller» y «Mostrar dados de baja» a `overflowFilters` de `FilterToolbar` con `activeCount` y `overflowTitle="Más filtros de equipos"`; los chips actuales ya existen. Otro módulo afectado: ninguno (prop existente de `FilterToolbar`).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-3)

### UI-EQ-4 (EQ4-2) — «Sin lecturas» no dice qué falta ni cómo salir, y «Falta completar» no los cuenta
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/equipos`, `/flota/[id]/mantencion`, jefatura; `components/mantencion/jefatura/equipos/equipment-read-sections.tsx:73-79`, `app/(app)/mantencion/equipos/page.tsx:108-130`, `lib/mantencion/status.ts:51`
- **Evidencia (leído en código):** la tarjeta sólo tiene texto de apoyo para `status.state === "sin_preventiva"` (`:73`); para `sin_lecturas` muestra el estado y rayas. La tira «Falta completar» lista sólo «sin pauta» y «vehículos por incorporar».
- **Impacto concreto:** los camiones que pasaron a horas quedan «Sin lecturas» con tres rayas y nadie les dice que falta la lectura inicial en «Editar plan de mantención» ni cuántos son; no se pueden planificar.
- **Corrección:** en la ficha: «Falta la lectura inicial. Cárgala en «Editar plan de mantención» o espera la primera firma.»; en «Falta completar» una línea «N equipos sin lecturas» con enlace a `?estado=sin_lecturas`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-4)

### UI-EQ-5 (EQ4-4) — «Falta completar» dice «Sólo falta su marca y su pauta» incluso para vehículos bloqueados que no se pueden incorporar
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/mantencion/equipos`, jefatura; `app/(app)/mantencion/equipos/page.tsx:70,122-127`, `lib/services/mantencion/fleet-incorporation.ts:68-100`, `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:158`
- **Evidencia (leído en código):** `pendingFleet = (await listIncorporationCandidates(…)).length` cuenta también los candidatos con `blocker` (sin código o con patente inválida) y el aviso dice `… en Mantención. Sólo falta su marca y su pauta.`
- **Impacto concreto:** el aviso promete algo falso para esos vehículos; en «Incorporar desde la flota» aparecen deshabilitados con «asígnalo en Vehículos» sin enlace al vehículo.
- **Corrección:** contar `!blocker` en «Sólo falta su marca y su pauta», decir aparte «N necesitan arreglo en Flota» y enlazar cada bloqueo a `/flota/<id>`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-5)

### UI-EQ-6 (EQ4-3) — La importación de equipos no dice en qué unidad quedará cada uno: «Listas» dice «kilómetros» para camiones que nacen en horas
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** `/mantencion/equipos/importar`, jefatura; `lib/services/mantencion/equipment-import.ts:583-603`, `components/mantencion/jefatura/equipos/equipment-import-preview.tsx` (sin columna de unidad)
- **Evidencia (leído en código):** la hoja «Listas» saca «Se mide en (por defecto)» de `types[index]?.unit` (la unidad del tipo); la regla real (camiones y tractocamiones en horas salvo Biodiversa, `lib/mantencion/equipment-unit.ts`) sólo está en una nota de la hoja de instrucciones (`:624`). La vista previa no muestra la unidad resultante.
- **Impacto concreto:** quien carga un camión con 250.000 (km) cree que queda en kilómetros; nace en horas y la lectura inicial queda 250.000 h sin aviso.
- **Corrección:** columna «Se medirá en» en la vista previa de cada fila (con la unidad efectiva) y un aviso cuando la lectura no es razonable para esa unidad; en «Listas», rotular el tipo con la unidad efectiva.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-6)

### UI-EQ-14 — En «Incorporar desde la flota» el marcado de móvil mete un `<p>` dentro de una `<dl>` y el lector de pantalla no anuncia por qué el vehículo no se puede incorporar
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/mantencion/equipos/incorporar`, rol jefe_mantencion, móvil 390 (la tabla de escritorio no tiene el defecto); `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:265-267`, contenedor `components/ui/responsive-data-list.tsx` (los `children` van dentro de una `<dl>`)
- **Evidencia (reproducido):**
  ```
  // fleet-incorporation-panel.tsx:265-267  (hijos directos de la <dl> de ResponsiveDataListCard)
  {rowErrors.length > 0 && <p className="col-span-2 text-xs text-[var(--color-danger-ink)]">{rowErrors.join(" ")}</p>}
  {item.blocker ? (<p className="col-span-2 text-sm text-[var(--color-warning-ink)]">{item.blocker}</p>) : (…)}
  ```
  Reproducido: axe `definition-list (serious) ×5` en `li:nth-child(1..5) > article > dl`: «dl element has direct children that are not allowed: p» (`<p class="col-span-2 text-sm text-[var(--color-warning-ink)]">No tiene código interno…`). Sólo aparece en la vista de tarjetas (móvil); a 1440 es tabla y no se detecta — captura `audit/mantencion-ui-2026-11-28/mobile/53-equipo-incorporar.png`
- **Impacto concreto:** un lector de pantalla no anuncia el motivo por el que el vehículo no se puede incorporar («No tiene código interno», «La patente … ya existe»), que es justo lo que la persona necesita para corregir.
- **Corrección:** sacar los dos `<p>` de la `<dl>`: usar `<ResponsiveDataListField label="No se puede incorporar"><span className="text-[var(--color-warning-ink)]">{item.blocker}</span></ResponsiveDataListField>` (primitiva que ya existe) y, para `rowErrors`, el mismo campo con `label="Revisa"`; revisar también el `<div className="col-span-2 …">` de controles de la rama sin bloqueo, que es hijo directo de la misma `<dl>`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-FIC-2 — «Ver todas en la lista de órdenes» cuenta todas las OT pero abre sólo las abiertas y busca por texto
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /flota/[id]/mantencion, roles con permiso de OT, escritorio y móvil; `components/mantencion/jefatura/equipos/equipment-life-section.tsx:193-201`, `lib/services/mantencion/equipment-life.ts:276-282`, `lib/services/mantencion/work-orders/query.ts:88-100`, `components/mantencion/jefatura/ot/ot-filters.ts:17,47`
- **Evidencia (leído en código):**
  ```
  description={rows.length ? `${plural(total, "orden", "órdenes")} de reparación o mantención en taller` : ...}
  <Link href={`/mantencion/ot?estado=abiertas&q=${encodeURIComponent(code)}`}>Ver todas en la lista de órdenes</Link>
  // equipment-life.ts: where = and(eq(vehicleId), ne(status, "anulada"), scope)  -> total incluye cerradas
  // query.ts:  q -> equipmentSnapshot->>'code' ilike %q%   (KA-1 calza KA-10, KA-100…)
  ```
- **Impacto concreto:** la tarjeta dice «23 órdenes» y el enlace «Ver todas» muestra las 3 abiertas; las cerradas (lo que se le hizo el mes pasado) quedan fuera sin aviso. Además `q=KA-1` trae también KA-10…KA-19: mezcla OT de otros equipos en la lista de «este» equipo.
- **Corrección:** usar el parámetro exacto `equipo=${vehicleId}` (ya existe en `OT_FILTER_PARAMS`) en vez de `q`, pasar `vehicleId` a `EquipmentLifeSection` y rotular según lo que abre: «Ver las abiertas en la lista de órdenes» (`estado=abiertas`) más, si hay cerradas, «Ver las cerradas» (`estado=cerrada`). Pregunta cerrada: «¿Dos enlaces (abiertas y cerradas) o uno solo a la pestaña con más órdenes?»
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-2)

### UI-FIC-3 — «Incorporar a Mantención» desde la ficha lleva a la lista general sin el vehículo elegido
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** /flota/[id]/mantencion (vehículo sin ficha de mantención), rol `mant:equipment:manage`, todas; `app/(app)/flota/[id]/mantencion/page.tsx:67-81`, `app/(app)/mantencion/equipos/incorporar/page.tsx:21-44`
- **Evidencia (leído en código):**
  ```
  <Button asChild variant="primary" size="sm"><Link href="/mantencion/equipos/incorporar">Incorporar a Mantención</Link></Button>
  // incorporar/page.tsx:21  export default async function IncorporateFleetPage()  (sin searchParams)
  ```
- **Impacto concreto:** la persona viene de la ficha de un vehículo concreto, pulsa el botón y cae en una tabla con todos los vehículos pendientes, donde debe volver a encontrarlo, marcarlo y completar marca y pauta (y, por UI-EQ-2, sin buscador). Es la doble digitación que esa pantalla decía evitar.
- **Corrección:** enlazar a `/mantencion/equipos/incorporar?vehiculo=${ctx.vehicle.id}`; la página lee `searchParams.vehiculo` y el panel arranca con ese vehículo marcado, la lista filtrada a él (con «Ver todos los pendientes») y el foco en su marca. Tras incorporar, volver a la ficha.
- **Fuera de UI:** ninguno (la página y el panel; sin servicio).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-3)

### UI-FIC-4 — «Desde hoy» en «Días en taller» de una OT ya terminada el mismo día
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /flota/[id]/mantencion, «Órdenes de trabajo», roles con permiso de OT, escritorio y móvil; `components/mantencion/jefatura/equipos/equipment-life-section.tsx:168-171,230,267`; igual texto en `components/mantencion/jefatura/ot/ot-table.tsx:29`
- **Evidencia (leído en código):**
  ```
  function stayText(row) {
    if (row.daysInWorkshop == null) return "—"
    return row.daysInWorkshop === 0 ? "Desde hoy" : plural(row.daysInWorkshop, "día", "días")
  }
  // workshop-time.ts:104  suma días calendario por tramo; un tramo cerrado el mismo día da 0
  ```
- **Impacto concreto:** una reparación de un día de hace tres semanas (cerrada, con salida) se lee «Desde hoy», como si el equipo hubiera entrado hoy y siguiera allí; justo la OT que se busca al preguntar «qué se le hizo el mes pasado». La línea de tiempo ya evita esto con «nada si salió el mismo día» (`equipment-timeline.tsx:22-29`).
- **Corrección:** `row.workshopExitAt ? (days === 0 ? "Mismo día" : plural(days, "día", "días")) : (days === 0 ? "Desde hoy" : plural(...))`. Aplicar el mismo cambio a `ot-table.tsx:29` (superficie OT).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-4)

### UI-FIC-5 — El foco se pierde al abrir y al cerrar «Editar plan de mantención»
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** /flota/[id]/mantencion, rol `mant:equipment:manage`, teclado y lector de pantalla; `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:105,113-134`, `components/mantencion/jefatura/equipos/equipment-plan-form.tsx:70-86`
- **Evidencia (leído en código):**
  ```
  {edit && !editing && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>...Editar plan de mantención</Button>}
  {edit && editing ? <EquipmentPlanForm ... onCancel={() => setEditing(false)} onSaved={() => setEditing(false)} /> : ...}
  ```
- **Impacto concreto:** al activar el botón este se desmonta (`!editing`), el foco cae al `body` y el formulario nuevo no lo recibe; quien usa teclado vuelve a recorrer la cabecera y las pestañas. Al guardar o cancelar pasa lo mismo al revés. WCAG 2.4.3 (orden del foco).
- **Corrección:** `ref` al `<form aria-label="Editar plan de mantención" tabIndex={-1}>` y `useEffect(() => { if (editing) formRef.current?.focus() }, [editing])`; al cerrar, devolver el foco al botón «Editar plan de mantención» con un `ref` y `requestAnimationFrame`. Mismo patrón que `returnFocusRef` de `ConfirmDialog`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-FIC-6 — Encontrar lo que se le hizo a un equipo el mes pasado: la línea de tiempo está al final de la ficha, trae sólo 10 sin decirlo y no filtra por mes
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · L
- **Dónde:** /flota/[id]/mantencion, roles con `mant:records:view_all|view_worksite`, escritorio; `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:111-152`, `components/mantencion/historial/equipment-timeline.tsx:14,109-148`, `app/(app)/flota/[id]/mantencion/page.tsx:112`
- **Evidencia (leído en código):**
  ```
  <div className="grid gap-5 lg:grid-cols-[...]">  ...EquipmentStatusCard, EquipmentPlanCard, EquipmentPartsCard | EquipmentHistoryList, VehiclePurchasesCard, Insurance </div>
  <div className="mt-5"><EquipmentLifeSection .../></div>      // línea de tiempo: debajo de todo
  // equipment-timeline.tsx:14  EQUIPMENT_TIMELINE_LIMIT = 10;   :141 «Incluye formularios anteriores, órdenes de trabajo y registros firmados.»
  // :112  historyHref(..., { vehicleId, period: "todo", view: "historial" })
  ```
- **Impacto concreto:** el camino es ficha → bajar bajo 6 tarjetas → leer 10 trabajos agrupados por año → «Ver todo el historial de este equipo» (periodo «todo») → cambiar el período a mano. Si el equipo tiene más de 10 trabajos, nada dice que la lista está cortada, y si hubo 14 el mes pasado la tarjeta enseña 10 mezclados con otros meses. Arriba hay dos «Historial» parecidos («Historial de cambios» de la ficha y «Historial de mantenciones») con peso visual distinto.
- **Corrección:** (a) en la cabecera de la tarjeta, enlaces «Mes pasado» y «Últimos 3 meses» con `historyHref(base, { vehicleId, period: "personalizado", from, to, view: "historial" })`; (b) pie «Mostrando 10 de {timeline.total}» cuando haya más (el dato ya viaja en `timeline.total`); (c) subir la tarjeta sobre «Notas de pedido y repuestos usados» o anclarla desde la cabecera. Pregunta cerrada: «¿Mover «Historial de mantenciones» a la columna principal (L) o dejarlo abajo con (a) y (b) (S)?»
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-6)

### UI-FIC-7 (UIN-1) — La cabecera de la ficha junta hasta 5 botones y tres puertas de edición para el mismo equipo
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · M
- **Dónde:** /flota/[id]/mantencion, jefatura de mantención, escritorio y móvil; `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:101-108`, `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx:73-75`, `app/(app)/flota/[id]/_ficha/vehicle-ownership-button.tsx:46-52`, `app/(app)/flota/[id]/mantencion/page.tsx:236`
- **Evidencia (leído en código):**
  ```
  actions={<>{newOrder && !editing && <NewWorkOrderCta ... triggerLabel="Crear orden de trabajo" />}
    {canExport && <ExportButton ... label="Exportar Excel" />}
    {edit && !editing && <Button ...>Editar plan de mantención</Button>}
    {fichaActions}</>}          // fichaActions = Propietario y ubicación + Editar vehículo (+ insignia «En uso personal»)
  ```
- **Impacto concreto:** «Crear orden de trabajo» (la tarea de todos los días) compite con cuatro secundarios; para cambiar un dato del equipo hay que adivinar entre «Editar plan de mantención» (pauta, lectura, baja), «Editar vehículo» (identidad) y «Propietario y ubicación», y la faena no se cambia en ninguno (se dice sólo dentro de los diálogos). A 390 px los botones envuelven en tres filas. En el teléfono la cabecera ocupa tres filas antes de las pestañas (medida del 26-11); la regla A2 de `app/(app)/AGENTS.md` pide una acción principal.
- **Corrección:** Agrupar las tres ediciones en un único menú «Editar» (`DropdownMenu`: «Plan de mantención», «Datos del vehículo», «Propietario y ubicación», «Trasladar de faena» sólo con `flota:transfer`). Pregunta cerrada: «¿Quedan visibles «Crear orden de trabajo» y «Exportar Excel» (A) o sólo «Crear orden de trabajo» y el resto en «Más acciones», como la ficha de la OT (B)?» Otro módulo afectado: `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx` lo comparten las pestañas Resumen, Flota y Combustible.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-7)

### UI-FIC-14 — Dos enlaces de la ficha del equipo (folio de la nota y de su OT) miden 16 px de alto (axe target-size, serious)
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/flota/[id]/mantencion` (equipo con notas de pedido), rol jefe_mantencion, escritorio; `components/mantencion/jefatura/equipos/equipment-parts-card.tsx:18` (`LINK … sm:min-h-0`) y `:41` (enlace al folio de la OT sin altura mínima)
- **Evidencia (reproducido):**
  ```
  // equipment-parts-card.tsx:18
  const LINK = "inline-flex min-h-11 items-center font-mono text-xs font-semibold … sm:min-h-0"
  // :41  <Link href={`/mantencion/ot/${note.workOrderId}`} className="font-mono text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
  ```
  Reproducido: axe `target-size (serious) ×2` en KA-86: `a.focus-visible:underline` «Target has insufficient size (84px by 16px, should be at least 24px by 24px)» y `a[href="/mantencion/ot/mock-mant-ot-00879"]` «77px by 16px»; espacio libre con los vecinos 17,6 px (< 24) — captura `audit/mantencion-ui-2026-11-28/desk/56-ficha-h-taller.png`
- **Impacto concreto:** el folio de la nota y de su OT es el enlace que lleva al detalle; con ratón en pantalla densa se falla y el área táctil en tablet es de 16 px. WCAG 2.5.8 (AA, 2.2).
- **Corrección:** `LINK` con `sm:min-h-6` en lugar de `sm:min-h-0` y `inline-flex min-h-6 items-center` en el enlace de `:41`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAU-1 (EQ4-7) — «Nueva pauta» borra el nombre y los intervalos escritos cuando el servidor rechaza el envío
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** /mantencion/pautas, rol `mant:schedules:manage`, escritorio y móvil; `components/mantencion/jefatura/pautas/new-schedule-dialog.tsx:26,38,46,60`
- **Evidencia (leído en código):**
  ```
  const [state, action] = useActionState(createScheduleAction, { ok: false } as ActionState)
  <form action={action} noValidate> ...
  <Input id="np-name" name="name" autoComplete="off" maxLength={80} placeholder="Ej: Camionetas" error={!!error("name")} />
  <Input id="np-intervals" name="intervals" className="font-mono" ... error={!!error("intervals")} />
  ```
- **Impacto concreto:** React 19 reinicia el `<form action>` al terminar la acción aunque devuelva `{ ok: false }` (el repo ya lo documenta y lo contraviene en `incident-report-form.tsx:145-150`). Un nombre repetido o un intervalo mal escrito deja el mensaje bajo un campo vacío y obliga a reescribir ambos; el selector de unidad y la copia sí sobreviven porque son controlados.
- **Corrección:** hacer `name` e `intervals` controlados (`useState`, `value`/`onChange`) o `defaultValue` desde el estado devuelto; cualquiera de las dos mantiene `Field` y el error por campo.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAU-2 — El editor de pautas lista equipos de todas las faenas aunque quien asigna sólo administre algunas
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** /mantencion/pautas/[id] → «Asignar equipos», rol con `mant:schedules:manage` sin `mant:records:view_all` (delegación que el servidor ya prevé; ver el EQ-4 de los informes previos); `app/(app)/mantencion/pautas/[id]/page.tsx:19`, `lib/services/mantencion/schedule-assign.ts:61-67,90-101`, `app/(app)/mantencion/pautas/[id]/actions.ts:113-114`, `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx:34-44`
- **Evidencia (leído en código):**
  ```
  // page.tsx:19    listAssignCandidates(id)            // sin alcance
  // actions.ts:113 const scope = equipmentScope(viewerFromSession(guard.session)); assignEquipment({ ...actor, scope }, ...)
  // schedule-assign.ts:99-100  "Hay equipos de otra faena en la selección: quítalos para continuar."
  // assign-equipment-dialog.tsx:34  initial = candidates.filter(item.scheduleId === scheduleId)  (preselecciona los ajenos)
  ```
- **Impacto concreto:** la lectura y la escritura usan reglas distintas. Con un alcance acotado el diálogo muestra código, marca, tipo, faena y pauta actual de equipos ajenos, los deja marcados y «Guardar asignación» falla siempre con «quítalos para continuar» hasta desmarcarlos uno a uno. El panel «Equipos con esta pauta» también cuenta por faena todas. Con los roles por defecto (`jefe_mantencion` tiene `view_all`) no ocurre.
- **Corrección:** `listAssignCandidates(scheduleId, scope)` filtra con `isWorksiteInScope` y `loadScheduleEditor` agrupa `equipment.byWorksite` con el mismo alcance; la página pasa `equipmentScope(viewerFromSession(session))`. Test: encargado de una faena ve sólo las suyas.
- **Fuera de UI:** servidor: `listAssignCandidates` y `loadScheduleEditor` reciben el alcance; sin esquema ni permisos nuevos.
- **Mockup:** sin cambio visual

### UI-PAU-3 — El mismo elemento de la pauta se llama «ítem» en la app y «actividad» en jefatura, y los dos nombres conviven en el editor
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** /mantencion/pautas y /mantencion/pautas/[id], jefatura, todas; `components/mantencion/jefatura/pautas/schedule-matrix.tsx:113-118,128,163,167`, `components/mantencion/jefatura/pautas/schedule-matrix-group.tsx:98,105,150,184`, `components/mantencion/jefatura/pautas/schedule-add-system.tsx:22,31,36`, `components/mantencion/jefatura/pautas/schedules-table.tsx:16,65`, `components/mantencion/jefatura/pautas/schedule-editor.tsx:88-89`
- **Evidencia (leído en código):**
  ```
  // schedule-matrix.tsx:113  title="Actividades por intervalo"        :128  <th>Actividad</th>
  // schedule-matrix-group.tsx:150  plural(group.items.length, "ítem", "ítems")     :184  + Agregar ítem en {group.name}
  // flow-screen.tsx:147 (app del mecánico)  `${faltaText(left, "ítem", "ítems")}. Todos son obligatorios.`
  // ESPECIFICACION §5/§10 usa «ítem»
  ```
- **Impacto concreto:** en una misma pantalla, «Agregar ítem en Frenos», columna «Actividad», tarjeta «Actividades por intervalo» y contador «12 ítems». Quien lee la lista («41 actividades») no sabe que son los «ítems» que el mecánico marca en el teléfono.
- **Corrección:** una sola palabra, «ítem», en jefatura: «Ítems por intervalo», columna «Ítem», «Ítems» en la lista, «Esta pauta aún no tiene ítems», placeholder «Nombre del ítem en {sistema}», «Primer ítem del sistema».
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-3)

### UI-REP-1 (UI4-12) — La ficha del repuesto muestra el filtro «Filtrar en esta página…» de la barra superior sin ninguna lista que filtrar
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** `/mantencion/repuestos/[id]`, rol `repuestos:catalog`, pantalla escritorio; `components/layout/top-bar.tsx:57,67-98,106-111`, `app/(app)/mantencion/repuestos/[id]/page.tsx`, `components/mantencion/repuestos/spare-part-detail-sections.tsx`
- **Evidencia (leído en código):**
  ```
  hidesShellSearch(pathname): ROUTES_WITH_OWN_SEARCH / OWN_SEARCH_PATTERNS / FORM_ROUTE   // no incluye /mantencion/repuestos/<id>
  // la ficha usa TableRoot/Table estáticas: ningún `DataTable` ni `useSafeShellHeader` (sólo la lista `/mantencion/repuestos` los usa)
  ```
- **Impacto concreto:** la barra superior ofrece un campo de filtro (y el atajo `/`) en una ficha cuyo contenido no responde a él; escribir no hace nada. Es el mismo defecto que el TRV-04 del informe del 2026-10-05 y que el patrón de «ficha del equipo» ya resolvió.
- **Corrección:** agregar `/^\/mantencion\/repuestos\/[^/]+$/` a `OWN_SEARCH_PATTERNS` en `top-bar.tsx` (con su comentario: «la ficha de un repuesto no tiene lista que la shell pueda filtrar»).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REP-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REP-1)

### UI-IMP-1 — «Descargar PDF» de la orden de trabajo y del registro firmado es un enlace plano: sin estado de carga ni de error mientras Chromium genera el documento
- **Severidad · Categoría · Tamaño:** Medium · Faltante · M
- **Dónde:** /mantencion/ot/[id] (roles con `mant:ot:view_*`) y /mantencion/registros/[id] (rol con `mant:export`), escritorio y móvil; `components/mantencion/jefatura/ot/ot-actions.tsx:239-246`, `app/api/mantencion/ot/[id]/pdf/route.ts:39-70`, `components/mantencion/jefatura/registros/record-actions.tsx:111-118`, `app/api/mantencion/registros/[id]/pdf/route.ts:41`, `app/(print)/mantencion/informe/pdf/route.ts:26,28,51` (mismo patrón en `components/mantencion/jefatura/panel/panel-export.tsx:56-71`: ver UI-TRV-10)
- **Evidencia (leído en código):**
  ```
  <Button asChild variant="secondary" size="sm"><a href={props.pdfHref} download><FilePdf aria-hidden /> Descargar PDF   // ot-actions.tsx:239-246
  <a href={`/api/mantencion/registros/${recordId}/pdf`} download> ... Descargar PDF </a>                              // record-actions.tsx:111-118
  if (!result.ok) return new Response(result.message, { status: result.status })   // texto plano, sin Content-Disposition (informe/pdf/route.ts)
  ```
  La primera descarga arranca Chromium y puede tardar varios segundos; cada GET además escribe `recordAudit`. Otros disparadores de PDF sí tienen «Generando…» (`app/(print)/entregas/[id]/print/print-trigger.tsx:35`, `app/(print)/ti/actas/[assignmentId]/print/print-trigger.tsx:50`) y «Exportar Excel» usa `useXlsxExport`.
- **Impacto concreto:** Al pulsar no pasa nada visible durante varios segundos, la persona vuelve a pulsar y se renderizan (y se auditan) varios PDF. Si el servidor responde 403/404/502, `download` convierte el texto de error («No se pudo generar el PDF de la orden/del registro») en un archivo fallido del navegador o en una pestaña con texto, sin mensaje en pantalla ni forma de reintentar.
- **Corrección:** Un botón de cliente con `Button loading` que haga `fetch(pdfHref)`, muestre «Generando…», descargue el `blob` o `toast.error("No se pudo generar el PDF. Inténtalo de nuevo.")` (o el mensaje del servidor) y se desactive mientras corre, siguiendo el patrón de `app/(print)/entregas/[id]/print/print-trigger.tsx:9-27`. Una sola pieza compartida para el PDF de la OT, el del registro, el informe y `PanelPdfLink`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-1)

### UI-APP-4 (APP4-8) — «No pudimos abrir la app» no tiene «Reintentar» y puede mostrar el mensaje crudo del servidor, y «Preparando la app…» no tiene salida si falla la lectura local
- **Severidad · Categoría · Tamaño:** Medium · Faltante · S
- **Dónde:** `/m/mantencion`, rol Mecánico, pantalla móvil. `components/mantencion/app/boot-screens.tsx:36`, `components/mantencion/app/mant-app.tsx:171,177`, `components/mantencion/app/use-device-data.ts:41-45`
- **Evidencia (leído en código):**
  ```
  export const Broken = ({ message }: { message: string }) => <Splash title="No pudimos abrir la app">{message}</Splash>   // `Splash` admite `action`; aquí no se pasa
  // use-device-data.ts:41-45 — un fallo de IndexedDB se traga y `loaded` no se fija nunca
  })().catch(() => {})
  ```
- **Impacto concreto:** Si la plataforma contestó con 5xx al abrir (mensaje «La plataforma no respondió bien. Intenta de nuevo en unos minutos.») o IndexedDB falla, la persona queda en una pantalla sin botón. En una PWA instalada no hay barra del navegador ni botón de recargar: tiene que cerrar y volver a abrir la app. «Necesitas señal para entrar» y «Acceso revocado» sí traen botón; este estado no. Si la lectura local falla después del arranque, «Preparando la app…» se queda para siempre sin mensaje.
- **Corrección:** Pasar `action` a `Broken`: botón «Reintentar» (`window.location.reload()`, mismo estilo que `NeedSignal`). En `useDeviceData` registrar el error en estado y, pasados unos segundos sin datos, mostrar `Broken` con «No pudimos leer los datos de este teléfono.» y el mismo botón. El texto del cuerpo debe ser fijo y en español, no el mensaje crudo de la respuesta.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-4)

### UI-APP-5 — El estado «pendiente de envío» se llama de cuatro maneras en la app del mecánico («En el teléfono», «Sin enviar», «Por enviar», «hay cambios sin enviar») y el rechazo también cambia de nombre
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, rol Mecánico, pantalla móvil. `lib/mantencion/client/home-model.ts:31` («En el teléfono»), `components/mantencion/app/ot-lists.tsx:42` («Sin enviar»), `components/mantencion/app/ot-sheet.tsx:166,225` («hay cambios sin enviar», «sin enviar»), `lib/mantencion/client/parts-notes-model.ts:70,86` y `lib/mantencion/client/ot-model.ts:228` («Por enviar», «Pedido · por enviar»), `components/mantencion/app/home-screen.tsx:63` y `components/mantencion/app/account-sheet.tsx:79` («por enviar»). El rechazo también cambia de nombre: pastilla «Rechazado» (`home-model.ts:33`), sección «Por corregir» (`home-lists.tsx:120`), «La plataforma no lo aceptó» (`done-screen.tsx:32`), sección «No se pudo enviar» (`home-lists.tsx:143`)., `lib/mantencion/client/parts-notes-model.ts:70,86`
- **Evidencia (leído en código):**
  ```
  pending: "En el teléfono",                       // home-model.ts:31 (Mis últimos registros)
  … >Sin enviar</span>                              // ot-lists.tsx:42 (tarjeta de OT)
  por_enviar: { label: "Por enviar", … }            // parts-notes-model.ts:70 (Mis notas)
  ```
- **Impacto concreto:** En el inicio, el mismo registro dice «Con señal · 2 registros por enviar» arriba y «En el teléfono» abajo; una OT dice «Sin enviar» y una nota de pedido «Por enviar». Para alguien que lee poco, parecen estados distintos y no sabe si «En el teléfono» ya llegó.
- **Corrección:** Un solo vocabulario con una constante compartida: pendiente, enviando = «Enviando…», enviado = «Enviado», necesita sesión = «Falta entrar», rechazado = «Rechazado» (y la sección «Por corregir» sólo para los registros que se corrigen); `RECENT_STATE_LABEL.pending`, el `dtag` de OT (`ot-lists.tsx:42`), los textos de `ot-sheet.tsx:166,225`, `parts-notes-model.ts:70,86` y `DoneScreen` leen la misma constante (la explicación «Está guardado en el teléfono. Se enviará solo…» queda). Pregunta cerrada: «¿«Por enviar» (A: ya lo dicen el resumen del inicio y «Mis notas») o «Sin enviar» (B: con el ícono de reloj del `.pill.pend`) como única palabra para lo pendiente?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-5)

### UI-APP-6 — Un envío que reintenta por falla de la plataforma se ve igual que uno recién guardado: no hay estado «Reintentando» ni motivo
- **Severidad · Categoría · Tamaño:** Medium · Faltante · M
- **Dónde:** `/m/mantencion`, rol Mecánico, pantalla móvil. `components/mantencion/app/home-screen.tsx:55-66` (`SignalLine`), `lib/mantencion/client/home-model.ts:29-35,52-66` (`RecentRow` no lleva `attempts` ni `lastError`), `components/mantencion/app/done-screen.tsx:30-37`, `lib/mantencion/client/sync-engine.ts:130` y `lib/mantencion/client/queue.ts:211` (`markRetry` guarda `lastError` y `nextAttemptAt`)
- **Evidencia (leído en código):**
  ```
  // sync-engine.ts:130 — un 5xx/429/«respuesta inesperada» no cuenta como «sin señal»
  reportReachable(!failure.network)
  // home-screen.tsx:63 — con 5xx durante horas sigue diciendo:
  {pending > 0 ? `${plural(pending, "registro", "registros")} por enviar${old ? ": llevan más de 24 h" : ""}` : "Con señal"}
  ```
- **Impacto concreto:** Si la plataforma falla (5xx, límite de peticiones), la cola reintenta con espera creciente hasta 15 minutos y la persona ve «Con señal · 1 registro por enviar» sin ninguna pista de que está fallando; recién a las 24 h aparece el aviso amarillo. Un mecánico que quiere irse de la faena no sabe si esperar o buscar señal. El motivo (`lastError`) sólo lo ve TI en el heartbeat.
- **Corrección:** Agregar al modelo de «Mis últimos registros» un estado «Reintentando» cuando `status === "pending" && attempts > 0 && lastError`, con la pastilla «Reintentando» y, en `SignalLine`, «Con señal · la plataforma no responde, se reintenta solo». En `DoneScreen`, mismo texto en vez de «cuando vuelva la señal» si hay señal.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-6)

### UI-APP-7 — «Ver ese registro» de la preventiva repetida abre una página de jefatura, que para un registro ajeno da 404 y saca de la app
- **Severidad · Categoría · Tamaño:** Medium · Bug · M
- **Dónde:** `/m/mantencion`, paso «Lectura» de preventiva, rol Mecánico, pantalla móvil. `components/mantencion/app/step-lectura.tsx:85-89`, `app/(app)/mantencion/registros/[id]/page.tsx:25-45`, `lib/services/mantencion/fleet.ts:327` (las preventivas recientes son del equipo, de cualquier autor)
- **Evidencia (leído en código):**
  ```
  <a className="lnk" href={`/mantencion/registros/${analysis.duplicate.id}`} target="_blank" rel="noopener noreferrer">Ver ese registro<IconExternal /></a>
  // [id]/page.tsx: «`null` cubre «no existe» y «no es de tu alcance»: el mismo 404»; el Mecánico sólo tiene mant:records:view_own
  ```
- **Impacto concreto:** El aviso «Ya hay una preventiva parecida» es precisamente el momento en que el mecánico necesita ver qué se hizo. El enlace abre el escritorio de la plataforma fuera del alcance de la PWA (`scope: /m/mantencion`), y si la preventiva la hizo otro mecánico (lo habitual) muestra un 404. Quien lo toca pierde su lugar en el flujo.
- **Corrección:** Quitar el enlace y abrir ese registro dentro de la app con `RecordDetailBody` en una hoja, buscándolo en `useFleetHistory().byVehicle[row.eq.id]` por `analysis.duplicate.id` (ya está en el teléfono y funciona sin señal); si no está en el historial, no mostrar el enlace. Texto del botón: «Ver ese registro».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-7)

### UI-APP-8 — En «¿Qué vas a corregir?» cerrar el diálogo (Esc o tocar fuera) elige «Preventiva» y abre un registro
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/m/mantencion?corregir=<id>`, rol Mecánico, pantalla móvil. `components/mantencion/app/mant-app.tsx:231-241`, `components/mantencion/app/dialog.tsx:89-107` (`ConfirmDialog`: Esc y fondo llaman `onCancel`, el foco parte en el botón de cancelar)
- **Evidencia (leído en código):**
  ```
  <ConfirmDialog title="¿Qué vas a corregir?" confirmLabel="Correctiva" cancelLabel="Preventiva"
    onCancel={() => { … void startFlow("P", null, { correctsRecordId: id }) }}
  ```
- **Impacto concreto:** Es una elección entre dos opciones iguales, pero se modela como «confirmar/cancelar». Tocar el fondo oscuro, Esc, o Enter con el foco inicial (que cae en «Preventiva») crea un registro preventivo de corrección sin que la persona haya elegido. Si era una correctiva, firma un registro del tipo equivocado o pierde un minuto en volver.
- **Corrección:** Que cerrar no elija nada: ocultar el fondo clicable y Esc para este diálogo, y rotular los dos botones como elecciones iguales (`dbtn` ambos, «Preventiva» y «Correctiva») más un «Cancelar» aparte que vuelva al inicio sin abrir nada. Puede resolverse con un `ChoiceDialog` de tres salidas junto a `SaveOrDiscardDialog` en `dialog.tsx`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-8)

### UI-APP-9 — Los estados de la OT y de las notas en la app del mecánico usan hex sueltos y otro tono que en jefatura («Por recibir» verde, «Cerrada» gris), tres rojos para el mismo significado y un comentario que dice lo contrario del código
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/m/mantencion` (listas de OT y «Mis notas», rol mecánico, móvil) frente a `/mantencion/ot`, ficha, impreso y Excel (jefatura); `components/mantencion/app/ot-lists.tsx:16-25,41`, `components/mantencion/app/my-notes-sheet.tsx:20-25`, `lib/mantencion/work-order-states.ts:43-51`, `app/(mecanico)/mant-app.css:10,11,15,16` y `:136,137,142,155,160`, `app/(mecanico)/mant-screens.css:119,143,149`, `app/globals.css:633`
- **Evidencia (leído en código):**
  ```
  // ot-lists.tsx:16  /** Sólo `en_ejecucion` y `trabajo_terminado` piden atención (ámbar); cerrada se ve tranquila; el resto va en verde suave. */
  en_ejecucion: { background: "#fff3c4", color: "#5c4600" },   // ámbar
  trabajo_terminado: { background: "var(--gt)", color: "var(--gi)" },  // verde, no ámbar
  cerrada: { background: "var(--ln3)", color: "var(--ink)" },  // gris
  anulada: { background: "#fbe3dc", color: "#8f1c12" }          // my-notes-sheet.tsx:  wait #fff3c4/#5c4600, bad #fbe3dc/#8f1c12
  // work-order-states.ts:43  trabajo_terminado: "warning", cerrada: "success", asignada: "default", recepcionada: "default"
  --err: #a63c00 · .dbtn.danger #a3271a · .dtag.v #8f1c12        // tres rojos/óxidos para error;  --ort/--ord/--gl: definidos, sin uso
  ```
- **Impacto concreto:** «Por recibir» es ámbar (pide acción) en jefatura y verde (tranquilo) en el teléfono; «Cerrada» es verde en jefatura y gris en el teléfono; «Asignada» y «Por conformidad» son grises en jefatura y verdes en el teléfono. El verde significa «terminado» en un lado y «en curso» en el otro, y el comentario del mapa afirma que `trabajo_terminado` es ámbar. Un cambio de tono de «rechazado» o «en espera» exige tocar cinco archivos y los colores de error no coinciden entre sí.
- **Corrección:** Pregunta cerrada: «¿El teléfono sigue los tonos de jefatura (A: `trabajo_terminado` ámbar, `cerrada` verde, `asignada`/`recepcionada` gris) o jefatura sigue la lógica del teléfono (B: sólo `en_ejecucion` ámbar, el resto verde suave y `cerrada` gris)?» Con A, derivar `TAG_STYLE` de `OT_STATUS_TONES` (un solo mapa tono → clase `.dtag`) en vez de hex sueltos; con B, corregir el comentario y `OT_STATUS_TONES`. En ambos casos, definir en `.mant` `--rj`, `--rjt`, `--pn`, `--pnt` (rechazo y pendiente, fondo y texto), usarlos en CSS y en los dos mapas TSX (clases `.dtag.warn/.dtag.bad`), unificar `--err` y el rojo de botón y borrar `--ort`, `--ord`, `--gl`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-9)

### UI-APP-11 (APP4-2) — «Crear registro corregido» no lleva la OT: el borrador nace sin vínculo y la OT no se puede terminar
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/mantencion/registros/[id]` (jefatura) → `/m/mantencion?corregir=` (app); `components/mantencion/jefatura/registros/record-actions.tsx:183`, `components/mantencion/app/use-correction-link.ts:11-30`, `components/mantencion/app/mant-app.tsx:119-129`, `lib/mantencion/contracts.ts:525-537`
- **Evidencia (leído en código):** el enlace es `/m/mantencion?corregir=<id>` (+ `tipo` y `equipo` opcionales); `CatalogOwnRecord` no trae `workOrderId` y `startFlow(kind, vehicleId, { correctsRecordId })` abre el borrador sin OT.
- **Impacto concreto:** el mecánico firma una correctiva desde su OT con un repuesto reservado; jefatura la anula; el borrador corregido no ofrece «Disponibles para esta OT», no queda enlazado y la OT sigue sin poder terminarse. Tiene que repetir el trabajo desde la OT y esa vía no deja el registro marcado como corrección.
- **Corrección:** agregar `workOrderId` a `CatalogOwnRecord` y a `CorrectionLink` (`ot=<id>`), y precargarlo en `newDraft`.
- **Fuera de UI:** servidor — `lib/services/mantencion/catalog.ts` (el catálogo debe traer `workOrderId` de cada registro propio) y su contrato
- **Mockup:** sin cambio visual

### UI-APP-12 (APP4-6) — Tras un traslado la app sigue diciendo «Equipo de otra faena» para un equipo que ya está en la faena del mecánico
- **Severidad · Categoría · Tamaño:** Medium · Bug · L
- **Dónde:** `/m/mantencion`, lista de OT del mecánico, móvil; `lib/services/mantencion/work-orders/catalog-items.ts:66-67`, `components/mantencion/app/ot-lists.tsx:~40`
- **Evidencia (leído en código):**
  ```
  worksiteId: ot.worksiteId,
  worksiteName,
  outOfWorksite: !viewer.isGlobal && !viewer.worksiteIds.includes(ot.worksiteId),
  ```
  `ot.worksiteId` es la faena de imputación, que no cambia con el traslado (decisión «la OT sigue al equipo», `work-orders/access.ts:25-28`).
- **Impacto concreto:** el equipo pasa de A a B con una OT asignada a un mecánico de B; su teléfono dice «Equipo de otra faena · A» aunque el equipo ya esté en B.
- **Corrección:** calcular `outOfWorksite` y la faena mostrada con la faena actual del vehículo (`fuel_vehicles.worksite_id`), dejando la de imputación sólo para horas.
- **Fuera de UI:** servidor — `work-orders/catalog-items.ts`
- **Mockup:** sin cambio visual

### UI-APP-13 (APP4-5) — Lo enviado que no es registro se compara con el reloj del teléfono y se duplica en pantalla o vuelve a ofrecer «Registrar ingreso»
- **Severidad · Categoría · Tamaño:** Medium · Bug · M
- **Dónde:** `/m/mantencion`, notas de pedido y OT, móvil; `lib/mantencion/client/queue.ts:125-127`, `lib/mantencion/client/ot-model.ts:124-141`, `lib/mantencion/client/api.ts:261-275`
- **Evidencia (leído en código):**
  ```
  queue.ts:126   sentAt: new Date().toISOString()     // reloj del teléfono
  ot-model.ts:128  return item.sentAt > catalogGeneratedAt   // reloj del servidor
  ```
  `markRecordSent` sí guarda `receivedAt` del servidor (`:117-121`); `markSimpleSent` no, y `postSimple` descarta el cuerpo de la respuesta.
- **Impacto concreto:** con el teléfono adelantado, una nota ya enviada sigue como «Por enviar» junto a su línea real; con el teléfono atrasado, la OT vuelve a ofrecer «Registrar ingreso» y el segundo intento da 409.
- **Corrección:** `postSimple` devuelve la hora de recepción del servidor y `markSimpleSent` la guarda como `receivedAt`, usada por `appliesOver` como en los registros.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-TRV-1 — Las horas hombre de una misma OT salen con 2 decimales en la ficha y redondeadas a 1 decimal en el Historial, el equipo, Registros y la app
- **Severidad · Categoría · Tamaño:** Medium · Bug · S
- **Dónde:** `/mantencion/ot/[id]` y su impreso (2 decimales) frente a `/mantencion/registros/historicos`, `/mantencion/equipos/[id]`, `/mantencion/registros/[id]` y la app `/m/mantencion` (1 decimal), rol jefatura y mecánico, escritorio y móvil; `components/mantencion/jefatura/ot/ot-labels.ts:71-73`, `lib/mantencion/format.ts:11,31-33`, `components/mantencion/historial/history-table.tsx:73,113`, `components/mantencion/historial/equipment-timeline.tsx:43`, `components/mantencion/jefatura/equipos/equipment-life-section.tsx:46,105,141`, `components/mantencion/jefatura/ot/ot-sections.tsx:176`, `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:64`
- **Evidencia (leído en código):**
  ```
  // ot-labels.ts:71  (OT ficha, aside, impreso)
  hours.toLocaleString("es-CL", { maximumFractionDigits: 2 }) + " h"
  // format.ts:11,31  (Historial, equipo, Registros, app)
  const ONE_DECIMAL = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: 1 })
  export function formatHours(hours: number): string { return `${ONE_DECIMAL.format(hours)} h` }
  ```
  La columna es `numeric(8,2)` y el diálogo «Salida de taller» acepta 2 decimales (`hasAtMostDecimals(value, 2)`, `ot-action-dialogs.tsx:74-76`).
- **Impacto concreto:** una OT con 1,25 h hombre dice «1,25 h» en su ficha y «1,3 h» en el Historial y en el equipo; 1,15 h se ve «1,1 h». Quien suma horas por equipo en pantalla obtiene un total distinto del Excel (que escribe el número exacto) y de la ficha de la OT.
- **Corrección:** en `lib/mantencion/format.ts` usar `maximumFractionDigits: 2` para `formatHours` (la app mide en pasos de 0,5, no cambia) y reemplazar `laborHoursText` por `formatHours` (conservando el `—` de `null`). Un solo formateador de horas para las cinco superficies. Otros módulos: `lib/mantencion/format.ts` es sólo de Mantención.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-1)

### UI-TRV-2 — El mismo equipo se nombra de seis maneras entre Panel, Registros, Historial, OT, Equipos y Repuestos; sólo OT (escritorio) y Equipos (escritorio) usan `VehicleIdentity`
- **Severidad · Categoría · Tamaño:** Medium · Error · L
- **Dónde:** Todas las pantallas de Mantención, todos los roles, escritorio y móvil. Panel `/mantencion/panel` (Hoy, Planificación, Preventivo, Correctivo): `components/mantencion/panel/looker/equipment-cell.tsx:38-62`, `planning-tables.tsx:48`, `corrective-table.tsx:79`, `preventive-tables.tsx:17,79`, `remaining-bars.tsx:49`, `equipment-check-sheet.tsx:71-72`, `app/(app)/mantencion/panel/planificacion-tab.tsx:41-42`, `indicators-sections.tsx:518`, `reporte-equipos-section.tsx:38-40`, `trinorma-sections.tsx:285`, `lib/services/mantencion/looker/resolve.ts:34-38`, `corrective-summary.ts:95`; Registros `/mantencion/registros` y `/[id]`: `components/mantencion/jefatura/registros/records-table.tsx:97-106,181,225`, `app/(app)/mantencion/registros/[id]/page.tsx:58,64`; Historial `/mantencion/registros/historicos`: `components/mantencion/historial/history-table.tsx:61,94`, `work-matrix.tsx:234`; OT `/mantencion/ot` (lista de escritorio y móvil), `/mantencion/ot/[id]` y registro desde el PC: `components/mantencion/jefatura/ot/ot-table.tsx:75,132`, `ot-sections.tsx:154-181`, `app/(app)/mantencion/ot/[id]/page.tsx:102`, `record/record-step-lectura.tsx:20-30`; Equipos `/mantencion/equipos` (tarjeta móvil), `/mantencion/equipos/incorporar` y «Asignar equipos» de la pauta: `components/mantencion/jefatura/equipos/equipment-table.tsx:159-161,200`, `fleet-incorporation-panel.tsx:254-255,345-352`, `components/mantencion/jefatura/pautas/assign-equipment-list.tsx:34-37`; Repuestos `/mantencion/repuestos/[id]`: `components/mantencion/repuestos/spare-part-detail-sections.tsx:287-297,314,338,372-379`; composición «código · patente» repetida en `components/mantencion/jefatura/notas-pedido/new-note-draft.ts:119` y `parts-notes-table.tsx:111`
- **Evidencia (leído en código y reproducido):**
  ```
  // Panel equipment-cell.tsx:41   const name = plate || code || "Equipo"      // patente primero, código en `sub`
  // filtro del Panel (resolve.ts:34-38) «KCH-134 · HJKL-12»; planificacion-tab.tsx:42 y corrective-summary.ts:95: sólo patente
  // records-table.tsx:102-103  <span class="font-semibold">{equipment.code}</span> · {plate}  (una línea, mono)
  // history-table.tsx:61        {row.equipmentLabel}  → «KA-91 · BCDF12» en sans
  // ot-table.tsx:75 (móvil)     `KA-135 · RBYD-98 · Biodiversa` en una línea;  assign-equipment-list.tsx:34-37 sin patente
  // spare-part-detail-sections.tsx  vehicleLabelOf(v) → `${code} · ${plate}` en sans, una línea
  // ot-table.tsx:132 y equipment-table.tsx:200 (escritorio) sí usan <VehicleIdentity code plate type />   // código mono primero, «Tipo · patente» debajo
  // preventive-tables.tsx:17    sortValue: (row) => row.code || row.plate     // la celda muestra la patente
  ```
  `components/AGENTS.md` y el encargo fijan `VehicleIdentity` («un vehículo con otro identificador u orden que en la pantalla siguiente»). `OtHeaderSection` no tiene fila «Equipo» y desde la OT no hay enlace a la ficha.
  Reproducido: el mismo bulldozer sale «PE-3032» (mono verde, con «TO-29 · Bulldozer» debajo) en el Panel Correctivo, «TO-29 · PE-3032» en la OT y en la app, «TO-29 / Bulldozer · PE-3032» apilado en Equipos y «TO-29» a secas en Registros; los gráficos del Panel mezclan patentes y códigos en el mismo eje («CPSG-30, TO-37, BSLH-81, KLJZ-68, QALKM1…»: el primero es código porque no tiene patente, el tercero es patente) y las barras de Planificación dicen «SJFC-34», «SRCJ-42» donde la app dice «KA-142», «KCH-135» — capturas `audit/mantencion-ui-2026-11-28/desk/05-panel-correctivo-h.full.png`, `audit/mantencion-ui-2026-11-28/desk/03-panel-planificacion.png`, `audit/mantencion-ui-2026-11-28/desk/50-equipos.png`
- **Impacto concreto:** El mismo camión sale «SGCP-84 / KA-140 · Faena» en el Panel, «KA-140 / Camión · SGCP-84» en OT y Equipos (escritorio), «KA-140 · SGCP-84» en Registros e Historial, «KA-91 · KBTP-42» en una línea sans en la ficha del repuesto y «KA-115 DZTH-66», «KA-115 / DZTH-66» o «KA-115 / Camión · Scania» en tres vistas de Equipos. Una fila no se cruza de un vistazo con una OT o con un aviso que nombra códigos; en la tabla de Preventivo ordenar por «Equipo» ordena por código mientras la celda muestra la patente, así que la columna parece desordenada. Registros no muestra el tipo de equipo y desde la OT hay que volver a Equipos y buscar el código para ver estado y lecturas. La jefatura recibe códigos («KA-142») en la app y en las OT y patentes («SJFC-34») en el Panel: para cruzar un camión del gráfico con su OT tiene que abrir la ficha, que es lo que el docblock de `VehicleIdentity` (`components/fleet/vehicle-identity.tsx:3-12`) dice haber corregido en la auditoría 2026-11-13 (T3).
- **Corrección:** Pregunta cerrada: «¿Código primero con `VehicleIdentity` como Equipos y OT (A, regla de `components/AGENTS.md`) o patente primero en el Panel como el mockup aprobado del Looker (B, con la excepción declarada en DESIGN.md y en `components/AGENTS.md`)?» Con A: `EquipmentCell` compone `VehicleIdentity code plate type href` (código mono primero, «Tipo · patente» debajo, `href` a la ficha o al historial) y los rótulos de gráficos usan `vehicleIdentityParts().primary`; Registros: `<VehicleIdentity code={equipment.code} plate={equipment.noPlate ? "Sin patente" : equipment.plate} type={equipment.type} />` (el snapshot ya trae `type`); Historial: lo mismo, para lo cual `MaintenanceHistoryRow` debe traer `vehicleCode`, `vehiclePlate` y `vehicleType`; OT: `OtTable` móvil y escritorio con `VehicleIdentity` y `href={vehicleFichaHref(row.vehicleId, "mantencion")}` sólo para quien puede abrir la ficha (mismo criterio de `VEHICLE_FICHA_AREA_PERMISSIONS.mantencion`; `mecanico` no), y `OtHeaderSection` con `DetailItem label="Equipo"` + `VehicleIdentity` enlazado; Equipos: `VehicleIdentity` en la tarjeta móvil (con `plate={row.noPlate ? "Sin patente" : …}`), en la columna «Equipo» del panel de incorporar (quitando el `<div>` de patente) y en la fila de «Asignar equipos» (sin `href`); Repuestos: reemplazar `vehicleLabelOf`/`VehicleName`/`LineVehicle` por `<VehicleIdentity code plate type={[brand, model]} href={access.vehicleHref?.(id)} />` en la tabla y en las tarjetas móviles y borrar `vehicleLabelOf`. En cualquier caso, `sortValue` de `preventive-tables.tsx:17` debe ser lo que se muestra primero (`row.plate || row.code` si se elige B). Con B hay que cambiar la regla y `VehicleIdentity` para todo Mantención.
- **Fuera de UI:** servidor (sólo Historial): `lib/services/mantencion/maintenance-work.ts` debe entregar código, patente y tipo por fila.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-2)

### UI-TRV-3 — Siete `loading.tsx` de Mantención (Órdenes de trabajo, Registros, Notas de pedido) no usan `PageContainer`: el esqueleto sale sin margen ni ancho máximo y salta al cargar
- **Severidad · Categoría · Tamaño:** Medium · Error · S
- **Dónde:** /mantencion/ot, /mantencion/ot/[id], /mantencion/registros, /mantencion/registros/[id], /mantencion/notas-pedido, /mantencion/notas-pedido/[id], /mantencion/notas-pedido/nueva, rol jefatura, escritorio y móvil; `app/(app)/mantencion/ot/loading.tsx:5-9`, `app/(app)/mantencion/ot/[id]/loading.tsx`, `app/(app)/mantencion/registros/loading.tsx:5-9`, `app/(app)/mantencion/registros/[id]/loading.tsx:5-9`, `app/(app)/mantencion/notas-pedido/loading.tsx:4-9`, `app/(app)/mantencion/notas-pedido/[id]/loading.tsx:4-9`, `app/(app)/mantencion/notas-pedido/nueva/loading.tsx:4-17`, `components/ui/skeleton.tsx:37-45`
- **Evidencia (leído en código):**
  ```
  // ot/loading.tsx
  <>
    <PageHeader title="Órdenes de trabajo" breadcrumb={[…]} />
    <SkeletonPage rows={8} />
  </>
  // La página real: ot/page.tsx:113 <PageContainer>, ot/[id]/page.tsx:100 <PageContainer width="workbench">, notas-pedido/nueva/page.tsx:43 <PageContainer width="form">
  ```
  `PageContainer` aporta `px-4 md:px-8 py-2 md:py-3` y `max-w-440/352/4xl` (`components/ui/page-container.tsx:23-28`); `SkeletonPage` sólo trae `px-4` por fila. Los otros 15 `loading.tsx` del módulo sí lo envuelven con el mismo ancho que su página.
- **Impacto concreto:** Al navegar a esas pantallas el esqueleto ocupa el ancho completo del pozo, sin los 32 px laterales (el título móvil queda pegado al borde), y al resolver la página el contenido se encoge y se mueve (en `nueva` y en las fichas, a 896/1408 px). No reserva el alto de pestañas y filtros (Notas de pedido). Además, `SkeletonPage` no lleva `aria-busy` ni nombre (los otros `loading` del módulo lo ponen a mano). Es el defecto de la regla 3 de `app/AGENTS.md` («ALWAYS wrap content with PageContainer»); `equipos`, `pautas`, `catalogos`, `repuestos` y `panel` sí la cumplen.
- **Corrección:** Envolver cada `loading.tsx` con `<PageContainer>` del mismo `width` que su página (`wide` en las listas, `workbench` en `[id]`, `form` en `nueva`); en Notas de pedido, un `Skeleton` de 36 px para las pestañas y otro para la barra de filtros antes de las filas, como `panel/loading.tsx`; y agregar `aria-busy="true"` y `role="status"` con `<span className="sr-only">Cargando…</span>` dentro de `SkeletonPage` (primitiva compartida: `components/ui/skeleton.tsx:37-45`, 160 usos en la plataforma; sólo suma atributos). Una corrección sólo en `SkeletonPage` no basta (no conoce el ancho): el `PageContainer` se pone en cada ruta.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-3)

### UI-TRV-4 — Sólo el Panel tiene `error.tsx`: OT, Notas de pedido y Catálogo caen al error global («Volver al inicio»), y la app del mecánico y los impresos caen al `global-error` genérico que no dice que el trabajo está guardado
- **Severidad · Categoría · Tamaño:** Medium · Faltante · M
- **Dónde:** /mantencion/ot y /mantencion/ot/[id], /mantencion/notas-pedido/**, /mantencion/repuestos/** (todos los roles, escritorio y móvil); /m/mantencion y /m/mantencion/entrar (rol mecánico, móvil); impresos /mantencion/ot/[id]/print, /mantencion/registros/[id]/print, /mantencion/informe; `app/(app)/mantencion/ot/` y `app/(app)/mantencion/ot/[id]/` (sólo `loading.tsx`), `app/(app)/mantencion/panel/error.tsx` (el único), `app/(app)/error.tsx:23-43`, `app/(mecanico)/` y `app/(print)/` sin `error.tsx`, `app/global-error.tsx:41-57`, `components/mantencion/app/boot-screens.tsx:36`
- **Evidencia (leído en código):**
  ```
  find app/(app)/mantencion -name error.tsx   → ./panel/error.tsx (único)
  app/(app)/error.tsx:   [Intentar de nuevo] [Reportar] [Volver al inicio → /dashboard]
  app/global-error.tsx:  <p>Error inesperado</p> <p>Ocurrió un error crítico. Por favor recarga la página.</p> <button onClick={reset}>Recargar</button>
  ```
  No hay `componentDidCatch`/`ErrorBoundary` en `components/mantencion/**`; `Broken` (`boot-screens.tsx:36`) sólo cubre el arranque.
- **Impacto concreto:** Si falla la consulta de la lista o del detalle de OT, de Notas de pedido o del Catálogo de repuestos, la persona sale a «Algo salió mal» con salida a Inicio en vez de volver a su pantalla de trabajo diario (el detalle no ofrece «Ir a la lista»). En la app del mecánico, si un registro viejo del IndexedDB rompe un render, ve una página en blanco con tipografía del sistema, sin los estilos `.mant` y sin saber que su borrador y su cola de envío siguen en el teléfono; un mecánico en terreno puede borrar los datos del sitio por miedo a perder el trabajo. Un impreso con error muestra «Error inesperado» dentro del PDF descargado.
- **Corrección:** `app/(app)/mantencion/ot/error.tsx` con el patrón de `panel/error.tsx` (título «No se pudieron cargar las órdenes de trabajo», «Intentar de nuevo», «Reportar» y «Ir a Órdenes de trabajo» → `/mantencion/ot`); `app/(app)/mantencion/notas-pedido/error.tsx` y `repuestos/error.tsx` con el mismo patrón («Volver a Notas de pedido» / «Volver al Catálogo de repuestos»); `app/(mecanico)/error.tsx` (con `.mant`, `Splash`, mensaje «No pudimos mostrar esta pantalla. Lo que registraste sigue guardado en este teléfono.» y botones «Reintentar» y «Salir al inicio de la app») y `app/(print)/error.tsx` (mensaje breve y «Reintentar»), ambos con `reportBoundaryError`. No cambia el comportamiento del servidor.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-4)

### UI-TRV-5 — Dos formateadores de «lo que falta» dan textos distintos para la misma cifra: «pasada por 312 km» / «Vencida por 312 km» / «Vencida por 0 km»
- **Severidad · Categoría · Tamaño:** Medium · Poco intuitivo · S
- **Dónde:** `/mantencion/equipos/[id]`, `/flota/[id]/mantencion` y la app (`remainingText` de `lib/mantencion/format.ts`) frente a `/mantencion/panel` Planificación (`remainingText` de `planning-rules.ts`); `lib/mantencion/format.ts:104-119`, `lib/services/mantencion/looker/planning-rules.ts:57,84-89`, `components/mantencion/jefatura/equipos/equipment-read-sections.tsx:86`, `components/mantencion/panel/looker/planning-tables.tsx:168,173,200`, `components/mantencion/app/home-lists.tsx:21`
- **Evidencia (leído en código):**
  ```
  // format.ts:105  remaining === 0 → "ya corresponde"; < 0 → `pasada por ${formatReading(-remaining, unit)}`; > 0 → `faltan …`
  // planning-rules.ts:84  return remaining <= 0 ? `Vencida por ${amount}` : `Faltan ${amount}`
  ```
  Además `planning-rules.ts` formatea con `formatQty` y `symbolOf(unit)` (una copia de `formatReading`), y sólo admite decimal en horas; `formatReading` admite 1 decimal en cualquier unidad.
- **Impacto concreto:** el equipo con 312 km de atraso dice «pasada por 312 km» en su ficha y en el teléfono y «Vencida por 312 km» en el Panel; con la lectura justo en el hito, la ficha dice «ya corresponde» y el Panel «Vencida por 0 km», aunque el estado de ambos es «Vencida».
- **Corrección:** que el Panel use `remainingText`/`formatReading` de `lib/mantencion/format.ts` (borrar `symbolOf` y la copia) y unificar el texto: «faltan N km» / «pasada por N km» / «ya corresponde». Si se prefiere «Vencida por», cambiarlo en los dos lados.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-5)

### UI-TRV-6 (TRV-10) — Doce archivos de código de Mantención superan el techo de 500 líneas (el mayor, `maintenance-work.ts`, 904) y `ot-action-dialogs.tsx` junta ocho diálogos mientras `OtActions` recibe ~30 props con datos repetidos
- **Severidad · Categoría · Tamaño:** Medium · Error · L
- **Dónde:** código; servicios: `lib/services/mantencion/maintenance-work.ts` (904), `work-orders/transitions.ts` (817), `equipment-resolve.ts` (751), `consolidated-import.ts` (747), `equipment.ts` (705), `consolidated-workbook.ts` (686), `equipment-import.ts` (637), `indicators.ts` (557), `work-orders/query.ts` (511), `lib/mantencion/contracts.ts` (656); sobre el objetivo de 300: `records-query.ts` (393), `records-detail.ts` (359); jefatura y Panel: `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:1-741`, `ot-actions.tsx:30-96`, `ot-sections.tsx` (465), `app/(app)/mantencion/ot/[id]/page.tsx:110-161`, `app/(app)/mantencion/panel/indicators-sections.tsx` (546), `indicators-charts.tsx` (494), `trinorma-sections.tsx` (408), `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx` (408), `parts-notes-format.ts` (347); app del mecánico: `lib/mantencion/client/ot-model.ts` (435), `sync-engine.ts` (305), `queue.ts` (295), `api.ts` (294), `components/mantencion/app/dialog.tsx` (269), `ot-sheet.tsx` (251); tests sobre el techo: `ot-actions.test.tsx` (779), `ot-render.test.tsx` (549), `components/mantencion/app/__tests__/mant-app.test.tsx` (528), `parts-note-detail.test.tsx` (514)
- **Evidencia (leído en código):**
  ```
  wc -l: maintenance-work.ts 904 · transitions.ts 817 · equipment-resolve.ts 751 · consolidated-import.ts 747 · ot-action-dialogs.tsx 741 · equipment.ts 705
         consolidated-workbook.ts 686 · contracts.ts 656 · equipment-import.ts 637 · indicators.ts 557 · indicators-sections.tsx 546 · work-orders/query.ts 511
  ot-action-dialogs.tsx: AssignDialog:119, EntryDialog:157, EstimateDialog:317, ItemsDialog:357, FinishDialog:468, ReceiptDialog:531, ReasonDialog:584, ReclassifyDialog:636 (+ useOtAction, ErrorLine, Footer, parseLaborHours…)
  page.tsx:130-131  repair={detail.repair} maintenance={detail.maintenance}
  page.tsx:146-147  request={{ ... repair: detail.repair, maintenance: detail.maintenance, ... }}
  ```
  Desde la auditoría de Control operacional `transitions.ts` pasó de 682 a 817 líneas y `ot-action-dialogs.tsx` de 709 a 741. `OtRequestSnapshot` (`edit-ot-sheet.tsx:21-41`) mezcla datos de la solicitud con `laborHours`, `workPerformed` y `hasExit`, que sólo usan Salida y Corregir.
- **Impacto concreto:** `docs/mantencion/ESPECIFICACION.md` §17 fija 500 como límite estricto. `ot-action-dialogs.tsx` mezcla ocho formularios sin relación, el parseo de horas hombre (`:69-82`) y la hora de Chile (`:51-58`); cualquier cambio de un diálogo arriesga a los demás y a su test de 779 líneas, y `repair`/`maintenance` viajan dos veces hacia `OtActions` y pueden divergir. `maintenance-work.ts` alimenta Historial, Panel y línea de tiempo con tres cargadores, resúmenes, equipo elegido y filtros: cualquier cambio (por ejemplo UI-HIS-1) toca un archivo que ya nadie lee entero. `ot-model.ts` mezcla modelo de OT, repuestos, ítems y etapas de pedido. Sin efecto en pantalla; encarece los cambios de OT, de Historial y de sincronización.
- **Corrección:** Dividir por responsabilidad, empezando por lo que más creció: `ot-action-dialogs.tsx` en `ot-action-dialogs/` (un archivo por diálogo, más `use-ot-action.ts`, `parts.tsx` con `ErrorLine`/`Footer` y `ot-labor-hours.ts`) con reexporte desde el índice actual, y `transitions.ts` por transición (ingreso, salida, recepción, anulación); que `OtActions` reciba `detail` recortado en vez de ~30 props sueltas (o agruparlas en `execution`, `request`, `permissions`) y que `request` deje de repetir `repair`/`maintenance`; `maintenance-work.ts` en `work-sources/*.ts` (`loadHistoricalRows`, `loadOrderRows`, `loadRecordRows`) con `summarizeMaintenanceWork` aparte; `indicators-sections.tsx` en un archivo por pregunta; `ot-model.ts` en `ot-model.ts` (vista y banderas) y `ot-parts-model.ts` (repuestos y etapas); `mant-app.test.tsx` por tema (arranque/PIN, flujo, OT, guardia de borradores). El resto de la lista queda como está hasta que se toque.
- **Fuera de UI:** servidor: refactor sin cambio de comportamiento en `lib/services/mantencion/*` (sin esquema ni permisos).
- **Mockup:** sin cambio visual

### UI-TRV-15 — En el calendario compartido los días del mes vecino tienen contraste insuficiente (axe serious) y se pueden elegir creyendo estar en el mes mostrado
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** cualquier selector de fecha abierto (`/mantencion/ot`, `/mantencion/notas-pedido`, `/mantencion/registros`), rol jefe_mantencion, escritorio; primitiva compartida `components/ui/date-picker.tsx:149` (`showOutsideDays`) y `:185` (`outside: "opacity-35"`)
- **Evidencia (reproducido):**
  ```
  // date-picker.tsx:149-150
  showOutsideDays
  fixedWeeks
  // date-picker.tsx:185
  outside:      "opacity-35",
  ```
  Reproducido (`dialogs.mjs`, 6 aperturas distintas con el mismo resultado): axe sobre el popover da `color-contrast (serious) ×6` en `button[aria-label="lunes, 26 de octubre de 2026"]`, `martes, 27 de octubre…` y los otros días fuera del mes — captura `audit/mantencion-ui-2026-11-28/interact/_mantencion_ot__Pedida_desde.png`
- **Impacto concreto:** los días 26–31 y 1–6 que rellenan la cuadrícula se leen mal con baja visión y son clicables: se puede elegir «27 de octubre» creyendo estar en noviembre. WCAG 1.4.3 (AA).
- **Corrección:** quitar `showOutsideDays` (`fixedWeeks` ya está en `:150`, así que la cuadrícula conserva su alto) o, si se mantienen, `outside: "text-[var(--color-text-muted)]"` en lugar de `opacity-35` (hoy el texto y su fondo mezclan al 35 %). Primitiva compartida (tamaño M): la usan los mismos módulos de UI-TRV-14 (Prevención (42), Mantención (11), TI (9), Combustibles (9), Flota (7), Facturación (3), Bodega (3), Compras (2), Admin (2) y, de a uno, Solicitudes, Seguimiento, Recepción, Entregas, Contratos y `ExportDialog`); el cambio se ve en todos sus calendarios.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-15)

### UI-TRV-16 — El breadcrumb de la barra superior se corta sin elipsis cuando la página tiene 4 o más acciones («Pane», «Ma», «Órdenes de trab»)
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** `/mantencion/panel` (pestaña Hoy), `/mantencion/ot/[id]` en ejecución y `/flota/[id]/mantencion`, roles jefe_mantencion y jefa_chome, escritorio 1440 y 1280; primitiva compartida `components/layout/top-bar.tsx:204-206` (breadcrumb) y `:263-267` (bloque de acciones)
- **Evidencia (reproducido):**
  ```
  // top-bar.tsx:204-206
  {header.breadcrumb && (
    <div className="hidden min-w-0 truncate xl:block">{header.breadcrumb}</div>
  )}
  // top-bar.tsx:263-267   acciones: <div className="hidden min-w-0 flex-wrap items-center justify-end gap-1.5 lg:flex">
  ```
  Reproducido: a 1440 el Panel Hoy muestra «Control operacional / Mantención / Pane»; la ficha de KA-141 «Control operacional / Ma»; la OT en ejecución «Control operacional / Órdenes de trab». A 1280 la ficha queda en «Control operacional / M» y el bloque «Camión · SGCP-77 · Biodiversa · Operativo» se parte en tres líneas con las cinco acciones envueltas en dos filas. `truncate` sobre un contenedor de elementos en línea recorta sin `…` — capturas `audit/mantencion-ui-2026-11-28/desk/02-panel-hoy.png`, `audit/mantencion-ui-2026-11-28/desk/55-ficha-km-plan.png`, `audit/mantencion-ui-2026-11-28/desk-1280/55-ficha-km-plan.png`, `audit/mantencion-ui-2026-11-28/desk/14-ot-en-ejecucion-det.full.png`
- **Impacto concreto:** el breadcrumb es la única forma de saber dónde se está y volver («Equipos», «Órdenes de trabajo»); queda ilegible justo en las pantallas con más acciones (ficha: Crear orden, Exportar, Editar plan, Propietario y ubicación, Editar vehículo).
- **Corrección:** dar al contenedor del breadcrumb `shrink-0 max-w-[40%]` y `truncate` a cada tramo (`[&_a]:truncate`, `[&_span]:truncate`) para que la elipsis sea real; y cuando `actions` tenga más de 3 hijos, mover las secundarias a un menú «Más acciones» (como ya hace la OT) o a una segunda fila. En la ficha eso es lo que propone UI-FIC-7 (un menú «Editar» con «Propietario y ubicación» y «Editar vehículo»). Primitiva compartida (tamaño M): `top-bar.tsx` dibuja el breadcrumb de todas las pantallas que pasan `breadcrumb` a `PageHeader` (Prevención, Admin, Combustibles, Mantención, TI, Flota, Facturación, Bodega, Compras, Soporte, Solicitudes, Recepción, Seguimiento, Entregas, Aprobaciones…); medir una página de Prevención con tres acciones antes de fijar el 40 %.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-16](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-16)

### UI-TRV-17 — Tras cerrar con Esc un diálogo con un campo enfocado al abrir (Rechazar/Reabrir OT, Observar registro, Rechazar/Anular nota) o los de la ficha del equipo, el foco cae en `<body>`
- **Severidad · Categoría · Tamaño:** Medium · Error · M
- **Dónde:** `/mantencion/ot/[id]` («Rechazar», «Reabrir»), `/mantencion/registros/[id]` («Observar»), `/mantencion/notas-pedido/[id]` («Rechazar nota», «Anular nota») y `/flota/[id]/mantencion` («Propietario y ubicación», «Editar vehículo»), rol jefe_mantencion, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:607`, `components/mantencion/jefatura/registros/record-actions.tsx:142`, `components/mantencion/jefatura/notas-pedido/note-reason-dialog.tsx:69`, hook compartido `components/ui/dialog-focus.ts:24-29` (`useReturnFocus`), `app/(app)/flota/[id]/_ficha/vehicle-ownership-button.tsx:48` y `vehicle-edit-button.tsx:41`
- **Evidencia (reproducido):**
  ```
  // ot-action-dialogs.tsx:607 (igual en record-actions.tsx:142 y note-reason-dialog.tsx:69)
  <Textarea id="ot-reason" value={reason} rows={4} maxLength={1000} autoFocus onChange={…} />
  // dialog-focus.ts:24-26   el hook recuerda el elemento activo cuando dispara onOpenAutoFocus
  previous.current = active instanceof HTMLElement && active !== document.body ? menuTriggerOf(active) ?? active : null
  // vehicle-ownership-button.tsx:48 (y vehicle-edit-button.tsx:41)
  <Button … onClick={openEditor} disabled={pending}>{pending ? "Abriendo…" : "Propietario y ubicación"}</Button>
  ```
  Reproducido (`dialogs.mjs`, Esc tras abrir cada botón): «Rechazar» (OT-STF-0021) `retorno=NO→BODY`, «Reabrir» (OT-PAC-0002) `NO→BODY`, «Observar» (MP-STF-0151 y MC-STF-0080) `NO→BODY`, «Anular nota» (NP-2026-0001/0002) y «Rechazar nota» (NP-2026-0002) `NO→BODY`, y en la ficha «Propietario y ubicación» y «Editar vehículo» `NO→BODY`; «Asignar», «Registrar ingreso», «Registrar salida», «Recibir equipo», «Anular» (registro) y «Nueva orden» devuelven el foco al botón (`retorno=OK`). Causa en los tres de texto: React enfoca el `autoFocus` al montar, antes de `onOpenAutoFocus`, y el hook guarda ese textarea, que se desmonta. Causa en la ficha, leída en código (no se reprodujo aparte): el botón queda `disabled` mientras carga, pierde el foco y al abrir la hoja `document.activeElement` ya es `<body>`, así que el hook no tiene a quién devolverlo — capturas `audit/mantencion-ui-2026-11-28/interact/_mantencion_ot_mock_mant_ot_00873__Rechazar.png`, `audit/mantencion-ui-2026-11-28/interact/_mantencion_ot_mock_mant_ot_00862__Reabrir.png`, `audit/mantencion-ui-2026-11-28/interact/_mantencion_registros_mock_mant_rec_0065__Observar.png`
- **Impacto concreto:** quien cancela una acción con consecuencias (rechazar, reabrir, observar, anular) pierde su posición en la página y tiene que volver a recorrer 26 Tab de menú hasta el contenido. WCAG 2.4.3 (A).
- **Corrección:** (1) quitar `autoFocus` de los tres `Textarea` y llevar el foco con `onOpenAutoFocus={(e) => { e.preventDefault(); textareaRef.current?.focus() }}` (el hook ya guardó el botón cuando eso corre); (2) en las dos hojas de la ficha, dejar el botón `aria-disabled` (no `disabled`) mientras carga, o guardarlo en un `ref` y devolverle el foco en `onCloseAutoFocus`; (3) la raíz común: que `useReturnFocus` registre el disparador en `pointerdown`/`focusin` del documento y no en `onOpenAutoFocus`, con lo que se arreglan de una vez los `<ConfirmDialog>` (99 archivos de la plataforma lo usan) y todo `Dialog`/`Sheet` con un campo `autoFocus`. Primitiva compartida (tamaño M): `useReturnFocus` está en `components/ui/dialog.tsx` y `components/ui/sheet.tsx`, que usan todos los módulos; fuera de Mantención hay `autoFocus` en `app/(app)/prevencion/documentacion/documentacion-header-actions.tsx`, `app/(app)/prevencion/[id]/checklist-section-item.tsx` y `components/prevention/pdtp-activity-picker.tsx` (revisar si están dentro de un diálogo).
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

## Low

### UI-NAV-1 — «Catálogo de repuestos» queda debajo de «Configuración» desplegada, que la intención del manifiesto reserva para el final
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** menú lateral, grupo «Mantención», rol jefe_mantencion / secretaría / jefa_chome; `modules/mantencion-equipos/manifest.ts:94-100,141-165`, `modules/repuestos/manifest.ts:29-39`, `modules/registry.ts:62-68`, `components/layout/nav-items.ts:63-68`
- **Evidencia (leído en código):**
  ```
  manifest: «primero lo que se mira cada día … y al final la «Configuración», que se toca poco»   (+ defaultOpen: true, 3 hijos)
  registry.ts:66  «Después de Mantención de equipos: … va detrás de las OT y del Panel, y dentro de un grupo manda el orden de registro.»
  → orden resultante: Panel, OT, Notas, Registros, Historial, Equipos, Configuración ▾ (Pautas, Catálogos de mantención, App del mecánico), Catálogo de repuestos
  ```
- **Impacto concreto:** el catálogo de repuestos (de uso diario de compras y de la jefatura al pedir) queda al final del grupo, debajo de un bloque de tres sub-ítems de configuración siempre abierto, y a su lado hay otro «Catálogos de mantención»: dos «catálogo» con significados distintos a una pantalla de distancia.
- **Corrección:** mover la entrada «Catálogo de repuestos» al manifiesto de `mantencion_equipos` antes de «Configuración» (con `permissions: ["repuestos:catalog"]`) o registrarla dentro de «Configuración» como cuarto hijo. Pregunta cerrada: ¿«Catálogo de repuestos» va junto a Notas de pedido (A) o dentro de Configuración (B)? Renombrar «Catálogos de mantención» a «Marcas, talleres y tipos» evita la confusión en ambos casos.
- **Fuera de UI:** permisos/paridad — `modules/*/manifest.ts` y `lib/services/module-toggles-routes.ts:240` (el prefijo `/mantencion/repuestos` pertenece al módulo `repuestos`; si el ítem cambia de manifiesto el interruptor debe seguir siendo el de `repuestos`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-1)

### UI-NAV-2 (UI4-7, PER-5) — `/mantencion` manda a «Prohibido» a quien sólo tiene Notas de pedido, Catálogo de repuestos o ejecución de OT, aunque el menú se las muestra
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion`, rol secretaría (`mant:np:purchase` + `mant:np:export` + `repuestos:catalog`) o cualquiera con sólo `mant:np:view_own`; `app/(app)/mantencion/page.tsx:13-20`, `modules/mantencion-equipos/manifest.ts:249-254`
- **Evidencia (leído en código):**
  ```
  if (can(session, "mant:records:view_worksite") || can(session, "mant:records:view_all")) redirect("/mantencion/panel")
  if (can(session, "mant:records:view_own")) redirect("/mantencion/registros")
  if (can(session, "mant:ot:view_worksite") || can(session, "mant:ot:view_all")) redirect("/mantencion/ot")
  redirect("/forbidden")
  ```
- **Impacto concreto:** la entrada del módulo ignora `mant:ot:execute`, `mant:np:*` y `repuestos:catalog`; quien llega por una URL guardada, por la paleta o por un enlace externo a `/mantencion` recibe «Prohibido» aunque su menú tiene «Notas de pedido». (No hay `<Link href="/mantencion">` en la app: hoy sólo se llega a mano.) Un rol a medida con sólo `mant:np:manage` ve su ítem en el menú y la raíz le niega el paso (con los roles por defecto sólo ocurre por URL).
- **Corrección:** agregar los destinos que faltan en el mismo orden de prioridad: `mant:ot:execute` → `/mantencion/ot`; `PARTS_NOTES_VIEW_PERMISSIONS` → `/mantencion/notas-pedido`; `repuestos:catalog` → `/mantencion/repuestos`; recién entonces `/forbidden`. Reusar `FOLIO_KINDS`/`canOpenKind` para no repetir la lista. Alternativa más simple: derivar el destino del primer ítem del menú que la sesión ve (`modules/mantencion-equipos/manifest.ts`).
- **Fuera de UI:** permisos — no cambia ninguna autorización (cada destino vuelve a exigir la suya).
- **Mockup:** sin cambio visual

### UI-NAV-3 — El número del menú «Notas de pedido» y el de «Registros firmados» (reparto por nivel) no son la cifra de la pestaña a la que llevan
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** menú lateral, `/mantencion/notas-pedido` y `/mantencion/registros` (pestaña «Por revisar»), rol supervisor_mantencion / admin_contrato con `mant:np:manage` y jefe_mantencion; `app/(app)/layout.tsx:196-206`, `lib/mantencion/queue-owners.ts:1-20`, `lib/services/mantencion/work-queue-sources.ts:60-66,290-315,389-393`, `lib/services/operational-work-queue.ts:1983-1985`, `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:199-208`, `lib/services/mantencion/parts-notes/badge-count.ts:11-24`
- **Evidencia (leído en código y reproducido):**
  ```
  notes: { source: "mant_np", permission: "mant:np:manage", direction: "global_first", fallbackNotice: "Sin jefatura de mantención activa" }
  // la cola ofrece cada nota a UN nivel (queue-owners.ts: «la misma fila llegaría a todos»); la pestaña «Por revisar» cuenta TODAS las del alcance
  countTone: tab === workTab ? "signal" : undefined     // el contador de «Por revisar» va naranja para quien administra
  ```
  Reproducido: para jefe_mantencion la insignia del menú «Registros firmados» dice «76», la tarjeta «Registros por revisar» del Panel «81» y la pestaña «Por revisar» «81» (la base tiene 81 registros vigentes en `pendiente`); el menú sólo cuenta los que le tocan a esa persona según la cola de su faena y la pantalla no lo dice — capturas `audit/mantencion-ui-2026-11-28/desk/02-panel-hoy.png`, `audit/mantencion-ui-2026-11-28/desk/30-registros-por-revisar.png`
- **Impacto concreto:** en el navegador pasa con el rol principal y con «Registros firmados», no sólo con el supervisor de notas: dos cifras para la misma palabra, y la jefatura cree que faltan registros o que el número del menú está atrasado. Si la jefatura global está activa, un supervisor con `mant:np:manage` ve el contador naranja «Por revisar 7» (le dice «trabajo tuyo») y el menú sin número; para quien compra (`purchase`) el número es un subconjunto de la pestaña por diseño (D34). Las tres cifras del menú (OT, Notas, Registros) siguen «Mis pendientes», no las pestañas. El comportamiento está documentado, pero la pantalla no lo explica.
- **Corrección:** no tocar el cálculo; en la pestaña, rotular el naranja sólo cuando la cifra coincide con lo propio, o sumar `title`/`aria-label` en el número del menú («3 notas por resolver que te tocan a ti»; en Registros, «76 de los 81 registros por revisar son tuyos», o rotular el menú «Por revisar (tuyos)»). Pregunta cerrada: ¿el supervisor debe ver el naranja en «Por revisar» (A) o sólo la jefatura que tiene las notas asignadas (B)?
- **Fuera de UI:** servidor — la pestaña necesitaría conocer las faenas «propias» de la sesión (`resolveOwnership`).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-3](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-3)

### UI-PAN-22 — Si una consulta de Planificación, Correctivo o Preventivo falla, cae el Panel entero sin degradar por bloque
- **Severidad · Categoría · Tamaño:** Low · Faltante · M
- **Dónde:** `/mantencion/panel?pestana=planificacion|correctivo|preventivo`; `app/(app)/mantencion/panel/planificacion-tab.tsx:70`, `correctivo-tab.tsx:26`, `preventivo-tab.tsx:39-42`, `error.tsx`; contraste `hoy-tab.tsx:108-144` (`track` + `DegradedDataBanner`)
- **Evidencia (leído en código):**
  ```
  // Hoy: promise.catch(…) -> degraded.push(label) -> <DegradedDataBanner degraded total />
  // Looker: await Promise.all([...]) sin catch; cualquier error -> error.tsx («No se pudo cargar el Panel de mantención»)
  ```
- **Impacto concreto:** una sola consulta caída (p. ej. la matriz de checklist) reemplaza pestañas, filtros y los datos que sí cargaron por un mensaje genérico; desde `error.tsx` sólo se puede reintentar o ir a Equipos, no a otra pestaña del Panel.
- **Corrección:** envolver cada cargador en `Suspense` + `ErrorBoundary` por sección (o `track` como en «Hoy») y mostrar en su celda «No se pudo cargar esta sección. Intentar de nuevo» con botón que haga `router.refresh()`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-22](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-22)

### UI-PAN-23 — El Excel de Planificación anota «La última mantención queda fuera del período elegido» aunque esa pestaña no tiene período, y la hoja «Filtros» omite el período que sí aplicó
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** Excel de `/mantencion/panel?pestana=planificacion`; `lib/services/mantencion/looker/planning.ts:71`, `export-planning.ts:32` y notas finales, `export-filters.ts:44-45`
- **Evidencia (leído en código):**
  ```
  // planning.ts   outOfRange: !!last && (last.date < period.from || last.date > period.to)   // period = filtros carried (desde/hasta) o el mes por defecto
  // export-planning.ts   if (row.outOfRange) parts.push("La última mantención queda fuera del período elegido")
  // export-filters.ts    if (tab !== "planificacion") rows.push(["Período", …])
  ```
  `outOfRange` no se muestra en ninguna parte de la pantalla.
- **Impacto concreto:** casi todas las filas del libro dicen «fuera del período elegido» comparando con «este mes» (o con el período que viajó desde otra pestaña), un período que la persona no vio ni eligió; la hoja «Filtros» no lo registra, así que no se puede saber contra qué se comparó.
- **Corrección:** quitar `outOfRange` de `toPlanningRow`, de `PlanningRow` y de la «Observación» (y la nota «puede quedar fuera del período elegido»); dejar la frase de la pantalla «cada fila muestra su última mantención, por antigua que sea».
- **Fuera de UI:** servidor — `toPlanningRow`, `types.ts:211`, `export-planning.ts`.
- **Mockup:** sin cambio visual

### UI-PAN-24 — Cerrar la ficha del equipo puede sacar a la persona del Panel (el origen de la ficha se decide con una variable de módulo)
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/mantencion/panel?pestana=preventivo&ficha=<id>`, escritorio y móvil; `components/mantencion/panel/looker/equipment-check-sheet.tsx:21-28`, `:51`, `:57-61`
- **Evidencia (leído en código):**
  ```
  let panelMounted = false     // FichaSessionMark la pone en true al montar y nunca vuelve a false
  const [openedByPush] = React.useState(() => panelMounted)
  function close() { setOpen(false); if (openedByPush) router.back(); else router.replace(closeSheetHref(pathname, current), { scroll: false }) }
  ```
- **Impacto concreto:** enlace compartido con `ficha=…` (entrada 1) › «Historial del equipo» › «Atrás»: la ficha se monta de nuevo con `panelMounted` en `true`, cree que la abrió un `push` y «Cerrar» hace `router.back()`, que sale a la página anterior al Panel en vez de dejar la pestaña sin ficha.
- **Corrección:** decidir por el historial real: guardar en `history.state` una marca al hacer el `push` (`router.push(href, …)` + `window.history.replaceState({ ...history.state, fichaPush: true }, "")`) y leerla en `close()`; sin la marca, `router.replace(closeSheetHref(…))`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-25 — Los chips de filtro muestran el id crudo cuando la faena o el equipo ya no está entre las opciones
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/mantencion/panel?pestana=…&faena=<id>` o `equipo=<id>` de un enlace guardado; `lib/services/mantencion/looker/filter-chips.ts:33-41`
- **Evidencia (leído en código):**
  ```
  const worksiteName = (id: string) => options.worksites.find((site) => site.id === id)?.name ?? id
  const equipmentLabel = (id: string) => options.equipment.find((equipment) => equipment.id === id)?.label ?? id
  ```
  `export-filters.ts` ya resuelve el mismo caso con `namedOrCounted` («sin nombre disponible»).
- **Impacto concreto:** una faena cerrada (hay 2 desde el 25-11) o un equipo dado de baja en un enlace antiguo aparece como un chip «Faena: 7b3f9c…» que no se entiende.
- **Corrección:** `displayValue` «Faena inactiva» / «Equipo inactivo» cuando el id no está entre las opciones.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-25](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-25)

### UI-PAN-26 — `loading.tsx` reserva sólo el esqueleto de «Hoy» para las cuatro pestañas
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** `/mantencion/panel?pestana=…` en carga inicial; `app/(app)/mantencion/panel/loading.tsx:7-25`
- **Evidencia (leído en código):**
  ```
  <Skeleton className="mb-4 h-9 w-72" />   <Skeleton className="mb-6 h-14 w-full" />   // franja «Hoy»
  <DashboardSectionFallback /> ×2           // sin tira de pestañas ni barra de filtros
  ```
- **Impacto concreto:** al abrir un enlace a Planificación, Correctivo o Preventivo aparece la franja de «Hoy» y dos secciones, y al llegar el contenido la página salta (pestañas, barra de filtros, pozo gris).
- **Corrección:** agregar un `Skeleton` de la tira de pestañas (`h-11`) y de la barra de filtros (`h-9`) y dejar la franja `h-14` sólo cuando no haya `pestana`; como `loading.tsx` no lee `searchParams`, basta con un esqueleto neutro de tira de pestañas + filtros + una sección.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-26](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-26)

### UI-PAN-27 — «Exportar Excel» de «Hoy» queda deshabilitado con el motivo sólo en `title`
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/panel`, escritorio y móvil, teclado y táctil; `components/mantencion/jefatura/panel/panel-export.tsx:22-31`
- **Evidencia (leído en código):**
  ```
  <Button variant="secondary" size="sm" disabled title="Ningún gráfico de la pantalla tiene datos que exportar">
  ```
- **Impacto concreto:** mientras los gráficos cargan (chunk de recharts) el botón aparece apagado y, en táctil o con teclado, el motivo nunca se ve; se lee como «no tengo permiso».
- **Corrección:** con `tables.length === 0` mostrar el botón con `loading` y rótulo «Exportar Excel» (preparando) y, pasado el montaje, `aria-describedby` a un texto `sr-only` + el mismo mensaje visible bajo el botón en `text-xs`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-27](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-27)

### UI-PAN-28 — La matriz de checklist muestra «8 pautas» sin decir cuántas hay en el período
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/panel?pestana=preventivo`, sección «¿Qué se hizo en cada pauta?»; `components/mantencion/panel/looker/checklist-matrix.tsx:59`, `lib/services/mantencion/looker/preventive-matrix.ts:19-27` y `work-data.ts:24-27`
- **Evidencia (leído en código):**
  ```
  {plural(matrix.items.length, "ítem", "ítems")} · {plural(matrix.checks.length, "pauta", "pautas")}   // checks = limit 8
  ```
  La tira de arriba dice «Pautas cerradas 120».
- **Impacto concreto:** «8 pautas» junto a «Pautas cerradas 120» se lee como una contradicción; no hay forma de ver las otras 112 más que filtrando.
- **Corrección:** texto «Las últimas 8 de 120 pautas del período · 42 ítems» con el total de `summary.total`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-28](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-28)

### UI-PAN-29 — Las patentes del eje de «Horas y registros por equipo» se superponen en un teléfono de 360 a 520 px
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/mantencion/panel?pestana=correctivo`, móvil de 360–520 px; `components/charts/hours-records-combo-chart.tsx:67`, `components/mantencion/panel/looker/corrective-panel.tsx:99-118`
- **Evidencia (leído en código):**
  ```
  <XAxis dataKey="label" … interval={0} tick={{ fontSize: 11 }} />   // 8 equipos, label = patente (7 caracteres)
  <DenseChart when={series.length > 6} …>                              // sólo bajo 360 px
  ```
  A 390 px: 390 − 32 (gutter) − 24 (pozo) − 40 (`ChartFrame p-5`) − 72 (dos ejes Y) ≈ 222 px de área para 8 columnas = 28 px por patente de ≈44 px.
- **Impacto concreto:** las patentes se montan unas sobre otras y no se leen; hay que ir a las píldoras de abajo para saber qué barra es cuál.
- **Corrección:** `interval="preserveStartEnd"` con `minTickGap={8}` y `angle={-35}`, o subir el umbral de `DenseChart` a un `useMediaQuery("(max-width: 640px)")` propio para este gráfico.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-29](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-29)

### UI-PAN-30 — «Equipos con correctivo, de N controlados» puede mostrar un numerador mayor que N
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/panel?pestana=correctivo`; `app/(app)/mantencion/panel/correctivo-tab.tsx:28-32`, `components/mantencion/panel/looker/corrective-panel.tsx:31-36`, `lib/services/mantencion/looker/resolve.ts:82`, `corrective-summary.ts:35-46`
- **Evidencia (leído en código):**
  ```
  // «controlados»: options.equipment  (fuelVehicles.isActive = true, con perfil, en la unidad)
  // numerador: count(distinct union.vehicleId)   // la unión no filtra isActive: entra el historial de equipos dados de baja
  ```
- **Impacto concreto:** si dos equipos con correctivo en el período se dieron de baja después, la tira dice «Equipos con correctivo 41, de 39 controlados».
- **Corrección:** calcular el denominador sobre los equipos de la unión o restringir el numerador a `fuelVehicles.isActive`; si es lo segundo, decirlo en el `secondary` («activos»).
- **Fuera de UI:** servidor — `loadCorrectiveStats` (conteo con `isActive`) si se elige restringir el numerador.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-30](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-30)

### UI-PAN-31 — Los estados vacíos de las tablas y gráficos de las tres pestañas no traen acción (A4)
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** `components/mantencion/panel/looker/corrective-table.tsx:65-72`, `preventive-tables.tsx:97-98`, `checklist-matrix.tsx:40-51`, `planning-tables.tsx:137-138`, `corrective-panel.tsx:95-97` y `:150`, `preventive-panel.tsx:103`, `cross-filter-bars.tsx:65-67`, `remaining-bars.tsx:36-38`
- **Evidencia (leído en código):**
  ```
  <EmptyState compact title="Sin trabajos correctivos con estos filtros" description="Prueba con otro período, otra faena u otro equipo. …" />   // sin `action`
  <p className="text-sm …">Sin trabajos con equipo en el período.</p>                                                                                   // texto suelto
  ```
- **Impacto concreto:** el vacío aparece justo cuando hay filtros activos y el texto manda a «probar con otro período» sin un botón; hay que subir a la barra a buscar «Borrar filtros».
- **Corrección:** `action` con `<Button variant="secondary" onClick={…}>Borrar filtros</Button>` (el mismo `clearFiltersHref` de la barra) en los tres `EmptyState` y en `DataTable emptyAction`; en los `<p>` de los gráficos, el mismo enlace «Borrar filtros» cuando hay chips activos.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-31](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-31)

### UI-PAN-32 — Planificación reimplementa `DashboardSection` con un `PanelSection` propio y las otras pestañas usan el compartido
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `app/(app)/mantencion/panel/planificacion-tab.tsx:22-33` y `:92`, `:119`; `components/dashboard/dashboard-section.tsx`; `corrective-panel.tsx:85`, `preventive-panel.tsx:91`
- **Evidencia (leído en código):**
  ```
  // PanelSection: <section><div><h2 text-h2/> <p text-sm/></div>{children}</section>   // sin borde inferior ni `links`
  // DashboardSection: h2 + border-b + links + note + DashboardPanel
  ```
- **Impacto concreto:** el encabezado de sección se ve distinto en Planificación (sin línea, con descripción grande) que en Correctivo y Preventivo; cualquier cambio del sistema (`scroll-mt`, enlaces) hay que repetirlo.
- **Corrección:** usar `DashboardSection` con `note` en Planificación (`links={[]}`) y borrar `PanelSection`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-33 — Con un equipo elegido en «Hoy» se calculan y se descartan las consultas de pautas y de días fuera de servicio
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** `/mantencion/panel?equipo=<id>`; `app/(app)/mantencion/panel/hoy-tab.tsx:125`, `:127`, `:244`, `page.test.tsx:353`
- **Evidencia (leído en código):**
  ```
  track(loadPautaState(viewer, query.worksiteId, today, query.vehicleId), …)     // con equipo
  track(loadOutOfService(viewer, query), "días fuera de servicio")               // query.vehicleId
  {byFleet && <PautasSection … />}                                               // byFleet = !equipment: no se pinta
  ```
- **Impacto concreto:** dos consultas pesadas (`loadFleet` y los intervalos operacionales) corren por nada, y el estado de la pauta y los días fuera de servicio del equipo elegido —que sí se miden por equipo— no se ven en «Hoy».
- **Corrección:** o mostrar `PautasSection` con equipo (el estado de su pauta y sus días fuera de servicio) o no pedir esas dos consultas cuando `!byFleet`. Pregunta cerrada: «¿«Hoy» muestra «Pautas y disponibilidad» del equipo elegido (A) o no se piden esas consultas con equipo (B)?»
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-34 — Las frases de apoyo de la primera cifra de «Pautas y disponibilidad» llegan a cuatro cláusulas dentro de una tira que debía ser compacta
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/panel`, escritorio; `app/(app)/mantencion/panel/indicators-sections.tsx:370-372`
- **Evidencia (leído en código):**
  ```
  secondary: `${n} de ${…equipos con pauta}${· N sin lecturas}${· N sin información de preventiva}${· N con preventiva declarada, anterior a la plataforma} · hoy`
  ```
- **Impacto concreto:** la celda de 8,5 rem crece a 6–7 líneas y rompe la altura de la tira; las cláusulas repiten lo que el gráfico «Estado de las pautas hoy» ya dice con cifra.
- **Corrección:** `secondary` «N de M equipos con pauta · hoy»; las cláusulas de sin lecturas y sin preventiva ya están en el gráfico de al lado y la de preventiva declarada, en su nota.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-34](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-34)

### UI-PAN-35 — El pozo gris `.mant-looker` existe sólo en tres de las cuatro pestañas y suma una superficie con relleno sobre el panel del tablero
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/panel?pestana=planificacion|correctivo|preventivo`; `app/(app)/mantencion/panel/page.tsx:91`, `hoy-tab.tsx:181-251`, `app/(app)/AGENTS.md` (regla 7: «un panel por grupo… nada de tarjeta dentro de una celda»)
- **Evidencia (leído en código):**
  ```
  <div className="mant-looker rounded-[var(--radius-2xl)] bg-[var(--mant-bg)] p-3 md:p-5">   // sólo en page.tsx; «Hoy» no lo tiene
  ```
- **Impacto concreto:** «Hoy» es blanco a ras y las otras tres pestañas son una caja gris con 20 px de relleno que reduce 40 px el ancho útil de los gráficos y deja la barra de pestañas fuera del pozo y los filtros dentro; cambiar de pestaña cambia el fondo de toda la pantalla.
- **Corrección:** quitar el pozo (con UI-PAN-17 ya no hay `--mant-bg`) y poner la barra de filtros sobre el fondo del lienzo, como en «Hoy».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-35](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-35)

### UI-PAN-36 (NAV-2) — Los meses del eje de «Trabajos de mantención por tipo» se pisan con 12 barras
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/mantencion/panel` (Hoy) y gráficos del Historial (`/mantencion/registros/historicos`, «Últimos 12 meses», escritorio 1440); `app/(app)/mantencion/panel/indicators-charts.tsx:157-165,395-403` y `WorkTypeChart` `:448-472`, `lib/indicators/period.ts:209-213`
- **Evidencia (leído en código y reproducido):** `interval={granularity === "day" ? "preserveStartEnd" : 0}` fuerza todas las etiquetas y `bucketLabel` devuelve «dic 2025»; con doce meses (`minTickGap` no actúa con `interval={0}`) las etiquetas de 11 px se encajan.
  Reproducido: en el Historial a 1440 («Últimos 12 meses») el eje X de «Trabajos de mantención por tipo» se lee «dic 2025ene 2026feb 2026mar 2026abr 2026may 2026jun 2026jul 2026ago 2026sept 2026oct 2026nov 2026»: las doce etiquetas de ancho completo se tocan sin espacio — captura `audit/mantencion-ui-2026-11-28/desk/40-historial.png`
- **Impacto concreto:** «dic 2025ene 2026feb 2026…» sin separación (visto el 26-11 y reproducido el 28-11 en el Historial); el eje de tiempo del gráfico no se lee sin pasar el cursor.
- **Corrección:** `interval="preserveStartEnd"` con `minTickGap={12}` y el año sólo en enero («ene 26»), o rotar las etiquetas.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-36](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-36)

### UI-PAN-37 (PAN-5) — La franja «Hoy» pinta «Registros por revisar» en tono de alerta a quien no puede revisar
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/panel` Hoy; `components/mantencion/jefatura/panel/panel-today.tsx:68-76`, `app/(app)/mantencion/panel/hoy-tab.tsx:131-139`
- **Evidencia (leído en código):** `stats.push({ key: "por-revisar", … tone: "signal", … })` sin considerar `can(session, "mant:records:review")`; `countPendingReview` se calcula para todo el que entra al Panel.
- **Impacto concreto:** quien ve el Panel sólo para leer (sin `mant:records:review`) ve en naranja un pendiente que no le corresponde.
- **Corrección:** `tone` sólo con el permiso; sin él, la cifra en tono neutro y sin enlace a la pestaña de revisión.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-37](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-37)

### UI-PAN-38 (PANN-12) — El Excel de «Hoy» no valida el orden ni el tope del rango
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** «Exportar Excel» del Panel; `app/(app)/mantencion/panel/actions.ts:44-71`
- **Evidencia (leído en código):** `from`/`to` sólo pasan `PLAIN_DATE`; no hay `from <= to` ni tope de años, y `loadMaintenanceWork` corre con lo que llegue.
- **Impacto concreto:** una llamada con `from=0001-01-01` recorre todo el historial; con las fechas al revés el libro sale vacío sin explicación.
- **Corrección:** rechazar `from > to` y rangos sobre 5 años, como `resolveIndicatorPeriod`.
- **Fuera de UI:** servidor — `panel/actions.ts`
- **Mockup:** sin cambio visual

### UI-PAN-39 (PANN-13) — «Reportes de equipos» se carga sin exigir el permiso de Inspecciones
- **Severidad · Categoría · Tamaño:** Low · Error · L
- **Dónde:** `/mantencion/panel` Hoy; `app/(app)/mantencion/panel/hoy-tab.tsx:134,246`
- **Evidencia (leído en código):** `byFleet ? track(loadReporteEquipos(viewer, query), …)` se ejecuta siempre; `can(session, "prevention:inspections:view")` sólo apaga los enlaces (`:246`).
- **Impacto concreto:** las cifras de reportes de turno (de Prevención) llegan a quien no tiene ese permiso, sólo sin enlace.
- **Corrección:** no cargar ni dibujar la sección sin `prevention:inspections:view`, o decidir que son cifras de Mantención y documentarlo.
- **Fuera de UI:** permisos — qué permiso exige la sección (decisión de producto: ¿Mantención ve los reportes de turno sin Inspecciones?)
- **Mockup:** sin cambio visual

### UI-PAN-40 (PAN4-11) — Una OT sin tipo y con las dos casillas es «correctiva» en la pestaña Correctivo y «sin clasificar» en «Hoy»
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/panel?pestana=correctivo` frente a Hoy; `lib/services/mantencion/looker/corrective-union.ts:132`, `lib/mantencion/action-type.ts:55-60`
- **Evidencia (leído en código):** `or(eq(mantWorkOrders.actionType, "correctiva"), and(isNull(mantWorkOrders.actionType), eq(mantWorkOrders.repair, true)))` no excluye `maintenance = true`, que `workOrderActionType` sí trata como ambigua.
- **Impacto concreto:** la misma OT cuenta en dos pestañas de forma distinta y las cifras de correctivas no cuadran entre ellas.
- **Corrección:** agregar `eq(mantWorkOrders.maintenance, false)` a la rama sin tipo, o llamar `workOrderActionType`.
- **Fuera de UI:** servidor — `looker/corrective-union.ts`
- **Mockup:** sin cambio visual

### UI-PAN-45 — En «Hoy» el título de cada sección y su enlace dicen lo mismo («Órdenes de trabajo» / «Órdenes de trabajo», «Equipos» / «Equipos»)
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/panel` (pestaña Hoy), rol jefe_mantencion, escritorio y móvil; `app/(app)/mantencion/panel/indicators-sections.tsx:131-133,139,221` (título «Órdenes de trabajo» y `links` con la misma etiqueta) y `:320-322` («Equipos» / «Equipos»)
- **Evidencia (reproducido):**
  ```
  // indicators-sections.tsx:131-133
  const links = [{ label: "Órdenes de trabajo", href: withParams("/mantencion/ot", { estado: "abiertas", faena, equipo }) }]
  // :139 y :221   <DashboardSection id="ordenes-trabajo" title="Órdenes de trabajo" links={links} …>
  // :320-322      const links = [{ label: "Equipos", … }, ...(showRanking ? [{ label: "Órdenes de trabajo", … }] : [])]
  ```
  Reproducido: a la derecha del título «Órdenes de trabajo» hay un enlace con el mismo texto «Órdenes de trabajo» (y en la sección de equipos «Equipos» junto a «Equipos») — capturas `audit/mantencion-ui-2026-11-28/desk/02-panel-hoy.png`, `audit/mantencion-ui-2026-11-28/mobile/02-panel-hoy.png`
- **Impacto concreto:** dos palabras iguales una al lado de otra; el enlace no dice qué hace (abre las 21 OT abiertas) y un lector de pantalla anuncia dos «Órdenes de trabajo» seguidas.
- **Corrección:** etiquetas de acción: «Ver las 21 abiertas» (con el conteo `open` que la sección ya calcula) y «Ver equipos»; en la sección de equipos, el segundo enlace «Ver órdenes abiertas».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-45](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-45)

### UI-OT-14 (OTN-10) — Ingreso, salida, recepción y conformidad permiten elegir fechas futuras o anteriores a la etapa previa; el servidor las rechaza al final y la app del mecánico las bloquea
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** /mantencion/ot/[id] → «Registrar ingreso», «Registrar salida», «Recibir equipo», «Dar conformidad», roles `jefe_mantencion`, `admin_contrato`, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:263,508,568`, servicio `lib/services/mantencion/work-orders/transitions.ts:165-176`, cotejo con `components/mantencion/app/ot-entry-form.tsx:58,126`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:508 — mínimo sí, máximo no
  <DateTimePicker id="ot-exit-at" value={exitAt} onChange={setExitAt} min={entryAt ? isoToChileLocal(entryAt) : undefined} />
  // ot-action-dialogs.tsx:263 y 568 — sin min ni max
  // ot-entry-form.tsx:58 (PWA): else if (isFuture(when)) next.entryAt = "El ingreso no puede ser en el futuro."
  // transitions.ts:175 — `if (!clampFuture) refuse(message, "invalid", field)` (la web se rechaza)
  ```
  `<DateTimePicker id="ot-receipt-at" value={at} onChange={setAt} />` (`ot-action-dialogs.tsx:567-568`) no lleva `min` ni `max`; el servidor rechaza fechas futuras y anteriores a la salida (`transitions.ts:~590`), pero sólo después de enviar.
- **Impacto concreto:** el calendario ofrece mañana o el mes que viene y el error llega recién al enviar, en el pie del diálogo y no junto al campo; en la recepción tampoco se acota contra la salida (el servidor rechaza «anterior a la salida»).
- **Corrección:** `max={chileNowLocal()}` en los cuatro `DateTimePicker`; en Recepción y Conformidad pasar la fecha de salida/recepción como `min`; y mostrar el error del servidor del campo con `error=` en el `Field`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-14](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-14)

### UI-OT-15 — En «Nueva orden», los errores del intento anterior reaparecen sobre el formulario nuevo al reabrirlo
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** /mantencion/ot, roles `jefe_mantencion`, `admin_contrato`, escritorio; `components/mantencion/jefatura/ot/new-ot-sheet.tsx:76-98,125-126`
- **Evidencia (leído en código):**
  ```tsx
  // :76 y :89-95 — `state` vive en el componente del botón, que sigue montado; al abrir sólo se resetean `values` y `clientRequestId`
  const [state, formAction] = useActionState(...)
  function onOpenChange(next) { if (next) { setValues(initialValues(props)); setClientRequestId(crypto.randomUUID()) } setOpen(next) }
  // :98 y :125
  const errors = state.ok ? undefined : state.fieldErrors
  const generalMessage = state.ok ? undefined : hasFieldErrors ? hiddenFieldMessage(errors, visibleKeys) : state.message || undefined
  ```
- **Impacto concreto:** tras un envío fallido (p. ej. «Indica la descripción»), cancelar y volver a pulsar «Nueva orden» muestra un formulario vacío con el mensaje rojo del intento anterior.
- **Corrección:** montar el formulario en un componente hijo sólo mientras `open` (`{open && <NewOtForm .../>}`, con su propio `useActionState`) o remontarlo con `key={clientRequestId}`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-OT-16 — El vacío de «Por asignar» ofrece «Crear la primera orden» aunque haya órdenes en otras etapas
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** /mantencion/ot?estado=solicitada (la pestaña por defecto), roles con `mant:ot:create`, todas las pantallas; `app/(app)/mantencion/ot/page.tsx:162-171`
- **Evidencia (leído en código):**
  ```tsx
  : canCreate && (filters.tab === "solicitada" || filters.tab === "abiertas")
    ? <NewWorkOrderCta {...cta} triggerLabel="Crear la primera orden" />
  ```
  La condición mira la pestaña, no el total (`list.counts`).
- **Impacto concreto:** con 40 órdenes en taller y ninguna por asignar, la pantalla dice «No hay órdenes por asignar» y propone «Crear la primera orden», que es falso.
- **Corrección:** `triggerLabel={Object.values(list.counts).some((n) => n > 0) ? "Nueva orden" : "Crear la primera orden"}`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-16](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-16)

### UI-OT-17 — Dos párrafos permanentes sobre la tabla en «Cerradas» y en «Abiertas»
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** /mantencion/ot?estado=cerrada (rol con historial) y ?estado=abiertas, escritorio y móvil; `app/(app)/mantencion/ot/page.tsx:132-151`
- **Evidencia (leído en código):**
  ```tsx
  <p className="mb-3 text-sm ...">Los trabajos de los formularios y los registros firmados están en el{" "}<Link ...>Historial de mantenciones</Link>.</p>
  <p className="mb-3 text-sm ...">Mostrando todas las órdenes abiertas.{" "}<Link href={PATHNAME} ...>Ver por estado</Link></p>
  ```
- **Impacto concreto:** cada visita a «Cerradas» empuja la tabla con una frase que sólo sirve a quien busca un trabajo antiguo; el aviso de «abiertas» es una vista sin pestaña activa descrita con prosa en lugar de un filtro.
- **Corrección:** «Cerradas»: mover el enlace al `EmptyState` de la pestaña y a «Más…» del encabezado («Historial de mantenciones», `Button variant="ghost"`). «Abiertas»: un chip removible «Estado: todas las abiertas» con «Ver por estado» como quitar, en la barra de filtros.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-17](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-17)

### UI-OT-19 — Aside de la OT: íconos decorativos en cada movimiento, párrafos de ayuda permanentes y mapas escritos a mano para tipo y estado del registro
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** /mantencion/ot/[id], todos los roles, escritorio (columna lateral) y móvil (al final); `components/mantencion/jefatura/ot/ot-aside.tsx:76-83,120,124,134,156`
- **Evidencia (leído en código):**
  ```tsx
  <Clock size={12} aria-hidden />   <User size={12} aria-hidden />{event.actorName}
  <p ...>Todavía no hay registros enlazados. El mecánico los firma desde su app o desde esta página.</p>
  const kind = record.kind === "P" ? "Preventiva" : "Correctiva"          // KIND_TEXT ya existe en ot-actions.tsx:113
  {record.status === "anulado" && " · anulado"}                            // texto a mano en vez de Badge
  ```
- **Impacto concreto:** cada movimiento lleva dos íconos que repiten lo que ya dice el texto (hora, nombre) y un punto de línea de tiempo; el estado del registro enlazado (anulado) es un texto en minúscula sin el vocabulario de insignias de la plataforma.
- **Corrección:** quitar `Clock`/`User`; vacío de registros: «Sin registros firmados.»; estado del registro con `StateBadge`/`MetaBadge` de la plataforma («Anulado»); reutilizar `KIND_TEXT` (o `recordKindText`) en lugar del ternario; el párrafo de la línea 156 pasa al diálogo de conformidad (ver UI-OT-4).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-19](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-19)

### UI-OT-20 — «Anular» se puede cerrar con la operación en curso; los demás diálogos lo impiden
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** /mantencion/ot/[id] → Más acciones → Anular, rol `jefe_mantencion`, escritorio; `components/mantencion/jefatura/ot/ot-actions.tsx:343-359` frente a `ot-action-dialogs.tsx:135` (patrón del resto)
- **Evidencia (leído en código):**
  ```tsx
  // ot-actions.tsx:345
  onOpenChange={(open) => { if (!open) setDialog(null) }}
  // ot-action-dialogs.tsx:135 (los otros ocho)
  <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
  ```
- **Impacto concreto:** con la anulación en vuelo, Esc o un clic fuera cierran el diálogo, la persona cree que canceló y la orden se anula igual; si falla, el mensaje de error queda en un diálogo ya cerrado.
- **Corrección:** `onOpenChange={(open) => { if (!open && !voidOp.pending) setDialog(null) }}`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-OT-21 — «Desasignar» muestra el error dos veces: un toast y una alerta dentro de la barra de acciones del encabezado
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** /mantencion/ot/[id], rol `jefe_mantencion`, escritorio; `components/mantencion/jefatura/ot/ot-actions.tsx:147,170-176,289`
- **Evidencia (leído en código):**
  ```tsx
  const unassignOp = useOperation()                       // feedback "message" por defecto
  (result) => { toast.error(result.message ?? "No se pudo retirar la asignación"); ... }   // :174
  {unassignOp.message && <p role="alert" className="basis-full ...">{unassignOp.message}</p>}   // :289
  ```
  El hook ya guardó el mensaje; el `onFailure` además lo manda al toast.
- **Impacto concreto:** el mismo error aparece como toast y como línea roja dentro del `TopBar` (las acciones se montan ahí en escritorio), que crece de alto y empuja el título; ambos anuncian con `role="alert"`.
- **Corrección:** `useOperation({ feedback: "toast" })` para `unassignOp` y borrar la línea de `:289`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-21](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-21)

### UI-OT-22 — La ayuda de «Corregir ingreso» manda a «Cambiar fecha estimada», que no existe; la acción se llama «Cambiar entrega estimada»
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** /mantencion/ot/[id] → Más acciones → Corregir ingreso, roles `jefe_mantencion`, `mecanico`, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:290`, `ot-actions.tsx:265`, `ot-action-dialogs.tsx:332`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:290
  helper={correcting ? "Para cambiarla usa «Cambiar fecha estimada»: lleva un motivo y queda en el historial." : ...}
  // ot-actions.tsx:265
  <DropdownMenuItem ...>Cambiar entrega estimada</DropdownMenuItem>
  ```
- **Impacto concreto:** quien busca el ítem con el nombre del helper no lo encuentra en «Más acciones» (vocabulario contradictorio).
- **Corrección:** texto «Para cambiarla usa «Cambiar entrega estimada» en «Más acciones»: lleva un motivo y queda en el historial.»
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-22](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-22)

### UI-OT-23 — `key={index}` en tres listas con botón «Quitar»: se pierde el foco y se reutiliza el DOM de otra línea
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** /mantencion/ot (Nueva orden), /mantencion/ot/[id] (Editar orden, Marcar ítems, registro de correctiva), escritorio; `components/mantencion/jefatura/ot/ot-item-list-editor.tsx:40`, `ot-action-dialogs.tsx:428`, `record/record-step-trabajo.tsx:78`
- **Evidencia (leído en código):**
  ```tsx
  <li key={index} className="flex items-center gap-2">                        {/* ot-item-list-editor.tsx:40 */}
  <div key={index} className="grid gap-2 rounded-lg border border-dashed ...">  {/* ot-action-dialogs.tsx:428 */}
  <div key={index} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] ...">    {/* record-step-trabajo.tsx:78 */}
  ```
  Los tres tienen un botón «Quitar» por fila y entradas controladas.
- **Impacto concreto:** al quitar la línea 2 de 5, React reutiliza los nodos por posición: el foco queda en un campo que ahora tiene otro texto (o se pierde) y un lector de pantalla anuncia la línea equivocada.
- **Corrección:** guardar un id estable por línea (`{ id: crypto.randomUUID(), text }`) y usarlo como `key`; al quitar, enfocar la línea vecina.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-OT-24 — «Registrar salida» no anticipa lo que el servidor exige (ítems sin marcar, registro enlazado) y el botón siempre está activo
- **Severidad · Categoría · Tamaño:** Low · Mejora · M
- **Dónde:** /mantencion/ot/[id] en taller, roles `mecanico`, `jefe_mantencion`, escritorio; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:468-527`, `ot-actions.tsx:206-210`, servicio `lib/services/mantencion/work-orders/transitions.ts:464-480`
- **Evidencia (leído en código):**
  ```tsx
  // ot-action-dialogs.tsx:504 — la regla se enuncia como párrafo permanente
  <DialogDescription>Exige todos los ítems marcados y al menos un registro de mantención vigente enlazado a la orden.</DialogDescription>
  // transitions.ts:469 — «Marca SÍ o NO en todos los ítems antes de terminar (faltan N).»
  ```
  `OtActions` ya sabe `props.items` (pendientes) y `props.needsLinkedRecord`, pero no los pasa a `FinishDialog`.
- **Impacto concreto:** la persona llena fecha, trabajo y horas, envía y recién entonces sabe que faltaban ítems o el registro; tiene que cerrar el diálogo y abrir «Marcar ítems». El mensaje del servidor es claro pero llega tarde.
- **Corrección:** pasar `pendingItems` y `needsLinkedRecord` a `FinishDialog`; si hay faltantes, reemplazar la descripción por «Antes de terminar: marca los N ítems pendientes (botón «Marcar ítems») y registra el trabajo (botón «Registrar trabajo»).» y desactivar «Registrar salida» con ese motivo visible.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-24](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-24)

### UI-OT-25 — En el registro desde el PC, conductores, aceite y trabajos son obligatorios pero no llevan la marca de obligatorio
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** /mantencion/ot/[id] → «Registrar correctiva», paso «Trabajo», roles `mecanico`, `jefe_mantencion`, escritorio; `components/mantencion/jefatura/ot/record/record-step-trabajo.tsx:142,187,201`, validación `lib/mantencion/client/flow-validate.ts:188,210`
- **Evidencia (leído en código):**
  ```tsx
  <Field label="Conductores de las últimas 24 h" htmlFor="ot-rec-drivers" helper="Todos los que usaron el equipo." error={errors.drivers}>   {/* sin `required` */}
  // flow-validate.ts:210: if (draft.driverIds.length === 0) errors.drivers = "Agrega al menos un conductor."
  ```
  «Trabajo realizado» y «Notas» sí llevan `required`; «Cambio de aceite» (`:187`) y «Trabajos realizados» (`:142`) no.
- **Impacto concreto:** la persona sólo descubre al pulsar «Continuar» que faltaba un conductor, el aceite (o «No se cambió aceite») o un trabajo (ESPECIFICACION §8.9: todo obligatorio).
- **Corrección:** `required` en el `Field` de conductores y en las leyendas «Cambio de aceite» y «Trabajos realizados» (asterisco como en `Field`).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-25](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-25)

### UI-OT-26 — Duplicados y comentario huérfano en el código de OT
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** código; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:59-65,190`, `ot-format.ts:9`, `ot-table.tsx:27-30`, `ot-labels.ts` (`daysStoppedText`), `ot-fixtures.ts`
- **Evidencia (leído en código):**
  ```ts
  // ot-action-dialogs.tsx:59-65 — dos bloques JSDoc seguidos; el primero describe `useOtAction`, que quedó 20 líneas abajo
  // ot-format.ts:9 — alias sin valor
  export function formatDay(value: string): string { return formatDate(value) }
  // ot-action-dialogs.tsx:190 — ya existe meterName(unit) en lib/mantencion/format
  const meter = unit === "km" ? "Odómetro" : "Horómetro"
  ```
  `daysText` (`ot-table.tsx`) y `daysStoppedText` (`ot-labels.ts`) repiten la misma pregunta con textos distintos («Desde hoy» / «Mismo día»); `ot-fixtures.ts` (datos de prueba) vive junto al código de producción.
- **Impacto concreto:** deuda; el comentario del hook describe el lugar equivocado y los alias/duplicados invitan a divergir.
- **Corrección:** mover el JSDoc sobre `useOtAction`; reemplazar `formatDay` por `formatDate`; usar `meterName`; unificar los textos de días en una función; mover `ot-fixtures.ts` a `components/mantencion/jefatura/ot/__tests__/`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-OT-27 (OT4-7) — El aviso «El equipo está ahora en X; la recepción y la conformidad las da esa faena» sale también en OT cerradas y anuladas
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/ot/[id]`, jefatura; `components/mantencion/jefatura/ot/ot-sections.tsx:431-440`, `app/(app)/mantencion/ot/[id]/page.tsx:166`
- **Evidencia (leído en código):** `if (detail.equipmentWorksiteId === detail.worksiteId) return null` es la única condición; no mira `detail.status`.
- **Impacto concreto:** una OT cerrada hace un mes dice que «la recepción y la conformidad las da esa faena», cosa que ya no aplica.
- **Corrección:** `|| detail.status === "cerrada" || detail.status === "anulada"` en la condición.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-27](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-27)

### UI-OT-28 (UI-2) — La etapa de ingreso lee «Taller interno (interno)»
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/ot/[id]` «Avance» y la app; `components/mantencion/jefatura/ot/ot-sections.tsx:68-71`, `lib/services/mantencion/work-orders/transitions.ts:238`
- **Evidencia (leído en código):** `workshopName = "Taller interno"` para el taller interno y `` `${entry.workshopName} (${entry.workshopKind === "interno" ? "interno" : "externo"})` ``.
- **Impacto concreto:** el mismo concepto dicho dos veces; el externo lee «Taller Pérez (externo)».
- **Corrección:** mostrar sólo `workshopName` cuando es interno y `${name} (externo)` en el otro caso.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-28](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-28)

### UI-OT-29 (UI4-16) — Las pestañas vacías «En taller», «Por recibir», «Por conformidad» y «Cerradas» no ofrecen salida
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** `/mantencion/ot?estado=…`, jefatura; `app/(app)/mantencion/ot/page.tsx:163-171`
- **Evidencia (leído en código):** `action` sólo existe si `filtered` o si la pestaña es `solicitada`/`abiertas`; las demás pasan `undefined`.
- **Impacto concreto:** el estado vacío cuenta qué pasaría pero no lleva a ningún lado (regla A4: vacío con CTA real).
- **Corrección:** `<Button asChild variant="secondary"><Link href="/mantencion/ot?estado=abiertas">Ver todas las abiertas</Link></Button>` en las pestañas restantes.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-29](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-29)

### UI-OT-30 (OTN-9) — «Movimientos» no nombra al mecánico asignado ni la etapa del rechazo
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** `/mantencion/ot/[id]`, jefatura; `components/mantencion/jefatura/ot/ot-aside.tsx:21-37,80-100`, `lib/services/mantencion/work-orders/transitions.ts:91,572-579`
- **Evidencia (leído en código):** `changeText` sólo formatea `estimate_changed`; el evento `assigned` guarda `{ from, to }` con ids y `rejected` guarda `stage: "recepcion" | "conformidad"`, y ninguno se pinta.
- **Impacto concreto:** «Mecánico asignado» sin nombre y «Rechazada» sin decir si fue en la recepción o en la conformidad.
- **Corrección:** resolver los nombres al cargar los eventos y mostrar «Asignada a Juan Pérez» y «Rechazada en la conformidad».
- **Fuera de UI:** servidor — `work-orders/query.ts` (el evento debe traer el nombre del asignado)
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-30](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-30)

### UI-OT-31 (OTN-14) — Anular una OT no avisa a la jefatura de mantención
- **Severidad · Categoría · Tamaño:** Low · Faltante · L
- **Dónde:** al anular una OT desde el administrador de contrato; `lib/services/mantencion/work-orders/notifications.ts:153-155`
- **Evidencia (leído en código):**
  ```
  case "voided":
    if (plan.assigneeUserId) ids.push(plan.assigneeUserId)
    ids.push(plan.requestedByUserId)
  ```
- **Impacto concreto:** si quien creó la OT la anula antes de asignarla, la jefatura que la asignaba no se entera; el aviso sólo llega al asignado y al creador, que es quien anuló.
- **Corrección:** sumar a quienes tienen `mant:ot:manage` en la faena, como en `created` y `rejected`.
- **Fuera de UI:** servidor — `work-orders/notifications.ts`
- **Mockup:** sin cambio visual

### UI-OT-32 (OT4-3) — Textos de «Registrar ingreso» que quedaron viejos
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/ot/[id]` → «Registrar ingreso» / «Corregir ingreso», jefatura; `components/mantencion/jefatura/ot/ot-action-dialogs.tsx:238`, `components/mantencion/jefatura/ot/ot-entry-reading.ts:9-11`
- **Evidencia (leído en código):** la descripción del diálogo dice `Al ingresar, el equipo pasa a mantención si estaba operativo.` también al corregir; y el comentario del módulo dice `Es presentación: el servidor sólo exige que haya un valor dentro del rango`, falso desde que `resolveEntry` aplica `checkReading` (`transitions.ts:219-225`).
- **Impacto concreto:** al corregir un ingreso, el diálogo promete un cambio de estado que no ocurre; el comentario engaña a quien toque la regla.
- **Corrección:** descripción con `correcting`: «Corrige los datos del ingreso; el estado de la orden no cambia.»; reescribir el comentario («el servidor repite la regla»).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-32](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-32)

### UI-OT-34 — El estado vacío de la lista de OT con filtros repite el botón de limpiar y habla de un período que no está filtrado
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/ot?estado=solicitada&q=zzzzqq`, rol jefe_mantencion, escritorio; `app/(app)/mantencion/ot/page.tsx:34` (`emptyCopy` con `filtered`) y `:162-167` (`EmptyState` con «Quitar los filtros»)
- **Evidencia (reproducido):**
  ```
  // ot/page.tsx:34
  if (filtered) return { title: "Ninguna orden coincide con estos filtros", description: "Prueba con otro período o quita algún filtro." }
  // ot/page.tsx:166-167   action = filtered ? <Button asChild variant="secondary"><Link href={clearFiltersHref}>Quitar los filtros</Link></Button> : …
  ```
  Reproducido: con sólo una búsqueda activa, la barra muestra «Limpiar filtros» y el chip «Búsqueda: zzzzqq ×», y en el centro «Ninguna orden coincide con estos filtros · Prueba con otro período o quita algún filtro · [Quitar los filtros]»; las ocho pestañas muestran «0» — captura `audit/mantencion-ui-2026-11-28/vacios/E1-ot-vacio.png`
- **Impacto concreto:** tres controles para lo mismo y una sugerencia sobre un período que no se tocó; la persona no sabe cuál de los botones es el «bueno».
- **Corrección:** el vacío filtrado dice «Ninguna orden coincide con «zzzzqq»» (o con el resumen de los filtros activos) y deja un solo botón «Quitar los filtros»; sin la sugerencia de «otro período» cuando no hay período activo; la barra se queda con los chips removibles. Es el mismo `emptyCopy` de UI-OT-16 y UI-OT-29 (vacíos sin filtros): resolverlos en un solo cambio.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-34](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-34)

### UI-OT-35 — En el móvil cada tarjeta de OT termina en un botón «Ver la OT» de ancho completo que dobla el alto de la lista
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/ot?estado=asignada` a 390 px, rol jefe_mantencion; `components/mantencion/jefatura/ot/ot-table.tsx:74-82` (tarjeta con `actions`); mismo patrón leído en código, sin reproducir, en `components/mantencion/jefatura/registros/records-table.tsx:175-179` («Ver el registro») y `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:113-117` («Ver la nota»)
- **Evidencia (reproducido):**
  ```
  // ot-table.tsx:77-81
  actions={(<Button asChild variant="secondary" size="sm" className="w-full">
    <Link href={`/mantencion/ot/${row.id}`} aria-label={`Ver la OT ${row.folio}`}>Ver la OT</Link></Button>)}
  ```
  Reproducido: cada tarjeta de ~180 px termina en un botón «Ver la OT» de 350×44; caben dos tarjetas por pantalla — captura `audit/mantencion-ui-2026-11-28/mobile/11b-ot-asignada.png`
- **Impacto concreto:** la mitad del alto de cada tarjeta es el botón; la lista se recorre con el doble de scroll. `ResponsiveDataListCard` ya espera que el título sea el enlace (`[&>a]:block [&>a]:truncate`) y así lo hace el Catálogo de repuestos (`spare-parts-catalog-view.tsx:235`).
- **Corrección:** en `OtTable`, pasar el folio como `<Link href=… className="inline-flex min-h-11 items-center font-mono text-sm font-semibold">` en `title` y quitar `actions`. Pregunta cerrada: «¿El folio es el enlace de la tarjeta de OT (A) o se mantiene el botón «Ver la OT» como en Registros y Notas, cuyas tarjetas llevan casillas de selección (B)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-35](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-35)

### UI-NP-16 — Liberar una reserva no refresca el número del menú ni «Mis pendientes»
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/ot/[id]` (Liberar), rol `mant:np:manage`, pantalla todas; `app/(app)/mantencion/notas-pedido/actions.ts:56-62,78-81,215-239`
- **Evidencia (leído en código):**
  ```
  releaseAllocationAction: … refreshNotes()  +  for (const noteId of new Set(returned.map((l) => l.noteId))) revalidatePath(`${PATH}/${noteId}`)
  // resolver/rechazar/anular sí llaman refreshNoteQueue → revalidateQueueOfNote(noteId)
  ```
- **Impacto concreto:** al liberar, las líneas «desde stock» vuelven a pendiente (nuevo trabajo de jefatura), pero el aviso del menú «Notas de pedido» y la cola de «Mis pendientes» no se enteran hasta que vence la caché de 30 s; la persona ve el mensaje «volvió a pendiente» y un menú sin número.
- **Corrección:** tras `releaseAllocationTx`, `await Promise.all([...new Set(returned.map((l) => l.noteId))].map(revalidateQueueOfNote))` (el mismo helper que usa `refreshNoteQueue`).
- **Fuera de UI:** servidor (`actions.ts`, Server Action ya existente).
- **Mockup:** sin cambio visual

### UI-NP-17 — «N urgentes» de la bandeja sólo se ve desde 1024 px
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** `/mantencion/notas-pedido`, rol jefatura, pantalla móvil y tablet vertical; `app/(app)/mantencion/notas-pedido/page.tsx:99-130`, `components/ui/page-header.tsx:56-66,96-103`, `components/layout/top-bar.tsx:268-272`, `components/ui/header-signals.tsx:29-34`
- **Evidencia (leído en código):**
  ```
  headerActions={onConciliation ? undefined : <HeaderSignals signals={headerSignals} allClearLabel="Sin urgentes" />}
  // PageHeader: el bloque `actions` es lg:hidden y `headerActions` sólo va al TopBar (hidden … lg:flex)
  // header-signals.tsx:33  «El TopBar ya lo limita a xl+; el cuerpo cubre los breakpoints menores.»
  ```
- **Impacto concreto:** bajo 1024 px no hay ninguna cifra de urgentes ni forma rápida de filtrarlas (queda el selector «Toda urgencia»); el cuerpo no «cubre los breakpoints menores» como promete el contrato del componente. Un jefe en terreno con el teléfono no ve cuántas notas urgentes tiene abiertas.
- **Corrección:** renderizar `<HeaderSignals …/>` también en el cuerpo bajo `lg` (`<div className="mb-3 lg:hidden">`) o mover el chip a `actions`; corregir el comentario («xl+» ya es «lg+»).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-17](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-17)

### UI-NP-18 — El vacío de «Por revisar» propone «Ver órdenes de trabajo», que no es lo que esa persona debe hacer
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido?estado=por_revisar`, rol jefatura, secretaría y quien sólo ve las suyas, pantalla todas; `app/(app)/mantencion/notas-pedido/page.tsx:143-152`
- **Evidencia (leído en código):**
  ```
  : query.tab === "por_revisar"
    ? <Button asChild variant="secondary"><Link href="/mantencion/ot">Ver órdenes de trabajo</Link></Button>
  ```
- **Impacto concreto:** con la bandeja al día el único botón lleva a otra pantalla (a secretaría sin permisos de OT le da «Prohibido»); la persona que sí puede pedir (`mant:np:create`) no tiene el atajo natural «Nueva nota». Un vacío «bueno» no necesita un CTA ajeno.
- **Corrección:** con `canCreate`, `action` = «Nueva nota» (`/mantencion/notas-pedido/nueva`); sin `canCreate`, sin acción (el texto explica cuándo aparece una nota); ofrecer «Ver órdenes de trabajo» sólo si `can(session, "mant:ot:view_worksite")`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-18](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-18)

### UI-NP-19 — Casillas y «2 de 3» de la tarjeta móvil de la bandeja miden 24 px
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/notas-pedido?estado=por_revisar`, rol `mant:np:manage`, pantalla móvil; `components/mantencion/jefatura/notas-pedido/note-lines-select.tsx:145-157,107-127,160-182`, `components/ui/checkbox.tsx:27-33`, `parts-notes-table.tsx:61-75`
- **Evidencia (leído en código):**
  ```
  className="inline-flex min-h-6 items-center gap-1 …"      // LinesToggle
  <label className="flex min-h-6 items-center cursor-pointer select-none">   // Checkbox (casilla de 16 px)
  ```
- **Impacto concreto:** en el teléfono, que es donde la tarjeta reemplaza a la tabla, elegir líneas para el lote y desplegarlas exige acertar a una franja de 24 px (con la barra del lote pegada abajo); el resto de los controles de la misma pantalla miden 44 px (`h-11` en los filtros). 24 px cumple el mínimo AA pero no la regla de 44 px del módulo.
- **Corrección:** en la variante `card` (y en `NoteLinesList`) subir a `min-h-11` (`className="min-h-11 sm:min-h-6"` por prop del `Checkbox` o un envoltorio) y `LinesToggle` a `min-h-11 sm:min-h-6`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-19](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-19)

### UI-NP-20 — La flecha del historial usa `aria-label="a"` en un `span`
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/notas-pedido/[id]` (Historial), lectores de pantalla; `components/mantencion/jefatura/notas-pedido/note-history.tsx:14`
- **Evidencia (leído en código):**
  ```
  <span aria-label="a" className="text-[var(--color-text-faint)]">→</span>
  ```
- **Impacto concreto:** un `span` sin rol no admite nombre accesible: el lector lo ignora o lo anuncia como «flecha derecha», así que «En compra → Cerrada» no se lee como «de En compra a Cerrada».
- **Corrección:** `<span className="sr-only">pasó a</span><span aria-hidden>→</span>` (o `role="img" aria-label="pasó a"` en el `span` de la flecha).
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-NP-21 — La cadena «Pedido → En compra → Llegó…» pone los rótulos en mono
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/notas-pedido/[id]`, `/mantencion/ot/[id]`, rol jefatura, pantalla todas; `components/mantencion/jefatura/notas-pedido/line-progress.tsx:27`, `DESIGN.md` § Tipografía
- **Evidencia (leído en código):**
  ```
  <span className="font-mono tabular-nums">{step.label}</span>    // «Pedido», «En compra», «Llegó 2/5», «Usado 1/2»
  ```
- **Impacto concreto:** el DESIGN dice que el mono es para datos y «nunca rótulos ni insignias»; aquí las palabras del paso salen en Geist Mono y compiten con las cifras que sí lo merecen.
- **Corrección:** `<span>{word}</span>` en sans y sólo la cifra en `<span className="font-mono tabular-nums">`; `lineProgress` devuelve `{ label, figure }` (o partir el texto en el componente).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-21](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-21)

### UI-NP-22 — Los diálogos dicen «el mecánico» aunque la nota pueda ser de jefatura o de una faena sin OT
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido/[id]` y bandeja, rol jefatura, pantalla todas; `components/mantencion/jefatura/notas-pedido/note-line-actions.tsx:21,73,81,173`, `bulk-lines-bar.tsx:147`, `parts-note-detail.tsx` (sin OT), `lib/services/mantencion/parts-notes/create-manual.ts`
- **Evidencia (leído en código):**
  ```
  note-line-actions.tsx:73   {name}: queda reservado para esta orden de trabajo y el mecánico lo ve disponible.
  note-line-actions.tsx:173  …el mecánico verá tu motivo…          |  bulk-lines-bar.tsx:147  …Quien las pidió verá tu motivo.
  ```
- **Impacto concreto:** desde 2026-11-27 una nota la puede crear cualquiera con `mant:np:create` (PC, sin OT, supervisor o jefatura), y el texto asegura que «el mecánico» verá el motivo o la reserva. El rechazo en lote ya dice «Quien las pidió»; el de una línea no.
- **Corrección:** «Quien la pidió verá tu motivo» en `note-line-actions.tsx:173` y «y queda disponible para quien ejecuta la orden» en :73; el helper de :81 usa «Quien pidió «…»».
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-22](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-22)

### UI-NP-23 — La ficha de la nota dice tres veces quién pide, la OT y la faena, y rellena filas con «Sin OT», «Sin equipo» y «Sin comentario»
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/notas-pedido/[id]`, todos los roles, pantalla todas; `app/(app)/mantencion/notas-pedido/[id]/page.tsx:42`, `components/mantencion/jefatura/notas-pedido/parts-note-detail.tsx:144,170-175,186`, `note-people-line.tsx:25-31`, `note-history.tsx`
- **Evidencia (leído en código y reproducido):**
  ```
  page.tsx:42        description={`${note.workOrderFolio ?? "Sin OT"} · ${note.worksiteName}`}
  detail:170,174     DetailItem «Orden de trabajo» y «Faena»
  people-line:25     Pide: X · Última acción: Pasó a «En compra» por Y · fecha         (la misma fila vuelve a salir al pie, en «Historial»)
  detail:175         DetailItem «Pedida por» X · fecha
  ```
  Reproducido: NP-2026-0007: bajo el título «Pide: Mecánico Uno E2E · Última acción: Nota creada por Mecánico Uno E2E · 28-11-2026 21:13»; en «Datos de la nota» «Pedida por Mecánico Uno E2E · 28-11-2026 21:13»; en «Historial» «28-11-2026 21:13 · Nota creada · Mecánico Uno E2E»; además «Orden de trabajo: Sin OT», «Equipo: Sin equipo», «Comentario: Sin comentario» — captura `audit/mantencion-ui-2026-11-28/tareas/T3-np-detalle.png`
- **Impacto concreto:** tres lugares dicen quién y cuándo y tres filas dicen «sin». El solicitante aparece dos veces («Pide» y «Pedida por», con verbos distintos), la OT y la faena van en la descripción de la cabecera y otra vez en «Datos de la nota», y la última acción se repite en el Historial; la ficha pierde espacio y su jerarquía (A5: una dimensión, una representación).
- **Corrección:** quitar `description` del `PageHeader` o dejar sólo la OT; eliminar «Pedida por» (ya está en la línea de personas) y mantener «Creada el …» si hace falta; dejar «Última acción» sólo en la línea de personas; omitir las filas «Equipo» y «Comentario» cuando no tienen valor (`parts-note-detail.tsx:173,186`) y la de «Orden de trabajo» cuando es «Sin OT» y la cabecera ya lo dice.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-23](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-23)

### UI-NP-24 — Formulario «Nueva nota»: ayudas permanentes repetidas en cada línea y descripciones que repiten el título
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/notas-pedido/nueva`, rol `mant:np:create`, pantalla todas; `components/mantencion/jefatura/notas-pedido/new-note-form.tsx:222,236`, `new-note-part-picker.tsx:130`, `new-note-line-editor.tsx:76`, `app/(app)/mantencion/notas-pedido/nueva/page.tsx:42-44`
- **Evidencia (leído en código):**
  ```
  new-note-part-picker.tsx:130  helper="Búscalo en el catálogo o escríbelo con tus palabras. Si no está catalogado, Compras lo resuelve."   // ×N líneas (hasta 20)
  new-note-line-editor.tsx:76   helper="El equipo o el centro de costo al que se imputa."                                                         // ×N líneas
  new-note-form.tsx:236         <SectionCard title="Repuestos" description={`Lo que necesitas pedir. Hasta ${NEW_NOTE_MAX_LINES} por nota.`}>
  ```
- **Impacto concreto:** con tres repuestos la pantalla muestra seis párrafos de ayuda idénticos que nadie vuelve a leer, empuja «Agregar repuesto» fuera de la vista y la descripción de la sección repite su título.
- **Corrección:** dejar la ayuda del buscador sólo en la primera línea (o en el `placeholder` «Busca en el catálogo o describe el repuesto…») y la de «Cargo a» como `title`/`placeholder`; descripción de la sección «Hasta 20 por nota.» o quitarla.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-24](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-24)

### UI-NP-25 — La nota creada en el PC nunca puede marcar «Equipo detenido»; la PWA sí
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** `/mantencion/notas-pedido/nueva` vs PWA «Pedir repuestos»; rol supervisor / jefatura / mecánico; pantalla escritorio y móvil; `components/mantencion/jefatura/notas-pedido/new-note-form.tsx:215-223`, `lib/services/mantencion/parts-notes/create-manual.ts:106-107,120-121`, `components/mantencion/app/parts-note-sheet.tsx:49,111-115`, `parts-notes-table.tsx:38-45`
- **Evidencia (leído en código):**
  ```
  create-manual.ts:106  equipmentStopped: false, urgent: data.urgent
  parts-note-sheet.tsx  etiqueta: ot ? "El equipo está detenido esperando esto" : "Es urgente"
  web:                  «Es urgente» — «Márcala si el equipo está detenido o el repuesto no puede esperar.»
  ```
- **Impacto concreto:** «Equipo detenido» (insignia naranja en la bandeja, prioridad alta de la cola) sólo existe para notas de la PWA con OT; una nota del PC para un equipo detenido sale como «Urgente» y con prioridad normal en «Mis pendientes». Tres criterios distintos para el mismo hecho (web, PWA con OT, PWA sin OT).
- **Corrección:** en el formulario web, con una OT elegida mostrar el mismo interruptor «El equipo está detenido esperando esto» (y sin OT «Es urgente»), igual que la PWA. Pregunta cerrada: ¿«detenido» se pregunta sólo con OT, como en la PWA (A), o también sin OT para el equipo del cargo (B)?
- **Fuera de UI:** servidor — `createPartsNote` (`create-manual.ts`) acepta `equipmentStopped` en vez de fijarlo en `false`.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-25](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-25)

### UI-NP-26 — La PWA sólo admite cantidades enteras desde 1; el PC admite decimales
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** PWA «Pedir repuestos», rol mecánico, pantalla móvil; `components/mantencion/app/parts-note-form.tsx:67-83`, `components/mantencion/jefatura/notas-pedido/new-note-draft.ts:170-174`, `lib/mantencion/contracts.ts` (`partsNoteSchema`)
- **Evidencia (leído en código):**
  ```
  <input className="stq" inputMode="numeric" pattern="[0-9]*" … onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
  const set = (next) => onChange(String(Math.min(10 ** 6 - 1, Math.max(1, next))))
  ```
- **Impacto concreto:** un mecánico que necesita medio metro de manguera o 0,5 L de refrigerante no puede escribirlo (el teclado no tiene coma y el mínimo es 1); el catálogo ofrece unidades fraccionarias (metro, litro, kg) y el PC acepta 2 decimales, así que la misma nota se pide distinto según desde dónde.
- **Corrección:** cuando la unidad de la línea admite fracción (`!requiresWholeQuantity(unit)` y `quantityStep(unit)`, ya existen en `lib/utils.ts:31,105`), `inputMode="decimal"`, permitir coma y paso 0,5; entero sólo para las demás. Pregunta cerrada: ¿se habilitan decimales en la PWA para metro/litro/kg (A) o se mantiene entero y se pide en la unidad menor (B)?
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-26](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-26)

### UI-NP-27 (NP4-13) — La antigüedad de una nota cuenta desde que llegó al servidor, no desde que se pidió
- **Severidad · Categoría · Tamaño:** Low · Mejora · L
- **Dónde:** `/mantencion/notas-pedido`, jefatura; `lib/services/mantencion/parts-notes/create.ts:185,201`
- **Evidencia (leído en código):** `createdAt: now` en la nota y en sus líneas; el `createdAt` del teléfono no se guarda.
- **Impacto concreto:** una nota pedida sin señal a las 08:00 y sincronizada a las 14:00 aparece como recién llegada y pierde su lugar en la cola por antigüedad.
- **Corrección:** guardar también la hora del pedido (acotada a `now`) y ordenar/mostrar «hace N» con ella.
- **Fuera de UI:** servidor y esquema — `create.ts` y una columna `requested_at` en `mant_parts_notes`
- **Mockup:** sin cambio visual

### UI-NP-28 (NP4-14) — `reservedQuantityTx` sin llamadores y un comentario del catálogo de repuestos que ya no es verdad
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `lib/services/stock-reservations.ts:84`, `lib/services/spare-parts-catalog.ts:6-7`
- **Evidencia (leído en código):** `export async function reservedQuantityTx(...)` no se importa desde ningún archivo que no sea de pruebas; el encabezado del catálogo dice `Es de consumo directo: no entra a stock ni kárdex.`, y los repuestos de catálogo sí reservan stock (ADR 0001).
- **Impacto concreto:** deuda: código muerto y un comentario que contradice el ADR.
- **Corrección:** borrar la función y corregir el comentario.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-NP-29 (UI4-8, PERN-1) — La descripción del permiso `mant:export` omite el Panel, el Historial y la hoja de vida
- **Severidad · Categoría · Tamaño:** Low · Error · L
- **Dónde:** `/admin/roles`; `modules/mantencion-equipos/manifest.ts:56`
- **Evidencia (leído en código):** `"mant:export": { description: "Exportar registros, equipos y pautas de mantención (Excel y PDF)" }`; el mismo permiso habilita el Excel del Panel (`panel/actions.ts:49`), el del Historial, el de la hoja de vida y ahora el de OT (`ot/actions.ts:83`).
- **Impacto concreto:** quien arma un rol no sabe qué otorga el permiso.
- **Corrección:** «Exportar registros, órdenes de trabajo, equipos, pautas, el historial y el Panel de mantención (Excel y PDF)».
- **Fuera de UI:** permisos — sólo el texto del manifiesto; sin cambio de grants
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-29](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-29)

### UI-NP-33 — Una nota con líneas por resolver cae en la pestaña «Por revisar» pero su insignia dice «En gestión»; las pestañas se renombraron en la fase 2 y las insignias no
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido`, rol jefe_mantencion, escritorio; app del mecánico «Mis notas»; `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:32-37` (pestañas), `:90` (estados de «Por revisar»), `:210-233` (insignias), `note-status-badge.tsx`, `lib/mantencion/client/parts-notes-model.ts:75`
- **Evidencia (reproducido):**
  ```
  // parts-notes-format.ts:90   por_revisar: ["enviada", "aceptada", "en_espera", "en_gestion"],
  // parts-notes-format.ts:214  en_gestion: "En gestión",            // insignia
  // parts-notes-model.ts:75    en_gestion: { label: "En gestión", detail: "Jefatura está resolviendo los repuestos.", tone: "info" }   // app
  ```
  Reproducido: en «Por revisar (4)» las filas NP-2026-0002 y NP-2026-0003 llevan la insignia «En gestión»; la app usa los mismos rótulos («En gestión · Jefatura está resolviendo los repuestos», «En compra», «Llegó una parte»). Las pestañas de la jefatura se renombraron en la fase 2 («Por revisar / En compra / En recepción / Cerradas») y los estados de la insignia no — capturas `audit/mantencion-ui-2026-11-28/desk/20-notas-por-revisar.png`, `audit/mantencion-ui-2026-11-28/app/mis-notas.png`
- **Impacto concreto:** la misma nota está «En gestión» según la insignia y «Por revisar» según la pestaña; el mecánico y la jefatura hablan de etapas distintas.
- **Corrección:** decidir una sola lista de rótulos para insignia, pestaña y app, junto con UI-NP-8 (nombre de la cola) y UI-NP-13 (rótulos y tonos de los estados). Pregunta cerrada: «¿«En gestión» pasa a llamarse como su pestaña (A: «Por revisar», o «Por resolver» si se aplica UI-NP-8) en la insignia y en la app, o la pestaña vuelve a llamarse «En gestión» (B)?»
- **Fuera de UI:** ninguno (el Excel de notas importa `NOTE_STATUS_TEXT`: cambiar el rótulo lo cambia también allí)
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-33](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-33)

### UI-NP-34 — La franja «Antigüedad en este estado» ocupa 200 px para repetir la columna «En este estado» cuando todas las notas son de hoy
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/notas-pedido` (cualquier pestaña abierta), rol jefe_mantencion, escritorio; `components/mantencion/jefatura/notas-pedido/parts-notes-age-chart.tsx:36-42`
- **Evidencia (reproducido):**
  ```
  // parts-notes-age-chart.tsx:38-41
  <ChartSection className="mb-3 p-4 md:p-4" title="Antigüedad en este estado" summary={noteAgeSummary(counts, active)} …>
  ```
  Reproducido: con 4 notas todas de «Hoy», la franja es una barra gris única, «0–2 días 4 · 3–6 días 0 · 7–13 días 0 · 14 días o más 0», el texto «4 notas; ninguna lleva 14 días o más en su estado» y el control «Ver datos»; es la misma información que la columna «En este estado» de la tabla de abajo — captura `audit/mantencion-ui-2026-11-28/desk/20-notas-por-revisar.png`
- **Impacto concreto:** empuja la tabla 200 px hacia abajo cuando no decide nada (A5: una dimensión, una representación); sólo sirve cuando hay notas de 7 días o más.
- **Corrección:** mostrarla sólo si alguna nota lleva 3 días o más en su estado; si no, una línea «Ninguna nota lleva más de 2 días en su estado.» con el mismo `aria-live` que hoy tiene el resumen.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-34](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-34)

### UI-REG-9 — Las tarjetas móviles de Registros saltan del `h1` al `h3`
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros`, móvil; `components/mantencion/jefatura/registros/records-table.tsx:171-189` (el Historial y las respuestas de formularios sí pasan `headingLevel={2}`: `history-table.tsx:93`, `forms-responses-view.tsx:81`)
- **Evidencia (leído en código):** `<ResponsiveDataListCard title={…} status={…} …>` sin `headingLevel`; el componente usa `h3` por omisión (`responsive-data-list.tsx:25-27`).
- **Impacto concreto:** sin indicadores arriba (no hay `h2`), el lector de pantalla navega `h1` → `h3` por 25 tarjetas.
- **Corrección:** `headingLevel={2}` en la tarjeta.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REG-10 — Pestañas, cifras y cabeceras que sólo cambian la consulta usan `push`
- **Severidad · Categoría · Tamaño:** Low · Error · M
- **Dónde:** `/mantencion/registros` y `/mantencion/registros/historicos`, todos los roles; `components/ui/stage-tabs.tsx:69-72`, `components/ui/summary-bar-stat-cell.tsx:60`, `components/mantencion/historial/history-table.tsx:45,164`, `components/mantencion/historial/work-matrix.tsx:122,170,230,255,276`
- **Evidencia (leído en código):**
  ```
  <Link href={hrefFor(tab.value)} scroll={false} ...>             // stage-tabs.tsx: sin `replace`
  return <Link href={stat.href} data-pressable className={linkClass}>{body}</Link>   // summary-bar-stat-cell.tsx:60
  <Link href={historyHref(params, { sort, dir: nextDir })} scroll={false} ...>        // history-table.tsx:45
  ```
  El patrón de `app/AGENTS.md` pide `replace` + `scroll: false` para filtros, pestañas en la URL y orden; `SegmentedControl` y la tabla de Registros ya lo hacen.
- **Impacto concreto:** cada clic en «Por revisar / Observados / Revisados», en un orden o en una celda de la matriz apila una entrada de historial; «Atrás» recorre las pestañas en vez de salir de la lista. La cifra de Registros además vuelve al inicio de la página.
- **Corrección:** `replace` en `StageTabs` (primitiva compartida: la usan Solicitudes, Compras, Recepción, OT, Notas de pedido, CAPA, Incidentes, Capacitación y Repuestos); `renderLink` con `replace` y `scroll={false}` en el `SummaryBar` de Registros; `replace` en `SortHead`, en el encabezado de grupo y en los enlaces de la matriz.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REG-11 — Los botones de la cabecera de Registros e Historial miden distinto que «Exportar Excel»
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros` y `/mantencion/registros/historicos`, escritorio; `app/(app)/mantencion/registros/page.tsx:167`, `app/(app)/mantencion/registros/historicos/page.tsx:87`
- **Evidencia (leído en código):**
  ```
  <Button asChild variant="secondary"><Link href="/mantencion/registros/historicos">Historial de mantenciones</Link></Button>   // tamaño por defecto, 34 px
  ExportButton: size = "sm"                                                                                                    // 30 px (export-button.tsx)
  ```
  La página de Notas de pedido usa `size="sm"` junto al exportar (`notas-pedido/page.tsx:127`).
- **Impacto concreto:** en la cabecera del escritorio los dos botones quedan con 4 px de diferencia de alto.
- **Corrección:** `size="sm"` en ambos botones.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-11)

### UI-REG-12 — Descripciones de `PageHeader` que repiten el título o se pasan del largo
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/registros`, `/mantencion/registros/historicos/importar`, escritorio; `app/(app)/mantencion/registros/page.tsx:162`, `app/(app)/mantencion/registros/historicos/importar/page.tsx:22`, `components/mantencion/jefatura/registros/historical-import-panel.tsx:70`
- **Evidencia (leído en código):**
  ```
  title="Registros firmados" description="Las mantenciones firmadas por los mecánicos."
  description="Sube la exportación de Google Forms para incorporar las últimas respuestas hasta el corte de los formularios, conservando sus datos de origen."   // 142 caracteres
  // la tarjeta 1 repite: «…hasta el corte de los formularios. Lo ya cargado no se sobrescribe.»
  ```
  `DESIGN.md` pide que la descripción no repita datos del control ni pase de ~90 caracteres.
- **Impacto concreto:** la primera no agrega nada al título; la segunda se corta en el TopBar (2 líneas de ~72 caracteres) y se vuelve a leer dos líneas más abajo.
- **Corrección:** Registros: «Revisa, observa o anula lo que firmaron los mecánicos.» (o quitarla). Importar: «Sube el Excel de respuestas de Google Forms.» y dejar el detalle sólo en la tarjeta 1.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-12)

### UI-REG-13 (REG-15) — El titular de la tira de indicadores de Registros repite el contador de la pestaña activa y cambia de cifra con ella: en «Por revisar» parece el total y es el de la pestaña
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros`, rol con `mant:records:review`, escritorio y móvil; `app/(app)/mantencion/registros/page.tsx:63-65,119-121,174-179`, `lib/services/mantencion/records-query.ts:63-66,309-338`
- **Evidencia (leído en código):**
  ```
  { value: "pendiente", label: "Por revisar", count: counts.pendiente, countTone: "signal" }     // pestaña
  `${plural(indicators.total, "registro vigente", "registros vigentes")} del ${formatDate(...)} al ${formatDate(...)}`   // h2 de la tira
  // comentario de la página: «El total vive en el titular y la revisión en las pestañas (A5: una cifra no se repite en dos controles)»
  ```
  `indicators.total` se calcula con `query.filters` (incluye `review`), así que en una pestaña con contador es el mismo número que el de la pestaña.
- **Impacto concreto:** En «Por revisar» se lee «12 registros vigentes del 03-11 al 25-11» justo sobre «Por revisar 12»; el mismo titular en «Todos» dice «93», y el rango es el mínimo y el máximo de ese subconjunto. El comentario de la página afirma lo contrario («el total vive en el titular y la revisión en las pestañas»).
- **Corrección:** Pregunta cerrada: «¿El titular cuenta el total sin el filtro de revisión (A: indicadores con `{ ...query.filters, review: undefined }`, como `loadRecordReviewCounts`, que es lo que dice el comentario de la página) o sólo dice el rango de fechas, «Del 01-11-2026 al 28-11-2026» (B)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-13](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-13)

### UI-REG-14 — «Firmado en el teléfono» y «Registrado por» se muestran en dos tarjetas del detalle
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/registros/[id]`, escritorio y móvil; `components/mantencion/jefatura/registros/record-sections.tsx:81,89`, `components/mantencion/jefatura/registros/record-aside.tsx:20-25`
- **Evidencia (leído en código):**
  ```
  <DetailItem label="Registrado por" value={detail.registeredByName} />  /  <DetailItem label="Firmado en el teléfono" value={formatDateTime(detail.signedAt)} mono />
  <SectionCard title="Firma del mecánico"> {detail.registeredByName} … Firmado con su cuenta · {formatDateTime(detail.signedAt)}
  ```
- **Impacto concreto:** el mismo nombre y la misma hora aparecen dos veces en la pantalla, la segunda en una tarjeta propia que no agrega nada (en pantalla no hay firma que dibujar).
- **Corrección:** quitar la tarjeta «Firma del mecánico» y dejar «Registrado por» y «Firmado en el teléfono» en «Datos del registro» (la hoja impresa conserva su bloque de firmas).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-14](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-14)

### UI-REG-15 — «Realizados N de M» cuenta los «No aplica» en M
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/[id]`, preventivas, todos los roles; `components/mantencion/jefatura/registros/record-sections.tsx:150-157`
- **Evidencia (leído en código):**
  ```
  const groupDone = group.items.filter((item) => item.value === "R").length
  <TableCell …>{groupDone} de {group.items.length}</TableCell>     // length incluye NA
  ```
- **Impacto concreto:** un sistema con 5 ítems (3 realizados, 2 no aplican) dice «3 de 5» y parece incompleto aunque no falte nada; uno con todo «No aplica» dice «0 de 5».
- **Corrección:** `{groupDone} de {groupDone + notDone}` (aplicables) y dejar los «No aplica» en la columna «Detalle», como ya ocurre.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-15)

### UI-REG-16 — La casilla de selección mide 16 px y en el teléfono queda en la esquina de la tarjeta
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros`, rol con `mant:records:review`, móvil; `components/mantencion/jefatura/registros/record-selection.tsx:66-72`, `components/mantencion/jefatura/registros/records-table.tsx:173`, `components/ui/checkbox.tsx` (`h-4 w-4`, `min-h-6`)
- **Evidencia (leído en código):** `<Checkbox label=… labelHidden … />` dentro del slot `status` de la tarjeta; con `labelHidden` la etiqueta no ocupa ancho y el objetivo táctil queda de 16×24 px.
- **Impacto concreto:** el estándar táctil de la plataforma es 44 px; con guantes o pulgar, elegir registros a mano en el teléfono falla con frecuencia.
- **Corrección:** envolver la casilla de la tarjeta en un contenedor `-m-3 p-3` (área de 44 px) sin cambiar su tamaño visual.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REG-17 — El botón «Aplicar filtros» de «Más filtros» sólo cierra la hoja
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros` (y toda pantalla con `FilterToolbar overflowFilters`), todos los roles; `components/ui/filter-toolbar.tsx:100-116`
- **Evidencia (leído en código):**
  ```
  <Button type="button" onClick={() => setSheetOpen(false)}>Aplicar filtros</Button>
  ```
  Cada filtro del panel ya aplicó al cambiar (`router.replace`); A6 pide «sin botón Aplicar».
- **Impacto concreto:** la persona cree que los filtros no corren hasta pulsar el botón, y quien lo pulsa dos veces o lo olvida no sabe qué es lo cierto.
- **Corrección:** rotular «Listo» (o «Cerrar»). Afecta a las 16 pantallas que usan `overflowFilters` (Registros, Notas de pedido, Pendientes, Bodega, Combustibles, TI, Prevención); `e2e/pdtp-objetivos.spec.ts:67` busca el rótulo actual.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-17](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-17)

### UI-REG-18 (REG4-10) — Textos de Registros que sólo hablan del teléfono aunque ya hay registros hechos desde el PC
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros` y `/mantencion/registros/[id]`, jefatura; `components/mantencion/jefatura/registros/record-sections.tsx:89`, `components/mantencion/jefatura/registros/record-aside.tsx:20`, `app/(app)/mantencion/registros/records-empty.ts:33`, `components/mantencion/jefatura/registros/records-filters.tsx:102`
- **Evidencia (leído en código):** `label="Firmado en el teléfono"`, `title="Firma del mecánico"`, `"Llegan apenas un mecánico los firma y su teléfono los sincroniza."`, `emptyLabel="Todos los mecánicos"` (el filtro también lista talleres externos, `options.executors`).
- **Impacto concreto:** un registro firmado desde el PC o por un taller externo dice «Firmado en el teléfono» y «Firma del mecánico».
- **Corrección:** «Firmado el», «Firma» y «Todos» en el filtro («Quién hizo el trabajo»); quitar «su teléfono los sincroniza» del vacío.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-18](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-18)

### UI-REG-19 (REG-6) — La OT del registro es texto, no enlace
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/[id]`, jefatura; `components/mantencion/jefatura/registros/record-sections.tsx:192`
- **Evidencia (leído en código):** `<DetailItem label="Orden de trabajo" value={corrective.workOrder} mono />` (sólo el folio); la ficha de la OT sí enlaza sus registros (`ot-aside.tsx:125-132`).
- **Impacto concreto:** para pasar del registro a su orden hay que copiar el folio y buscarlo.
- **Corrección:** `value={<Link href={`/mantencion/ot/${workOrderId}`}>…</Link>}` cuando quien mira puede abrirla (el `canOpen` ya existe en `linkedRecords`).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-19](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-19)

### UI-REG-20 (REG4-7) — «Crear registro corregido» sólo existe en el diálogo posterior a anular y se pierde al cerrarlo
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** `/mantencion/registros/[id]`, jefatura; `components/mantencion/jefatura/registros/record-actions.tsx:170-186`
- **Evidencia (leído en código):** el enlace vive dentro de `afterVoidOpen`; con el registro ya anulado, la ficha no lo ofrece.
- **Impacto concreto:** si jefatura cierra el diálogo, el registro anulado queda sin camino visible a su corrección.
- **Corrección:** mostrar el enlace en la ficha de todo registro anulado sin corrección.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-20](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-20)

### UI-REG-21 (REG-5) — El lote «Marcar como revisados» no distingue registros con alertas ni observados sin respuesta
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros`, jefatura; `components/mantencion/jefatura/registros/record-selection.tsx:36-60`, `lib/mantencion/record-review-batch.ts`
- **Evidencia (leído en código):** `rows` del lote lleva sólo `{ id, status, review }`; el servidor sí informa «N observaciones quedaron cerradas sin respuesta» pero después de marcar (`record-lifecycle.ts:248-258`).
- **Impacto concreto:** «Seleccionar todos» en «Por revisar» revisa también los de salto de lectura o fuera de faena sin que la barra diga cuántos son.
- **Corrección:** contar en la barra «N con alertas, M observados» y pedir confirmación si el lote los incluye.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-21](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-21)

### UI-REG-22 (REGN-12) — Ordenar Registros por lectura mezcla kilómetros y horas
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/registros?orden=lectura`, jefatura; `lib/services/mantencion/records-query.ts:138`
- **Evidencia (leído en código):** `case "lectura": return [direction(mantRecords.reading), ...tie]` sin separar `mantRecords.unit`.
- **Impacto concreto:** 250.000 km queda sobre 8.100 h y el orden no significa nada.
- **Corrección:** ordenar por unidad y luego por lectura, o deshabilitar el orden cuando la lista mezcla unidades.
- **Fuera de UI:** servidor — `records-query.ts`
- **Mockup:** sin cambio visual

### UI-HIS-7 — Las cabeceras ordenables del Historial no se ven como ordenables y no dicen su estado
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/historicos`, escritorio, todos los roles; `components/mantencion/historial/history-table.tsx:37-51` (frente a `components/mantencion/jefatura/registros/records-table.tsx:150-161`)
- **Evidencia (leído en código):**
  ```
  {label}{active && <Icon size={12} weight="bold" aria-hidden />}        // sin ícono cuando no está activa; sin texto sr-only
  // Registros: CaretUpDown inactivo + <span className="sr-only">{", ordenar"}</span>
  ```
- **Impacto concreto:** «Fecha», «Equipo», «Tipo», «Días en taller» y «Horas hombre» parecen títulos planos hasta pasar el puntero; con «Agrupar» activo se vuelven texto sin explicar por qué.
- **Corrección:** mismo tratamiento que Registros (`CaretUpDown` inactivo, texto `sr-only`) y, con agrupación, un `title` en la cabecera: «El orden lo define la agrupación».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-7)

### UI-HIS-8 — «Rango de fechas» parte en 01-01-2000 y «Hasta» acepta fechas futuras
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/historicos`, todos los roles; `components/mantencion/historial/history-filters.tsx:65-68,90-91`, `lib/mantencion/history-view.ts:104,115,121`
- **Evidencia (leído en código):**
  ```
  if (next === "personalizado") setFilters({ periodo: null, desde: state.from, hasta: state.to })   // con «Todo el historial», state.from = "2000-01-01"
  <DatePicker ariaLabel="Trabajos hasta" … min={state.from} />                                       // sin max
  const to = isPlainDate(rawTo) ? (rawTo > today ? today : rawTo) : today                            // el servidor recorta en silencio
  ```
- **Impacto concreto:** al pasar de «Todo el historial» a «Rango de fechas» el filtro «Desde» muestra 01-01-2000 y el chip dice «Desde: 01-01-2000». Una fecha «Hasta» futura se acepta y el servidor la cambia a hoy sin avisar.
- **Corrección:** al elegir rango desde «Todo», precargar `monthStart(hoy, -11)` y pasar `max={hoy}` al «Hasta» (`todayInChile()`).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-8)

### UI-HIS-9 — El Historial explica de dónde salen las cifras cuatro veces
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/registros/historicos`, vista «Historial», escritorio; `app/(app)/mantencion/registros/historicos/page.tsx:82,169-175`, `components/mantencion/historial/history-summary.tsx:65-66,72,81`
- **Evidencia (leído en código):**
  ```
  description="Todo lo que se le hizo a los equipos: formularios anteriores, órdenes de trabajo y registros firmados."
  <details><summary>Qué cuenta</summary> Los formularios hasta el …, las órdenes de trabajo … y, desde el …, los registros firmados …
  const description = `${scopeNote} · Fuente: ${source}`        // en el ranking (description) y en WorkTypeChart (source)
  ```
- **Impacto concreto:** la misma explicación de fuentes y fechas de corte aparece en la cabecera, en un desplegable y en los dos gráficos; hay que leerla cuatro veces para notar que dice lo mismo.
- **Corrección:** dejar la descripción de cabecera y el «Qué cuenta»; en los gráficos conservar sólo el alcance («Todas las faenas») y llevar la fuente a «Ver datos».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-9)

### UI-HIS-10 — Los gráficos del período abren desplegados y empujan la lista bajo el pliegue
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/historicos`, vista «Historial», escritorio; `components/mantencion/historial/history-summary.tsx:128-141`
- **Evidencia (leído en código):**
  ```
  {/* Abiertos por defecto; quien quiere la lista a la vista los pliega. */}
  <details open className="group border-t …">
  ```
  Antes de la tabla van la barra de vistas, los filtros, una frase, la tira y dos gráficos.
- **Impacto concreto:** la pantalla es una lista (A3), pero la tabla empieza más abajo del primer pantallazo y el pliegue no se recuerda: hay que cerrarlo en cada visita.
- **Corrección:** abrirlos sólo cuando no hay filtros activos, o recordar el estado en `localStorage` (con `try/catch`).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-10)

### UI-HIS-11 — El estado vacío de la hoja de vida no ofrece ninguna acción
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** ficha del equipo (`/flota/[id]/mantencion`), rol jefatura, pantalla todas; `components/mantencion/historial/equipment-timeline.tsx:121-128`
- **Evidencia (leído en código):**
  ```
  <EmptyState compact as="p" title="Este equipo aún no tiene trabajos en el historial" description="Aquí aparecen los formularios anteriores … Si esperabas verlos, puede que pertenezcan a una faena que tu perfil no alcanza." />
  ```
  Sin `action`; A4 pide significado, qué hacer y un CTA real.
- **Impacto concreto:** quien llega sin trabajos no tiene un paso siguiente.
- **Corrección:** ¿A o B? (A) «Ver respuestas de formularios de este equipo» hacia `?vista=formularios&equipo=<id>` para quien puede verlas; (B) «Registrar mantención» hacia `/mantencion/ot/nueva` para quien puede crear OT.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-11)

### UI-HIS-12 — Al abrir un trabajo del Historial no hay forma de volver a la lista con sus filtros
- **Severidad · Categoría · Tamaño:** Low · Mejora · M
- **Dónde:** `/mantencion/registros/historicos/[id]`, todos los roles; `app/(app)/mantencion/registros/historicos/[id]/page.tsx:95-100,141-145`, `lib/services/mantencion/maintenance-work.ts:273`
- **Evidencia (leído en código):**
  ```
  { label: "Historial de mantenciones", href: HISTORY_PATH }       // sin filtros, orden ni página
  href: `/mantencion/registros/historicos/${row.key}`               // sin contexto de lista
  // los vecinos son «Trabajo anterior/siguiente de este equipo», no de la lista
  ```
  Registros sí lleva `?lista=` y ofrece «Volver a la lista» y «Anterior · N de M · Siguiente».
- **Impacto concreto:** quien filtra por faena y tipo, abre un trabajo y vuelve por el migas cae en los últimos 12 meses sin filtros y debe rehacerlos.
- **Corrección:** llevar la consulta de la lista en `?lista=` (como Registros) y usarla en el migas y en un «Volver a la lista».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-12)

### UI-HIS-13 (REG4-8) — Las faenas cerradas se rotulan «(cerrada)» en el Historial y «(inactiva)» en Registros
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros/historicos`, `/mantencion/registros`; `components/mantencion/historial/history-filters.tsx:50`, `lib/services/mantencion/records-query.ts:363`
- **Evidencia (leído en código):** `` `${site.name} (cerrada)` `` frente a `|| ' (inactiva)'`.
- **Impacto concreto:** dos nombres para lo mismo en dos filtros contiguos.
- **Corrección:** «(inactiva)» en los dos, que es el rótulo de la plataforma.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-13](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-13)

### UI-HIS-16 — El chip del filtro de equipo dice «Equipo: El elegido» cuando el equipo no tiene trabajos en el período
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/mantencion/registros/historicos?equipo=…` abierto desde la ficha, rol jefe_mantencion, escritorio; `components/mantencion/historial/history-filters.tsx:55` (`displayValue: state.vehicleLabel ?? "El elegido"`), `app/(app)/mantencion/registros/historicos/page.tsx:127` (el rótulo se busca en las filas cargadas)
- **Evidencia (reproducido):**
  ```
  // historicos/page.tsx:127
  const vehicleLabel = effective.vehicleId ? loaded.rows.find((row) => row.vehicleId === effective.vehicleId)?.equipmentLabel : undefined
  // history-filters.tsx:55
  if (vehicleId) chips.push({ key: "equipo", label: "Equipo", value: vehicleId, displayValue: state.vehicleLabel ?? "El elegido" })
  ```
  Reproducido: al llegar desde «Ver todo el historial de este equipo» el chip activo muestra «Equipo: El elegido» (KA-142, sin filas en el período, ver UI-HIS-15) — captura `audit/mantencion-ui-2026-11-28/tareas/T5-historial-vacio-ka142.png`
- **Impacto concreto:** el filtro activo no dice qué equipo es; con el resultado vacío (UI-HIS-15) no hay forma de comprobar que se filtró KA-142.
- **Corrección:** resolver el equipo por id con `resolvePanelEquipment(viewer, undefined, params.vehicleId)` (`lib/services/mantencion/maintenance-work.ts:733`, la que ya usa el Panel; devuelve `label` «código · patente» sólo dentro del alcance) y pasar ese `label` como `vehicleLabel`; así el chip dice «Equipo: KA-142 · SJFC-34» aunque no haya filas.
- **Fuera de UI:** ninguno (se reutiliza un servicio existente)
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-16](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-HIS-16)

### UI-EQ-7 — Estados vacíos de Equipos y de la ficha explican acciones que quien mira no puede hacer y no dicen a quién pedirlas
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** /mantencion/equipos (supervisión), /flota/[id]/mantencion (vehículo sin ficha de mantención, sin `mant:equipment:manage`); `components/mantencion/jefatura/equipos/equipment-table.tsx:117-131`, `app/(app)/flota/[id]/mantencion/page.tsx:72-79`
- **Evidencia (leído en código):**
  ```
  // equipment-table.tsx:125   : "Agrega equipos uno a uno o impórtalos desde Excel."     (action undefined si !canManage)
  // page.tsx:75-77   action={can(session, "mant:equipment:manage") ? <Button ...>Incorporar a Mantención</Button> : undefined}
  ```
- **Impacto concreto:** la supervisión lee «Agrega equipos uno a uno…» sin botón ni responsable; en la ficha el aviso «Este vehículo no está en el plan de mantención» queda sin salida (A4 pide qué significa, qué hacer y CTA real).
- **Corrección:** sin permiso, descripción «Los equipos los agrega la jefatura de mantención. Pídele que incorpore este vehículo.» (y en Equipos «Todavía no hay equipos en la mantención de tu faena. Pídele a la jefatura que los agregue.»).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-7)

### UI-EQ-8 — «Incorporar desde la flota»: las filas bloqueadas dicen «corrígelo en Vehículos» sin enlace y los errores por fila no se ven
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** /mantencion/equipos/incorporar, `mant:equipment:manage`, escritorio y móvil; `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:150-156,211-214,266-268,353-354`, `lib/services/mantencion/fleet-incorporation.ts:52-60`
- **Evidencia (leído en código):**
  ```
  // fleet-incorporation-panel.tsx:213   Les falta el código interno o su patente no es válida.          </Callout>
  // fleet-incorporation-panel.tsx:354   <TableCell colSpan={5} ...>{item.blocker}</TableCell>     // «La patente «X» no es válida: corrígela en Vehículos.»
  // :153-154   setErrors(...); op.setMessage(`${plural(missing.length, ...)} marca.`, "error")   // sin foco ni scroll a la fila
  ```
- **Impacto concreto:** para arreglar un código o patente hay que salir, ir a Vehículos y encontrar de nuevo el equipo. Con 100+ filas, «3 equipos marcados no tienen marca» aparece arriba y las filas en rojo quedan lejos, sin saber cuáles.
- **Corrección:** en la celda y la tarjeta bloqueadas, enlace «Corregir en Vehículos» a `vehicleFichaHref(item.vehicleId, "flota")`; al fallar `submit`, `scrollIntoView` y foco en el primer campo de marca con error, y rótulo `aria-invalid`. Quitar los espacios sobrantes de la línea 213.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-8)

### UI-EQ-9 — Párrafos de ayuda permanentes, descripciones de relleno e íconos que repiten el tono en Equipos, ficha y Pautas
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** varias, jefatura, todas; `components/mantencion/jefatura/equipos/equipment-form.tsx:85,106`, `components/mantencion/jefatura/equipos/equipment-plan-form.tsx:74-76`, `components/mantencion/jefatura/equipos/equipment-prior-preventive-fields.tsx:60-62`, `components/mantencion/jefatura/equipos/add-equipment-button.tsx:80`, `components/mantencion/jefatura/equipos/equipment-import-panel.tsx:88-90,91,96`, `components/mantencion/jefatura/equipos/equipment-parts-card.tsx:131`, `components/mantencion/historial/equipment-timeline.tsx:141`, `components/mantencion/jefatura/pautas/schedule-matrix.tsx:114`, `components/mantencion/jefatura/pautas/schedule-brand-rules.tsx:61`, `components/mantencion/jefatura/pautas/schedule-intervals-card.tsx:91`, `components/mantencion/jefatura/pautas/schedule-add-system.tsx:31`, `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:92,107`, `app/(app)/mantencion/equipos/page.tsx:97`, `app/(app)/mantencion/pautas/page.tsx:42`
- **Evidencia (leído en código):**
  ```
  <p className="mb-4 text-sub">Los campos con * son obligatorios.</p>           <DialogDescription>Elige una vía.</DialogDescription>
  <SectionCard title="Notas de pedido y repuestos usados" description="Lo que se pidió para este equipo y lo que sus mantenciones declararon usar.">
  <p>Incluye formularios anteriores, órdenes de trabajo y registros firmados.</p>
  // catalogs-workbench.tsx:92 description="Marcas, talleres, conductores…"   y :107 <p>{labels.purpose}</p>   (dos veces lo mismo)
  <Callout tone="warning" icon={<Info size={16} />} ...>     // ícono de información dentro de un aviso naranja
  ```
- **Impacto concreto:** ruido que repite el título o dice lo evidente; en el editor de pautas hay cinco párrafos de ayuda fijos (matriz, reglas por marca, intervalos, «Agregar sistema», borrador) que se leen una vez y quedan para siempre; «Importar equipos» apila tres tarjetas numeradas con descripción más un `Callout` de pregunta.
- **Corrección:** quitar «Los campos con * son obligatorios», «Elige una vía.», la descripción de «Notas de pedido…», el pie «Incluye formularios…» y `labels.purpose` (queda la del `PageHeader`); pasar la ayuda de la matriz, las reglas por marca y los intervalos a un `Tooltip`/`<details>` junto al título; quitar `icon={<Info>}` de los `Callout` warning; en «Importar», un solo `SectionCard` con los tres pasos en línea.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-9)

### UI-EQ-10 (EQ4-5) — Incorporar un vehículo crea la marca nueva aunque la fila falle después
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/equipos/incorporar`, jefatura; `lib/services/mantencion/fleet-incorporation.ts:160-168,185`
- **Evidencia (leído en código):** `ensureCatalogEntry(tx, "brands", row.newBrandName)` corre antes de `resolveEquipment`, y la fila que falla después hace `continue` sin deshacerlo (la transacción confirma las demás).
- **Impacto concreto:** una marca fantasma en el catálogo, sin ningún equipo.
- **Corrección:** crear la marca después de `resolveEquipment` y sólo si la fila pasa.
- **Fuera de UI:** servidor — `fleet-incorporation.ts`
- **Mockup:** sin cambio visual

### UI-EQ-11 (EQ4-6) — El Excel de equipos redondea las horas a entero
- **Severidad · Categoría · Tamaño:** Low · Error · L
- **Dónde:** «Exportar Excel» de `/mantencion/equipos`; `lib/services/mantencion/export-equipment.ts:116`
- **Evidencia (leído en código):** `if (column.numeric) target.numFmt = column.key === "year" ? "0" : "#,##0"` para lectura, próxima, falta e intervalo.
- **Impacto concreto:** la pantalla dice 5.400,5 h y el Excel muestra 5.401.
- **Corrección:** `#,##0.0` para las columnas de lectura cuando la unidad es horas.
- **Fuera de UI:** servidor — `export-equipment.ts`
- **Mockup:** sin cambio visual

### UI-EQ-12 (UI4-13) — El filtro de estado dice «Todos los estados» y su chip «Mantención»
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/equipos`, jefatura; `components/mantencion/jefatura/equipos/equipment-filters.tsx:68,85`
- **Evidencia (leído en código):** `add("estado", "Mantención", …)` frente a `emptyLabel="Todos los estados"`; la columna se llama «Mantención» y el Excel «Estado».
- **Impacto concreto:** cuatro rótulos para una dimensión.
- **Corrección:** «Todos» con el aria-label «Estado de mantención» y chip, columna y Excel con el mismo nombre.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-EQ-12)

### UI-FIC-8 — La cifra y su unidad pueden partirse en dos líneas: «Diferencia» e «Intervalo que toca» de la ficha y «faltan 986 / km» de la app
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** /flota/[id]/mantencion, «Mantención», todas (anchos < ~900 px o columnas estrechas), y `/m/mantencion` (inicio, «Le toca mantención»), rol mecánico, móvil 390 y 360; `components/mantencion/jefatura/equipos/equipment-read-sections.tsx:86-87`, `lib/mantencion/format.ts:18-20,105-116` (`formatReading`, `remainingText`, `dueText`), `components/mantencion/app/home-lists.tsx:21`
- **Evidencia (leído en código y reproducido):**
  ```
  <DetailItem layout="stacked" label="Diferencia" value={status.remaining != null ? remainingText(status, unit) : null} />
  <DetailItem layout="stacked" label="Intervalo que toca" value={status.nextIntervalValue != null ? formatReading(status.nextIntervalValue, unit) : null} />
  // format.ts:19   return `${formatNumber(value)} ${unit}`   (espacio normal)
  ```
  Reproducido: en la app, la tarjeta «KCH-135 · SRCJ-42» dice «Toca la de 10.000 km · faltan 986 km» y se corta como «…· faltan 986» con «km» solo en la tercera línea, tapado además por la insignia «Próxima» — captura `audit/mantencion-ui-2026-11-28/app-390/01-inicio.png`
- **Impacto concreto:** las otras dos cifras de la tarjeta sí van en `NoBreak`; estas dos pueden quedar «faltan 141 / km» en dos líneas. En la app queda una línea que dice «faltan 986» sin unidad: el mecánico no sabe si son km u horas hasta leer la línea siguiente. `formatReading` usa espacio normal, así que cada consumidor tiene que acordarse de `whitespace-nowrap`.
- **Corrección:** envolver ambos valores en `<NoBreak>`. Mejor en la raíz: `formatReading`/`remainingText`/`dueText` con espacio de no ruptura (U+00A0) entre la cifra y la unidad y entre «faltan»/«pasada por» y la cifra; lo usan todos los módulos de Mantención y los PDF/Excel (revisar pruebas que comparan «40.312 km»).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-8)

### UI-FIC-9 — «Historial de cambios» pinta hasta 100 entradas desplegadas y no avisa del tope
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** /flota/[id]/mantencion, columna lateral, todas; `components/mantencion/jefatura/equipos/equipment-history-list.tsx:6-19`, `lib/services/mantencion/equipment-history.ts:134,148`
- **Evidencia (leído en código):**
  ```
  export async function listEquipmentHistory(vehicleId: string, limit = 100)
  <ol className="divide-y ..."> {entries.map((entry) => <li ...>) } </ol>
  ```
- **Impacto concreto:** un equipo con importaciones y ediciones empuja «Compras vinculadas» y «Seguro» muy abajo, y desde la 101 las entradas desaparecen sin decirlo. La tarjeta de repuestos de la misma ficha ya resolvió esto con `FoldedRows` («Mostrar N más»).
- **Corrección:** mostrar las 5 más recientes y el resto tras «Mostrar N más» (mismo `FoldedRows`) y, si hay 100, «Mostrando las últimas 100.»
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-9)

### UI-FIC-10 — «Crear orden de trabajo» es más alto que los demás botones de la cabecera
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** /flota/[id]/mantencion, escritorio; `components/mantencion/jefatura/ot/new-ot-sheet.tsx:129-131`, `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:103-106`
- **Evidencia (leído en código):**
  ```
  <Button variant={props.triggerVariant ?? "primary"}><Plus size={14} .../> {props.triggerLabel ?? "Nueva orden"}</Button>   // size por defecto: sm:h-[34px]
  // vecinos: <Button variant="secondary" size="sm"> y ExportButton size="sm"  -> sm:h-[30px]
  ```
- **Impacto concreto:** 4 px de diferencia en la fila de acciones (el CTA principal queda desalineado). Cada otra cabecera de Mantención usa `size="sm"`.
- **Corrección:** `size="sm"` en el `Button` del trigger de `NewWorkOrderCta`. Otro módulo afectado: `/mantencion/ot` usa el mismo componente (queda coherente con su cabecera).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-10)

### UI-FIC-11 — El resumen de mantenciones firmadas dice «40 h de taller» para las horas hombre
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** /flota/[id]/mantencion, «Historial de mantenciones» (quien no ve el historial), todas; `components/mantencion/jefatura/equipos/equipment-life-section.tsx:41-50`, `components/mantencion/historial/equipment-timeline.tsx:43`, `components/mantencion/historial/history-table.tsx:153`
- **Evidencia (leído en código):**
  ```
  // equipment-life-section.tsx:46   `${formatHours(totals.activeHours)} de taller`     (suma de c.hours de las correctivas)
  // equipment-timeline.tsx:43       `${formatHours(row.laborHours)} hombre`
  // history-table.tsx:153           <SortHead label="Horas hombre" .../>
  ```
- **Impacto concreto:** el mismo dato es «horas hombre» en el Historial y la línea de tiempo y «h de taller» aquí, donde la columna vecina «En taller» cuenta días; se lee como tiempo detenido.
- **Corrección:** «40 h hombre» (y la columna «Horas» como «Horas hombre»).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-FIC-11)

### UI-FIC-12 — La ficha carga todos los equipos asignables para elegir uno y lee el mismo perfil dos veces
- **Severidad · Categoría · Tamaño:** Low · Mejora · L
- **Dónde:** /flota/[id]/mantencion, rol con `mant:ot:create`; `app/(app)/flota/[id]/mantencion/page.tsx:131-141,144,243-257`
- **Evidencia (leído en código):**
  ```
  const [options, mechanics, worksiteMechanics, executionWorksites, settings] = await Promise.all([ listWorkOrderEquipmentOptions(viewer), ... ])
  const equipment = options.filter((option) => option.id === id)
  // :144 Promise.all([loadPriorPreventive(id), loadProfileUpdatedAt(id)])  -> ambos llaman loadEquipmentCurrents(db, id)
  ```
- **Impacto concreto:** cada visita a una ficha carga y une todos los equipos activos del alcance (~150 filas con 3 joins) para quedarse con uno, y consulta dos veces el perfil; la página ya hace ~15 consultas y la carga se nota en la pestaña. Además, si el equipo está fuera del alcance de OT o dado de baja, el botón «Crear orden de trabajo» desaparece sin explicación.
- **Corrección:** `listWorkOrderEquipmentOptions(viewer, { vehicleId: id })` con filtro en SQL; leer `loadEquipmentCurrents` una vez y derivar `priorPreventive` y `profileUpdatedAt` de ese resultado; con `retired`, mostrar «Equipo dado de baja: no admite órdenes» junto a la cabecera.
- **Fuera de UI:** servidor: parámetro `vehicleId` en `listWorkOrderEquipmentOptions` (`work-orders/query.ts`).
- **Mockup:** sin cambio visual

### UI-PAU-4 — «Eliminar pauta» no dice si se puede deshacer y cuenta sólo los equipos activos
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** /mantencion/pautas/[id], `mant:schedules:manage`, todas; `components/mantencion/jefatura/pautas/schedule-editor.tsx:124-133`, `lib/services/mantencion/schedules.ts:345-385`
- **Evidencia (leído en código):**
  ```
  description={`${equipmentCount > 0 ? `${plural(equipmentCount, "equipo quedará", "equipos quedarán")} sin pauta y no se les podrá registrar preventivas. ` : ""}Los registros ya firmados no cambian.`}
  // schedules.ts:350-353  holders = TODOS los perfiles con la pauta (incluye equipos dados de baja)
  ```
- **Impacto concreto:** el diálogo no dice que la pauta no se puede recuperar desde la plataforma ni que sus equipos pierden la asignación para siempre (hay que asignar de nuevo uno por uno). El número excluye los equipos dados de baja que el servidor sí desasigna, así que el mensaje final puede decir otra cifra.
- **Corrección:** agregar «No se puede deshacer desde la plataforma: para recuperarla habría que crearla de nuevo y volver a asignar los equipos.» y dar la cifra con la misma definición del servidor.
- **Fuera de UI:** ninguno (la cifra exacta sí puede pedir `ScheduleEditorModel.equipment.total` sin filtrar activos: servidor menor).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-4)

### UI-PAU-5 — La barra de borrador y la matriz suponen un alto y un ancho fijos que no se cumplen en anchos medios
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** /mantencion/pautas/[id], jefatura, tablet vertical y escritorio angosto (768-1100 px; verificar con captura); `components/mantencion/jefatura/pautas/schedule-draft-bar.tsx:8-9,38,53-56`, `components/mantencion/jefatura/pautas/schedule-matrix.tsx:120,124,133,139`
- **Evidencia (leído en código):**
  ```
  // schedule-draft-bar.tsx:9   export const DRAFT_BAR_OFFSET = "top-14"      // «Alto fijo de la barra en escritorio»
  // :38   className="sticky top-0 z-20 ... flex min-h-14 flex-wrap ... md:flex-nowrap"   (el párrafo es flex-1 y puede envolver)
  // schedule-matrix.tsx:120  <div className="max-md:overflow-x-auto">   :124  <table className="w-full min-w-[34rem] ...">   :133 th "w-24"
  ```
- **Impacto concreto:** desde `md` el texto «N cambios sin publicar. El teléfono y los equipos siguen con la versión…» comparte fila con dos botones; en 768-1000 px envuelve y la barra supera los 56 px, de modo que el encabezado fijo de la matriz (`top-14`) queda parcialmente tapado. Sin `overflow` desde `md`, una pauta de 5 intervalos (5×96 + 96 + 160 = 736 px) desborda el ancho útil de 704 px en 768 px y aparece scroll horizontal de la página.
- **Corrección:** medir el alto real de la barra (`ResizeObserver` que fije una variable `--draft-bar-h` usada por `top-[var(--draft-bar-h)]`) o fijar el texto en una línea (`truncate`) para que 56 px sea verdad; en la matriz usar `overflow-x-auto` también en `md` hasta `lg`. Confirmar con captura a 768 y 1024 px antes de cambiar.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-5)

### UI-PAU-6 — «Asignar equipos» y «Editar plan» se cierran con cambios sin avisar
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** /mantencion/pautas/[id] («Asignar equipos») y /flota/[id]/mantencion («Editar plan de mantención»); `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx:152-162,217`, `components/mantencion/jefatura/equipos/equipment-plan-form.tsx:84`
- **Evidencia (leído en código):**
  ```
  <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button>   // y Esc / clic fuera
  <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
  ```
- **Impacto concreto:** marcar 40 equipos de a uno y pulsar Esc o «Cancelar» por error pierde todo sin aviso; el pie ya calcula `summary` (n agregados, m cambian) y podría decirlo.
- **Corrección:** si la selección difiere de `initial`, `ConfirmDialog` «¿Descartar la selección? Se pierden {n} cambios sin guardar.» al cerrar; igual en el plan con valores distintos de `initial`.
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-6](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-6)

### UI-PAU-7 — La columna «Intervalos» de la lista de pautas muestra cifras sin unidad
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** /mantencion/pautas, escritorio; `components/mantencion/jefatura/pautas/schedules-table.tsx:14,46-47`
- **Evidencia (leído en código):**
  ```
  <TableCell>{unitName(row.unit)}</TableCell>
  <TableCell className="font-mono text-sm">{row.intervals.map(formatNumber).join(" · ")}</TableCell>
  ```
- **Impacto concreto:** «10.000 · 20.000 · 40.000» y «Kilómetros» viven en columnas separadas; al ordenar por «Intervalos» se mezclan km y h. La matriz y las fichas sí dicen «40.000 km».
- **Corrección:** `{row.intervals.map((v) => formatReading(v, row.unit)).join(" · ")}` con `whitespace-nowrap` por tramo y quitar la columna «Unidad» (o dejarla sólo para ordenar).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-7)

### UI-PAU-8 — Dos definiciones de «equipos sin pauta»: el aviso de Pautas no coincide con la lista a la que enlaza
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** /mantencion/pautas y /mantencion/equipos, jefatura; `lib/services/mantencion/schedules.ts:388-396`, `app/(app)/mantencion/pautas/page.tsx:26,41-46`, `app/(app)/mantencion/equipos/page.tsx:49,95-104`
- **Evidencia (leído en código):**
  ```
  // schedules.ts: countActiveEquipmentWithoutSchedule  -> activos con perfil y sin pauta viva (sin exigir medidor)
  // schedules.ts:56-68 (listSchedules equipmentCount) y loadFleet -> exigen effectiveMeter in (odometer, hour_meter)
  // equipos/page.tsx:49  fleet.filter((row) => !row.retired && row.scheduleId === null).length
  ```
- **Impacto concreto:** caso límite (perfiles con `unit` nulo, columna nullable en `mantencion-catalogs.ts:105`, cuyo tipo no tiene medidor): el aviso de Pautas puede decir «12 equipos activos están sin pauta» y su enlace «Ver equipos sin pauta» listar 10, porque `loadFleet` descarta los equipos sin unidad (`fleet.ts:247-248`). Además la cifra de Pautas es global y la de Equipos va acotada al alcance. Es el número que no cuadra con su destino.
- **Corrección:** que `countActiveEquipmentWithoutSchedule` aplique el mismo `inArray(effectiveMeterSql, ["odometer", "hour_meter"])` que `listSchedules`.
- **Fuera de UI:** servidor (`schedules.ts`).
- **Mockup:** sin cambio visual

### UI-PAU-9 (EQ4-8) — «Asignar equipos» con una selección vieja suelta equipos asignados por otra persona
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/pautas/[id]` → «Asignar equipos», jefatura; `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx:35,68`, `lib/services/mantencion/schedule-assign.ts:95-99`
- **Evidencia (leído en código):** `assignEquipmentAction({ scheduleId, vehicleIds: [...selected] })` envía la selección completa; el servicio quita de la pauta a todo equipo que no venga.
- **Impacto concreto:** un jefe abre el diálogo con dos equipos, otro asigna un tercero desde «Editar plan de mantención» y el primero lo suelta al guardar, con «Pauta quitada» en su historial.
- **Corrección:** enviar sólo `added` y `removed` respecto de lo que el diálogo cargó.
- **Fuera de UI:** servidor — `schedule-assign.ts` y su acción
- **Mockup:** sin cambio visual

### UI-PAU-10 (EQ4-10) — «Quitar intervalo» dice que N equipos «dejarán de tener la mantención» como si fuera inmediato, y nada cambia hasta publicar la versión
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/pautas/[id]`, jefatura, escritorio y móvil; `components/mantencion/jefatura/pautas/schedule-intervals-card.tsx:78-83`
- **Evidencia (leído en código):**
  ```
  `${n} equipos asignados dejarán de tener la mantención de ${label}.`   // schedule-intervals-card.tsx:78-83, aunque nada cambia hasta publicar
  ```
- **Impacto concreto:** Quien quita un intervalo cree que ya dejó a los equipos sin esa mantención; en realidad el cambio queda en el borrador hasta publicar.
- **Corrección:** «Cuando publiques la versión N+1, N equipos dejarán de tener la mantención de {intervalo}.»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAU-10)

### UI-CAT-1 (EQ4-9) — «Renombrar» promete «Cambia en todo lo que ya la usa» y no es cierto para los aceites ni para lo ya firmado
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** /mantencion/catalogos (todas las pestañas), rol con `mant:equipment:manage` y alcance global; `components/mantencion/jefatura/catalogos/catalog-entry-dialog.tsx:52-55`, `lib/services/mantencion/catalog-admin.ts:45-68,193-236`
- **Evidencia (leído en código):**
  ```
  // catalog-entry-dialog.tsx:54   "Cambia en todo lo que ya la usa. Si el nombre ya existe en el catálogo, no se guarda."
  // catalog-admin.ts:45-50   «Los aceites NO están: una correctiva guarda los nombres elegidos como texto (`oils` jsonb), no una referencia»
  ```
- **Impacto concreto:** renombrar «15W40» a «15W-40» deja los registros anteriores con el nombre viejo y las dos grafías conviven en el Excel y los filtros; los documentos firmados conservan su snapshot (regla del módulo). Quien renombró cree haber corregido todo.
- **Corrección:** texto por catálogo: aceites «Sólo cambia lo que se elija de ahora en adelante; los registros ya hechos conservan el nombre anterior.» y para los demás «Cambia en las listas y en lo que enlaza a esta entrada; los documentos ya firmados conservan el nombre con que se firmaron.» (agregar `renameNote` a `CATALOG_LABELS`).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-CAT-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-CAT-1)

### UI-CAT-2 (EQ-7) — Renombrar una marca no actualiza `fuel_vehicles.brand`
- **Severidad · Categoría · Tamaño:** Low · Bug · L
- **Dónde:** `/mantencion/catalogos`, jefatura; `lib/services/mantencion/catalog-admin.ts:224-226`
- **Evidencia (leído en código):** el `update` sólo toca la fila del catálogo (`name`, `nameKey`); `catalog-admin.ts` no referencia `fuelVehicles`.
- **Impacto concreto:** Flota y los Excel de Combustible siguen mostrando el nombre viejo de la marca de esos equipos.
- **Corrección:** actualizar `fuel_vehicles.brand` de los equipos con esa marca en la misma transacción (con auditoría), o decirlo en el diálogo.
- **Fuera de UI:** servidor — `catalog-admin.ts`
- **Mockup:** sin cambio visual

### UI-DIS-1 — En «App del mecánico» el botón «Revocar» está en cada teléfono pero actúa sobre toda la persona; y no se ve de qué faena es cada una
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** /mantencion/dispositivos, rol `mant:devices:manage`, escritorio y móvil; `components/mantencion/jefatura/equipos/devices-list.tsx:85-93,152-157`, `lib/services/mantencion/device-credentials.ts:335-338`, `lib/services/mantencion/device-groups.ts:30-38`
- **Evidencia (leído en código):**
  ```
  // devices-list.tsx:154   <Button variant="ghost-danger" ... aria-label={`Revocar el acceso de ${userName} en ${device.name}`}>Revocar</Button>
  // device-credentials.ts:338   await tx.update(users).set({ sessionsValidFrom: now, ... })    // cierra todas las sesiones de la persona
  // devices-list.tsx:89   description: «…se cerrarán todas las sesiones de X, también en sus otros equipos.»
  ```
- **Impacto concreto:** quien desconecta un teléfono perdido corta además el otro teléfono y la sesión web de esa persona, y sólo se entera al leer el diálogo. Además la tarjeta muestra nombre y correo pero no la faena, así que con dos «Juan Pérez» o un mecánico que cambió de faena no se sabe a quién se revoca.
- **Corrección:** rotular el botón «Desconectar» y el título del diálogo «Desconectar a {persona}» con la primera frase «Se cerrarán todas sus sesiones, no sólo este teléfono.»; agregar a `DevicePersonGroup` las faenas (`worksiteNames`) y mostrarlas bajo el correo (toca `listDeviceCredentials`, servidor menor).
- **Fuera de UI:** servidor: `listDeviceCredentials` agrega las faenas del usuario (sin esquema ni permisos).
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-DIS-1](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-DIS-1)

### UI-DIS-2 (UI4-6) — «App del mecánico» valida el interruptor del submódulo Equipos
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/dispositivos`, jefatura; `app/(app)/mantencion/dispositivos/page.tsx:18`
- **Evidencia (leído en código):** `requirePermission("mant:devices:manage", "/mantencion/equipos")`, mientras la acción usa `/mantencion/dispositivos` (`actions.ts:11`).
- **Impacto concreto:** con Equipos apagado y Dispositivos encendido, la página manda a `/forbidden` y la acción sí funciona.
- **Corrección:** pasar `"/mantencion/dispositivos"`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-REP-2 — Catálogo de repuestos: descripciones que repiten el título o las columnas
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/mantencion/repuestos` y `/mantencion/repuestos/[id]`, rol `repuestos:catalog`, pantalla todas; `components/mantencion/repuestos/spare-parts-catalog-view.tsx:174`, `spare-part-detail-sections.tsx:301`, `spare-part-form-sheet.tsx:166-168`
- **Evidencia (leído en código):**
  ```
  <PageHeader title="Catálogo de repuestos" description="Repuestos con su proveedor y último precio." …/>
  <Section title="Comprado para" description="Equipos con orden de compra emitida para este repuesto.">     // la tabla de abajo ya lo dice
  ```
- **Impacto concreto:** la descripción del encabezado enumera dos columnas de la tabla, y la de «Comprado para» repite el título con otras palabras; en la barra superior (que reserva dos líneas para «qué es esto») no aportan nada.
- **Corrección:** quitar ambas descripciones (la lista y la ficha se explican por sus columnas y su cabecera con N° de parte/marca/SKU).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REP-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REP-2)

### UI-IMP-2 — El impreso, la app y el Excel de la OT usan otro vocabulario que la pantalla para las mismas etapas y datos («Recepción en faena»/«Conformidad», «SÍ/NO», «Fec. estimada entrega», «Salida taller»)
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** PDF/hoja `/api/mantencion/ot/[id]/pdf` y `app/(print)/mantencion/ot/[id]/print`, PWA y Excel de OT; `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:55,100,104,110,127,168,210-215`, `components/mantencion/jefatura/ot/ot-sections.tsx:46-56,94-106,163,202-203`, `components/mantencion/app/ot-sheet.tsx:44,193`, `components/mantencion/app/ot-items.tsx:78`, `lib/services/mantencion/work-orders/export.ts:149`
- **Evidencia (leído en código):**
  ```
  pantalla (ot-sections.tsx)                         impreso (ot-document.tsx)
  «Conformidad en faena» (:106)                      «Recepción en faena» (:127, :227)
  «Salida de taller» (:94)                           «Salida taller» (:110)
  «Fecha de la orden» (:163)                         «Fecha OT» (:55)
  «Entrega estimada»                                 «Fec. estimada entrega» (:100)
  «Kilómetro 120.500» (:85)                          «Kilometraje 120.500 km» (:104)
  nextStepText: «Falta recibir el equipo, a cargo…»  NEXT_STEP: «Salió de taller; falta registrar la recepción.» (:213)
  ```
  El impreso replica el talonario en papel, pero el «Resultado» que abre la hoja es texto nuevo y debería hablar como la pantalla.
  `DoneCell` pinta «Sí»/«No» (`ot-sections.tsx:202-203`); el impreso, la app y el Excel dicen «SÍ»/«NO». El informe del 13-11 pidió «Sí/No» y «Entrega estimada» y quedó sólo en el PC.
- **Impacto concreto:** Quien cruza el PDF con la pantalla (o con el Excel y la PWA) ve dos o tres nombres para la misma etapa y dato: «Conformidad» en pantalla y pestaña «Por conformidad», «Recepción en faena» en el papel y en el bloque «Resultado»; «Sí/No» frente a «SÍ/NO»; «Entrega estimada» frente a «Fec. estimada entrega» (abreviatura sin `title`); «Salida de taller» frente a «Salida taller».
- **Corrección:** Preguntas cerradas para producto: «¿«Conformidad en faena» (como la pantalla, con «(Recepción en faena)» entre paréntesis en el recuadro del talonario) o «Recepción en faena» también en pantalla?» y «¿«SÍ/NO» sólo en el impreso, si el talonario de papel lo exige (A), o «Sí/No» en caja de oración en todas partes (B)?». Mientras tanto, usar `nextStepText` de `ot-sections.tsx` en el impreso, «Entrega estimada» y «Salida de taller» en el impreso, la app y el Excel, y quitar «Fec.».
- **Fuera de UI:** servidor (sólo el texto del Excel): `lib/services/mantencion/work-orders/export.ts:149`.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-2](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-2)

### UI-IMP-3 — El impreso reimplementa `plural`, `daysBetween`, el siguiente paso y el plazo en lugar de reutilizar los de la pantalla
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** código; `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:178-215`, `lib/mantencion/format.ts:169`, `components/mantencion/jefatura/ot/ot-sections.tsx:46`
- **Evidencia (leído en código):**
  ```ts
  function plural(count: number, one: string, many: string) { return `${count} ${count === 1 ? one : many}` }   // ot-document.tsx:183
  // lib/mantencion/format.ts:169 — export function plural(count, one, many) con formatNumber (miles)
  const NEXT_STEP: Partial<Record<WorkOrderDetail["status"], string>> = { ... }                                  // :210, duplica nextStepText
  ```
- **Impacto concreto:** el plural del impreso no formatea miles y el texto del siguiente paso diverge de la pantalla (UI-IMP-2); cualquier cambio de regla hay que hacerlo dos veces.
- **Corrección:** importar `plural` de `@/lib/mantencion/format` y `nextStepText` (mover a `ot-labels.ts`); `daysBetween` ya existe en `@/lib/mantencion/readings` (`readings.ts:11`).
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-IMP-4 — La hoja del registro repite el nombre tres veces y llama «Observaciones» a dos cosas distintas
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** PDF `/mantencion/registros/[id]/print`, rol con `mant:export`; `app/(print)/mantencion/registros/[id]/print/record-document.tsx:65-67,111,183`; pantalla en `components/mantencion/jefatura/registros/record-sections.tsx:176`
- **Evidencia (leído en código):**
  ```
  <Item label="Hecho por" …/> <Item label="Registrado por" …/>
  <Item label="Autoría" value={executorText({ executorKind: …})} />   // con kind «yo» devuelve registeredByName
  <h2>Observaciones de la revisión</h2> … <h2>Observaciones del mecánico</h2>   // la pantalla dice «Notas del mecánico»
  ```
- **Impacto concreto:** con el mecánico que firma lo suyo (lo común) el mismo nombre sale en tres celdas. Las dos secciones «Observaciones…» se confunden (una es de la jefatura, otra del mecánico) y la segunda no coincide con la pantalla.
- **Corrección:** mostrar «Autoría» sólo si `executorKind !== "yo"` (como la pantalla, `record-sections.tsx:117`) y titular «Notas del mecánico».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-4)

### UI-IMP-5 — La hoja del registro pierde unidades y datos que la pantalla sí muestra
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** PDF `/mantencion/registros/[id]/print`, correctivas, rol con `mant:export`; `app/(print)/mantencion/registros/[id]/print/record-document.tsx:69,242`; pantalla en `components/mantencion/jefatura/registros/record-sections.tsx:96,238`
- **Evidencia (leído en código):**
  ```
  print:  value={corrective.workshop?.daysStopped != null ? String(corrective.workshop.daysStopped) : "—"}   // «3»
  pantalla: plural(workshop.daysStopped, "día", "días")                                                      // «3 días»
  pantalla: «Sin señal desde {formatDateTime(detail.offlineSince)}» bajo «Recibido en la plataforma»; la hoja no lo imprime
  ```
- **Impacto concreto:** «Días en taller: 3» sin unidad (la regla pide cifra más unidad) y la hoja firmada omite que el teléfono declaró estar sin señal, dato que explica una diferencia entre firma y recepción.
- **Corrección:** `plural(…, "día", "días")` en la hoja y agregar `offlineSince` como segunda línea del ítem «Recibido en la plataforma».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-5](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-5)

### UI-IMP-6 — En la hoja del registro el encabezado de un sistema puede quedar solo al final de la página
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** PDF `/mantencion/registros/[id]/print`, preventivas, rol con `mant:export`; `app/(print)/mantencion/registros/[id]/print/record-print-styles.ts:46-47`, `record-document.tsx:193`
- **Evidencia (leído en código):**
  ```
  tr { break-inside: avoid; }
  tr.group td { background: #f1f4f2; font-weight: 700; … }      // sin break-after: avoid
  ```
  Con 10 a 12 sistemas y ~50 filas, el salto de página puede caer justo después de la fila del sistema. No se pudo verificar el PDF renderizado.
- **Impacto concreto:** una página termina con «Frenos» y sus ítems empiezan en la siguiente, que es lo que la regla de saltos busca evitar.
- **Corrección:** `tr.group { break-after: avoid; }` y comprobar un PDF de 53 ítems.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-IMP-7 — Las tablas del informe imprimen cifras sin separador de miles
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** PDF `/mantencion/informe`, período «Todo», rol con `mant:export`; `app/(print)/mantencion/informe/informe-document.tsx:105-108,125-126,144,163,228`
- **Evidencia (leído en código):**
  ```
  <Figure label="Trabajos del período" value={formatQty(summary.total)} …/>      // «2.195»
  <td className="num">{point.preventiva}</td> … <td className="num">{site.count}</td> … <td className="num">{row.count}</td>   // «1234»
  ```
- **Impacto concreto:** en el mismo documento el total sale «2.195» y la fila de una faena «1234»; con el consolidado (2.195 trabajos) una faena supera los 1.000.
- **Corrección:** `formatQty(...)` en todas las celdas numéricas de las tablas.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-7](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-IMP-7)

### UI-IMP-8 — El impreso de la OT desborda la página de 8 a 38 px en pantallas angostas
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/mantencion/ot/[id]/print`, móvil 390 y 360, rol jefe_mantencion; `app/(print)/mantencion/ot/[id]/print/ot-print-styles.ts:15` (`.sheet`), `:47,53` (`td.nw`, `td.yn`)
- **Evidencia (reproducido):**
  ```
  // ot-print-styles.ts:15  .sheet { width: 210mm; max-width: 100%; margin: 18px auto; padding: 12mm; background: #fff; }
  // :47  td.nw { white-space: nowrap; }      :53  td.yn { width: 70px; white-space: nowrap; … }
  ```
  Reproducido: `documentElement.scrollWidth - clientWidth` = 8 px a 390 y 38 px a 360 en `/mantencion/ot/mock-mant-ot-00862/print`; a 794 px (A4) sin desborde y sin axe. Los impresos de registro (`/mantencion/registros/[id]/print`) y el informe no desbordan — captura `audit/mantencion-ui-2026-11-28/mobile-360/81-ot-impreso.overflow.png`
- **Impacto concreto:** al abrir el impreso en el teléfono hay scroll horizontal; el PDF no se afecta.
- **Corrección:** `.sheet { padding: min(12mm, 4vw) }` y `td.nw { white-space: normal }` bajo 600 px (`@media (max-width: 600px)`), sin tocar la regla `@media print`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-14 — Cada autoguardado del borrador hace que `useDeviceData` relea catálogo completo, cola y cuentas, y rehaga todas las filas de equipos
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** `/m/mantencion`, pasos del registro, rol Mecánico, pantalla móvil. `components/mantencion/app/use-device-data.ts:13,34-45`, `lib/mantencion/client/drafts.ts:36,44` (`emit("drafts")`), `components/mantencion/app/flow-screen.tsx:55-58` (autosave)
- **Evidencia (leído en código):**
  ```
  const TOPICS: MantTopic[] = ["queue", "accounts", "catalog", "signal", "drafts"]
  // AppData no contiene borradores; «Inicio» ya se suscribe aparte con useDrafts
  ```
- **Impacto concreto:** Mientras escribe notas o motivos, cada ~400 ms se vuelve a leer de IndexedDB el catálogo (equipos de la faena y de «Todas las faenas»), se reconstruye `buildRows` y se re-renderiza todo el árbol de la pantalla con un `data` nuevo. En teléfonos de gama baja con catálogos grandes se nota como tecleo con tirones; no hay pérdida de datos.
- **Corrección:** Sacar `"drafts"` de `TOPICS` en `use-device-data.ts`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-15 — El encabezado del registro dice «PASO 2/5» en mayúsculas y no nombra el paso
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, todos los pasos del registro, rol Mecánico, pantalla móvil. `components/mantencion/app/flow-screen.tsx:168`, `app/(mecanico)/mant-app.css:62`; comparar `components/mantencion/jefatura/ot/record/ot-record-sheet.tsx:34-41,196` («Paso 1 de 4 · Lectura y fecha»).
- **Evidencia (leído en código):**
  ```
  <div className="stepn">PASO {draft.step + 1}/{steps.length}</div>
  ```
  `DESIGN.md:226-232` fija para la PWA «caja de oración (sin MAYÚSCULAS espaciadas)». La barra de avance son segmentos de 4 px (`.prog span`) sin rótulo.
- **Impacto concreto:** La persona ve «PASO 3/5» y una barrita, pero no «Pauta», «Fotos» ni «Revisar»; el PC sí nombra el paso. El título fijo «Nueva preventiva» no cambia en todo el flujo. El texto en mayúsculas contradice la excepción documentada de `DESIGN.md`.
- **Corrección:** Texto «Paso 3 de 5 · Pauta» con los nombres del paso (reusar `STEP_TITLES` del sheet del PC extrayéndolo a `lib/mantencion/client/flow-types.ts`), en una segunda línea bajo la barra para que no desborde a 360 px; tamaño ≥14 px (ver UI-APP-21).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-15](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-15)

### UI-APP-16 — Si el equipo ya no está en la lista del teléfono, «Continuar» y «Firmar y guardar» no hacen nada visible
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/m/mantencion`, pasos «Lectura» a «Revisar» de un borrador retomado, rol Mecánico, pantalla móvil. `components/mantencion/app/flow-screen.tsx:114-115,176-184,195`
- **Evidencia (leído en código):**
  ```
  const sign = async () => { if (signing || !row) return …          // sale en silencio
  {name === "equipo" ? <StepEquipo …/> : !row ? (<p className="hint">Este equipo ya no está en la lista del teléfono.</p> …
  <button className="btnp" onClick={name === "revisar" ? sign : next}>   // sigue activo con row = null
  ```
  Con `row` nulo `next` produce `errors.vehicle`, que ninguna rama dibuja.
- **Impacto concreto:** El cuerpo explica y ofrece «Elegir otro equipo», pero el botón grande de abajo, la acción que el dedo busca, queda activo y sin efecto. Parece que la app se colgó.
- **Corrección:** Con `!row` y paso distinto de «equipo», cambiar el botón del pie a «Elegir otro equipo» con la misma acción del cuerpo (o «Volver al inicio» si hay OT) y quitar el botón duplicado del cuerpo.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-16](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-16)

### UI-APP-17 — Listas vacías sin explicación en «Trabajo» (otro mecánico, taller, tipos de trabajo) y conductores recortados a 6 sin aviso
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, paso «Trabajo» de la correctiva, rol Mecánico, pantalla móvil. `components/mantencion/app/step-trabajo.tsx:52-66`, `components/mantencion/app/trabajo-jobs.tsx:62-70`, `components/mantencion/app/trabajo-parts.tsx:26,36-39`; comparar `components/mantencion/jefatura/ot/record/record-step-trabajo.tsx:171` (`emptyLabel="No hay otros mecánicos con la app en estas faenas."`).
- **Evidencia (leído en código):**
  ```
  <select id="otroMec" …><option value="">Elige…</option>{mechanics.map(…)}</select>      // mechanics = [] → sólo «Elige…», sin mensaje
  {available.length > 0 ? (<> … chips «Agregar trabajo» … </>) : null}                    // workTypes vacío → nada que tocar
  …slice(0, 6) : []                                                                       // más de 6 coincidencias: sin «escribe más»
  ```
- **Impacto concreto:** Con «Otro mecánico» y sin otros mecánicos en la faena, la persona ve un selector que sólo dice «Elige…»; el PC le explica por qué no hay opciones. Si jefatura no configuró tipos de trabajo, el paso queda sin nada que tocar y el error aparece recién al «Continuar». Con apellidos frecuentes («González»), sólo ve 6 conductores y no sabe que hay más.
- **Corrección:** En los selectores vacíos mostrar la misma frase del PC bajo el campo («No hay otros mecánicos con la app en estas faenas.», «No hay talleres externos cargados.», «No hay tipos de trabajo. Avisa a tu jefatura.»); en conductores, cuando `matches.length > 6`, «Hay más: escribe más letras del apellido.»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-17](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-17)

### UI-APP-18 — Los campos de texto de la app no tienen `maxLength` (el PC sí) y, al pasarse, el aviso sale en inglés al pie
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion`, pasos «Lectura», «Pauta», «Trabajo» y «Fotos», rol Mecánico, pantalla móvil. `components/mantencion/app/step-fotos.tsx:46`, `components/mantencion/app/step-trabajo.tsx:89`, `components/mantencion/app/step-pauta.tsx:95`, `components/mantencion/app/pauta-box.tsx:68`, `components/mantencion/app/trabajo-jobs.tsx:169`; PC con límite: `record-step-fotos-revisar.tsx:130` (2000), `record-step-trabajo.tsx:196` (4000), `:84` (300), `:271` (300), `record-step-lectura.tsx:101` (500). Esquema: `lib/mantencion/contracts.ts:104,108,110,134,165`. Aviso: `lib/mantencion/client/flow-record.ts:115`.
- **Evidencia (leído en código):**
  ```
  <textarea id="obs" className=… rows={3} value={draft.notes} …/>          // app: sin maxLength
  <Textarea id="ot-rec-notes" … maxLength={2000} …/>                        // PC
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? … }   // zod: «Too big: expected string to have <=2000 characters»
  ```
- **Impacto concreto:** Con dictado por voz (notas de 2000+ caracteres) o motivos de más de 300, al firmar aparece en el pie un mensaje técnico en inglés que no dice qué campo corregir ni cuántos caracteres sobran.
- **Corrección:** Poner los mismos `maxLength` del contrato en los cinco campos (notas 2000, descripción 4000, motivo de ítem 300, repuesto 300, motivo de intervalo 500); como respaldo, mapear `too_big` a «Un texto es demasiado largo: acórtalo.» en `buildRecord`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-19 — Con el PIN bloqueado el teclado sigue activo y el aviso no cuenta el tiempo
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, hoja «PIN de …», rol Mecánico, pantalla móvil. `components/mantencion/app/account-sheet.tsx:34-51,55`, `lib/mantencion/client/accounts.ts:131-147`
- **Evidencia (leído en código):**
  ```
  setError(`Demasiados intentos. Espera ${seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`} y vuelve a intentar.`)
  <PinPad onComplete={…} error={error} disabled={checking} />      // sólo se bloquea mientras verifica
  ```
- **Impacto concreto:** Tras 5 errores el aviso dice «Espera 30 s» una vez y queda fijo; el teclado sigue aceptando dígitos, cada intento vuelve a calcular el bloqueo y la persona no sabe cuándo puede volver a probar (el aviso se queda aunque ya haya pasado el tiempo).
- **Corrección:** Guardar `lockedUntil` en el estado de la hoja, poner `disabled` al `PinPad` hasta esa hora, y mostrar «Bloqueado. Podrás intentar de nuevo en 0:25» con un `setInterval` de 1 s que se limpia al vencer.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-19](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-19)

### UI-APP-20 — «Olvidé mi PIN» y «Entrar con otra cuenta» cierran la sesión al primer toque sin decir que pedirán la contraseña
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, hoja «Cambiar de cuenta», rol Mecánico, pantalla móvil. `components/mantencion/app/mant-app.tsx:132-139,191-192`, `components/mantencion/app/account-sheet.tsx:57-60,89`
- **Evidencia (leído en código):**
  ```
  const askSignOut = async (after) => { if (!isOnline()) {…return}; if (pending > 0) { setSignOutAsk(…); return } ; await after?.(); await signOutToMantLogin() }
  ```
  El texto «se hace entrando con tu contraseña» sólo aparece sin señal (`account-sheet.tsx:60`).
- **Impacto concreto:** Sin registros pendientes, tocar «Olvidé mi PIN» (un enlace de 15 px junto a «Elegir otra cuenta») cierra la sesión de la plataforma y manda al login. Un mecánico que no recuerda su contraseña queda fuera sin haberlo sabido. No se pierde nada guardado, pero no se avisa qué va a pasar.
- **Corrección:** Mostrar siempre, bajo los botones, «Para crear un PIN nuevo entras otra vez con tu correo y contraseña.» y, en «Entrar con otra cuenta», la misma aclaración. No hace falta diálogo (no hay datos que se pierdan).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-20](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-20)

### UI-APP-21 — Estados clave y los tres botones de la pauta están bajo el mínimo de 15 px que la propia PWA declara
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion`, inicio, lista de equipos y paso «Pauta», rol Mecánico, pantalla móvil. `app/(mecanico)/mant-app.css:3-4` (regla), `:62` (`.stepn` 12 px), `:92` (`.cap` 12), `:134` (`.warn` 12), `:135` (`.dtag` 13), `:138` (`.pill` 13); `app/(mecanico)/mant-screens.css:31` (`.stamp` 13), `:39` (`.eqrow .f` 11), `:49` (`.ivchips small` 11), `:72` (`.tri button` 14)
- **Evidencia (leído en código):**
  ```
  /* … texto 15–17 px … */                                    // mant-app.css:3-4 y ESPECIFICACION.md §9
  .dtag { … font-size: 13px; font-weight: 700; }              // «Vencida» / «Próxima»
  .eqrow .f { font: 500 11px/1 var(--fm); … }                 // la faena del equipo en «Todas las faenas»
  .tri button { … font-size: 14px; … }                        // «Realizado / No realizado / No aplica»
  ```
- **Impacto concreto:** Con sol y guantes, «Vencida/Próxima», el estado de envío («Enviado», «Rechazado»), la faena de un equipo de otra faena (11 px) y los tres botones del trabajo central de la pauta se leen peor que el resto de la app, justo donde la persona decide.
- **Corrección:** `.dtag`, `.pill`, `.stepn` y `.stamp` a 14 px; `.eqrow .f` y `.ivchips small` a 14 px; `.cap` a 13 px con `font-weight: 600`; `.tri button` a 15 px (verificar a 320 px que «No realizado» no parte en dos líneas; si parte, bajar el relleno lateral a 2 px).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-21](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-21)

### UI-APP-22 — «Repetir foto» no muestra anillo de foco con teclado
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion`, paso «Fotos», rol Mecánico, tablet con teclado. `components/mantencion/app/photo-slot.tsx:55-60`, `app/(mecanico)/mant-screens.css:87`
- **Evidencia (leído en código):**
  ```
  <label className="btns" style={{ cursor: "pointer" }}>{busy ? "Guardando…" : "Repetir foto"}<CameraInput … /></label>
  .camera:focus-within { outline: 3px solid var(--gi); outline-offset: 2px; }     /* sólo `.camera`; `.btns` no tiene regla */
  ```
- **Impacto concreto:** El input real es `.sr` (1 px recortado): al navegar con Tab sobre «Repetir foto» el foco cae en un elemento invisible y no se ve dónde está (WCAG 2.4.7).
- **Corrección:** `.mant label:focus-within` con el mismo anillo (`outline: 3px solid var(--gi); outline-offset: 2px`) en `mant-app.css`, o `label.btns:focus-within`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-22](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-22)

### UI-APP-23 — El botón «Ver» de la contraseña tiene el nombre accesible «Mostrar texto»
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion/entrar`, rol Mecánico, pantalla móvil. `components/mantencion/app/app-login.tsx:62-70`
- **Evidencia (leído en código):**
  ```
  aria-label={showPassword ? "Ocultar texto" : "Mostrar texto"} … {showPassword ? "Ocultar" : "Ver"}
  ```
- **Impacto concreto:** Con control por voz («toca Ver») el nombre accesible no contiene el texto visible (WCAG 2.5.3, Etiqueta en el nombre); el comando falla. Con lector de pantalla se oye «Mostrar texto» sin saber de qué campo.
- **Corrección:** `aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}` (contiene «Ver» y «Ocultar»).
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-24 — Las hojas no tienen botón de cerrar arriba y las «estables» quedan limitadas a 34 rem
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion`, hojas de OT, taller, observaciones, historial, notas, rol Mecánico, pantalla móvil. `components/mantencion/app/dialog.tsx:203-262`, `app/(mecanico)/mant-app.css:161-165`
- **Evidencia (leído en código):**
  ```
  <h2 className="h2" id={titleId} style={{ fontSize: 22 }}>{title}</h2><SheetGuardContext.Provider …>{children}…   // sin botón de cerrar en la cabecera
  .sheet-stable { height: min(92%, 34rem); }                                                                      // OT, taller, buscar historial, pedir repuestos
  ```
- **Impacto concreto:** Para cerrar la hoja de una OT (muy larga: datos, ítems, repuestos, cinco botones) hay que bajar hasta «Cerrar» al final o acertar al fondo oscuro de ~60 px. Las hojas estables miden como máximo 544 px aunque el teléfono tenga 844 px: el formulario de ingreso a taller (8 campos) se desplaza dentro de una caja chica con 300 px sin usar.
- **Corrección:** Un botón «Cerrar» de 44 px en la cabecera de `Sheet` (junto al título, que llama a `requestClose`), y `.sheet-stable { height: min(92%, 44rem); }`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-24](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-24)

### UI-APP-25 — `overscroll-behavior: none` está en `.mant`, que no desplaza: el pull-to-refresh puede recargar la app a mitad del registro
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/m/mantencion`, todas las pantallas, rol Mecánico, Android (Chrome instalado). `app/(mecanico)/mant-app.css:6,36,69`
- **Evidencia (leído en código):**
  ```
  .mant { position: fixed; inset: 0; … overscroll-behavior: none; }     /* contenedor fijo, no es el que desplaza */
  .body { flex: 1; overflow-y: auto; … }                                 /* el que desplaza: overscroll-behavior por defecto (auto) */
  ```
  `overscroll-behavior` sólo actúa sobre un contenedor que desplaza o sobre la raíz; se debe confirmar en un Android real.
- **Impacto concreto:** Al subir la lista hasta arriba y seguir arrastrando, el desplazamiento encadena a la raíz y Chrome puede disparar «tirar para recargar». La recarga no pierde el borrador (autoguardado), pero devuelve al Inicio y la persona cree que perdió el registro.
- **Corrección:** `.mant .body, .mant .sheet, .mant .saved, .mant .pin-full { overscroll-behavior-y: contain; }` y `html:has(.mant), body:has(.mant) { overscroll-behavior: none; }`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-26 — El aviso de «Registrar salida» pone «OT» en minúscula
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/m/mantencion`, hoja de OT, «Registrar salida de taller», rol Mecánico, pantalla móvil. `components/mantencion/app/ot-sheet.tsx:97`, `lib/mantencion/client/ot-model.ts:346`
- **Evidencia (leído en código):**
  ```
  setProblem(`Todavía no puedes registrar la salida: ${view.finishBlockers[0]?.toLowerCase()}.`)
  finishBlockers.push("Registra al menos una correctiva o preventiva de esta OT")   // → «…de esta ot.»
  ```
- **Impacto concreto:** El mensaje muestra «de esta ot» y, si un impedimento trae un folio o código, también lo deforma.
- **Corrección:** Bajar sólo la primera letra: `` `${text.charAt(0).toLowerCase()}${text.slice(1)}` ``.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-26](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-26)

### UI-APP-27 — «Revisar» de la correctiva repite el mismo trabajo en tres filas
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/m/mantencion`, paso «Revisar» de correctiva, rol Mecánico, pantalla móvil. `components/mantencion/app/step-revisar.tsx:94-101`; comparar `components/mantencion/jefatura/ot/record/record-step-fotos-revisar.tsx:206-212` (el PC no tiene la fila «Trabajo»).
- **Evidencia (leído en código y reproducido):**
  ```
  <Row label="Trabajo">Correctiva · {names(draft.jobs.map(…)).join(", ")}</Row>
  <Row label="Trabajos">{jobLines.map(…)}</Row>        // «Tipo · 2 h · 1 × filtro»
  <Row label="Horas">{formatHours(totalHours(draft.jobs))} en total</Row>
  ```
  Reproducido: el paso 5/5 de la correctiva trae `Trabajo · Correctiva · Mecánico`, luego `Trabajos · Mecánico · 1 h · sin repuestos` y `Horas · 1 h en total`: «Mecánico» y «1 h» aparecen tres veces, 12 filas y 11 botones «Cambiar» de 44 px que llevan al mismo paso — captura `audit/mantencion-ui-2026-11-28/app/c5-revisar-correctiva.png`
- **Impacto concreto:** Los nombres de los tipos salen dos veces y las horas dos veces, y «Trabajo»/«Trabajos» sólo se distinguen por una «s». Son tres botones «Cambiar» al mismo paso. La pantalla de revisión, que debería leerse de un vistazo, se alarga: doce filas y once botones «Cambiar» para revisar un registro de tres datos, y el scroll esconde «Firmar y guardar».
- **Corrección:** Quitar la fila «Trabajo» (el tipo ya está en «Trabajos») y fundir «Horas» en una línea «Total: 3,5 h» bajo «Trabajos»; un solo «Cambiar» para ese bloque.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-27](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-27)

### UI-APP-28 (APP4-4) — El reloj del teléfono mal puesto no se detecta hasta que el servidor rechaza
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · M
- **Dónde:** `/m/mantencion`, móvil; `lib/mantencion/client/freshness.ts:63-92`, `lib/services/mantencion/records-create-validate.ts:109-111`
- **Evidencia (leído en código):** la app ya lee la hora del servidor (`Date` del HEAD) pero sólo la usa para la frescura del HTML; las validaciones de fecha del teléfono comparan consigo mismo. El rechazo del servidor sí dice «Revisa la fecha y la hora del teléfono».
- **Impacto concreto:** con la fecha adelantada, el mecánico firma, la firma queda «Por corregir» y las fotos quedan selladas con la hora equivocada; se entera al sincronizar.
- **Corrección:** guardar el desfase medido al arrancar y avisar en el inicio y al firmar «La hora de tu teléfono va N minutos adelantada».
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-28](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-28)

### UI-APP-29 (APP4-9) — «Equipos al…» no se actualiza cuando el catálogo no cambió
- **Severidad · Categoría · Tamaño:** Low · Bug · S
- **Dónde:** `/m/mantencion` inicio; `lib/mantencion/client/catalog-sync.ts:41-53`, `components/mantencion/app/home-screen.tsx`
- **Evidencia (leído en código):** `fetchedAt` sólo se reescribe `if (!main.value.notModified)`.
- **Impacto concreto:** «Actualizar» dice «ya estaban al día» y el pie sigue con la hora de la última descarga completa.
- **Corrección:** guardar `fetchedAt` también con 304.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-30 (APP4-13) — Funciones del cliente sin llamadores
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `lib/mantencion/client/queue.ts:162` (`discardWorkshopFor`), `lib/mantencion/client/accounts.ts:34` (`removeAccount`), `lib/mantencion/client/photo-store.ts:24` (`deletePhoto`)
- **Evidencia (leído en código):** `grep -rn` fuera de pruebas sólo encuentra las definiciones.
- **Impacto concreto:** código muerto en el bundle del teléfono.
- **Corrección:** borrarlas y sus pruebas.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-31 (APP-9) — «Quitar» una foto la borra al instante, sin deshacer
- **Severidad · Categoría · Tamaño:** Low · Faltante · S
- **Dónde:** `/m/mantencion`, pasos con foto, móvil; `components/mantencion/app/photo-slot.tsx:37-43`
- **Evidencia (leído en código):** `remove` hace `onChange(null)` y `void releasePhoto(previous)` en el mismo toque, sin confirmación.
- **Impacto concreto:** un toque equivocado pierde la foto de evidencia y, con el teléfono sin señal, a veces no se puede volver a sacar.
- **Corrección:** confirmar con el diálogo de la app o dejar un «Deshacer» de 5 s antes de liberar.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-31](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-31)

### UI-APP-32 (APP-11) — Las observaciones responden «Escribe tu respuesta.» ante cualquier error de validación
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion`, hoja de observación, móvil; `components/mantencion/app/observation-sheet.tsx:23-24`
- **Evidencia (leído en código):** `if (!parsed.success) { setError("Escribe tu respuesta."); return }`, también cuando el texto supera el máximo.
- **Impacto concreto:** una respuesta demasiado larga dice «Escribe tu respuesta» aunque esté escrita.
- **Corrección:** usar `parsed.error.issues[0].message` traducido o un mensaje por causa («Máximo 2.000 letras»).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-32](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-32)

### UI-APP-33 (APPN-12) — Los resultados de la búsqueda de conductores están en un `role="status"` que se anuncia con cada tecla
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/m/mantencion`, paso «Trabajo» del registro, móvil; `components/mantencion/app/trabajo-parts.tsx:38-46`
- **Evidencia (leído en código):** `<div role="status">` envuelve toda la lista de botones de resultados.
- **Impacto concreto:** con un lector de pantalla, cada tecla anuncia la lista completa de nombres (WCAG 4.1.3 mal usado).
- **Corrección:** `role="status"` sólo en el texto «N conductores encontrados» / «No hay conductores…», no en la lista.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-APP-34 (APP-12) — «Acceso revocado» nunca se ve: revocar cierra la sesión web y el mecánico lee «sesión venció»
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · L
- **Dónde:** `/m/mantencion` tras revocar el dispositivo; `lib/services/mantencion/device-credentials.ts:330-340`, `components/mantencion/app/boot-screens.tsx:30-33`
- **Evidencia (leído en código):** revocar escribe `sessionsValidFrom`, lo que cierra la sesión web antes de que el teléfono reciba el 401 de la credencial; el mensaje que ve es el de sesión vencida.
- **Impacto concreto:** el mecánico no sabe que jefatura lo desconectó y vuelve a entrar sin hacer la pregunta correcta.
- **Corrección:** distinguir en el 401 «credencial revocada» de «sesión vencida» y mostrar `Revoked`.
- **Fuera de UI:** servidor — `device-credentials.ts` / respuesta de `/api/mantencion/sync/*`
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-34](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-34)

### UI-APP-35 — La tarjeta «Repuesto de bodega» de la app lleva una franja lateral de 4 px
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** `/m/mantencion`, hoja de la OT, móvil; `app/(mecanico)/mant-screens.css:154`, `components/mantencion/app/trabajo-jobs.tsx:98`
- **Evidencia (leído en código):** `.repstk { … border-left: 4px solid var(--gi); … background: #fff; }`; es el único caso que `impeccable detect` reportó en el árbol.
- **Impacto concreto:** acento lateral decorativo y un `#fff` suelto sobre una tarjeta que ya tiene borde.
- **Corrección:** quitar `border-left` (el estado ya va en la insignia) y `background: var(--bg)`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-35](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-35)

### UI-APP-38 — La hoja «Pedir repuestos» pide un «Cargo» sin decir a qué se carga, y el PC lo dice distinto («Cargo a»)
- **Severidad · Categoría · Tamaño:** Low · Poco intuitivo · S
- **Dónde:** `/m/mantencion` → «Pedir repuestos» (pedido sin OT), rol mecánico, móvil; `components/mantencion/app/parts-note-form.tsx:84-107` (`ChargeSelect`), contraste `components/mantencion/jefatura/notas-pedido/new-note-line-editor.tsx:76`
- **Evidencia (reproducido):**
  ```
  // parts-note-form.tsx:84  /** «Cargo (opcional)»: a qué centro de costo o equipo de la faena se imputa el repuesto. */
  <Label htmlFor={id} size="sm" hint="opcional">Cargo</Label>
  // new-note-line-editor.tsx:76 (PC)
  <Field label="Cargo a (opcional)" … helper="El equipo o el centro de costo al que se imputa.">
  ```
  Reproducido: campo «Cargo · opcional» con un `<select>` «Sin cargo / Centro de costo / Equipo de la faena: KA-140 · SGCP-84 · Camión, KA-141 … KCH-136»; el comentario del código dice a qué se imputa el repuesto, la pantalla no — captura `audit/mantencion-ui-2026-11-28/app/np1.png`
- **Impacto concreto:** un mecánico puede dejar «Sin cargo» o elegir el equipo equivocado sin saber que el gasto se imputa; en Mantención «cargo» no es una palabra de taller y el PC explica lo que el teléfono calla.
- **Corrección:** rotular «Cargo a» con `hint="opcional"` y la ayuda del PC, «El equipo o el centro de costo al que se imputa.», bajo el campo (una línea `.fnote`, no un párrafo largo). Pregunta cerrada: «¿La app usa «Cargo a» con la ayuda del PC (A) o «¿Para qué equipo es?» (B, sólo si se quitan los centros de costo del teléfono)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-38](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-38)

### UI-TRV-7 — Lógica y textos duplicados entre la app del mecánico y jefatura (validación de lectura, filas de «Revisar», formularios del registro, etiquetas de OT, ternarios de unidad) y una capa invertida: el servicio de exportación importa de `components/`
- **Severidad · Categoría · Tamaño:** Low · IA-slop · M
- **Dónde:** `/m/mantencion` y `/mantencion/ot/[id]` (registrar desde el PC), código; `components/mantencion/app/ot-entry-form.tsx:55-67` vs `components/mantencion/jefatura/ot/ot-entry-reading.ts:225-235` (`checkEntryReading`); `components/mantencion/app/step-fotos.tsx:16` y `record-step-fotos-revisar.tsx:38` (`NO_NEWS`), `step-revisar.tsx:26` y `record-step-fotos-revisar.tsx:142` (`names`), `step-revisar.tsx:94-101` y `record-step-fotos-revisar.tsx:206-212` (filas de Revisar), `trabajo-jobs.tsx:138-187` y `record-step-trabajo.tsx:49-117` (`JobCard`), `pauta-box.tsx:15` y `record-step-lectura.tsx:50-117` (`PautaPanel`), `step-pauta.tsx` y `record-step-trabajo.tsx:233-290` (`RecordStepPauta`); `components/mantencion/app/ot-lists.tsx:10-13` y `components/mantencion/jefatura/ot/ot-labels.ts:46-49,52-56` (`otKindText` = `workOrderTypeText`), `lib/mantencion/client/fleet-view.ts:123-125`, `components/mantencion/jefatura/notas-pedido/new-note-draft.ts:119`, `components/mantencion/jefatura/registros/records-table.tsx:97-106`, `components/mantencion/panel/looker/planning-tables.tsx:62,104`, `corrective-table.tsx:22`, `lib/services/mantencion/looker/planning-rules.ts:57`, `lib/services/mantencion/parts-notes/export.ts:15`
- **Evidencia (leído en código):**
  ```
  export const NO_NEWS = "Sin novedad"                         // step-fotos.tsx:16  y  record-step-fotos-revisar.tsx:38
  const names = (ids, list) => ids.map((id) => list.find((item) => item.id === id)?.name ?? id)   // step-revisar.tsx:26  y  :142
  ot-lists.tsx:10   export function otKindText(ot) { if (ot.repair && ot.maintenance) return "Reparación y mantención"; return ot.repair ? "Reparación" : "Mantención" }
  ot-labels.ts:46   export function workOrderTypeText(order) { …idéntico… }
  planning-tables.tsx:62  {unit === "km" ? "km" : "h"}     // `unit` ya es "km" | "h"
  ot-entry-form.tsx:59-67 (PWA): checkReading({ … }) por su cuenta;  ot-entry-reading.ts:225-235 (jefatura): checkEntryReading, «las mismas reglas que la app del mecánico»
  ```
  El registro desde el PC reutiliza `flowReducer`/`buildRecord`/`validateAll` (bien), pero `record-step-*` replica pantallas de `components/mantencion/app/step-*.tsx`; la PWA no usa `checkEntryReading`; el servicio de exportación (`parts-notes/export.ts`) importa rótulos de `components/mantencion/jefatura/...`.
- **Impacto concreto:** Cada ajuste de vocabulario, límite o regla visible hay que hacerlo en dos componentes; ya hay diferencias entre ambos (UI-APP-17, UI-APP-18, UI-APP-27) y la lectura de UI-APP-1 tuvo que corregirse en cuatro sitios. Una regla de lectura cambiada en un lado no llega al otro; cada texto repetido es un lugar más donde el rótulo puede derivar (UI-APP-9, UI-NP-13, UI-TRV-2 y UI-TRV-5 nacieron así). Sin defecto visible hoy.
- **Corrección:** Extraer a `lib/mantencion/client/` lo que no es JSX: `NO_NEWS`, `names`, `reviewRows(draft, catalog)` (filas de Revisar), `jobSummaryLine(job, workTypes)` y `STEP_TITLES`, de modo que ambos lados sólo dibujen (no unificar los componentes visuales: la PWA tiene su propia paleta); mover `checkEntryReading` a `lib/mantencion/readings.ts` y usarlo en la PWA; `otKindText` y `workOrderTypeText` a `lib/mantencion/` (uno solo); `equipmentLabel` de `fleet-view.ts` como única función «código · patente» fuera de `VehicleIdentity` (ver UI-TRV-2); reemplazar los ternarios por `unit` (`MantUnit` ya es el símbolo); mover los rótulos que importa el servicio de exportación a `lib/mantencion/`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-TRV-8 — El Historial y «Historial anterior» muestran lectura y horas hombre sin `tabular-nums` ni mono, a diferencia de Registros y del Panel
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/registros/historicos` (escritorio y tarjetas), rol jefatura; `components/mantencion/historial/history-table.tsx:71-73,111-113`, `app/(app)/mantencion/registros/historicos/forms-responses-view.tsx:150`, frente a `components/mantencion/jefatura/registros/records-table.tsx:231`
- **Evidencia (leído en código):**
  ```
  history-table.tsx:71  <TableCell className="whitespace-nowrap align-top">{row.detail.reading ?? DASH}</TableCell>
  history-table.tsx:73  …{row.laborHours === null ? DASH : formatHours(row.laborHours)}
  records-table.tsx:231 <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{formatReading(row.reading, row.unit)}</TableCell>
  ```
  Los otros 20 archivos de tabla de Mantención (de 24 con `<TableCell>`/`<td>`) usan `font-mono`, `TableCellNum` o `tabular-nums`.
- **Impacto concreto:** las columnas «Lectura» y «Horas hombre» no alinean los dígitos y la misma lectura se ve distinta en Registros (mono) y en el Historial (sans).
- **Corrección:** usar `TableCellNum` (alineada a la derecha, mono, `tabular-nums`) para «Lectura» y «Horas hombre» en `history-table.tsx` y `forms-responses-view.tsx`, y `font-mono tabular-nums` en las tarjetas móviles.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-8](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-8)

### UI-TRV-9 — Las insignias naranjas sueltas pierden el aro de 1,5 px que `MetaBadge` da a `signal`, y una nota se pinta con `Badge` en vez del wrapper del dominio
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/notas-pedido`, ficha de la nota, `/mantencion/equipos/[id]`, `/mantencion/registros`, `/mantencion/pautas/[id]`, rol jefatura; `components/states/state-badge.tsx:278,328`, `components/mantencion/jefatura/shared/record-badges.tsx:20`, `components/mantencion/jefatura/notas-pedido/parts-note-detail.tsx:181,183`, `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:42`, `components/mantencion/jefatura/notas-pedido/ot-parts-overview.tsx:88`, `components/mantencion/jefatura/equipos/equipment-parts-card.tsx:34-35`, `components/mantencion/jefatura/pautas/schedule-matrix-group.tsx:158`
- **Evidencia (leído en código):**
  ```
  state-badge.tsx:328  className={cn(meta.variant === "signal" && "border-[1.5px]", className)}   // aro en currentColor
  record-badges.tsx:20 <Badge variant="signal" size="sm">{REVIEW_LABEL.observado}</Badge>            // sin aro
  parts-notes-table.tsx:42 {flag && <Badge variant="signal" size="sm">{flag}</Badge>}                // «Urgente»/«Equipo detenido», sin aro
  ```
  `app/globals.css` no define `border-color` por defecto, así que el borde hereda `currentColor` (el `-ink`).
- **Impacto concreto:** en una misma fila, «En taller · 3 días» (con aro) y «Urgente» u «Observado» (sin aro) son el mismo naranja de «pendiente» con dos acabados; «Urgente» está escrito a mano en tres archivos.
- **Corrección:** mover el aro a `Badge variant="signal"` (una línea en `badge.tsx`, y quitar la clase duplicada de `StateBadge`/`MetaBadge`), o pasar los siete usos a `MetaBadge`. Otros módulos: `Badge variant="signal"` lo usan todos los módulos con «pendiente»; el aro les llegaría igual que a los que pasan por `StateBadge`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-9](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-9)

### UI-TRV-10 — «Exportar PDF» del Panel es un enlace de descarga armado a mano en vez de `ExportLink`
- **Severidad · Categoría · Tamaño:** Low · Error · S
- **Dónde:** `/mantencion/panel`, rol jefatura, escritorio; `components/mantencion/jefatura/panel/panel-export.tsx:56-71`, `components/ui/export-button.tsx:86-121`
- **Evidencia (leído en código):**
  ```
  <Button variant="secondary" size="sm" asChild>
    <a href={`/mantencion/informe/pdf?${params.toString()}`} download aria-label="Exportar PDF: …">
      <FilePdf className="mr-1 h-4 w-4 shrink-0" aria-hidden />Exportar PDF
  ```
  `ExportLink` ya acepta `label`, `ariaLabel`, `variant`, `size` y `download`; `app/(app)/AGENTS.md` A6: «No se arman enlaces de descarga a mano.»
- **Impacto concreto:** el botón puede divergir del «Exportar Excel» de al lado (ícono, margen, estado de foco) si alguien toca la primitiva.
- **Corrección:** `<ExportLink href={…} label="Exportar PDF" ariaLabel="Exportar PDF: informe del Panel de mantención de esta faena y período" />`; el ícono sigue siendo `EXPORT_ICON` (pregunta cerrada: «¿ícono genérico de exportar (A) o `FilePdf` (B)?»; con B se agrega la prop `icon` a `ExportLink`, que usan Prevención, Combustibles y Flota).
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-10](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-10)

### UI-TRV-11 — La unidad km/h se elige con cuatro controles distintos y las opciones están copiadas en cinco archivos
- **Severidad · Categoría · Tamaño:** Low · Mejora · S
- **Dónde:** `/mantencion/equipos/nuevo`, `/mantencion/equipos/incorporar`, `/mantencion/pautas` (nueva pauta), `/mantencion/panel`, rol jefatura; `components/mantencion/jefatura/equipos/equipment-form.tsx:129`, `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:34,228,277,371`, `components/mantencion/jefatura/pautas/new-schedule-dialog.tsx:49-58`, `components/mantencion/panel/looker/filter-bar.tsx:129-133`, `lib/mantencion/format.ts:24-26`
- **Evidencia (leído en código):**
  ```
  equipment-form.tsx:129  options={[{ value: "km", label: "Kilómetros" }, { value: "h", label: "Horas" }]}   (OptionSelect)
  new-schedule-dialog.tsx:53  <input type="radio" name="unit" … className="h-4 w-4 accent-[var(--color-primary)]" />  (radios a mano en <fieldset>)
  filter-bar.tsx:133  ([["km", "Por kilómetros"], ["h", "Por horas"]] as const) → SegmentedControl
  ```
- **Impacto concreto:** la misma decisión («¿en qué se mide este equipo?») es un desplegable en el alta, radios en la pauta y un conmutador en el Panel, con rótulos «Kilómetros», «Por kilómetros» y `unitName()`.
- **Corrección:** exportar `UNIT_OPTIONS` (y `unitLabel`) desde `lib/mantencion/format.ts` y que las cuatro pantallas lo lean; la pauta pasa a `SegmentedControl` o a `OptionSelect` dentro de `Field`.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-11](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-11)

### UI-TRV-18 — La página «Sin permisos suficientes» ofrece «Ver mis solicitudes» (una acción de Compras) y deja el filtro «Filtrar en esta página…» sobre una página sin contenido
- **Severidad · Categoría · Tamaño:** Low · IA-slop · S
- **Dónde:** cualquier ruta de Mantención sin permiso (usuario legal.rrhh; jefa_chome en `/mantencion/pautas`; supervisor en `/mantencion/repuestos`), escritorio; `app/(app)/forbidden/page.tsx:52-60` (rama sin `returnPath`), `components/layout/top-bar.tsx:67-112` (`OWN_SEARCH_PATTERNS` / `hidesShellSearch`)
- **Evidencia (reproducido):**
  ```
  // forbidden/page.tsx:54-58 (sin returnPath)
  <Button asChild><Link href="/dashboard">Volver al panel</Link></Button>
  <Button asChild variant="secondary"><Link href="/solicitudes">Ver mis solicitudes</Link></Button>
  // top-bar.tsx: hidesShellSearch() no incluye /forbidden
  ```
  Reproducido: h1 «Sin permisos suficientes»; botones «Volver al panel» y «Ver mis solicitudes» y, arriba, el cuadro «Filtrar en esta página…» sobre una página sin contenido — captura `audit/mantencion-ui-2026-11-28/sinpermiso/12-ot-solicitada-det.png`
- **Impacto concreto:** dos salidas que no llevan a ningún lado útil para quien intentaba entrar a Mantención; el filtro invita a escribir donde no hay nada.
- **Corrección:** dejar sólo «Volver al panel» en la rama sin `returnPath` (con `returnPath` la página ya ofrece «Volver a <sección>») y agregar `/^\/forbidden$/` a `OWN_SEARCH_PATTERNS` de `top-bar.tsx` con su comentario («la página de acceso denegado no tiene lista que la shell pueda filtrar»); mismo patrón que UI-REP-1 y UI-EQ-2. Alcance: la página y el buscador son de toda la plataforma (cualquier módulo que redirija a `/forbidden`), no sólo de Mantención.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-18](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-18)

## Informational

### UI-NAV-4 (NAV-9) — La lectura del ingreso a taller no cuenta como lectura del equipo: decisión de producto sin tomar
- **Severidad · Categoría · Tamaño:** Informational · Poco intuitivo · L
- **Dónde:** `/flota/[id]/mantencion` (estado), `lib/services/mantencion/fleet.ts` (`recentRecords`, sólo registros firmados)
- **Evidencia (leído en código):** `grep` de `entryOdometer`/`entryHourmeter` en `fleet.ts`, `records-create-context.ts` y `lib/mantencion/readings.ts` no devuelve nada: el ingreso se guarda en la OT y no entra al estado del equipo.
- **Impacto concreto:** la ficha dice «Última lectura 4.869 h (10-11)» y «faltan 231 h» mientras su línea de tiempo muestra el ingreso de la OT del 25-11 con 4.933 h.
- **Corrección:** ¿el ingreso a taller actualiza la última lectura del equipo (A) o la ficha dice «Lectura de ingreso a taller: 4.933 h (25-11)» aparte (B)?
- **Fuera de UI:** servidor — `fleet.ts` y `readings.ts` si se elige A
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-4](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NAV-4)

### UI-PAN-41 — El mapa de pestañas que circulaba está obsoleto; la compatibilidad `camiones|maquinas` vive en tres sitios y dos comentarios siguen diciendo «Camiones y Máquinas»
- **Severidad · Categoría · Tamaño:** Informational · Mejora · S
- **Dónde:** `app/(app)/mantencion/panel/page.tsx:30-41` y `:50-52`, `lib/services/mantencion/looker/filters.ts:52-85`, `looker-export-action.ts:32-34`, `lib/services/mantencion/looker/resolve.ts:309`, `components/mantencion/panel/looker/panel-tabs.tsx:8-13` y `:25-26`
- **Evidencia (leído en código):**
  ```
  // Vigente hoy: pestana = hoy (sin parámetro) | planificacion | correctivo | preventivo ; unidad = km (sin parámetro) | h
  // Rótulos: «Hoy», «Planificación», «Correctivo», «Preventivo»; unidad «Por kilómetros» / «Por horas» (SegmentedControl «Unidad de control»)
  // Legado: pestana=camiones|maquinas -> redirect a pestana=correctivo (+ unidad=h en maquinas); también aceptado por parse* y por la acción de exportar
  // resolve.ts:309 «Camiones y Máquinas reciben sólo los equipos y frecuencias de su unidad»
  ```
- **Impacto concreto:** «Por kilómetros» y «Por horas» ya no son pestañas sino la unidad dentro de cada pestaña; `camiones` y `maquinas` no son ids visibles en `pestana=` (se redirigen), pero cualquier guía o prueba escrita con el mapa viejo falla. La compatibilidad no tiene fecha de retiro.
- **Corrección:** actualizar el comentario de `resolve.ts:309` («Planificación, Correctivo y Preventivo reciben sólo…») y documentar en `qa/reports/mantencion-panel-reajuste-2026-11-27.md` la fecha en que se retira `LEGACY_LOOKER_TABS`. Pregunta cerrada: «¿Se retira la compatibilidad `camiones|maquinas` el 01-03-2027 (A) o se mantiene (B)?»
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-PAN-42 — `CrossFilterBars` y `RemainingBars` son una tercera forma de dibujar un ranking, distinta de `BarRankingChart` que fija la regla de los tableros
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** `components/mantencion/panel/looker/cross-filter-bars.tsx`, `remaining-bars.tsx`, `components/charts/bar-ranking-chart.tsx:1-30` y `:47-64`; `app/(app)/AGENTS.md` A1 («un ranking… se dibuja con `BarRankingChart` y no con `RankedList`/`ShareBar`»)
- **Evidencia (leído en código):**
  ```
  // BarRankingChart: recharts, un tono, href por barra con router.push
  // CrossFilterBars: barras CSS, aria-pressed y router.replace(scroll:false), colores --mant-*
  ```
- **Impacto concreto:** en «Hoy» un ranking se ve como recharts y en las otras pestañas como barras CSS de otro verde, con otra altura de fila (30 px contra 24 px) y otro tipo de rótulo; no hay forma de que una mejora de `BarRankingChart` llegue al Panel.
- **Corrección:** extender `BarRankingChart` con `selectedKey` y `onSelect` (`replace` + `scroll:false`) y usarlo en Correctivo y Preventivo; `RemainingBars` queda aparte porque es un `BulletBar`. Pregunta cerrada: «¿Se extiende `BarRankingChart` (A) o se declara `CrossFilterBars` como la primitiva de filtros cruzados en `DESIGN.md` (B)?» Primitiva compartida: `BarRankingChart` la usan además «Hoy» y los tableros de Combustible y Flota.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-42](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-42)

### UI-PAN-43 — El Excel de «Hoy» exporta las filas que manda el navegador; el de las otras tres pestañas las vuelve a consultar en el servidor
- **Severidad · Categoría · Tamaño:** Informational · Mejora · L
- **Dónde:** `app/(app)/mantencion/panel/actions.ts:37-62` y `:78-80`, `components/mantencion/jefatura/panel/panel-export.tsx:34-50`, `looker-export-action.ts:20-24`
- **Evidencia (leído en código):**
  ```
  // panel-export.tsx: tables: tables.map(({ title, headers, rows, permission, notes }) => …)   // rows viajan desde el navegador
  // looker-export-action.ts: «ninguna fila viaja desde el navegador»
  ```
- **Impacto concreto:** el libro «Panel de mantención» de «Hoy» lleva el título y la auditoría oficial pero su contenido es lo que el cliente diga; sólo la hoja «Trabajos» está certificada. Quien edite la petición puede entregar un Excel con otras cifras bajo el nombre del Panel.
- **Corrección:** reconstruir las hojas en el servidor con los mismos cargadores que la página, como `buildLookerExport`. Pregunta cerrada: «¿Se reconstruye el libro de «Hoy» en servidor (A) o se deja la copia de pantalla y el pie del libro dice «Copia de lo que muestra la pantalla» (B)?»
- **Fuera de UI:** servidor.
- **Mockup:** sin cambio visual

### UI-PAN-44 — Planificación dibuja dos listas de todos los equipos con barras más una tabla de los mismos equipos
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** `/mantencion/panel?pestana=planificacion`; `app/(app)/mantencion/panel/planificacion-tab.tsx:94-115`, `components/mantencion/panel/looker/remaining-bars.tsx:35-72`, `cross-filter-bars.tsx:68-69`; `app/(app)/AGENTS.md` A5 y la decisión «tableros: mayoría gráficos, nada de listas»
- **Evidencia (leído en código):**
  ```
  <RemainingBars rows={data.rows} …/>           // una fila por equipo, max-h-[32rem] con scroll propio
  <CrossFilterBars items={timing.items} … className="max-h-[32rem] overflow-y-auto pr-1" />   // sin `limit`
  <PlanningTable rows={data.rows} …/>           // los mismos equipos otra vez
  ```
- **Impacto concreto:** con 142 equipos son tres listas de ~142 filas, dos de ellas en cajas con scroll interno dentro de una pantalla que ya hace scroll; el ojo no distingue el top crítico.
- **Corrección:** limitar los dos gráficos a los 15 equipos más críticos con `limit` y un pie «15 de 142; ordena por magnitud» (ya soportado por `CrossFilterBars`), y dejar la tabla como detalle completo. Pregunta cerrada: «¿Los dos gráficos muestran los 15 más críticos (A) o todos los equipos (B)?»
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-44](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-PAN-44)

### UI-OT-33 — Los filtros «Pedida desde / Pedida hasta» son dos `DatePicker` sueltos; el Panel del mismo módulo usa `PeriodControl` en modo rango
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** /mantencion/ot, escritorio y móvil; `components/mantencion/jefatura/ot/ot-list-filters.tsx:199-206`, cotejo con `app/(app)/mantencion/panel/hoy-tab.tsx:199`, `app/AGENTS.md`/`app/(app)/AGENTS.md` A6 («Período … `PeriodControl`»)
- **Evidencia (leído en código):**
  ```tsx
  <DatePicker ariaLabel="Pedida desde" ... max={to || undefined} onChange={(iso) => setFilter("desde", iso)} />
  <DatePicker ariaLabel="Pedida hasta" ... min={from || undefined} onChange={(iso) => setFilter("hasta", iso)} />
  ```
- **Impacto concreto:** sin defecto funcional (cotas cruzadas, `router.replace` con `scroll:false`, un chip por extremo). Contradicción entre la regla A6 (período con `PeriodControl`) y el uso de primitivas de fecha sueltas que el encargo también admite; decide producto.
- **Corrección:** pregunta cerrada «¿Un `PeriodControl mode="range"` con un solo chip «Pedida entre … y …», o se mantienen los dos `DatePicker`?».
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-OT-33](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-OT-33)

### UI-OT-36 — Llevar una OT de solicitada a cerrada exige 24 clics y dos personas, y la jefatura debe correr el asistente de cuatro pasos del mecánico
- **Severidad · Categoría · Tamaño:** Informational · Mejora · L
- **Dónde:** `/mantencion/ot/[id]`, roles jefe_mantencion y admin_contrato, escritorio; `components/mantencion/jefatura/ot/record/*` (el mismo asistente de la PWA), `components/mantencion/jefatura/ot/ot-action-dialogs.tsx`
- **Evidencia (reproducido):** Reproducido (`t2*.mjs`) sobre OT-BIO-0006: Asignar 3 clics (más elegir mecánico en un `<select>`), Registrar ingreso 4 (+ odómetro + fecha en calendario), Registrar trabajo 11 (asistente de 4 pasos: lectura, trabajo, fotos, revisar), Registrar salida 2, Recibir equipo 2, Dar conformidad 2 con otro usuario (admin de contrato): 24 clics. «Registrar salida» no se habilita hasta que existe un registro firmado enlazado, por lo que el diálogo explica la exigencia con la frase permanente «Exige todos los ítems marcados y al menos un registro de mantención vigente enlazado a la orden» — captura `audit/mantencion-ui-2026-11-28/tareas/T2-dlg-Registrar-salida.png`
- **Impacto concreto:** cuando el mecánico no usa la app (caso real: nadie la usa aún), la jefatura recorre los pasos del mecánico para destrabar la OT; no hay un atajo «Cerrar en taller» con los mismos datos. Se relaciona con UI-OT-24 (la salida no anticipa lo que exige).
- **Corrección:** decisión de producto, sin cambio inmediato. Pregunta cerrada: «¿Se agrega un diálogo único «Registrar trabajo y salida» en jefatura (lectura + trabajo + foto en una hoja), o se mantiene el asistente igual al de la PWA?»
- **Fuera de UI:** servidor (sólo si se agrega el diálogo único): una acción que registre trabajo y salida en una transacción, con `recordAudit`.
- **Mockup:** sin cambio visual

### UI-NP-30 — `NoteReasonDialog` es un segundo diálogo de motivo y fija 5 caracteres donde el repo fija 10
- **Severidad · Categoría · Tamaño:** Informational · Mejora · L
- **Dónde:** acciones con motivo de la nota (anular, rechazar, en espera, reabrir, liberar, conciliar), rol jefatura, pantalla todas; `components/mantencion/jefatura/notas-pedido/note-reason-dialog.tsx:11,39,68`, `parts-notes-format.ts:17-19`, `lib/services/mantencion/parts-notes/transitions.ts:40-45` (motivo ≥ 5), `lib/validation/reason-thresholds.ts:23-26`, `components/ui/confirm-dialog.tsx:20-35`
- **Evidencia (leído en código):**
  ```
  NOTE_REASON_MIN = 5                         // ADR 0001 D23: «sí (≥5 letras)»
  REASON_MIN_LENGTH = 10                      // «Aquí hay un número»: un solo umbral para actos irreversibles
  ConfirmDialog ya acepta reasonLabel/error/variant/loading
  ```
- **Impacto concreto:** «Anular nota» y «Liberar» (irreversibles) aceptan un motivo de cinco letras («sí es»), mientras Entregas, Guías y Faenas exigen diez; y hay dos diálogos de motivo mantenidos por separado (labels/ayuda distintos). Es una contradicción entre el ADR y la regla de la plataforma, no un defecto de la pantalla.
- **Corrección:** decidir el umbral. Pregunta cerrada: ¿las acciones de la nota pasan al umbral único de 10 (A) o el ADR queda como excepción documentada de 5 para NP (B)? En A, `NOTE_REASON_MIN = REASON_MIN_LENGTH` y migrar a `ConfirmDialog` con `reasonLabel` si se le suma `extra`.
- **Fuera de UI:** servidor — `requireReason` en `parts-notes/context.ts`, `releaseAllocationTx` y `conciliatePart` fijan 5.
- **Mockup:** sin cambio visual

### UI-NP-31 — «Descontar ahora» (conciliar) descuenta stock sin confirmar ni decir que no se deshace
- **Severidad · Categoría · Tamaño:** Informational · Poco intuitivo · S
- **Dónde:** `/mantencion/notas-pedido?estado=por_conciliar`, rol `mant:np:manage`, pantalla todas; `components/mantencion/jefatura/notas-pedido/conciliation-list.tsx:50-74`, `app/(app)/mantencion/notas-pedido/actions.ts:245-261`
- **Evidencia (leído en código):**
  ```
  // «Descontar ahora» (rutina: no pide confirmación; el servidor aplica el egreso o dice por qué no)
  <Button … loading={op.pending} onClick={apply}>Descontar ahora</Button>
  ```
- **Impacto concreto:** un clic escribe un egreso de kárdex (`egreso_mantencion`) sobre el stock de la faena; en esa fila no se dice cuánto stock queda tras el descuento ni que no se deshace desde esta pantalla. La regla de «sin confirmaciones rutinarias» del usuario apunta a otras acciones; esta cambia inventario real.
- **Corrección:** pregunta cerrada: ¿se mantiene el clic directo y sólo se agrega la consecuencia en el botón («Descontar 3 de 12 libres»; `title`: «Baja el stock de la faena; se corrige con un ajuste») (A), o se agrega un `ConfirmDialog` sólo cuando lo libre ahora no alcanza la cantidad (B)? Recomendación: A (el usuario pidió no poner confirmaciones en acciones rutinarias; sólo en lo destructivo).
- **Fuera de UI:** ninguno.
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-NP-31](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-NP-31)

### UI-NP-32 — Código repetido en la bandeja: detección de «otra persona resolvió» por texto en cuatro sitios, `DONE` y estados escritos dos veces
- **Severidad · Categoría · Tamaño:** Informational · IA-slop · L
- **Dónde:** `components/mantencion/jefatura/notas-pedido/note-reason-dialog.tsx:53`, `note-line-actions.tsx:63,155`, `conciliation-list.tsx:65`, `bulk-lines-bar.tsx:34-38` y `app/(app)/mantencion/notas-pedido/bulk-actions.ts:43-50`, `lib/services/mantencion/parts-notes/transitions.ts:86-96` vs `parts-notes-format.ts:210-220`
- **Evidencia (leído en código):**
  ```
  if (/otra persona|otra sesi[oó]n|ya no/i.test(result.message ?? "")) router.refresh()     // ×4, con variantes distintas
  const DONE = { comprar: ["enviada a compra", …], bodega: […], rechazar: […] }              // en el cliente y en la acción
  const STATUS_LABEL = { enviada: "enviada", … }                                              // 3.ª copia de los nombres de estado
  ```
- **Impacto concreto:** refrescar la página depende de que el texto del servidor siga conteniendo «otra persona» o «ya no»: cambiar un mensaje deja datos viejos en pantalla sin que nada falle; y los participios y nombres de estado se pueden desalinear (ya hay dos listas de rótulos de acción comprobadas por una prueba).
- **Corrección:** que las acciones devuelvan `stale: true` (o `code: "STALE"`) en esos casos y el cliente refresque por esa bandera; exportar `DONE` y `lineWord` desde `bulk-lines.ts`; derivar `STATUS_LABEL` de `NOTE_STATUS_TEXT` en minúscula.
- **Fuera de UI:** servidor — `NoteActionState` y `BulkLinesActionState` agregan la bandera.
- **Mockup:** sin cambio visual

### UI-REG-23 — Dos patrones de «Más filtros» dentro del mismo módulo
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** `components/mantencion/jefatura/registros/records-filters.tsx:73-95` (hoja de `FilterToolbar`) frente a `components/mantencion/historial/history-filters.tsx:94-103` (`<details>` propio)
- **Evidencia (leído en código):** Registros usa `overflowFilters` con contador en el botón; el Historial arma su propio `<details>` con `summary` de borde y sin ícono. Ambos cumplen A2 («`<details>`/Collapsible o `Sheet` con contador»).
- **Impacto concreto:** el mismo gesto se ve distinto entre dos pantallas contiguas; no hay regla que diga cuál usar.
- **Corrección:** ¿A o B? (A) usar `overflowFilters` también en el Historial; (B) declarar en `app/(app)/AGENTS.md` que ambos son válidos y cuándo usar cada uno.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-REG-23](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-REG-23)

### UI-HIS-14 — Un componente del Historial importa gráficos desde una ruta de `app/`
- **Severidad · Categoría · Tamaño:** Informational · IA-slop · S
- **Dónde:** `components/mantencion/historial/history-summary.tsx:6`
- **Evidencia (leído en código):** `import { WorkTypeChart } from "@/app/(app)/mantencion/panel/indicators-charts-lazy"`
- **Impacto concreto:** `components/` depende de una carpeta de página; mover o renombrar el Panel rompe el Historial.
- **Corrección:** mover `WorkTypeChart` a `components/mantencion/panel/` o `components/charts/`.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

### UI-EQ-13 — `fleet-incorporation-panel.tsx` (408 líneas) duplica la fila entera para móvil y escritorio y mantiene ~700 controles pesados en el DOM
- **Severidad · Categoría · Tamaño:** Informational · IA-slop · M
- **Dónde:** /mantencion/equipos/incorporar, `mant:equipment:manage`; `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:243-304,305-404`, `components/mantencion/jefatura/equipos/equipment-form.tsx:20,129`, `components/mantencion/jefatura/equipos/equipment-plan-fields.tsx:11`, `components/mantencion/jefatura/equipos/equipment-prior-preventive-fields.tsx:19`
- **Evidencia (leído en código):**
  ```
  <ul ... className="grid gap-3 md:hidden"> {visible.map(... <Combobox/> <OptionSelect/> <OptionSelect/> <Input/> <DatePicker/> )} </ul>
  <TableRoot ... className="hidden md:block"> {visible.map(... mismos cinco controles ...)} </TableRoot>
  // const SELECT = "h-11 w-full sm:h-9"  repetido en tres archivos; [{km,Kilómetros},{h,Horas}] repetido en dos
  ```
- **Impacto concreto:** ambas vistas viven en el DOM (se ocultan con CSS): con 140 vehículos son ~1.400 controles y ids con sufijo `-m` para no repetirse. Cambiar un campo exige tocarlo en dos lugares y ya hay desvíos (placeholder «Lectura» vs «Opcional»). Es el único archivo del alcance sobre 300 líneas.
- **Corrección:** extraer `IncorporationRowFields` (marca, unidad, pauta, lectura, fecha) usado por tarjeta y fila, renderizar sólo una vista con `useMediaQuery`/`matchMedia` o paginar de a 25, y mover `UNIT_OPTIONS` y `SELECT` a `equipment-form-types.ts`.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-FIC-13 — Comentarios desactualizados que contradicen el código
- **Severidad · Categoría · Tamaño:** Informational · IA-slop · S
- **Dónde:** `components/mantencion/jefatura/ot/new-ot-sheet.tsx:47`, `components/layout/top-bar.tsx:80-82`
- **Evidencia (leído en código):**
  ```
  // new-ot-sheet.tsx:47  «Sin esta prop (la ficha del equipo) el campo se ofrece como opcional.»   // la ficha SÍ la pasa: page.tsx:140 actionTypeRequired: settings.mantencionActionTypeRequired === 1
  // top-bar.tsx:80-81   «Mantención: «Importar» es una carga de archivo y la ficha de un equipo no tiene lista…»   // el patrón también oculta «incorporar» (UI-EQ-2)
  ```
- **Impacto concreto:** el primero invita a quitar el prop pensando que la ficha no lo usa; el segundo es la causa de UI-EQ-2.
- **Corrección:** reescribir los dos comentarios (o borrarlos) junto con UI-EQ-2.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-REP-3 — `spare-part-detail-sections.tsx` pasa de 450 líneas con cuatro bloques casi iguales
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** `/mantencion/repuestos/[id]`, desarrollo; `components/mantencion/repuestos/spare-part-detail-sections.tsx:1-450`
- **Evidencia (leído en código):**
  ```
  SupplierPricesSection, PriceHistorySection, PurchasedForSection, RecentLinesSection → cada uno: <Section> + EmptyCard + <Responsive cards table> (≈70 líneas)
  ```
- **Impacto concreto:** supera el objetivo de 300 líneas (el techo es 500) y cada cambio de la ficha obliga a editar dos renderizados (tarjetas y tabla) por bloque.
- **Corrección:** partir en un archivo por sección (`supplier-prices-section.tsx`, `price-history-section.tsx`, …) y extraer el par tarjeta/tabla a un componente `ResponsiveRows` con columnas declaradas, que además resuelve UI-TRV-2 en un solo lugar.
- **Fuera de UI:** ninguno.
- **Mockup:** sin cambio visual

### UI-APP-36 — No se avisa si el teléfono no concedió almacenamiento persistente
- **Severidad · Categoría · Tamaño:** Informational · Faltante · S
- **Dónde:** `/m/mantencion`, rol Mecánico, pantalla móvil. `components/mantencion/app/use-mant-runtime.ts:64`, `lib/mantencion/client/pwa.ts:57-65`
- **Evidencia (leído en código):**
  ```
  void registerMantServiceWorker().then(() => { void requestPersistentStorage(); void registerBackgroundSync() })   // el booleano se descarta
  ```
  `ESPECIFICACION.md:§9` pide «`navigator.storage.persist()`» para que el sistema no vacíe las fotos.
- **Impacto concreto:** Si el navegador deniega la persistencia (típico de Safari en iPhone sin instalar la app, o poco espacio), registros y fotos sin enviar quedan expuestos a que el sistema los borre, y nadie lo sabe: ni el mecánico ni TI.
- **Corrección:** Guardar el resultado en `meta` y, si es `false`, mostrar bajo «Con señal» la línea «Instala la app para que tus registros no se borren» (reusar `InstallPrompt`) e incluirlo en el heartbeat a TI.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-APP-36](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-APP-36)

### UI-TRV-12 — La app del mecánico usa peso 700 en unas 30 declaraciones y texto de 11–13 px, sin excepción declarada, contra la regla de 400–600 y el «texto 15–17 px» de su propia cabecera
- **Severidad · Categoría · Tamaño:** Informational · Mejora · M
- **Dónde:** `/m/mantencion`, rol mecánico, móvil; `app/(mecanico)/mant-app.css:1-4,64,77,83,89,94,113,126,134,135,152`, `app/(mecanico)/mant-screens.css:6,19,27,39,49,68,72,79,84,86,103,115,128,146,147,153`, `components/mantencion/app/app-login.tsx:67,77`, `components/mantencion/app/trabajo-jobs.tsx:79`, `components/mantencion/app/ot-lists.tsx:37-38`, `DESIGN.md:226-233`, `app/(app)/AGENTS.md` (A6)
- **Evidencia (leído en código):**
  ```
  mant-app.css:3   * … texto 15–17 px, sin degradados ni sombras pesadas.
  mant-app.css:135 .dtag { … font-size: 13px; font-weight: 700; }      mant-app.css:92 .cap { font: 500 12px/1.3 var(--fm) }
  mant-screens.css:39 .eqrow .f { font: 500 11px/1 var(--fm) }          (faena en el selector de equipos)
  // DESIGN.md:231  «Lo que sí rige ahí es la tipografía de la plataforma: caja de oración…»  // A6: «pesos 400–600»
  ```
  `local/ui-type-scale` exime la app (`eslint.config.mjs:362-374`), así que nada vigila peso ni piso. Los títulos de sección de la portada (`.cap`, 12 px mono) son `div`, no encabezados.
- **Impacto concreto:** la regla del repo y la excepción escrita se contradicen (DESIGN.md dice que rige la tipografía de la plataforma y la app usa 700 en botones, etiquetas y mensajes de error); los estados de OT (`.dtag`) y los títulos de sección, que son lo que el mecánico lee al sol, son lo más pequeño de la pantalla.
- **Corrección:** pregunta cerrada: «¿se declara en DESIGN.md que la app admite 700 y piso de 13 px (A) o se baja a 600 y se sube `.dtag`, `.pill` y `.cap` a 14–15 px (B)?» Con A, agregar la excepción en DESIGN.md § Grupos de layout; con B, un `sed` de `700` → `600` en las dos hojas y subir las tres clases.
- **Fuera de UI:** ninguno
- **Mockup:** [MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-12](../mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html#UI-TRV-12)

### UI-TRV-13 — Las guardas de UI no cubren la paleta del Panel ni la de la app, los modales por pasos, el paralelismo teléfono/jefatura ni las fichas dinámicas de Mantención
- **Severidad · Categoría · Tamaño:** Informational · Faltante · M
- **Dónde:** `components/__tests__/design-tokens-contrast.test.ts:22-28`, `components/__tests__/chart-guard.test.ts` (reglas 1-4, `INVENTORY_DIR`), `components/__tests__/ui-primitives-no-literal-colors.test.ts:17-40`, `components/__tests__/modal-alto-estable.test.ts:13-14`, `components/__tests__/mantencion-jefatura-ui.test.tsx`, `eslint.config.mjs:355-374`, `e2e/accessibility-targets.ts:73-87`, `e2e/accessibility-targets.test.ts:205-212`
- **Evidencia (leído en código):**
  ```
  design-tokens-contrast.test.ts:22  const re = new RegExp(`--${name}:\\s*oklch\\(…`)   // un token en hex lanza «no encontrado»
  chart-guard.test.ts               archivos que importan `recharts` + `components/charts/`   // no `components/mantencion/panel/looker/*`
  ui-primitives-no-literal-colors   LITERAL_COLOR_RE = text|bg|border…-(slate|gray|…)-NNN      // no hex ni `oklch()`
  accessibility-targets.ts          ROUTE_URL_OVERRIDES sólo trae `/flota/[id]/mantencion` de Mantención
  ```
  Huecos concretos: (1) `.mant` (`mant-app.css:7-23`), `--mant-*` y las hojas de impresión no tienen test de contraste; (2) `CrossFilterBars`, `ComplianceBar` y `RemainingBars` son barras CSS fuera de `chart-guard` (UI-PAN-17); (3) un `style={{ background: "#fff3c4" }}` o un hex en `components/mantencion/jefatura/**` pasa lint y tests (`ot-lists.tsx:20-24` y `my-notes-sheet.tsx:21-24` lo demuestran); (4) `modal-alto-estable` sólo escanea `components` y `app/(app)`, no cubre asistentes por pasos (lo dice su cabecera; `ot-record-sheet.tsx` pasa `stableHeight` sin que nada lo exija) y la app usa `.sheet-stable` a mano (`mant-app.css:171`); (5) ninguna prueba compara `TAG_STYLE`/`STATE_TEXT` de la app con `OT_STATUS_TONES`/`NOTE_STATUS_TONE` (UI-APP-9, UI-NP-13); (6) el humo de jsdom de jefatura cubre pautas y equipos, no OT, Registros, notas ni Historial; (7) axe no visita `/mantencion/ot/[id]`, `registros/[id]`, `registros/historicos/[id]`, `notas-pedido/[id]`, `pautas/[id]`, `repuestos/[id]` ni los tres impresos (quedan como «deuda declarada» que no falla) y no puede recorrer las pantallas de `/m/mantencion`, que dependen de IndexedDB; (8) nada compara cada `loading.tsx` con el `PageContainer` de su página (UI-TRV-3).
- **Impacto concreto:** los defectos de UI-APP-9, UI-NP-13, UI-PAN-17, UI-APP-10 y UI-TRV-3 entraron sin que ninguna puerta los frenara y volverán a entrar.
- **Corrección:** (a) un test que lea los hex de `.mant`/`.mant-looker` y exija los pares de la ficha de contraste; (b) ampliar `chart-guard` a `components/mantencion/panel/looker/`; (c) una regla `no-restricted-syntax` o test que rechace hex y `oklch(` en `components/mantencion/jefatura/**` y `style=` con hex en `components/mantencion/app/**`; (d) un test de paridad `Object.keys` de `TAG_STYLE`/`STATE_TEXT` contra los mapas compartidos; (e) overrides de axe con fixtures E2E para las seis fichas; (f) un test que, para cada `loading.tsx`, verifique que importa `PageContainer` si su `page.tsx` lo hace.
- **Fuera de UI:** ninguno
- **Mockup:** sin cambio visual

## Estado de la implementación (fase 4, 2026-11-30)

Rama `ui/mantencion-2026-11-29` sobre main 52442405c, sin push ni merge. De 269 hallazgos: 249 hechos, 17 parciales y 3 diferidos. Los parciales dicen qué falta. Commit = el que lo implementa (algunos hallazgos se reparten entre varios paquetes).

| Hallazgo | Estado | Commit | Nota |
|---|---|---|---|
| UI-EQ-1 | Hecho | d31cf4200, 911833fb1 |  |
| UI-PAN-1 | Hecho | cc6457785 |  |
| UI-OT-10 | Hecho | d481f65f1, a23433ef9 |  |
| UI-NP-1 | Hecho | db375dc0f |  |
| UI-NP-2 | Hecho | dabcac3de |  |
| UI-FIC-1 | Hecho (sólo texto y confirmación) | d45e404bf | Según la respuesta del usuario. |
| UI-APP-1 | Hecho | 3069ab1a7 |  |
| UI-APP-2 | Hecho | 1c207e8e7 |  |
| UI-APP-3 | Hecho | 38ce700a1 |  |
| UI-APP-10 | Hecho | bd460a3e4 |  |
| UI-APP-37 | Hecho | bd460a3e4 |  |
| UI-TRV-14 | Hecho | d481f65f1 |  |
| UI-PAN-2 | Hecho | cc6457785 |  |
| UI-PAN-3 | Hecho | 828e1b601, cc6457785 |  |
| UI-PAN-4 | Hecho | cc6457785 |  |
| UI-PAN-5 | Hecho | 828e1b601, cc6457785 |  |
| UI-PAN-6 | Diferido | — | Plan aparte `PLAN_HITOS_PREVENTIVA_2026-11-29.md`, sin implementar. |
| UI-PAN-7 | Hecho | 8720ba891, 828e1b601, cc6457785 |  |
| UI-PAN-8 | Hecho | 8720ba891, 6f0961acd, 828e1b601 |  |
| UI-PAN-9 | Parcial | 828e1b601, cc6457785 | Cifras de Hoy enlazadas; las de Correctivo y Preventivo todavía no. |
| UI-PAN-10 | Hecho | a808811f4 |  |
| UI-PAN-11 | Hecho | cc6457785 |  |
| UI-PAN-12 | Hecho | a808811f4 |  |
| UI-PAN-13 | Hecho | a808811f4 |  |
| UI-PAN-14 | Hecho | cc6457785 |  |
| UI-PAN-15 | Hecho | cc6457785 |  |
| UI-PAN-16 | Hecho | cc6457785 |  |
| UI-PAN-17 | Hecho | bd460a3e4, cc6457785 |  |
| UI-PAN-18 | Hecho | cc6457785 |  |
| UI-PAN-19 | Hecho | 8720ba891, 828e1b601 |  |
| UI-PAN-20 | Hecho | 828e1b601, cc6457785, 583cea66c |  |
| UI-PAN-21 | Hecho | 8720ba891, 828e1b601 |  |
| UI-OT-1 | Hecho | a23433ef9 |  |
| UI-OT-2 | Parcial | a23433ef9 | Aviso de conflicto con texto; sin el botón «Cerrar y ver los cambios». |
| UI-OT-3 | Hecho | a23433ef9 |  |
| UI-OT-4 | Hecho | a23433ef9 |  |
| UI-OT-5 | Hecho | a23433ef9 |  |
| UI-OT-6 | Hecho | a23433ef9 |  |
| UI-OT-7 | Hecho | 3069ab1a7, 52d65be0d, a23433ef9 |  |
| UI-OT-8 | Hecho | 1c207e8e7, a23433ef9 |  |
| UI-OT-9 | Hecho | 1c207e8e7 |  |
| UI-OT-11 | Hecho | 3069ab1a7, 426f0a773, 828e1b601, a23433ef9 |  |
| UI-OT-12 | Hecho | a23433ef9 |  |
| UI-OT-13 | Parcial | a23433ef9 | Columnas por pestaña y «Tipo de acción»; sin filtro por tipo. |
| UI-OT-18 | Hecho | a23433ef9 |  |
| UI-NP-3 | Hecho | db375dc0f |  |
| UI-NP-4 | Hecho | db375dc0f |  |
| UI-NP-5 | Hecho | db375dc0f |  |
| UI-NP-6 | Hecho | db375dc0f |  |
| UI-NP-7 | Parcial | db375dc0f | (1) hecho; (2) no: se conservan las salidas por línea porque la cabecera no ofrece reservar ni enviar a compra. |
| UI-NP-8 | Hecho | 828e1b601, db375dc0f |  |
| UI-NP-9 | Parcial | 1c207e8e7, db375dc0f | Unidad en ficha, OT, reservas, conciliación y chips; no en los consumos de la OT (el contrato no la trae). |
| UI-NP-10 | Hecho | dabcac3de |  |
| UI-NP-11 | Hecho | a23433ef9, db375dc0f |  |
| UI-NP-12 | Hecho | db375dc0f |  |
| UI-NP-13 | Hecho | dabcac3de |  |
| UI-NP-14 | Hecho | db375dc0f |  |
| UI-NP-15 | Hecho | a23433ef9, db375dc0f |  |
| UI-NP-35 | Hecho | db375dc0f |  |
| UI-REG-1 | Hecho | 52d65be0d |  |
| UI-REG-2 | Hecho | 52d65be0d |  |
| UI-REG-3 | Hecho | 52d65be0d |  |
| UI-REG-4 | Hecho | 52d65be0d |  |
| UI-REG-5 | Hecho | 52d65be0d |  |
| UI-REG-6 | Hecho | 3069ab1a7, 52d65be0d |  |
| UI-REG-7 | Hecho | 52d65be0d |  |
| UI-REG-8 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-REG-24 | Hecho | 52d65be0d |  |
| UI-HIS-1 | Hecho | 8720ba891, 426f0a773, d45e404bf |  |
| UI-HIS-2 | Hecho | 426f0a773 |  |
| UI-HIS-3 | Hecho | 426f0a773 |  |
| UI-HIS-4 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-HIS-5 | Hecho | 426f0a773 |  |
| UI-HIS-6 | Hecho | 426f0a773 |  |
| UI-HIS-15 | Hecho | 426f0a773 |  |
| UI-EQ-2 | Hecho | ef4198d32 |  |
| UI-EQ-3 | Hecho | d45e404bf |  |
| UI-EQ-4 | Hecho | d45e404bf |  |
| UI-EQ-5 | Hecho | d45e404bf |  |
| UI-EQ-6 | Parcial | d45e404bf | Columna «Se medirá en»; sin aviso de lectura no razonable (falta un umbral de negocio). |
| UI-EQ-14 | Hecho | d45e404bf |  |
| UI-FIC-2 | Hecho | d45e404bf |  |
| UI-FIC-3 | Hecho | d45e404bf |  |
| UI-FIC-4 | Hecho | 3069ab1a7, d45e404bf, a23433ef9 |  |
| UI-FIC-5 | Hecho | d45e404bf |  |
| UI-FIC-6 | Parcial | d45e404bf | (a) y (b) hechos; (c) no. |
| UI-FIC-7 | Hecho | d45e404bf |  |
| UI-FIC-14 | Hecho | d45e404bf |  |
| UI-PAU-1 | Hecho | c25b558d7 |  |
| UI-PAU-2 | Hecho | eec4bcb16 |  |
| UI-PAU-3 | Hecho | c25b558d7 |  |
| UI-REP-1 | Hecho | ef4198d32 |  |
| UI-IMP-1 | Hecho | ef111d7e7, 52d65be0d, 828e1b601, a23433ef9 |  |
| UI-APP-4 | Hecho | 1c207e8e7 |  |
| UI-APP-5 | Hecho | 1c207e8e7 |  |
| UI-APP-6 | Hecho | 1c207e8e7 |  |
| UI-APP-7 | Hecho | 1c207e8e7 |  |
| UI-APP-8 | Hecho | 1c207e8e7 |  |
| UI-APP-9 | Hecho | bd460a3e4 |  |
| UI-APP-11 | Hecho | 52d65be0d, 1c207e8e7 |  |
| UI-APP-12 | Hecho | 1c207e8e7 |  |
| UI-APP-13 | Parcial | 1c207e8e7 | Taller, OT y notas usan la hora del servidor; observaciones sigue con el reloj del teléfono (la ruta no devuelve hora). |
| UI-TRV-1 | Hecho | 3069ab1a7 |  |
| UI-TRV-2 | Hecho | 8720ba891, c25b558d7, 52d65be0d, 426f0a773, 828e1b601, d45e404bf, 1c207e8e7, cc6457785, a23433ef9, db375dc0f |  |
| UI-TRV-3 | Hecho | ef4198d32 |  |
| UI-TRV-4 | Hecho | ef4198d32, f336ff00a |  |
| UI-TRV-5 | Hecho | cc6457785 |  |
| UI-TRV-6 | Hecho | df97d0f74, 876588ab5, fa477d55a, 2436430d2, fa9a59f53 |  |
| UI-TRV-15 | Hecho | d481f65f1 |  |
| UI-TRV-16 | Hecho | ef4198d32, a23433ef9 |  |
| UI-TRV-17 | Hecho | d481f65f1, 52d65be0d, d45e404bf, a23433ef9, db375dc0f |  |
| UI-NAV-1 | Hecho | ef4198d32, ad4e2d33d |  |
| UI-NAV-2 | Hecho | ef4198d32 |  |
| UI-NAV-3 | Hecho | ef4198d32 |  |
| UI-PAN-22 | Parcial | cc6457785 | Correctivo y Preventivo fallan por bloque; Planificación tiene un solo cargador. |
| UI-PAN-23 | Hecho | cc6457785 |  |
| UI-PAN-24 | Hecho | cc6457785 |  |
| UI-PAN-25 | Hecho | cc6457785 |  |
| UI-PAN-26 | Hecho | 828e1b601 |  |
| UI-PAN-27 | Hecho | 828e1b601 |  |
| UI-PAN-28 | Hecho | cc6457785 |  |
| UI-PAN-29 | Hecho | cc6457785 |  |
| UI-PAN-30 | Hecho | cc6457785 |  |
| UI-PAN-31 | Hecho | cc6457785 |  |
| UI-PAN-32 | Hecho | cc6457785 |  |
| UI-PAN-33 | Hecho | 828e1b601 |  |
| UI-PAN-34 | Hecho | 828e1b601 |  |
| UI-PAN-35 | Hecho | a808811f4 |  |
| UI-PAN-36 | Hecho | 828e1b601 |  |
| UI-PAN-37 | Hecho | 828e1b601 |  |
| UI-PAN-38 | Hecho | 828e1b601 |  |
| UI-PAN-39 | Hecho | 828e1b601 |  |
| UI-PAN-40 | Hecho | cc6457785 |  |
| UI-PAN-45 | Hecho | 828e1b601 |  |
| UI-OT-14 | Hecho | 1c207e8e7, a23433ef9 |  |
| UI-OT-15 | Hecho | a23433ef9 |  |
| UI-OT-16 | Hecho | a23433ef9 |  |
| UI-OT-17 | Hecho | a23433ef9 |  |
| UI-OT-19 | Hecho | a23433ef9 |  |
| UI-OT-20 | Hecho | a23433ef9 |  |
| UI-OT-21 | Hecho | a23433ef9 |  |
| UI-OT-22 | Hecho | a23433ef9 |  |
| UI-OT-23 | Hecho | 1c207e8e7, a23433ef9 |  |
| UI-OT-24 | Hecho | a23433ef9 |  |
| UI-OT-25 | Hecho | 1c207e8e7 |  |
| UI-OT-26 | Hecho | 3069ab1a7, a23433ef9, 2436430d2 |  |
| UI-OT-27 | Hecho | a23433ef9 |  |
| UI-OT-28 | Hecho | a23433ef9 |  |
| UI-OT-29 | Hecho | a23433ef9 |  |
| UI-OT-30 | Hecho | a23433ef9 |  |
| UI-OT-31 | Hecho | a23433ef9 |  |
| UI-OT-32 | Hecho | a23433ef9 |  |
| UI-OT-34 | Hecho | a23433ef9 |  |
| UI-OT-35 | Parcial | a23433ef9 | El folio es el enlace de la tarjeta; la tarjeta completa no es tocable. |
| UI-NP-16 | Hecho | db375dc0f |  |
| UI-NP-17 | Hecho | db375dc0f |  |
| UI-NP-18 | Hecho | db375dc0f |  |
| UI-NP-19 | Parcial | db375dc0f | Interruptor de líneas a 44 px; la casilla no (primitivo `Checkbox`). |
| UI-NP-20 | Hecho | db375dc0f |  |
| UI-NP-21 | Hecho | db375dc0f |  |
| UI-NP-22 | Hecho | db375dc0f |  |
| UI-NP-23 | Hecho | db375dc0f |  |
| UI-NP-24 | Hecho | db375dc0f |  |
| UI-NP-25 | Hecho | 1c207e8e7, db375dc0f |  |
| UI-NP-26 | Hecho | dabcac3de, 1c207e8e7, db375dc0f |  |
| UI-NP-27 | Diferido | — | Pide columna nueva; va con el plan de hitos. |
| UI-NP-28 | Hecho | db375dc0f |  |
| UI-NP-29 | Hecho | ef4198d32 |  |
| UI-NP-33 | Hecho | dabcac3de |  |
| UI-NP-34 | Hecho | db375dc0f |  |
| UI-REG-9 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-REG-10 | Hecho | ef111d7e7, 52d65be0d, 426f0a773 |  |
| UI-REG-11 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-REG-12 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-REG-13 | Hecho | 52d65be0d |  |
| UI-REG-14 | Hecho | 52d65be0d |  |
| UI-REG-15 | Hecho | 52d65be0d |  |
| UI-REG-16 | Hecho | 52d65be0d |  |
| UI-REG-17 | Hecho | ef111d7e7 |  |
| UI-REG-18 | Hecho | 52d65be0d |  |
| UI-REG-19 | Hecho | 52d65be0d |  |
| UI-REG-20 | Hecho | 52d65be0d |  |
| UI-REG-21 | Hecho con desviación | 52d65be0d | Informa cuántos tienen alerta u observación; sin diálogo de confirmación (regla del usuario: sin confirmaciones rutinarias). |
| UI-REG-22 | Hecho | 52d65be0d |  |
| UI-HIS-7 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-HIS-8 | Hecho | 426f0a773 |  |
| UI-HIS-9 | Hecho | 426f0a773, 828e1b601 |  |
| UI-HIS-10 | Hecho | 426f0a773 |  |
| UI-HIS-11 | Hecho (opción A) | d45e404bf | Enlace a formularios del equipo; no abre la hoja de OT desde el vacío. |
| UI-HIS-12 | Hecho | 426f0a773 |  |
| UI-HIS-13 | Hecho | 426f0a773 |  |
| UI-HIS-16 | Hecho | 8720ba891, 426f0a773 |  |
| UI-EQ-7 | Hecho | d45e404bf |  |
| UI-EQ-8 | Hecho | d45e404bf |  |
| UI-EQ-9 | Hecho | c25b558d7, d45e404bf |  |
| UI-EQ-10 | Hecho | d45e404bf |  |
| UI-EQ-11 | Hecho | d45e404bf |  |
| UI-EQ-12 | Hecho | d45e404bf |  |
| UI-FIC-8 | Hecho | d45e404bf, 1c207e8e7 |  |
| UI-FIC-9 | Hecho | d45e404bf |  |
| UI-FIC-10 | Hecho | a23433ef9 |  |
| UI-FIC-11 | Hecho | 426f0a773, d45e404bf |  |
| UI-FIC-12 | Hecho | 8720ba891, d45e404bf |  |
| UI-PAU-4 | Hecho | c25b558d7 |  |
| UI-PAU-5 | Hecho | c25b558d7 |  |
| UI-PAU-6 | Hecho | c25b558d7, d45e404bf |  |
| UI-PAU-7 | Hecho | c25b558d7 |  |
| UI-PAU-8 | Hecho | c25b558d7 |  |
| UI-PAU-9 | Hecho | c25b558d7 |  |
| UI-PAU-10 | Hecho | c25b558d7 |  |
| UI-CAT-1 | Hecho | c25b558d7 |  |
| UI-CAT-2 | Hecho | c25b558d7 |  |
| UI-DIS-1 | Hecho | d45e404bf |  |
| UI-DIS-2 | Hecho | d45e404bf |  |
| UI-REP-2 | Hecho | db375dc0f |  |
| UI-IMP-2 | Hecho (opción B) | 3069ab1a7, 52d65be0d, 1c207e8e7, a23433ef9 | «Sí/No» en todas partes: no se pudo leer el HEIC del talonario. |
| UI-IMP-3 | Hecho | 3069ab1a7, 52d65be0d |  |
| UI-IMP-4 | Hecho | 52d65be0d |  |
| UI-IMP-5 | Hecho | 52d65be0d |  |
| UI-IMP-6 | Hecho | 52d65be0d |  |
| UI-IMP-7 | Hecho | 828e1b601 |  |
| UI-IMP-8 | Hecho | 52d65be0d |  |
| UI-APP-14 | Hecho | 1c207e8e7 |  |
| UI-APP-15 | Hecho | 1c207e8e7 |  |
| UI-APP-16 | Hecho | 1c207e8e7 |  |
| UI-APP-17 | Hecho | 1c207e8e7 |  |
| UI-APP-18 | Hecho | 1c207e8e7 |  |
| UI-APP-19 | Hecho | 1c207e8e7 |  |
| UI-APP-20 | Hecho | 1c207e8e7 |  |
| UI-APP-21 | Hecho | bd460a3e4 |  |
| UI-APP-22 | Hecho | bd460a3e4 |  |
| UI-APP-23 | Hecho | 1c207e8e7 |  |
| UI-APP-24 | Parcial | bd460a3e4 | «Cerrar» en la cabecera de la hoja; quedan pies «Cerrar» en `equipment-history-sheet`, `history-search-sheet` y `record-detail-sheet`. |
| UI-APP-25 | Hecho | bd460a3e4 |  |
| UI-APP-26 | Hecho | 1c207e8e7 |  |
| UI-APP-27 | Hecho | 1c207e8e7 |  |
| UI-APP-28 | Hecho | 1c207e8e7 |  |
| UI-APP-29 | Hecho | 1c207e8e7 |  |
| UI-APP-30 | Hecho | 1c207e8e7 |  |
| UI-APP-31 | Parcial | 1c207e8e7 | «Deshacer» en la foto con nombre; las miniaturas de la correctiva siguen quitando al instante. |
| UI-APP-32 | Hecho | 1c207e8e7 |  |
| UI-APP-33 | Hecho | 1c207e8e7 |  |
| UI-APP-34 | Hecho | d45e404bf, 1c207e8e7 |  |
| UI-APP-35 | Hecho | bd460a3e4 |  |
| UI-APP-38 | Hecho | 1c207e8e7, db375dc0f |  |
| UI-TRV-7 | Parcial | 3069ab1a7, dabcac3de, 52d65be0d, 1c207e8e7, cc6457785, db375dc0f | Queda un ternario de unidad en `corrective-table.tsx`. |
| UI-TRV-8 | Hecho | 52d65be0d, 426f0a773 |  |
| UI-TRV-9 | Hecho | ef111d7e7 |  |
| UI-TRV-10 | Hecho | ef111d7e7, 828e1b601 |  |
| UI-TRV-11 | Hecho | 3069ab1a7, c25b558d7, d45e404bf, cc6457785 |  |
| UI-TRV-18 | Hecho | ef4198d32 |  |
| UI-NAV-4 | Hecho con límite | d45e404bf | La lectura de ingreso sale de las 10 OT más recientes de la hoja de vida. |
| UI-PAN-41 | Hecho | 828e1b601, cc6457785 |  |
| UI-PAN-42 | Parcial | ef111d7e7, cc6457785 | Correctivo con BarRankingChart; el cumplimiento de Preventivo sigue en CrossFilterBars (falta escala 0–100 en el primitivo). |
| UI-PAN-43 | Hecho | 828e1b601 |  |
| UI-PAN-44 | Hecho | cc6457785 |  |
| UI-OT-33 | Hecho | a23433ef9 |  |
| UI-OT-36 | Diferido | — | Plan de hitos. |
| UI-NP-30 | Hecho | d481f65f1, db375dc0f |  |
| UI-NP-31 | Hecho | db375dc0f |  |
| UI-NP-32 | Hecho | db375dc0f |  |
| UI-REG-23 | Hecho | 426f0a773 |  |
| UI-HIS-14 | Hecho | df97d0f74 |  |
| UI-EQ-13 | Hecho | d45e404bf |  |
| UI-FIC-13 | Hecho | ef4198d32, a23433ef9 |  |
| UI-REP-3 | Hecho | db375dc0f |  |
| UI-APP-36 | Parcial | 1c207e8e7 | Aviso de persistencia en la pantalla; no queda en meta ni en el heartbeat. |
| UI-TRV-12 | Hecho | bd460a3e4 |  |
| UI-TRV-13 | Parcial | bd460a3e4, ef4198d32, 17b6b661f | (a)–(f) con guarda; (e) audita la ficha de repuesto, las de OT, nota, registro y pauta esperan un fixture E2E con id fijo. |
