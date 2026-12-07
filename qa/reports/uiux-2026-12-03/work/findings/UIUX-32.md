# UIUX-32 — TB6: tarjetas móviles con 4–8 datos y botones «Ver»/«Ver ficha» en vez de identidad + señal + dos datos (Adquisiciones, Flota, Mantención)

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2415-2464._

---

#### UIUX-32 — TB6: tarjetas móviles con 4–8 datos y botones «Ver»/«Ver ficha» en vez de identidad + señal + dos datos (Adquisiciones, Flota, Mantención)

**Severidad:** Medium

**Regla incumplida:** TB6 (identidad + señal/acción + como mucho dos datos; blanco ≥ 44 px), TB4 (el detalle se abre desde la identidad)

· TB6 («identidad + señal/acción TB3 + como mucho dos datos más; blanco ≥ 44 px») · WCAG 2.5.8

· TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón “Ver”») · TB6 («identidad + señal o acción + como mucho dos datos más»)

**Rutas afectadas:** `/flota`, `/control-operacional`, `/ti/apps/[appId]` (6 datos por teléfono)

Además (ADQ-06): `/solicitudes`, `/compras` (OC y cola de pendientes), `/entregas`

Además (MAN-06): `/mantencion/registros` (390 px), `/mantencion/notas-pedido`, `/mantencion/registros/historicos` (también escritorio: «Ver el trabajo» en cada fila); `/mantencion/equipos`, `/mantencion/repuestos` y OT repiten el exceso de datos (sin botón «Ver»)

**Archivo y líneas:**
`app/(app)/flota/fleet-table.tsx:135-157` (Faena, Propietario, Responsable, Próximo vencimiento, Costo por km u hora, OT abiertas, Lectura + botón «Ver ficha»; la identidad `VehicleIdentity` va sin `href`); `app/(app)/control-operacional/operational-assets-table.tsx:213-279` (Faena, Contrato, Próximo vencimiento, OT abiertas, Casos abiertos, Litros, Rendimiento + dos botones «Combustible» y «Ver ficha»; el comentario del código dice «la identidad, el estado y siete datos»); `app/(app)/ti/apps/[appId]/devices-table.tsx:131-148`

Además (ADQ-06): `app/(app)/solicitudes/request-list.tsx:229-252` (Faena, Solicita, Ítems, Fecha + stepper), `app/(app)/compras/oc-list-rows.tsx:236-262` (Total, Ítems, Faena, Fecha + línea de factura + acciones) y `:226-231` (sólo el código es enlace), `app/(app)/compras/pending-purchase-list.tsx:272-284` (Faena, Ítems por comprar, Proveedor sugerido, Fecha + «Ver N ítems» + «Generar OC»), `app/(app)/entregas/deliveries-table.tsx:164-190` (Productos, Bodega origen, Fecha, Solicitud + 2 botones en el encabezado).

Además (MAN-06): `components/mantencion/jefatura/registros/records-table.tsx:191-224`; `components/mantencion/jefatura/notas-pedido/parts-notes-table.tsx:136-157`; `components/mantencion/historial/history-table.tsx:139-170`; `components/mantencion/jefatura/equipos/equipment-table.tsx:197-235`

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png`: la primera tarjeta (GR-04) ya muestra cuatro datos (Faena, Próximo vencimiento, OT abiertas, Lectura) más el botón de ancho completo; con propietario, responsable y costo llega a siete.

Evidencia adicional (ADQ-06): [ejecución] A 390 px `/compras`: el enlace `OC-2026-0062` de cada tarjeta mide 96×17 px y los de la cola de pendientes 37 px de alto (sonda Playwright); la tarjeta de OC no es clicable entera (a diferencia de `/solicitudes`, donde sí lo es, `request-list.tsx:198-210`). Capturas: `ADQ-02-compras-mobile.png`, `ADQ-02-solicitudes-mobile.png`.

Evidencia adicional (MAN-06): [ejecución] admin, 390 px, recuento de `<dt>` por tarjeta y alto mediano: Registros 6 campos + fecha y faena + botón «Ver el registro», 333 px por tarjeta (`MAN-registros-mobile.png`); Historial 5 campos + «Vista previa» y «Ver el trabajo», 325 px; OT «En taller» 5 campos (máx. 6), 278 px; Catálogo de repuestos 4 campos, 201 px. Notas: 4 campos + «Ver la nota» (sólo por código: la base mock no tiene notas). Historial en escritorio: la columna «Ficha» dice «Ver el trabajo» en 25 de 25 filas (`MAN-historial-desktop.png`).
```
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver el registro</Link></Button>   // records-table.tsx:205-209
<Button asChild variant="secondary" size="sm" className="w-full"><Link ...>Ver la nota</Link></Button>        // parts-notes-table.tsx:142-146
<HistoryPreviewButton ...>Vista previa</HistoryPreviewButton> ... <Link ...>Ver el […]

**Impacto concreto:** en el teléfono cada vehículo ocupa más de una pantalla; con 25 tarjetas por página el supervisor no compara equipos, y la señal que importa (estado distinto de operativo, documento vencido) se pierde entre datos que casi nunca varían (OPE-05).

También (ADQ-06): en terreno (guantes, sol) la acción de la tarjeta de OC exige acertar a un enlace de 17 px; y cada tarjeta ocupa ~330 px de alto, así que en una pantalla caben 1,5 tarjetas.

También (MAN-06): en el teléfono la tarjeta de un registro ocupa ~2 pantallas y su acción primaria es el botón genérico «Ver el registro»; el número de datos hace que la señal (Alerta/Resultado) quede al final. En Historial hay dos controles por tarjeta que abren casi el mismo contenido.

**Corrección:** tarjeta = `VehicleIdentity` con `href` (la identidad es el enlace) + `StateBadge` sólo si no es operativo + la señal TB3 («Documento vencido: renovar») + dos datos (faena y próximo vencimiento); el resto queda en la ficha.

Variante (ADQ-06): dejar en cada tarjeta identidad, estado/acción y dos datos (Total y Faena en OC; Faena y Fecha en solicitudes; Proveedor y Fecha en pendientes), mover el resto al detalle; hacer la tarjeta de OC y de pendientes clicable entera como en `/solicitudes` y dar `min-h-11` al enlace de identidad.

Variante (MAN-06): en `ResponsiveDataListCard` (primitivo) ofrecer `href` para que el título sea el enlace de la tarjeta (44 px) y retirar `actions` «Ver …» de estas tres listas; recortar los campos a identidad + señal + 2 datos y dejar el resto al detalle.

**Novedad:** Ya reportado en parte — MAN-06: Ya reportado en parte (`AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md` SIM-HIS-4: dos botones por tarjeta del Historial — sigue vigente); el resto (TB4/TB6 en Registros, Notas y Equipos): Nuevo. El resto: Nuevo.

**Origen:** OPE-24, ADQ-06, MAN-06
