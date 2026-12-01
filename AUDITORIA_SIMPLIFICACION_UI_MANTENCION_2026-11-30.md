# Auditoría de simplificación de la UI de Mantención — 2026-11-30

- **Commit y rama:** `223aff564` en `main`, que ya incluye la auditoría del 28-11 (fusionada en `bc6a7f1aa`) y el reordenamiento del Panel; sin cambios locales.
- **Fecha:** 2026-11-30. Las pasadas en navegador corrieron entre las 23:00 del 30-11 y la 01:00 del 01-12 (hora de Chile), cruzando el corte de formularios del 01-12-2026; cada medición indica su hora.
- **Auditoría del 28-11:** **integrada**: 249 hallazgos hechos, 17 parciales y 3 diferidos (UI-NP-27, UI-OT-36, UI-PAN-6), según el cierre de `AUDITORIA_UI_MANTENCION_2026-11-28.md`. El plan y la respuesta de aprobación están en `PLAN_UI_MANTENCION_2026-11-29.md` §2. La rama `ui/mantencion-2026-11-29` ya está fusionada y borrada; `ui/mantencion-2026-11-28` nunca existió. `PROMPT-reajuste-panel-mantencion.md` no está en el repositorio: se usó `qa/reports/mantencion-panel-reajuste-2026-11-27.md`.
- **Pasadas:** `next dev` en :3044 contra la base E2E desechable `bodega_e2e_simpl` (795 registros, 77 OT, 6 notas y 222 fotos simulados). Roles, con usuarios del fixture: `jefe_mantencion` (global), `supervisor_mantencion` (Biodiversa), `admin_contrato` (Biodiversa, Cholguan y Santa Fe), `jefa_chome` (asignado en la base desechable a `jefe.faena@e2e.chome.cl`, porque el fixture no lo trae) y `mecanico` (Biodiversa). Tamaños: 1440×900 y 390×844. Tareas: las 11 de jefatura y las 4 de la PWA, más historial y trabajo sin conexión. Recorrido de 63 pantallas en los dos tamaños, con 0 errores de consola, 0 respuestas ≥400, 0 desbordes y 0 violaciones serious o critical de axe. Capturas en `audit/mantencion-simplificacion-2026-11-30/`.
- **Skills usadas:** `impeccable` (`distill`, con el contexto de `PRODUCT.md`, `DESIGN.md` y `.impeccable/config.json`). No se usaron `allopze-ui-ux`, `web-ai-slop` ni `react-doctor`.

## Hallazgos

### High

#### SIM-NAV-1 (S3) — La misma cola tiene un número distinto en el menú, en «Mis pendientes», en la franja del Panel y en la pestaña, y ninguna pantalla visible dice por qué
**High · M**

**Dónde:**
- Pantallas: menú lateral («Mis pendientes», «Órdenes de trabajo», «Notas de pedido» y «Registros firmados»), `/pendientes`, la franja de «Hoy» en `/mantencion/panel`, y las pestañas «Por asignar», «Por revisar» y «Por resolver».
- Roles: los 5, en escritorio y móvil.
- Franja del Panel: `lib/services/mantencion/panel.ts:94-100` y `lib/services/mantencion/work-orders/query/list.ts:217-222`.
- Cola del menú y de `/pendientes`: `lib/services/mantencion/work-queue-sources.ts:199-344`, `lib/services/operational-work-queue.ts:1941-1995`, `app/(app)/layout.tsx:197-202`.
- Pestañas: `lib/services/mantencion/records-query.ts:345-360` y `lib/services/mantencion/work-orders/query/list.ts:173-202`.
- Rótulo del número del menú: `components/layout/nav-items.ts:242-252` (`badgeLabelOf`), sólo en `title` y `aria-label`.

**Evidencia:** Las tres familias de cálculo miden cosas distintas a propósito:
- La cola reparte el trabajo por el dueño de la faena y descuenta lo que firmó uno mismo.
- La franja cuenta todo el alcance, incluido lo propio.
- La pestaña cuenta lo que uno puede actuar.

Medición en el navegador el 01-12 a las 00:03, todas las vistas en el mismo minuto:

| Rol | Cola | Menú | `/pendientes` | Franja del Panel | Pestaña |
|---|---|---|---|---|---|
| `jefe_mantencion` | Registros por revisar | **73** | 8 filas (suman 73) | **79** | **79** |
| `jefe_mantencion` | OT | **6** (asignar 4 + recibir 2) | 4 + 2 filas | «Órdenes por asignar» 4 | Por asignar 4 · Por recibir 4 · Por conformidad 3 |
| `admin_contrato` | OT | **5** (3 conformidades + 2 recepciones) | 5 filas | «Órdenes por asignar» **3** (no puede asignar) | Por asignar 3 · Por recibir 2 · Por conformidad 3 |
| `admin_contrato` | Registros | sin número | — | sin cifra | Por revisar **51**, en naranja (SIM-REG-4) |
| `jefa_chome` | Todas | «Mis pendientes» **99+** (136, ninguno de Mantención) | 136 | 4 por asignar, 9 en taller, 79 por revisar | iguales que jefatura |
| `mecanico` | OT | «Mis pendientes» 8 · OT **8** | 8 | sin acceso (`/forbidden`) | Asignadas 4 · En taller 4 |

«En taller» tiene tres cifras más:
- 9 en la franja: 7 por OT y 2 por correctivas.
- 7 en la pestaña «En taller» de OT.
- 2 en la banda «Equipos en taller por correctiva» de Registros.

Capturas en `consultas/`: `hoy-jefe-desk-pendientes.png`, `hoy-jefe-desk-panel.png`, `hoy-jefe-desk-registros.png`, `hoy-admin-desk-panel.png`, `nav-jefa-desk-menu.png`, `nav-mecanico-desk-menu.png`.

El arreglo de UI-NAV-3 puso la explicación sólo en `title` y `aria-label`: en el teléfono no existe, y el número visible sigue siendo otro. `components/mantencion/jefatura/panel/panel-today.tsx:26` saca de la franja las notas porque «ya tienen su número en el menú», pero conserva «Órdenes por asignar» y «Registros por revisar», que también lo tienen.

S3 queda **confirmada**. Lo pendiente se cuenta con tres familias de cálculo: la cola (menú y `/pendientes`), la franja del Panel y cada pestaña. Para el mismo usuario y en el mismo minuto dan cifras distintas.

**Impacto concreto:**
- `jefe_mantencion` ve 73, 79 y 79 para la misma cola y supone que el menú está atrasado o que faltan registros.
- `admin_contrato` ve en el Panel «Órdenes por asignar 3», que no puede atender, y no ve sus 5.
- `jefa_chome` ve «99+» sin una sola acción de Mantención.
- El mecánico ve dos «8» que son lo mismo.

Son dos vistas del mismo dato con cifras distintas, y la persona no sabe cuál vale.

**Simplificación propuesta:** No unificar las consultas: miden cosas distintas y `jefa_chome` no tiene cola. Sí nombrar distinto lo que es distinto y quitar las cifras repetidas.
- **Franja de «Hoy»:** cada cifra dice lo que cuenta en su `secondary`: «Órdenes por asignar» → «de la faena»; «Registros por revisar» → «de la faena». Para `admin_contrato`, la franja muestra «Por recibir» y «Por conformidad» en lugar de «Órdenes por asignar», usando las mismas consultas de las pestañas. Así la franja cuenta el trabajo del rol, como ya hace el número de Notas.
- **Pestañas:** cuando el número del menú difiere del de la pestaña, una sola línea bajo las pestañas: «Te tocan 73 de 79: el resto es de faenas con su propio supervisor.», con `plural`. Sin componente nuevo.
- **`badgeLabelOf`:** agregar casos para `/mantencion/ot` («N órdenes que te tocan: asignar, recibir, dar conformidad o trabajar») y `/pendientes` («N pendientes de todos los módulos»).
- **Mecánico:** el número de «Órdenes de trabajo» no se repite si es igual al de «Mis pendientes» y todas las filas de este son de OT. Queda el de «Mis pendientes».
- **«En taller»:** se nombra según lo que cuenta. «Equipos en taller» en la franja (OT más correctivas), «OT en taller» en la pestaña, y la banda de Registros queda como hoy.

**Medición esperada:** Clics: 0 → 0. Cada cifra visible dice lo que cuenta, sin `title`. `admin_contrato` encuentra sus 5 en la franja (hoy no aparecen). El mecánico ve un número en vez de dos.

**Conservación:**
- `F-PAN-33`, `F-PAN-35`, `F-PEN-01`, `F-PEN-11`, `F-PEN-13`, `F-PEN-15`, `F-NAV-02`, `F-NAV-03`, `F-NAV-05`, `F-NAV-14` (números del menú), `F-OT-01`, `F-NP-58` y `F-REG-07` conservan sus consultas.
- El servidor sigue filtrando por faena y por permiso con las mismas funciones (`queue-owners`, `recordVisibility`, `workOrderVisibility`).
- Ninguna cola desaparece.

#### SIM-PAN-1 (S4) — «Vencen en 7 días» lleva a una lista en kilómetros que dice «0 equipos», cuando las 7 son de equipos en horas, y el rótulo promete «próximas» que no hay
**High · S**

**Dónde:** la franja de «Hoy» en `/mantencion/panel`, para `jefe_mantencion`, `admin_contrato` y `jefa_chome` (y `supervisor_mantencion` cuando hay), en escritorio y móvil.
- `app/(app)/mantencion/panel/hoy-tab.tsx:371` (`dueHref` sin `unidad`)
- `components/mantencion/jefatura/panel/panel-today.tsx:83-93`
- `lib/services/mantencion/indicators/pautas.ts:89`

**Evidencia:**
```ts
dueIn7Days: fleet.filter((row) => row.status.state === "vencida" || estimatedBy(row, today, dueLimit)).length   // km y horas juntos
dueHref = `/mantencion/panel?pestana=planificacion&fecha_hasta=…`                                              // sin unidad → km
secondary: "Vencidas y próximas, sin GPS · el enlace abre una unidad a la vez"                                  // 71 caracteres
```

Medición en el navegador el 01-12 a las 00:01, para la tarea «Saber qué preventivas vencen esta semana»:
- `jefe_mantencion` ve «Vencen en 7 días: **7**». Al hacer clic llega a Planificación › Kilómetros, que dice «Equipos controlados **0** · Sin equipos por kilómetros con estos filtros». Al cambiar a «Horas» aparecen 7 equipos, **los 7 vencidos y 0 próximos**.
- `admin_contrato` ve 4 y `jefa_chome` 7, con el mismo recorrido.
- En total, 2 clics y una pantalla intermedia que contradice la cifra.
- Capturas: `consultas/semana-jefe-desk-1-panel-hoy.png`, `-2-planificacion-vencen-7-dias.png`, `-3-planificacion-horas.png` y sus versiones `-mob-`.

**Impacto concreto:** Quien busca lo que vence esta semana ve «0 equipos» justo después de un «7», y puede concluir que no hay nada por hacer. Es lo opuesto a la realidad: 7 equipos vencidos. Además el rótulo «Vencen» hace pensar en próximas, y hoy todas las que cuenta ya están vencidas. Son dos vistas del mismo dato con cifras distintas (7 y 0).

**Simplificación propuesta:**
- `loadPautaState` devuelve `dueIn7Days` separado por unidad (`{ km, h }`).
- La cifra sigue siendo el total, con `secondary` «7 h · 0 km» (o la unidad que tenga equipos). El enlace abre la unidad con más equipos y agrega `unidad=h` cuando corresponde.
- El rótulo pasa a «Vencidas o por vencer en 7 días».
- Se borra la frase de 71 caracteres.

Es la respuesta A de UI-PAN-5, ya aprobada; sólo corrige adónde lleva el enlace.

**Medición esperada:** 1 clic hasta la lista correcta (hoy 2) y ninguna pantalla con «0».

**Conservación:** `F-PAN-36`, `F-PAN-05` y `F-PAN-24`. La pestaña Planificación conserva su conmutador de unidad.

#### SIM-OT-1 (S3) — El número de «Órdenes de trabajo» en el menú no corresponde a ninguna pestaña, y el naranja de la lista queda fijo en «Por asignar» para todos los roles
**High · M**

**Dónde:** `/mantencion/ot`, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato`, `jefa_chome` y `mecanico`, en escritorio y móvil.
- `components/mantencion/jefatura/ot/ot-filters.ts:105-112`: el conteo naranja es fijo.
- `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:248-256`: en notas, el conteo naranja sí depende del rol.
- `app/(app)/layout.tsx:199`: el badge del menú sale de la cola.
- `lib/services/mantencion/work-queue-sources.ts:199-290`: la cola reparte las OT en 5 acciones según la faena.
- `lib/services/mantencion/work-orders/query/list.ts:197`: el conteo de cada pestaña es por estado.

**Evidencia:**
```ts
// ot-filters.ts:110 — el mismo naranja para todos los roles
countTone: tab === "solicitada" ? "signal" : undefined,
// parts-notes-format.ts:253 — en notas, el naranja va a la pestaña de trabajo del rol
countTone: tab === workTab ? "signal" : undefined,
// layout.tsx:199 — el número del menú es el de la cola personal
"/mantencion/ot": canAny(session, "mant:ot:view_worksite", "mant:ot:view_all", "mant:ot:execute") ? queueCounts.ot : 0,
```

La cola de OT reparte cinco acciones entre dueños distintos:
- «asignar» (`solicitada`) es de jefatura;
- «recibir» y «dar conformidad» son de `admin_contrato` o del titular más cercano de la faena;
- «iniciar» y «trabajar» son del mecánico asignado.

Cada pestaña, en cambio, cuenta las OT de un estado dentro del alcance de lectura.

Medición: Medición en el navegador el 01-12 a las 00:03:
- `jefe_mantencion`: el menú dice **6** (4 por asignar + 2 por recibir de faenas sin administrador de contrato), y las pestañas dicen Por asignar 4 · Por recibir 4 · Por conformidad 3.
- `admin_contrato`: el menú dice **5** (3 conformidades + 2 recepciones), pero la lista abre en «Por asignar 3», en naranja.
- `supervisor_mantencion`: abre en «Por recibir 1», sin naranja.
- `mecanico`: abre en «Asignadas 4», sin naranja.
- Capturas: `consultas/hoy-jefe-desk-ot.png`, `consultas/hoy-admin-desk-ot.png`, `consultas/hoy-supervisor-desk-ot.png`..

**Impacto concreto:**
- Cada rol ve dos cifras con el mismo rótulo que no se pueden conciliar.
- `admin_contrato` ve el naranja en «Por asignar», que no es trabajo suyo, y no lo ve en «Por recibir» ni en «Por conformidad», que sí lo son. Cuando hay pendientes en ambas, abre primero la cola ajena.
- El mecánico no tiene ninguna pestaña naranja, aunque su trabajo está en «Asignadas» y «En taller».
- `jefa_chome`, que sólo lee, ve un naranja que la llama a actuar.

**Simplificación propuesta:**
- `buildOtTabs(counts, { work })` recibe las pestañas de trabajo del rol, derivadas de sus permisos, y pinta el naranja sólo en ellas, igual que `buildPartsNotesTabs` con `workTab`:
  - `mant:ot:manage` → «Por asignar»;
  - `mant:ot:execute` → «Asignadas» y «En taller»;
  - `mant:ot:receive` → «Por recibir»;
  - `mant:ot:conform` → «Por conformidad».
- `defaultOtTab` abre la primera pestaña de trabajo que tenga filas.
- El badge del menú no cambia (ver SIM-NAV-1). Ninguna consulta del servidor cambia.

**Medición esperada:** `admin_contrato` llega a su cola con 0 cambios de pestaña (hoy 1). El mecánico y el supervisor ven en naranja la pestaña donde está su trabajo. El naranja coincide con lo que cuenta el menú.

**Conservación:** `F-OT-01`, `F-OT-06` y `F-OT-07` siguen en la misma lista con las mismas siete pestañas. Sólo cambian cuál pestaña lleva el conteo naranja y cuál se abre por defecto.

#### SIM-HIS-1 (S1, S2) — El enlace «Registros firmados» del Historial abre una lista vacía, porque `equipo` significa una cosa distinta en cada pantalla
**High · S**

**Dónde:**
- Origen: el aviso de corte de `/mantencion/registros/historicos?equipo=<id>`.
- Destino: `/mantencion/registros`.
- Roles: `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`, en escritorio y móvil.
- Código: `app/(app)/mantencion/registros/historicos/page.tsx:153` (arma el enlace) y `:193-197` (aviso). Búsqueda de Registros: `lib/services/mantencion/records-query.ts:29-52` y `:73`. Filtro del Historial: `components/mantencion/historial/history-filters.tsx:78`.

**Evidencia:**
```ts
// historicos/page.tsx:153 — pasa el id interno del vehículo…
const recordsHref = effective.vehicleId ? `/mantencion/registros?equipo=${encodeURIComponent(effective.vehicleId)}` : "/mantencion/registros"
// …y en Registros, `equipo` es una búsqueda de texto por folio, código o patente (records-query.ts:29)
```

Prueba en el navegador con `jefe_mantencion` en escritorio, sobre el equipo KA-124:
- `/mantencion/registros?equipo=skvLJnmfyXzh-I9O_m7fT`, que es el enlace del aviso: **0 filas** y el texto «No hay un registro con ese folio, código o patente».
- `/mantencion/registros?equipo=KA-124`: **11 filas**.
- Capturas: `audit/mantencion-simplificacion-2026-11-30/consultas/E1-registros-equipo-id.png` y `E1-registros-equipo-codigo.png`.

El parámetro `equipo` es un id de vehículo en el Historial y en «Formularios», y un texto libre en Registros.

**Impacto concreto:** El aviso existe justamente para decir «lo que firmaste antes del 01-12 está en Registros firmados». Quien lo sigue concluye que el equipo no tiene registros firmados, cuando tiene 11. Son dos vistas del mismo dato con cifras distintas (0 y 11), y la persona no puede saber cuál vale.

**Simplificación propuesta:**
- **S:** El enlace pasa el código del equipo, que `resolvePanelEquipmentInScope(...).label` ya entrega en `app/(app)/mantencion/registros/historicos/page.tsx:127-141`. El chip de Registros pasa a decir «Equipo: KA-124».
- **M, si se quiere un solo idioma:** Registros acepta `vehiculo=<id>`, filtrado en el servidor con la misma `recordVisibility`, y el Historial usa ese parámetro. `equipo` queda como texto libre por compatibilidad con los enlaces viejos.

**Medición esperada:** Desde el aviso, 1 clic lleva a los 11 registros, en vez de a una lista vacía.

**Conservación:** `F-HIS-16` (aviso y enlace) y `F-REG-16` (búsqueda) siguen. La autorización no cambia.

### Medium

#### SIM-PAN-2 — Desde el 01-12-2026, «Hoy» abre con una sección de formularios vacía y con una nota fija sobre un corte que ya pasó
**Medium · S**

**Dónde:** la pestaña «Hoy» de `/mantencion/panel`, para `jefe_mantencion`, `jefa_chome`, `supervisor_mantencion` y `admin_contrato`. También el libro de «Hoy» y el informe impreso.
- `app/(app)/mantencion/panel/trinorma-sections.tsx:89,101,188,315-421`
- `app/(app)/mantencion/panel/hoy-tab.tsx:216-217`
- `lib/services/mantencion/work-sources/schedule-compliance.ts:47`
- Para comparar: `components/mantencion/panel/looker/corrective-panel.tsx:22-24`, que sí condiciona la nota.

**Evidencia:**
```ts
sql`${SCHEDULE_DATE} < ${FORMS_CUTOVER_DATE}`                                           // schedule-compliance.ts:47 — sólo formularios anteriores al corte
const definition = `Hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)} cuentan los formularios; desde el ${cutover}, …`   // trinorma-sections.tsx:89 — se muestra siempre
if (period.from > FORMS_LAST_COUNTED_DATE) return null                                  // corrective-panel.tsx:22 — Correctivo y Preventivo sí la ocultan
```

El período por defecto es «este mes», que desde el 01-12 es diciembre. En el navegador, a las 00:00 del 01-12, `jefe_mantencion` ve en Preventivo cuatro vacíos en una sola pantalla:
- «Sin pautas con cumplimiento en el período.»
- «Sin pautas con faena y mecánico en el período.»
- «Sin pautas en el período»
- «No hay pautas con detalle por ítem en este período»

En «Hoy» quedan «Checklist de pauta (formularios): Sin dato» y la nota de dos oraciones.

Capturas: `recorrido/02-panel-hoy-jefe-desk.png` y `recorrido/05-panel-preventivo-jefe-desk.png`.

**Impacto concreto:** Quien abre el Panel en diciembre ve una sección sin datos y puede creer que las pautas no se cumplen o que falta cargar algo. La causa es el corte.

**Simplificación propuesta:**
- `FormsIndicatorsSection` devuelve `null` cuando `period.from > FORMS_LAST_COUNTED_DATE` y no hay hallazgos importados en el período. En ese caso `renderHoyTab` deja de pedir `loadScheduleCompliance` y `loadFindingsWithoutWork`.
- La nota pasa al espacio `coverage` de `DashboardSection` a través de `formsCutoverNote`, que se mueve de `corrective-panel.tsx` a `lib/mantencion/forms-cutover.ts`. Sólo aparece si el período incluye días anteriores al corte.
- El libro (`buildHoyBoardTables`) y el informe (`app/(print)/mantencion/informe/informe-document.tsx:204-239`) siguen el mismo criterio.
- El código del corte lleva un comentario con su fecha de retiro, como UI-PAN-41.

**Medición esperada:** En el período por defecto, una sección menos, una nota menos y dos «Sin dato» menos. Clics: 0 → 0.

**Conservación:** `F-PAN-43` y `F-PAN-55` a `F-PAN-57` siguen disponibles para cualquier período que incluya noviembre o antes.

#### SIM-PAN-3 — «Hoy» reúne 19 cifras y 16 gráficos en 3.463 px, y cuatro conceptos aparecen medidos con otra regla en las otras pestañas
**Medium · M**

**Dónde:** `/mantencion/panel` en «Hoy», frente a Planificación, Correctivo y Preventivo. Roles: `jefe_mantencion`, `jefa_chome`, `supervisor_mantencion` y `admin_contrato`.
- `app/(app)/mantencion/panel/hoy-tab.tsx:316-391`
- `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:110-135,199-203`
- `app/(app)/mantencion/panel/indicators-sections/ranking-reparacion-chart.tsx`
- `app/(app)/mantencion/panel/trinorma-sections.tsx:269-306,334-347`

**Evidencia:**
- **Volumen:** 6 tiras con 19 cifras, 16 gráficos, 5 `h2` visibles y hasta 6 avisos.
- **Navegador, `jefe_mantencion`:** 3.463 px de alto, 13 párrafos de apoyo. La frase «Últimos 6 meses… el último mes es parcial» se repite en 6 gráficos. Hay 26 controles sobre el pliegue en escritorio y 18 en móvil. Captura: `recorrido/02n-panel-hoy-nov-jefe-desk.png`.
- **Conceptos repetidos:**

| Concepto | En «Hoy» | En la otra pestaña | Diferencia |
|---|---|---|---|
| Estado de las pautas | «Estado de las pautas hoy»: 6 estados, km y horas juntos | Tira de Planificación: 4 estados, por unidad | Vocabulario y unidad |
| Cumplimiento | «Checklist de pauta (formularios)»: `avg(compliance)` | «Cumplimiento promedio»: `percentFromCounts` | Fórmula |
| Preventivas del período | «Registros preventivos del período»: sólo la plataforma | «Pautas cerradas»: formularios y registros | Fuente |
| Equipos con más fallas | «Equipos con más OT de reparación» y «Equipos con más correctivas» | «Horas y registros por equipo» | Tres medidas |

**Impacto concreto:** Quien busca «qué equipo se rompe más» o «cómo van las pautas» encuentra dos o tres respuestas que no coinciden. La pestaña sólo pasa el test de los 5 segundos en su franja. El resto es analítica de seis meses, que ya está más detallada en las otras pestañas.

**Simplificación propuesta:**
- **Ahora (S):** quitar «Equipos con más OT de reparación» (`ranking-reparacion-chart.tsx`). Lo que cuenta ya está en «Equipos con más correctivas». La única diferencia son las OT de reparación que todavía no entran a taller. Confirmarlo con la jefatura.
- **Con SIM-PAN-2:** una vez que «Checklist de pauta» se oculte después del corte, «Cumplimiento promedio» de Preventivo queda como la única cifra de cumplimiento.
- **(M):** las barras de «Estado de las pautas hoy» llevan a Planificación con `estado=` (hoy llevan a Equipos), y se retira la tira repetida «Equipos con la pauta al día» de «Pautas y disponibilidad». Así cada estado lleva a un solo lugar con el detalle.

Ninguno de estos cambios contradice el reajuste del 27-11: quedan las cuatro pestañas, la franja y gráficos en su mayoría.

**Medición esperada:** «Hoy» baja de 16 a 14 gráficos y de 19 a 16 cifras. Cada concepto se mide en una sola pestaña. Clics a cada detalle: 1 → 1.

**Conservación:**
- `F-PAN-52` → `F-PAN-47` y `F-PAN-72`.
- `F-PAN-49` → `F-PAN-51` y `F-PAN-62`.
- Los datos siguen en «Ver datos» y en el libro de la pestaña de destino.

#### SIM-PAN-4 — El Panel explica con texto fijo lo que sus controles ya dicen: «el clic / el embudo filtra» seis veces, y tres maneras distintas de decir qué es cada pestaña
**Medium · S**

**Dónde:** Planificación, Correctivo, Preventivo y «Hoy», para `jefe_mantencion`, `jefa_chome`, `supervisor_mantencion` y `admin_contrato`, en escritorio y móvil.
- `app/(app)/mantencion/panel/planificacion-tab.tsx:150`
- `components/mantencion/panel/looker/corrective-panel.tsx:126,212`
- `components/mantencion/panel/looker/preventive-panel.tsx:124,177,193`
- `components/mantencion/panel/looker/panel-tabs.tsx:16-20,58-60`
- `app/(app)/mantencion/panel/hoy-tab.tsx:320`
- `app/(app)/mantencion/panel/page.tsx:68-73`

**Evidencia:**
```
planificacion-tab.tsx:150   «… La patente abre su historial; el embudo filtra el panel. …»
corrective-panel.tsx:126    «… Clic en un equipo, un conductor o un mes filtra el resto de la pestaña.»
corrective-panel.tsx:212    «… Clic en un trabajo filtra el resto de la pestaña.»
preventive-panel.tsx:124    «… Clic en un mes o en una faena filtra la tabla y el checklist.»
preventive-panel.tsx:177    «… Clic en un equipo abre sus pautas: qué se hizo y qué no.»
preventive-panel.tsx:193    «… La patente abre sus ítems; el embudo filtra el panel por esa pauta.»
```

El embudo ya tiene `aria-label` «Filtrar el panel por …» y `title` «Filtrar por este valor» (`components/mantencion/panel/looker/filter-toggle.tsx:47`, `components/mantencion/panel/looker/equipment-cell.tsx:68-76`).

Además, cada pestaña se presenta de una manera distinta:
- «Hoy» lo hace en `PageHeader.description`, con migas de 3 niveles.
- Las otras tres lo hacen en un `<p>` bajo las pestañas, con migas de 4 niveles que repiten el nombre de la pestaña.

En el navegador hay 5 párrafos de ayuda sobre el pliegue en Correctivo y en Preventivo, y 4 en Planificación. Capturas: `recorrido/04-panel-correctivo-jefe-desk.png`, `recorrido/05-panel-preventivo-jefe-desk.png`.

**Impacto concreto:** Hay unas 90 palabras fijas sobre cómo usar controles que ya se explican solos. La regla de tableros de `DESIGN.md` dice que lo que haya que advertir va en «Ver datos» o en la descripción, nunca en párrafos de más.

**Simplificación propuesta:**
- Borrar esas 6 oraciones y dejar el resto de cada nota.
- Usar una sola vía para la pregunta de la pestaña: el `<p>` de `panel-tabs.tsx` también para «Hoy», sin la guarda `!== "hoy"`.
- Borrar el `description` de «Hoy» y el cuarto nivel de las migas.

**Medición esperada:** Unas 90 palabras menos, una descripción menos y un nivel de miga menos por pestaña. Clics: 0 → 0.

**Conservación:** `F-PAN-07`, `F-PAN-08`, `F-PAN-26` y `F-PAN-67`. Los controles no cambian.

#### SIM-PAN-5 (S6) — «Hoy» mira una sola faena y un solo equipo, pero su barra permite marcar varios y después corrige con avisos
**Medium · M**

**Dónde:** «Hoy» en `/mantencion/panel`, para `jefe_mantencion`, `jefa_chome` y `admin_contrato` cuando tienen varias faenas.
- `components/mantencion/panel/looker/filter-bar.tsx:176-190`
- `app/(app)/mantencion/panel/hoy-tab.tsx:100-103,263-268,351-353,375-379`

**Evidencia:**
```ts
const worksiteNotice = barFilters.worksiteIds.length > 1 && worksite ? `Hoy mira una sola faena: ${worksite.name}. Para mirar otra, deja solo esa en Faena.` : null
const equipmentNotice = barFilters.equipmentIds.length > 1 && equipment ? `Hoy mira un solo equipo: …` : null
```

Las cuatro pestañas usan el mismo `MultiSelectPopover` de selección múltiple. Sobre la barra de «Hoy» pueden llegar a verse hasta 4 avisos.

**Impacto concreto:** El control deja marcar tres faenas y la pantalla responde con un aviso que muestra una sola. Quien llega desde Correctivo con tres faenas elegidas ve el aviso sin haber hecho nada para provocarlo.

**Simplificación propuesta:**
- En «Hoy», Faena y Equipo pasan a selección única con `Combobox` (`components/ui/combobox.tsx`).
- `tabHref(…, "hoy")` conserva sólo el primer valor de `faena` y de `equipo` (`lib/services/mantencion/looker/filter-hrefs.ts:124-138`).
- Desaparecen los dos avisos de «sólo uno». Se quedan el de equipo en otra faena y el de equipo elegido.
- El servidor sigue validando faena y equipo contra el alcance (`resolveHoyScope`).

**Medición esperada:** Hasta 2 avisos menos sobre la barra. Elegir una faena: 2 clics → 2.

**Conservación:** `F-PAN-20`, `F-PAN-21` y `F-PAN-29`. Las otras tres pestañas mantienen la selección múltiple.

#### SIM-OT-2 (S9) — El detalle de la OT dibuja datos que ya dice el encabezado, filas «—» y una tarjeta lateral vacía
**Medium · S**

**Dónde:** `/mantencion/ot/[id]`, todos los roles, en escritorio y móvil.
- `app/(app)/mantencion/ot/[id]/page.tsx:107-115`
- `components/mantencion/jefatura/ot/ot-sections.tsx:148-178`
- `components/mantencion/jefatura/ot/ot-aside.tsx:136-185`

**Evidencia:**
```tsx
// page.tsx:108-109 — el encabezado ya dice equipo, tipo y faena
title={`${detail.folio} · ${equipmentText(detail)}`}
description={`${workOrderTypeText(detail)} · ${detail.worksiteName}`}
// ot-sections.tsx — «Datos de la orden» lo repite
<PaperCheck checked={detail.repair} label="Reparación" />  <PaperCheck … label="Mantención" />
<DetailItem layout="stacked" label="Faena de imputación" value={detail.worksiteName} />
// ot-aside.tsx:143-144 — tarjeta lateral siempre presente
<p className="text-sm text-[var(--color-text-muted)]">Sin registros firmados.</p>
```

«Datos de la orden» trae 2 casillas y 11 datos:
- 3 repiten el encabezado: las dos casillas y «Faena de imputación».
- 3 dicen «—» en toda OT que todavía no sale del taller: Especialidades, Horas hombre y Días en taller (`ot-sections.tsx:170,173,174`).
- «Creada por» aparece siempre. El impreso sólo lo muestra cuando difiere del solicitante (`app/(print)/mantencion/ot/[id]/print/ot-document.tsx:63`).

El lateral «Registros y origen» se dibuja aunque no haya ni registros ni hallazgo. UI-OT-18 está marcado «Hecho» en las secciones condicionales, pero no cubrió estas filas ni el lateral.

S9 queda **confirmada** en la OT (`app/(app)/mantencion/ot/[id]/page.tsx:173-197`):
- 3 avisos, de los que como máximo se ven 2 a la vez.
- 8 secciones: 3 fijas y 5 condicionales.
- Un lateral con 2 bloques.
- 11 componentes de diálogo para 13 superficies (no unos 8).
- `OtActions` recibe 33 props, más 17 dentro de `request`.

El resto de S9 en la OT está en SIM-OT-3 a SIM-OT-6, SIM-OT-8 y SIM-OT-13.

Medición: Medición en el navegador con `jefe_mantencion`:
- Por estado, «Datos de la orden» muestra 3 celdas «—» en una OT solicitada y 5 en una anulada.
- «Registros y origen» dice «Sin registros firmados.» en las OT solicitadas, asignadas y anuladas.
- Una OT solicitada mide 911 px en escritorio y 1.862 px en móvil; una en ejecución, 1.748 y 3.799 px (4,5 pantallas).
- Capturas: `tareas-jefatura/det-ot-solicitada-jefe-desk-completa.png`, `tareas-jefatura/det-ot-en-ejecucion-jefe-desk-completa.png`..

**Impacto concreto:** Quien abre una OT recorre 13 elementos para encontrar lo que cambió. Seis de ellos no informan nada: tres repiten el encabezado y tres dicen «—». La tarjeta lateral ocupa el segundo bloque visible para decir que no hay nada.

**Simplificación propuesta:**
- En «Datos de la orden», quitar las dos casillas y «Faena de imputación». El encabezado ya los dice, y el impreso y el Excel los conservan. «Equipo» se queda porque lleva el enlace a la ficha.
- Mostrar Especialidades, Horas hombre, Días en taller y Faena de ejecución sólo cuando tengan valor. Mostrar «Creada por» sólo si difiere del solicitante, igual que el impreso.
- Que `OtLinks` (`ot-aside.tsx`) devuelva `null` cuando no hay registros ni hallazgo.

**Medición esperada:** La tarjeta baja de 13 elementos a entre 5 y 10, según la OT. En una OT sin registros, el lateral queda con un solo bloque («Movimientos»).

**Conservación:**
- `F-OT-35`: el tipo y la faena siguen en el encabezado (`F-OT-30`) y en el impreso (`F-OT-68`).
- `F-OT-45`: aparece en cuanto tiene contenido.

Ningún dato deja de existir.

#### SIM-OT-3 (S9) — «Rechazar» queda escondido en «Más acciones», mientras «Recibir equipo» y «Dar conformidad» están a la vista
**Medium · S**

**Dónde:** `/mantencion/ot/[id]` en «Por recibir» y «Por conformidad», para `admin_contrato` y `jefe_mantencion`, en escritorio y móvil.
- `components/mantencion/jefatura/ot/ot-actions.tsx:214-221`: los botones visibles.
- `components/mantencion/jefatura/ot/ot-actions.tsx:270`: el ítem «Rechazar» en el menú.

**Evidencia:**
```tsx
{allowed.has("receive") && <Button variant="primary" …>Recibir equipo</Button>}
{allowed.has("conform") && <Button variant="primary" …>Dar conformidad</Button>}
// …dentro de «Más acciones»
{canReject && <DropdownMenuItem onSelect={() => setDialog("reject")}>Rechazar</DropdownMenuItem>}
```

Recibir o rechazar, y conformar o rechazar, son la misma decisión con dos salidas. Sólo una de las dos está a la vista.

Medición: Medición en el navegador:
- `admin_contrato` en «Por conformidad» ve «Dar conformidad», «Descargar PDF» y «Más acciones» con 2 ítems: «Solicitar compra» y «Rechazar».
- `jefe_mantencion` en «Por recibir» ve «Recibir equipo», «Descargar PDF» y «Más acciones» con 3 ítems.
- Rechazar cuesta hoy 2 clics hasta el diálogo.
- Capturas: `tareas-jefatura/t2-admin-desk-conform-0-antes.png`, `tareas-jefatura/det-ot-trabajo-terminado-jefe-desk-pliegue.png`..

**Impacto concreto:** `admin_contrato` revisa un equipo que vuelve del taller y sólo ve la salida «está bien». Para devolverlo tiene que abrir un menú que también trae acciones que no le corresponden. La pantalla empuja a dar conformidad por no encontrar la otra salida, y dar conformidad cierra la OT y acredita la CAPA.

**Simplificación propuesta:**
- En esos dos estados, «Rechazar» pasa a botón `variant="secondary"` junto al primario y sale del menú.
- Con SIM-OT-4 aplicado, `admin_contrato` queda en «Por conformidad» con «Dar conformidad», «Rechazar» y «Descargar PDF», y sin «Más acciones».

**Medición esperada:** Devolver el equipo cuesta 1 clic hasta el diálogo, en vez de 2. Los controles visibles de la cabecera pasan de 3 a 3 (sale «Más acciones» y entra «Rechazar»).

**Conservación:** `F-OT-62` pasa del menú a un botón de la cabecera (`F-OT-66`). Sigue el mismo diálogo, con motivo obligatorio y la misma acción de servidor (`receive|conform`).

#### SIM-OT-5 (S9) — «Registrar salida» vuelve a pedir, en blanco, el trabajo realizado y las horas que el registro obligatorio ya tiene
**Medium · M**

**Dónde:** `/mantencion/ot/[id]` en «En taller», para `mecanico`, `supervisor_mantencion` y `jefe_mantencion`.
- `components/mantencion/jefatura/ot/ot-action-dialogs/finish-dialog.tsx:22-27,93-98`
- `components/mantencion/jefatura/ot/record/record-step-trabajo.tsx:217`
- `lib/services/mantencion/work-orders/transitions/salida.ts:52-59`
- `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:85-90,228-251`

**Evidencia:**
```tsx
// finish-dialog.tsx — la salida exige el registro enlazado…
if (needsLinkedRecord) parts.push("registra el trabajo (botón «Registrar trabajo»)")
// …y después vuelve a pedir lo mismo, en blanco
<Field label="Trabajo realizado (opcional)" …>   <Field label="Horas hombre (opcional)" …>
// record-step-trabajo.tsx:217 — el mismo rótulo, obligatorio, en el registro
<Field label="Trabajo realizado" htmlFor="ot-rec-description" required …>
```

`savedWorkPerformed` y `savedLaborHours` sólo traen datos de una salida anterior; no se calculan de los registros. El impreso muestra el mismo trabajo dos veces: en «Trabajo realizado» y en «Trabajos registrados».

Medición: Medición en el navegador, con el ciclo completo de una OT en el PC (`jefe_mantencion`):
- «Registrar trabajo» cuesta 14 de los 32 clics del ciclo, en un asistente de 4 pasos.
- Inmediatamente después, «Registrar salida» abre un diálogo de 8 controles y 58 palabras que vuelve a ofrecer «Trabajo realizado (opcional)», «Horas hombre (opcional)» y «Nota (opcional)».
- Capturas: `tareas-jefatura/t2-jefe-desk-work-5-paso4-firma.png`, `tareas-jefatura/t2-jefe-desk-exit-1-dialogo.png`..

**Impacto concreto:**
- Quien cierra el taller escribe dos veces lo que se hizo.
- Las «Horas hombre» de la OT alimentan el Panel y el Excel de OT. Pueden quedar distintas de las horas de los registros, o vacías, y nadie lo nota.
- Hay dos cifras de horas para el mismo trabajo y la persona no sabe cuál vale.

**Simplificación propuesta:**
- Precargar el diálogo de salida con datos de los registros vigentes de la OT: las descripciones unidas y la suma de horas, ambas editables.
- Cambiar los rótulos a «Resumen para la orden» y «Horas hombre (suma de los registros)», con la ayuda «Viene de los registros de la orden; corrige si cambió».
- Leer los datos con `loadWorkOrderLinkedWork`, que ya existe y lo usa el impreso. No hay escritura nueva.

**Medición esperada:** Registrar la salida pasa de 2 campos tipeados a 0 cuando se acepta lo precargado. Los clics no cambian.

**Conservación:** `F-OT-48`, `F-OT-43` y `F-OT-71` siguen iguales; las columnas de horas y de trabajo del Excel no cambian.

#### SIM-OT-6 (S9) — Una compra que nace de una nota de pedido aparece dos veces en la tarjeta «Repuestos» de la OT, con dos vocabularios
**Medium · M**

**Dónde:** `/mantencion/ot/[id]`, para quien ve OT y notas (`jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`).
- `lib/services/mantencion/parts-notes/send-to-purchase.ts:183-184`
- `lib/services/mantencion/work-orders/parts-requests.ts:98-125`
- `components/mantencion/jefatura/ot/ot-sections.tsx:312-384`
- `components/mantencion/jefatura/notas-pedido/ot-parts-overview.tsx:78-107`

**Evidencia:**
```ts
// send-to-purchase.ts:183-184 — la solicitud que nace de una línea de nota queda ligada a la OT y a la línea
workOrderId: prefill.workOrderId,
partsNoteItemId: line.partsNoteItemId,
// parts-requests.ts:124 — «Solicitudes de compra» trae todo lo ligado a la OT, sin mirar el origen
.where(eq(purchaseRequestItems.workOrderId, workOrderId))
```

La misma línea aparece dos veces:
- en «Notas de pedido», como la cadena «Pedido → En compra → Llegó x/y»;
- en «Solicitudes de compra», como una fila con el estado del ítem de compra, la orden de compra, la entrega estimada y lo recibido.

Medición: En el navegador, la OT-STF-0026, con 4 notas, mide 1.492 px en escritorio y 3.740 px en móvil. Su lateral «Movimientos» lista 12 o más eventos, con pares repetidos («Línea reservada» / «Repuestos reservados para la orden»). Captura: `tareas-jefatura/det-ot-asignada-jefe-desk-completa.png`. El doble listado de una compra que nace de una nota sale del código: no se midió con una OT que tuviera las dos cosas a la vez..

**Impacto concreto:** `jefe_mantencion` y `admin_contrato` leen el mismo repuesto con dos estados redactados de forma distinta (el de la nota y el `StateBadge` de compras). Si no calzan, no saben cuál vale. Con varias notas, la tarjeta crece sin agregar información.

**Simplificación propuesta:**
- `loadWorkOrderPartsRequests` expone `partsNoteItemId`. «Solicitudes de compra» agrega una columna «Pedido por» que dice «Nota NP-xxxx» o «Directa».
- En el subbloque «Notas de pedido», una línea «En compra» ya no repite los pasos de compra: muestra «Ver compra», que lleva a su fila.
- Es una lectura adicional en el servicio, sin escritura nueva.

**Medición esperada:** Cada repuesto comprado aparece en un solo lugar, en vez de dos. Clics: 0.

**Conservación:**
- `F-OT-39` y `F-OT-41` siguen.
- La OC, la entrega estimada y lo recibido quedan sólo en `F-OT-41`.
- La cadena completa de `F-NP-57` sigue en la ficha de la nota.

#### SIM-OT-11 — «Pedir repuestos» aparece en OT que no admiten notas, y abre un formulario sin la OT
**Medium · S**

**Dónde:** `/mantencion/ot/[id]` en «Por asignar», «Por recibir» y «Por conformidad». Afecta a `jefe_mantencion` y `supervisor_mantencion`, en escritorio y móvil.
- `app/(app)/mantencion/ot/[id]/page.tsx:73-74`: condición del enlace.
- `lib/services/mantencion/parts-notes/create.ts:122-124`: regla del servidor.
- `components/mantencion/jefatura/ot/ot-sections.tsx:301-303`: botón.

**Evidencia:**
```ts
// page.tsx:73-74 — el enlace aparece en cualquier OT abierta
const orderOpen = detail.status !== "cerrada" && detail.status !== "anulada"
const partsNoteHref = can(session, "mant:np:create") && orderOpen ? `/mantencion/notas-pedido/nueva?ot=${detail.id}` : null
// create.ts:122-124 — el servidor sólo acepta algunos estados
if (!ALLOWED_STATUSES.includes(ot.status)) { … «ya no admite pedir repuestos.» }
```

Medición en el navegador con `jefe_mantencion`, desde una OT «Por asignar»: «Pedir repuestos» abre `/mantencion/notas-pedido/nueva?ot=<id>`, pero el formulario muestra «Elige la faena» y la orden en blanco, sin decir por qué. La OT sólo se precarga cuando está «Asignada» o «En taller». Captura: `tareas-jefatura/t3-jefe-desk-pedir-repuestos-OT-solicitada-sin-OT.png`.

**Impacto concreto:** Quien pide repuestos desde una OT cree que la nota queda ligada a ella. En realidad puede terminar creando una nota suelta, sin orden, imputada a otra faena o a otro cargo. Es un dato guardado distinto del que la persona cree.

**Simplificación propuesta:**
- Calcular `partsNoteHref` con los mismos estados de `ALLOWED_STATUSES`, exportando esa constante desde `lib/mantencion` para que la pantalla y el servidor usen la misma.
- En los demás estados abiertos, la tarjeta «Repuestos» muestra una línea en lugar del botón: «Se piden repuestos cuando la orden tiene mecánico asignado.».
- «Solicitar compra» sigue disponible como hoy.

**Medición esperada:** Ningún camino lleva a una nota sin OT desde una OT. Los clics del camino válido no cambian (3).

**Conservación:** `F-OT-61` y `F-OT-38` siguen en los estados que el servidor acepta. `F-NP-45` no cambia.

#### SIM-OT-12 (S12) — «Nueva orden de trabajo» muestra 19 controles para un alta que necesita 3, y pide dos veces el mismo dato
**Medium · M**

**Dónde:** la hoja «Nueva orden de trabajo», que se abre desde la lista, desde su estado vacío y desde la ficha. Afecta a `jefe_mantencion` y `admin_contrato`, en escritorio y móvil.
- `components/mantencion/jefatura/ot/ot-request-fields.tsx:39-41,155-281`
- `components/mantencion/jefatura/ot/new-ot-sheet.tsx:174-265`

**Evidencia:**
- El formulario muestra, todos a la vez: equipo, faena de imputación (sólo lectura), tipo de acción, 4 especialidades, «Reparación» y «Mantención», fecha, solicitante, descripción de la reparación, trabajos anexos, faena de ejecución, observaciones y mecánico.
- Lo obligatorio es equipo, tipo de trabajo y descripción. Fecha y solicitante vienen precargados.
- «Tipo de acción» y las casillas dicen casi lo mismo. El propio formulario lo admite: «Al elegirla se marca Reparación (correctiva) o Mantención (preventiva y predictiva); puedes ajustarlas.» (`checksForActionType`, `:39-41`).
- La OT creada repite el cruce: «Tipo de acción: Correctiva (según la casilla Reparación)».
- Medición en el navegador con `jefe_mantencion`: 19 controles, 17 de ellos sobre el pliegue. El cuerpo mide 1.004 px contra 611 px visibles, unas 1,6 alturas, y en móvil 1.247 px contra 664 px. Crear la OT cuesta 3 clics desde la ficha.
- Capturas: `tareas-jefatura/t1-jefe-desk-ficha-1-formulario.png`, `tareas-jefatura/t1-jefe-desk-ficha-1b-formulario-fin.png`.

S12 queda **parcial**. Las tres puertas usan el mismo `NewWorkOrderCta` y piden los mismos campos. La diferencia es el selector de equipo (ver SIM-OT-7). Además `ReclassifyDialog` copia tres de estos campos (ver SIM-OT-8).

**Impacto concreto:** Quien pide una reparación recorre una hoja y media de campos que casi nunca usa, y decide dos veces si es correctiva.

**Simplificación propuesta:**
- Arriba quedan: Equipo, «Tipo de acción», la descripción («Reparación» o «Mantención solicitada») y Mecánico, este último sólo para quien asigna.
- Las casillas «Reparación» y «Mantención» se muestran ya marcadas según el tipo de acción, como texto («Se pide: Reparación · Cambiar»). Se despliegan sólo si se toca «Cambiar», para el caso «Reparación y mantención».
- Especialidades, trabajos anexos, faena de ejecución, observaciones, fecha y solicitante pasan a una sección plegada «Más datos de la orden (opcional)». Fecha y solicitante siguen precargados.
- Se usa el mismo `OtRequestFields`, que ya sirve a «Editar orden». No hace falta una primitiva nueva.
- El impreso y el Excel conservan las dos casillas del talonario.

**Medición esperada:** De 19 controles a 8 visibles, y el formulario cabe en una pantalla de escritorio. Clics desde la ficha: 3 → 3.

**Conservación:** `F-OT-25`, `F-OT-26` y `F-OT-56`. Todos los campos siguen en la hoja, los opcionales a 1 clic. El servidor valida igual.

#### SIM-NP-1 (S6) — La bandeja de notas tiene cuatro cuadros de búsqueda de texto y dos calendarios sueltos
**Medium · M**

**Dónde:** `/mantencion/notas-pedido`, todos los roles con acceso, en escritorio y móvil.
- `components/mantencion/jefatura/notas-pedido/parts-notes-filters.tsx:74-90,92-100,121-128`
- `lib/services/mantencion/parts-notes/list-filters.ts:122-135`
- Patrón ya adoptado en OT: `components/mantencion/jefatura/ot/ot-list-filters.tsx:113`

**Evidencia:**
```tsx
// «Más filtros»: tres cuadros de texto más
<FilterSearchInput param="solicitante" … />  <FilterSearchInput param="equipo" … />  <FilterSearchInput param="articulo" … />
// en la barra, dos calendarios (en OT la fecha es un solo PeriodControl de rango)
<DatePicker ariaLabel="Creada desde" …/>  <DatePicker ariaLabel="Creada hasta" …/>
```

El cuadro principal dice buscar por «Nota, OT, equipo, solicitante o repuesto». Pero `q` sólo mira la descripción de la línea; no busca por N° de parte, SKU, producto ni cargo (`list-filters.ts:122-135`). Por eso existen los otros tres cuadros.

En total hay 9 controles para 4 dimensiones: 4 cuadros de texto, 3 selectores y 2 calendarios.

Medición: Medición en el navegador con `jefe_mantencion`: la bandeja tiene 35 controles y 139 palabras sobre el pliegue en escritorio, la cifra más alta de las listas del módulo, y 17 en móvil. Captura: `recorrido/15-notas-por-resolver-jefe-desk.png`..

**Impacto concreto:**
- Quien busca «1R-0750» en el cuadro principal no encuentra nada, porque el N° de parte sólo se busca en «Más filtros».
- Hay que adivinar cuál de los cuatro cuadros usar.
- La fecha se elige distinto que en la lista de OT, a una pantalla de distancia.

**Simplificación propuesta:**
- `q` busca también por N° de parte, SKU, nombre de producto y cargo (o patente) de las líneas. El servidor sigue filtrando por faena; sólo se amplía la búsqueda en `list-filters.ts`.
- «Más filtros» queda sólo con «Estado». Al ser su único control, pasa a la barra en las pestañas que lo tienen.
- «Creada desde» y «Creada hasta» pasan a un `PeriodControl mode="range"` con `groupLabel="Creada"` y un solo chip, como «Pedida» en OT (UI-OT-33).

**Medición esperada:**
- Controles de filtro: 5 en vez de 9 (búsqueda, faena, urgencia, período y estado).
- Chips posibles: 1 o 2 en vez de 3 o 4.
- Buscar por N° de parte: 1 campo en vez de 2 clics más 1 campo.

**Conservación:** `F-NP-08`, `F-NP-11`, `F-NP-12` y `F-NP-13`. Se sigue pudiendo buscar por solicitante, equipo, cargo, N° de parte y producto (ahora desde `q`), y siguen el estado exacto y el período.

#### SIM-NP-2 — La ficha de la nota dice dos veces la etapa de cada línea, tres veces la última acción, y siempre «Urgencia: Normal»
**Medium · S**

**Dónde:** `/mantencion/notas-pedido/[id]`, para `supervisor_mantencion`, `jefe_mantencion`, `admin_contrato` y compras.
- `components/mantencion/jefatura/notas-pedido/parts-note-detail.tsx:72,82,148,164-170,183-191`
- `components/mantencion/jefatura/notas-pedido/note-people-line.tsx`
- `components/mantencion/jefatura/notas-pedido/note-history.tsx`
- Comparar con `components/mantencion/jefatura/notas-pedido/ot-parts-overview.tsx:97-99`

**Evidencia:**
```tsx
// por cada línea: una insignia de etapa y, debajo, la cadena con esa misma etapa en negrita
<MetaBadge meta={stageMeta(line.stage, hasWorkOrder)} size="sm" />
<div className="mt-1.5"><LineProgress line={line} usage={hasWorkOrder} /></div>
// en la OT, la misma línea muestra sólo la cadena, o «Rechazado: motivo»
{line.stage === "rechazado" ? <span …>Rechazado: …</span> : <LineProgress line={line} />}
```

La última acción aparece en tres lugares:
- en la línea de personas («Pide: … · Última acción: Pasó a «X» por Y»);
- en «Estado», con su antigüedad;
- en la última fila del «Historial».

Además, «Urgencia» es una fila fija que dice «Normal» en toda nota no urgente.

Medición: Medición en el navegador con `jefe_mantencion`: una nota de una sola línea muestra 8 acciones, 4 en la cabecera y 4 en la línea, con 95 palabras sobre el pliegue. Captura: `tareas-jefatura/t3-jefe-desk-nota-detalle-enviada.png`. UI-NP-7 (2) sigue parcial y cubre la duplicación de las salidas, así que aquí no se repite..

**Impacto concreto:** Quien resuelve una nota de varias líneas lee la etapa dos veces por línea y el mismo cambio en tres lugares, y tarda más en encontrar lo que falta resolver.

**Simplificación propuesta:**
- Mostrar la insignia de etapa sólo cuando la línea no tiene cadena (rechazada), como ya hace la OT.
- Dejar la línea de personas en «Pide: X».
- Mostrar «Urgencia» sólo si la nota es urgente o tiene el equipo detenido.

**Medición esperada:** Por línea, un indicador de etapa en vez de dos. La última acción aparece en 2 lugares en vez de 3. «Datos de la nota» tiene una fila menos en las notas normales.

**Conservación:** `F-NP-30`, `F-NP-32` y `F-NP-33` conservan todos sus datos. El estado, su antigüedad y el autor siguen en «Estado» y en «Historial» (`F-NP-43`).

#### SIM-REG-1 (S1) — El detalle de un registro no lleva al equipo, y su tarjeta lateral dice «Este es el único registro del equipo» porque sólo mira registros firmados
**Medium · S**

**Dónde:** `/mantencion/registros` y `/mantencion/registros/[id]`, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`, en escritorio y móvil.
- `components/mantencion/jefatura/registros/records-table.tsx:115-124`: `VehicleIdentity` sin `href`.
- `components/mantencion/jefatura/registros/record-sections.tsx:61`
- `components/mantencion/jefatura/registros/record-aside.tsx:46-53`
- Subconsulta del lateral: `lib/services/mantencion/records-detail.ts:203-210` (5 filas, sólo `vigente`, sin formularios ni OT).
- Para comparar, sí enlazan `components/mantencion/historial/history-table.tsx:41-46` y `components/mantencion/jefatura/equipos/equipment-table.tsx:155`.

**Evidencia:**
```tsx
// record-aside.tsx:47-48
{detail.history.length === 0 ? (
  <p className="text-sm text-[var(--color-text-muted)]">Este es el único registro del equipo.</p>
```

`vehicleFichaHref` no aparece en ningún archivo de `components/mantencion/jefatura/registros/`.

Medición en el navegador, sobre KA-59 desde MC-CHO-0052, con `jefe_mantencion`: el lateral muestra 5 registros y ninguna OT ni formulario. La ficha del mismo equipo muestra la OT-CHO-0012 que contiene ese registro. Para llegar a la ficha desde el registro hay que ir a Equipos, buscar y abrir: 3 clics en escritorio y 4 toques en móvil. En móvil, `/mantencion/equipos` no tiene búsqueda; hay que filtrar por faena y recorrer 50 tarjetas. Capturas: `consultas/oct-kx-jefe-desk-D1-detalle-registro.png`, `consultas/oct-kx-jefe-mob-F0-equipos-inicio.png`.

**Impacto concreto:** Quien revisa una alerta de salto de lectura o de duplicado decide si observa o anula sin ver los formularios ni las OT anteriores. Hasta que se acumule historia en la plataforma (el corte es el 01-12-2026), casi todos los equipos mostrarán «Este es el único registro del equipo». Es cierto al pie de la letra, pero se lee como «este equipo nunca se mantuvo».

**Simplificación propuesta:**
- Pasar `href={vehicleFichaHref(vehicleId, "mantencion")}` a `VehicleIdentity` en la fila de la lista y en el bloque «Equipo» del detalle, sólo si `canAny(session, ...VEHICLE_FICHA_AREA_PERMISSIONS.mantencion)`. Es el mismo cálculo de `app/(app)/mantencion/registros/historicos/page.tsx:66`. El mecánico no recibe el enlace.
- Rotular el lateral «Otros registros firmados de este equipo», con el vacío «Es el único registro firmado de este equipo en la plataforma.».
- Agregar al pie el enlace «Ver el historial completo de este equipo», que lleva a la ficha y sólo aparece con `view_worksite` o `view_all`.

**Medición esperada:** Del registro a todo lo hecho al equipo: 1 clic, en vez de 3 en escritorio y 4 toques más el recorrido en móvil.

**Conservación:** `F-REG-20`, `F-REG-40` y `F-REG-47` siguen. El lateral sigue con 5 registros. El servidor sigue filtrando como hoy.

#### SIM-REG-2 (S9) — El detalle de un registro reparte en 7 a 9 tarjetas datos que caben en 5 o 6, y tres de ellas suelen ser relleno
**Medium · M**

**Dónde:** `/mantencion/registros/[id]`, todos los roles con acceso, en escritorio y móvil.
- `components/mantencion/jefatura/registros/record-sections.tsx:54-284`
- `components/mantencion/jefatura/registros/record-aside.tsx:16-67`
- `app/(app)/mantencion/registros/[id]/page.tsx:66-142`

**Evidencia:**
- **Preventiva (7 tarjetas):** 4 en la columna principal (Equipo, Datos del registro, Resultado de la pauta, Notas del mecánico) y 3 en el lateral (Fotos de respaldo, Observaciones si hay, Historial del equipo).
- **Correctiva (9 tarjetas):** 6 en la columna principal (Equipo, Datos del registro, Trabajo realizado, Trabajos y repuestos, Taller, Conductores de las últimas 24 h) y las mismas 3 del lateral.
- **Corrige el mapa de partida:** el lateral tiene 3 bloques, no 4. «Firma» salió con UI-REG-14, pero el `aria-label` sigue diciendo «Fotos, firma, observaciones e historial» (`record-aside.tsx:16`).
- **Relleno:**
  - «Notas del mecánico» muestra «—» (`record-sections.tsx:180`).
  - «Conductores…» muestra «Sin conductores declarados.» (`:278`).
  - «Taller» de una correctiva que no pasó por taller muestra «No pasó por taller» y 2 campos vacíos (`:241-253`).
  - Cada trabajo sin repuestos repite «No se usaron repuestos.» (`:219`).
- **Repetido:** «Equipo» repite código, patente y faena (`:59-67`), que ya están en el título `{tipo} · {código} · {patente}` y en la descripción `{folio} · {faena}` (`page.tsx:67-68`).

Medición en el navegador con `jefe_mantencion`:
- Correctiva por revisar: 7 controles en la cabecera, 154 palabras sobre el pliegue en escritorio y 55 en móvil.
- Preventiva observada: 215 palabras sobre el pliegue en escritorio.
- Capturas: `recorrido/30-registro-correctivo-pendiente-jefe-desk.png`, `recorrido/32-registro-preventivo-observado-jefe-desk.png`.
- - Correctiva por revisar (`jefe_mantencion`): 8 secciones y 1.334 px en escritorio, 2.863 px en móvil (3,4 pantallas).
- Preventiva: 6 secciones, 1.221 y 2.801 px.
- La tarjeta «Equipo» lleva siempre la ayuda «Como estaba en la ficha al firmar; editarla después no cambia el registro.».
- Captura: `tareas-jefatura/det-reg-pendiente-correctiva-jefe-desk-completa.png`.

**Impacto concreto:** El revisor tiene que recorrer 7 a 9 cajas para encontrar lo que decide: alertas, ítems no realizados y fotos. En la mayoría de los registros, tres de esas cajas no dicen nada.

**Simplificación propuesta:**
- Fundir «Equipo» y «Datos del registro» en una tarjeta «Registro». Sin código, patente ni faena, que siguen en el título. Con la línea «Tipo · Marca y modelo · Año, como estaba en la ficha al firmar».
- Mostrar «Notas del mecánico» sólo si hay notas.
- «Conductores de las últimas 24 h» pasa a ser un `DetailItem` dentro de «Trabajo realizado».
- Mostrar «Taller» sólo si hay ingreso o novedades. Si no, una línea «No pasó por taller» dentro de «Trabajo realizado».
- Corregir el `aria-label` a «Fotos, observaciones e historial».

**Medición esperada:** La preventiva baja de 7 a 5 o 6 tarjetas y la correctiva de 9 a 6 o 7. `record-sections.tsx` baja de 287 líneas a unas 240.

**Conservación:** `F-REG-40` a `F-REG-44` conservan todos sus datos en pantalla. El PDF (`F-REG-35`) no cambia.

#### SIM-HIS-3 (S1, S6) — Pedir «octubre» cuesta 17 clics en el Historial y 1 o 2 en la ficha y en Registros: la familia usa tres controles de período
**Medium · M**

**Dónde:** `/mantencion/registros/historicos`, con su vista «Formularios»; `/mantencion/registros`; `/flota/[id]/mantencion`. Todos los roles de jefatura, en escritorio y móvil.
- `components/mantencion/historial/history-filters.tsx:121-122,134-140`: `SegmentedControl` «12 meses · Todo · Rango» más dos `DatePicker`.
- `components/mantencion/jefatura/registros/historical-filters.tsx:61-62`: dos `DatePicker` siempre visibles.
- `app/(app)/mantencion/registros/page.tsx:159`: `PeriodControl mode="range"`.

**Evidencia:** Medición en el navegador con los 4 roles, para «Encontrar todo lo que se le hizo a un equipo en octubre»:

| Camino | Clics | Resultado (equipos KA-59, KCH-134 y QA-LK-X1) |
|---|---|---|
| Ficha → «Mes pasado» | 3 en escritorio, 4 en móvil | Lleva al Historial con el mes: 1 / 0 / 30 (2 páginas) |
| Historial a mano | **17**: buscar, «Rango», abrir «desde», 10 veces «mes siguiente» desde dic-2025, día 1, abrir «hasta», mes anterior, día 31 | 1 / 0 / 30 |
| Registros con `PeriodControl` | 3 o 4, contando el cambio a «Todos» de quien revisa | 2 / 3 / 0 |

Capturas: `consultas/oct-kx-jefe-desk-H2-historial-octubre.png`, `consultas/oct-kx-jefe-desk-R2-registros-octubre.png`, `consultas/oct-srcj-jefe-desk-1-ficha.png`.

Además, «Hecho por» filtra a la persona en Registros (`records-filters.tsx:66,107`) y si el taller es interno o externo en el Historial (`history-filters.tsx:81`).

**Impacto concreto:** La pregunta más común de la consulta, «qué se le hizo en tal mes», cuesta casi seis veces más en la pantalla que existe para eso que en la de al lado. Las tres pantallas hablan de período y de «Hecho por» con controles y significados distintos.

**Simplificación propuesta:**
- El período del Historial y de su vista «Formularios» pasa a `PeriodControl mode="range"` con `groupLabel="Período"`, con los atajos «12 meses» y «Todo» y la grilla de meses. Es el mismo control de Registros y de la lista de OT.
- El chip y el `aria-label` «Hecho por» del Historial pasan a «Taller» («Interno» o «Externo»). El parámetro de URL ya se llama `taller`.

**[reabre UI-HIS-4]:** UI-HIS-4 (A) decidió seguir la regla de período de `DESIGN.md`, que asigna `SegmentedControl` a las «ventanas móviles» de Mantención. Pero el Historial no pregunta por una ventana móvil; pregunta por un mes o un rango de calendario. Es la fila «Período de calendario» de la tabla de `DESIGN.md`, que corresponde a `PeriodControl`. Medido, el segmento cuesta 17 clics contra 2.

**Medición esperada:** Octubre en el Historial cuesta 2 clics («Elegir período» → «Oct»), en vez de 17. Un solo control de período en las tres pantallas.

**Conservación:** `F-HIS-11`, `F-HIS-28` y `F-REG-16` siguen. «12 meses», «Todo» y el rango libre quedan como atajos del mismo control.

#### SIM-EQ-1 (S10) — Equipos e importadores repiten la misma frase seis veces, cuatro de ellas desactualizadas, y el importador antepone cinco textos a un asistente de tres pasos numerados
**Medium · S**

**Dónde:** `/mantencion/equipos`, el diálogo «Agregar equipos», `/mantencion/equipos/importar` y `/mantencion/equipos/incorporar`, para `jefe_mantencion`, en escritorio y móvil.
- `app/(app)/mantencion/equipos/page.tsx:117-128`
- `components/mantencion/jefatura/equipos/add-equipment-button.tsx:50-53`
- `components/mantencion/jefatura/equipos/equipment-table.tsx:122-126`
- `components/mantencion/jefatura/equipos/equipment-import-panel.tsx:104-108,113,118,128`
- `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:310`

**Evidencia:**
```
equipos/page.tsx:119                 …en Mantención. Sólo falta su marca y su pauta.
add-equipment-button.tsx:51-52       …sólo falta elegir su marca y su pauta.   (×2)
equipment-table.tsx:124              …en la flota: sólo falta elegir su marca y su pauta.
equipment-import-panel.tsx:105       En «Incorporar desde la flota» sólo eliges su marca y su pauta.
fleet-incorporation-panel.tsx:310    Elige su marca, su unidad y su pauta…   // la única que menciona la unidad
```

La pantalla de destino pide cuatro datos (marca, unidad, pauta y lectura opcional), y cuatro de los seis textos prometen dos.

En `/importar`, antes de subir el archivo hay cinco textos permanentes: un callout, la descripción de la tarjeta, dos pistas de paso y la del dropzone. Después de elegir el archivo, «nada se guarda hasta que confirmes» aparece por segunda vez.

Medición en el navegador con `jefe_mantencion`:
- `/mantencion/equipos/importar`: 5 párrafos de ayuda sobre el pliegue en escritorio y 6 en móvil, con 116 y 129 palabras. El paso 1 queda bajo el pliegue a 390 px.
- `/mantencion/equipos`: 288 palabras sobre el pliegue, la lista más cargada del módulo.
- Capturas: `recorrido/43-equipos-importar-jefe-desk.png`, `recorrido/43-equipos-importar-jefe-mob.png`, `recorrido/41-equipos-jefe-desk.png`.

**Impacto concreto:** El texto promete menos trabajo del que hay, y en el teléfono la ayuda empuja el primer paso fuera de la pantalla.

**Simplificación propuesta:**
- Una sola constante: «Elige marca, unidad y pauta; el resto viene de la flota.», usada en el diálogo, el estado vacío y el callout «Falta completar».
- En `/importar`, borrar el `Callout` (`:104-106`), la descripción de la tarjeta (`:107`) y la pista del paso 3 (`:128`). Se quedan los títulos numerados y las dos pistas con reglas que no son obvias: lo que trae la plantilla, y que lo que se deja en blanco no se toca.
- Fundir en el callout «Falta completar» de `app/(app)/mantencion/equipos/page.tsx:117-128` las dos líneas sobre la flota, que llevan al mismo `/incorporar`: «N vehículos de la flota no están en Mantención (M necesitan un arreglo en Flota). [Incorporar desde la flota]».

**Medición esperada:**
- `/importar`: 2 textos permanentes en vez de 5, y el paso 1 sobre el pliegue en móvil.
- `/equipos`: un aviso menos sobre el pliegue.

**Conservación:** `F-EQ-05`, `F-EQ-06`, `F-IMP-01` a `F-IMP-06`. Ningún paso, control ni puerta se quita.

#### SIM-EQ-4 (S10) — Para incorporar un vehículo bloqueado hay que arreglarlo en Flota, en un diálogo de cuatro pestañas que exige un dato de Combustible
**Medium · M**

**Dónde:** `/mantencion/equipos/incorporar` → «Corregir en Vehículos» → `/flota/[id]/flota` → «Editar vehículo». Afecta a `jefe_mantencion`, en escritorio y móvil.
- `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:338-343,406`

**Evidencia:** Medición en el navegador con `jefe_mantencion`:
- Los 5 candidatos estaban bloqueados: «No tiene código interno» o «La patente … no es válida: corrígela en Vehículos».
- Para corregir una patente: «Corregir en Vehículos», «Editar vehículo», escribir la patente y «Guardar». El guardado **falla** y salta a la pestaña «Combustible» con «Selecciona al menos un producto compatible». Hay que marcar el producto, guardar otra vez y volver con «Atrás».
- En total son 7 clics antes de poder incorporar, que son 2 clics más.
- Capturas: `tareas-jefatura/t7-jefe-desk-incorporar-5-invalidos.png`, `tareas-jefatura/t7-jefe-desk-guardado-bloqueado-por-combustible.png`.

**Impacto concreto:** Incorporar un vehículo cuesta 9 clics en vez de 2, y obliga a llenar un dato de Combustible que no tiene que ver con Mantención. Quien no sabe qué producto marcar abandona, o marca uno al azar: un dato equivocado en otro módulo.

**Simplificación propuesta:**
- «Corregir en Vehículos» abre un diálogo que edita sólo el código interno y la patente, con la misma acción de servidor de identidad de Flota.
- El requisito de productos de Combustible sigue aplicándose al guardar la pestaña «Combustible», no al corregir la identidad.
- El cambio toca a Flota (servidor), así que requiere confirmar que la regla de productos no tenga que valer en cualquier guardado del vehículo.

**Medición esperada:** 4 clics para corregir y 2 para incorporar, 6 en total en vez de 9, sin salir de `/mantencion/equipos/incorporar`.

**Conservación:** `F-IMP-06` a `F-IMP-10`. Los permisos de Flota (`admin:fleet_vehicles`) y su auditoría no cambian.

#### SIM-FIC-1 (S1) — En la ficha del equipo, la misma OT aparece dos veces: en la línea de tiempo y en la tarjeta «Órdenes de trabajo»
**Medium · M**

**Dónde:** `/flota/[id]/mantencion`, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`.
- `components/mantencion/jefatura/equipos/equipment-life-section.tsx:300-308`
- `lib/services/mantencion/work-sources/load.ts:60-70`
- `lib/services/mantencion/work-sources/order-rows.ts:62`

**Evidencia:** `loadEquipmentTimeline` incluye las OT que ya entraron a taller como filas de origen «Orden de trabajo». Debajo, `EquipmentWorkOrdersSection` lista todas las OT del equipo con estado, ingreso → salida, días y rendimiento.

En el navegador, sobre KA-59: la línea de tiempo muestra OT-CHO-0012 como una entrada y absorbe sus 2 registros; la tarjeta «Órdenes de trabajo» la lista otra vez. La ficha tiene 7 tarjetas y 17 párrafos de ayuda en total. Captura: `recorrido/52-ficha-equipo-mantencion-jefe-desk.png`.

S1 queda **parcial**. Hay seis caminos al historial de un equipo, y cada uno responde una tarea distinta: la ficha, el Historial, Registros, el lateral del registro, la ficha del Panel y la hoja de la PWA. Por eso no se propone fundirlos. Lo que se puede evitar son tres cosas:
- cifras distintas sin explicación (SIM-HIS-1 y SIM-HIS-3);
- dos callejones sin salida (SIM-REG-1);
- esta OT duplicada.

Los topes también difieren: 10 en la ficha y en la PWA, 5 en el lateral y 25 por página en las listas.

**Impacto concreto:** Quien cuenta «lo que se le hizo» cuenta la OT dos veces: en el pie «Mostrando 10 de N» y en la tarjeta. La misma ficha tiene dos listas de OT con datos distintos.

**Simplificación propuesta:** La línea de tiempo de la ficha oculta las filas de OT cuando se dibuja la tarjeta «Órdenes de trabajo», con la leyenda «Formularios y registros firmados; las órdenes de trabajo están debajo.». Para quien no ve OT, se queda como hoy.

Atención: el total de la ficha dejaría de coincidir con el del Historial. Por eso la leyenda lo dice, y el enlace «Ver todo el historial de este equipo» sigue llevando al conjunto completo.

**Medición esperada:** Cada OT aparece una vez en la ficha. La línea de tiempo deja libres las entradas que hoy ocupan las OT, de las 10 que muestra.

**Conservación:** `F-FIC-15` y `F-FIC-17` siguen. Ninguna OT ni ningún registro deja de verse en la ficha.

#### SIM-APP-1 — Marcar la pauta cuesta dos toques por sección, y el segundo («Listo · seguir») no agrega ningún dato
**Medium · S**

**Dónde:** `/m/mantencion`, paso «Pauta» de la preventiva, para `mecanico` (y `supervisor_mantencion` y `jefe_mantencion`, que usan la app), a 390×844.
- `components/mantencion/app/step-pauta.tsx:38-122`: la cabecera de cada sección está en `:62-70` y el botón «Listo · cerrar/seguir» en `:109-111`.
- `lib/mantencion/client/flow.ts:169-191`: `mark` abre la sección siguiente al terminar una, pero `markGroup` («Todo realizado») no lo hace.
- Pautas sembradas en producción: `lib/services/mantencion/pautas-preventivas/seed.ts:99-101` crea un solo grupo, «Lista de verificación», con 37 ítems (maquinaria) o 48 (camiones).

**Evidencia:**
```ts
// step-pauta.tsx:111 — el botón que cierra la sección
<button … onClick={() => dispatch({ type: "toggleGroup", group: index })}>Listo · cerrar {group.group}</button>
```
Medición en el navegador con `mecanico`, pauta de 53 ítems en 6 secciones:
- La preventiva completa cuesta **21 toques**. **12** son de la pauta: 6 × «Todo realizado en X (N)» y 6 × «Listo · seguir con Y».
- La sección abierta mide 2.370 px y muestra 20 controles sobre el pliegue.
- Capturas: `app/preventiva-mecanico-mob-03-pauta-grupo-abierto.png`, `-05-pauta-grupo-completo.png`, `-06-pauta-completa.png`.

Con la pauta de un solo grupo que usa producción, la cabecera «Lista de verificación · 37/37» y «Listo · cerrar Lista de verificación» no sirven para nada, y «Todo realizado en Lista de verificación (37)» suena a nombre de sistema cuando es la pauta entera.

**Impacto concreto:** En la tarea más frecuente del mecánico, la mitad de los toques de la pauta son confirmaciones vacías, en una pantalla larga y con guantes.

**Simplificación propuesta:**
- `markGroup` abre la siguiente sección pendiente, como ya hace `mark`. Si en la sección quedan ítems «No realizado» sin motivo, la sección no se cierra, para no esconder la corrección.
- Se quita el botón «Listo · seguir». La cabecera de cada sección sigue abriendo y cerrando a mano.
- Con `groups.length === 1`, la lista se dibuja plana, sin cabecera ni botón de cierre, con «Marcar los 37 ítems como realizados» arriba y «Después corrige solo lo que no se hizo o no aplica.» debajo.
- Se mantiene la marca obligatoria de cada ítem y el motivo de cada «No realizado».

**Medición esperada:**
- Pauta de 6 secciones: 6 toques en vez de 12; la preventiva baja de 21 a 15.
- Pauta de 1 sección (producción): 1 toque en vez de 2, y 3 elementos menos en pantalla.

**Conservación:** `F-APP-46` conserva todas las marcas, los motivos y los atajos de motivo.

#### SIM-APP-2 — En el inicio de la app, la lista de órdenes empieza en y=841 de 844, y 6 de las 14 OT no piden nada al mecánico
**Medium · M**

**Dónde:** inicio de `/m/mantencion`, para `mecanico`, a 390×844.
- `components/mantencion/app/home-screen.tsx`
- `components/mantencion/app/home-lists.tsx:13-31,33-66`
- `components/mantencion/app/ot-lists.tsx`
- `lib/mantencion/client/fleet-view.ts:161` (`dueRows(rows, limit = 5)`)

**Evidencia:** Medición en el navegador con `mecanico1`:
- El inicio mide 3.414 px, unas 4 pantallas. El encabezado fijo ocupa 204 px, el 24 % de la pantalla.
- Hay 30 controles en total, y 8 sobre el pliegue.
- El orden es: banner de observaciones, «Nuevo registro», «Historial de un equipo», «Repuestos», «Le toca mantención» y, en **y=841**, «Órdenes de trabajo». Después vienen «Equipo en taller» (y≈2.920) y «Mis últimos registros» (y≈3.060).
- De las 14 OT, 6 están «Por recibir» o «Por conformidad». Su hoja sólo trae datos y «Cerrar», pero se muestran igual que las 8 que sí piden acción. Las 14 tarjetas suman 266 palabras, el 68 % del texto del inicio.
- «Le toca mantención» se corta en 5 equipos sin decir que hay más (`dueRows`).
- Capturas: `app/inicio-mecanico-mob-01-pliegue.png`, `app/hoy-mecanico-mob-02-scroll640.png` a `-06`, `app/ot-mecanico-mob-04-por-conformidad.png`.

**Impacto concreto:** Para ver «qué me toca hoy», el mecánico tiene que bajar dos pantallas y separar a ojo las OT que le piden algo de las que esperan a otros. Si tiene 12 equipos vencidos, cree que son 5.

**Simplificación propuesta:**
- Las OT que esperan acción del mecánico («Asignada» y «En taller») pasan a ser el primer bloque, justo bajo «Nuevo registro».
- «Por recibir» y «Por conformidad» se pliegan en «Esperando a otros (6)», con el mismo `Fold` que ya usa «Cerradas recientes».
- «Le toca mantención» muestra su total («Le toca mantención · 12») y termina en «Ver los 12 equipos», que abre el paso «Equipo» ya ordenado.
- No cambia ningún dato del servidor ni de la cola del teléfono.

**Medición esperada:**
- La primera OT con acción queda sobre el pliegue (hoy está en y=841).
- Unas 110 palabras menos en el primer recorrido, porque las 6 tarjetas pasivas quedan plegadas.
- Ver todos los equipos que tocan: 1 toque más (hoy no se puede).

**Conservación:** `F-APP-27`, `F-APP-28` y `F-APP-29`. Todas las OT siguen en el inicio; las pasivas quedan a 1 toque.

#### SIM-APP-3 — En la hoja de una OT «En taller», las 5 acciones empiezan en y=1.368, con el mismo peso, y la salida deja tocar el botón aunque esté bloqueada
**Medium · M**

**Dónde:** la hoja de OT de `/m/mantencion`, para `mecanico`, a 390×844.
- `components/mantencion/app/ot-sheet.tsx:183-249`
- `components/mantencion/app/dialog.tsx:364` (`Sheet`)
- `components/mantencion/app/done-screen.tsx`: el texto final de la correctiva ligada a una OT.

**Evidencia:**
```tsx
ot-sheet.tsx:243-247  btns wide: Registrar correctiva · Registrar preventiva · Marcar ítems Sí / No (n) · Cambiar entrega estimada   +   btnp: Registrar salida de taller
```
Medición en el navegador:
- La hoja «En taller» mide 1.708 px. Sobre el pliegue sólo hay 2 controles («Cerrar» e «Historial del equipo») y 76 palabras de datos. Las 5 acciones empiezan en y=1.368.
- Al intentar la salida con bloqueos, la caja amarilla ya lista los 2 pendientes. Aun así, el primario se puede tocar y repite el primer bloqueo como error.
- Destrabar la salida cuesta 21 toques en 5 pantallas: ítems, la correctiva ligada, volver al inicio, reabrir la OT y la salida.
- Al guardar la correctiva ligada, la app dice «Cuando termines todo, ciérrala desde “Órdenes de trabajo”». El mecánico no cierra OT: registra la salida, y la OT queda «Por recibir».
- Capturas: `app/ot-mecanico-mob-06-en-taller-pliegue.png`, `-07-en-taller-abajo.png`, `app/salida-taller-mecanico-mob-01-bloqueos.png`, `-02-intento-con-bloqueos.png`, `-07-correctiva-desde-ot-guardado.png`.

**Impacto concreto:** El mecánico no ve qué sigue sin bajar dos pantallas. «Cambiar entrega estimada», que se usa poco, pesa lo mismo que «Marcar ítems». Además, una pantalla le da una instrucción que no puede cumplir, y puede creer que su trabajo quedó incompleto.

**Simplificación propuesta:**
- La acción de la etapa («Registrar ingreso a taller» o «Registrar salida de taller») va en un pie fijo de la hoja. Requiere un `footer` en el `Sheet` de la app (`dialog.tsx:364`).
- Mientras haya bloqueos, el pie dice «Te falta: marcar 2 ítems · registrar el trabajo», y cada bloqueo es un enlace que abre ese paso. Esto reemplaza al botón primario que falla.
- «Registrar correctiva» y «Registrar preventiva» se agrupan bajo «Registrar el trabajo». «Marcar ítems Sí / No (n)» queda visible. «Cambiar entrega estimada» pasa a ser un enlace dentro del bloque «Entrega».
- El texto final cambia a «Cuando termines, registra la salida de taller desde la orden.».

**Medición esperada:**
- La acción principal queda siempre visible, en y≈780.
- Destrabar la salida baja de 21 toques a unos 18: los bloqueos abren su paso directamente, sin volver al inicio ni reabrir la OT.
- Sobre el pliegue: 2 controles más 1 fijo, en vez de 2.

**Conservación:** `F-APP-59`, `F-APP-60`, `F-APP-62` y `F-APP-65`. Ninguna acción desaparece y el servidor valida la salida como hoy.

#### SIM-APP-4 (S8) — El mismo dato se nombra y se pinta distinto en la app y en la web: «Anulado» ámbar contra rojo, tres textos para una línea que llegó, y siete redacciones de «Por enviar»
**Medium · M**

**Dónde:** el inicio, «Mis notas», la hoja de OT y «Registro guardado» de `/m/mantencion`, frente a la web de jefatura.
- `components/mantencion/app/home-lists.tsx:69,73`
- `lib/mantencion/client/ot-model.ts:230-248` (`partStatusText`)
- `lib/mantencion/client/parts-notes-model.ts:88-102` (`noteLineText`)
- `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:315-318` (`stageMeta`)
- `components/mantencion/jefatura/registros/records-table.tsx:62`
- `app/(mecanico)/mant-app.css:154-168`

**Evidencia:**
```ts
ot-model.ts:245             en_bodega → "Llegó · 2 disponibles" / "Usado 1 de 2"          tone: "success"
parts-notes-model.ts:95-100 en_bodega → "Llegó 2 de 5"                                      tone: complete ? "success" : "info"
parts-notes-format.ts:316   en_bodega parcial → "Llegó una parte"                          variant: "signal"
home-lists.tsx:69           <span className="pill pend">Anulado</span>                      // ámbar, igual que «Por enviar»
records-table.tsx:62        <Badge variant="danger" size="sm">Anulado</Badge>               // rojo
```
- En el navegador, «Por enviar» aparece con 7 redacciones distintas, desde «N registros por enviar» en el encabezado hasta «Pedido guardado en el teléfono. Se envía cuando haya señal.» en la hoja de OT. Ese último aviso sigue en pantalla después de que el pedido ya llegó.
- La pastilla «Por enviar» (amarillo con borde) y «Enviada» (naranja relleno) casi no se distinguen.
- La web cuenta lo que falta de una nota («1 de 3 pendientes»), y la app cuenta lo que llegó («Llegaron 2 de 3»).
- Capturas: `app/offline-mecanico-mob-05` a `-09`, `app/nota-pedido-mecanico-mob-06-tras-enviar-ot.png`, `app/hoy-mecanico-mob-92-mis-notas.png`.
- UI-APP-9 y UI-NP-13 dejaron una sola fuente para los estados de OT y de nota, y en eso coinciden. Lo de arriba quedó fuera de esa regla.

**Impacto concreto:**
- El mecánico puede leer un registro anulado como pendiente de envío.
- Una línea que llegó a medias se ve verde o azul en el teléfono y naranja en la web; dos personas hablan de la misma línea con palabras distintas.
- Un aviso de «se envía cuando haya señal» que no desaparece le hace dudar de si el pedido llegó.

**Simplificación propuesta:**
- Una sola `lineStageText(line, { hasWorkOrder })` en `lib/mantencion/parts-note-status.ts`, que devuelva rótulo, detalle y tono. La usan la hoja de OT, «Mis notas» y la web. La llegada parcial se rotula «Llegó una parte» en `signal` (UI-NP-13); la hoja de OT agrega «n disponibles» como detalle.
- «Anulado» pasa a `.dtag.t-danger` en `PillFor`.
- Un solo texto para lo guardado sin enviar, en `lib/mantencion/client/flow-text.ts`: «Guardado en el teléfono · se envía solo». El aviso de la hoja de OT se borra en cuanto llega el folio.
- `.pill` queda sólo para estados de envío, y la pastilla «Por enviar» pasa a gris con borde.

**Medición esperada:** Un texto y un tono por estado en las dos superficies. Toques: sin cambio.

**Conservación:** `F-APP-30`, `F-APP-66` y `F-APP-71`. La prueba `components/__tests__/mantencion-paridad-estados.test.ts` se extiende a estas tres fuentes.

#### SIM-TRV-1 (S5) — La app y el PC tienen dos copias de la lógica de repuestos de bodega y de cantidades, y ya se comportan distinto
**Medium · M**

**Dónde:** el registro de una correctiva con repuestos, en la app (`mecanico`, `supervisor_mantencion`, `jefe_mantencion`) y desde la OT en el PC (`supervisor_mantencion`, `jefe_mantencion`).
- `lib/mantencion/client/ot-model.ts:285-329`, frente a `components/mantencion/jefatura/notas-pedido/record-stock-parts.ts:21-101`.
- `usePartKeys` está copiado en `components/mantencion/app/trabajo-jobs.tsx:145-160` y en `components/mantencion/jefatura/ot/record/record-step-trabajo.tsx:53-68`.
- `STEP_TITLES` se vuelve a declarar en `components/mantencion/jefatura/ot/record/ot-record-sheet.tsx:34-41`, aunque ya existe en `lib/mantencion/client/flow-text.ts:14-21`.
- Hay dos `parseQuantity`: `lib/mantencion/quantity.ts:20`, estricto, y `lib/mantencion/client/flow-validate.ts:152`, laxo.

**Evidencia:**
```
ot-model.ts:323-329          addStockLine: SIEMPRE agrega otra línea
record-stock-parts.ts:60     addStockPart: si ya hay una línea de esa reserva, le suma 1
trabajo-jobs.tsx:134         "+ {item.name} · {qtyText(free)} disp."                       // sin unidad
available-part-chips.tsx:29  "{part.name} · {quantityWithUnit(remaining, part.unit)} disp."   // con unidad
flow-record.ts:46            too_big → "Un texto es demasiado largo: acórtalo."               // también cuando lo que se pasó es la cantidad
```
S5 queda **parcial**. La lógica de estado y validación ya es común: `flowReducer`, `validateStep`, `validateAll`, `buildRecord` y `checkEntryReading`. Lo que no se comparte es la presentación, y eso es una decisión correcta, porque la app tiene tokens y tipografía propios. El problema son estas pocas funciones puras duplicadas.

**Impacto concreto:**
- Si el mecánico toca dos veces el chip de un repuesto reservado, la app le deja dos líneas y el PC una línea con cantidad 2.
- Con un repuesto en litros, la app dice «2 disp.» sin unidad.
- Con una cantidad mayor a 100.000, la app avisa «Un texto es demasiado largo» y no nombra la cantidad.
- Cada cambio de regla hay que hacerlo en dos lugares, y ya divergió.

**Simplificación propuesta:**
- Llevar `isStockPart`, `leftByAllocation`, `addStockLine` (que suma 1 a la línea existente) y `capStockQuantity` a `lib/mantencion/client/stock-lines.ts`, sin React. La app y el PC usan esas mismas funciones.
- `usePartKeys` pasa a `lib/hooks/use-part-keys.ts`.
- El PC importa `STEP_TITLES` y el rótulo del pie desde `flow-text.ts`.
- `invalidPart` usa el `parseQuantity` de `quantity.ts`, y se borra la copia de `flow-validate.ts`.
- `firstIssueMessage` decide el mensaje según el campo: para `quantity`, «La cantidad es demasiado grande.».
- `record-step-trabajo.tsx` (305 líneas) se divide: `RecordStepPauta` pasa a `record-step-pauta.tsx`.

**Medición esperada:** Sin cambio de toques. Un solo comportamiento ante el doble toque, la unidad visible en la app y un mensaje de error que nombra el campo.

**Conservación:** `F-APP-48`, `F-APP-56`, `F-APP-70`, `F-RPC-07` y `F-RPC-10`. El contrato del servidor (`lib/mantencion/contracts/records.ts:63`) no cambia.

#### SIM-TRV-3 — Doce descripciones de `PageHeader` repiten el título, y los estados vacíos usan tres patrones distintos
**Medium · S**

**Dónde:** las páginas de jefatura de Mantención, para todos los roles, en escritorio y móvil.

| Página | Título | Descripción |
|---|---|---|
| `app/(app)/mantencion/equipos/page.tsx:88` | Equipos | «Estado de mantención de cada equipo.» |
| `app/(app)/mantencion/pautas/page.tsx:31` | Pautas | «Qué revisa el mecánico en cada intervalo.» |
| `app/(app)/mantencion/notas-pedido/page.tsx:121` | Notas de pedido | «Repuestos que se piden para las órdenes de trabajo y para las faenas.» |
| `app/(app)/mantencion/ot/page.tsx:124` | Órdenes de trabajo | «Reparaciones y mantenciones pedidas al taller, desde la solicitud hasta la recepción en faena.» |
| `app/(app)/mantencion/registros/page.tsx:152` | Registros firmados | «Revisa, observa o anula lo que firmaron los mecánicos.» |
| `app/(app)/mantencion/equipos/importar/page.tsx:19` | Importar equipos | «Carga equipos y sus lecturas iniciales desde una planilla de Excel.» |
| `app/(app)/mantencion/registros/historicos/importar/page.tsx:20` | Importar respuestas de formularios | «Sube el Excel de respuestas de Google Forms.» |
| `app/(app)/mantencion/ir/page.tsx:40` | Buscar un folio | «Lleva a una orden de trabajo, un registro firmado o una nota de pedido por su folio.» |

Además repiten el título `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:90` (117 caracteres), `app/(app)/mantencion/registros/historicos/page.tsx:78` (134), `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:308` (155) y `app/(app)/mantencion/panel/hoy-tab.tsx:318` (84).

Para los estados vacíos hay tres patrones:
- 31 `EmptyState`;
- 25 frases vacías escritas como `<p>` atenuado, por ejemplo «Sin trabajos correctivos en el período.»;
- 3 `emptyMessage` de gráficos.

Además, «Este equipo aún no tiene …» aparece con tres redacciones distintas: `components/mantencion/historial/equipment-timeline.tsx:154`, `components/mantencion/jefatura/equipos/equipment-life-section.tsx:82,214` y `app/(app)/flota/[id]/mantencion/page.tsx:75`.

**Evidencia:** En el navegador, los vacíos con párrafo explicativo aparecen en:
- `/mantencion/notas-pedido` «En recepción»: «No hay notas esperando su recepción» más «Aquí quedan las notas con orden de compra emitida…»;
- «Por conciliar», con el mismo patrón;
- el aviso verde «Ninguna nota lleva más de 2 días en su estado.».

Capturas: `recorrido/17-notas-en-recepcion-jefe-desk.png`, `recorrido/19-notas-por-conciliar-jefe-desk.png`, `recorrido/15-notas-por-resolver-jefe-desk.png`. Las descripciones del encabezado se ven en todas las capturas de `recorrido/`.

**Impacto concreto:** Cada pantalla gasta una línea en decir lo que ya dice su título. Los vacíos se ven distintos de una pantalla a otra, y los avisos de «nada que avisar» compiten con los que sí avisan.

**Simplificación propuesta:**
- Borrar las 12 descripciones de la tabla. Se quedan las de «Nuevo equipo» y «App del mecánico», que agregan una regla que el título no dice.
- Mover a `EmptyState` (`components/ui/empty-state.tsx`) los 25 vacíos de bloque. Los vacíos de celda siguen en línea.
- Usar una sola redacción: «Este equipo aún no tiene {X}.».
- Quitar el aviso verde «Ninguna nota lleva más de 2 días en su estado.». La franja de antigüedad ya se reduce a una línea cuando no hay atrasos.

**Medición esperada:** Una línea menos bajo el título en 12 pantallas y un solo aspecto para los vacíos. Clics: sin cambio.

**Conservación:** No cambia ninguna función. Los vacíos conservan su texto y su acción (`F-OT-20`, `F-NP-22`, `F-REP-07` y los estados vacíos de cada superficie).

### Low

#### SIM-NAV-2 (S11) — «Configuración» enlaza al mismo destino que su primer hijo, queda bajo el pliegue del menú móvil, y su catálogo no nombra dos de sus cinco pestañas
**Low · S**

**Dónde:** el menú lateral de `jefe_mantencion`, en escritorio y móvil.
- `modules/mantencion-equipos/manifest.ts:164`
- `components/layout/nav-items.ts:56-58`
- `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:91-92`
- `app/(app)/mantencion/configuracion/page.tsx` (redirige a `/mantencion/pautas`)

**Evidencia:**
- El padre «Configuración» y el hijo «Pautas» llevan los dos a `/mantencion/pautas`.
- En el cajón móvil, «Configuración» y sus tres hijos quedan bajo el pliegue.
- «Marcas, talleres y tipos» deja fuera «Conductores» y «Aceites», que son dos de sus cinco pestañas.
- «App del mecánico» (`/mantencion/dispositivos`) es una tarjeta con 25 palabras.
- El diálogo «Instalar la app» existe en tres lugares: Equipos, «App del mecánico» y TI › Apps.
- Capturas: `consultas/nav-jefe-desk-menu.png`, `consultas/nav-jefe-mob-menu-mantencion-fin.png`, `recorrido/49-dispositivos-jefe-desk.png`.

S11 queda **parcial**. «Catálogo de repuestos» ya quedó junto a «Notas de pedido» (UI-NAV-1, hecho). No conviene fusionarlo con los catálogos de Mantención, porque tienen permisos, interruptores de módulo y roles distintos.

**Impacto concreto:** El mismo destino aparece dos veces en el menú, y el rótulo del catálogo no deja encontrar conductores ni aceites.

**Simplificación propuesta:**
- «Configuración» pasa a ser un encabezado de grupo que sólo despliega sus hijos, sin enlace propio.
- «Marcas, talleres y tipos» pasa a llamarse «Catálogos: marcas, talleres, conductores, tipos y aceites». La versión corta del menú es «Catálogos».

**Medición esperada:** Una entrada de menú duplicada menos. Llegar a «Conductores» desde el menú: 2 clics, sin adivinar.

**Conservación:** `F-NAV-08` a `F-NAV-12`, `F-CFG-01` a `F-CFG-07`. Las rutas no cambian.

#### SIM-PAN-6 (S7) — «Hoy» tiene 18 descargas: 16 por gráfico, el libro y el PDF. Las otras pestañas tienen una, y hay dos botones distintos para el mismo gesto
**Low · S**

**Dónde:** `/mantencion/panel`, para quien tiene `mant:export`.
- `app/(app)/mantencion/panel/indicators-sections/shared.ts:71-73`: cada `ChartDataTable` de «Hoy» recibe `excel`.
- `lib/services/mantencion/panel.ts:194-350`: el libro ya trae una hoja por tabla.
- `components/mantencion/jefatura/panel/panel-export.tsx:12-44` (`PanelExcelButton`, `PanelPdfLink`).
- `components/mantencion/panel/looker/looker-export-button.tsx:13-20` (`LookerExcelButton`).

**Evidencia:**
- `PanelExcelButton` y `LookerExcelButton` son `ExportButton` con el mismo rótulo, el mismo permiso y la misma auditoría. Las tres pestañas analíticas usan uno y «Hoy» el otro.
- `PanelPdfLink` es un botón, no un enlace, y su rótulo es «Exportar PDF». En la OT y en el registro el botón equivalente dice «Descargar PDF».
- S7 queda **parcial**: todo usa primitivas de la plataforma, y lo que sobra es la duplicación.

**Impacto concreto:** En la misma pantalla, la tabla de un gráfico se descarga desde el gráfico o desde la hoja del libro. En las demás pestañas sólo existe el libro: dos mecánicas para lo mismo.

**Simplificación propuesta:**
- Quitar `excel` de los `ChartDataTable` de «Hoy». «Ver datos» se queda, y el libro de la cabecera sigue con una hoja por tabla.
- Un solo `PanelExcelButton` que recibe `tab` y elige la acción de servidor. Las dos acciones se quedan.
- `PanelPdfLink` pasa a llamarse `PanelPdfButton` y su rótulo a «Descargar PDF».
- Pide decisión: alguien puede tener la costumbre de descargar una tabla suelta.

**Medición esperada:** De 18 a 2 controles de descarga en «Hoy». Tabla de un gráfico: 2 clics → 2 (libro y hoja).

**Conservación:** `F-PAN-61` → `F-PAN-14`, en la hoja con el mismo título. `F-PAN-09`, `F-PAN-13`, `F-PAN-15` y `F-PAN-17` siguen. Las columnas no cambian.

#### SIM-PAN-7 — La pestaña «Hoy» trae sobre todo analítica de «este mes»; sólo su franja es de hoy
**Low · S · [reabre reajuste del Panel 2026-11-27: nombre de la pestaña]**

**Dónde:** `components/mantencion/panel/looker/panel-tabs.tsx:9`.

**Evidencia:** «Hoy» abre con un `PeriodControl` en «este mes» (`components/mantencion/panel/looker/filter-bar.tsx:167-174`, `lib/indicators/period.ts:58`). Cinco de sus seis tiras hablan «del período». Sólo la franja de 4 cifras es de hoy, y su `aria-label` ya es «Pendientes de hoy».

**Impacto concreto:** El nombre promete «lo de hoy» y la pantalla entrega seis meses de gráficos (ver SIM-PAN-3).

**Simplificación propuesta:** La pestaña pasa a llamarse «Resumen». La URL `pestana=hoy` se queda. La franja se titula «Hoy».

Reabre el nombre de pestaña fijado en el reajuste del 27-11. Ese reajuste juntó la franja con la analítica, y desde entonces el nombre describe sólo la cuarta parte de lo que muestra. Pide decisión de producto.

**Medición esperada:** Cambia un rótulo.

**Conservación:** `F-PAN-06` (las cuatro pestañas) sigue con la misma URL y el mismo orden.

#### SIM-OT-4 (S9) — «Solicitar compra» aparece dos veces en el detalle de la OT
**Low · S**

**Dónde:** `/mantencion/ot/[id]`, para `jefe_mantencion`, `supervisor_mantencion` y `admin_contrato`.
- `components/mantencion/jefatura/ot/ot-actions.tsx:263-268`: un ítem de «Más acciones».
- `components/mantencion/jefatura/ot/ot-sections.tsx:298-300`: un botón de la tarjeta «Repuestos».

**Evidencia:** Los dos enlaces van al mismo destino (`partsRequestHref`, `app/(app)/mantencion/ot/[id]/page.tsx:69-71`) y se muestran con la misma condición (código en SIM-OT-3 y en el informe A).

**Impacto concreto:** El menú carga un ítem de más (en taller, 8 a 9 ítems reales para `jefe_mantencion`) y quien busca «comprar» lo encuentra en dos lugares.

**Simplificación propuesta:** Quitar el ítem del menú. La tarjeta «Repuestos», que ya tiene «Pedir repuestos» (primario) y «Solicitar compra» (secundario), queda como su único lugar. La decisión UI-NP-11 no cambia.

**Medición esperada:** Llegar a «Solicitar compra» cuesta 1 clic en vez de 2. El menú tiene un ítem menos.

**Conservación:** `F-OT-60` se mueve al botón de `F-OT-38`.

#### SIM-OT-7 (S12) — Al crear una OT desde la ficha del equipo, el formulario ofrece un buscador de equipo con una sola opción
**Low · S**

**Dónde:** `/flota/[id]/mantencion` → «Crear orden de trabajo», para `jefe_mantencion` y `admin_contrato`.
- `components/mantencion/jefatura/ot/new-ot-sheet.tsx:199-209`
- `app/(app)/flota/[id]/mantencion/page.tsx:137-153`
- `components/mantencion/jefatura/ot/edit-ot-sheet.tsx:176-178`

**Evidencia:**
```tsx
// new-ot-sheet.tsx — Combobox aunque haya un solo equipo y venga defaultVehicleId
<Combobox id="ot-equipo" options={equipmentOptions} value={values.vehicleId} … placeholder="Busca por código o patente" />
// edit-ot-sheet.tsx — el mismo dato, de sólo lectura
<Input id="ot-equipo-edicion" value={request.equipmentLabel} readOnly />
```

S12 queda **parcial**. Las tres puertas web (cabecera de la lista, estado vacío de la lista y ficha del equipo) usan el mismo `NewWorkOrderCta` → `OtRequestFields`, con los mismos 13 campos. Sólo cambian el rótulo, el `defaultVehicleId` y la lista de equipos.

Medición: Medición en el navegador con `jefe_mantencion`, en escritorio y móvil:
- Desde la ficha: 3 clics, con una hoja de 19 controles (17 sobre el pliegue) cuyo cuerpo mide 1.004 px contra 611 px visibles.
- Desde la lista: 6 clics, porque el selector de equipo cuesta 3.
- `admin_contrato` da las mismas cifras.
- Capturas: `tareas-jefatura/t1-jefe-desk-ficha-1-formulario.png`, `tareas-jefatura/t1-jefe-desk-lista-1a-equipo-lista.png`..

**Impacto concreto:** En la ficha, «Equipo*» parece un campo por llenar o que se puede cambiar, cuando no hay nada que elegir.

**Simplificación propuesta:** Cuando viene `defaultVehicleId`, mostrar «Equipo» como `Input` de sólo lectura, igual que en «Editar orden». Los rótulos de los botones no cambian (UI-FIC-7).

**Medición esperada:** Un control interactivo menos en el formulario abierto desde la ficha.

**Conservación:** `F-OT-25` y `F-OT-28` siguen iguales. El servidor valida el equipo como hoy.

#### SIM-OT-10 — Para saber qué OT tiene un equipo desde la lista hay que abrir las siete pestañas de estado
**Low · S**

**Dónde:** `/mantencion/ot` con búsqueda por código, todos los roles.
- `components/mantencion/jefatura/ot/ot-filters.ts:62-69` (`?estado=abiertas` existe, pero no es pestaña)

**Evidencia:**
- Con el código buscado, la OT de KA-59 aparece sólo en «Cerradas». Para saberlo hubo que abrir 7 pestañas.
- `supervisor_mantencion` necesitó 8, porque su lista abre en «Por recibir».
- Captura: `consultas/oct-kx-jefe-desk-O1-ot-cerradas.png`.

**Impacto concreto:** Consultar las OT de un equipo cuesta 7 clics, cuando la ficha ya las lista (tarjeta «Órdenes de trabajo»).

**Simplificación propuesta:** Cuando hay búsqueda (`q`) o `equipo=`, la lista ignora la pestaña y muestra todas las coincidencias con su insignia de estado, bajo el título «Resultados de la búsqueda». Las pestañas siguen mostrando su cifra con el filtro aplicado. Es la misma consulta `listWorkOrders` sin el filtro de estado.

**Medición esperada:** Las OT de un equipo en 1 búsqueda, en vez de 1 búsqueda más 6 clics.

**Conservación:** `F-OT-07`, `F-OT-08` y `F-OT-09`. Las pestañas se quedan.

#### SIM-OT-13 — «Más acciones» cambia de 1 a 7 ítems según el estado, y a veces es un menú con un solo ítem
**Low · S**

**Dónde:** `/mantencion/ot/[id]` y la ficha `/flota/[id]/mantencion`, para todos los roles.
- `components/mantencion/jefatura/ot/ot-actions.tsx:169-171,235-282`
- `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:72-97`

**Evidencia:** Medición en el navegador, ítems del menú de la OT según el estado (`jefe_mantencion`):

| Estado | Ítems |
|---|---|
| Solicitada | 3 |
| Asignada | 5 |
| En ejecución | 7 |
| Trabajo terminado | 3 |
| Recepcionada | 2 |
| Cerrada | 2 |

- En «En ejecución», el menú reúne Reasignar, Marcar ítems, Corregir tipo de acción, Cambiar entrega estimada, Corregir ingreso, Solicitar compra y Anular.
- `supervisor_mantencion` y `admin_contrato` ven en una OT ajena un menú con un solo ítem («Solicitar compra»).
- El supervisor ve en la ficha un menú con sólo «Exportar Excel».
- Capturas: `tareas-jefatura/mob-ot-en_ejecucion-menu.png`, `tareas-jefatura/rol-supervisor-ot-solicitada-desk-pliegue.png`.

**Impacto concreto:** Abrir un menú para encontrar una sola opción cuesta un clic sin dar nada a cambio. En «En ejecución», el menú mezcla acciones de corrección y de avance sin separarlas.

**Simplificación propuesta:**
- Si el menú tiene un solo ítem, se muestra como botón `secondary` con su rótulo.
- En «En ejecución», «Marcar ítems» pasa a botón visible, porque es una tarea frecuente del taller.
- El menú queda para corregir y anular, con un `DropdownMenuSeparator` antes de «Anular».
- Se usa el mismo `MoreActionsMenu` común de SIM-TRV-8.

**Medición esperada:** «Solicitar compra» para supervisor y administración, y «Exportar Excel» en la ficha del supervisor: 1 clic en vez de 2. «Marcar ítems»: 1 clic en vez de 2.

**Conservación:** `F-OT-53` a `F-OT-60`, y `F-FIC-06` y `F-FIC-07`. Cada ítem sigue a 1 o 2 clics, y ningún permiso cambia.

#### SIM-OT-14 — «Asignar» ofrece a cualquier usuario con permiso de ejecutar, sin ordenarlos por la faena de la OT
**Low · S**

**Dónde:** el diálogo «Asignar» de `/mantencion/ot/[id]`, para `jefe_mantencion`.
- `components/mantencion/jefatura/ot/ot-action-dialogs/assign-dialog.tsx:20-38`
- `app/(app)/mantencion/ot/[id]/page.tsx:89` (`listAssignableMechanics()`)

**Evidencia:**
- El diálogo dice «Puedes asignarla a un mecánico de cualquier faena.».
- En el navegador, la lista trae 7 personas, entre ellas Admin, Comprador, Jefatura y Supervisor, en una sola lista sin separar.
- Captura: `tareas-jefatura/t2-jefe-desk-assign-2-lista-mecanicos.png`.

**Impacto concreto:** Es fácil asignar la OT a alguien que no es mecánico ni de esa faena. El servidor lo acepta, porque esa persona tiene `mant:ot:execute`, y la OT puede quedar esperando a quien nunca la va a tomar.

**Simplificación propuesta:**
- La lista se agrupa en «De {faena de la OT}» y «Otras faenas», con los mecánicos de la faena primero.
- La descripción pasa a «Primero los mecánicos de {faena}.».
- No cambia quién puede ser asignado.

**Medición esperada:** En el caso común, el mecánico correcto aparece primero. Clics: 4 → 4.

**Conservación:** `F-OT-51`. El servidor y los permisos no cambian.

#### SIM-NP-3 (S8) — «Por resolver» es a la vez el nombre de una pestaña con cuatro estados y el de uno de esos estados
**Low · S · [reabre UI-NP-8, UI-NP-33]**

**Dónde:** `/mantencion/notas-pedido`, en la pestaña «Por resolver», la insignia de cada fila y el filtro «Estado».
- `lib/mantencion/parts-note-status.ts:18-21`
- `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:64-70,121-126`

**Evidencia:**
```ts
enviada: "Enviada", aceptada: "Aceptada", en_espera: "En espera", en_gestion: "Por resolver",   // estados
por_revisar: "Por resolver",                                                                    // pestaña
```

Dentro de la pestaña «Por resolver», unas filas dicen «Por resolver» junto a otras que dicen «Enviada», «Aceptada» o «En espera». Estas también están por resolver.

**Impacto concreto:** El supervisor no distingue la cola del estado. El filtro «Estado» ofrece «Por resolver» como una opción entre cuatro, dentro de la pestaña que se llama igual.

**Simplificación propuesta:** Rotular el estado `en_gestion` como «Resolviendo», que es lo que mostraba el mockup y lo que dejó abierto `PLAN_UI_MANTENCION_2026-11-29.md:595`. La pestaña sigue llamándose «Por resolver».

Reabre UI-NP-8 y UI-NP-33 porque esas decisiones le dieron al estado el nombre de la pestaña. Al implementarlas se mostró que el mismo nombre cumple dos papeles en la misma pantalla.

**Medición esperada:** Una palabra por concepto.

**Conservación:** `F-NP-49`, `F-NP-06` y `F-NP-12` no cambian. La URL `por_revisar` tampoco. La app y el Excel heredan el nombre de la misma fuente.

#### SIM-NP-4 (S7) — Sin filas, el Excel de notas descarga un archivo vacío, mientras el de OT avisa
**Low · M**

**Dónde:**
- `components/mantencion/jefatura/notas-pedido/parts-notes-export-button.tsx` (`ExportLink`)
- `app/api/mantencion/notas-pedido/export/route.ts:43`
- `lib/services/mantencion/parts-notes/export.ts`, frente a `lib/services/mantencion/work-orders/export.ts:64`

**Evidencia:**
- OT: `if (kept.length === 0) return { ok: false, message: "No hay órdenes de trabajo para exportar con estos filtros." }`.
- Notas: el comentario del servicio dice que «sin notas el libro sale igual… la descarga es un enlace y no puede mostrar un mensaje».

S7 queda **descartada en lo esencial** para OT y notas: las dos exportaciones envuelven primitivas de la plataforma (`ExportButton`, `ExportLink`, `PdfDownloadButton`). Lo que difiere es el mecanismo de descarga y lo que pasa cuando no hay filas.

Medición: Medición en el navegador:
- Las 6 exportaciones (OT, registros, historial, equipos, notas y Panel) cuestan 1 clic, sin diálogo, y respetan los filtros visibles.
- Con 0 filas, la de OT sólo avisa con un toast.
- La de notas es un `<a>` con un `aria-label` de 120 caracteres.
- `supervisor_mantencion` y `jefa_chome` no tienen exportar en Notas, porque no tienen `mant:np:export`; todas las demás exportaciones usan `mant:export`.
- Capturas: `tareas-jefatura/t8-jefe-desk-ot-vacia-1-tras-clic.png`, `tareas-jefatura/t8-jefe-desk-notas-0-antes.png`, `tareas-jefatura/t8-supervisor-desk-notas-0-antes.png`..

**Impacto concreto:** El mismo botón «Exportar Excel» responde distinto en dos pantallas del mismo módulo. Con filtros que no encuentran nada, en notas se descarga y se abre un libro vacío.

**Simplificación propuesta:** Pasar el Excel de notas a `ExportButton` con una acción de servidor que devuelva `ExportActionResult` y el mismo mensaje que OT. Así también aparece el aviso de truncado. El permiso `mant:np:export` no cambia.

**Medición esperada:** Con filtros vacíos, 1 clic y un aviso, en vez de 1 clic, una descarga y abrir el archivo.

**Conservación:** `F-NP-23`, `F-NP-51`, `F-NP-52` y `F-NP-53` conservan sus columnas (36 en la principal y 9 en «Historial»).

#### SIM-REG-3 (S9) — La cabecera del detalle de un registro muestra 5 acciones y 3 controles de navegación; la OT ya usa 2 o 3 más «Más acciones»
**Low · S**

**Dónde:** `/mantencion/registros/[id]`. `jefe_mantencion` ve 5 acciones, `supervisor_mantencion` 4, y `admin_contrato` y `jefa_chome` 2.
- `components/mantencion/jefatura/registros/record-actions.tsx:108-131`
- `components/mantencion/jefatura/registros/record-list-nav.tsx:17-57`
- Patrón de la OT: `components/mantencion/jefatura/ot/ot-actions.tsx:229-282`

**Evidencia:** «Marcar revisado y siguiente», «Observar», «Exportar Excel», «Descargar PDF» y «Anular», más Volver, Anterior y Siguiente. «Exportar Excel» de un solo registro genera un libro de 6 hojas con 44 columnas para una fila, al lado de un PDF que ya es el documento del registro. Captura: `recorrido/30-registro-correctivo-pendiente-jefe-desk.png`.

**Impacto concreto:** La tarea de la pantalla es una («¿está bien este registro?»), y «Anular» (destructiva y rara) y «Exportar Excel» compiten con «Marcar revisado».

**Simplificación propuesta:**
- Dejar visibles «Marcar revisado y siguiente», «Observar» y «Descargar PDF».
- Llevar «Exportar Excel» y «Anular» a «Más acciones», con «Anular» en `text-[var(--color-danger-ink)]` como en la OT. Se usa el mismo `DropdownMenu` de `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:72-97`.
- `admin_contrato` y `jefa_chome` siguen con sus 2 botones, sin un menú de un solo ítem.

**Medición esperada:** Para `jefe_mantencion`, la cabecera baja de 8 controles a 7 (3 acciones, el menú y 3 de navegación). «Exportar Excel» y «Anular» pasan de 1 clic a 2.

**Conservación:** `F-REG-33` y `F-REG-35` quedan en «Más acciones». «Anular» mantiene su motivo obligatorio y su `recordAudit`.

#### SIM-REG-4 (S3) — La pestaña «Por revisar» se pinta naranja también para quien no puede revisar
**Low · S**

**Dónde:** `/mantencion/registros`, para `admin_contrato` y `jefa_chome`.
- `app/(app)/mantencion/registros/page.tsx:66,83`
- `components/ui/stage-tabs.tsx:97-102`

**Evidencia:** `countTone: "signal"` es incondicional, aunque `canReview` sea falso para esos dos roles. En el navegador, `admin_contrato` ve «Por revisar 51» en naranja y no tiene número en el menú. Captura: `consultas/hoy-admin-desk-registros.png`.

**Impacto concreto:** Una cola que no le toca se le presenta como trabajo pendiente y no baja nunca.

**Simplificación propuesta:** `countTone: canReview ? "signal" : undefined`. Para quien no revisa, la pestaña inicial pasa a ser «Todos», que ya es la de aterrizaje de `admin_contrato` y `jefa_chome`.

**Medición esperada:** Sin cambio de clics. Desaparece una señal naranja que no se puede atender.

**Conservación:** `F-REG-07` mantiene la misma pestaña y la misma cifra.

#### SIM-REG-6 — En un registro que firmó uno mismo falta «Marcar revisado», y la pantalla no explica por qué
**Low · S**

**Dónde:** `/mantencion/registros/[id]`, para `jefe_mantencion` y `supervisor_mantencion`.
- `app/(app)/mantencion/registros/[id]/page.tsx:85` (`!isOwnRecord(...)`)
- `components/mantencion/jefatura/registros/record-actions.tsx:108`

**Evidencia:** La regla es correcta: nadie revisa lo que firmó. Pero el botón sólo desaparece. En la lista, el lote tampoco ofrece la casilla en esos registros. Medición en el navegador: con el registro MC-STF-0083, que creó el propio jefe, la cabecera muestra «Observar», «Exportar Excel», «Descargar PDF» y «Anular», sin ninguna explicación. Captura: `tareas-jefatura/det-reg-propio-jefe-desk-pliegue.png`.

**Impacto concreto:** El revisor busca un botón que en otros registros sí aparece, y no sabe si es un error o si no tiene permiso.

**Simplificación propuesta:** En el lugar del botón, una línea en texto atenuado: «Lo firmaste tú: lo revisa otra persona.». No se agregan controles.

**Medición esperada:** 0 clics extra. La regla se ve donde se aplica.

**Conservación:** `F-REG-24` y `F-REG-25` mantienen la misma regla, que sigue aplicándose en el servidor.

#### SIM-HIS-2 — La regla del corte del 01-12 se explica en cinco lugares, y el aviso azul del Historial queda fijo un año
**Low · S**

**Dónde:**
- `/mantencion/registros/historicos`: `app/(app)/mantencion/registros/historicos/page.tsx:80,181-185,193-197`.
- Panel, «Hoy», «Correctivo» y «Preventivo»: el párrafo «Hasta el 30-11-2026 cuentan los formularios…».
- Roles: `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`.

**Evidencia:** El aviso se muestra si `effective.from < FORMS_CUTOVER_DATE` (`:152`). El período por defecto son los últimos 12 meses (`lib/mantencion/history-view.ts:113-127`), así que en la vista por defecto el aviso queda permanente hasta diciembre de 2027. Capturas: `recorrido/34-historial-lista-jefe-desk.png`, `recorrido/04-panel-correctivo-jefe-desk.png`.

**Impacto concreto:** Tres frases sobre el mismo corte antes de la primera fila del Historial. Un aviso que nunca se va deja de leerse, justo cuando importa: cuando el equipo filtrado tiene registros firmados antes del corte (ver SIM-HIS-1).

**Simplificación propuesta:**
- La descripción de `PageHeader` pasa a «Todo lo que se le hizo a los equipos.».
- Se quedan «Qué cuenta» (las fuentes) y el aviso con su enlace (UI-HIS-15 B).
- El aviso se muestra sólo cuando hay un equipo filtrado o un período elegido a mano, que es cuando la diferencia con la ficha y con Registros se nota.

**Medición esperada:** En la vista por defecto, 1 texto sobre el corte en vez de 3.

**Conservación:** `F-HIS-14` y `F-HIS-16` siguen. El aviso y su enlace aparecen cuando aplican.

#### SIM-HIS-4 (S2) — En el teléfono, cada fila del Historial tiene dos botones que abren casi el mismo contenido
**Low · S**

**Dónde:** `/mantencion/registros/historicos` a 390 px, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`.
- `components/mantencion/historial/history-table.tsx:94-96,104-110,127-137`
- `components/mantencion/historial/history-preview.tsx:87-98`

**Evidencia:** La hoja «Vista previa» repite la faena, la lectura, los días, las horas y «Hecho por», que ya están en la fila. Sólo agrega el ingreso y la salida de taller, las especialidades, el N° de orden y el contrato. «Ver el trabajo» abre el detalle completo. Captura: `recorrido/34-historial-lista-jefe-mob.png`.

S2 queda **parcial**. Registros firmados es la cola de revisión: revisar, observar, anular, todos los firmados y los anulados. El Historial es la consulta de todo lo hecho: formularios, OT y, desde el 01-12, firmados sin OT. Las filas sólo se solapan en los registros posteriores al 01-12 que no tienen una OT asociada. El solapamiento real es de vocabulario y de controles (SIM-HIS-1 y SIM-HIS-3), y no conviene fusionar las dos pantallas.

**Impacto concreto:** Dos toques posibles por tarjeta para la misma pregunta, en una lista que ya es larga.

**Simplificación propuesta:** En el teléfono, un solo botón por tarjeta, «Ver el trabajo». La vista previa se queda en escritorio, donde recorrer filas sin salir de la lista tiene valor.

**Medición esperada:** Por tarjeta móvil, 1 control en vez de 2.

**Conservación:** `F-HIS-20` sigue en escritorio, y sus datos completos siguen en el detalle (`F-HIS-21`).

#### SIM-HIS-6 (S10) — El importador de formularios dice cada caso dos veces: en ocho avisos y luego en otros tantos párrafos
**Low · M**

**Dónde:** `/mantencion/registros/historicos/importar`, para `jefe_mantencion`.
- `components/mantencion/jefatura/registros/historical-import-panel.tsx:44-60,82,94-142,160`
- Para comparar: `components/mantencion/jefatura/equipos/equipment-import-panel.tsx:24` (`ImportStep`).

**Evidencia:** La vista previa tiene 8 `Callout`: «Ya cargadas con contenido distinto», «Posibles duplicados», «Posteriores al corte de formularios», «Filas que no se importarán», «Datos que no se entendieron», «Equipo o faena sin identificar» y dos de error. Al terminar, las mismas frases vuelven como `<p>` atenuados (`:44-60`).
- Es el archivo con más textos de ayuda del módulo: 13.
- La pantalla de entrada tiene 3 párrafos de ayuda sobre el pliegue en escritorio y 4 en móvil.
- No se pudo medir con un archivo subido: la base desechable no tiene una exportación de Google Forms.
- Captura: `recorrido/40-historial-importar-jefe-desk.png`.

S10 queda **parcial**. Los tres importadores hacen trabajos distintos. Sólo el de equipos y el de formularios comparten la forma «elegir → vista previa → confirmar → resumen», y no conviene armar un asistente común. Lo que sí se puede simplificar es el texto (SIM-EQ-1 y este hallazgo) y el esqueleto de pasos.

**Impacto concreto:** En una tarea poco frecuente, la persona lee seis avisos para saber cuántas filas caen en cada caso, y al terminar los vuelve a leer en otro formato.

**Simplificación propuesta:**
- Una tabla de resultado con las columnas caso, cantidad y qué pasa, un tono por fila, y la lista de cada caso desplegable en `<details>`. La misma tabla sirve para «Importación terminada».
- Compartir `ImportStep` con el importador de equipos.
- Los dos `Callout` de error se quedan.

**Medición esperada:** De unos 13 bloques de texto a 1 tabla por vista.

**Conservación:** `F-IMP-11` y `F-IMP-12`. Cada caso conserva su cifra y su lista, y la confirmación no cambia.

#### SIM-EQ-2 — «Instalar app del mecánico» aparece en Equipos también para `jefa_chome` y `admin_contrato`, que no usan la app
**Low · S**

**Dónde:** `/mantencion/equipos`. `app/(app)/mantencion/equipos/page.tsx:83-84,94`.

**Evidencia:** `canShareApp = !canDevices && can(session, "mant:records:view_worksite")`. La condición la cumplen `supervisor_mantencion`, `admin_contrato` y `jefa_chome`. Ni `admin_contrato` ni `jefa_chome` tienen `mant:app:use`. El comentario del código dice que la función es para «la supervisión de faena».

**Impacto concreto:** Un control de cabecera que no le sirve a quien lo ve.

**Simplificación propuesta:** Exigir también `mant:app:use`, que tienen `supervisor_mantencion` y `jefe_mantencion`. Queda abierto si `admin_contrato` reparte la app en su faena; en ese caso, mantenérselo.

**Medición esperada:** Para `jefa_chome` y `admin_contrato`, la cabecera de Equipos tiene un control menos.

**Conservación:** `F-EQ-03` sigue para quien usa la app.

#### SIM-EQ-3 — En el teléfono, la lista de Equipos no tiene dónde buscar y «Ir a…» no encuentra equipos
**Low · S**

**Dónde:** `/mantencion/equipos` a 390 px, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`.

**Evidencia:**
- El buscador «Filtrar en esta página» de la barra superior se oculta bajo `sm`.
- La paleta «Ir a…» responde «Sin resultados para “KX-2609”».
- Para encontrar un equipo hay que abrir el filtro de faena, elegirla y recorrer hasta 50 tarjetas. La captura mide 6.500 px.
- Capturas: `consultas/oct-kx-jefe-mob-F0-equipos-inicio.png`, `consultas/oct-palette-jefe-mob-ir-a.png`.

**Impacto concreto:** En terreno, buscar un equipo cuesta 4 toques y un recorrido largo, cuando en escritorio cuesta 1 campo. Es el primer paso de «qué se le hizo a este equipo» en el teléfono.

**Simplificación propuesta:** Mostrar en móvil el `FilterSearchInput` de la barra superior en la ruta `/mantencion/equipos`. Es la misma primitiva de escritorio y no crea un buscador nuevo.

**Medición esperada:** Encontrar un equipo en el teléfono: 1 campo (hoy 4 toques más el recorrido).

**Conservación:** `F-EQ-09` (búsqueda) sigue con los mismos filtros de faena.

#### SIM-FIC-3 (S1, S8) — La ficha tiene dos «Historial», dos «Estado», y un tercer «Historial del equipo» que significa otra cosa en otras pantallas
**Low · S**

**Dónde:**
- `components/mantencion/jefatura/equipos/equipment-history-list.tsx:19`
- `components/mantencion/historial/equipment-timeline.tsx:141`
- `components/mantencion/jefatura/equipos/equipment-read-sections.tsx:85,187,201`

**Evidencia:**
- «Historial de cambios» (la bitácora de edición de la ficha) convive con «Historial de mantenciones».
- El lateral del registro, la PWA y el Panel llaman «Historial del equipo» a una tercera cosa.
- «Estado: Activo / Dado de baja» (`:201`) convive con la insignia de estado de la tarjeta «Mantención» (`:88`), que ya incluye «Dado de baja».

**Impacto concreto:** Tres rótulos para tres listas distintas, y dos estados del mismo equipo en la misma pantalla.

**Simplificación propuesta:**
- «Historial de cambios» pasa a «Cambios en la ficha».
- El campo «Estado» sólo se muestra como «Dado de baja · motivo» cuando aplica.
- «Historial del equipo» deja de usarse como rótulo propio: el lateral pasa a «Otros registros firmados de este equipo» (SIM-REG-1) y la PWA y el Panel a «Historial de mantenciones».

**Medición esperada:** Un rótulo por lista y un estado por equipo.

**Conservación:** `F-FIC-10` y `F-FIC-12` conservan los mismos datos.

#### SIM-PAU-1 (S11) — El editor de pauta tiene dos botones «Asignar equipos» que abren el mismo diálogo
**Low · S**

**Dónde:** `/mantencion/pautas/[id]`, para `jefe_mantencion`.
- `components/mantencion/jefatura/pautas/schedule-editor.tsx:83,108-115`
- `components/mantencion/jefatura/pautas/schedule-equipment-panel.tsx:17`

**Evidencia:**
- La cabecera trae «Asignar equipos», que es primario y pasa a secundario si hay borrador.
- La tarjeta «Equipos con esta pauta» trae otro «Asignar equipos» que abre el mismo `AssignEquipmentDialog`.
- En el navegador, la pauta mide 3.738 px y tiene 76 controles en `main`. La matriz de ítems es una herramienta y no se toca. Captura: `recorrido/46-pauta-jefe-desk.png`.

**Impacto concreto:** Dos entradas a la misma acción en una pantalla ya muy cargada.

**Simplificación propuesta:**
- Se queda el botón de la cabecera.
- La tarjeta conserva el conteo por faena y «Ver los N equipos en Equipos», y pierde `onAssign`.
- Asignar una pauta seguirá siendo posible desde 4 lugares: el lote en la pauta, el selector del equipo, la fila al incorporar y la columna del Excel. Son flujos distintos y no se fusionan.

**Medición esperada:** Un control menos. Asignar: 1 clic → 1.

**Conservación:** `F-PAU-06` y `F-PAU-07`.

#### SIM-CFG-1 — La ficha del repuesto repite la identidad y el estado, y tiene dos tablas para el mismo precio
**Low · M**

**Dónde:** `/mantencion/repuestos/[id]`, para `jefe_mantencion` y `jefa_chome` (y administración y secretaría).
- `app/(app)/mantencion/repuestos/[id]/page.tsx:63-72,97-101`
- `components/mantencion/repuestos/spare-part-detail-sections.tsx:121-154`
- `components/mantencion/repuestos/supplier-prices-section.tsx`
- `components/mantencion/repuestos/price-history-section.tsx`

**Evidencia:**
- La descripción de la página ya dice N° de parte, marca, SKU y «Comprado para N equipos». La tarjeta lateral repite SKU, N° de parte, marca y estado (`spare-part-detail-sections.tsx:129-132`).
- El estado activo/inactivo aparece en 4 lugares: la tarjeta, el aviso, el botón y la pestaña del catálogo.
- «Proveedores y precio vigente» es la última fila por proveedor de «Historial de precio».

**Impacto concreto:** Seis o siete bloques para responder cuatro preguntas: cuánto cuesta y con quién, para qué equipos, cuándo se compró y si está activo.

**Simplificación propuesta:**
- Dejar la identidad sólo en la cabecera. La tarjeta lateral conserva Unidad, Precio de referencia, Creado, Última edición, Notas y «Ver existencias en bodega».
- Un solo bloque «Precios», con una fila por proveedor (precio vigente, «Preferido», «Actualizado» y precio anterior) y el historial de cada proveedor desplegable con «Ver historial».

**Medición esperada:** Cinco bloques en vez de siete. Mismas preguntas, cada una respondida en un solo lugar.

**Conservación:** `F-REP-10`, `F-REP-14`, `F-REP-15` y `F-REP-18`. El historial completo sigue a 1 clic, en el despliegue.

#### SIM-CFG-2 (S7) — El Excel del catálogo exporta sólo la pestaña visible, con una columna «Estado» que no varía
**Low · S**

**Dónde:** `/mantencion/repuestos`.
- `app/(app)/mantencion/repuestos/export-spare-parts.ts:34,43,62`
- `app/(app)/mantencion/repuestos/unit-options.ts:14-16`
- `app/(app)/mantencion/repuestos/page.tsx:49`

**Evidencia:**
```ts
const rows = all.filter((part) => (scope === "activos" ? part.isActive : !part.isActive))
status: part.isActive ? "Activo" : "Inactivo",       // es el mismo valor en todo el archivo
export async function loadSparePartUnits() { return PRODUCT_UNITS.map((unit) => ({ …, isActive: true })) }   // async sin E/S; el .filter(isActive) de page.tsx:49 nunca filtra
```

**Impacto concreto:** Para tener el catálogo completo hay que descargar dos archivos, y la columna «Estado» no dice nada en ninguno.

**Simplificación propuesta:**
- Exportar activos e inactivos en un solo archivo y quitar `scope`.
- `unit-options.ts` devuelve el arreglo de forma síncrona y sale el `.filter`.

**Medición esperada:** 1 descarga en vez de 2 para tener el catálogo completo.

**Conservación:** `F-REP-09` conserva sus 12 columnas.

#### SIM-IMP-1 — El PDF del registro repite el equipo y el nombre de quien firma, y la firma con su fecha aparece dos veces
**Low · S**

**Dónde:** `/mantencion/registros/[id]/print` y su PDF, para `jefe_mantencion`, `supervisor_mantencion`, `admin_contrato` y `jefa_chome`.
- `app/(print)/mantencion/registros/[id]/print/record-document.tsx:28,45-56,66-67,72-80,144-156`

**Evidencia:**
```tsx
record-document.tsx:28       <p className="sub">{equipment.code} · {plate} · Faena {detail.worksiteName}</p>
record-document.tsx:66-67    <Item label="Hecho por" …/>  <Item label="Registrado por" …/>
record-document.tsx:149-150  «Firmado con su cuenta el …»  «Recibido en la plataforma el …»     // ya impresas en :72-80
```
- Cuando el mecánico firma lo suyo, que es lo habitual, el mismo nombre aparece en «Hecho por», «Registrado por» y «Firmas».
- La impresión tiene 177 palabras.
- Captura: `recorrido/55-print-registro-jefe-desk.png`.

**Impacto concreto:** Ruido en un documento que se archiva, y dos fechas idénticas que invitan a buscar una diferencia que no existe.

**Simplificación propuesta:**
- Quitar código, patente y faena de la sección «Equipo», porque ya están en el encabezado.
- Mostrar «Registrado por» sólo cuando `executorKind !== "yo"`, como ya pasa con «Autoría».
- En «Firmas», dejar sólo «Mecánico: {nombre}». Las dos frases con fecha ya están arriba.

**Medición esperada:** Unas 25 palabras menos y 4 renglones menos.

**Conservación:** `F-PRN-11`, `F-PRN-12` y `F-PRN-15`. Ningún dato desaparece del documento.

#### SIM-IMP-2 — El informe impreso del Panel dice tres veces de dónde salen los datos
**Low · S**

**Dónde:** `app/(print)/mantencion/informe/informe-document.tsx:73,156,206-217,259-263`.

**Evidencia:**
- Hay un «Fuente: …» arriba y una nota en cada sección.
- Al final, una nota de 6 líneas lo repite: «Los trabajos cuentan el historial importado…».
- La impresión tiene 278 palabras.
- Captura: `recorrido/56-print-informe-jefe-desk.png`.

**Impacto concreto:** Quien recibe el informe lee lo mismo tres veces.

**Simplificación propuesta:** Dejar la fuente sólo en las secciones que la necesitan y borrar la nota final. El pie «Generado el {fecha}» se queda. Tras SIM-PAN-2, la nota del corte sólo aparece si el período incluye días anteriores al corte.

**Medición esperada:** Unas 60 palabras menos.

**Conservación:** `F-PRN-18` y `F-PRN-21`.

#### SIM-APP-5 — Al elegir el equipo, el registro no avanza: hay que tocar además «Continuar con KA-140»
**Low · S**

**Dónde:** `/m/mantencion`, paso «Equipo» cuando se entra por «Nuevo registro», para `mecanico`.
- `components/mantencion/app/step-equipo.tsx:25-29`
- `components/mantencion/app/flow-screen.tsx:133,200`

**Evidencia:** Medición en el navegador: entrando por el botón grande, la preventiva cuesta 23 toques; entrando por «Le toca mantención», 21. El paso «Equipo» muestra 13 controles y 97 palabras, y es la pantalla inicial con más texto. Capturas: `app/correctiva-mecanico-mob-01-equipo.png`, `app/preventiva-mecanico-mob-00-equipo-boton-grande.png`.

**Impacto concreto:** Un toque de más en cada registro, y el botón repite el código que ya está marcado con ✓ en la fila.

**Simplificación propuesta:** Si `photosLostOnPick` está vacío, `pick` hace `pickEquipment` y `next` en el mismo gesto, con el `confirmAnd` que ya existe. El paso siguiente abre con `EquipmentSummary` (código · patente, marca y modelo, faena) y «Cambiar». Si hay fotos que se perderían, se mantiene el diálogo «¿Cambiar de equipo?».

Pide decisión: elegir el equipo equivocado es el error más caro de un registro. Hoy lo frena un pie de página; con este cambio, lo frena el resumen del paso siguiente, que el mecánico ve y que vuelve a confirmar al firmar.

**Medición esperada:** 1 toque en este paso, en vez de 2. Correctiva: 15 en vez de 16.

**Conservación:** `F-APP-37`, `F-APP-38` y `F-APP-39`. «Cambiar» queda en el paso siguiente.

#### SIM-APP-6 (S5) — «Revisar y firmar» pone un «Cambiar» en cada fila, aunque todos llevan a solo tres pasos
**Low · S**

**Dónde:**
- App: `components/mantencion/app/step-revisar.tsx:48-54,89-103`.
- PC: `components/mantencion/jefatura/ot/record/record-step-fotos-revisar.tsx:183-217`.

**Evidencia:**
- Preventiva: 5 «Cambiar» y «Revisar ítems», 6 controles hacia 3 destinos.
- Correctiva: 9 «Cambiar» hacia 3 destinos.
- Todos dicen «Cambiar» y sólo se distinguen por el `aria-label`.
- En el PC, la fila «Horas» sigue separada (`:212`). En la app ya se fundió con UI-APP-27.
- Medición: la pantalla «Revisar» tiene 9 controles sobre el pliegue en la preventiva y 12 en la correctiva, con 76 y 93 palabras.
- Capturas: `app/preventiva-mecanico-mob-09-revisar.png`, `app/correctiva-mecanico-mob-09-revisar.png`.

**Impacto concreto:** Justo antes de firmar, la pantalla se llena de botones de 44 px con el mismo texto. Con guantes es fácil tocar uno por otro.

**Simplificación propuesta:**
- Agrupar las filas bajo el nombre del paso: «Lectura y fecha», «Pauta» o «Trabajo», y «Fotos». Cada grupo lleva un solo «Cambiar» en su cabecera, y las filas quedan como texto.
- `reviewSections(draft, catalogs)` en `lib/mantencion/client/flow-text.ts`, sin JSX, alimenta a la app y al PC. Cada uno dibuja con sus propias primitivas, y la presentación no se comparte (DESIGN.md, «Excepciones de paleta» y «Tipografía de la PWA»).
- La firma sigue siendo un paso aparte.

**Medición esperada:** Controles «Cambiar»: 3 en vez de 6 en la preventiva, y 3 en vez de 9 en la correctiva. Toques de la tarea: sin cambio.

**Conservación:** `F-APP-54`, `F-APP-55` y `F-RPC-09`.

#### SIM-APP-7 — Los campos opcionales están al mismo nivel que los obligatorios en las pantallas más largas de la app
**Low · S**

**Dónde:** `/m/mantencion`, para `mecanico`.
- Ingreso a taller: `components/mantencion/app/ot-entry-form.tsx:111-130`.
- Paso «Trabajo»: `components/mantencion/app/step-trabajo.tsx:103-107` («Nº de OT en papel · si tiene»).
- Pedir repuestos sin OT: `components/mantencion/app/parts-note-form.tsx:103-123,165-168` («Cargo a», un select por línea).

**Evidencia:**
- Ingreso a taller: 7 campos, 4 obligatorios. «Encargado» y «Operador» (un select de 30 nombres) son opcionales y van al centro del formulario. La fecha y hora viene puesta con «ahora».
- «Trabajo» de la correctiva mide 1.406 px y tiene 9 bloques; sobre el pliegue caben 4.
- Ya existe un patrón para esto: «+ N° de parte (opcional)» (`parts-note-form.tsx:164`).
- Capturas: `app/ingreso-taller-mecanico-mob-02-formulario-ingreso.png`, `app/correctiva-mecanico-mob-03-trabajo-vacio.png`, `app/nota-pedido-mecanico-mob-07-sin-ot-vacio.png`.

**Impacto concreto:** El mecánico lee y pasa por campos que no tiene que llenar, en las pantallas que más tiene que bajar.

**Simplificación propuesta:**
- «+ Encargado y operador (opcional)», «Ingresó ahora · Cambiar», «+ N.º de OT en papel (opcional)» y «+ Cargo (opcional)». Este último queda abierto si la línea ya trae un cargo heredado.
- Mismo patrón que «+ N° de parte». Ningún obligatorio pasa a tener valor por defecto: «No se usaron repuestos», «No se cambió aceite» y «¿sigue en taller?» siguen siendo decisiones explícitas.

**Medición esperada:**
- Ingreso a taller: 4 campos visibles en vez de 7.
- «Trabajo»: un bloque menos.
- Pedido sin OT: un select menos por línea.
- Toques: sin cambio cuando no se usan los opcionales; +1 cuando se usan.

**Conservación:** `F-APP-47`, `F-APP-61` y `F-APP-70`. Todos los campos siguen en su pantalla.

#### SIM-APP-8 (S5) — El encabezado del registro indica el avance tres veces, y entrando desde una OT dice «Paso 2 de 5» en la primera pantalla
**Low · S**

**Dónde:**
- `components/mantencion/app/flow-screen.tsx:225-235`
- `lib/mantencion/client/flow-types.ts:188` (`firstStepIndex`)
- Para comparar: el PC cuenta bien en `components/mantencion/jefatura/ot/record/ot-record-sheet.tsx:196`.

**Evidencia:** El encabezado tiene el título «Nueva preventiva», una barra de N segmentos y el texto «Paso n de N · título». Entrando por una OT o por «Le toca», la barra empieza con el primer segmento encendido y el texto dice «Paso 2 de 5». Capturas: `app/preventiva-mecanico-mob-01-lectura-vacia.png`, `app/salida-taller-mecanico-mob-04-correctiva-desde-ot-lectura.png`.

**Impacto concreto:** Al mecánico le parece que se saltó un paso, y lee el mismo dato tres veces.

**Simplificación propuesta:** Contar desde `firstStepIndex`, como el PC. Dejar un solo indicador visible, «Paso n de N · {título}», y la barra como `aria-valuetext` del mismo texto.

**Medición esperada:** Un elemento menos en el encabezado. La numeración empieza en 1.

**Conservación:** `F-APP-34`.

#### SIM-APP-9 — Las hojas de sólo lectura tienen dos botones «Cerrar»: uno en la cabecera y otro al pie
**Low · S**

**Dónde:**
- `components/mantencion/app/equipment-history-sheet.tsx:76,113`
- `components/mantencion/app/history-search-sheet.tsx:14`
- `components/mantencion/app/record-detail-sheet.tsx:156`
- Cabecera: `components/mantencion/app/dialog.tsx:420`

**Evidencia:** `<button type="button" className="sheet-close" …>Cerrar</button>` en la cabecera, y además un `btns wide` «Cerrar» al final del cuerpo. UI-APP-24 está parcial y dejó estos pies.

**Impacto concreto:** Dos salidas con el mismo nombre en cada hoja, para una persona con poca práctica digital.

**Simplificación propuesta:** Quitar el pie de las hojas de sólo lectura. Se mantienen «Volver» (vuelve a la OT) y «Cancelar» en las hojas con formulario, que tienen guarda de cambios.

**Medición esperada:** 4 controles menos en total, uno por hoja.

**Conservación:** `F-APP-73` a `F-APP-75`.

#### SIM-APP-10 (S5) — El paso «Fotos» de la preventiva también exige «Notas», pero su título no lo dice
**Low · S**

**Dónde:**
- `lib/mantencion/client/flow-text.ts:14-21` (`fotos: "Fotos"`)
- `components/mantencion/app/step-fotos.tsx:43`
- `components/mantencion/jefatura/ot/record/record-step-fotos-revisar.tsx:128`

**Evidencia:** El paso pide «Notas · obligatorias», que se cumplen con el chip «Sin novedad». Si se toca «Revisar registro» sin notas, aparece un error en un paso que se llama «Fotos». Captura: `app/preventiva-mecanico-mob-07-fotos-vacio.png`.

**Impacto concreto:** Un error que no corresponde con el nombre del paso.

**Simplificación propuesta:** `stepTitle(kind, step)` en `flow-text.ts`: «Fotos y notas» sólo para la preventiva. Lo comparten la app y el PC. Las notas siguen siendo obligatorias.

**Medición esperada:** Sin cambio de toques.

**Conservación:** `F-APP-51` y `F-RPC-08`.

#### SIM-TRV-4 (S8) — Cuatro estados se rotulan o se pintan distinto según la pantalla
**Low · M**

**Dónde:**
- **Excel de OT, resolución de cada línea:** `lib/services/mantencion/work-orders/export-parts.ts:33-38` dice «Pendiente / Desde stock / En compra / Rechazada». El resto del módulo dice «Pedido / Reservado / En compra / Rechazado» (`lib/mantencion/parts-note-status.ts:56-61`).
- **«Anulado» de un registro:** gris (`neutral`) en `components/mantencion/jefatura/ot/ot-aside.tsx:157`; rojo (`danger`) en `components/mantencion/jefatura/shared/record-badges.tsx:19` y en `components/mantencion/jefatura/registros/records-table.tsx:62`. Además, `records-table.tsx` vuelve a escribir la lógica de `RecordStatusBadges` en vez de usarla.
- **«Próxima» de un equipo:** ámbar en `components/mantencion/jefatura/shared/equipment-state-badge.tsx:21` y en `components/mantencion/panel/looker/planning-tables.tsx:23`; naranja en `components/mantencion/panel/looker/planning-summary.tsx:23`. Los dos tonos aparecen dentro de la misma pestaña, Planificación.
- **Equipos sin preventiva o sin pauta:** «Sin información de preventiva» y «Sin preventiva» (`lib/mantencion/format.ts:170`, `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:157`); «Sin pauta» y «Sin pauta definida»; y el grupo se llama «Sin cálculo» (`planning-summary.tsx:26`) o «Sin dato» (`lib/services/mantencion/looker/planning-rules.ts:35`).

S8 queda **parcial**. OT y notas tienen una sola fuente en `lib/`, y la paridad de la app la vigila `components/__tests__/mantencion-paridad-estados.test.ts`. Lo de arriba es lo que quedó fuera de esa regla, junto con SIM-APP-4 y SIM-OT-9.

**Evidencia:** Ver las líneas citadas. Captura: `recorrido/03-panel-planificacion-jefe-desk.png`, donde la tira y la tabla de Planificación muestran «Próxima» con dos tonos.

**Impacto concreto:** El mismo estado cambia de color o de nombre de una pantalla a la siguiente, a veces dentro de la misma pestaña. Un registro anulado se ve gris en la OT y rojo en Registros.

**Simplificación propuesta:**
- El Excel de OT usa `LINE_STAGE_TEXT`.
- `ot-aside.tsx` y `records-table.tsx` usan `RecordStatusBadges`.
- «Próxima» se pinta siempre con el tono de `EquipmentStateBadge`, que es el que más gente ve.
- Se usa un solo nombre corto, «Sin preventiva» y «Sin pauta», en los ejes, los chips y la tira. El nombre largo queda sólo en el detalle.

**Medición esperada:** Un rótulo y un tono por estado en todo el módulo.

**Conservación:** `F-OT-73`, `F-OT-45`, `F-REG-21`, `F-REG-36` (insignias), `F-PAN-51`, `F-PAN-62` y `F-PAN-65` (Planificación). Todos los estados siguen visibles.

#### SIM-TRV-6 — Pedir un motivo escrito se resuelve de tres maneras, y el diálogo «Observar» no dice el mínimo de caracteres
**Low · M**

**Dónde:** las acciones sensibles de OT, registros, notas y equipos.
- **(a) `ConfirmDialog` con `reasonLabel`:** anular un registro (`components/mantencion/jefatura/registros/record-actions.tsx:162-176`) y anular una OT (`components/mantencion/jefatura/ot/ot-actions.tsx:354-370`).
- **(b) `NoteReasonDialog`,** que envuelve a (a), en 5 lugares: `bulk-lines-bar.tsx:140`, `note-line-actions.tsx:203`, `conciliation-list.tsx:93`, `note-header-actions.tsx:152` y `ot-parts-overview.tsx:36`, todos en `components/mantencion/jefatura/notas-pedido/`.
- **(c) `Dialog` con `Field` y `Textarea` armados a mano:** `ReasonDialog` (`components/mantencion/jefatura/ot/ot-action-dialogs/reason-dialog.tsx:18`), «Observar» (`record-actions.tsx:133-159`), y los motivos de `estimate-dialog.tsx:39`, `reclassify-dialog.tsx:132` y «Dar de baja» (`components/mantencion/jefatura/equipos/equipment-plan-form.tsx:90-95,138`).
- **La primitiva:** el campo de motivo de `components/ui/confirm-dialog.tsx:115-119` es un `<label>` y un `<textarea>` crudos, no `Field`. El texto «Mínimo 10 caracteres.» (`:129`) recién aparece al escribir y no está asociado al campo.
- **«Descartar cambios»** tiene 4 implementaciones: `use-ot-action.ts:62` con `parts.tsx:7`, `assign-equipment-dialog.tsx:42,90-96`, `equipment-plan-form.tsx:82,110` y `ot-record-sheet.tsx:90,220-229`.

**Evidencia:** `record-actions.tsx:156` deja «Enviar observación» deshabilitado mientras haya menos de 3 caracteres (`text.trim().length < 3`), pero el diálogo no dice cuál es el mínimo. El servidor sí lo dice (`app/(app)/mantencion/registros/[id]/actions.ts:26`).

**Impacto concreto:**
- Quien escribe «ok» para observar un registro ve el botón deshabilitado y no sabe por qué.
- Los diálogos de motivo se comportan distinto en foco inicial, aviso del mínimo y confirmación al descartar, según quién los programó.

**Simplificación propuesta:**
- `ConfirmDialog` pasa a usar `Field` y `Textarea` con `helper` «Mínimo {n} caracteres.» visible desde el inicio, foco inicial en el campo y la guarda de descartar.
- `ReasonDialog`, «Observar» y «Dar de baja» se migran a esa primitiva.
- `useDiscardGuard` y `DiscardConfirm` pasan a `components/mantencion/jefatura/shared/discard-guard.tsx` y los usan los tres lugares que hoy tienen su propia versión.
- El motivo sigue siendo obligatorio, y `recordAudit` no cambia.

**Medición esperada:** Una sola forma de pedir motivos, que dice su mínimo antes de escribir.

**Conservación:** `F-OT-57`, `F-OT-58`, `F-OT-62` a `F-OT-64`, `F-NP-26`, `F-NP-37` y `F-NP-39` a `F-NP-42`, `F-REG-32` y `F-REG-35` (observar y anular), y `F-FIC-08` (dar de baja). Conservan el motivo obligatorio y la trazabilidad.

#### SIM-TRV-7 — La unidad de medida tiene cinco nombres distintos, y «Odómetro»/«Horómetro» se escriben a mano en once lugares
**Low · S**

**Dónde:**
- **Rótulos de unidad:** «Unidad de control» en el Panel (`components/mantencion/panel/looker/filter-bar.tsx:155-166`), «Se mide en» en Nueva pauta (`components/mantencion/jefatura/pautas/new-schedule-dialog.tsx:64-65`), «Unidad de mantención» en Nuevo equipo (`components/mantencion/jefatura/equipos/equipment-form.tsx:298-306`), «Unidad de {equipo}» y «Unidad para todos los marcados» en Incorporar (`fleet-incorporation-panel.tsx:87,358-361`), y «Se medirá en» en la plantilla de importación.
- **Ternarios de «Odómetro» y «Horómetro»:** `components/mantencion/app/step-lectura.tsx:61`, `components/mantencion/app/ot-entry-form.tsx:132`, `components/mantencion/panel/looker/corrective-table.tsx:114,157`, `components/mantencion/jefatura/ot/record/record-step-lectura.tsx:146`, `app/(app)/mantencion/panel/planificacion-tab.tsx:72,126,129,154`, `planning-summary.tsx:21` y `planning-tables.tsx:73`. Ya existen `meterName` y `unitName` (`lib/mantencion/format.ts:24-30`).
- **«Días en taller»:** 5 formateadores. **«código · patente»:** 4 funciones.

S4 queda **descartada** como estaba planteada: las pestañas «Por kilómetros» y «Por horas» ya no existen. Ahora hay un solo parámetro `unidad=km|h` y una tabla por pestaña. Las opciones de unidad salen de una sola constante, `UNIT_OPTIONS`, y UI-TRV-11 está hecho. El problema que queda es el del enlace de la franja (SIM-PAN-1).

**Evidencia:** Ver las líneas citadas.

**Impacto concreto:** La misma pregunta, «¿en qué se mide?», aparece con cinco nombres según la pantalla. Cada cambio de vocabulario hay que hacerlo en once lugares.

**Simplificación propuesta:**
- En los formularios, el rótulo pasa a ser «Se mide en»; en el filtro del Panel, «Unidad».
- Usar `meterName` y `unitName` en todos los ternarios.
- Los formateadores de días se construyen sobre `workshopDaysText`. La app conserva su frase «En taller hace 3 días».
- Un solo `equipmentText` en `lib/mantencion/format.ts`, basado en `vehicleIdentityParts`.

**Medición esperada:** Sin cambio de clics. Un nombre por concepto.

**Conservación:** Los cinco controles de unidad se quedan, con las mismas opciones.

#### SIM-TRV-10 (S7) — En la hoja «Metadatos» de cada Excel, «Filas incluidas» suma las filas de todas las hojas
**Low · S**

**Dónde:** Todos los libros armados con `buildXlsxBuffer`. En Mantención: OT, registros, historial, equipos y Panel.
- `lib/reports/export-module/excel-builder.ts:71`
- `lib/reports/export-metadata.ts:54`

**Evidencia:**
```ts
rowCount: sheets.reduce((total, sheet) => total + sheet.rows.length, 0),
```
Medición en el navegador:
- 21 OT cerradas exportadas → «Filas incluidas: 212».
- 29 registros → 540.
- Panel → 53.
- Captura: `tareas-jefatura/t8-jefe-desk-ot-vacia-1-tras-clic.png`. La cifra se leyó del archivo descargado.

**Impacto concreto:** Quien coteja el archivo con la pantalla ve 212 contra 21 y no sabe cuál vale. Además, la hoja de metadatos es la que se usa como evidencia de qué se exportó.

**Simplificación propuesta:** «Filas incluidas» pasa a contar sólo la hoja principal (`sheets[0]`). Si hace falta, se agrega «Filas por hoja: Órdenes 21 · Ítems 64 · …». Es una primitiva compartida y el cambio vale para toda la plataforma.

**Medición esperada:** La cifra coincide con la lista: 21 y 21.

**Conservación:** `F-OT-71`, `F-REG-10`, `F-HIS-05`, `F-EQ-04` y `F-PAN-14`. No cambian las columnas.

### Informational

#### SIM-PAN-8 (S6) — El Panel arrastra código muerto y formateadores repetidos
**Informational · S**

**Dónde:**
- `components/mantencion/jefatura/panel/panel-equipment-filter.tsx` (55 líneas): no lo importa nadie, sólo 4 `vi.mock` en `app/(app)/mantencion/panel/page*.test.tsx`. Quedó huérfano con UI-PAN-12.
- `app/(app)/mantencion/panel/planificacion-tab.tsx:65`: `rawParams` se declara y nunca se lee.
- `app/(app)/mantencion/panel/reporte-equipos-section.tsx:56-58,73`: una condición que siempre es verdadera.
- `unit === "km" ? "kilómetros" : "horas"` y «Odómetro»/«Horómetro» se escriben a mano en `planificacion-tab.tsx:72,126,129,154`, `components/mantencion/panel/looker/planning-summary.tsx:21` y `components/mantencion/panel/looker/corrective-table.tsx:114,157`, aunque `lib/mantencion/format.ts:197-210` ya tiene `UNIT_OPTIONS`, `unitName`, `meterName` y `formatReading`.
- `formatReading` se reescribe en `lib/services/mantencion/looker/filters.ts:261`, `preventive-summary.ts:24`, `resolve.ts:143` y `planning-estimate.ts:65`.
- `/mantencion/indicadores` (`app/(app)/mantencion/indicadores/page.tsx:7-12`) es una redirección permanente sin fecha de retiro.

**Evidencia:** Ver las líneas citadas. S6 queda **parcial**:
- La barra es única (UI-PAN-12), pero muestra 3, 4 + 3 «Más filtros», 5 y 5 controles según la pestaña.
- El período va dentro de la barra, no en `PageHeader.actions`, por decisión de UI-PAN-12.

**Impacto concreto:** Mantenimiento: cada cambio de vocabulario de unidad hay que hacerlo en seis lugares.

**Simplificación propuesta:**
- Borrar `panel-equipment-filter.tsx` y los 4 `vi.mock`.
- Borrar `rawParams` y la condición redundante.
- Usar `unitName`, `meterName` y `formatReading` de `lib/mantencion/format.ts`.
- Fechar el retiro de `/mantencion/indicadores` para el 01-03-2027, junto con el de `camiones|maquinas`.

**Medición esperada:** Sin cambio visible.

**Conservación:** No toca ninguna función.

#### SIM-OT-8 (S9, S12) — La clasificación de la OT se edita en dos formularios copiados, y `OtActions` recibe 33 props
**Informational · M**

**Dónde:**
- `components/mantencion/jefatura/ot/ot-action-dialogs/reclassify-dialog.tsx:51,92-121`, frente a `components/mantencion/jefatura/ot/ot-request-fields.tsx:157,167-204`.
- `components/mantencion/jefatura/ot/ot-actions.tsx:32-103`: 33 props, más los 17 campos de `request`. `repair` y `maintenance` viajan dos veces.
- `app/(app)/mantencion/ot/[id]/page.tsx:117-169`

**Evidencia:**
- `toggleSpecialty` está escrita dos veces (`ot-request-fields.tsx:157` y `reclassify-dialog.tsx:54`).
- `reclassify-dialog.tsx:51` reimplementa `useFrozenBase` con `useState(base.expectedVersion)`.
- «Corregir tipo de acción» edita cuatro datos: tipo de acción, especialidades, faena de ejecución y horas hombre.

**Impacto concreto:**
- Las dos copias pueden divergir.
- El menú muestra «Editar orden» o «Corregir tipo de acción» según el estado, y el rótulo no dice que editan lo mismo.

**Simplificación propuesta:**
- Extraer `OtClassificationFields` (tipo de acción, especialidades y faena de ejecución) y usarlo en los dos formularios.
- Cambiar el rótulo del ítem a «Corregir clasificación».
- Que `OtActions` reciba un solo `model` serializable.
- Sacar el menú a `ot-actions-menu.tsx`, porque `ot-actions.tsx` tiene 374 líneas, sobre el objetivo de 300.
- Separar «Repuestos» de `ot-sections.tsx` (474 líneas) en `ot-parts-section.tsx`.

**Medición esperada:** Sin cambio visible, salvo el rótulo. Ningún archivo queda sobre 300 líneas.

**Conservación:** `F-OT-56` y `F-OT-57` conservan sus campos y sus reglas, con motivo obligatorio y `recordAudit` en la corrección.

#### SIM-OT-9 (S8) — Los rótulos de OT y el texto «código · patente» se escriben a mano en varios lugares
**Informational · S**

**Dónde:**
- `components/mantencion/jefatura/ot/ot-filters.ts:93-102` (`OT_TAB_LABELS`), frente a `lib/mantencion/work-order-states.ts:32-37`.
- `components/mantencion/jefatura/ot/ot-sections.tsx:202` («Pendiente»), frente a `app/(print)/mantencion/ot/[id]/print/ot-document.tsx:172` y `lib/services/mantencion/work-orders/export.ts:150` («Sin marcar»).
- `ot-document.tsx:108-109` («Kilometraje»/«Horómetro»), frente a `ot-sections.tsx:74-75` («Odómetro»).
- `components/mantencion/jefatura/ot/ot-table.tsx:39,57` («Esperando repuesto», «Devuelta N veces»), frente a `lib/services/mantencion/work-queue-sources.ts:272` («Esperando repuestos», «Devuelta a taller»).
- «código · patente» se arma a mano en 7 lugares: `app/(app)/mantencion/ot/page.tsx:157`, `new-ot-sheet.tsx:150`, `ot-labels.ts:91-95`, `components/mantencion/jefatura/notas-pedido/new-note-draft.ts:123`, `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:136`, `lib/services/mantencion/parts-notes/prefill.ts:13` y `…/parts-notes/query.ts:72`. Ya existe `vehicleIdentityParts` (`components/fleet/vehicle-identity.tsx:30-37`).

**Evidencia:** `OT_TAB_LABELS` repite a mano 4 de los 7 rótulos de `OT_STATUS_LABELS`. Un ítem sin marcar dice «Pendiente» en pantalla y «Sin marcar» en el impreso y el Excel.

**Impacto concreto:** El mismo estado de un ítem se lee con dos palabras según dónde se mire, y cada corrección de formato hay que hacerla siete veces. No produce errores de datos.

**Simplificación propuesta:**
- Derivar `OT_TAB_LABELS` de `OT_STATUS_LABELS`, con un mapa sólo para los tres plurales.
- Usar «Sin marcar» y «Odómetro» en todas partes.
- Una constante para «Esperando repuestos» y otra para «Devuelta a taller».
- Una función `vehicleLabel()` sobre `vehicleIdentityParts`, usada en los siete lugares. Así la tarjeta móvil de notas (`parts-notes-table.tsx:136`), que hoy incumple UI-TRV-2, queda corregida.

**Medición esperada:** Sin cambio de pasos. Una sola palabra por estado.

**Conservación:** `F-OT-76`, `F-OT-77`, `F-OT-78`, `F-OT-68`, `F-OT-72` y `F-NP-49` conservan los mismos datos.

#### SIM-REG-5 — La revisión en lote dibuja un tope de 200 registros que no se puede alcanzar, porque la página tiene 25
**Informational · S**

**Dónde:**
- `components/mantencion/jefatura/registros/record-selection.tsx:127,146,156`
- `lib/mantencion/record-review-batch.ts:15,52`
- `lib/services/mantencion/records-filters.ts:46`

**Evidencia:** La selección vive sobre las filas de la página (25 como máximo), así que la rama `tooMany` («Elige hasta 200 registros por vez.») nunca se activa. El servidor sí mantiene el tope. En el navegador, el lote cuesta 2 clics: «Seleccionar todos los de esta página» y «Marcar 24 como revisados». Captura: `tareas-jefatura/t5-jefe-desk-lote-1-seleccion.png`.

**Impacto concreto:** Es código y texto que no se ven. No hay efecto para el usuario.

**Simplificación propuesta:** Quitar la rama de la interfaz y dejar el tope en el servidor.

**Medición esperada:** Sin cambio visible.

**Conservación:** `F-REG-25` sigue igual.

#### SIM-HIS-5 (S2, S10) — «Respuestas de formularios» tiene su propia barra, tabla y tarjetas paralelas a las del Historial, y sus componentes viven en la carpeta de Registros
**Informational · M**

**Dónde:**
- `app/(app)/mantencion/registros/historicos/forms-responses-view.tsx` (164 líneas)
- `components/mantencion/jefatura/registros/historical-filters.tsx`, `historical-link-form.tsx` y `historical-import-panel.tsx`

**Evidencia:** La vista repite el patrón de `HistoryTable` (barra, tabla de 8 columnas, tarjetas y paginación) con otras columnas y otra barra. Medición en el navegador: 313 palabras sobre el pliegue, la cifra más alta del módulo. Captura: `recorrido/38-historial-formularios-jefe-desk.png`.

**Impacto concreto:** Dos implementaciones de la misma lista en la misma ruta. Después del corte del 01-12-2026, los formularios dejan de crecer.

**Simplificación propuesta:**
- Mover los tres archivos a `components/mantencion/historial/`.
- Compartir `ResponsiveDataList` y el control de período de SIM-HIS-3.
- Evaluar retirar la vista cuando `countHistoricalPending` llegue a 0 durante un mes. Es una decisión de producto.

**Medición esperada:** Sin cambio de pasos. Un control de período menos.

**Conservación:** `F-HIS-27` a `F-HIS-33`, `F-IMP-11` y `F-IMP-12` siguen.

#### SIM-FIC-2 (S1) — Una tercera vista de la hoja de vida en la ficha (`SignedRecordsSection`) no la ve ningún rol por defecto
**Informational · S**

**Dónde:**
- `components/mantencion/jefatura/equipos/equipment-life-section.tsx:77-166`
- `app/(app)/flota/[id]/mantencion/page.tsx:108-112`

**Evidencia:** La rama sólo se pinta cuando `!canSeeHistory`, es decir, sin `view_all` ni `view_worksite`. La ficha exige `view_worksite`, `view_all` o `manage` (`lib/services/vehicle-ficha.ts:28`). El único rol por defecto con `mant:equipment:manage` es `jefe_mantencion`, que también tiene `view_all`.

**Impacto concreto:** Son 90 líneas de UI, con 8 columnas, totales y paginación `?vida=`, que hay que mantener sincronizadas sin que nadie las vea.

**Simplificación propuesta:**
- Retirar la rama y sus consultas de pantalla. `loadLifeRows` se queda para el Excel.
- Un rol personalizado sin lectura ve el estado vacío de la línea de tiempo.
- `equipment-life-section.tsx` baja de 309 líneas a unas 215.

**Medición esperada:** Sin cambio visible con los roles por defecto.

**Conservación:** `F-FIC-16` hoy no lo alcanza ningún rol por defecto. Sus datos siguen en el Excel de la ficha (`F-FIC-07`).

#### SIM-IMP-3 — Las tres hojas de estilo de impresión comparten una base copiada que ya divergió
**Informational · M**

**Dónde:**
- `app/(print)/mantencion/ot/[id]/print/ot-print-styles.ts`
- `app/(print)/mantencion/registros/[id]/print/record-print-styles.ts`
- `app/(print)/mantencion/informe/informe-print-styles.ts`

**Evidencia:**
- El color de `h2` es `#14532d` en la OT y en el informe, y `#1e6e3e` en el registro.
- `dl.grid dt` es `#33373b` en una hoja y `#4b4f54` en otra.
- El `h1` mide 17, 18 o 20 px según el impreso.
- `td`, `th` y `.sheet` están copiados en las tres.

**Impacto concreto:** Tres impresos de la misma plataforma que no parecen de la misma familia.

**Simplificación propuesta:**
- Crear `lib/pdf/print-base-styles.ts` con la base: `@page`, `.sheet`, `.head`, `table`, `h2` y `dl.grid`. Cada hoja agrega sólo lo suyo.
- El `@page` debe seguir coincidiendo con `a4PdfOptions()`.

**Medición esperada:** Sin cambio de contenido.

**Conservación:** `F-PRN-22`.

#### SIM-APP-11 — La app tiene dos caminos para decir «el equipo está en taller», con datos distintos, mezclados en la misma lista
**Informational · S**

**Dónde:**
- Correctiva sin OT: `components/mantencion/app/step-trabajo.tsx:111-129` y `components/mantencion/app/workshop-sheet.tsx`.
- OT: `components/mantencion/app/ot-entry-form.tsx`.
- Lista común: `components/mantencion/app/home-lists.tsx:33-66`.

**Evidencia:**
- La tarjeta de OT dice «En taller» (estado `en_ejecucion`).
- La sección «Equipo en taller» dice «En taller hace 8 días. Toca actualizar.», con «Actualizar estado».
- El servidor no deja mezclar los dos caminos (`lib/services/mantencion/records-create.ts:225-227`).
- Capturas: `app/hoy-mecanico-mob-05-scroll2560.png`, `app/taller-mecanico-mob-01-actualizar-estado.png`.

**Impacto concreto:** Un equipo en taller aparece con datos y acciones distintas según por dónde entró. Es una regla de negocio, no un defecto de pantalla.

**Simplificación propuesta:** No tocar la regla. Cada tarjeta de «Equipo en taller» dice de dónde viene: «Por OT-xxxx» o «Por correctiva MC-xxxx».

**Medición esperada:** Sin cambio de toques.

**Conservación:** `F-APP-29`, `F-APP-50` y `F-APP-68`.

#### SIM-TRV-2 — Componentes y constantes duplicados dentro de la app, sin efecto visible
**Informational · S**

**Dónde:**
- `Fold`: `components/mantencion/app/ot-lists.tsx:33-49` y `my-notes-sheet.tsx:82-94`.
- `Row` (`dt`/`dd`): `ot-sheet.tsx:34-41`, `record-detail-sheet.tsx:18-26` y `step-revisar.tsx:14-24`.
- `ACTION_LABEL`: `ot-sheet.tsx:25-31`, frente a `OT_ACTION_LABEL` en `lib/mantencion/client/home-model.ts:98-104`.
- `flags.canFinish`: se calcula en `lib/mantencion/client/ot-model.ts:369` y nadie lo lee.
- `EquipmentSummary` vive dentro de `step-lectura.tsx:16`.

**Evidencia:** Ver las líneas citadas.

**Impacto concreto:** No hay efecto visible. Cada copia es un lugar más donde las versiones pueden divergir.

**Simplificación propuesta:**
- Un `Fold` y un `DefinitionRow` en `components/mantencion/app/ui.tsx`.
- Un solo `OT_ACTION_LABEL`.
- Borrar `canFinish` y `OtSource`.
- `EquipmentSummary` pasa a su propio archivo.

**Medición esperada:** Sin cambio visible.

**Conservación:** No toca ninguna función.

#### SIM-TRV-5 (S7) — Hay tres envoltorios de exportación de una línea, hojas de Excel copiadas en dos libros y columnas en distinto orden
**Informational · M**

**Dónde:**
- **Envoltorios:** `app/(app)/mantencion/ot/ot-export-button.tsx`, `app/(app)/mantencion/registros/records-export-button.tsx` y `app/(app)/mantencion/registros/historicos/history-export-button.tsx`, cada uno de 9 a 12 líneas. `app/(app)/mantencion/pautas/page.tsx:37` ya usa `<ExportButton action={…} />` directamente.
- **Hojas copiadas:** «Ítems de preventivas» y «Repuestos» aparecen en `lib/services/mantencion/export-records.ts:204-229` y en `lib/services/mantencion/export-equipment-history.ts:129-146`. En el segundo libro tienen 4 columnas guía en vez de 5 y no traen «Faena».
- **Orden y nombres de columnas:** «Patente, Código» en `export-planning.ts:64`, `export-corrective.ts:59` y `export-preventive.ts:50`, mientras la pantalla muestra primero el código (UI-TRV-2). «Horas» en un libro y «Horas hombre» en otro.
- **Mismo registro en tres libros:** 44 columnas en Registros, 23 en «Registros firmados» de la ficha y 19 en el Historial.

S7 queda **parcial**. 15 de los 17 disparadores envuelven `ExportButton`, `ExportLink` o `PdfDownloadButton`. Los otros 2 usan `useXlsxExport`. Ninguno duplica la descarga en base64 ni necesita `ExportDialog`, porque los filtros ya están en la URL.

**Evidencia:** Ver las líneas citadas. Medición en el navegador:
- Las 6 exportaciones (OT, registros, historial, equipos, notas y Panel) cuestan 1 clic, sin diálogo, y respetan los filtros visibles.
- Con 0 filas, la de OT sólo avisa con un toast.
- La de notas es un `<a>` con un `aria-label` de 120 caracteres.
- `supervisor_mantencion` y `jefa_chome` no tienen exportar en Notas, porque no tienen `mant:np:export`; todas las demás exportaciones usan `mant:export`.
- Capturas: `tareas-jefatura/t8-jefe-desk-ot-vacia-1-tras-clic.png`, `tareas-jefatura/t8-jefe-desk-notas-0-antes.png`, `tareas-jefatura/t8-supervisor-desk-notas-0-antes.png`.

**Impacto concreto:** Mantenimiento: cada columna nueva hay que agregarla en dos libros, y quien cruza dos Excel encuentra el código y la patente en distinto orden.

**Simplificación propuesta:**
- Cada página usa `<ExportButton action={exportXAction} … />` y se borran los tres envoltorios.
- Las hojas de detalle se arman en un solo constructor compartido, `buildRecordDetailSheets`.
- Todos los libros usan «Código, Patente» y «Horas hombre».
- El Excel de la ficha reutiliza la hoja «Registros» de 44 columnas, filtrada al equipo.

**Medición esperada:** Sin cambio de clics. Mismo orden de columnas en todos los libros.

**Conservación:** `F-OT-22`, `F-OT-71` a `F-OT-74`, `F-REG-10`, `F-REG-33`, `F-HIS-05`, `F-FIC-07`, `F-EQ-04`, y `F-PAN-10` a `F-PAN-12`. Ninguna exportación pierde columnas: sólo cambian el orden de dos columnas y el nombre de una. El permiso `mant:export` se sigue exigiendo en cada acción.

#### SIM-TRV-8 — Primitivas copiadas a mano: seis andamiajes de chips de filtro, `PanelTabs` y dos menús «Más acciones»
**Informational · M**

**Dónde:**
- **Chips de filtro:** `components/mantencion/jefatura/registros/records-filters.tsx:56-77`, `components/mantencion/jefatura/equipos/equipment-filters.tsx:59-80`, `components/mantencion/jefatura/ot/ot-list-filters.tsx:68-72`, `components/mantencion/jefatura/notas-pedido/parts-notes-filters.tsx:50-56`, `components/mantencion/historial/history-filters.tsx:69-86` y `components/mantencion/jefatura/registros/historical-filters.tsx:30-41`.
- **Pestañas:** `components/mantencion/panel/looker/panel-tabs.tsx:30-62` copia las clases de `components/ui/stage-tabs.tsx:63-91`.
- **«Más acciones»:** `components/mantencion/jefatura/ot/ot-actions.tsx:239` y `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:75-86`, con el mismo arreglo para el clic fuera.
- **Selectores de la barra:** miden `sm:h-8` (32 px) en 5 archivos, mientras el botón «Más filtros» mide 34 px (`components/ui/filter-toolbar.tsx:84`).

**Evidencia:** En 4 archivos se repite `const add = (key, label, value, displayValue, inBar = false) => { if (value) chips.push({…}) }`, junto con `labelOf`, `inList` y una lista de claves para «Limpiar».

**Impacto concreto:** Mantenimiento. Cuando la regla `inBar` cambió el 30-11, hubo que tocar seis copias.

**Simplificación propuesta:**
- `useFilterChips(definitions)` junto a `useUrlFilters` (`lib/hooks/use-url-filters.ts`).
- `StageTabs` acepta `hrefFor?` y `PanelTabs` lo usa.
- Un `MoreActionsMenu` común, que también sirve para SIM-REG-3.
- Los selectores de la barra pasan a `sm:h-[var(--control-height)]`.

**Medición esperada:** Sin cambio visible. Cada barra de filtros baja unas 20 líneas.

**Conservación:** No cambia ninguna función.

#### SIM-TRV-9 — Código sin uso, incluida una acción de servidor que reemplaza todos los equipos de una pauta y que ya no usa la interfaz
**Informational · S**

**Dónde:**
- **Exportaciones sin llamador:** `components/mantencion/jefatura/panel/panel-equipment-filter.tsx` (ver SIM-PAN-8), `NOTE_REASON_MIN`, `NOTE_REASON_MAX` y `STAGE_TEXT` (`components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:25,26,300`), `workOrderFilterCount` (`components/mantencion/jefatura/ot/ot-filters.ts:88`), `countsFromForms` (`lib/mantencion/forms-cutover.ts:26`) y `noteAgeBucketKey`, entre 19 en total.
- **`assignEquipmentAction`** (`app/(app)/mantencion/pautas/[id]/actions.ts:137`) reemplaza todo el conjunto de equipos de una pauta. UI-PAU-9 la sustituyó por `assignEquipmentChangesAction` (`:111-132`), porque la versión vieja soltaba equipos de otras faenas. Sólo la usa su test, pero sigue exportada desde un archivo de acciones, así que se puede invocar. Exige `mant:schedules:manage` y alcance de faena.
- **`fleet-incorporation-panel.tsx:375-421` y `:422-478`:** la vista de tarjetas (`md:hidden`) y la tabla (`hidden md:block`) siguen ambas en el DOM, aunque UI-EQ-13 figura como hecho. El archivo pasó de 408 a 487 líneas, cerca del techo de 500.
- `components/ui/confirm-dialog.tsx:115-119`: ver SIM-TRV-6.

**Evidencia:** Ver las líneas citadas.

**Impacto concreto:**
- Una acción de servidor que ya no se usa amplía la superficie que hay que mantener y revisar. La seguridad queda fuera del alcance de esta auditoría, pero retirarla es simplificar.
- Las dos vistas de incorporación montan dos veces cada fila, con sus campos y su estado.

**Simplificación propuesta:**
- Borrar las exportaciones sin uso, `assignEquipmentAction` y su test.
- En `fleet-incorporation-panel.tsx`, renderizar una sola vista según el ancho, con `ResponsiveDataList`, y dividir el archivo en `fleet-incorporation-panel.tsx` y `fleet-incorporation-rows.tsx` para que quede bajo 300 líneas.

**Medición esperada:** Sin cambio visible.

**Conservación:** No cambia ninguna función. `F-PAU-06` sigue con `assignEquipmentChangesAction`.

## Anexo: inventario de funciones

El inventario se armó leyendo el código de `223aff564`. La columna «Afectada por» lista los `SIM-` que tocan cada función, y la «Conservación» de cada hallazgo dice adónde va. Una función con esa columna vacía no cambia.

**Roles:**

| Sigla | Rol |
|---|---|
| JM | `jefe_mantencion` |
| SM | `supervisor_mantencion` |
| AC | `admin_contrato` |
| JC | `jefa_chome` |
| ME (M en la app) | `mecanico` |
| S (en la app) | `supervisor_mantencion` |
| J (en la app) | `jefe_mantencion` |
| adm | `administrador` |
| sec | secretaría |

**Rutas abreviadas:**

| Sigla | Ruta |
|---|---|
| `pOT` | `app/(app)/mantencion/ot/page.tsx` |
| `pOTd` | `app/(app)/mantencion/ot/[id]/page.tsx` |
| `aOT` | `app/(app)/mantencion/ot/actions.ts` |
| `aOTd` | `app/(app)/mantencion/ot/[id]/actions.ts` |
| `pNP` | `app/(app)/mantencion/notas-pedido/page.tsx` |
| `pNPd` | `app/(app)/mantencion/notas-pedido/[id]/page.tsx` |
| `pNPn` | `app/(app)/mantencion/notas-pedido/nueva/page.tsx` |
| `aNP` | `app/(app)/mantencion/notas-pedido/actions.ts` |
| `aNPb` | `app/(app)/mantencion/notas-pedido/bulk-actions.ts` |
| `aNPn` | `app/(app)/mantencion/notas-pedido/nueva/actions.ts` |
| `pREP` | `app/(app)/mantencion/repuestos/page.tsx` |
| `pREPd` | `app/(app)/mantencion/repuestos/[id]/page.tsx` |
| `aREP` | `app/(app)/mantencion/repuestos/actions.ts` |
| `OT/` | `components/mantencion/jefatura/ot/` |
| `NP/` | `components/mantencion/jefatura/notas-pedido/` |
| `REPC/` | `components/mantencion/repuestos/` |
| `SOT` | `lib/services/mantencion/work-orders/` |
| `MF` y `MAN` | `modules/mantencion-equipos/manifest.ts` |
| `MFR` | `modules/repuestos/manifest.ts` |
| `REG` | `app/(app)/mantencion/registros` |
| `REGid` | `app/(app)/mantencion/registros/[id]` |
| `HIS` | `app/(app)/mantencion/registros/historicos` |
| `EQ` | `app/(app)/mantencion/equipos` |
| `FIC` | `app/(app)/flota/[id]/mantencion` |
| `cReg` | `components/mantencion/jefatura/registros` |
| `cHis` | `components/mantencion/historial` |
| `cEq` | `components/mantencion/jefatura/equipos` |
| `cSh` | `components/mantencion/jefatura/shared` |
| `svc` | `lib/services/mantencion` |

**Permisos de la app del mecánico:**

| Clave | Permiso |
|---|---|
| A | `mant:app:use` |
| O | `mant:ot:execute` |
| N | `mant:np:create` |
| NV | `mant:np:create` o `mant:np:view_own` |
| PC | `mant:app:use` más `mant:ot:execute` o `mant:ot:manage` |
| LOC | sólo local en el teléfono |

**Alcance:**
- JM y JC leen globalmente.
- SM y AC leen por faena.
- ME lee sólo lo suyo.
- La lectura de un registro sigue al equipo, pero sólo se actúa en la faena del registro.
- En cada fila, el permiso es el que exige el servidor; que un botón esté oculto no cuenta como permiso.

### Órdenes de trabajo, notas de pedido y catálogo de repuestos

| ID | Superficie | Tipo | Función | Permiso en servidor | Roles | Fuente | Afectada por |
|---|---|---|---|---|---|---|---|
| F-OT-01 | Menú «Órdenes de trabajo» | Puerta | Entrada a `/mantencion/ot`, con número (badge) = filas de OT de la cola personal | `requireAnyPermission` `pOT:59`; badge `app/(app)/layout.tsx:199` | JM·SM·AC·JC·ME | `MF:91-98`, `app/(app)/layout.tsx:199` | SIM-NAV-1, SIM-OT-1 |
| F-OT-02 | Enlaces desde Panel, Control operacional, Inicio, hoja de vida del equipo, ficha de Flota | Puerta | `?estado=abiertas`, `?estado=solicitada&faena=`, `?estado=&faena=&equipo=`, `?equipo=<id>&estado=`; folio → `/mantencion/ir` | misma de la lista | JM·SM·AC·JC·ME | `app/(app)/control-operacional/attention-tiles.ts:39`; `app/(app)/dashboard/sections/fleet-section.tsx:170`; `components/mantencion/jefatura/panel/panel-today.tsx:60`; `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:55,78`; `components/mantencion/jefatura/equipos/equipment-life-section.tsx:191`; `app/(app)/flota/[id]/flota/page.tsx:265`; `app/(app)/mantencion/ir/resolve-folio.ts:35` |  |
| F-OT-03 | Paleta de comandos | Puerta | «Abrir la orden de trabajo OT-…» | `requiresTarget: "/mantencion/ot"` | los que ven la ruta | `components/layout/command-palette.tsx:59-68` |  |
| F-OT-04 | Prevención › inspección › derivar hallazgo | Puerta | Crea una OT correctiva automática si el sujeto es un equipo (sin formulario; si ya hay una viva la reutiliza) | `prevention:inspections:execute` (`app/(app)/prevencion/inspecciones/actions.ts`, `createFindingCapaAction`) | Prevención, no Mantención | `lib/services/prevention-inspections/runs.ts:875-960` |  |
| F-OT-05 | Lista · acceso | Estado | Sin permiso → `/forbidden`; ME ve sólo las suyas | `pOT:59-62` | todos | `SOT/access.ts:44-53` |  |
| F-OT-06 | Lista · pestaña por defecto | Vista | Sin `?estado=` redirige a la primera etapa del flujo con trabajo (JM: «Por asignar»; ME sin «Por asignar») | — | todos | `pOT:76-87`; `OT/ot-filters.ts:77-80` | SIM-OT-1 |
| F-OT-07 | Pestañas de estado | Filtro | 7 pestañas con conteo: Por asignar · Asignadas · En taller · Por recibir · Por conformidad · Cerradas · Anuladas. Sólo «Por asignar» lleva el conteo naranja; ME no la ve | — | todos | `OT/ot-filters.ts:70,93-112`; `pOT:73-75,146` | SIM-OT-1, SIM-OT-10 |
| F-OT-08 | `?estado=abiertas` | Vista | «Todas las abiertas» (suma de las 5 primeras); ya no es pestaña, sólo chip «Estado: todas las abiertas» | — | todos | `OT/ot-filters.ts:62-69`; `OT/ot-list-filters.tsx:67` | SIM-OT-10 |
| F-OT-09 | Búsqueda | Filtro | Texto libre en el servidor: folio, equipo (código o patente) o solicitante | — | todos | `OT/ot-list-filters.tsx:101-107` | SIM-OT-10 |
| F-OT-10 | Faena | Filtro | Select; sólo si el alcance tiene más de una faena | — | todos | `OT/ot-list-filters.tsx:108-110` |  |
| F-OT-11 | Mecánico | Filtro | Select «Todos los mecánicos» | — | todos | `OT/ot-list-filters.tsx:111` |  |
| F-OT-12 | Pedida (período) | Filtro | `PeriodControl` en rango sobre la fecha de la orden (`desde`/`hasta`) | — | todos | `OT/ot-list-filters.tsx:113` |  |
| F-OT-13 | Chips sin control | Filtro | «Equipo» (`?equipo=`), «Cerradas entre…» (`cerradaDesde/cerradaHasta`) y «Repuestos: pendientes» (`?repuestos=pendientes`): llegan por enlace y se quitan desde el chip | — | todos | `OT/ot-list-filters.tsx:70-85`; `OT/ot-filters.ts:17` |  |
| F-OT-14 | Limpiar filtros / quitar chip | Acción | Quita todos los filtros (y «todas las abiertas») sin cambiar de pestaña | — | todos | `OT/ot-list-filters.tsx:90-99` |  |
| F-OT-15 | Orden de la lista | Orden | Fijo: creación descendente; no hay control de orden ni columnas ordenables | — | todos | `SOT/query/list.ts:186` |  |
| F-OT-16 | Tabla (escritorio) | Dato | Columnas por pestaña: «Por asignar» 8 (Folio, Equipo, Faena, Tipo, Tipo de acción, Pedida el, Hace, Solicitante); «Asignadas» 7 (Folio…Tipo de acción, Estado, Mecánico); las otras 5 pestañas 10 (+ Ingreso, Entrega estimada, Días en taller) | — | todos | `OT/ot-table.tsx:83-87,150-175` |  |
| F-OT-17 | Tarjetas (móvil) | Vista | La misma fila como tarjeta; folio = enlace; campos vacíos se omiten; el badge de estado siempre va | — | todos | `OT/ot-table.tsx:98-148` |  |
| F-OT-18 | Marcas de fila | Dato | «Equipo ahora en X» (traslado), «Devuelta N veces», «Esperando repuesto», «Vencida» (entrega estimada), «Hoy/N días» (espera), fila anulada en gris | — | todos | `OT/ot-table.tsx:19-27,37-49,51-63,73-77,178` |  |
| F-OT-19 | Paginación | Vista | 25 por página | — | todos | `OT/ot-filters.ts:9`; `pOT:178` |  |
| F-OT-20 | Vacíos | Estado | 7 textos por pestaña, uno con filtros; CTA: «Crear la primera orden»/«Nueva orden», «Ver todas las abiertas», «Quitar los filtros» | CTA de crear: `mant:ot:create` | todos | `pOT:36-53,161-174` | SIM-TRV-3 |
| F-OT-21 | Error y carga | Estado | `error.tsx` (Intentar de nuevo · Reportar · Ir a Órdenes de trabajo) y `loading.tsx` | — | todos | `app/(app)/mantencion/ot/error.tsx`, `loading.tsx` |  |
| F-OT-22 | «Exportar Excel» (lista) | Export | Libro de 4 hojas con los filtros de la URL (ver F-OT-71 a 75) | `view_worksite\|view_all\|execute` `aOT:81` **y** `mant:export` `aOT:83` | JM·SM·AC·JC | `app/(app)/mantencion/ot/ot-export-button.tsx`; `pOT:69,138` | SIM-TRV-5 |
| F-OT-23 | «Historial de mantenciones» (enlace) | Puerta | Sólo en la pestaña «Cerradas»; conserva `?faena=` | `mant:records:view_worksite\|view_all` | JM·SM·AC·JC | `pOT:71,131-137` |  |
| F-OT-24 | «Nueva orden» (cabecera) | Acción | Abre el Sheet de alta | `mant:ot:create` `aOT:33` | JM·AC | `pOT:66,139`; `OT/new-ot-sheet.tsx:73-115` |  |
| F-OT-25 | Formulario «Nueva orden de trabajo» | Dato | 13 campos: Equipo\* (Combobox), Faena de imputación (sólo lectura al elegir equipo), Tipo de acción, Especialidades (checkboxes), Tipo de trabajo\* (Reparación/Mantención), Fecha de la orden\*, Solicitante\*, Reparación\* (si marcada), Trabajos anexos (lista ≤12, si Reparación), Mantenciones solicitadas (lista ≤12, si Mantención), Faena de ejecución (opcional), Observaciones, Mecánico (según rol) | `aOT:33` + `SOT/create.ts` | JM·AC | `OT/new-ot-sheet.tsx:174-265`; `OT/ot-request-fields.tsx:155-281` | SIM-OT-12, SIM-OT-7 |
| F-OT-26 | Mecánico al crear | Dato | JM: select opcional («Dejar por asignar»). AC: se asigna sólo al mecánico de la faena del equipo; con varios elige; sin mecánico queda por asignar | `SOT/create.ts:275-294` (`worksiteAssignee`) | JM·AC | `OT/new-ot-sheet.tsx:226-256` | SIM-OT-12 |
| F-OT-27 | Guardas del alta | Estado | Descartar con texto pide confirmar (UI-OT-6); Enter avanza campo (UI-OT-5); idempotencia por `clientRequestId`; errores bajo su campo y aviso general si el campo no se ve | — | JM·AC | `OT/new-ot-sheet.tsx:75-89,127-142,164-172` |  |
| F-OT-28 | Puerta de alta desde la ficha del equipo | Puerta | «Crear orden de trabajo» con el equipo precargado; si el equipo está de baja, aviso «no admite órdenes» | `mant:ot:create` | JM·AC | `app/(app)/flota/[id]/mantencion/page.tsx:133-153`; `components/mantencion/jefatura/equipos/equipment-detail-view.tsx:199` | SIM-OT-7 |
| F-OT-29 | Detalle · acceso | Estado | `view_*\|execute`; OT inexistente o fuera de alcance = 404 | `pOTd:50-58` | todos | `SOT/access.ts:116-122` |  |
| F-OT-30 | Detalle · cabecera | Dato | Título `folio · equipo`, descripción `tipo · faena`, miga | — | todos | `pOTd:107-115` | SIM-OT-2 |
| F-OT-31 | Aviso «Esta orden está anulada» | Estado | Motivo, quién y cuándo | — | todos | `OT/ot-sections.tsx:446-454` |  |
| F-OT-32 | Aviso «El equipo está ahora en X…» | Estado | Sólo OT abierta cuyo equipo se trasladó | — | todos | `OT/ot-sections.tsx:433-443` |  |
| F-OT-33 | Aviso «devuelta N veces / reabierta» | Estado | Sólo «En taller»; último motivo, etapa, quién y cuándo | — | todos | `OT/ot-sections.tsx:461-474` |  |
| F-OT-34 | Sección «Avance» | Dato | Insignia de estado, «siguiente paso» en una frase, «Entrega estimada» (en taller) y 4 etapas (Ingreso a taller, Salida de taller, Recepción del equipo, Conformidad en faena) con fecha o «Pendiente» y 1-3 líneas de detalle | — | todos | `OT/ot-sections.tsx:53-141`; `OT/ot-labels.ts:14-22,146-160` |  |
| F-OT-35 | Sección «Datos de la orden» | Dato | Casillas Reparación/Mantención + 11 datos: Fecha de la orden, Solicitante, Equipo (enlace a su ficha), Mecánico (con «desde»), Creada por, Tipo de acción, Especialidades, Faena de imputación, Faena de ejecución (si hay), Horas hombre, Días en taller | enlace a ficha: `VEHICLE_FICHA_AREA_PERMISSIONS.mantencion` `pOTd:76` | todos | `OT/ot-sections.tsx:148-178` | SIM-OT-2 |
| F-OT-36 | «Reparación» | Dato | Descripción; sólo si la OT pide Reparación | — | todos | `OT/ot-sections.tsx:190-197` |  |
| F-OT-37 | «Trabajos anexos (reparación)» y «Mantenciones solicitadas o asignadas en taller» | Dato | Tabla N°, Trabajo (con «Agregado en el taller»), ¿Realizado? (Sí/No/Pendiente + quién y cuándo), Nota; no se dibuja sin líneas | — | todos | `OT/ot-sections.tsx:199-245` |  |
| F-OT-38 | Tarjeta «Repuestos» | Dato | Botones «Pedir repuestos» (primario) y «Solicitar compra» (secundario) + 4 subbloques (F-OT-39 a 42); sin nada, una línea de texto | `mant:np:create` (`pOTd:74`); `repuestos:create` (`pOTd:69-71`) | «Pedir repuestos»: JM·SM·ME; «Solicitar compra»: JM·SM·AC | `OT/ot-sections.tsx:273-416` | SIM-OT-11, SIM-OT-4 |
| F-OT-39 | Subbloque «Notas de pedido» | Dato | Por nota: código (enlace con permiso), insignia de estado, «Equipo detenido», y por línea la cadena Pedido → En compra → Llegó → Usado o «Rechazado: motivo» | `PARTS_NOTES_VIEW_PERMISSIONS` (`pOTd:83`) | JM·SM·AC·JC·ME | `NP/ot-parts-overview.tsx:78-107` | SIM-OT-6 |
| F-OT-40 | Subbloque «Reservados sin usar» + «Liberar» | Acción | Lista lo reservado; «Liberar» pide cantidad y motivo | `mant:np:manage` `aNP:225` | SM·JM·AC | `NP/ot-parts-overview.tsx:26-61,108-125`; `aNP:224-250` |  |
| F-OT-41 | Subbloque «Solicitudes de compra» | Dato | Tabla de 7 columnas (Solicitud, Repuesto, Cantidad, Estado, Orden de compra, Entrega estimada, Recibido) o tarjetas móvil | enlaces: `repuestos:view_all`, `repuestos:catalog` | JM·SM·AC·JC | `OT/ot-sections.tsx:313-384` | SIM-OT-6 |
| F-OT-42 | Subbloque «Declarados en los registros» | Dato | Repuestos que los registros enlazados declararon usar, con estado de stock (Descontado, Pendiente de conciliar, Revertido, Sin movimiento) | — | todos | `OT/ot-sections.tsx:394-413`; `NP/ot-parts-overview.tsx:134-161` |  |
| F-OT-43 | «Trabajo realizado» · «Observaciones» | Dato | Dos tarjetas de texto, sólo si hay texto | — | todos | `OT/ot-sections.tsx:181-188,419-426` | SIM-OT-5 |
| F-OT-44 | Lateral «Movimientos» | Dato | Línea de tiempo con todos los eventos (22 tipos): hora, quién, rótulo, insignia de estado nuevo, cambio, línea de nota con enlace, clasificación antes → después, motivo | enlace a nota: `PARTS_NOTES_VIEW_PERMISSIONS` | todos | `OT/ot-aside.tsx:81-133`; `OT/ot-labels.ts:29-52,70-84` |  |
| F-OT-45 | Lateral «Registros y origen» | Dato | «Registros firmados» (folio con enlace si puede abrirlo, tipo, fecha, «Anulado») y «Hallazgo de inspección» (enlaces a la inspección y a la CAPA); siempre dibujado | enlaces: `canOpen` por registro | todos | `OT/ot-aside.tsx:136-185` | SIM-OT-2, SIM-TRV-4 |
| F-OT-46 | «Registrar ingreso» / «Corregir ingreso» | Acción | Diálogo: Taller (interno/externo), Taller externo, Encargado, Operador (Combobox libre), Fecha y hora\*, Odómetro u horómetro\* (según unidad; compara con la última lectura; salto se confirma), Entrega estimada\* (bloqueada al corregir) | `execute\|manage` `aOTd:84-89`; servicio exige asignado o JM | ME·SM·JM | `OT/ot-action-dialogs/entry-dialog.tsx:26-184`; `OT/ot-actions.tsx:183-187,259` |  |
| F-OT-47 | «Registrar trabajo» (correctiva/preventiva) | Acción | Botón primario en taller mientras falta el registro; con dos tipos posibles es menú «Correctiva / Preventiva (el equipo no tiene pauta)». Abre el Sheet de 4-5 pasos de F-OT-70 | `mant:app:use` + `execute\|manage` `aOTd:133-136` | ME·SM·JM | `OT/ot-actions.tsx:188-208` |  |
| F-OT-48 | «Registrar salida» | Acción | Diálogo: Fecha y hora\*, Trabajo realizado, Horas hombre, Nota; el botón se bloquea y la descripción dice qué falta (ítems sin marcar, registro) | `execute\|manage` `aOTd:97-99` | ME·SM·JM | `OT/ot-action-dialogs/finish-dialog.tsx:18-112`; `OT/ot-actions.tsx:209-213` | SIM-OT-5 |
| F-OT-49 | «Recibir equipo» | Acción | Diálogo: Fecha y hora (no anterior a la salida), «Recibió» | `mant:ot:receive` `aOTd:100-102`; faena actual del equipo | AC·JM | `OT/ot-action-dialogs/receipt-dialog.tsx:18-86`; `OT/ot-actions.tsx:214-216` |  |
| F-OT-50 | «Dar conformidad» | Acción | Mismo diálogo en modo conformidad; avisa de la CAPA acreditada y de lo reservado que pasa a stock libre; cierra la OT | `mant:ot:conform` `aOTd:108-110` | AC | `OT/ot-actions.tsx:217-221,329-338` |  |
| F-OT-51 | «Asignar» / «Reasignar» | Acción | En «Por asignar» es botón primario; en otros estados va en el menú. Diálogo con select de mecánico (con sus faenas) | `mant:ot:manage` `aOTd:77-79` | JM | `OT/ot-actions.tsx:223-227,251-253`; `OT/ot-action-dialogs/assign-dialog.tsx` | SIM-OT-14 |
| F-OT-52 | «Descargar PDF» | Export | `PdfDownloadButton` a `/api/mantencion/ot/[id]/pdf` | `view_worksite\|view_all` | JM·SM·AC·JC | `OT/ot-actions.tsx:229-231`; `pOTd:64` |  |
| F-OT-53 | Menú «Más acciones» | Vista | Se dibuja si hay algún ítem; hasta 13 ítems distintos (F-OT-54 a 64) | por ítem | según estado y rol | `OT/ot-actions.tsx:169-171,235-282` | SIM-OT-13 |
| F-OT-54 | «Desasignar» | Acción | Sin diálogo; error en toast; sólo desde «Asignada» | `manage` `aOTd:80-82` | JM | `OT/ot-actions.tsx:173-179,254` | SIM-OT-13 |
| F-OT-55 | «Marcar ítems» | Acción | Diálogo: por ítem Sí/No + nota, y «Agregar ítem de taller» (lista, descripción); «Guardar marcas» | `execute\|manage` `aOTd:93-95` | ME·SM·JM | `OT/ot-action-dialogs/items-dialog.tsx:21-157`; `OT/ot-actions.tsx:255` | SIM-OT-13 |
| F-OT-56 | «Editar orden» | Acción | Sheet con los campos de F-OT-25 precargados (sin Equipo ni Mecánico); sólo «Por asignar» y «Asignada» | `manage\|create` `aOTd:70-72`; servicio: JM o quien la creó | JM·AC(creador) | `OT/edit-ot-sheet.tsx:72-199`; `OT/ot-actions.tsx:256,284-295` | SIM-OT-12, SIM-OT-13, SIM-OT-8 |
| F-OT-57 | «Corregir tipo de acción» | Acción | Diálogo para OT que ya no admite «Editar orden»: Tipo de acción, Especialidades, Faena de ejecución, Horas hombre (si ya salió) y Motivo\* | `mant:ot:manage` `aOTd:74-76` | JM | `OT/ot-action-dialogs/reclassify-dialog.tsx:36-142`; `OT/ot-actions.tsx:165,257,296-309` | SIM-OT-13, SIM-OT-8, SIM-TRV-6 |
| F-OT-58 | «Cambiar entrega estimada» | Acción | Diálogo: nueva fecha\* y motivo\* (si ya había) | `execute\|manage` `aOTd:90-92` | ME·SM·JM | `OT/ot-action-dialogs/estimate-dialog.tsx`; `OT/ot-actions.tsx:258` | SIM-OT-13, SIM-TRV-6 |
| F-OT-59 | «Registrar otra correctiva/preventiva» | Acción | Ítem(s) del menú cuando ya se registró una; abre el mismo Sheet | idem F-OT-47 | ME·SM·JM | `OT/ot-actions.tsx:167,260-262` | SIM-OT-13 |
| F-OT-60 | «Solicitar compra» | Puerta | Ítem del menú que abre `/solicitudes/nueva?tipo=repuestos&ot=<id>`; el mismo destino que el botón de la tarjeta Repuestos | `repuestos:create` | JM·SM·AC | `OT/ot-actions.tsx:263-268`; `OT/ot-sections.tsx:298-300`; `pOTd:69-71` | SIM-OT-13, SIM-OT-4 |
| F-OT-61 | «Pedir repuestos» | Puerta | Botón de la tarjeta Repuestos → `/mantencion/notas-pedido/nueva?ot=<id>` | `mant:np:create` | JM·SM·ME | `OT/ot-sections.tsx:301-303`; `pOTd:73-74` | SIM-OT-11 |
| F-OT-62 | «Rechazar» | Acción | Diálogo con motivo\*; devuelve a «En taller»; sólo ítem de menú | `receive\|conform` `aOTd:104-106` | AC·JM | `OT/ot-actions.tsx:155,270,339`; `OT/ot-action-dialogs/reason-dialog.tsx` | SIM-OT-3, SIM-TRV-6 |
| F-OT-63 | «Reabrir» | Acción | Diálogo con motivo\*; sólo OT cerrada | `mant:ot:manage` `aOTd:114-116` | JM | `OT/ot-actions.tsx:271,340` | SIM-TRV-6 |
| F-OT-64 | «Anular» | Acción | `ConfirmDialog` destructivo con motivo\*; avisa CAPA y repuestos reservados; no cierra con la operación en vuelo | `manage\|create` `aOTd:111-113`; servicio: JM o creador | JM·AC(creador) | `OT/ot-actions.tsx:272-278,354-371` | SIM-TRV-6 |
| F-OT-65 | Conflicto de versión | Estado | Cada diálogo congela la versión con que se abrió; ante «otra sesión» refresca y pide cerrar y reabrir (UI-OT-2, Parcial) | — | todos | `OT/ot-action-dialogs/use-ot-action.ts:22-72` |  |
| F-OT-66 | Acciones del detalle por estado | Vista | «Por asignar»: Asignar + PDF + menú; «Asignada»: Registrar ingreso (el asignado) + menú; «En taller»: Registrar trabajo/salida + menú; «Por recibir»: Recibir equipo; «Por conformidad»: Dar conformidad; Cerrada: PDF y menú (Corregir tipo de acción, Reabrir); Anulada: sólo PDF | `allowedTransitions` | según rol | `OT/ot-actions.tsx:144-282`; `SOT/access.ts:242` | SIM-OT-3 |
| F-OT-67 | Detalle · error y 404 | Estado | `loading.tsx`, `notFound()` | — | todos | `pOTd:58`; `app/(app)/mantencion/ot/[id]/loading.tsx` |  |
| F-OT-68 | Hoja imprimible `/mantencion/ot/[id]/print` | Dato | Talonario: Nº y faena, «Resultado» (estado, conforme o siguiente paso, devuelta, plazo), Anulada, tipo + 12 datos, Reparación, 2 tablas de ítems (Sí/No/Sin marcar), Trabajo realizado, Observaciones, «Trabajos registrados» (6 col), Ingreso a taller (8 campos), Salida (2), Recepción (3), Conformidad (3), pie con fecha | `view_worksite\|view_all` | JM·SM·AC·JC | `app/(print)/mantencion/ot/[id]/print/page.tsx:23`; `…/ot-document.tsx:24-253` | SIM-OT-2, SIM-OT-9 |
| F-OT-69 | PDF `/api/mantencion/ot/[id]/pdf` | Export | Renderiza la hoja con Chromium al vuelo; deja auditoría | `view_worksite\|view_all` | JM·SM·AC·JC | `app/api/mantencion/ot/[id]/pdf/route.ts:25-69` |  |
| F-OT-70 | Sheet «Registrar correctiva/preventiva» | Acción | Pasos: Lectura y fecha → Pauta (preventiva) o Trabajo (correctiva) → Fotos → Revisar y firmar; confirma al cerrar con texto; un rechazo del servidor lleva al paso del campo | `mant:app:use` + `execute\|manage` `aOTd:133-136` | ME·SM·JM | `OT/record/ot-record-sheet.tsx:34-232` |  |
| F-OT-71 | Excel «Órdenes de trabajo» (hoja principal) | Export | 37 columnas, una fila por OT, hasta 5.000 | `aOT:80-92` | JM·SM·AC·JC | `SOT/export.ts:31,132-138` | SIM-OT-5, SIM-TRV-10, SIM-TRV-5 |
| F-OT-72 | Excel hoja «Ítems» | Export | 9 columnas: 4 de identificación + Lista, Origen, Descripción, Resultado, Nota | ídem | ídem | `SOT/export.ts:141-153` | SIM-OT-9, SIM-TRV-5 |
| F-OT-73 | Excel hoja «Repuestos» | Export | 13 columnas: 4 + NP, Repuesto, N° de parte, Estado del pedido, Pedido, Reservado, Usado, Liberado, Pendiente de conciliar | ídem | ídem | `SOT/export.ts:154-170` | SIM-TRV-4, SIM-TRV-5 |
| F-OT-74 | Excel hoja «Historial» | Export | 10 columnas: 4 + Evento, Estado anterior, Estado nuevo, Motivo, Por, Fecha | ídem | ídem | `SOT/export.ts:171-184` | SIM-TRV-5 |
| F-OT-75 | Excel sin filas | Estado | Mensaje «No hay órdenes de trabajo para exportar con estos filtros.» (no descarga) | ídem | ídem | `SOT/export.ts:64` |  |
| F-OT-76 | Rótulos y tonos del estado | Dato | `OT_STATUS_LABELS` y `OT_STATUS_TONES`; `OT_STATE_META` los combina | — | — | `lib/mantencion/work-order-states.ts:32-51`; `OT/ot-labels.ts:24-26` | SIM-OT-9 |
| F-OT-77 | Rótulos de etapa | Dato | `OT_STAGE_LABELS` (Ingreso a taller, Salida de taller, Recepción del equipo, Conformidad en faena, Entrega estimada) | — | — | `OT/ot-labels.ts:14-22` | SIM-OT-9 |
| F-OT-78 | Rótulos de evento | Dato | `OT_EVENT_LABELS` (22 tipos) y `otEventLabel` (rechazo por etapa, líneas de nota) | — | — | `OT/ot-labels.ts:29-84` | SIM-OT-9 |
| F-NP-01 | Menú «Notas de pedido» | Puerta | Entrada a la bandeja, con número (3 definiciones según rol: F-NP-58) | `requireAnyPermission(PARTS_NOTES_VIEW_PERMISSIONS)` `pNP:50` | JM·SM·AC·JC·ME·sec | `MF:103-110`; `app/(app)/layout.tsx:201` |  |
| F-NP-02 | Enlaces y paleta | Puerta | «Pedir repuestos» desde la OT (`/nueva?ot=`), Panel, «Mis pendientes», paleta `NP-…`, app del mecánico | idem | idem | `pOTd:73-74`; `components/layout/command-palette.tsx:77-86` |  |
| F-NP-03 | «Nueva nota» (cabecera y vacío) | Puerta | Enlace a `/mantencion/notas-pedido/nueva` (no abre Sheet) | `mant:np:create` | ME·SM·JM | `pNP:56,129,157` |  |
| F-NP-04 | Bandeja · alcance | Estado | El servidor recorta por faena (`noteVisibility`); ME sólo las suyas | `pNP:50` | todos | `lib/services/mantencion/parts-notes/access.ts` |  |
| F-NP-05 | Pestaña por defecto | Vista | Sin `?estado=` redirige: quien sólo compra → «En compra»; el resto → «Por resolver»; enlaces viejos (`pendientes`, `en_gestion`) se traducen | — | todos | `pNP:60-73`; `NP/parts-notes-format.ts:78,85-87,191-207` |  |
| F-NP-06 | Pestañas | Filtro | «Por resolver» (valor `por_revisar`) · «En compra» · «En recepción» · «Cerradas» + «Por conciliar» (sólo `manage`); el conteo naranja va en la pestaña de trabajo del rol | «Por conciliar»: `mant:np:manage` | todos | `NP/parts-notes-format.ts:64-75,248-257`; `pNP:136` | SIM-NP-3 |
| F-NP-07 | Señal «N urgentes» | Filtro | `HeaderSignals` (cabecera ≥ lg y copia bajo lg); activa/quita `urgencia=urgente`; lleva a la pestaña donde hay urgentes | — | todos | `pNP:101-117,124,141` |  |
| F-NP-08 | Búsqueda | Filtro | Nota, OT, equipo, solicitante o repuesto (descripción de la línea) | — | todos | `NP/parts-notes-filters.tsx:92-100`; `lib/services/mantencion/parts-notes/list-filters.ts:122-135` | SIM-NP-1 |
| F-NP-09 | Faena | Filtro | Select; sólo con más de una faena | — | todos | `NP/parts-notes-filters.tsx:101-110` |  |
| F-NP-10 | Urgencia | Filtro | Select Urgentes / Normales | — | todos | `NP/parts-notes-filters.tsx:113-120` |  |
| F-NP-11 | Creada desde / Creada hasta | Filtro | Dos `DatePicker` sueltos | — | todos | `NP/parts-notes-filters.tsx:121-128` | SIM-NP-1 |
| F-NP-12 | «Más filtros (N)» | Filtro | Estado exacto (sólo los de la pestaña), Solicitante, Equipo (código, patente o cargo), Repuesto (texto, N° de parte o producto) | — | todos | `NP/parts-notes-filters.tsx:74-90`; `NP/parts-notes-format.ts:121-126,164-166` | SIM-NP-1, SIM-NP-3 |
| F-NP-13 | Chips | Filtro | Por cada filtro activo que no se lee en la barra (Antigüedad, Estado, Solicitante, Equipo, Repuesto); `inBar` para faena, búsqueda, urgencia y fechas | — | todos | `NP/parts-notes-filters.tsx:47-64` | SIM-NP-1 |
| F-NP-14 | Gráfico «Antigüedad en este estado» | Filtro | 4 tramos (0–2, 3–6, 7–13, 14+ días) que filtran con `?antiguedad=`; sólo en pestañas abiertas; sin notas de ≥3 días se reduce a una línea | — | todos | `NP/parts-notes-age-chart.tsx:17-65`; `pNP:146` |  |
| F-NP-15 | Tabla de la bandeja | Dato | 7 columnas: Nota, Equipo y OT, Faena, Pedida por, Estado, En este estado, y «Líneas pendientes» («2 de 3») sólo en «Por resolver» o «Líneas» en las demás | — | todos | `NP/parts-notes-table.tsx:21-45` |  |
| F-NP-16 | Marcas de la nota | Dato | «Equipo detenido» (rojo, con ícono) o «Urgente» (naranja) sólo si la nota sigue pendiente; folio de origen de una nota importada | — | todos | `NP/parts-notes-table.tsx:55-65`; `NP/note-status-badge.tsx:19-33` |  |
| F-NP-17 | Selección de líneas | Acción | Casilla por nota (elige todas sus líneas), desplegar «2 de 3» para elegir una a una, «Elegir todo» de la página; sólo con `manage` en «Por resolver» | `mant:np:manage` (el servidor lo vuelve a exigir) | SM·JM·AC | `NP/note-lines-select.tsx`; `NP/parts-notes-table.tsx:106-212` |  |
| F-NP-18 | Barra de lote | Acción | «Enviar a compra», «Reservar de bodega» (deshabilitado si ninguna nota tiene OT), «Rechazar» (motivo), «Quitar selección»; muestra resultado, solicitudes creadas y notas que fallaron; máx. 200 líneas | `mant:np:manage` `aNPb:82` | SM·JM·AC | `NP/bulk-lines-bar.tsx:41-153`; `aNPb:77-99` |  |
| F-NP-19 | Tarjetas móvil | Vista | Código, equipo · faena (texto armado a mano), badge, «Ver la nota», OT o cargo, líneas, pedida por, en este estado | — | todos | `NP/parts-notes-table.tsx:132-153` |  |
| F-NP-20 | Orden de la bandeja | Orden | Fijo: abiertas, urgentes primero y más antiguas; cerradas, más recientes | — | todos | `lib/services/mantencion/parts-notes/inbox.ts:207-212` |  |
| F-NP-21 | Paginación | Vista | 50 por página | — | todos | `NP/parts-notes-format.ts:53`; `pNP:166` |  |
| F-NP-22 | Vacíos | Estado | Un texto por pestaña (5) y uno con filtros; CTA «Nueva nota» o «Ver órdenes de trabajo» (Por resolver), «Ver las notas por resolver» (otras) | — | todos | `pNP:35-44,148-160` | SIM-TRV-3 |
| F-NP-23 | «Exportar Excel» (bandeja) | Export | `ExportLink` GET con pestaña y filtros; no se dibuja en «Por conciliar» | `mant:np:export` (ruta `export/route.ts:23`, servicio `parts-notes/export.ts:68`) | JM·AC·sec | `NP/parts-notes-export-button.tsx`; `pNP:128` | SIM-NP-4 |
| F-NP-24 | «Por conciliar» (lista) | Dato | 8 columnas: Registro, Orden de trabajo, Faena, Repuesto, Cantidad, Libres ahora, Nota, acciones | `mant:np:manage` (la pestaña) | SM·JM·AC | `NP/conciliation-list.tsx:18-27,112-152` |  |
| F-NP-25 | «Descontar N de M libres» | Acción | Baja stock sin confirmar; el botón dice cuánto; error en la misma fila | `mant:np:manage` `aNP:257` | SM·JM·AC | `NP/conciliation-list.tsx:57-90`; `aNP:252-272` |  |
| F-NP-26 | «No salió de bodega» | Acción | `NoteReasonDialog` con motivo\*; deja el registro sin movimiento | idem | idem | `NP/conciliation-list.tsx:89-102` | SIM-TRV-6 |
| F-NP-27 | Bandeja · error y carga | Estado | `error.tsx`, `loading.tsx` | — | todos | `app/(app)/mantencion/notas-pedido/error.tsx`, `loading.tsx` |  |
| F-NP-28 | Ficha · acceso | Estado | 404 si no existe o está fuera de alcance | `pNPd:19-26` | todos | `lib/services/mantencion/parts-notes/query.ts` |  |
| F-NP-29 | Ficha · cabecera | Dato | Título `NP-xxxx · equipo`; miga; acciones de cabecera | — | todos | `pNPd:41-52` |  |
| F-NP-30 | Línea de personas | Dato | «Pide: X · Última acción: Pasó a «Y» por Z · fecha» | — | todos | `NP/note-people-line.tsx`; `NP/parts-note-detail.tsx:148` | SIM-NP-2 |
| F-NP-31 | Avisos «anulada» y «en espera» | Estado | Callouts con motivo (y «Acéptala para seguir» a quien resuelve) | — | todos | `NP/parts-note-detail.tsx:149-159` (inferido por el orden del componente) |  |
| F-NP-32 | «Datos de la nota» | Dato | Estado (insignia + antigüedad), Orden de trabajo (o «Sin OT»), Equipo (si hay), Faena, Referencia externa (si hay), Urgencia, Comentario (si hay) | enlace a OT: `ot:view_*\|execute` | todos | `NP/parts-note-detail.tsx:160-192` | SIM-NP-2 |
| F-NP-33 | Líneas de la nota | Dato | Por línea: descripción × cantidad con unidad, identidad (producto, N° de parte), insignia de etapa, cargo, proveedor sugerido, cadena de avance, «Ver en bodega», quién la resolvió, compras (solicitud + estado + OC) | enlaces: `repuestos:view_all`, `purchasing:view\|receiving:view`, `warehouse:view_stock` | todos | `NP/parts-note-detail.tsx:45-120` | SIM-NP-2 |
| F-NP-34 | «Reservar de bodega» (línea) | Acción | Diálogo: repuesto con stock libre (si vino en texto libre), cantidad (tope = libre); parcial deja el saldo como línea nueva; sólo con OT | `mant:np:manage` `aNP:94` | SM·JM·AC | `NP/note-line-actions.tsx:23-120,171-179` |  |
| F-NP-35 | «Enviar esta línea a compra» | Acción | Arma y envía la solicitud de esa línea (aprobada en el acto); resultado en toast | `mant:np:manage` (`aNPb:82`) | SM·JM·AC | `NP/note-line-actions.tsx:153-164,181` |  |
| F-NP-36 | «Armar solicitud…» | Puerta | Abre `/solicitudes/nueva?tipo=repuestos&np=<id>` | `repuestos:create` + `note.canBuy` | SM·JM·AC·sec con `repuestos:create` | `NP/note-line-actions.tsx:182-186`; `pNPd:30` |  |
| F-NP-37 | «Rechazar esta línea» | Acción | Diálogo con motivo\* | `mant:np:manage` `aNP:110` | SM·JM·AC | `NP/note-line-actions.tsx:188,202-214` | SIM-TRV-6 |
| F-NP-38 | «Aceptar y enviar a compra» | Acción | Acepta la nota y envía sus líneas pendientes a Compras en una solicitud aprobada en el acto; deja el enlace a la solicitud | `mant:np:manage` `aNP:171` | SM·JM·AC | `NP/note-header-actions.tsx:18,118-131`; `aNP:149-185` |  |
| F-NP-39 | «Poner en espera» | Acción | Diálogo con motivo\*; congela las líneas hasta aceptar | `manage` `aNP:188-190` | SM·JM·AC | `NP/note-header-actions.tsx:38-45` | SIM-TRV-6 |
| F-NP-40 | «Rechazar nota» | Acción | Motivo\*; rechaza todas las líneas pendientes | `manage` `aNP:193-195` | SM·JM·AC | `NP/note-header-actions.tsx:46-53` | SIM-TRV-6 |
| F-NP-41 | «Anular nota» | Acción | Motivo\*; con un impedimento (reserva en la OT o compra en curso) no se ofrece y se dice qué falta con enlace | `manage` `aNP:203-205` | SM·JM·AC | `NP/note-header-actions.tsx:54-61,76-87,111` | SIM-TRV-6 |
| F-NP-42 | «Reabrir» | Acción | Motivo\*; las líneas rechazadas vuelven a pendiente; sólo si la OT sigue abierta | `mant:np:reopen` `aNP:198-200` | JM | `NP/note-header-actions.tsx:62-69`; `lib/services/mantencion/parts-notes/transitions.ts:49-60,77-86` | SIM-TRV-6 |
| F-NP-43 | «Historial» | Dato | Cada alta y cambio de estado: fecha, De → A (insignias), motivo, línea, quién («Automático») | — | todos | `NP/note-history.tsx:27-49` | SIM-NP-2 |
| F-NP-44 | Nueva nota · acceso | Estado | Sin permiso → `/forbidden`; sin faenas, vacío «No tienes una faena…» | `mant:np:create` `pNPn:35` | ME·SM·JM | `pNPn:32-60` |  |
| F-NP-45 | Nueva nota · «Datos de la nota» | Dato | Faena\* (fija si hay una), Orden de trabajo (opcional, Combobox por faena), casilla «El equipo está detenido esperando esto» (con OT) o «Es urgente» (sin OT), Observación | `aNPn:66` | ME·SM·JM | `NP/new-note-form.tsx:181-250` | SIM-OT-11 |
| F-NP-46 | Nueva nota · línea | Dato | Repuesto\* (buscador del catálogo o texto libre), Cantidad\*, Unidad, N° de parte (si texto libre), Cargo a (equipo o centro de costo), Proveedor sugerido; hasta 20 líneas | `aNPn:66,101` | ME·SM·JM | `NP/new-note-line-editor.tsx:19-100`; `lib/mantencion/contracts/parts-notes.ts:12` |  |
| F-NP-47 | Borrador local | Estado | Lo escrito se guarda en el equipo, se restaura («Recuperamos lo que dejaste escrito…» + «Empezar de nuevo») y se borra al enviar | — | ME·SM·JM | `NP/new-note-form.tsx:66-85,172-179` |  |
| F-NP-48 | Envío idempotente | Estado | `clientOpId` por borrador; un fallo conserva lo escrito y no duplica | — | ME·SM·JM | `NP/new-note-form.tsx:115-140,276-281` |  |
| F-NP-49 | Vocabulario de estados y etapas | Dato | `NOTE_STATUS_TEXT/TONE/DETAIL` (9 estados) y `LINE_STAGE_TEXT/TONE` (4 etapas); fuente única de web, app, impreso y Excel | — | — | `lib/mantencion/parts-note-status.ts:17-75` | SIM-NP-3, SIM-OT-9 |
| F-NP-50 | Acciones de cabecera por estado | Vista | `allowedNoteActions`: aceptar (enviada, en espera), en espera (enviada, aceptada), rechazar (4 estados), anular (6), reabrir (rechazada/cerrada con líneas rechazadas) | `aNP:171-205` | según rol | `lib/services/mantencion/parts-notes/transitions.ts:49-86` |  |
| F-NP-51 | Excel «Notas de pedido» | Export | 36 columnas (27 fijas + «Enviada el»… una por estado), una fila por línea, hasta 2.000 notas | `mant:np:export` | JM·AC·sec | `lib/services/mantencion/parts-notes/export.ts:30,203-208` | SIM-NP-4 |
| F-NP-52 | Excel hoja «Historial» | Export | 9 columnas: Nota, Faena, Fecha, Evento, Estado anterior, Estado nuevo, Motivo, Quién, Línea | idem | idem | `lib/services/mantencion/parts-notes/export.ts:210-211` | SIM-NP-4 |
| F-NP-53 | Excel sin notas | Estado | Descarga igual un archivo con encabezados (el enlace no puede mostrar un mensaje) | idem | idem | `lib/services/mantencion/parts-notes/export.ts` (comentario previo a `noteIds`) | SIM-NP-4 |
| F-NP-54 | Buscador de repuestos de la nota | Acción | `searchNoteSparePartsAction`: catálogo sin precios ni proveedores | `mant:np:create` `aNPn:101` | ME·SM·JM | `aNPn:100-115`; `NP/new-note-part-picker.tsx` |  |
| F-NP-55 | Chips «Disponibles para esta OT» | Dato | Repuestos reservados para la OT en el registro desde el PC | — | ME·SM·JM | `NP/available-part-chips.tsx` |  |
| F-NP-56 | Aviso de lo reservado sin usar | Estado | «Quedan N repuestos reservados sin usar; pasan a stock libre…» en Conformidad y Anular | — | AC·JM | `NP/reserved-unused.ts:11-30` |  |
| F-NP-57 | Cadena de avance de una línea | Dato | Pedido → En compra → Llegó x/y → Usado x/y (el paso actual en negrita); sin OT termina en «Llegó» | — | todos | `NP/line-progress.tsx`; `NP/parts-notes-format.ts:334-361` | SIM-OT-6 |
| F-NP-58 | Número del menú (3 definiciones) | Dato | `manage`: filas de la cola que le tocan; `purchase`: notas «En compra» con algo que ordenar en Compras; `view_own`: sus notas «En espera» | `layout.tsx:201` | según rol | `lib/services/mantencion/parts-notes/badge-count.ts:10-34` | SIM-NAV-1 |
| F-REP-01 | Menú «Catálogo de repuestos» | Puerta | Entrada a `/mantencion/repuestos` | `requirePermission("repuestos:catalog")` `pREP:14` | adm·sec·JC·JM | `MFR:25-40,80-83` |  |
| F-REP-02 | Nombre del repuesto en OT, compras y ficha del equipo | Puerta | Enlace a la ficha sólo si el producto es repuesto de catálogo y quien mira tiene el permiso | `repuestos:catalog` | adm·sec·JC·JM | `components/mantencion/spare-part-reference.tsx:38-41` |  |
| F-REP-03 | Pestañas Activos / Inactivos | Filtro | Con conteo; se ofrecen si hay algún repuesto | — | adm·sec·JC·JM | `REPC/spare-parts-catalog-view.tsx:183-195` |  |
| F-REP-04 | Búsqueda | Filtro | La de la barra superior, en el navegador, por palabras en cualquier orden (nombre, SKU, N° de parte, marca, proveedor) | — | idem | `REPC/spare-parts-catalog-view.tsx:48-65,156-162` |  |
| F-REP-05 | Tabla | Dato | 5 columnas, todas ordenables: Repuesto (con identidad), Proveedor (preferido o «Último proveedor»), Último precio (o «Referencia»), Última compra, Comprado para (N equipos) | — | idem | `REPC/spare-parts-catalog-view.tsx:79-85,214-228` |  |
| F-REP-06 | Tarjetas móvil | Vista | Mismos datos en tarjeta | — | idem | `REPC/spare-parts-catalog-view.tsx:229-243` |  |
| F-REP-07 | Vacíos | Estado | Tres textos (sin inactivos, sin activos, catálogo vacío) con CTA «Nuevo repuesto» | — | idem | `REPC/spare-parts-catalog-view.tsx:90-110,197-203` | SIM-TRV-3 |
| F-REP-08 | «Nuevo repuesto» | Acción | Sheet con Nombre\*, N° de parte (único), Marca del repuesto, Unidad\*, Precio de referencia (CLP), Notas; recibe código RPT al guardar | `repuestos:catalog` `aREP:40` | idem | `REPC/spare-part-form-sheet.tsx:39-178`; `aREP:39-53` |  |
| F-REP-09 | «Exportar Excel» | Export | `ExportButton`; exporta sólo la pestaña vista; 12 columnas | `repuestos:catalog` `aREP:96` | idem | `REPC/spare-parts-catalog-view.tsx:177`; `app/(app)/mantencion/repuestos/export-spare-parts.ts:22-35` | SIM-CFG-2 |
| F-REP-10 | Ficha · cabecera | Dato | Título = nombre; descripción «N° · marca · SKU · Comprado para N equipos»; miga | `pREPd:29` | idem | `pREPd:63-72` | SIM-CFG-1 |
| F-REP-11 | «Editar» | Acción | Mismo Sheet de F-REP-08 precargado | `aREP:56` | idem | `REPC/spare-part-detail-actions.tsx:44-46` |  |
| F-REP-12 | «Desactivar» / «Activar» | Acción | Desactivar pide confirmación (deja de ofrecerse al pedir); activar no | `aREP:77` | idem | `REPC/spare-part-detail-actions.tsx:47-69` |  |
| F-REP-13 | Aviso «Este repuesto está inactivo» | Estado | Callout con la consecuencia | — | idem | `pREPd:97-101` |  |
| F-REP-14 | «Proveedores y precio vigente» | Dato | Proveedor (+«Preferido»), Precio unitario, Actualizado | — | idem | `REPC/supplier-prices-section.tsx:12-66` | SIM-CFG-1 |
| F-REP-15 | «Historial de precio» | Dato | Fecha, Proveedor, Antes, Ahora, Origen (+ quién) | — | idem | `REPC/price-history-section.tsx:12-74` | SIM-CFG-1 |
| F-REP-16 | «Comprado para» | Dato | Por equipo: identidad, marca y modelo, compras, último pedido | enlace a ficha: `flota:view` o permisos de mantención | idem | `REPC/spare-part-detail-sections.tsx:158-213` |  |
| F-REP-17 | «Últimas solicitudes y órdenes de compra» | Dato | Fecha, solicitud y OC (con estado de la OC y proveedor), equipo, cantidad, precio | enlaces: `repuestos:view_all`, `purchasing:view` | idem | `REPC/spare-part-detail-sections.tsx:217-302` |  |
| F-REP-18 | Lateral «Datos del repuesto» | Dato | Estado, SKU, N° de parte, Marca, Unidad, Precio de referencia, Creado, Última edición, Notas, enlace «Ver existencias en bodega» | enlace: `warehouse:view_stock` | idem | `REPC/spare-part-detail-sections.tsx:121-154` | SIM-CFG-1 |
| F-REP-19 | Sin actividad | Estado | Una sola tarjeta «Todavía no se ha comprado» con «Solicitar compra» (con `repuestos:create`) | `repuestos:create` | idem | `REPC/spare-part-detail-sections.tsx:99-107`; `pREPd:103-112` |  |
| F-REP-20 | «Solicitar compra» en vacíos parciales | Puerta | Repetido en «Comprado para» y «Últimas solicitudes» cuando están vacíos | `repuestos:create` | idem | `REPC/spare-part-detail-sections.tsx:43-46,162-166,242-246` |  |
| F-REP-21 | Unidades de medida | Dato | Lista fija `PRODUCT_UNITS`, la misma de la nota y del alta de productos | — | — | `app/(app)/mantencion/repuestos/unit-options.ts`; `lib/products/units.ts` |  |
| F-REP-22 | Error y carga | Estado | `error.tsx`, `loading.tsx` de la lista y de la ficha | — | idem | `app/(app)/mantencion/repuestos/error.tsx`, `loading.tsx`, `[id]/loading.tsx` |  |

### Registros firmados, historial, ficha del equipo, equipos e importadores

| ID | Superficie | Tipo | Función | Permiso en servidor | Roles | Fuente | Afectada por |
|---|---|---|---|---|---|---|---|
| F-REG-01 | sidebar | Puerta | Ítem «Registros firmados» con insignia de conteo | `MAN:113-120` (view_own\|worksite\|all) | JM SM AC JC ME | `MAN:113-121` |  |
| F-REG-02 | Panel «Hoy» / Mis pendientes | Puerta | Cifra «registros por revisar» → `/mantencion/registros?revision=pendiente&estado=vigente&faena=` | `REG/page.tsx:76` | JM SM | `components/mantencion/jefatura/panel/panel-today.tsx:80`; `svc/work-queue-sources.ts:338` |  |
| F-REG-03 | ficha, Historial, OT, nota de pedido | Puerta | Enlaces a `/mantencion/registros/[id]` (hoja de vida, línea de tiempo, «Ver el trabajo», «Repuestos usados») | `REGid/page.tsx:29` | JM SM AC JC | `cEq/equipment-life-section.tsx:96,132`; `cHis/equipment-timeline.tsx:94` (`row.detail.href`); `cEq/equipment-parts-card.tsx:72` |  |
| F-REG-04 | Historial | Puerta | Aviso de corte → `/mantencion/registros?equipo=<id de vehículo>` (**enlace que no filtra**, ver E1) | `HIS/page.tsx:55` | JM SM AC JC | `HIS/page.tsx:153,193-197` |  |
| F-REG-05 | `/mantencion/registros` | Estado | Sin permiso → `/forbidden` | `REG/page.tsx:76-79` | — | `REG/page.tsx:76-79` |  |
| F-REG-06 | `/mantencion/registros` | Vista | Sin `?revision=` redirige a «Por revisar» (quien revisa y sin filtros) o a «Todos»; conserva `page` | — | JM SM → Por revisar; AC JC ME → Todos | `REG/page.tsx:84-94` |  |
| F-REG-07 | lista | Filtro | Pestañas de revisión «Por revisar N · Observados N · Revisados N · Todos» (conteo = vigentes) | `REG/page.tsx:76` | todos | `REG/page.tsx:63-71,177`; `svc/records-query.ts:345-360` | SIM-NAV-1, SIM-REG-4 |
| F-REG-08 | cabecera | Filtro | Período desde/hasta con `PeriodControl mode="range"` | idem | todos | `REG/page.tsx:159` |  |
| F-REG-09 | cabecera | Puerta | Botón «Historial de mantenciones» | `REG/page.tsx:160` | JM SM AC JC | `REG/page.tsx:160-162` |  |
| F-REG-10 | cabecera | Export | «Exportar Excel» (filtros + pestaña de la URL; libro 44 columnas + 5 hojas) | `REG/actions.ts:14` (`mant:export`) | JM SM AC JC | `REG/page.tsx:111,163`; `REG/records-export-button.tsx:5-8`; `svc/export-records.ts:188-198,204-240` | SIM-TRV-10, SIM-TRV-5 |
| F-REG-11 | lista | Dato | Titular `h2` «N registros vigentes del X al Y» / «Los registros anulados no cuentan en el Panel» / «Sin registros con estos filtros» (sólo se dibuja si hay ≥1 indicador) | página | todos | `REG/page.tsx:126-130,168-173` |  |
| F-REG-12 | lista | Dato | Tira de 0–2 indicadores: «Equipos en taller por correctiva» (+ «N sin actualizar hace más de 2 días» / «Todos con estado al día») y «Ítems no realizados» («En N preventivas»), cada uno enlaza a su subconjunto en «Todos» | página | todos | `lib/services/mantencion/records-filters.ts:238-263` |  |
| F-REG-13 | barra | Filtro | Búsqueda «Folio, código o patente» (param `equipo`) | página | todos | `cReg/records-filters.tsx:101`; `svc/records-query.ts:34-52` |  |
| F-REG-14 | barra | Filtro | Faena (sólo si hay >1 opción; «Todas las faenas» / «Todas tus faenas») | página | todos | `cReg/records-filters.tsx:102-105` |  |
| F-REG-15 | barra | Filtro | Tipo: Preventiva / Correctiva | página | todos | `cReg/records-filters.tsx:106` |  |
| F-REG-16 | barra | Filtro | Hecho por (personas y «taller externo») | página | todos | `cReg/records-filters.tsx:107`; `svc/records-query.ts:445-462` | SIM-HIS-1, SIM-HIS-3 |
| F-REG-17 | «Más filtros (N)» | Filtro | Registrado por · Estado del registro (Vigentes y anulados) · Alerta (4) · Estado del trabajo (3) | página | todos | `cReg/records-filters.tsx:84-97`; `records-filters.ts:151-153` |  |
| F-REG-18 | barra | Filtro | Chips removibles (10 filtros posibles) + «Limpiar filtros» | página | todos | `cReg/records-filters.tsx:55-83` |  |
| F-REG-19 | tabla | Orden | 5 columnas ordenables por enlace `replace` (Folio, Fecha, Faena, Equipo, Lectura); flecha siempre visible | página | todos | `cReg/records-table.tsx:20-26,160-172` |  |
| F-REG-20 | lista | Vista | Tabla desktop de 8 columnas (+ casilla) y tarjetas bajo `md`; ambas en el DOM | página | todos | `cReg/records-table.tsx:176-257` | SIM-REG-1 |
| F-REG-21 | celda «Resultado» | Dato | 1 línea principal (Anulado · «N ítems no realizados»/«Completa» · «En taller · N días»/«Fuera de taller») + 1 de notas (Sin actualizar · Observado con respuesta/espera al mecánico · Revisado · Alertas) | página | todos | `cReg/records-table.tsx:58-103` | SIM-TRV-4 |
| F-REG-22 | fila | Dato | «Hecho por» + línea de autoría si no es «yo» | página | todos | `cReg/records-table.tsx:105-112` |  |
| F-REG-23 | fila | Dato | Nota «De otra faena: sólo lectura» | página | SM AC | `cReg/records-table.tsx:33,189,243` |  |
| F-REG-24 | fila | Acción | Casilla de selección sólo si `isSelectableForReview` + «Seleccionar todos los de esta página» (≥2) | `REGid/actions.ts:67` | JM SM | `cReg/record-selection.tsx:69-101`; `lib/mantencion/record-review-batch.ts:33-35` | SIM-REG-6 |
| F-REG-25 | lista | Acción | Barra del lote «Marcar N como revisados» / «Quitar selección» + resumen «De ellos, N con alerta y N observados» + toast | `REGid/actions.ts:67` | JM SM | `cReg/record-selection.tsx:110-160` | SIM-REG-5, SIM-REG-6 |
| F-REG-26 | lista | Estado | Vacío con 5 textos (por pestaña, filtro o búsqueda) y 5 CTA («Quitar la búsqueda», «Quitar los filtros», «Ver todos los registros», «Abrir la app del mecánico», «Buscar en todos los registros») | página | todos | `REG/page.tsx:183-200`; `REG/records-empty.ts:137-169` |  |
| F-REG-27 | lista | Estado | Cargando: `SkeletonPage rows=8` | — | todos | `REG/loading.tsx` |  |
| F-REG-28 | fila | Puerta | «Ver el registro» (folio en tabla; botón de 44 px en tarjeta) con `?lista=` | página | todos | `cReg/records-table.tsx:194,232-238` |  |
| F-REG-29 | lista | Acción | Paginación de 25 | — | todos | `REG/page.tsx:221`; `records-filters.ts:47` |  |
| F-REG-30 | detalle | Vista | Cabecera: título «{tipo} · {código} · {patente}», descripción «{folio} · {faena}», miga de 4 niveles | `REGid/page.tsx:29` | todos | `REGid/page.tsx:66-74` |  |
| F-REG-31 | cabecera detalle | Acción | «Marcar revisado y siguiente» (o «Marcar revisado» sin lista) | `REGid/actions.ts:52` (+ no sobre lo propio, `page.tsx:85`) | JM SM | `cReg/record-actions.tsx:108-118` |  |
| F-REG-32 | cabecera detalle | Acción | «Observar» (diálogo, texto 3–1000 caracteres, queda con el nombre) | `REGid/actions.ts:42`; `page.tsx:84` | JM SM (SM sólo su faena) | `cReg/record-actions.tsx:119-124,133-160` | SIM-TRV-6 |
| F-REG-33 | cabecera detalle | Export | «Exportar Excel» de un registro (mismo libro de 6 hojas, una fila) | `REGid/actions.ts:93` | JM SM AC JC | `cReg/record-actions.tsx:125` | SIM-REG-3, SIM-TRV-5 |
| F-REG-34 | cabecera detalle | Export | «Descargar PDF» (hoja A4 con firmas) | `app/api/mantencion/registros/[id]/pdf/route.ts:22`; `app/(print)/.../print/page.tsx:22` | JM SM AC JC | `cReg/record-actions.tsx:126` |  |
| F-REG-35 | cabecera detalle | Acción | «Anular» (`ConfirmDialog` con motivo; los repuestos vuelven al stock) y, tras anular, diálogo «Registro anulado → Crear registro corregido» | `REGid/actions.ts:82` | JM | `cReg/record-actions.tsx:127-131,162-196` | SIM-REG-2, SIM-REG-3, SIM-TRV-6 |
| F-REG-36 | detalle | Dato | Insignia de estado (Anulado / Observado / Revisado / Por revisar) + enlaces «Corregido en…» / «Corrige a…» | página | todos | `REGid/page.tsx:93-106`; `cSh/record-badges.tsx:10-23` | SIM-TRV-4 |
| F-REG-37 | detalle | Vista | «Volver a la lista» y «Anterior · N de M · Siguiente» (sólo si se llegó desde lista) | página | todos | `cReg/record-list-nav.tsx:17-57` |  |
| F-REG-38 | detalle | Estado | Avisos: «Trabajo hecho en otra faena» (sólo lectura) y «Este registro está anulado» (motivo, quién y cuándo, «Crear registro corregido») | página | SM AC / todos | `REGid/page.tsx:110-131` |  |
| F-REG-39 | detalle | Dato | Alertas (hasta 5: salto de lectura, fuera de faena, intervalo a mano, duplicado, sello) con título + mensaje + qué hacer + enlace | página | todos | `cReg/record-alerts.ts:305-397`; `cReg/record-sections.tsx:24-52` |  |
| F-REG-40 | detalle | Dato | Tarjeta «Equipo» (6 datos congelados al firmar) | página | todos | `cReg/record-sections.tsx:54-71` | SIM-REG-1, SIM-REG-2 |
| F-REG-41 | detalle | Dato | Tarjeta «Datos del registro» (7 datos + «Pauta usada» en preventivas + nota de autoría si no es «yo») | página | todos | `cReg/record-sections.tsx:73-126` | SIM-REG-2 |
| F-REG-42 | detalle P | Dato | «Resultado de la pauta» (resumen + tabla por sistema «N de M» / No realizado / No aplica / Confirmar con fabricante) | página | todos | `cReg/record-sections.tsx:128-178` | SIM-REG-2 |
| F-REG-43 | detalle P | Dato | «Notas del mecánico» (siempre; «—» si no hay) | página | todos | `cReg/record-sections.tsx:179-181` | SIM-REG-2 |
| F-REG-44 | detalle C | Dato | «Trabajo realizado» (aceite, OT enlazada, descripción), «Trabajos y repuestos», «Taller» (entró/salió/días/motivo + novedades), «Conductores de las últimas 24 h» | página | todos | `cReg/record-sections.tsx:192-284` | SIM-REG-2 |
| F-REG-45 | lateral | Dato | «Fotos de respaldo» (rejilla de 2 col; visor con zoom de 5 pasos, ← →, Esc) | página; `/api/mantencion/fotos/{id}` verifica alcance | todos | `cReg/record-aside.tsx:17-19`; `cReg/photo-gallery.tsx`; `cReg/photo-lightbox.tsx:76-152` |  |
| F-REG-46 | lateral | Dato | «Observaciones» con su respuesta (sólo si las hay) | página | todos | `cReg/record-aside.tsx:21-44` |  |
| F-REG-47 | lateral | Dato | «Historial del equipo»: 5 registros vigentes del alcance, sin éste; vacío «Este es el único registro del equipo.» | página | todos | `cReg/record-aside.tsx:46-67`; `svc/records-detail.ts:205-210` | SIM-REG-1 |
| F-REG-48 | detalle C | Puerta | Folio de la OT como enlace si `canOpen` | `REGid/page.tsx:41` | JM SM AC | `cReg/record-sections.tsx:196-205` |  |
| F-REG-49 | detalle | Estado | 404 para «no existe» y «fuera de alcance» (igual respuesta); esqueleto | página | todos | `REGid/page.tsx:43`; `REGid/loading.tsx` |  |
| F-REG-50 | impreso | Export | PDF: Equipo · Datos (+ etiquetas de alerta) · Resultado/Notas (P) o Trabajo/Trabajos/Taller/Conductores (C) · Fotos · Observaciones · Firmas (recuadro «Firma jefatura» en blanco) | `print/page.tsx:22` | JM SM AC JC | `app/(print)/mantencion/registros/[id]/print/record-document.tsx:14-161` |  |
| F-REG-51 | detalle | Puerta | «Crear registro corregido» → `/m/mantencion?corregir=…&ot=…` (sólo quien tiene `mant:app:use` y actúa sobre el registro) | `REGid/page.tsx:62` | JM SM | `REGid/page.tsx:62,125-129`; `records-filters.ts` (`correctionHref`) |  |
| F-HIS-01 | sidebar | Puerta | Ítem «Historial de mantenciones» | `MAN:125-131` (view_worksite\|view_all) | JM SM AC JC | `MAN:125-131` |  |
| F-HIS-02 | Panel, OT, ficha, Registros | Puerta | Enlaces desde el Panel (Trinorma, tabla correctiva, planificación, hoja Preventivo), lista de OT, ficha y botón de Registros | `HIS/page.tsx:55` | JM SM AC JC | `app/(app)/mantencion/panel/trinorma-sections.tsx:78-132`; `components/mantencion/panel/looker/corrective-table.tsx:82`, `planning-tables.tsx:52`; `app/(app)/mantencion/panel/preventivo-tab.tsx:49`; `app/(app)/mantencion/ot/page.tsx:133`; `cHis/equipment-timeline.tsx:126,131` |  |
| F-HIS-03 | `/historicos` | Estado | Sin permiso → `/forbidden` (ME no entra) | `HIS/page.tsx:55-58` | — | idem |  |
| F-HIS-04 | cabecera de vista | Vista | «Ver como»: Lista · Por equipo · Por mes · Equipos por mes + enlace «Respuestas de formularios [· N por completar]» | página | JM SM AC JC | `HIS/page.tsx:70-104` |  |
| F-HIS-05 | cabecera | Export | «Exportar Excel» (oculto en la vista de formularios; en «Equipos por mes» exporta la lista, no la matriz); 19 columnas | `HIS/actions.ts:66` + `svc/export-history.ts:63-65` | JM SM AC JC | `HIS/page.tsx:84`; `svc/export-history.ts:23-27` | SIM-TRV-10, SIM-TRV-5 |
| F-HIS-06 | cabecera | Acción | «Importar respuestas de formularios» | `HIS/actions.ts:16-18` (`manage` + `view_all`) | JM | `HIS/page.tsx:63,85` |  |
| F-HIS-07 | barra | Filtro | Búsqueda `q` «Folio, equipo, trabajo o taller» | página | todos | `cHis/history-filters.tsx:127-131` |  |
| F-HIS-08 | barra | Filtro | Faena («(inactiva)» las cerradas) | página | todos | `cHis/history-filters.tsx:70,132` |  |
| F-HIS-09 | barra | Filtro | Origen: Formulario · Orden de trabajo · Registro firmado | página | todos | `cHis/history-filters.tsx:15,133` |  |
| F-HIS-10 | barra | Filtro | Período `SegmentedControl` «12 meses · Todo · Rango» + 2 `DatePicker` cuando es «Rango» (tope = hoy) | página | todos | `cHis/history-filters.tsx:89-99,134-140` |  |
| F-HIS-11 | «Más filtros (N)» | Filtro | Tipo (pills con conteo: Todos · Correctivas · Preventivas · Predictivas · Sin clasificar) · Taller (Interno/Externo) · Especialidad | página | todos | `cHis/history-filters.tsx:100-125` | SIM-HIS-3 |
| F-HIS-12 | barra | Filtro | `?equipo=<id>` sin control propio: chip «Equipo: …» | página | todos | `cHis/history-filters.tsx:78`; `HIS/page.tsx:127` |  |
| F-HIS-13 | barra | Filtro | Chips removibles + «Limpiar filtros» (limpia 10 parámetros) | página | todos | `cHis/history-filters.tsx:75-115` |  |
| F-HIS-14 | lista | Dato | «N trabajos del X al Y [en faena]» + desplegable «Qué cuenta» | página | todos | `HIS/page.tsx:178-187` | SIM-HIS-2 |
| F-HIS-15 | resumen | Dato | 2 cifras (Horas hombre; Días en taller en el período, con «N sin dato») + desplegable «Gráficos del período» (Trabajos por tipo mensual; «Equipos con más correctivas», ranking de 8) abierto sin filtros y plegado con filtros | página | todos | `cHis/history-summary.tsx:73-76,143-159` |  |
| F-HIS-16 | lista | Estado | Aviso azul del corte «Los registros firmados cuentan desde el 01-12-2026…» (período que empieza antes) | página | todos | `HIS/page.tsx:152,193-198` | SIM-HIS-1, SIM-HIS-2 |
| F-HIS-17 | tabla | Orden | 5 columnas ordenables (Fecha, Equipo, Tipo, Días en taller, Horas hombre); con agrupación el orden lo manda el grupo | página | todos | `cHis/history-table.tsx:51-77,177-185` |  |
| F-HIS-18 | lista | Vista | Tabla de 9 columnas (Fecha+origen, Equipo+faena, Tipo, Trabajo, Lectura, Días, Horas hombre, Hecho por, Ficha) y tarjetas | página | todos | `cHis/history-table.tsx:160-209` |  |
| F-HIS-19 | fila | Dato | Equipo con `VehicleIdentity` enlazado a la ficha si `canOpenFicha`; avisos «Equipo/Faena sin identificar» y «Observación de calidad»; lectura con unidad (o «sin unidad») | página | todos | `cHis/history-table.tsx:23-49,79-113`; `HIS/page.tsx:66` |  |
| F-HIS-20 | fila | Acción | «Vista previa» (hoja lateral con 8–10 datos) | página | todos | `cHis/history-preview.tsx:35-111` | SIM-HIS-4 |
| F-HIS-21 | fila | Puerta | «Ver el trabajo» (OT, registro firmado o formulario) con `?lista=` | página | todos | `cHis/history-table.tsx:104-110,135` | SIM-HIS-4 |
| F-HIS-22 | lista | Vista | Agrupar por equipo / por mes (encabezado con «N trabajos en esta página») | página | todos | `cHis/history-table.tsx:190-200`; `lib/mantencion/history-view.ts:313-325` |  |
| F-HIS-23 | matriz | Vista | «Equipos por mes»: ≤60 equipos × ≤14 meses, leyenda de tipos, celdas-enlace (letra C/P/Pd/?/M), aviso de ventana, aviso «trabajos sin equipo identificado» | página | todos | `cHis/work-matrix.tsx:111-294`; `HIS/page.tsx:214-222` |  |
| F-HIS-24 | lista | Acción | Paginación de 25 | — | todos | `HIS/page.tsx:226`; `history-view.ts:50` |  |
| F-HIS-25 | lista | Estado | Vacío con 3 variantes + CTA («Quitar los filtros» / «Ver todo el historial»); aviso de rango inválido | página | todos | `HIS/page.tsx:159-163,200-213` |  |
| F-HIS-26 | lista | Estado | Cargando | — | todos | `HIS/loading.tsx` |  |
| F-HIS-27 | `?vista=formularios` | Vista | «Respuestas de formularios»: lista plana de 8 columnas + tarjetas, párrafo largo sobre el corte, vacío, paginación | `HIS/page.tsx:55` | JM SM AC JC | `HIS/forms-responses-view.tsx:40-164` | SIM-HIS-5 |
| F-HIS-28 | formularios | Filtro | Búsqueda · «Por completar» (Equipo sin identificar / datos dudosos / Faena sin identificar) · Desde · Hasta; faena y equipo sólo por enlace | página | JM SM AC JC | `cReg/historical-filters.tsx:11-15,45-65` | SIM-HIS-3, SIM-HIS-5 |
| F-HIS-29 | `/historicos/[id]` | Vista | «Trabajo del formulario» con «Volver a la lista» | `HIS/[id]/page.tsx:69` | JM SM AC JC | `HIS/[id]/page.tsx:105-114` | SIM-HIS-5 |
| F-HIS-30 | detalle | Dato | «El trabajo»: aviso «Posible prueba», insignias, trabajo realizado, 10 datos (Equipo, Lectura, Nº de orden, Ingreso, Salida, Días, Horas hombre, Hecho por, Especialidades, Contrato), observaciones de calidad, anterior/siguiente del equipo | página | idem | `HIS/[id]/page.tsx:117-160` | SIM-HIS-5 |
| F-HIS-31 | detalle | Dato | «Origen» (párrafo permanente + formulario de origen + ID en el consolidado) | página | idem | `HIS/[id]/page.tsx:162-178` | SIM-HIS-5 |
| F-HIS-32 | detalle | Acción | «Identificar equipo y faena» (`ConfirmDialog`; definitivo) | `HIS/actions.ts:16-18,78` | JM | `HIS/[id]/page.tsx:85,180-190`; `cReg/historical-link-form.tsx:18-70` | SIM-HIS-5 |
| F-HIS-33 | detalle | Dato | «Datos originales» (desplegable con N campos del Excel) | página | idem | `HIS/[id]/page.tsx:191-214` | SIM-HIS-5 |
| F-HIS-34 | detalle | Estado | 404 si el formulario no es del alcance | página | idem | `HIS/[id]/page.tsx:80` (`getHistoricalRecord`) |  |
| F-FIC-01 | sidebar «Equipos» y enlaces | Puerta | La ficha se abre desde el código en Equipos, Historial, Panel y notas; `/mantencion/equipos/:id` redirige aquí | `FIC/page.tsx:59` (`openVehicleFichaArea`: view_worksite\|view_all\|manage + alcance) | JM SM AC JC | `MAN:132-149`; `next.config.ts:117` |  |
| F-FIC-02 | ficha | Estado | Vehículo sin ficha de mantención: «Este vehículo no está en el plan de mantención» + «Incorporar a Mantención» (sólo quien administra) | `FIC/page.tsx:70` | JM (botón); SM AC JC (sólo texto) | `FIC/page.tsx:68-86` |  |
| F-FIC-03 | ficha | Estado | Equipo fuera de alcance → 404 | `FIC/page.tsx:97` | todos | `FIC/page.tsx:96-97` |  |
| F-FIC-04 | cabecera | Acción | «Crear orden de trabajo» con el equipo elegido | `FIC/page.tsx:133` (`mant:ot:create`) | JM AC | `FIC/page.tsx:133-151`; `cEq/equipment-detail-view.tsx:199` |  |
| F-FIC-05 | cabecera | Dato | «Equipo dado de baja: no admite órdenes.» | página | JM AC | `FIC/page.tsx:136`; `equipment-detail-view.tsx:200` |  |
| F-FIC-06 | cabecera | Acción | Menú «Más acciones»: Editar plan de mantención · Editar vehículo · Propietario y ubicación · Exportar Excel (cada ítem con su permiso; el menú no existe si no hay ninguno) | `FIC/page.tsx:99,115`; `ctx.canEditVehicle`; `[id]/actions.ts:18` | JM (4) · AC (3) · JC (3) · SM (1) | `cEq/equipment-detail-view.tsx:57-102` | SIM-OT-13 |
| F-FIC-07 | cabecera | Export | «Exportar Excel» de la ficha: 4 hojas (Historial 19 col., Registros firmados 23 col., Ítems de preventivas, Repuestos) | `EQ/[id]/actions.ts:18` | JM SM AC JC | `svc/export-equipment-history.ts:55-197` | SIM-FIC-2, SIM-OT-13, SIM-TRV-5 |
| F-FIC-08 | ficha | Acción | «Editar plan de mantención»: pauta, lectura inicial (+fecha; fija si hay registros), preventiva declarada, Estado activo/dado de baja (+motivo), `ConfirmDialog` de baja y de descartar | `EQ/actions.ts:146` | JM | `cEq/equipment-plan-form.tsx:37-168`; `equipment-status-fields.tsx:9-45` | SIM-TRV-6 |
| F-FIC-09 | ficha | Dato | Tarjeta «Mantención»: insignia de estado (+ «En taller · N días»), nota del taller, 4–7 datos, «Estimación GPS» (3 datos) con nota | página | JM SM AC JC | `cEq/equipment-read-sections.tsx:79-176` |  |
| F-FIC-10 | ficha | Dato | Tarjeta «Plan de mantención» (Pauta, Se mide en, Lectura inicial, Estado Activo/Dado de baja; + Marca/Modelo/Año para quien no ve Flota) | página | idem | `cEq/equipment-read-sections.tsx:184-211` | SIM-FIC-3 |
| F-FIC-11 | ficha | Dato | «Notas de pedido y repuestos usados» (dos listas plegables de 5 filas) | `loadEquipmentParts` (alcance) | según `mant:np:*` | `cEq/equipment-parts-card.tsx:128-170`; `FIC/page.tsx:121` |  |
| F-FIC-12 | columna lateral | Dato | «Historial de cambios» (bitácora de la ficha, ≤100, 5 a la vista) | página | JM SM AC JC | `cEq/equipment-history-list.tsx:19-45` | SIM-FIC-3 |
| F-FIC-13 | columna lateral | Dato | «Compras vinculadas» | `purchasing:view`\|`repuestos:view_all` (`FIC/page.tsx:104,119`) | JM JC (y quien tenga el permiso) | `equipment-detail-view.tsx:247` |  |
| F-FIC-14 | columna lateral | Dato | «Seguro» (sólo quien no ve Flota; sube si está por vencer/vencido) | página | SM AC | `equipment-detail-view.tsx:185-186,245,248` |  |
| F-FIC-15 | ancho completo | Dato | «Historial de mantenciones»: línea de tiempo (10 filas, agrupadas por año; tipo + origen), atajos «Mes pasado» y «Últimos 3 meses», «Mostrando 10 de N trabajos» y «Ver todo el historial de este equipo» | `FIC/page.tsx:108,118` (view_all\|view_worksite) | JM SM AC JC | `cHis/equipment-timeline.tsx:122-190` | SIM-FIC-1 |
| F-FIC-16 | ancho completo | Dato | Variante sin permiso de historial: lista de lo firmado (8 col., «Mostrar más» `?vida=`) | `FIC/page.tsx:111-112` | (ningún grant por defecto) | `cEq/equipment-life-section.tsx:77-166` | SIM-FIC-2 |
| F-FIC-17 | ancho completo | Dato | «Órdenes de trabajo» (folio, tipo, estado, ingreso→salida, días en taller, rendimiento antes→después) + «Ver abiertas (N)» y «Ver cerradas (N)» | `loadEquipmentWorkOrders` (`mant:ot:view_*`) | JM SM AC JC | `cEq/equipment-life-section.tsx:187-292`; `FIC/page.tsx:117,126-128` | SIM-FIC-1 |
| F-FIC-18 | ficha | Estado | Vacíos: sin trabajos («Ver respuestas de formularios de este equipo»), sin órdenes, sin notas, sin repuestos, sin cambios | página | todos | `equipment-timeline.tsx:153-164`; `equipment-life-section.tsx:213-220`; `equipment-history-list.tsx:29-31` |  |
| F-FIC-19 | ficha | Estado | Avisos únicos por `?creado=1` / `?incorporado=1` (toast y limpia la URL) | página | JM | `equipment-detail-view.tsx:31-44,167-175` |  |
| F-FIC-20 | ficha | Vista | Dos columnas (1,6fr / 1fr) + hoja de vida a ancho completo | — | todos | `equipment-detail-view.tsx:212-254` |  |
| F-EQ-01 | sidebar | Puerta | Ítem «Equipos» (marca también las fichas por alias) | `MAN:132-149` | JM SM AC JC | `MAN:132-150` |  |
| F-EQ-02 | `/mantencion/equipos` | Estado | Sin permiso → `/forbidden` (ME no entra) | `EQ/page.tsx:30` (view_worksite\|view_all\|manage) | — | `EQ/page.tsx:29-33` |  |
| F-EQ-03 | cabecera | Acción | «Instalar app del mecánico» (QR) para quien no administra dispositivos | `EQ/page.tsx:83-84` (UI; el QR es un enlace público) | SM AC JC | `EQ/page.tsx:94` | SIM-EQ-2 |
| F-EQ-04 | cabecera | Export | «Exportar Excel» (ids visibles + búsqueda de la barra superior; 20 columnas) | `EQ/actions.ts:191` | JM SM AC JC | `EQ/page.tsx:80,95`; `cEq/equipment-export-button.tsx:14-21`; `svc/export-equipment.ts:42-63` | SIM-TRV-10, SIM-TRV-5 |
| F-EQ-05 | cabecera | Acción | «Agregar equipos» → diálogo «¿Cómo quieres agregar equipos?» con 3 opciones (Incorporar desde la flota — apagada si no hay pendientes —, Nuevo equipo, Importar desde Excel) | `EQ/page.tsx:96` (`manage`) | JM | `cEq/add-equipment-button.tsx:35-100` | SIM-EQ-1 |
| F-EQ-06 | cuerpo | Dato | Callout «Falta completar» (hasta 4 líneas con conteo y enlace: sin pauta, sin lecturas, vehículos de la flota por incorporar, vehículos bloqueados) | página | JM SM AC JC (líneas 3–4 sólo JM) | `EQ/page.tsx:101-131` | SIM-EQ-1 |
| F-EQ-07 | barra | Filtro | Faena · Tipo de equipo · Pauta (+ «Sin pauta») · Estado de mantención | página | todos | `cEq/equipment-filters.tsx:119-122` |  |
| F-EQ-08 | «Más filtros (N)» | Filtro | Estimación GPS (sólo con `flota:view`) · casilla «En taller» · casilla «Mostrar dados de baja» | página | JM JC (GPS) / todos | `cEq/equipment-filters.tsx:79-117` |  |
| F-EQ-09 | TopBar | Filtro | Búsqueda de la barra superior (cliente) sobre la lista ya cargada | — | todos | `cEq/equipment-table.tsx:101,105-110` | SIM-EQ-3 |
| F-EQ-10 | barra | Filtro | Chips removibles (7 posibles) + «Limpiar filtros» | página | todos | `cEq/equipment-filters.tsx:60-86` |  |
| F-EQ-11 | tabla | Orden | 4 columnas (Equipo, Faena, Próxima mantención, Estado de mantención); el 3.er clic vuelve al orden por estado | — | todos | `cEq/equipment-table.tsx:22-34,51-79,112-115` |  |
| F-EQ-12 | lista | Vista | Tabla de 8 columnas (7 sin `flota:view`) y tarjetas | página | todos | `cEq/equipment-table.tsx:40-49,147-235` |  |
| F-EQ-13 | fila | Dato | Equipo (`VehicleIdentity`, enlace a la ficha), Marca y modelo · año, Faena, Pauta, Última lectura + fecha, Próxima mantención + «faltan N», Estimación GPS (+ tooltip), Estado de mantención (+ «En taller · N días» + «Sin actualizar») | página | todos | `cEq/equipment-table.tsx:186-233` |  |
| F-EQ-14 | pie | Acción | «Mostrando N de M equipos» + «Mostrar 50 más» | — | todos | `cEq/equipment-table.tsx:240-247` |  |
| F-EQ-15 | lista | Estado | Vacío en 3 variantes (filtrado / sin equipos con vehículos por incorporar / sin equipos) con CTA y acción secundaria | página | todos | `cEq/equipment-table.tsx:118-143` |  |
| F-EQ-16 | lista | Estado | Cargando | — | todos | `EQ/loading.tsx` |  |
| F-EQ-17 | `/equipos/nuevo` | Vista | «Nuevo equipo»: formulario con identidad + plan, consulta de calce contra la flota al salir del campo, `FleetCalceNotice` | `EQ/nuevo/page.tsx:16`; `EQ/actions.ts:96,132` | JM | `cEq/equipment-form.tsx:1-323`; `EQ/nuevo/page.tsx:35-57` |  |
| F-EQ-18 | badge | Dato | Estado de mantención: Vencida (danger) · Próxima (warning) · Al día (success) · Sin información de preventiva / Sin lecturas / Sin pauta (neutral) · Dado de baja (outline) + «En taller · N días» (signal) | — | todos | `cSh/equipment-state-badge.tsx:42-71`; `lib/mantencion/format.ts:166-174` |  |
| F-EQ-19 | `/equipos/[id]` | Puerta | Redirección permanente a `/flota/[id]/mantencion` | — | — | `next.config.ts:117` |  |
| F-IMP-01 | `/equipos/importar` | Vista | Importar equipos: 1 tarjeta con 3 pasos (descargar plantilla → subir planilla → revisar y confirmar) + tarjeta «Importación lista» | `EQ/importar/page.tsx:13` | JM | `cEq/equipment-import-panel.tsx:43-168` | SIM-EQ-1 |
| F-IMP-02 | paso 1 | Acción | «Descargar plantilla (.xlsx)» (trae los vehículos de la flota por incorporar, listas y instrucciones) | `EQ/actions.ts:248` | JM | `equipment-import-panel.tsx:74-80,108-112` | SIM-EQ-1 |
| F-IMP-03 | paso 2 | Acción | Subir planilla (≤5 MB, 2.000 filas); lee y muestra la vista previa al soltar el archivo | `EQ/actions.ts:214` | JM | `equipment-import-panel.tsx:52-61,113-126` | SIM-EQ-1 |
| F-IMP-04 | paso 3 | Dato | Resumen (creados/incorporados/actualizados/sin cambios/no aplica/errores) + tabla fila a fila (Fila, Código, Se medirá en, Qué pasa, Detalle) | — | JM | `cEq/equipment-import-preview.tsx:16-77` | SIM-EQ-1 |
| F-IMP-05 | paso 3 | Acción | Casillas «Crear estas faenas» / «Crear estas marcas» (no se crean sin pedirlo) y «Importar N equipos» (el servidor vuelve a leer y validar el archivo) | `EQ/actions.ts:227` | JM | `equipment-import-panel.tsx:63-72,131-163` | SIM-EQ-1 |
| F-IMP-06 | `/equipos/incorporar` | Vista | Incorporar desde la flota: tabla (tarjetas bajo `md`) con casilla, Equipo, Faena, Marca, Unidad, Pauta, Lectura actual, Fecha de la lectura; botón «Incorporar N equipos» en la cabecera | `EQ/incorporar/page.tsx:27`; `EQ/actions.ts:279` | JM | `cEq/fleet-incorporation-panel.tsx:140-487` | SIM-EQ-1, SIM-EQ-4 |
| F-IMP-07 | incorporar | Acción | Barra «N marcados: Marca / Unidad / Pauta para todos» | idem | JM | `fleet-incorporation-panel.tsx:352-371` | SIM-EQ-4 |
| F-IMP-08 | incorporar | Filtro | Faena (si hay >1) + búsqueda de la barra superior | idem | JM | `fleet-incorporation-panel.tsx:190-197,348-350` | SIM-EQ-4 |
| F-IMP-09 | incorporar | Estado | Filas bloqueadas (sin código / patente inválida) con enlace «Corregir en Vehículos»; errores por fila con `aria-describedby`; vacío «Toda la flota de tus faenas ya está en Mantención» | idem | JM | `fleet-incorporation-panel.tsx:324-327,343-345,403-408,466-471` | SIM-EQ-4 |
| F-IMP-10 | incorporar | Puerta | `?vehiculo=` desde la ficha: la tabla parte sólo con ese vehículo, foco en su marca, y al terminar vuelve a su ficha | idem | JM | `EQ/incorporar/page.tsx:24`; `fleet-incorporation-panel.tsx:159-160,200-205,295-299,337-341` | SIM-EQ-4 |
| F-IMP-11 | `/historicos/importar` | Vista | Importar respuestas de formularios: 2 tarjetas («1. Elige la exportación de Google Forms», «2. Revisa y confirma») + «Importación terminada» | `HIS/importar/page.tsx:13-14` (`manage` + `view_all`) | JM | `cReg/historical-import-panel.tsx:20-165` | SIM-HIS-5, SIM-HIS-6 |
| F-IMP-12 | importar historial | Acción | Subir `.xlsx` (≤5 MB, 10.000 respuestas) → vista previa (2 líneas de resumen + hasta 6 avisos: contenido distinto, posibles duplicados, posteriores al corte, filas omitidas, datos no entendidos, equipo/faena sin identificar) → «Importar respuestas de formularios» | `HIS/actions.ts:16-18,24-30` | JM | `historical-import-panel.tsx:71-161` | SIM-HIS-5, SIM-HIS-6 |

### Panel, pendientes, navegación y configuración

| ID | Superficie | Tipo | Función | Permiso en servidor | Roles | Fuente | Afectada por |
|---|---|---|---|---|---|---|---|
| F-PAN-01 | Menú «Panel de mantención» | Puerta | Entrada del Panel desde el grupo «Mantención» (ícono Gauge) | `view_worksite` o `view_all` | JM JC SM AC | `modules/mantencion-equipos/manifest.ts:82-88` |  |
| F-PAN-02 | `/mantencion` | Puerta | Raíz del módulo: Panel si ve registros por faena o todos; Registros si sólo ve lo propio (ME); OT si sólo ve OT; si no, primer ítem del menú; si no, `/forbidden` | cada destino re-exige el suyo | todos | `app/(app)/mantencion/page.tsx:38-42`, `:15-26` |  |
| F-PAN-03 | `/mantencion/indicadores` | Puerta | Enlaces viejos: `permanentRedirect` al Panel con la misma query | — (el Panel re-exige) | todos | `app/(app)/mantencion/indicadores/page.tsx:7-12` |  |
| F-PAN-04 | `?pestana=camiones\|maquinas` | Puerta | Redirige a `pestana=correctivo` (+ `unidad=h`); se retira el 01-03-2027 (UI-PAN-41) | — | todos | `app/(app)/mantencion/panel/page.tsx:52-53`, `lib/services/mantencion/looker/filters.ts:54-89` |  |
| F-PAN-05 | Franja «Hoy» → Planificación | Puerta | «Vencen en 7 días» abre Planificación con `fecha_hasta = hoy+7` y la faena; no lleva `unidad` (abre km) | — | JM JC SM AC | `app/(app)/mantencion/panel/hoy-tab.tsx:371` | SIM-PAN-1 |
| F-PAN-06 | Panel (4 pestañas) | Vista | Hoy · Planificación · Correctivo · Preventivo, como enlaces con `aria-current`; arrastran `unidad desde hasta faena equipo` y sueltan `x_*`, `estado`, `fecha_*`, `ficha`, `page` | — | JM JC SM AC | `components/mantencion/panel/looker/panel-tabs.tsx:8-13,37-56`; `lib/services/mantencion/looker/filter-hrefs.ts:118-138` | SIM-PAN-7 |
| F-PAN-07 | Bajo las pestañas | Dato | La pregunta de la pestaña (Planificación, Correctivo, Preventivo); «Hoy» no la tiene y usa la `description` del encabezado | — | JM JC SM AC | `components/mantencion/panel/looker/panel-tabs.tsx:16-20,58-60`; `app/(app)/mantencion/panel/hoy-tab.tsx:320` | SIM-PAN-4 |
| F-PAN-08 | Encabezado | Dato | Título «Panel de mantención»; miga de 3 niveles en «Hoy» y de 4 (con el nombre de la pestaña) en las otras | — | JM JC SM AC | `app/(app)/mantencion/panel/hoy-tab.tsx:318-325`; `app/(app)/mantencion/panel/page.tsx:66-73` | SIM-PAN-4 |
| F-PAN-09 | Encabezado, pestañas Planificación/Correctivo/Preventivo | Acción | «Exportar Excel» (`LookerExcelButton` → `ExportButton`); sólo se pinta con `mant:export` | `mant:export` + `view_*` (`app/(app)/mantencion/panel/looker-export-action.ts:51-61`) | JM JC SM AC | `app/(app)/mantencion/panel/page.tsx:76`; `components/mantencion/panel/looker/looker-export-button.tsx:13-20` | SIM-PAN-6 |
| F-PAN-10 | Libro de Planificación | Export | Hoja «Equipos por km/h» con 17 columnas: Patente, Código, Tipo de equipo, Faena, Pauta, Frecuencia, Última mantención, Tocaba a los, Se hizo a los, ¿A tiempo?, Lectura actual, Próxima a los, Faltan, Fecha estimada, Uso diario, Estado, Observación; más «Filtros» | `mant:export` | JM JC SM AC | `lib/services/mantencion/looker/export-planning.ts:63-67` | SIM-TRV-5 |
| F-PAN-11 | Libro de Correctivo | Export | «Correctivos» (12 col.: Fecha, Fuente, Referencia, Código, Patente, Tipo de equipo, Faena, Odómetro/Horómetro, Lectura del formulario, Conductor, Horas hombre, Trabajo realizado), «Conductores», «Horas y registros», «Trabajos por mes», «Filtros» | `mant:export` | JM JC SM AC | `lib/services/mantencion/looker/export-corrective.ts:15-72` | SIM-TRV-5 |
| F-PAN-12 | Libro de Preventivo | Export | «Cumplimiento por equipo» (10 col.), «por mes», «por faena y mecánico», matriz de checklist, «Pautas de la matriz» (11 col.), «Filtros» | `mant:export` | JM JC SM AC | `lib/services/mantencion/looker/export-preventive.ts:30,39,49-52,87,103-106` | SIM-TRV-5 |
| F-PAN-13 | Encabezado, pestaña «Hoy» | Acción | «Exportar Excel» (`PanelExcelButton` → `ExportButton`) | `view_*` + `mant:export` (`app/(app)/mantencion/panel/actions.ts:55-56`) | JM JC SM AC | `app/(app)/mantencion/panel/hoy-tab.tsx:328-330`; `components/mantencion/jefatura/panel/panel-export.tsx:12-28` | SIM-PAN-6 |
| F-PAN-14 | Libro de «Hoy» | Export | «Resumen» (Período, Faena, Equipo, Trabajos del período, OT abiertas, Equipos en taller, Pautas vencidas hoy, Pautas próximas hoy, Vencen en 7 días, Días fuera de servicio, Hallazgos sin trabajo), una hoja por cada tabla «Ver datos» y «Trabajos» (10 col.: Fecha, Equipo, Faena, Tipo, Horas hombre, Días en taller, En taller, Taller externo, Fuente, Referencia; tope 20.000 filas) | `mant:export` | JM JC SM AC | `lib/services/mantencion/panel.ts:194-375`; `lib/services/mantencion/maintenance-work-sheet.ts:14-16`; `app/(app)/mantencion/panel/actions.ts:43` | SIM-PAN-6, SIM-TRV-10 |
| F-PAN-15 | Encabezado, pestaña «Hoy» | Acción | «Exportar PDF» (`PdfDownloadButton`, «Generando PDF…»): informe con portada, cifras y tablas sin gráficos | `mant:export` + `view_*` (`app/(print)/mantencion/informe/pdf/route.ts:30-41`) | JM JC SM AC | `app/(app)/mantencion/panel/hoy-tab.tsx:331`; `components/mantencion/jefatura/panel/panel-export.tsx:32-45`; `app/(print)/mantencion/informe/informe-document.tsx:46-265` | SIM-PAN-6 |
| F-PAN-16 | `/mantencion/informe` | Puerta | Hoja imprimible que abre Chromium; abrirla a mano exige lo mismo que el PDF | `view_*` + `mant:export` | JM JC SM AC | `app/(print)/mantencion/informe/page.tsx:18-33` |  |
| F-PAN-17 | Informe impreso | Dato | Secciones: Trabajos de mantención (4 cifras + 3 tablas), Pautas y disponibilidad (estado, declaradas, días fuera de servicio), Pautas y hallazgos de formularios, Órdenes de trabajo (con `mant:ot:view_*`). No trae «Reportes de equipos» ni nada de Planificación, Correctivo ni Preventivo | `mant:export` | JM JC SM AC | `app/(print)/mantencion/informe/informe-document.tsx:78-257`; `app/(print)/mantencion/informe/report-data.ts:32-60` | SIM-PAN-6 |
| F-PAN-18 | Barra de filtros | Filtro | Unidad de control `unidad=km\|h` (segmentado «Kilómetros / Horas»); no existe en «Hoy» | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:155-166`; `lib/services/mantencion/looker/filters.ts:67-71` |  |
| F-PAN-19 | Barra de filtros | Filtro | Período `desde/hasta` (`PeriodControl` en rango, por defecto «este mes»); no existe en Planificación (es el estado de hoy) | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:167-174`, `:24-26`; `lib/indicators/period.ts:58,92` |  |
| F-PAN-20 | Barra de filtros | Filtro | Faena (multi con casillas; «Hoy» usa sólo la primera) | alcance por faena | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:176-182`; `app/(app)/mantencion/panel/hoy-tab.tsx:100-103` | SIM-PAN-5 |
| F-PAN-21 | Barra de filtros | Filtro | Equipo (multi con búsqueda por código o patente; «Hoy» usa sólo el primero) | alcance por faena | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:183-190`; `app/(app)/mantencion/panel/hoy-tab.tsx:106` | SIM-PAN-5 |
| F-PAN-22 | Barra de filtros | Filtro | Frecuencia (multi): en la barra de Correctivo y Preventivo; dentro de «Más filtros» en Planificación; no en «Hoy» | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:128-136,153,191`; `lib/services/mantencion/looker/filter-chips.ts:46-50` |  |
| F-PAN-23 | Planificación | Filtro | «Más filtros de planificación» (hoja): «Filtrar por fecha de» (próxima estimada / última), «Entre estas fechas» (`fecha_desde`/`fecha_hasta`) y Frecuencia, con contador | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:150-153,44-48`; `components/mantencion/panel/looker/planning-date-filter.tsx:59-84` |  |
| F-PAN-24 | Planificación | Filtro | Atajos «7 / 30 / 90 días» (sólo fijan el término del rango, incluyen vencidas) | — | JM JC SM AC | `components/mantencion/panel/looker/planning-date-filter.tsx:85-98`; `lib/services/mantencion/looker/filter-hrefs.ts:166-189` | SIM-PAN-1 |
| F-PAN-25 | Planificación | Filtro | Estado por cifra de la tira (`estado=`), segundo clic lo quita | — | JM JC SM AC | `components/mantencion/panel/looker/planning-summary.tsx:51-69`; `lib/services/mantencion/looker/filter-hrefs.ts:157-163` |  |
| F-PAN-26 | Gráficos y tablas | Filtro | Filtros cruzados `x_*` (7 dimensiones: equipo, trabajo u OT, pauta, mes, conductor, faena, mecánico); cada bloque ignora la dimensión que emite | — | JM JC SM AC | `lib/services/mantencion/looker/types.ts` (`CrossDimension`); `lib/services/mantencion/looker/filter-hrefs.ts:36-86`; `components/mantencion/panel/looker/use-cross-filter.ts` | SIM-PAN-4 |
| F-PAN-27 | Barra de filtros | Filtro | Chips de «Filtros activos» (sin los `inBar`) y «Borrar filtros» (conserva la unidad; en Planificación conserva el período oculto) | — | JM JC SM AC | `lib/services/mantencion/looker/filter-chips.ts:84-160`; `components/mantencion/panel/looker/filter-bar.tsx:122-126,140-154` |  |
| F-PAN-28 | Región de contenido | Estado | Se atenúa y marca `aria-busy` mientras el servidor recalcula | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:202-216` |  |
| F-PAN-29 | «Hoy» | Estado | Avisos condicionales: rango inválido, «Hoy mira una sola faena», «Hoy mira un solo equipo», equipo en otra faena, banner de datos incompletos, y «Con X elegido, el Panel muestra sólo lo que se mide por equipo» | — | JM JC SM AC | `app/(app)/mantencion/panel/hoy-tab.tsx:263-268,348-354,375-379`; `app/(app)/mantencion/panel/hoy-tab.tsx:113-118` | SIM-PAN-5 |
| F-PAN-30 | Planificación, Correctivo, Preventivo | Estado | Avisos de rango inválido: el del período (Correctivo y Preventivo) y el de las fechas del filtro (Planificación, que no usa período) | — | JM JC SM AC | `app/(app)/mantencion/panel/page.tsx:82-91` |  |
| F-PAN-31 | Panel | Estado | Esqueleto único para las cuatro pestañas; `error.tsx` con «Intentar de nuevo», reportar y «Ir a Equipos»; sin permiso, `/forbidden` | — | JM JC SM AC | `app/(app)/mantencion/panel/loading.tsx:9-27`; `app/(app)/mantencion/panel/error.tsx:10-41`; `app/(app)/mantencion/panel/page.tsx:47-50` |  |
| F-PAN-32 | Franja «Pendientes de hoy» | Dato | Tira de hasta 4 cifras, sin período, sólo con la faena; `null` = no se ofrece | por cifra | JM JC SM AC | `components/mantencion/jefatura/panel/panel-today.tsx:28-102` |  |
| F-PAN-33 | Franja | Dato | «Órdenes por asignar» → `/mantencion/ot?estado=solicitada[&faena]` (tono naranja) | `mant:ot:view_*` | JM JC SM AC | `components/mantencion/jefatura/panel/panel-today.tsx:53-62`; `lib/services/mantencion/work-orders/query/list.ts:217-222` | SIM-NAV-1 |
| F-PAN-34 | Franja | Dato | «Equipos en taller» con desglose «N por una OT · M por una correctiva» → `/mantencion/equipos?taller=1` | alcance de equipos | JM JC SM AC | `components/mantencion/jefatura/panel/panel-today.tsx:63-72,8-16`; `lib/services/mantencion/indicators/pautas.ts:82-88` |  |
| F-PAN-35 | Franja | Dato | «Registros por revisar»: con `mant:records:review` va en naranja y con enlace; sin él, informativa | `mant:records:review` sólo para tono y enlace | JM SM (con enlace) · JC AC (sólo cifra) | `components/mantencion/jefatura/panel/panel-today.tsx:73-82`; `lib/services/mantencion/panel.ts:94-100` | SIM-NAV-1 |
| F-PAN-36 | Franja | Dato | «Vencen en 7 días» (vencidas y próximas, km y horas juntas, sin GPS) → Planificación en km | alcance de equipos | JM JC SM AC | `components/mantencion/jefatura/panel/panel-today.tsx:83-93`; `lib/services/mantencion/indicators/pautas.ts:89`; `app/(app)/mantencion/panel/hoy-tab.tsx:371` | SIM-PAN-1 |
| F-PAN-37 | Sección «Órdenes de trabajo» | Dato | Tira de 2 cifras: «OT cerradas en el período» (con tendencia) y «Tiempo medio de reparación»; una tercera, «OT abiertas», sólo si no hay gráfico de estado | `mant:ot:view_*` | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:95-132` |  |
| F-PAN-38 | Sección «Órdenes de trabajo» | Dato | Gráfico «OT abiertas hoy, por estado» (barras, un tono) con «Ver datos» y Excel propio | `mant:ot:view_*` (+`mant:export` el Excel) | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:153-178` |  |
| F-PAN-39 | Sección «Órdenes de trabajo» | Dato | Gráfico «Órdenes de trabajo: creadas, cerradas y en cola» | ídem | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:179-188`; `app/(app)/mantencion/panel/indicators-charts.tsx:190-283` |  |
| F-PAN-40 | Sección «Órdenes de trabajo» | Dato | Gráfico «Reparación y mantención» | ídem | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:189-198`; `app/(app)/mantencion/panel/indicators-charts.tsx:69-102` |  |
| F-PAN-41 | Sección «Órdenes de trabajo» | Puerta | Enlace «Ver las N OT abiertas»; estado vacío «Todavía no hay órdenes de trabajo en este período» | `mant:ot:view_*` | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:53-76` |  |
| F-PAN-42 | Sección «Trabajos de mantención» | Dato | Tira de 4 cifras: «Trabajos del período» (desglose historial · OT · registros), «Correctivas» (%), «Días en taller», «Horas hombre»; todas enlazan al Historial | alcance de registros y, para OT, `mant:ot:view_*` | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:117-158` |  |
| F-PAN-43 | Sección «Trabajos de mantención» | Dato | Nota fija «Hasta el 30-11-2026 cuentan los formularios; desde el 01-12-2026, los registros firmados… Las OT cuentan cuando entran a taller.» | — | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:89,101,188` | SIM-PAN-2 |
| F-PAN-44 | Sección «Trabajos de mantención» | Dato | Gráfico «Trabajos de mantención por tipo» (mensual: preventiva, correctiva, predictiva, sin clasificar) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:192-200`; `components/charts/work-type-chart.tsx:30` |  |
| F-PAN-45 | Sección «Trabajos de mantención» | Dato | Gráfico «Días en taller por faena» (sólo con varias faenas y sin equipo elegido; la barra enlaza al Panel de esa faena) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:201-234` |  |
| F-PAN-46 | Sección «Trabajos de mantención» | Dato | Gráfico «Horas hombre por faena» | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:235-268` |  |
| F-PAN-47 | Sección «Trabajos de mantención» | Dato | Gráfico «Equipos con más correctivas» (sólo equipos con 2 o más; la barra enlaza al Panel con ese equipo) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:269-306` | SIM-PAN-3 |
| F-PAN-48 | Sección «Trabajos de mantención» | Puerta | Enlaces «Historial de mantenciones», «Órdenes de trabajo» (con OT), «Ficha del equipo» (con equipo elegido); vacío «No hay trabajos de mantención en este período» | — | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:79-83,95-113` |  |
| F-PAN-49 | Sección «Pautas y disponibilidad» | Dato | Tira de 3 cifras: «Equipos con la pauta al día» (%), «Registros preventivos del período», «Días fuera de servicio» | alcance de equipos y registros | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:104-146` | SIM-PAN-3 |
| F-PAN-50 | Sección «Pautas y disponibilidad» | Dato | Gráfico «Registros preventivos y correctivos» (mensual) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:185-194`; `app/(app)/mantencion/panel/indicators-charts.tsx:104-135` |  |
| F-PAN-51 | Sección «Pautas y disponibilidad» | Dato | Gráfico «Estado de las pautas hoy» (6 estados, km y horas juntas, cada barra enlaza a Equipos) + tabla «Preventivas declaradas» (7 col.) y párrafo bajo el gráfico | alcance | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:195-198`; `app/(app)/mantencion/panel/indicators-sections/pautas-hoy-chart.tsx:41-84` | SIM-PAN-3, SIM-TRV-4 |
| F-PAN-52 | Sección «Pautas y disponibilidad» | Dato | Gráfico «Equipos con más OT de reparación» (sólo con `mant:ot:view_*`, sin equipo elegido, 2 o más) | `mant:ot:view_*` | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:199-203`; `app/(app)/mantencion/panel/indicators-sections/ranking-reparacion-chart.tsx:9-64` | SIM-PAN-3 |
| F-PAN-53 | Sección «Pautas y disponibilidad» | Dato | Gráfico «Días fuera de servicio» (mensual) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:204-215`; `app/(app)/mantencion/panel/indicators-charts.tsx:137-188` |  |
| F-PAN-54 | Sección «Pautas y disponibilidad» | Puerta | Enlaces «Ver equipos» y «Ver órdenes abiertas»; vacío «Aún no hay equipos con pauta en el módulo» con «Ir a Equipos» | — | JM JC SM AC | `app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:64-90` |  |
| F-PAN-55 | Sección «Pautas y hallazgos de formularios» | Dato | Cifra «Checklist de pauta (formularios)» (promedio del % importado, hasta el 30-11) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:331-347`; `lib/services/mantencion/work-sources/schedule-compliance.ts:37-67` | SIM-PAN-2 |
| F-PAN-56 | Sección «Pautas y hallazgos de formularios» | Dato | Cifra «Hallazgos “mal estado” sin trabajo» (plazo en `ops.mantencion.finding_without_ot_days`) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:349-366`; `lib/services/mantencion/work-sources/findings-without-work.ts:114` | SIM-PAN-2 |
| F-PAN-57 | Sección «Pautas y hallazgos de formularios» | Dato | Gráfico «Hallazgos “mal estado” sin trabajo, por equipo» (la barra enlaza al Panel con ese equipo) | alcance | JM JC SM AC | `app/(app)/mantencion/panel/trinorma-sections.tsx:381-416` | SIM-PAN-2 |
| F-PAN-58 | Sección «Reportes de equipos» | Dato | Tira de 4 cifras: «Reportes recibidos», «Firmas completas», «Horas operadas», «Fallas abiertas» (con las de seguridad); enlazan a Inspecciones | `prevention:inspections:view` | JM JC AC (SM no) | `app/(app)/mantencion/panel/reporte-equipos-section.tsx:82-134`; `modules/prevention/manifest.ts:1124,1153,1158` |  |
| F-PAN-59 | Sección «Reportes de equipos» | Dato | Gráficos «Reportes recibidos por día/mes», «Horas operadas por equipo», «Fallas abiertas por antigüedad», «Fallas reportadas por sistema» | ídem | JM JC AC | `app/(app)/mantencion/panel/reporte-equipos-section.tsx:167-265`; `app/(app)/mantencion/panel/reporte-equipos-charts.tsx:39-102` |  |
| F-PAN-60 | «Hoy» | Estado | Panel entero vacío por una causa («Todavía no hay equipos en mantención para estas faenas», con «Ir a Equipos»); el texto cambia con `mant:equipment:manage` | `mant:equipment:manage` sólo para el texto | JM (agrega) · JC SM AC (pide) | `app/(app)/mantencion/panel/hoy-tab.tsx:281-291,357-361`; `components/mantencion/jefatura/panel/panel-empty.tsx:40-54` |  |
| F-PAN-61 | Cada gráfico de «Hoy» | Acción | «Ver datos» (tabla) y, con `mant:export`, un botón «Exportar Excel» propio por gráfico (16 en total) | `mant:export` (`exportChartDataAction`) | JM JC SM AC | `components/charts/chart-data-table.tsx:46-62`; `components/charts/chart-data-export.tsx:35-62`; `app/(app)/mantencion/panel/indicators-sections/shared.ts:71-73` | SIM-PAN-6 |
| F-PAN-62 | Tira de estados | Dato | 5 cifras que filtran por estado: «Equipos controlados», «Vencidas», «Próximas», «Al día», «Sin cálculo» (la activa lleva «filtrando») | alcance | JM JC SM AC | `components/mantencion/panel/looker/planning-summary.tsx:20-27,36-69` | SIM-PAN-3, SIM-TRV-4 |
| F-PAN-63 | Gráfico | Dato | «Faltantes para la próxima mantención»: barra por equipo (los 15 más críticos) con línea «cuando toca» y marca de 85 %; cada fila filtra por equipo; «N de M; ordena por lo que falta · Ver todos» | alcance | JM JC SM AC | `app/(app)/mantencion/panel/planificacion-tab.tsx:110-122`; `components/mantencion/panel/looker/remaining-bars.tsx:79-140` |  |
| F-PAN-64 | Gráfico | Dato | «¿Se hizo a tiempo la última mantención?»: delta por equipo en el mismo orden que «Faltantes» | alcance | JM JC SM AC | `app/(app)/mantencion/panel/planificacion-tab.tsx:123-142`; `components/mantencion/panel/looker/cross-filter-bars.tsx:71-162` |  |
| F-PAN-65 | Tabla «Detalle por equipo» | Dato | 10 columnas ordenables: Equipo, Última mantención, Tocaba a los, Se hizo a los, ¿A tiempo?, Lectura actual, Próxima a los, Faltan, Fecha estimada, Estado; 50 por página; tarjeta móvil | alcance | JM JC SM AC | `components/mantencion/panel/looker/planning-tables.tsx:125-136,148-226` | SIM-TRV-4 |
| F-PAN-66 | Tabla de Planificación | Orden | Orden por columna (cliente) con valores propios para «sin dato» | — | JM JC SM AC | `components/mantencion/panel/looker/planning-tables.tsx:125-136` |  |
| F-PAN-67 | Celda «Equipo» (todas las tablas) | Acción | El código abre el historial (Planificación, Correctivo) o la ficha de pautas (Preventivo); el embudo filtra por equipo; el clic en el resto de la fila también filtra | — | JM JC SM AC | `components/mantencion/panel/looker/equipment-cell.tsx:20-79`; `components/mantencion/panel/looker/cross-filter-row.tsx` | SIM-PAN-4 |
| F-PAN-68 | Pie de la tabla | Dato | «Sin fecha estimada (N)»: próximas sin estimación que quedan fuera de un rango | — | JM JC SM AC | `app/(app)/mantencion/panel/planificacion-tab.tsx:89-96` |  |
| F-PAN-69 | Planificación | Estado | Vacíos con causa («Ningún equipo está en estado …», «Sin equipos por kilómetros con estos filtros») y «Borrar filtros» | — | JM JC SM AC | `app/(app)/mantencion/panel/planificacion-tab.tsx:83-88`; `components/mantencion/panel/looker/planning-tables.tsx:157-161` |  |
| F-PAN-70 | Sección «Detalle por equipo» | Dato | Nota fija de 3 oraciones bajo el título | — | JM JC SM AC | `app/(app)/mantencion/panel/planificacion-tab.tsx:150` |  |
| F-PAN-71 | Tira de cifras | Dato | 4 cifras sin enlace: «Trabajos correctivos», «Horas hombre», «Equipos con correctivo» (de N controlados), «Sin foto de respaldo» (naranja) | alcance | JM JC SM AC | `components/mantencion/panel/looker/corrective-panel.tsx:31-62,113` |  |
| F-PAN-72 | Gráfico | Dato | «Horas y registros por equipo» (combinado barras + línea, fila completa, 8 equipos; bajo 360 px pasa a ranking) | alcance | JM JC SM AC | `components/mantencion/panel/looker/corrective-panel.tsx:125-159` | SIM-PAN-3 |
| F-PAN-73 | Gráfico | Dato | «Horas trabajadas por conductor» (top 10) | alcance | JM JC SM AC | `components/mantencion/panel/looker/corrective-panel.tsx:160-185` |  |
| F-PAN-74 | Gráfico | Dato | «Trabajos correctivos por mes» | alcance | JM JC SM AC | `components/mantencion/panel/looker/corrective-panel.tsx:186-204` |  |
| F-PAN-75 | Tabla | Dato | «Trabajos del período»: 7 columnas (Ingreso, Equipo, Odómetro/Horómetro, Trabajo realizado, Conductor, Horas, Respaldo), paginada en el servidor; el folio filtra por trabajo | alcance | JM JC SM AC | `components/mantencion/panel/looker/corrective-panel.tsx:209-234`; `components/mantencion/panel/looker/corrective-table.tsx:109-130` |  |
| F-PAN-76 | Respaldo | Acción | Miniatura de foto que abre un visor; «Sin foto» con tono según la fuente | alcance (`/api/mantencion/fotos/{id}`) | JM JC SM AC | `components/mantencion/panel/looker/work-photo.tsx:7-92` |  |
| F-PAN-77 | Bloques | Estado | Cada bloque que falla dice cuál y ofrece «Intentar de nuevo»; vacíos con «Borrar filtros»; aviso del corte de formularios sólo si el período toca antes del 01-12 | — | JM JC SM AC | `components/mantencion/panel/looker/filter-bar.tsx:222-245`; `components/mantencion/panel/looker/corrective-panel.tsx:22-25,120` |  |
| F-PAN-78 | Tira de cifras | Dato | 4 cifras sin enlace: «Pautas cerradas», «Cumplimiento promedio», «Ítems no realizados», «Pautas con fotos incompletas» (roja) | alcance | JM JC SM AC | `components/mantencion/panel/looker/preventive-panel.tsx:25-34,111` |  |
| F-PAN-79 | Gráfico | Dato | «Cumplimiento por mes» (columnas, el mes en curso tenue) | alcance | JM JC SM AC | `components/mantencion/panel/looker/preventive-panel.tsx:124-137` |  |
| F-PAN-80 | Gráfico | Dato | «Cumplimiento por faena y mecánico» (los 12 de menor %, con n de pautas; bajo 3 pautas dice «Pocas pautas») | alcance | JM JC SM AC | `components/mantencion/panel/looker/preventive-panel.tsx:138-172`; `components/mantencion/panel/looker/cross-filter-bars.tsx:48-55` |  |
| F-PAN-81 | Tabla | Dato | «Cumplimiento por equipo»: 7 columnas ordenables (Equipo, Niveles de pauta, Cumplimiento, Pautas, Sin hacer, Última pauta, Fotos completas), 25 por página; la fila abre la ficha | alcance | JM JC SM AC | `components/mantencion/panel/looker/preventive-panel.tsx:174-188`; `components/mantencion/panel/looker/preventive-tables.tsx:18-26,59-158` |  |
| F-PAN-82 | Matriz | Dato | «¿Qué se hizo en cada pauta?»: ítems × últimas 8 pautas (R / NR / NA / —), patente que abre la ficha, embudo que filtra por pauta, fotos por columna, lista «Observaciones» | alcance | JM JC SM AC | `components/mantencion/panel/looker/preventive-panel.tsx:190-200`; `components/mantencion/panel/looker/checklist-matrix.tsx:41-167` |  |
| F-PAN-83 | Ficha del equipo (Sheet) | Vista | Modal de alto fijo: «Pendiente en el período», pestañas por pauta (la más reciente primero), detalle de la pauta (Pauta, Fecha, Mecánico, Cumplimiento; «Lo que no se hizo», «Lo que se hizo» por sistema, «No aplica», Evidencia con 2 fotos, Observaciones) | `view_*` + alcance (`loadEquipmentCheckDetail`) | JM JC SM AC | `components/mantencion/panel/looker/equipment-check-sheet.tsx:50-168`; `components/mantencion/panel/looker/check-detail-view.tsx:30-107`; `check-evidence.tsx` |  |
| F-PAN-84 | Ficha del equipo | Acción | Pie: «Historial del equipo» (preventivas del período) y «Ver el registro <folio>» | `view_*` | JM JC SM AC | `components/mantencion/panel/looker/equipment-check-sheet.tsx:154-163` |  |
| F-PAN-85 | Ficha | Puerta | Se abre con `ficha`/`pauta` en la URL (`push` desde el Panel, `replace` si vino de un enlace) y se cierra volviendo | — | JM JC SM AC | `components/mantencion/panel/looker/equipment-check-sheet.tsx:15-42,74-85`; `lib/services/mantencion/looker/filter-hrefs.ts:204-214` |  |
| F-PAN-86 | Preventivo | Estado | Vacíos «Sin pautas en el período», «No hay pautas con detalle por ítem…» y bloques con «Intentar de nuevo» | — | JM JC SM AC | `components/mantencion/panel/looker/preventive-tables.tsx:106-108`; `components/mantencion/panel/looker/checklist-matrix.tsx:53-68` |  |
| F-PEN-01 | Menú «Mis pendientes» (área propia) | Puerta | Bandeja transversal; el número es el total de filas de la cola de todos los módulos | `operations:view_work` | JM SM AC JC ME | `modules/operations/manifest.ts:15-23`; `app/(app)/layout.tsx:197` | SIM-NAV-1 |
| F-PEN-02 | Cola | Dato | OT por asignar (`solicitada`): «Asignar mecánico a <código>» | `mant:ot:manage` | JM | `lib/services/mantencion/work-queue-sources.ts:200-214` |  |
| F-PEN-03 | Cola | Dato | OT por recibir (`trabajo_terminado`) en la faena actual del equipo | `mant:ot:receive` | JM AC | `lib/services/mantencion/work-queue-sources.ts:221-240,365-369` |  |
| F-PEN-04 | Cola | Dato | OT por conformidad (`recepcionada`) | `mant:ot:conform` | AC | `lib/services/mantencion/work-queue-sources.ts:221-240,370-376` |  |
| F-PEN-05 | Cola | Dato | Mi OT por ingresar (`asignada` a mí) y mi OT en taller (`en_ejecucion`, con vencimiento = entrega estimada, «Devuelta a taller», «Esperando repuestos») | `mant:ot:execute` | ME SM JM | `lib/services/mantencion/work-queue-sources.ts:243-284,377-380` |  |
| F-PEN-06 | Cola | Dato | Nota de pedido por resolver: no cerrada, rechazada ni anulada y con alguna línea pendiente; alta prioridad si el equipo está detenido | `mant:np:manage` | JM SM AC | `lib/services/mantencion/work-queue-sources.ts:290-315` |  |
| F-PEN-07 | Cola | Dato | Registros por revisar: UNA fila por faena con el conteo en el título; excluye lo que firmó o ejecutó quien mira | `mant:records:review` + ver registros | JM SM | `lib/services/mantencion/work-queue-sources.ts:322-344` |  |
| F-PEN-08 | `/pendientes` | Filtro | Búsqueda, 5 vistas rápidas, módulo, prioridad, estado, faena y orden (4 criterios) | — | JM SM AC JC ME | `app/(app)/pendientes/work-queue-workbench.tsx:179-259` |  |
| F-PEN-09 | `/pendientes` | Acción | Botón por fila con el CTA de cada fuente («Asignar mecánico», «Registrar trabajo», «Revisar registros»…), paginación por cursor | permiso de la fuente | según fila | `app/(app)/pendientes/work-queue-workbench.tsx:299-303,368-411` |  |
| F-PEN-10 | `/pendientes` | Estado | Vacío con filtros («Limpiar filtros»), `error.tsx`, `loading.tsx` | — | todos | `app/(app)/pendientes/work-queue-workbench.tsx:269`; `app/(app)/pendientes/error.tsx`, `app/(app)/pendientes/loading.tsx` |  |
| F-PEN-11 | Menú «Órdenes de trabajo» | Dato | Número = filas de OT de la cola de esta persona (asignar + recibir + conformidad + mis OT); sin rótulo | `mant:ot:view_*` o `execute` | JM SM AC ME (JC: 0) | `app/(app)/layout.tsx:199`; `lib/services/operational-work-queue.ts:1944-1952`; `components/layout/nav-items.ts:242-252` | SIM-NAV-1 |
| F-PEN-12 | Menú «Notas de pedido» | Dato | Número según el permiso de mayor rango: `manage` = notas por resolver de la cola; `purchase` = notas «En compra» con algo que ordenar en Compras; `view_own` = mis notas «En espera» | `PARTS_NOTES_VIEW_PERMISSIONS` | JM SM AC ME (+ secretaria) | `app/(app)/layout.tsx:201`; `lib/services/mantencion/parts-notes/badge-count.ts:25-76` |  |
| F-PEN-13 | Menú «Registros firmados» | Dato | Número = registros (no filas) por revisar que le tocan a esta persona; rótulo «N registros por revisar que te tocan a ti» | `mant:records:view_*` | JM SM (con review) | `app/(app)/layout.tsx:202`; `lib/services/operational-work-queue.ts:1982-1995`; `lib/services/mantencion/work-queue-sources.ts:389-393` | SIM-NAV-1 |
| F-PEN-14 | Menú | Estado | Si el conteo falla, los cuatro números (`/pendientes`, OT, Notas, Registros) no se pintan | — | todos | `app/(app)/layout.tsx:204-206` |  |
| F-PEN-15 | Pestañas «Por asignar» (OT), «Por revisar» (Registros), «Por resolver» (Notas) | Dato | Cada lista cuenta su propia pestaña con su propia consulta (ver §3, S3) | `mant:ot:view_*` · `records:view_*` · `np:*` | según lista | `lib/services/mantencion/work-orders/query/list.ts:173-202`; `lib/services/mantencion/records-query.ts:345-360`; `lib/services/mantencion/parts-notes/list-filters.ts:49-54` | SIM-NAV-1 |
| F-NAV-01 | Menú 1.º | Puerta | «Panel de mantención» → `/mantencion/panel` | `view_worksite` o `view_all` | JM JC SM AC | `modules/mantencion-equipos/manifest.ts:82-88`; `app/(app)/mantencion/panel/page.tsx:47` |  |
| F-NAV-02 | Menú 2.º | Puerta | «Órdenes de trabajo» → `/mantencion/ot`; con número | `ot:view_worksite`, `ot:view_all` o `ot:execute` | JM JC SM AC ME | `modules/mantencion-equipos/manifest.ts:92-100`; `app/(app)/mantencion/ot/page.tsx:59` | SIM-NAV-1 |
| F-NAV-03 | Menú 3.º | Puerta | «Notas de pedido» → `/mantencion/notas-pedido`; con número | `np:view_worksite`, `manage`, `purchase` o `view_own` | JM JC SM AC ME (+ secretaria) | `modules/mantencion-equipos/manifest.ts:104-110`; `app/(app)/mantencion/notas-pedido/page.tsx:50` | SIM-NAV-1 |
| F-NAV-04 | Menú 4.º | Puerta | «Catálogo de repuestos» → `/mantencion/repuestos` (módulo `repuestos`; interruptor propio) | `repuestos:catalog` | JM JC (+ secretaria, administrador) | `modules/repuestos/manifest.ts:29-39,80-83`; `app/(app)/mantencion/repuestos/page.tsx:14` |  |
| F-NAV-05 | Menú 5.º | Puerta | «Registros firmados» → `/mantencion/registros`; con número | `records:view_own`, `view_worksite` o `view_all` | JM JC SM AC ME | `modules/mantencion-equipos/manifest.ts:113-119`; `app/(app)/mantencion/registros/page.tsx:76` | SIM-NAV-1 |
| F-NAV-06 | Menú 6.º | Puerta | «Historial de mantenciones» → `/mantencion/registros/historicos` | `view_worksite` o `view_all` | JM JC SM AC | `modules/mantencion-equipos/manifest.ts:125-131`; `app/(app)/mantencion/registros/historicos/page.tsx:55` |  |
| F-NAV-07 | Menú 7.º | Puerta | «Equipos» → `/mantencion/equipos` (alias `/flota/*/mantencion`) | `view_worksite`, `view_all` o `mant:equipment:manage` | JM JC SM AC | `modules/mantencion-equipos/manifest.ts:132-145`; `app/(app)/mantencion/equipos/page.tsx:30` |  |
| F-NAV-08 | Menú 8.º (contenedor) | Puerta | «Configuración» (abierto por defecto), sin permiso propio: se ve si se ve algún hijo | ver hijos | JM | `modules/mantencion-equipos/manifest.ts:151-168` | SIM-NAV-2 |
| F-NAV-09 | Hijo de Configuración | Puerta | «Pautas» → `/mantencion/pautas` | `mant:schedules:manage` | JM | `modules/mantencion-equipos/manifest.ts:160`; `app/(app)/mantencion/pautas/page.tsx:22` | SIM-NAV-2 |
| F-NAV-10 | Hijo de Configuración | Puerta | «Marcas, talleres y tipos» → `/mantencion/catalogos` (5 catálogos) | `mant:equipment:manage` | JM | `modules/mantencion-equipos/manifest.ts:164`; `app/(app)/mantencion/catalogos/page.tsx:17` | SIM-NAV-2 |
| F-NAV-11 | Hijo de Configuración | Puerta | «App del mecánico» → `/mantencion/dispositivos` | `mant:devices:manage` | JM | `modules/mantencion-equipos/manifest.ts:167`; `app/(app)/mantencion/dispositivos/page.tsx:18` | SIM-NAV-2 |
| F-NAV-12 | `/mantencion/configuracion` | Puerta | Redirige al primer hijo que el permiso deja abrir | alguno de los 3 | JM | `app/(app)/mantencion/configuracion/page.tsx:12-20` | SIM-NAV-2 |
| F-NAV-13 | `/mantencion/ir?folio=` | Puerta | «Buscar un folio» (lo dispara la paleta «Ir a…»): lleva a OT, registro o nota por su folio; si no lo encuentra, estado vacío con la lista que corresponde; no distingue «no existe» de «no es de tus faenas» | `FOLIO_VIEW_PERMISSIONS`, y cada ficha re-exige el suyo | JM JC SM AC ME | `app/(app)/mantencion/ir/page.tsx:25-53`; `app/(app)/mantencion/ir/resolve-folio.ts:37-95` |  |
| F-NAV-14 | Menú, rótulo de los números | Dato | Rótulo accesible (`title` + `aria-label`) sólo en «Notas de pedido» y «Registros firmados»; «Órdenes de trabajo» y «Mis pendientes» no lo tienen | — | todos | `components/layout/nav-items.ts:242-252`; `components/layout/nav-rows.tsx:15-27` | SIM-NAV-1 |
| F-CFG-01 | `/mantencion/catalogos` | Vista | Una pestaña por catálogo (Marcas, Talleres, Conductores, Tipos de trabajo, Aceites) con su contador; la elegida viaja en `?catalogo=` | `mant:equipment:manage` | JM | `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:98-106`; `app/(app)/mantencion/catalogos/page.tsx:12-34` | SIM-NAV-2 |
| F-CFG-02 | Tabla de catálogo | Dato | Columnas Nombre, Estado (Activa/Inactiva), En uso (no en Aceites), Acciones; búsqueda de la barra superior; 50 por página; tarjeta móvil | ídem | JM | `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:29-38,114-148` | SIM-NAV-2 |
| F-CFG-03 | Tabla de catálogo | Acción | «Nuevo …» (cabecera, o en el vacío), «Renombrar», «Desactivar» (confirma y avisa que un registro en cola de un teléfono quedará «Por corregir»), «Activar» | `mant:equipment:manage` **y** alcance «todas las faenas» (`canEditCatalogs`) | JM (edita); un rol con faena la ve en sólo lectura | `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:62-86,159-167`; `app/(app)/mantencion/catalogos/actions.ts:38-41,53-56,76-79` | SIM-NAV-2 |
| F-CFG-04 | Catálogos | Estado | Aviso «Sólo lectura» para quien no ve todas las faenas; vacío por catálogo con su llamado | — | rol con faena | `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:107-111,150-154` | SIM-NAV-2 |
| F-CFG-05 | `/mantencion/dispositivos` | Dato | Una tarjeta por persona con sus teléfonos conectados (último uso, conectado el, vence el, código corto) y «Ver N anteriores» (vencidos y revocados) | `mant:devices:manage` (lista acotada a sus faenas) | JM | `components/mantencion/jefatura/equipos/devices-list.tsx:99-163`; `app/(app)/mantencion/dispositivos/page.tsx:18-23` | SIM-NAV-2 |
| F-CFG-06 | App del mecánico | Acción | «Desconectar» (confirma: cierra todas las sesiones de la persona); instalar la app (diálogo con QR) en la cabecera o en el vacío | `mant:devices:manage` (`revokeDeviceAction`) | JM | `components/mantencion/jefatura/equipos/devices-list.tsx:54-57,85-94`; `app/(app)/mantencion/dispositivos/actions.ts:24-40`; `components/mantencion/jefatura/shared/mechanic-app-install-dialog.tsx` | SIM-NAV-2 |
| F-CFG-07 | `/admin/parametros-operativos` | Dato | Tres parámetros de Mantención (tipo de acción obligatorio, excluir filas de prueba, plazo de «hallazgos sin trabajo») — sólo administrador | permiso de Admin | administrador | `app/(app)/admin/parametros-operativos/ops-settings-form.tsx:158-190`; `lib/services/system-settings.ts:35-37,101-103` | SIM-NAV-2 |
| F-PAU-01 | `/mantencion/pautas` | Vista | Lista de pautas: Pauta (con insignias «Cambios sin publicar», «Sin ítems»), Intervalos con unidad, Ítems, Equipos, Reglas por marca; búsqueda de la barra; tarjeta móvil | `mant:schedules:manage` | JM | `app/(app)/mantencion/pautas/page.tsx:19-52`; `components/mantencion/jefatura/pautas/schedules-table.tsx:16-85` |  |
| F-PAU-02 | `/mantencion/pautas` | Estado | Aviso «N equipos activos están sin pauta» con enlace a `/mantencion/equipos?pauta=sin` (mismo alcance que la lista) | ídem | JM | `app/(app)/mantencion/pautas/page.tsx:26-48` |  |
| F-PAU-03 | Cabecera de Pautas | Acción | «Exportar Excel» (sólo con `mant:export` y `schedules:manage`) y «Nueva pauta» (Nombre, Se mide en, Intervalos, Partir de) | `mant:export` + `mant:schedules:manage` · `schedules:manage` | JM | `app/(app)/mantencion/pautas/page.tsx:35-39`; `app/(app)/mantencion/pautas/actions.ts:31-55,76-84`; `components/mantencion/jefatura/pautas/new-schedule-dialog.tsx:28-85` |  |
| F-PAU-04 | `/mantencion/pautas/[id]` | Vista | Editor de una pauta: nombre en línea, intervalos (agregar/quitar con «Deshacer»), matriz sistema × ítem × intervalo (celdas, ítems, sistemas), reglas por marca | `mant:schedules:manage` (cada `edit`) | JM | `app/(app)/mantencion/pautas/[id]/page.tsx:12-24`; `app/(app)/mantencion/pautas/[id]/actions.ts:35`; `components/mantencion/jefatura/pautas/schedule-editor.tsx:34-107` |  |
| F-PAU-05 | Editor | Acción | Borrador + «Publicar versión N+1»; barra fija «N cambios sin publicar» con «Ver cambios» y «Descartar cambios» (confirma) | ídem | JM | `components/mantencion/jefatura/pautas/schedule-editor.tsx:45-58,83-84,94`; `components/mantencion/jefatura/pautas/schedule-draft-bar.tsx:30-87` |  |
| F-PAU-06 | Editor | Acción | «Asignar equipos» (diálogo con búsqueda, faena, tipo, «Marcar/Desmarcar los filtrados», resumen «Se agrega / Cambia desde / Quedará sin pauta», confirma al cerrar con cambios) — **dos botones** que abren el mismo diálogo | `assignEquipmentChangesAction` → `schedules:manage` | JM | `components/mantencion/jefatura/pautas/schedule-editor.tsx:83`; `components/mantencion/jefatura/pautas/schedule-equipment-panel.tsx:17`; `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx:29-136`; `app/(app)/mantencion/pautas/[id]/actions.ts:107-118` | SIM-PAU-1, SIM-TRV-9 |
| F-PAU-07 | Editor | Dato | «Equipos con esta pauta»: conteo por faena y enlace a Equipos filtrado por la pauta | ídem | JM | `components/mantencion/jefatura/pautas/schedule-equipment-panel.tsx:8-35` | SIM-PAU-1 |
| F-PAU-08 | Editor | Acción | «Eliminar pauta» (confirma; dice cuántos equipos quedan sin pauta y que no se deshace) | `mant:schedules:manage` | JM | `components/mantencion/jefatura/pautas/schedule-editor.tsx:60-70,105,126-135`; `app/(app)/mantencion/pautas/actions.ts:57-74` |  |
| F-PAU-09 | Equipos (ficha, alta, edición) | Puerta | Asignar la pauta a UN equipo con un selector «Pauta de mantención» (sólo pautas en la unidad del equipo) | `mant:equipment:manage` | JM | `components/mantencion/jefatura/equipos/equipment-plan-fields.tsx:48-52`; `components/mantencion/jefatura/equipos/equipment-form.tsx:147-150` |  |
| F-PAU-10 | `/mantencion/equipos/incorporar` | Puerta | Elegir la pauta por fila y «aplicar a los marcados» al incorporar equipos de la flota | `mant:equipment:manage` | JM | `components/mantencion/jefatura/equipos/fleet-incorporation-panel.tsx:92-93,248-254,360` |  |
| F-PAU-11 | `/mantencion/equipos/importar` | Puerta | Columna de pauta en la plantilla de Excel (`1. Descarga la plantilla … pautas`) | `mant:equipment:manage` | JM | `components/mantencion/jefatura/equipos/equipment-import-panel.tsx:108` |  |

### App del mecánico, registro desde el PC e impresos

| ID | Superficie | Tipo | Función | Permiso en servidor | Roles | Fuente | Afectada por |
|---|---|---|---|---|---|---|---|
| F-APP-01 | `/m/mantencion` · `page.tsx` | Puerta | Entrega sólo quién es el usuario y la versión; sin `mant:app:use` redirige a `/m/mantencion/entrar` | A (`page.tsx:26`) | M·S·J | `app/(mecanico)/m/mantencion/page.tsx:23-37` |  |
| F-APP-02 | `/m/mantencion/entrar` · `page.tsx` | Puerta/Estado | Login propio. Tres estados: módulo apagado («La app no está disponible»), sesión sin permiso («Tu cuenta no tiene acceso a la app de mantención…»), con permiso → redirige | pública (A para pasar) | todos | `entrar/page.tsx:21-60` |  |
| F-APP-03 | `AppLogin` | Acción | Correo, contraseña, «Ver/Ocultar», «Entrar», «¿Olvidaste tu contraseña?» (→ `/recuperar`); recarga entera al entrar | pública | todos | `app-login.tsx:21-79` |  |
| F-APP-04 | `boot-screens` | Estado | «Preparando la app…» | LOC | M·S·J | `boot-screens.tsx:18` |  |
| F-APP-05 | `boot-screens` | Estado | «Necesitas señal para entrar» + «Reintentar» (primera vez en el teléfono) | LOC | M·S·J | `boot-screens.tsx:20`; `mant-app.tsx:204` |  |
| F-APP-06 | `boot-screens` | Estado | «Sin acceso a la app» | A | M·S·J | `boot-screens.tsx:26`; `mant-app.tsx:202` |  |
| F-APP-07 | `boot-screens` | Estado | «Acceso revocado» + «Entrar de nuevo» (sólo la cuenta activa revocada) | A | M·S·J | `boot-screens.tsx:30`; `mant-app.tsx:203,210` |  |
| F-APP-08 | `boot-screens` | Estado | «No pudimos abrir la app» + «Reintentar» (falla de arranque o de lectura de IndexedDB) | LOC | M·S·J | `boot-screens.tsx:37`; `mant-app.tsx:200,212` |  |
| F-APP-09 | `app/(mecanico)/error.tsx` | Estado | Límite de error: «No pudimos mostrar esta pantalla» + «Reintentar» + «Salir al inicio de la app»; dice «Lo ya guardado sigue en este teléfono» | LOC | M·S·J | `app/(mecanico)/error.tsx` |  |
| F-APP-10 | `PinSetup` + `PinPad` | Acción | Primer ingreso: define y repite un PIN de 4 dígitos (protege el cambio de cuenta); teclado grande y teclado físico | LOC | M·S·J | `pin-setup.tsx:14-52`; `pin-pad.tsx:14-66` |  |
| F-APP-11 | `InstallPrompt` | Estado/Acción | Invitación a instalar (tres modos: botón nativo «Instalar app», pasos iPhone, pasos Android manual) y «Ahora no» (calla 3 días). Sale en el login y en el inicio mientras no esté instalada | LOC | todos | `install-prompt.tsx:15-91`; `home-screen.tsx:161`; `entrar/page.tsx:62` |  |
| F-APP-12 | `HomeScreen` · cabecera | Dato | Marca «CHOME · Mantención» y saludo «{Buenos días/tardes/noches}, {Nombre}» | LOC | M·S·J | `home-screen.tsx:138,144` |  |
| F-APP-13 | `HomeScreen` | Acción | Botón de cuenta (avatar + chevron) → hoja «Cambiar de cuenta» | LOC | M·S·J | `home-screen.tsx:139-142` |  |
| F-APP-14 | `HomeScreen` | Dato/Acción | Línea de faena: una faena = texto «Faena X»; varias = botón «N faenas» que despliega la lista una por línea | LOC | M·S·J | `home-screen.tsx:145-154`; `home-model.ts:worksiteSummary` |  |
| F-APP-15 | `SignalLine` | Estado | Una línea con 6 estados: «Sin señal · n registros guardados… / puedes registrar igual», «Enviando los registros guardados…», «Con señal · la plataforma no responde, se reintenta sola», «n registros por enviar (llevan más de 24 h)», «Con señal» | LOC | M·S·J | `home-screen.tsx:51-73` |  |
| F-APP-16 | `HomeScreen` | Estado | «Instala la app para que tus registros no se borren.» cuando el navegador no dio almacenamiento persistente | LOC | M·S·J | `home-screen.tsx:157` |  |
| F-APP-17 | `HomeScreen` | Estado | Banner «Revisa la hora del teléfono» (reloj adelantado) | LOC | M·S·J | `home-screen.tsx:162`; `freshness.ts:112` |  |
| F-APP-18 | `HomeScreen` | Estado/Acción | Banner «Tu sesión venció» + «Entrar de nuevo» (registros esperando credencial) | A | M·S·J | `home-screen.tsx:163-168` |  |
| F-APP-19 | `RejectedSection` | Dato/Acción | «Por corregir»: por registro rechazado, equipo · tipo, motivo del servidor, «Está guardado en el teléfono», «Corregir y reenviar» (abre borrador con las fotos) y «Descartar» (con confirmación) | A | M·S·J | `home-lists.tsx:114-138`; `home-screen.tsx:242-252`; `mant-app.tsx:164-173` |  |
| F-APP-20 | `RejectedNotesSection` | Dato/Acción | «Rechazados»: taller, respuesta, OT o pedido que la plataforma no aceptó + «Entendido» | A | M·S·J | `home-lists.tsx:141-154` |  |
| F-APP-21 | `ObservationBanner` | Dato/Acción | «n registros observados» + «Ver y responder» | A | M·S·J | `home-lists.tsx:156-166` |  |
| F-APP-22 | `DraftBanners` | Dato/Acción | Un banner por borrador (uno por tipo): «Preventiva/Correctiva sin terminar · equipo», «Seguir», «Descartar» (con confirmación) | LOC | M·S·J | `home-lists.tsx:168-193`; `home-screen.tsx:230-241` |  |
| F-APP-23 | `HomeScreen` | Estado | «Todavía no bajamos los equipos» (con/sin señal) | LOC | M·S·J | `home-screen.tsx:173-178` |  |
| F-APP-24 | `HomeScreen` · «Nuevo registro» | Acción | «Mantención preventiva» y «Mantención correctiva» (botones grandes) → paso Equipo | A | M·S·J | `home-screen.tsx:181-185` |  |
| F-APP-25 | `HomeScreen` | Acción | «Historial de un equipo» → buscador de equipo → historial | A | M·S·J | `home-screen.tsx:187-189` |  |
| F-APP-26 | `PartsHomeSection` | Acción | Sección «Repuestos»: «Pedir repuestos» (si `canRequestParts`) y «Mis notas (n en curso)» (si hay notas). Sin ninguna no ocupa lugar | N / NV | M·S·J | `parts-home.tsx:15-40` |  |
| F-APP-27 | `DueSection` | Dato/Acción | «Le toca mantención»: hasta 5 equipos vencidos/próximos de sus faenas, con «Vencida/Próxima» y texto de cuánto falta; un toque inicia la preventiva con el equipo ya elegido | A | M·S·J | `home-lists.tsx:13-31`; `fleet-view.ts:161` (límite 5) | SIM-APP-2 |
| F-APP-28 | `OtSection` | Dato/Acción | «Órdenes de trabajo»: tarjetas de las OT asignadas (equipo, folio · tipo, entrega estimada, «Equipo de otra faena», «Devuelta: motivo», «Un cambio no se pudo enviar», etiqueta de estado con tono, «Por enviar») + plegable «Cerradas recientes (n)». Vacío: «No tienes órdenes de trabajo abiertas.» | O | M·S·J | `ot-lists.tsx:11-65` | SIM-APP-2 |
| F-APP-29 | `WorkshopSection` | Dato/Acción | «Equipo(s) en taller»: días en taller, folio de OT, «Toca actualizar.» (si pasaron >2 días); botón «Abrir la OT» (taller por OT) o «Actualizar estado» (taller por correctiva) | A | M·S·J | `home-lists.tsx:33-66`; `status.ts:106` | SIM-APP-11, SIM-APP-2 |
| F-APP-30 | `RecentSection` | Dato/Acción | «Mis últimos registros»: 5 filas (equipo, título, cuándo, folio o «Folio pendiente») con pastilla Enviado / Enviando… / Por enviar / Reintentando / Falta entrar / Rechazado / Anulado; la fila abre el detalle si el registro está en el historial bajado. Vacío: «Aún no tienes registros.» | A | M·S·J | `home-lists.tsx:68-112`; `home-model.ts:buildRecent` (límite 5) | SIM-APP-4 |
| F-APP-31 | `HomeScreen` | Dato/Acción | Pie «Equipos al {fecha hora} · Actualizar»; el toque refresca el catálogo y dice el resultado (6 frases) | A | M·S·J | `home-screen.tsx:199-213`; `home-model.ts:refreshOutcomeMessage` |  |
| F-APP-32 | `startFlow` | Acción | **Puerta única de todo registro** (inicio, OT, «corregir y reenviar», `?corregir=`, pantalla de éxito). Con un borrador del mismo tipo y contenido pregunta «Ya tienes una {tipo} sin terminar» → «Empezar de cero» / «Seguir con esa» | A | M·S·J | `mant-app.tsx:122-136,253-267` |  |
| F-APP-33 | `?corregir=` | Puerta | Enlace desde jefatura tras anular un registro: abre un registro nuevo que lo corrige (tipo, equipo y OT del enlace o del catálogo); sin tipo conocido pregunta «¿Qué vas a corregir?» (Preventiva / Correctiva / Cancelar) | A | M·S·J | `mant-app.tsx:136-149,269-282`; `use-correction-link.ts:34-50` |  |
| F-APP-34 | `FlowScreen` · cabecera | Dato/Acción | Flecha atrás, título «Nueva preventiva/correctiva», «Salir», barra de N segmentos, «Paso n de N · {título}», pastilla «Sin señal · se guarda en el teléfono» | LOC | M·S·J | `flow-screen.tsx:221-235`; `flow-text.ts:14-21` | SIM-APP-8 |
| F-APP-35 | `FlowScreen` | Acción | Autoguardado del borrador a los 400 ms y al ocultar la app; un borrador por cuenta y tipo | LOC | M·S·J | `flow-screen.tsx:59-70`; `drafts.ts:163-180` |  |
| F-APP-36 | `SaveOrDiscardDialog` | Acción | «¿Salir del registro?»: «Guardar y salir» / «Seguir registrando» / «Descartar registro». Sin equipo ni fotos sale sin preguntar | LOC | M·S·J | `flow-screen.tsx:119-123,253-267`; `dialog.tsx:291` |  |
| F-APP-37 | `FlowScreen` · pie | Acción/Dato | Botón principal con rótulo por paso: «Continuar con {código}», «Ver pauta», «Continuar», «Continuar a fotos», «Revisar registro», «Firmar y guardar», «Volver a revisar», «Elegir otro equipo»/«Volver al inicio». Nota del pie: pauta («Faltan n ítems. Todos son obligatorios.» / «Falta el motivo…» / «Pauta completa.») y revisar («Firmas como {cuenta}. Después de guardar no se puede editar.»). «Continuar» siempre habilitado: valida al tocar y desplaza al primer error | LOC | M·S·J | `flow-screen.tsx:193-218,247-252` | SIM-APP-5 |
| F-APP-38 | `StepEquipo` + `EquipmentPicker` | Vista/Filtro | Paso 1: título «¿Qué equipo vas a mantener?», buscador «Patente o código», chips «Mi faena/Mis N faenas/Todas las faenas», conteo «N equipos · solo del inventario», lista de hasta 40 (vencidos y próximos primero), «Hay más equipos: escribe…», 3 textos de vacío, error «Elige un equipo.» | A | M·S·J | `step-equipo.tsx:20-48`; `equipment-picker.tsx:19-81` | SIM-APP-5 |
| F-APP-39 | `StepEquipo` | Acción | «¿Cambiar de equipo?» («Cambiar y descartar» / «Dejar el equipo») cuando ya hay fotos (llevan el sello del equipo anterior) | LOC | M·S·J | `step-equipo.tsx:25-37,50-65` | SIM-APP-5 |
| F-APP-40 | `StepLectura` | Dato/Acción | Paso 2: resumen del equipo (código · patente, marca modelo · tipo · faena) con «Cambiar» (no si viene de una OT) | LOC | M·S·J | `step-lectura.tsx:16-26,59` |  |
| F-APP-41 | `StepLectura` | Campo | «Odómetro/Horómetro actual» con unidad, teclado decimal y separadores; ayuda «Última lectura registrada: X · fecha»; errores «Lectura inválida…», rango, etc. | A | M·S·J | `step-lectura.tsx:60-73` |  |
| F-APP-42 | `StepLectura` | Estado/Acción | Aviso de salto de lectura: «Sí, está bien» / «Corregir la lectura» (avanza en el mismo gesto) | A | M·S·J | `step-lectura.tsx:75-83` |  |
| F-APP-43 | `StepLectura` | Estado/Acción | Aviso «Ya hay una preventiva parecida de este equipo» con folio, «Ver ese registro» (hoja de detalle dentro de la app), «Registrar otra igual» / «Revisar los datos» | A | M·S·J | `step-lectura.tsx:87-101,109` |  |
| F-APP-44 | `StepLectura` | Campo | «Fecha del trabajo» (date, tope hoy, por omisión hoy) | A | M·S·J | `step-lectura.tsx:103-108` |  |
| F-APP-45 | `PautaBox` | Dato/Acción | Recuadro «Intervalo que toca · {pauta}» (sólo preventiva): intervalo grande, «n ítems», frase «Lectura X → toca la de Y (última preventiva: …)», «Ver historial» (hoja), «Elegir otro intervalo» (chips con «sugerida»; motivo obligatorio «¿Por qué usas otro intervalo?»; «Usar la sugerida»). Estados: sin pauta, sin lectura aún | A | M·S·J | `pauta-box.tsx:15-81` |  |
| F-APP-46 | `StepPauta` + `PautaStatus` | Dato/Acción | Paso 3P: barra pegada «{código} · {intervalo} — n de N» con barra; acordeón por sistema (✓, nombre, marcados/total); «Todo realizado en {sistema} (n)» o «Marcar los n que faltan como realizados» + «Después corrige solo lo que no se hizo o no aplica.»; por ítem nombre, «Confirmar con pauta del fabricante» y 3 botones Realizado / No realizado / No aplica; con «No realizado»: «¿Por qué no se realizó?» + 4 atajos (Falta repuesto, Sin herramienta, Requiere taller, Equipo en operación); «Listo · seguir con {sistema}» / «Listo · cerrar {sistema}» | A | M·S·J | `step-pauta.tsx:17-122` | SIM-APP-1 |
| F-APP-47 | `StepTrabajo` | Campo | Paso 3C «Trabajo» (una pantalla): `JobsField`, «¿Quién hizo el trabajo?» (Yo / Otro mecánico + select / Taller externo + select), «Cambio de aceite · puedes marcar varios» (chips + «No se cambió aceite»), «Trabajo realizado» (≥5 letras), OT (chip del folio + texto, o «Nº de OT en papel · si tiene»), `DriversField`, «¿El equipo sigue en taller?» (sólo sin OT) | A | M·S·J | `step-trabajo.tsx:17-132` | SIM-APP-7 |
| F-APP-48 | `JobsField` | Campo/Acción | «Trabajos realizados · uno por tipo»: chips «+ {tipo}» (un tipo no se repite), tarjeta por trabajo con «Quitar» (+ «Deshacer»), Horas ±0,5 (0,5–72), repuestos (línea libre cantidad + descripción, o línea de bodega con stepper y «De la bodega · reservado para la OT»), «+ Agregar repuesto», «No se usaron repuestos», chips «Disponibles para esta OT (n disp.)», «Total: N h», aviso >12 h, vacío «No hay tipos de trabajo. Avisa a tu jefatura.» | A | M·S·J | `trabajo-jobs.tsx:26-217` | SIM-TRV-1 |
| F-APP-49 | `DriversField` | Campo | «Conductores de las últimas 24 h · todos los que lo usaron»: búsqueda por apellido, hasta 6 resultados («Hay más: escribe más letras»), chips con × de los elegidos; avisa los que jefatura desactivó | A | M·S·J | `trabajo-parts.tsx:23-64` |  |
| F-APP-50 | `StepTrabajo` | Campo | «¿El equipo sigue en taller?» Sí, sigue / No, ya salió; con «Sí»: «Entró a taller el» (hoy) + «¿Por qué sigue en taller?» (≥5 letras) + «Si pasa más de 1 día, la app te pedirá actualizar el estado cada 2 días.» | A | M·S·J | `step-trabajo.tsx:111-129` | SIM-APP-11 |
| F-APP-51 | `StepFotos` (P) | Campo | Paso «Fotos» preventiva: «Las 2 fotos son obligatorias…»; `PhotoSlot` 1 «Filtros usados» y 2 «Sticker de mantención realizada» (Falta / Lista / Quitando…, «Tomar foto», «Repetir foto», «Quitar» con «Deshacer» 5 s); «Notas · obligatorias» (≥3 letras) con atajo «Sin novedad» | A | M·S·J | `step-fotos.tsx:36-60`; `photo-slot.tsx:61-117,20` | SIM-APP-10 |
| F-APP-52 | `StepFotos` (C) | Campo | Paso «Fotos» correctiva: «Saca de 1 a 3 fotos…»; miniaturas con × (quitan al instante) y «Agregar foto» hasta 3 | A | M·S·J | `step-fotos.tsx:21-30`; `photo-slot.tsx:119-159` |  |
| F-APP-53 | `capturePhoto` | Acción | Cámara trasera → EXIF → canvas 1.600 px → sello (fecha, hora, código, patente) en los píxeles → JPEG 0,7 → sha256 → IndexedDB; error si no hay espacio | LOC | M·S·J | `photo-capture.ts:1-30`; `use-photo.ts:36-62` |  |
| F-APP-54 | `StepRevisar` (P) | Dato | «Revisar y firmar» preventiva: resumen del equipo; dl Tipo, [Orden de trabajo], Intervalo, Lectura, Fecha, Fotos «n de 2», Notas (5 «Cambiar»); tarjeta «Resultado de la pauta · N ítems» (barra apilada, Realizados / No realizados / No aplica, lista «No realizados: …») + «Revisar ítems» | LOC | M·S·J | `step-revisar.tsx:39-74` | SIM-APP-6 |
| F-APP-55 | `StepRevisar` (C) | Dato | «Revisar y firmar» correctiva: Lectura, Fecha, Hecho por, Aceite, Detalle, Trabajos (una línea por trabajo + «Total: N h»), [Orden de trabajo \| En taller], Conductores, Fotos (9 «Cambiar» en la versión sin OT) | LOC | M·S·J | `step-revisar.tsx:77-106` | SIM-APP-6 |
| F-APP-56 | `FlowScreen.sign` | Acción | «Firmar y guardar»: `validateAll` → `buildRecord` (mismo esquema del servidor) → comprueba que las fotos existan → `commitRecord` a la cola → envío → pantalla «Registro guardado». Errores: «Falta completar algo antes de firmar.», foto faltante (vuelve a «Fotos»), almacenamiento lleno | A (al enviarse) | M·S·J | `flow-screen.tsx:148-191`; `flow-record.ts:50-143` | SIM-TRV-1 |
| F-APP-57 | `DoneScreen` | Estado/Acción | «Registro guardado»: círculo (enviado / pendiente / rechazado), folio · equipo, frase de estado (6 variantes), «Quedó enlazado a {OT}…», advertencias del servidor, «Volver al inicio», «Registrar {la otra} en {equipo}» (sin OT) | A | M·S·J | `done-screen.tsx:12-62` |  |
| F-APP-58 | `FlowScreen` | Estado | Equipo que ya no está en el teléfono: el cuerpo lo explica y el pie ofrece «Elegir otro equipo» / «Volver al inicio» | LOC | M·S·J | `flow-screen.tsx:209-212,238-240` |  |
| F-APP-59 | `OtSheet` (principal) | Vista | Hoja de una OT: equipo, estado + asignado + «hay cambios por enviar», «Historial del equipo», «Equipo de otra faena…», banner «Devuelta: motivo», rechazos con «Entendido»; dl Tipo, Solicitó, Reparación, Observaciones, Taller, Encargado, Operador, Ingreso, Odómetro/Horómetro, Entrega estimada, Salida de taller; tarjetas «Ítems pedidos · n sin marcar» (Sí/No/Sin marcar) y «Trabajo registrado»; `OtPartsSection` | O | M·S·J | `ot-sheet.tsx:139-253` | SIM-APP-3 |
| F-APP-60 | `OtSheet` | Acción | «Registrar ingreso a taller» (sólo OT asignada) → formulario | O | M·S·J | `ot-sheet.tsx:239` | SIM-APP-3 |
| F-APP-61 | `OtEntryForm` | Campo | Ingreso: «Taller» Interno/Externo (+ select de talleres), «Encargado del taller · si lo sabes», «Operador · quien trae el equipo» (select de todos los conductores + «Otro»), «Fecha y hora de ingreso» (ahora), «Odómetro/Horómetro al ingresar» (+ última lectura), «Entrega estimada»; «Registrar ingreso» / «Volver» | O | M·S·J | `ot-entry-form.tsx:24-148` | SIM-APP-7 |
| F-APP-62 | `OtSheet` | Acción | OT «en taller»: «Registrar correctiva», «Registrar preventiva» (inician el registro con el equipo fijo y la OT enlazada), «Marcar ítems Sí / No (n)», «Cambiar entrega estimada», «Registrar salida de taller» | O | M·S·J | `ot-sheet.tsx:240-249`; `mant-app.tsx` (`registerFromOt` en `home-screen.tsx:120-123`) | SIM-APP-3 |
| F-APP-63 | `OtItemsEditor` | Campo | Sí/No por ítem pedido, motivo si «No» (opcional), agregar ítems del taller por lista (máx. 12), «Guardar marcas» / «Volver»; error «No cambiaste nada…» | O | M·S·J | `ot-items.tsx:19-108` |  |
| F-APP-64 | `EstimateForm` | Campo | «Cambiar entrega estimada»: nueva fecha (≥ ingreso, ≠ actual) + «Motivo del cambio» obligatorio; «Guardar fecha» / «Volver» | O | M·S·J | `ot-sheet.tsx:48-84` |  |
| F-APP-65 | `FinishForm` | Campo/Estado | «Registrar salida de taller»: banner «Antes de registrar la salida» con hasta 3 bloqueos (falta ingreso, ítems sin marcar, falta un registro enlazado) o «Todo listo…»; fecha y hora de salida; nota opcional; «Registrar salida y avisar» / «Volver» | O | M·S·J | `ot-sheet.tsx:87-130`; `ot-model.ts:finishBlockers` | SIM-APP-3 |
| F-APP-66 | `OtPartsSection` | Dato/Acción | «Repuestos» de la OT: líneas con ícono de etapa y estado (Por enviar, Pedido, En compra, Llegó…, Usado…, Rechazado…), N.º de nota; «Pedir repuestos» (OT asignada o en taller y asignada a mí); banner «Pedido guardado…» | O + N | M·S·J | `ot-parts-section.tsx:12-72`; `ot-model.ts:229-248` | SIM-APP-4 |
| F-APP-67 | `useOtOp` | Acción | Toda operación de OT se valida con `workOrderOpSchema` y se encola con id propio; toast «… Enviando a la plataforma…» o «… Guardado en el teléfono.» | O | M·S·J | `use-ot-op.ts:20-49` |  |
| F-APP-68 | `WorkshopSheet` | Campo | Hoja «Estado del equipo» (correctiva sin OT): «En taller desde {fecha} (n días)», «Sigue en taller» (motivo ≥3) / «Ya salió» (fecha ≥ ingreso, ≤ hoy), «Guardar estado» / «Cancelar» | A (`taller/route.ts`) | M·S·J | `workshop-sheet.tsx:24-100` | SIM-APP-11 |
| F-APP-69 | `PartsNoteSheet` + `PartsNoteForm` | Campo | «Pedir repuestos»: destino («Para {equipo} · {OT}» / «Para la faena X · sin orden de trabajo» / select «Faena» si hay varias), líneas, «+ Otro repuesto» (máx. 20), switch «El equipo está detenido esperando esto» (con OT) o «Es urgente» (sin OT) + «Se avisará como urgente.», «Comentario/Observación · opcional», «Enviar pedido», «Cancelar» | N | M·S·J | `parts-note-sheet.tsx:25-155` |  |
| F-APP-70 | `LineCard` | Campo | Línea de pedido: «Cantidad» (stepper, entero o ½ según unidad), «¿Qué repuesto necesitas?» (combobox del catálogo del teléfono + estado en texto), «+ N° de parte (opcional)», «Cargo a · opcional» (sólo sin OT: centros de costo y equipos de la faena) | N | M·S·J | `parts-note-form.tsx:75-158`; `spare-part-field.tsx` | SIM-APP-7, SIM-TRV-1 |
| F-APP-71 | `MyNotesSheet` | Vista | «Mis notas»: tarjeta por nota (código, equipo·OT o «Sin OT · faena», cuándo, estado con tono + «Urgente», detalle, «Motivo…», «Llegó n de N repuestos», «Tu observación», líneas con ícono y estado), «Entendido» en la no enviada; plegable «Cerradas, rechazadas y anuladas (n)». Vacíos: 2 textos | NV | M·S·J | `my-notes-sheet.tsx:20-109`; `parts-notes-model.ts` | SIM-APP-4 |
| F-APP-72 | `ObservationSheet` | Campo | «Registros observados»: por observación folio · equipo, quién y cuándo, texto, «Tu respuesta», «Enviar respuesta»; cierra al responder la última | A (`observaciones/route.ts`; sólo quien registró o ejecutó) | M·S·J | `observation-sheet.tsx:13-74` |  |
| F-APP-73 | `HistorySearchSheet` | Vista | «Historial de un equipo»: el mismo `EquipmentPicker` (buscador, chips de faena, lista) y «Cerrar» | A | M·S·J | `history-search-sheet.tsx:8-17` | SIM-APP-9 |
| F-APP-74 | `EquipmentHistorySheet` | Vista | Historial del equipo: cabecera (código · patente, marca modelo · tipo, faena, «Última lectura», estado y cuánto falta), «Última mantención / Últimas N mantenciones» (máx. 10), fila (fecha · tipo, folio · lectura, resumen 2 líneas, ejecutor), toque → detalle dentro de la hoja con «Volver al historial» y «Cerrar»; pie «Historial actualizado el…» y «Sin señal: puede faltar lo más reciente.» | A (`sync/historial`, lectura abierta) | M·S·J | `equipment-history-sheet.tsx:41-118`; `contracts/history.ts:13` | SIM-APP-9 |
| F-APP-75 | `RecordDetailBody/Sheet` | Vista | Detalle de un registro del historial: dl (Trabajo, Equipo, Folio, Fecha, Lectura, Faena, Ejecutó, Orden de trabajo); P: «Resultado de la pauta» (n ítems realizados + lo que no se hizo por sistema con motivo); C: «Qué se hizo» + horas, «Trabajos» con repuestos, «Taller»; «Notas»; «Fotos del registro» (se bajan a demanda, con caché); «Cerrar» | A | M·S·J | `record-detail-sheet.tsx:28-159` | SIM-APP-9 |
| F-APP-76 | `useFleetHistory`/`useHistoryPhoto` | Estado | Historial en IndexedDB con ETag; estados «Bajando el historial…», «No pudimos bajar el historial…», «Todavía no bajamos el historial y no hay señal…», «Este equipo no tiene mantenciones…»; foto: Cargando / «La foto se carga cuando haya señal.» / error | A | M·S·J | `use-history.ts:29-84`; `history-sync.ts:20-21,118` (caché 80 fotos / 40 MB) |  |
| F-APP-77 | `AccountSheet` | Acción | «Cambiar de cuenta»: lista de las otras cuentas del teléfono (con «n registros por enviar»), «Entrar con otra cuenta», «Cancelar»; vacío «Todavía no entró nadie más…» | LOC | M·S·J | `account-sheet.tsx:24-119` |  |
| F-APP-78 | `AccountSheet` · PIN | Acción | «PIN de {nombre}»: teclado, intentos restantes, bloqueo con cuenta regresiva y teclado apagado, «Elegir otra cuenta», «Olvidé mi PIN» (requiere señal) | LOC | M·S·J | `account-sheet.tsx:52-89` |  |
| F-APP-79 | `ConfirmDialog` | Acción | «Tienes registros por enviar» antes de «Entrar con otra cuenta» u «Olvidé mi PIN» | LOC | M·S·J | `mant-app.tsx:151-162,242-251` |  |
| F-APP-80 | cola de envío | Estado | Tipos record / workshop / reply / ot / parts_note; estados pending / sending / sent / rejected / needs_login; reintento `min(5 s × 2ⁿ, 15 min)`; «sent» se conserva 48 h; «más de 24 h» pendiente se avisa | A | M·S·J | `queue.ts:16-18,273`; `sync-engine.ts` |  |
| F-APP-81 | `useMantRuntime` | Estado | Catálogo e historial se refrescan al abrir, al volver la señal, al volver a la pestaña y cada 10 min; service worker, almacenamiento persistente, Background Sync, aviso de estado de la cola a TI (heartbeat) | A | M·S·J | `use-mant-runtime.ts:15-138` |  |
| F-APP-82 | `Sheet` | Acción | Hoja inferior con título + «Cerrar» arriba, guarda «¿Descartar lo que escribiste?» si hay cambios, alto estable opcional | LOC | M·S·J | `dialog.tsx:364-430` |  |
| F-APP-83 | `ConfirmDialog`/`ChoiceDialog` | Acción | Diálogos de 2 salidas, de elegir entre 2, y de guardar/seguir/descartar; foco inicial en lo no destructivo | LOC | M·S·J | `dialog.tsx:209,247,291` |  |
| F-RPC-01 | `/mantencion/ot/[id]` · `ot-actions.tsx` | Puerta | «Registrar trabajo» (acción de la etapa, o menú «Registrar otra correctiva/preventiva») abre la hoja; sólo con `canRegisterRecord` | PC | J, S (asignado) | `ot-actions.tsx:156,189-202,261,341-351`; `ot/[id]/page.tsx:87-92` |  |
| F-RPC-02 | `OtRecordSheet` | Vista | Hoja ancha («Registrar correctiva/preventiva · {folio}»), «Paso n de 4 · {título}»; equipo fijo; sin paso «Equipo»; se monta nueva en cada apertura (id nuevo) | PC | J, S | `ot-record-sheet.tsx:79-232` |  |
| F-RPC-03 | `OtRecordSheet` | Acción | Cierre: con algo escrito pide «¿Descartar el registro?» (no hay borrador guardado) | LOC | J, S | `ot-record-sheet.tsx:51-55,133-137,220-229` |  |
| F-RPC-04 | `RecordStepLectura` | Campo | «Odómetro/Horómetro actual (km/h)» obligatorio, ayuda de la última lectura, `AskCallout` de salto y de preventiva repetida (con enlace «Ver ese registro» a `/mantencion/registros/{id}` en pestaña nueva), «Fecha del trabajo» (DatePicker, tope hoy) | PC | J, S | `record-step-lectura.tsx:125-191` |  |
| F-RPC-05 | `PautaPanel` | Dato/Acción | «Intervalo que toca» como en la app, sin «Ver historial»; «Elegir otro intervalo» / motivo / «Usar la sugerida» | PC | J, S | `record-step-lectura.tsx:51-123` |  |
| F-RPC-06 | `RecordStepPauta` | Campo | Pauta de la preventiva: todos los sistemas abiertos a la vez, «Todo realizado en…», 3 botones por ítem, motivo si «No realizado» (sin atajos) | PC | J, S | `record-step-trabajo.tsx:248-305` |  |
| F-RPC-07 | `RecordStepTrabajo` | Campo | Trabajo de la correctiva: trabajos con horas y repuestos (chips «Disponibles para esta OT»), «¿Quién hizo el trabajo?», aceite, «Trabajo realizado», conductores (Combobox), y la frase «Este trabajo queda enlazado a {folio}…» (nunca pregunta por taller ni N.º de OT en papel) | PC | J, S | `record-step-trabajo.tsx:133-246` | SIM-TRV-1 |
| F-RPC-08 | `RecordStepFotos` | Campo | Fotos: sólo JPG o PNG (`MANT_WEB_PHOTO_TYPES`); correctiva 1–3, preventiva 2 con nombre + «Notas» obligatorias y atajo «Sin novedad»; se achican y sellan en el navegador | PC | J, S | `record-step-fotos-revisar.tsx:52-139`; `ot-record-sheet.tsx:98-123` | SIM-APP-10 |
| F-RPC-09 | `RecordStepRevisar` | Dato | Resumen con «Cambiar» por fila (P: 6; C: 9) y «Firmas como {nombre}. Después de guardar no se puede editar.» | PC | J, S | `record-step-fotos-revisar.tsx:162-222` | SIM-APP-6 |
| F-RPC-10 | `OtRecordSheet` · pie | Acción | «Volver» (desde el 2.º paso), «Continuar»/«Continuar a fotos»/«Revisar registro», «Firmar y guardar» (con `loading`) | PC | J, S | `ot-record-sheet.tsx:207-217`; `NEXT_LABEL` `:43` | SIM-TRV-1 |
| F-RPC-11 | `OtRecordSheet.sign` | Acción | `validateAll(draft, steps.slice(1))` → `buildRecord` → `FormData` (registro JSON + fotos + metadatos) → `registerWorkOrderRecordAction` → `createRecord` (la misma regla de la app). Éxito: toast «Registro guardado y enlazado a {folio}», avisos del servidor como toasts, cierra y refresca. Rechazo: vuelve al paso del campo con el mensaje al pie | PC | J, S | `ot-record-sheet.tsx:149-184`; `flow-record.ts:147` |  |
| F-PRN-01 | `/mantencion/ot/[id]/print` | Puerta | Hoja de la OT; fuera de alcance → 404. Se llega por «Descargar PDF» de la ficha de la OT (`/api/mantencion/ot/[id]/pdf`) | `mant:ot:view_worksite` o `view_all` (`print/page.tsx:23`; `api/.../ot/[id]/pdf/route.ts:28`) | J, S (su faena), AC (su faena), JC; **M no** | `ot/[id]/print/page.tsx:20-38`; `ot-actions.tsx:229-231` |  |
| F-PRN-02 | `OtDocument` | Dato | Cabecera: logo, «Orden de trabajo reparación / mantención», «Faena {nombre}», recuadro «Nº {folio}» | ídem | ídem | `ot-document.tsx:30-38` |  |
| F-PRN-03 | `Outcome` | Dato | «Resultado»: estado (tono ok/bad/open), «Conforme. Recepción en faena de…» o siguiente paso, «Devuelta n veces. Último motivo…», plazo («Salió de taller con n días de atraso…» / «Sigue en taller: la entrega estimada venció…») | ídem | ídem | `ot-document.tsx:183-264` |  |
| F-PRN-04 | `OtDocument` | Dato | Recuadro «ANULADA» con motivo, quién y cuándo | ídem | ídem | `ot-document.tsx:44-50` |  |
| F-PRN-05 | `OtDocument` | Dato | Casillas Reparación / Mantención y rejilla de 12 datos: Equipo, Fecha de la orden, Solicitante, Tipo de equipo, Mecánico, [Creada por], Tipo de acción, Especialidades, Faena de imputación, [Faena de ejecución], Horas hombre, Días en taller | ídem | ídem | `ot-document.tsx:52-70` |  |
| F-PRN-06 | `OtDocument` | Dato | «Reparación» (texto), «Trabajos anexos (reparación)» y «Registro de mantenciones solicitadas o asignadas en taller» (tabla N°/Trabajo/Sí-No con nota; «No se pidieron.» si vacía), «Trabajo realizado», «Observaciones» (siempre, con «—») | ídem | ídem | `ot-document.tsx:74-95,153-181` |  |
| F-PRN-07 | `LinkedWork` | Dato | «Trabajos registrados»: tabla Folio, Fecha, Mecánico, Trabajo, Horas, Repuestos (anulados marcados); vacío «Todavía no hay trabajos firmados…» | ídem | ídem | `ot-document.tsx:97,227-250` |  |
| F-PRN-08 | `OtDocument` | Dato | Cuatro recuadros del talonario: «Ingreso a taller» (8 celdas), «Salida de taller» (2), «Recepción del equipo» (3), «Conformidad en faena (Recepción en faena)» (3); sin dato = «—» | ídem | ídem | `ot-document.tsx:99-137`; `ot-labels.ts:14-21` |  |
| F-PRN-09 | `OtDocument` | Dato | Pie «Documento generado el {fecha hora} desde la orden {folio}; refleja su estado a esa hora.» | ídem | ídem | `ot-document.tsx:139` |  |
| F-PRN-10 | `/mantencion/registros/[id]/print` | Puerta | Hoja del registro firmado; se llega por «Descargar PDF» de Registros (`/api/mantencion/registros/[id]/pdf`) | `mant:export` + alcance (`print/page.tsx:22`; `api/.../registros/[id]/pdf/route.ts:22`) | S, J, JC, AC; **M no** | `registros/[id]/print/page.tsx:19-36`; `record-actions.tsx:126` |  |
| F-PRN-11 | `RecordDocument` | Dato | Cabecera: «Registro de mantención preventiva/correctiva», sub-línea «{código} · {patente} · Faena», recuadro folio + tipo/intervalo; «ANULADO» con motivo | ídem | ídem | `record-document.tsx:24-44` | SIM-IMP-1 |
| F-PRN-12 | `RecordDocument` | Dato | «Equipo» (Código, Patente, Tipo, Marca y modelo, Año, Faena) y «Datos del registro» (Fecha, Lectura, Lectura anterior, Hecho por, Registrado por, [Autoría], Firmado el, Recibido en la plataforma + «Sin señal desde», Pauta usada, [Elegida a mano]) + etiquetas de alerta | ídem | ídem | `record-document.tsx:45-104` | SIM-IMP-1 |
| F-PRN-13 | `Preventive` | Dato | «Resultado de la pauta»: totales realizados / no realizados / no aplica y tabla Ítem / Resultado / Motivo por sistema (con «Confirmar con pauta del fabricante»); «Notas del mecánico» | ídem | ídem | `record-document.tsx:172-220` |  |
| F-PRN-14 | `Corrective` | Dato | «Trabajo realizado» (aceite, OT, descripción), «Trabajos y repuestos» (con total), «Taller» (entró, estado, días, motivo, novedades), «Conductores de las últimas 24 h» | ídem | ídem | `record-document.tsx:221-278` |  |
| F-PRN-15 | `RecordDocument` | Dato | «Fotos de respaldo» (miniatura + tipo + sello), «Observaciones de la revisión» (con respuesta), «Firmas» (Mecánico: nombre, firmado con su cuenta, recibido; «Firma jefatura» en blanco), pie | ídem | ídem | `record-document.tsx:106-158` | SIM-IMP-1 |
| F-PRN-16 | `/mantencion/informe` | Puerta | Informe del Panel (faena, equipo y período por query: `desde`, `hasta`, `faena`, `equipo`); se llega por «Exportar PDF» del Panel (`/mantencion/informe/pdf`); cada descarga queda en la bitácora | `mant:records:view_worksite` o `view_all` **y** `mant:export` (`informe/page.tsx:21-25`; `pdf/route.ts:32-36`) | S, J, JC, AC; **M no** | `informe/page.tsx:18-33`; `pdf/route.ts:30-80`; `panel-export.tsx:30-45` |  |
| F-PRN-17 | `InformeDocument` | Dato | Portada (Faena, Período, Fecha de emisión, [Equipo]), «No se pudieron calcular: …» y por bloque «no disponible… no se imprime un cero» | ídem | ídem | `informe-document.tsx:44-70,40-42` |  |
| F-PRN-18 | `InformeDocument` | Dato | «Trabajos de mantención»: «Fuente: …» + 4 cifras (Trabajos del período, Correctivas %, Días en taller, Horas hombre) con su «aside»; «Trabajos por tipo y mes» (tabla); «Por faena»; «Equipos con más correctivas» (≥2, 15 filas) | ídem | ídem | `informe-document.tsx:72-151` | SIM-IMP-2 |
| F-PRN-19 | `InformeDocument` | Dato | «Pautas y disponibilidad»: estado de las pautas (tabla), aviso «sin información de preventiva», «Preventivas declaradas», % al día, «Días-equipo fuera de servicio» | ídem | ídem | `informe-document.tsx:153-202` |  |
| F-PRN-20 | `InformeDocument` | Dato | «Pautas y hallazgos de formularios»: promedio de checklist, hallazgos «mal estado» sin trabajo + tabla por equipo | ídem | ídem | `informe-document.tsx:204-239` |  |
| F-PRN-21 | `InformeDocument` | Dato | «Órdenes de trabajo» (sólo con `ot:view_*`): cerradas, MTTR, tabla de abiertas por estado; nota final de fuentes | ídem | ídem | `informe-document.tsx:240-264` | SIM-IMP-2 |
| F-PRN-22 | hojas de estilo | Dato | Tres hojas A4 propias (`@page` 12/12/20 mm; hex porque el PDF no hereda tokens) | — | — | `ot-print-styles.ts` (74 l.), `record-print-styles.ts` (71 l.), `informe-print-styles.ts` (37 l.) | SIM-IMP-3 |
