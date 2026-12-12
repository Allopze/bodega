# Plan de implementación — Auditoría UI de Mantención (2026-11-28)

Informe: `docs/audits/AUDITORIA_UI_MANTENCION_2026-11-28.md` (269 hallazgos). Mockup: `docs/mantencion/referencias/MOCKUP_MANTENCION_2026-11-28.html`. Rama de trabajo: `ui/mantencion-2026-11-29`, desde `main` 52442405c. Sin push, sin merge a `main` y sin despliegue sin aprobación explícita.

## 1. Alcance aprobado (respuesta del usuario, 2026-11-29)

- **S:** se aprueban los 169.
- **M:** se aprueban los 44. Excepción: **UI-FIC-1** sólo como texto + `ConfirmDialog` (§2).
- **L aprobados por ID (52):** UI-EQ-1, UI-NP-1, UI-PAN-1, UI-APP-11, UI-APP-12, UI-FIC-6, UI-HIS-1, UI-HIS-3, UI-HIS-6, UI-NP-13, UI-NP-14, UI-NP-5, UI-NP-8, UI-NP-9, UI-PAN-12, UI-PAN-21, UI-PAN-3, UI-PAN-5, UI-PAN-7, UI-PAN-9, UI-PAU-2, UI-REG-4, UI-REG-7, UI-TRV-2, UI-TRV-6, UI-APP-34, UI-CAT-2, UI-DIS-1, UI-EQ-10, UI-EQ-11, UI-FIC-12, UI-IMP-2, UI-NAV-1, UI-NAV-2, UI-NAV-3, UI-NAV-4, UI-NP-16, UI-NP-25, UI-NP-29, UI-OT-30, UI-OT-31, UI-PAN-23, UI-PAN-30, UI-PAN-38, UI-PAN-39, UI-PAN-40, UI-PAU-8, UI-PAU-9, UI-REG-22, UI-NP-30, UI-NP-32, UI-PAN-43.
- **Diferidos (no se implementan):**
  - **UI-NP-27**: toca el esquema (`requested_at`) para un beneficio bajo.
  - **UI-OT-36**: el diálogo único de jefatura necesita un diseño aparte con la contraparte.
  - **UI-PAN-6**: la regla está decidida (§2), pero exige guardar el hito de cada preventiva, lo que toca el esquema. Va a un plan aparte sin implementar: `PLAN_HITOS_PREVENTIVA_2026-11-29.md`.

Total a implementar: 266 hallazgos.

## 2. Respuestas a las preguntas de producto

| ID | Respuesta | Nota |
|---|---|---|
| UI-EQ-1 | **Rechazar**, como en la importación | Además viola el invariante «la faena sólo cambia por traslado» (`transferVehiclesTx`). Prioridad 1, con test PGlite. |
| UI-PAN-1 | **Mixta** | Las **vencidas entran siempre**, con o sin fecha estimada: una vencida nunca desaparece de la vista urgente. Las **próximas sin fecha** van en una fila «Sin fecha estimada (N)» bajo la tabla. |
| UI-NP-1 | **B** | Se sigue exigiendo anular antes la solicitud en Solicitudes. En vez del botón que siempre falla, la nota muestra «Anula primero la solicitud {folio}», con enlace. Sin anulación en cascada entre módulos. |
| UI-FIC-1 | **Se mantiene el comportamiento de hoy** | El texto dice que la baja aplica a toda la plataforma y se agrega un `ConfirmDialog` que lo explica. Si negocio decide restringirla a Mantención, va en un L aparte. No se cambia la semántica en este pase. |
| UI-PAN-3 | **B** | Quitar la mención al GPS del Panel, del Excel y del informe. |
| UI-PAN-5 (1) | **A** | Próximos 7 días corridos, rotulado «Próximos 7 días». |
| UI-PAN-5 (2) | **A** | «Vencen en 7 días» reemplaza a «Notas de pedido por resolver» en la franja; las notas ya tienen su número en el menú. |
| UI-PAN-6 | **Hitos fijos; la pendiente se hace siempre, con ajuste a mano trazado** | Diferido (§1). Ver `PLAN_HITOS_PREVENTIVA_2026-11-29.md`. |
| UI-PAN-8 | **A** | Acotar «Días en taller» al período, como el resto de las cifras filtradas. |
| UI-PAN-15 | **3 pautas** | Mostrar siempre `n` junto al %. |
| UI-PAN-17 | **B** | `--mant-*` y `.mant` quedan como excepción documentada en `DESIGN.md`, con sus valores. `--am` se corrige a `#ffd51e`. Para barras y bordes, el naranja usa una variante de al menos 3:1; `#f39200` queda sólo como relleno con un borde que cumpla. |
| UI-OT-11 | **A** | «Sin clasificar» en pantalla, Panel e Historial; «No informado» sólo en el Excel de OT. |
| UI-NP-7 (1) | **A** | `mant:np:purchase` no existe en `modules/mantencion-equipos/manifest.ts`, y la opción B obligaría a crear un permiso. La acción se mantiene para quien resuelve y se corrigen los nombres de los botones. |
| UI-NP-7 (2) | **A** | Con una sola línea pendiente quedan sólo los botones de la cabecera. |
| UI-NP-11 | **A** | Conviven. «Pedir repuestos» (nota) va primero porque es el flujo trazable del ADR 0001. Antes de enlazar, verificar que la ruta de destino exista (en la copia de referencia no hay `nueva` bajo `app/(app)/mantencion/ot`). |
| UI-NP-13 (1) | **B** | «Llegó una parte», en la app y en la web: el lenguaje del taller, para usuarios de baja alfabetización digital. |
| UI-NP-13 (2) | **A** | «Anulada» en gris: es un estado final, no un error. |
| UI-NP-13 (3) | **A** | «En gestión» y «Aceptada» en naranja: siguen pendientes, y el naranja es para lo pendiente (`DESIGN.md`). |
| UI-HIS-3 | **B** | Un solo control «Ver como: Lista \| Por equipo \| Por mes \| Equipos por mes». «Formularios» sigue como vista aparte si su conjunto de datos es otro. |
| UI-HIS-4 | **A** | Se sigue la regla de período; no se declaran excepciones. |
| UI-HIS-6 | **A** | Aviso y `ConfirmDialog`, sin cambio de servidor. |
| UI-HIS-15 | **B** | Sólo se avisa la diferencia. El corte `FORMS_CUTOVER_DATE = "2026-12-01"` es la puesta en marcha: la diferencia es transitoria. |
| UI-FIC-2 | **Dos enlaces** | «Ver abiertas (N)» y «Ver cerradas (M)». |
| UI-FIC-6 | **S, (a) y (b)** | La línea de tiempo se queda abajo; se dice cuántas entradas muestra y se agrega el filtro por mes. |
| UI-FIC-7 | **B** | Visible sólo «Crear orden de trabajo»; el resto va en «Más acciones», como en la ficha de la OT. |
| UI-APP-5 | **A** | «Por enviar». |
| UI-APP-9 | **A** | El teléfono sigue los tonos de jefatura: una sola fuente de tonos. |
| UI-TRV-2 | **A** | Código primero, con `VehicleIdentity` (regla de `components/AGENTS.md`), también en el Panel. |
| UI-NAV-1 | **A** | Junto a Notas de pedido. El interruptor de submódulo sigue siendo el de `repuestos`. |
| UI-NAV-3 | **A** | El supervisor sí ve el naranja: por defecto tiene `mant:np:manage` y resuelve notas. |
| UI-PAN-33 | **B** | Con un equipo elegido no se piden esas consultas: la ficha ya lo muestra. |
| UI-OT-35 | **A** | El folio es el enlace y la tarjeta completa es tocable. |
| UI-NP-25 | **A** | Sólo con OT, como en la PWA. |
| UI-NP-26 | **A, acotado** | Decimales sólo en unidades fraccionables (metro, litro, kg), con coma es-CL y vista previa «1,5 litros». Depende de UI-NP-2: un solo parser es-CL, compartido por la PWA y el PC. |
| UI-NP-33 | **A** | La insignia toma el nombre de la pestaña («Por resolver» con UI-NP-8). Con UI-NP-35, la etapa en curso se dibuja como en el mockup. |
| UI-REG-13 | **A** | |
| UI-HIS-11 | **A** | No existe `/mantencion/ot/nueva` en la copia de referencia: la opción B apuntaría a una ruta inexistente. |
| UI-IMP-2 (1) | **«Conformidad en faena»** | Con «(Recepción en faena)» entre paréntesis en el recuadro del talonario. |
| UI-IMP-2 (2) | **A, sólo si el talonario lo exige** | Contrastar con `docs/mantencion/referencias/orden-trabajo-mantencion-32401.heic`. Si el papel no dice «SÍ/NO», va **B** («Sí/No» en todas partes). |
| UI-APP-38 | **A** | «Cargo a», con la ayuda del PC. |
| UI-TRV-10 | **B** | `FilePdf`. |
| UI-NAV-4 | **B** | Se muestra aparte «Lectura de ingreso a taller». No cambiar qué cuenta como lectura: alimenta el cálculo de pautas. |
| UI-PAN-41 | **A** | Se retira el 01-03-2027. |
| UI-PAN-42 | **A** | Extender `BarRankingChart`: una sola primitiva de ranking. |
| UI-PAN-43 | **A** | El libro se reconstruye en el servidor con el alcance de quien exporta. Un Excel armado con filas que manda el navegador no es evidencia confiable. |
| UI-PAN-44 | **A** | Los 15 más críticos, con «Ver todos» hacia la tabla. |
| UI-OT-33 | **`PeriodControl mode="range"`** | Con un solo chip. |
| UI-OT-36 | **Se mantiene el asistente** | Diferido (§1). |
| UI-NP-30 | **A** | Umbral único de 10 caracteres; actualizar el ADR 0001 si dice 5. |
| UI-NP-31 | **A** | Sin confirmación en una acción rutinaria; la consecuencia va en el botón. |
| UI-REG-23 | **A** | |
| UI-TRV-12 | **B** | Peso 600 y piso de 14–15 px en `.dtag`, `.pill` y `.cap`. El 700 queda sólo para la marca. Es coherente con el «texto 15–17 px» que declara la propia PWA. |
| UI-PAN-39 | **Exigir el permiso de Inspecciones** | La autorización vive en el servidor. Si Mantención necesita ver los reportes de turno, se le otorga el permiso por rol; no se salta el control. |
| Resto de preguntas | **La opción que muestra el mockup** | Es la recomendada en cada bloque del informe. Por ejemplo, la prioridad va junto al código (UI-NP-35, A). |

## 3. Condiciones de la fase 4 (del usuario)

1. **Orden de paquetes:**
   1. Integridad (UI-EQ-1, UI-PAU-2, UI-APP-3), cada uno con su test.
   2. Primitivas compartidas: UI-TRV-14 y UI-TRV-15 (`DatePicker` y calendario), UI-TRV-17 (retorno de foco), UI-PAN-17 (tokens) y el parser es-CL único de UI-NP-2 y UI-APP-1.
   3. Superficies, en paralelo.
   4. **UI-TRV-6** al final, en un paquete propio: dividir sin cambiar el comportamiento cada archivo bajo 500 líneas, sobre la rama ya integrada.
2. **Permisos.** Ningún paquete crea permisos ni cambia grants. UI-NAV-1, UI-NP-29 y UI-PAN-39 sólo tocan el orden del menú, el texto del manifiesto y la exigencia de un permiso que ya existe. Si algo pide más, el paquete se detiene y avisa.
3. **Esquema.** Ningún paquete toca el esquema ni crea migraciones. UI-PAN-1, UI-PAN-5, UI-PAN-9 y UI-PAN-21 se implementan, pero nadie cambia cómo se calculan el hito y la próxima mantención (`suggestInterval` en `lib/mantencion/schedule.ts`, `equipmentStatus` en `lib/mantencion/status.ts`, `toPlanningRow`): eso es del plan de hitos.
4. **Revisión de cambios de servidor.** Cada L con cambio de servidor pasa por el `revisor`, que revisa tres cosas: el alcance por faena, que `recordAudit` esté en la misma transacción y que se respete el orden de bloqueo del ADR 0001 (UI-NP-14, UI-NP-1).
5. **Textos.** Donde una respuesta cambia un rótulo, el rótulo nuevo se aplica igual en pantalla, app, impresos y Excel.
6. **Al terminar:**
   - `DESIGN.md`: agregar la excepción de UI-PAN-17 y la regla tipográfica de la PWA de UI-TRV-12.
   - ADR 0001: actualizar si cambia el umbral (UI-NP-30).

## 4. Paquetes de implementación (fase 4)

Las rutas son relativas a la raíz del repo (`/home/allopze/dev/chome/bodega`). Todas se verificaron contra el árbol actual; las marcadas **(nuevo)** no existen todavía y las crea el paquete que las tiene asignadas.

**Reglas comunes a todos los paquetes**
- **Propiedad exclusiva.** Cada paquete toca sólo los archivos de su lista cerrada. Si necesita otro, se detiene y lo reporta. Dentro de una ola ningún archivo tiene dos dueños. Entre olas un archivo puede cambiar de dueño, porque las olas se integran en orden.
- **Hallazgos repartidos.** Cuando un hallazgo aparece en varios paquetes, cada uno hace sólo «la parte de» los archivos que posee. Al lado de cada ID se indica qué parte le toca.
- **Contratos (§4.3).** Ningún paquete cambia la firma de una exportación que otro paquete consume en la misma ola. Lo que se agrega es aditivo y opcional.
- **Prohibido en todos los paquetes:** crear o cambiar permisos o grants; tocar `db/schema/*`, `db/migrations/*` o crear migraciones; tocar `suggestInterval` (`lib/mantencion/schedule.ts`), `equipmentStatus` (`lib/mantencion/status.ts`) o `toPlanningRow` (`lib/services/mantencion/looker/planning.ts`).
- **Revisor.** Lo lleva todo paquete marcado «Revisor: sí». Revisa el alcance por faena en servidor, que `recordAudit` vaya en la misma transacción que la escritura y el orden de bloqueo del ADR 0001 (§«NP y su OT»: OT → faena → stock → línea → NP; ítem → solicitud → OT → línea → NP).

### 4.1 Tabla por ola

| Ola | Paquete | Nombre | Agente | Hallazgos (IDs; «p» = sólo la parte de este paquete) | Depende de |
|---|---|---|---|---|---|
| 0 | P0a | Integridad: «Nuevo equipo» no pisa la flota | implementador-critico + revisor | UI-EQ-1 | `main` 52442405c |
| 0 | P0b | Integridad: alcance del editor de pautas | implementador-critico + revisor | UI-PAU-2 | `main` |
| 0 | P0c | Integridad: fotos del borrador en la PWA | implementador-critico + revisor | UI-APP-3 | `main` |
| 1 | P1a | Primitivas de fecha, foco y diálogo | implementador-mantencion | UI-TRV-14, UI-TRV-15, UI-OT-10p, UI-TRV-17p, UI-NP-30p | Ola 0 integrada |
| 1 | P1b | Primitivas de listas, insignias, descargas y ranking | implementador-mantencion | UI-REG-17, UI-REG-10p, UI-TRV-9, UI-IMP-1p, UI-TRV-10p, UI-PAN-42p | Ola 0 |
| 1 | P1c | Tokens, paleta, CSS y tipografía de la PWA, `DESIGN.md` | implementador-mantencion | UI-PAN-17p, UI-TRV-12, UI-APP-9, UI-APP-10, UI-APP-21, UI-APP-22, UI-APP-24, UI-APP-25, UI-APP-35, UI-APP-37, UI-TRV-13p(a) | Ola 0 |
| 1 | P1d | Vocabulario de notas de pedido y parser único de cantidades | implementador-mantencion | UI-NP-2, UI-NP-13, UI-NP-33, UI-NP-10, UI-NP-26p, UI-TRV-7p | Ola 0 |
| 1 | P1e | Lecturas, horas y rótulos de OT y registro (`lib/mantencion`) | implementador-mantencion | UI-APP-1, UI-TRV-1, UI-REG-6p, UI-IMP-2p, UI-IMP-3p, UI-TRV-11p, UI-TRV-7p, UI-OT-7p, UI-FIC-4p, UI-OT-26p | Ola 0 |
| 1 | P1f | Servicios de datos compartidos (trabajos de mantención y opciones de equipo) | implementador-mantencion + revisor | UI-PAN-7p, UI-PAN-8p, UI-PAN-19p, UI-PAN-21p, UI-HIS-1p, UI-TRV-2p, UI-HIS-16p, UI-FIC-12p | Ola 0 |
| 1 | P1g | Shell: barra superior, menú, carga y error | implementador-mantencion + revisor | UI-EQ-2, UI-REP-1, UI-TRV-18, UI-TRV-16, UI-FIC-13p, UI-NAV-1, UI-NAV-2, UI-NAV-3, UI-NP-29, UI-TRV-3, UI-TRV-4, UI-TRV-13p(f) | Ola 0 |
| 1 | P1h | Barra de filtros única del Panel | implementador-mantencion | UI-PAN-12, UI-PAN-10, UI-PAN-13, UI-PAN-35 | Ola 0 |
| 2 | P2a | Órdenes de trabajo: lista, ficha, diálogos y servidor | implementador-mantencion + revisor | UI-OT-1…UI-OT-35 salvo OT-9, OT-25 y OT-36 (OT-7p, OT-8p, OT-10p, OT-11p, OT-14p, OT-23p, OT-26p), UI-NP-11p, UI-NP-15p, UI-IMP-1p, UI-IMP-2p, UI-TRV-2p, UI-TRV-17p, UI-FIC-4p, UI-FIC-10p, UI-FIC-13p (42) | Ola 1 (P1a, P1b, P1e, P1f) |
| 2 | P2b | Notas de pedido y Catálogo de repuestos | implementador-mantencion + revisor | UI-NP-1, 3, 4, 5, 6, 7, 8p, 9p, 11p, 12, 14, 15p, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25p, 26p, 28, 30p, 31, 32, 34, 35; UI-REP-2, UI-REP-3; UI-TRV-2p, UI-TRV-7p, UI-TRV-17p, UI-APP-38p (35) | Ola 1 (P1a, P1b, P1d) |
| 2 | P2c | Registros firmados e impresos (registro y OT) | implementador-mantencion + revisor | UI-REG-1, 2, 3, 4, 5, 6p, 7, 8p, 9p, 10p, 11p, 12p, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24; UI-IMP-1p, 2p, 3p, 4, 5, 6, 8; UI-OT-7p; UI-APP-11p; UI-TRV-2p, 7p, 8p, 17p; UI-HIS-4p, UI-HIS-7p (37) | Ola 1 (P1b, P1e) |
| 2 | P2d | Historial de mantenciones | implementador-mantencion (revisor sólo si toca `export-history.ts`) | UI-HIS-1p, 2, 3, 4p, 5, 6, 7p, 8, 9, 10, 12, 13, 15, 16p; UI-REG-8p, 9p, 10p, 11p, 12p, 23; UI-TRV-2p, UI-TRV-8p, UI-FIC-11p, UI-OT-11p (24) | Ola 1 (P1b, P1f) |
| 2 | P2e | Equipos, ficha del equipo y App del mecánico (dispositivos) | implementador-mantencion + revisor | UI-EQ-3…UI-EQ-14 (EQ-9p), UI-FIC-1…UI-FIC-14 (FIC-4p, 8p, 10p, 11p, 12p), UI-DIS-1, UI-DIS-2, UI-NAV-4, UI-APP-34p, UI-PAU-6p, UI-HIS-1p, UI-HIS-11, UI-TRV-2p, UI-TRV-11p, UI-TRV-17p (35) | Ola 1 (P1a, P1d, P1e, P1f) |
| 2 | P2f | Pautas y Catálogos de mantención | implementador-mantencion + revisor | UI-PAU-1, 3, 4, 5, 6p, 7, 8, 9, 10; UI-CAT-1, UI-CAT-2; UI-EQ-9p, UI-TRV-2p, UI-TRV-11p (14) | Ola 1 (P1e, P1g) |
| 2 | P2g | PWA del mecánico y registro desde el PC | implementador-mantencion + revisor | UI-APP-2, 4, 5, 6, 7, 8, 11p, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 26, 27, 28, 29, 30, 31, 32, 33, 34p, 36, 38p; UI-OT-8p, 9, 14p, 23p, 25; UI-IMP-2p, UI-NP-9p, UI-NP-25p, UI-NP-26p, UI-TRV-7p, UI-TRV-2p, UI-FIC-8p (40) | Ola 1 (P1c, P1d, P1e) |
| 2 | P2h | Panel: Planificación, Correctivo y Preventivo | implementador-mantencion + revisor | UI-PAN-1, 2, 3p, 4, 5p, 7p, 9p, 11, 14, 15, 16, 17p, 18, 20p, 22, 23, 24, 25, 28, 29, 30, 31, 32, 40, 41p, 42p, 44; UI-TRV-2p, UI-TRV-5, UI-TRV-7p, UI-TRV-11p (31) | Ola 1 (P1b, P1c, P1e, P1h) |
| 2 | P2i | Panel: Hoy, informe y exportación | implementador-mantencion + revisor | UI-PAN-3p, 5p, 7p, 8p, 9p, 19p, 20p, 21p, 26, 27, 33, 34, 36, 37, 38, 39, 41p, 43, 45; UI-IMP-7, UI-IMP-1p, UI-TRV-10p, UI-TRV-2p, UI-OT-11p, UI-NP-8p (25) | Ola 1 (P1b, P1f, P1h) |
| 2b | P2z | Guardas de UI | implementador-mantencion | UI-TRV-13p (b, c, d, e) | Ola 2 integrada |
| 3 | P3a–P3d | UI-TRV-6: dividir archivos de más de 500 líneas sin cambiar comportamiento (más UI-HIS-14 y el traslado de fixtures de UI-OT-26) | implementador-mantencion; revisor en P3a y P3b | UI-TRV-6, UI-HIS-14, UI-OT-26p | Ola 2b integrada |

Los 266 hallazgos quedan asignados. Se comprobó por script contra `fase4-files.json`: ninguno sin dueño y ningún ID fuera del alcance. UI-NP-27, UI-OT-36 y UI-PAN-6 no figuran porque están diferidos. P2f queda con 14 hallazgos, uno bajo el piso de 15; no se fusiona con P2e porque juntos sumarían 49. P2a (42) y P2g (40) están cerca del techo; conviene ejecutarlos en dos tandas seguidas del mismo dueño.

### 4.2 Detalle por paquete

#### Ola 0: integridad (implementador-critico, cada uno con su test)

**P0a · UI-EQ-1.** Revisor: sí.
- **Archivos:** `app/(app)/mantencion/equipos/actions.ts`, `app/(app)/mantencion/equipos/actions.test.ts`; `components/mantencion/jefatura/equipos/equipment-form.tsx`, `equipment-form-errors.test.tsx`, `equipment-detail-view.tsx`, `equipment-detail-view.test.tsx`; `components/__tests__/mantencion-jefatura-ui.test.tsx` (sólo el `describe("EquipmentForm")`); `lib/services/mantencion/equipment.ts`, `lib/services/mantencion/equipment-resolve.ts`; `lib/__tests__/mantencion-equipment-pglite.test.ts`; `lib/__tests__/mantencion-equipo-nuevo-en-flota-pglite.test.ts` **(nuevo)**.
- **Qué hace:**
  - Con `origin: "create"`, aplicar el mismo `fleetConflicts` que la importación. Se rechaza si difieren tipo, patente, faena o código. No se sobrescribe y no se llama a `transferVehiclesTx`.
  - Agregar una acción de lectura que busque calces por código y patente. Alimenta el `Callout` «KA-115 ya está en la flota…» y bloquea los campos de identidad y la faena.
  - El redirect lleva `?incorporado=1` y el toast dice «KA-115 ya estaba en la flota: se incorporó a Mantención.».
- **Tests:**
  - PGlite: rechazo sin cambios en `fuel_vehicles` y sin traslado; incorporación sin tocar la identidad, con `recordAudit` en la transacción; un código nuevo con la patente de otro vehículo se rechaza; dos corridas iguales dejan cero diferencias.
  - Componente: el `Callout` y los campos bloqueados.
- **Foco del revisor:** la consulta de calce no debe revelar datos de vehículos fuera del alcance del usuario. Si el vehículo está fuera, el mensaje es genérico.

**P0b · UI-PAU-2.** Revisor: sí.
- **Archivos:** `app/(app)/mantencion/pautas/[id]/actions.ts`, `actions.test.ts`, `page.tsx`; `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx`; `lib/services/mantencion/schedule-assign.ts`, `lib/services/mantencion/schedules.ts`; `lib/__tests__/mantencion-pautas-alcance-pglite.test.ts` **(nuevo)**.
- **Qué hace:** `listAssignCandidates(scheduleId, scope)` y `loadScheduleEditor(scheduleId, scope)` reciben el alcance. La página pasa `equipmentScope(viewerFromSession(session))`. La acción de asignar valida en servidor que cada id esté en el alcance; no basta con que la lista no lo muestre.
- **Tests (PGlite):** un encargado de una faena ve sólo las suyas; un id forjado de otra faena se rechaza; `recordAudit` en la transacción.

**P0c · UI-APP-3.** Revisor: sí (orden flush → release; ninguna pérdida de borrador).
- **Archivos:** `components/mantencion/app/photo-slot.tsx`, `step-equipo.tsx`, `mant-app.tsx`, `flow-screen.tsx`, `components/mantencion/app/__tests__/mant-app.test.tsx`; `lib/mantencion/client/drafts.ts`, `lib/mantencion/client/sync-engine.ts`; `lib/mantencion/client/__tests__/fotos-borrador-integridad.test.ts` **(nuevo)**.
- **Qué hace:**
  - Hacer `await saver.flush()` antes de `releasePhoto` en `PhotoSlot`, en `PhotoGrid` y en `StepEquipo.confirm`.
  - En `onResume`, pasar el borrador por `dropMissingPhotos`.
  - En `sign()`, llamar a `getPhotos(built.photoIds)` antes de `commitRecord`. Si falta una foto, volver al paso «Fotos» con «Falta la foto de …».
- **Tests:** quitar o repetir una foto deja el borrador persistido sin la referencia antes de borrar el blob; reanudar con una foto faltante no la envía.

#### Ola 1: primitivas compartidas y fuentes únicas (los 8 paquetes corren en paralelo)

**P1a · Fecha, foco y diálogo.** Revisor: no.
- **Archivos:** `components/ui/date-picker.tsx`, `date-picker.test.tsx`, `clearable-date-picker.tsx`, `clearable-date-picker.test.tsx`, `date-range-picker.tsx`, `date-time-picker.tsx`, `date-time-picker.test.tsx` **(nuevo)**, `field.tsx`, `dialog.tsx`, `sheet.tsx`, `dialog-focus.ts`, `dialog-focus.test.tsx`, `confirm-dialog.tsx`, `confirm-dialog.test.tsx`; `app/(app)/prevencion/documentacion/documentacion-header-actions.tsx`, `app/(app)/prevencion/[id]/checklist-section-item.tsx`, `components/prevention/pdtp-activity-picker.tsx`. Estos tres últimos sólo si su `autoFocus` está dentro de un diálogo y la corrección de raíz no lo cubre.
- **Hallazgos:**
  - UI-TRV-14: completo.
  - UI-TRV-15: completo (`showOutsideDays` fuera o `outside` con `--color-text-muted`).
  - UI-OT-10p: la primitiva (`role="group"` + `aria-labelledby`, ids alineados con `htmlFor`, props `dateLabel`/`timeLabel`). Los rótulos de los cuatro diálogos de OT van en P2a.
  - UI-TRV-17p: la raíz, punto (3). `useReturnFocus` registra el disparador en `pointerdown`/`focusin`. Los `autoFocus` de Mantención los verifican P2a, P2b y P2c; la parte (2) de la ficha va en P2e.
  - UI-NP-30p: `ConfirmDialog` acepta `children`.
- **Tests:** «Enter abre, ArrowRight mueve, Esc devuelve el foco al botón»; los días vecinos no se eligen o cumplen el contraste; `DateTimePicker` con nombre accesible «Fecha de ingreso»/«Hora de ingreso» y la etiqueta enfoca la fecha; Esc en un diálogo con campo `autoFocus` devuelve el foco al disparador; `ConfirmDialog` dibuja `children` y exige el umbral de 10.

**P1b · Listas, insignias, descargas y ranking.** Revisor: no.
- **Archivos:** `components/ui/filter-toolbar.tsx`, `filter-toolbar.test.tsx`, `stage-tabs.tsx`, `stage-tabs.test.tsx`, `badge.tsx`, `badge.test.tsx` **(nuevo)**, `export-button.tsx`, `export-button.test.tsx` **(nuevo)**, `pdf-download-button.tsx` **(nuevo)**, `pdf-download-button.test.tsx` **(nuevo)**; `components/states/state-badge.tsx`; `components/charts/bar-ranking-chart.tsx`, `bar-ranking-chart.test.tsx` **(nuevo)**; `e2e/pdtp-objetivos.spec.ts`.
- **Hallazgos:**
  - UI-REG-17: «Aplicar filtros» pasa a «Listo».
  - UI-REG-10p: prop `historyMode` en `StageTabs`.
  - UI-TRV-9: el aro va en `Badge variant="signal"` y se quita el duplicado de `StateBadge`/`MetaBadge`.
  - UI-IMP-1p: `PdfDownloadButton`.
  - UI-TRV-10p: prop `icon` en `ExportLink`, con `FilePdf` de Phosphor.
  - UI-PAN-42p: `selectedKey` y `linkMode` en `BarRankingChart`.
- **Tests:** estado «Generando…»; error con el mensaje del servidor; descarga del blob; `aria-current` en el ítem elegido; enlaces con `replace`.

**P1c · Tokens, paleta, CSS y tipografía de la PWA.** Revisor: no.
- **Archivos:** `app/globals.css`, `app/(mecanico)/mant-app.css`, `app/(mecanico)/mant-screens.css`, `DESIGN.md`, `docs/mantencion/ESPECIFICACION.md`; `components/__tests__/design-tokens-contrast.test.ts`; `components/__tests__/mantencion-jefatura-ui.test.tsx`, que se divide sin cambiar aserciones en `components/__tests__/mantencion-equipos-ui.test.tsx` **(nuevo)** y `components/__tests__/mantencion-pautas-ui.test.tsx` **(nuevo)**, y luego se borra; `components/mantencion/app/app-login.tsx`, `ot-lists.tsx`, `trabajo-jobs.tsx`, `my-notes-sheet.tsx`, `photo-slot.tsx`, `dialog.tsx`, `ot-sheet.tsx`, `parts-note-sheet.tsx`, `components/mantencion/app/__tests__/app-login.test.tsx`, `ot-ui.test.tsx`, `sheet-dirty.test.tsx`.
- **Hallazgos:**
  - UI-PAN-17p, opción B: `--mant-*`/`.mant` quedan como excepción documentada en `DESIGN.md`; `--am: #ffd51e`; token de borde naranja ≥3:1 (`--mant-orange-edge`); se borran los tokens sin uso; se actualiza `ESPECIFICACION.md` §14. El uso en las barras va en P2h.
  - UI-TRV-12: 700 pasa a 600; `.dtag`, `.pill` y `.cap` a 14–15 px; regla nueva en `DESIGN.md`.
  - UI-APP-9: variables `--rj --rjt --pn --pnt` y clases `.dtag.t-<tono>`; `TAG_STYLE` y `my-notes-sheet` sin hex.
  - UI-APP-10, UI-APP-21, UI-APP-22, UI-APP-24, UI-APP-25, UI-APP-35, UI-APP-37.
  - UI-TRV-13p(a): test de los pares de contraste de `.mant`/`.mant-looker`.
- **Regla:** no editar `components/mantencion/app/__tests__/my-notes.test.tsx`, que es de P1d.

**P1d · Vocabulario de notas de pedido y parser de cantidades.** Revisor: no (sólo cambia textos del Excel de notas).
- **Archivos:**
  - Nuevos: `lib/mantencion/parts-note-status.ts`, `lib/mantencion/__tests__/parts-note-status.test.ts`, `lib/mantencion/quantity.ts`, `lib/mantencion/__tests__/quantity.test.ts`.
  - `components/mantencion/jefatura/notas-pedido/`: `parts-notes-format.ts`, `note-status-badge.tsx`, `new-note-draft.ts`, `new-note-draft.test.ts`, `parts-notes-inbox.test.tsx`, `ot-parts-overview.tsx`, `ot-parts-overview.test.tsx`, `note-people-line.test.tsx`.
  - `components/mantencion/jefatura/equipos/equipment-parts-card.tsx`, `equipment-parts-card.test.tsx`.
  - `lib/mantencion/client/parts-notes-model.ts`, `lib/mantencion/client/__tests__/parts-notes-model.test.ts`, `components/mantencion/app/__tests__/my-notes.test.tsx`.
  - `lib/services/mantencion/parts-notes/export.ts`, `lib/services/mantencion/parts-notes/status.ts`.
  - `lib/__tests__/np-bandeja-export-pglite.test.ts`, `lib/__tests__/np-estados-historial-pglite.test.ts`; `e2e/notas-pedido-ciclo.spec.ts`, `e2e/notas-pedido-bandeja-lote.spec.ts` (sólo los textos de estado).
- **Hallazgos:**
  - UI-NP-2: `parseQty` delega en el parser único.
  - UI-NP-13: mapa canónico en `lib/mantencion`; la app deriva su `STATE_TEXT` de ahí; `equipment-parts-card` y `ot-parts-overview` usan `NoteStatusBadge`; el `RESOLUTION_TEXT` del Excel queda igual a `LINE_STAGE_TEXT`.
  - UI-NP-33: el texto de `en_gestion`.
  - UI-NP-10: `lineProgress` y `stageMeta` dicen «Llegó una parte».
  - UI-NP-26p: `lib/mantencion/quantity.ts`.
  - UI-TRV-7p: el servicio de exportación deja de importar desde `components/`.
- **Tests:** el mapa de los 9 estados con texto y tono; «1.500», «1,5» y «1.500,5»; caso 5/2/2 como paso actual; Excel sin paréntesis de rol.

**P1e · Lecturas, horas y rótulos de OT y registro.** Revisor: no.
- **Archivos:**
  - `lib/mantencion/format.ts`, `lib/mantencion/__tests__/format.test.ts`, `lib/mantencion/readings.ts`, `lib/mantencion/__tests__/readings.test.ts`, `lib/mantencion/work-order-states.ts`, `lib/mantencion/client/flow-text.ts` **(nuevo)**, `lib/mantencion/client/__tests__/flow-text.test.ts` **(nuevo)**.
  - `components/mantencion/jefatura/ot/`: `ot-labels.ts`, `ot-entry-reading.ts`, `ot-entry-reading.test.ts`, `ot-action-dialogs.tsx`, `ot-actions.test.tsx`, `ot-sections.tsx`, `ot-render.test.tsx`, `record/record-step-lectura.tsx`, `record/ot-record-sheet.test.tsx`.
  - `components/mantencion/app/ot-entry-form.tsx`, `step-lectura.tsx`, `components/mantencion/app/__tests__/lectura-tecleo.test.tsx` **(nuevo)**.
  - `components/mantencion/jefatura/shared/record-badges.tsx`, `components/mantencion/jefatura/registros/records-render.test.tsx`.
- **Hallazgos:**
  - UI-APP-1: `readingFromTyping` y su uso en los cuatro sitios.
  - UI-TRV-1: `formatHours` con hasta 2 decimales; `laborHoursText` delega en él.
  - UI-REG-6p: `REVIEW_LABEL.pendiente = "Por revisar"` y `record-badges`. La pestaña de la página va en P2c.
  - UI-IMP-2p: constantes `OT_STAGE_LABELS`.
  - UI-IMP-3p: `nextStepText` se mueve de `ot-sections` a `ot-labels`.
  - UI-TRV-11p: `UNIT_OPTIONS` y `unitLabel`.
  - UI-TRV-7p: `checkEntryReading` pasa a `readings.ts`, con reexporte desde `ot-entry-reading.ts`; `workOrderTypeText` pasa a `work-order-states.ts`; `flow-text.ts` reúne `NO_NEWS`, `STEP_TITLES`, `reviewRows`, `jobSummaryLine` y `names`, extraídos tal cual.
  - UI-OT-7p, UI-FIC-4p y UI-OT-26p: `workshopDaysText`, una sola función de días.
- **Tests:** teclear «4», «0», «3», «1», «2» uno por uno da «40.312» y no «Lectura inválida», en la app, el diálogo de OT y el registro desde el PC; «5.4005» pegado sigue siendo inválido; `formatHours(1.25)` = «1,25 h»; los casos de `workshopDaysText`.

**P1f · Servicios de datos compartidos.** Revisor: sí (alcance por faena en PAN-19, HIS-16 y FIC-12; ningún cambio en `equipmentStatus`).
- **Archivos:** `lib/services/mantencion/maintenance-work.ts`, `lib/services/mantencion/work-orders/query.ts` (sólo el parámetro de UI-FIC-12); `lib/__tests__/mantencion-history-pglite.test.ts`, `lib/__tests__/mantencion-trabajos-corte-pglite.test.ts`, `lib/__tests__/mantencion-trabajos-panel-pglite.test.ts` **(nuevo)**, `lib/__tests__/mantencion-ot-opciones-equipo-pglite.test.ts` **(nuevo)**.
- **Hallazgos (parte de servidor):** UI-PAN-7 (misma regla de horas que la unión de Correctivo); UI-PAN-8 (opción A: días en taller acotados al período, sólo en el resumen del Panel); UI-PAN-19 y UI-HIS-16 (`resolvePanelEquipmentInScope`); UI-PAN-21 (corte del 01-12 en `loadScheduleCompliance`); UI-HIS-1 (lectura con unidad); UI-TRV-2 (código, patente y tipo por fila); UI-FIC-12 (`vehicleId` en `listWorkOrderEquipmentOptions`). Firmas en §4.3.
- **Tests:** uno PGlite por cada punto.

**P1g · Shell: barra superior, menú, carga y error.** Revisor: sí (NAV-2 redirige sólo con permisos que ya existen; NP-29 y NAV-1 no cambian permisos).
- **Archivos:**
  - `components/layout/top-bar.tsx`, `top-bar.test.tsx`, `top-bar-own-search.test.ts`, `nav-items.ts`, `nav-rows.tsx`, `nav-rows-groups.test.tsx`; `components/ui/page-header.tsx`, `page-header.test.tsx`, `skeleton.tsx`.
  - `app/(app)/forbidden/page.tsx`; `modules/registry.ts`, `modules/repuestos/manifest.ts`, `modules/mantencion-equipos/manifest.ts`; `lib/__tests__/navigation.test.ts`.
  - `app/(app)/mantencion/page.tsx`, `app/(app)/mantencion/page.test.tsx` **(nuevo)**, `app/(app)/mantencion/catalogos/page.tsx`, `catalogos/loading.tsx`, `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx`, `catalogs-workbench.test.tsx`.
  - `e2e/control-operacional-navegacion.spec.ts`, `e2e/mantencion-3c-incorporar-flota.spec.ts` (rótulo «Marcas, talleres y tipos»).
  - `loading.tsx` de `app/(app)/mantencion/`: `ot/`, `ot/[id]/`, `registros/`, `registros/[id]/`, `notas-pedido/`, `notas-pedido/[id]/`, `notas-pedido/nueva/`.
  - `error.tsx` **(nuevos)**: `app/(app)/mantencion/ot/`, `app/(app)/mantencion/notas-pedido/`, `app/(app)/mantencion/repuestos/`, `app/(mecanico)/`, `app/(print)/`.
  - `components/__tests__/mantencion-loading-contenedor.test.ts` **(nuevo)**.
- **Hallazgos:**
  - UI-EQ-2, UI-REP-1, UI-TRV-18: `OWN_SEARCH_PATTERNS`.
  - UI-TRV-16: elipsis del breadcrumb y «Más acciones» con más de 3 acciones.
  - UI-FIC-13p: comentario de `top-bar`.
  - UI-NAV-1: entrada junto a Notas de pedido y «Marcas, talleres y tipos».
  - UI-NAV-2, UI-NAV-3: `title`/`aria-label` del número del menú.
  - UI-NP-29: sólo texto.
  - UI-TRV-3: `PageContainer` y `SkeletonPage` con `role="status"`.
  - UI-TRV-4.
  - UI-TRV-13p(f).

**P1h · Barra de filtros única del Panel.** Revisor: no.
- **Archivos:** `app/(app)/mantencion/panel/page.tsx`, `page.test.tsx`, `hoy-tab.tsx`; `components/mantencion/panel/looker/filter-bar.tsx`, `filter-bar.test.tsx`, `filter-toggle.tsx`, `cross-filter-row.tsx`, `planning-date-filter.tsx`, `planning-date-filter.test.tsx`, `use-cross-filter.ts`; `components/mantencion/jefatura/panel/panel-equipment-filter.tsx`; `lib/services/mantencion/looker/filter-hrefs.ts`, `lib/services/mantencion/looker/filter-hrefs.test.ts` **(nuevo)**.
- **Hallazgos:**
  - UI-PAN-12: `LookerFilterBar` también en «Hoy»; `tabHref` lleva `equipo`.
  - UI-PAN-10: «Más filtros (N)».
  - UI-PAN-13: estado `pending` con opacidad y `aria-busy`, con utilidades y sin tocar `globals.css`.
  - UI-PAN-35: fuera el pozo `.mant-looker`.
- **Por qué va en la Ola 1:** es la estructura que comparten P2h y P2i.

#### Ola 2: superficies (los 9 paquetes corren en paralelo)

**P2a · Órdenes de trabajo.** Revisor: sí.
- **Archivos:**
  - `components/mantencion/jefatura/ot/`: `ot-action-dialogs.tsx`, `ot-actions.tsx`, `ot-actions.test.tsx`, `ot-aside.tsx`, `ot-sections.tsx`, `ot-labels.ts`, `ot-entry-reading.ts`, `ot-entry-reading.test.ts`, `ot-fixtures.ts` (se edita, pero no se mueve), `ot-format.ts`, `new-ot-sheet.tsx`, `new-ot-sheet.test.tsx`, `edit-ot-sheet.tsx`, `ot-item-list-editor.tsx`, `ot-request-fields.tsx`, `ot-table.tsx`, `ot-table-cards.test.tsx`, `ot-render.test.tsx`, `ot-list-filters.tsx`, `ot-filters.ts`.
  - `app/(app)/mantencion/ot/page.tsx`, `[id]/page.tsx`, `actions.ts`, `actions.test.ts`.
  - `lib/services/mantencion/work-orders/transitions.ts`, `notifications.ts`, `export.ts`, `query.ts`.
  - `lib/__tests__/mantencion-work-orders-pglite.test.ts`, `trinorma-ot-pglite.test.ts`, `mantencion-work-orders-notifications.test.ts`.
- **Partes repartidas:**
  - OT-7p: `ot-sections` y `ot-table` usan `workshopDaysText`, con «(sigue en taller)» en el detalle.
  - OT-8p: `ot-sections` y diálogos con unidad.
  - OT-10p: `dateLabel`/`timeLabel` en los 4 diálogos.
  - OT-11p: `actionTypeText` dice «Sin clasificar» y la ficha rotula lo deducido; `export.ts` sigue con «No informado».
  - OT-14p: diálogos y validación de servidor.
  - OT-23p: `ot-item-list-editor` y diálogos.
  - OT-26p: JSDoc, `formatDate`, `meterName`.
  - IMP-1p: `ot-actions` usa `PdfDownloadButton`.
  - IMP-2p: `ot-sections` y el Excel de OT.
  - NP-11p: botón «Pedir repuestos» hacia `/mantencion/notas-pedido/nueva?ot=<id>`.
  - NP-15p: rótulos «Línea reservada/rechazada/enviada a compra».
  - TRV-2p: `OtTable` y la cabecera con `VehicleIdentity`, con `href` sólo para quien tiene `VEHICLE_FICHA_AREA_PERMISSIONS.mantencion`.
  - TRV-17p: los `autoFocus` de Rechazar y Reabrir.
  - FIC-4p: `ot-table`.
  - FIC-10p: altura del botón en `new-ot-sheet`.
  - FIC-13p: comentario de `new-ot-sheet`.
- **Tests:** OT-2 (conflicto que muestra el cambio), OT-5 (Enter no envía), OT-14 (rechazo en servidor de fechas futuras o anteriores a la etapa previa), OT-24, OT-30 (nombre del asignado), OT-31 (avisa a `mant:ot:manage` de la faena), OT-1 (sin `mant:export` no hay botón).
- **Regla:** no cambiar la firma de nada que exporte `ot-labels.ts`, porque P2c la consume en el impreso.

**P2b · Notas de pedido y Catálogo de repuestos.** Revisor: sí (ADR 0001: NP-1 en modo lectura sin bloqueos nuevos; NP-14 en `shrinkAllocationsForSourceTx`, D19).
- **Archivos:**
  - `components/mantencion/jefatura/notas-pedido/`: `available-part-chips.tsx`, `bulk-lines-bar.tsx`, `bulk-lines-bar.test.tsx`, `conciliation-list.tsx`, `conciliation-list.test.tsx`, `line-progress.tsx`, `new-note-draft.ts`, `new-note-draft.test.ts`, `new-note-form.tsx`, `new-note-form.test.tsx`, `new-note-line-editor.tsx`, `new-note-part-picker.tsx`, `note-header-actions.tsx`, `note-history.tsx`, `note-line-actions.tsx`, `note-line-actions.test.tsx`, `note-lines-select.tsx`, `note-people-line.tsx`, `note-people-line.test.tsx`, `note-reason-dialog.tsx`, `note-status-badge.tsx`, `ot-parts-overview.tsx`, `ot-parts-overview.test.tsx`, `parts-note-detail.tsx`, `parts-note-detail.test.tsx`, `parts-notes-age-chart.tsx`, `parts-notes-age-chart.test.tsx`, `parts-notes-export-button.tsx`, `parts-notes-export-button.test.tsx`, `parts-notes-filters.tsx`, `parts-notes-format.ts`, `parts-notes-inbox.test.tsx`, `parts-notes-table.tsx`, `parts-notes-table.test.tsx`, `record-stock-parts.ts`.
  - `app/(app)/mantencion/notas-pedido/`: `page.tsx`, `page.test.tsx`, `actions.ts`, `actions.test.ts`, `bulk-actions.ts`, `bulk-actions.test.ts`, `[id]/page.tsx`, `[id]/page.test.tsx`, `nueva/page.tsx`, `nueva/page.test.tsx`.
  - `lib/services/mantencion/parts-notes/`: `query.ts`, `transitions.ts`, `inbox.ts`, `list-filters.ts`, `bulk-lines.ts`, `create-manual.ts`, `trail.ts`; `lib/services/mantencion/parts/allocations.ts`, `conciliation.ts`; `lib/services/mantencion/work-queue-sources.ts`; `lib/services/spare-parts-catalog.ts`, `lib/services/stock-reservations.ts`.
  - `docs/mantencion/adr/0001-repuestos-con-stock-y-notas-de-pedido.md`.
  - `lib/__tests__/np-transiciones-pglite.test.ts`, `mantencion-parts-allocations-pglite.test.ts`, `np-consumption-pglite.test.ts`, `np-parts-notes-pglite.test.ts`, `np-lote-lineas-pglite.test.ts`, `np-bandeja-pestanas-pglite.test.ts`, `operational-work-queue-mantencion-pglite.test.ts`, `spare-parts-catalog-pglite.test.ts`.
  - `e2e/notas-pedido-bandeja-lote.spec.ts`, `e2e/notas-pedido-helpers.ts`, `e2e/notas-pedido-bandeja-helpers.ts`.
  - `components/mantencion/repuestos/`: `spare-part-detail-sections.tsx`, `spare-part-detail-sections.test.tsx`, `price-history-section.tsx` **(nuevo)**, `supplier-prices-section.tsx` **(nuevo)**, `spare-parts-catalog-view.tsx`, `spare-parts-catalog-view.test.tsx`, `spare-part-form-sheet.tsx`, `spare-part-form-sheet.test.tsx`; `app/(app)/mantencion/repuestos/[id]/page.tsx`.
- **Partes repartidas:**
  - NP-1, opción B: `getPartsNote` entrega `voidBlocker` y la ficha muestra «Anula primero la solicitud {folio}» con enlace.
  - NP-8p: `INBOX_TAB_LABELS`, el vacío, `statusLabel` de la cola (SQL), D14 del ADR y comentarios. El Panel va en P2i.
  - NP-9p: la parte de jefatura.
  - NP-11p: `nueva?ot=` precarga la OT.
  - NP-15p: el `changeSet` suma campos opcionales.
  - NP-25p: interruptor «detenido» sólo con OT; `create-manual` acepta `equipmentStopped`.
  - NP-26p: `new-note-draft` usa `quantity.ts`.
  - NP-30p: `NoteReasonDialog` pasa a `ConfirmDialog`; `NOTE_REASON_MIN = REASON_MIN_LENGTH`; `transitions.ts` exige 10; se actualiza el ADR.
  - NP-35: la prioridad va junto al código y la columna se llama «Etapa» (ver §4.4-3).
  - TRV-7p: ternarios de unidad en `new-note-draft`.
  - TRV-17p: `note-reason-dialog`.
  - APP-38p: «Cargo a» en `new-note-line-editor`.
  - TRV-2p: tabla, borrador y ficha del repuesto.
- **Tests (PGlite):** NP-14 (recepción de 5, se liberan 2, se anula la recepción: no falla); NP-1; NP-5 (`q` antes de paginar); NP-25; NP-32 (bandera `stale`); NP-8; NP-28 (sin regresión).

**P2c · Registros firmados e impresos.** Revisor: sí.
- **Archivos:**
  - `components/mantencion/jefatura/registros/`: `record-actions.tsx`, `record-actions.test.tsx`, `record-aside.tsx`, `record-sections.tsx`, `record-selection.tsx`, `record-selection.test.tsx`, `records-filters.tsx`, `records-filters.test.tsx`, `records-table.tsx`, `records-render.test.tsx`.
  - `app/(app)/mantencion/registros/page.tsx`, `[id]/page.tsx`, `records-empty.ts`, `records-empty.test.ts`.
  - `app/(print)/mantencion/registros/[id]/print/record-document.tsx`, `record-print-styles.ts`; `app/api/mantencion/registros/[id]/pdf/route.ts`.
  - `app/(print)/mantencion/ot/[id]/print/ot-document.tsx`, `ot-print-styles.ts`; `components/mantencion/jefatura/ot/ot-print.test.tsx`; `app/api/mantencion/ot/[id]/pdf/route.ts`.
  - `lib/services/mantencion/records-query.ts`, `records-filters.ts`, `record-lifecycle.ts`; `lib/mantencion/record-review-batch.ts`, `record-review-batch.test.ts`.
  - `lib/__tests__/mantencion-records-pglite.test.ts`, `mantencion-records-review-batch-pglite.test.ts`; `lib/services/mantencion/records-panel-filters.test.ts`.
- **Partes repartidas:**
  - REG-6p: la pestaña lee `REVIEW_LABEL`.
  - REG-8p…REG-12p: la parte de Registros.
  - REG-10p: `StageTabs historyMode="replace"` y el `SummaryBar` con `replace scroll={false}`.
  - IMP-1p: `record-actions` y las rutas PDF devuelven el error en JSON.
  - IMP-2p e IMP-3p: `ot-document` usa `OT_STAGE_LABELS`, `nextStepText`, `plural`, `daysBetween`.
  - IMP-8, OT-7p: impreso.
  - APP-11p: el enlace «Crear registro corregido» lleva `ot`.
  - HIS-4p: `PeriodControl mode="range"` en Registros.
  - HIS-7p, TRV-2p, TRV-7p, TRV-8p, TRV-17p: la parte de Registros.
- **Tests:** REG-7 (`canAct` y conteo, PGlite); REG-22 (orden por unidad); REG-4 y REG-21 (registros propios excluidos del lote).

**P2d · Historial.** Revisor: sólo si toca `export-history.ts`.
- **Archivos:** `components/mantencion/historial/history-filters.tsx`, `history-filters.test.tsx`, `history-table.tsx`, `history-table.test.tsx`, `history-preview.tsx`, `history-preview.test.tsx`, `history-summary.tsx`, `history-summary.test.tsx`, `work-matrix.tsx`, `work-matrix.test.tsx`, `action-type-badge.tsx`; `components/mantencion/jefatura/registros/historical-import-panel.tsx`, `historical-import-panel.test.tsx`, `historical-link-form.tsx`; `app/(app)/mantencion/registros/historicos/page.tsx`, `forms-responses-view.tsx`, `[id]/page.tsx`, `importar/page.tsx`; `lib/mantencion/history-view.ts`, `history-view.test.ts`; `lib/services/mantencion/export-history.ts`; `lib/__tests__/mantencion-history-export-pglite.test.ts`, `mantencion-historical-import-pglite.test.ts`.
- **Partes repartidas:**
  - HIS-1p: la tabla, la vista previa y la ficha del trabajo usan la lectura que entrega P1f.
  - HIS-3, opción B: «Ver como: Lista | Por equipo | Por mes | Equipos por mes».
  - HIS-4p: segmentado «12 meses | Todo | Rango».
  - HIS-6, opción A: aviso y `ConfirmDialog`.
  - HIS-13: «(inactiva)».
  - HIS-15, opción B: sólo el aviso.
  - HIS-16p: el chip usa `resolvePanelEquipmentInScope`.
  - REG-23, opción A: `overflowFilters`.
  - OT-11p: badge y Excel del Historial con «Sin clasificar».
  - FIC-11p y TRV-8p.

**P2e · Equipos, ficha y dispositivos.** Revisor: sí.
- **Archivos:**
  - `components/mantencion/jefatura/equipos/`: `add-equipment-button.tsx`, `add-equipment-button.test.tsx`, `devices-list.tsx`, `devices-list.test.tsx`, `equipment-detail.test.tsx`, `equipment-detail-view.tsx`, `equipment-detail-view.test.tsx`, `equipment-filters.tsx`, `equipment-filters.test.tsx`, `equipment-form.tsx`, `equipment-form-types.ts`, `equipment-form-errors.test.tsx`, `equipment-form-unit.test.tsx`, `equipment-history-list.tsx`, `equipment-import-panel.tsx`, `equipment-import-preview.tsx`, `equipment-life-section.tsx`, `equipment-parts-card.tsx`, `equipment-parts-card.test.tsx`, `equipment-plan-fields.tsx`, `equipment-plan-form.tsx`, `equipment-prior-preventive-fields.tsx`, `equipment-read-sections.tsx`, `equipment-status-fields.tsx`, `equipment-table.tsx`, `fleet-incorporation-panel.tsx`, `fleet-incorporation-panel.test.tsx`.
  - `components/__tests__/mantencion-equipos-ui.test.tsx`; `components/mantencion/historial/equipment-timeline.tsx`, `equipment-timeline.test.tsx`.
  - `app/(app)/mantencion/equipos/page.tsx`, `equipos/incorporar/page.tsx`, `dispositivos/page.tsx`; `app/(app)/flota/[id]/mantencion/page.tsx`, `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx`, `vehicle-ownership-button.tsx`, `vehicle-edit-button.tsx`.
  - `lib/services/mantencion/equipment.ts`, `equipment-import.ts`, `equipment-history.ts`, `equipment-life.ts`, `fleet.ts`, `fleet-incorporation.ts`, `export-equipment.ts`, `export-equipment.test.ts`, `device-credentials.ts`, `device-groups.ts`, `device-groups.test.ts`, `sync-auth.ts`.
  - `lib/__tests__/mantencion-equipment-pglite.test.ts`, `mantencion-equipment-life-pglite.test.ts`, `mantencion-incorporate-transfer-pglite.test.ts`, `mantencion-sync-http-pglite.test.ts`.
- **Partes repartidas:**
  - FIC-1: sólo texto y `ConfirmDialog`, sin cambiar la semántica.
  - FIC-2: «Ver abiertas (N)» y «Ver cerradas (M)» con `equipo=<id>`.
  - FIC-6: S, (a) y (b).
  - FIC-7, opción B: menú «Editar»; «Más acciones».
  - FIC-12p: usa `vehicleId` (P1f).
  - FIC-8p: `whitespace-nowrap` en la ficha.
  - FIC-4p: `equipment-life-section`.
  - NAV-4, opción B: «Lectura de ingreso a taller» aparte, en `fleet.ts`, sin cambiar qué cuenta como lectura.
  - APP-34p: el 401 de credencial revocada lleva `code: "device_revoked"`.
  - DIS-1: «Desconectar» y las faenas de la persona.
  - EQ-10: la marca se crea sólo si la fila pasa.
  - EQ-11: horas con decimales en el Excel.
  - PAU-6p: `equipment-plan-form`.
  - HIS-1p, HIS-11 (sin enlazar a `/mantencion/ot/nueva`, que no existe), EQ-9p, TRV-2p, TRV-11p.
  - TRV-17p: parte (2), `aria-disabled` en las hojas de la ficha.
- **Tests (PGlite):** EQ-10, EQ-11, DIS-1, APP-34.

**P2f · Pautas y catálogos.** Revisor: sí (CAT-2 escribe `fuel_vehicles.brand`, padrón compartido, con `recordAudit` en la misma transacción).
- **Archivos:** `components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx`, `assign-equipment-list.tsx`, `new-schedule-dialog.tsx`, `schedule-add-system.tsx`, `schedule-brand-rules.tsx`, `schedule-draft-bar.tsx`, `schedule-editor.tsx`, `schedule-intervals-card.tsx`, `schedule-matrix-group.tsx`, `schedule-matrix.tsx`, `schedules-table.tsx`, `schedules-table.test.tsx`; `components/mantencion/jefatura/catalogos/catalog-entry-dialog.tsx`, `catalogs-workbench.tsx`, `catalogs-workbench.test.tsx`; `components/__tests__/mantencion-pautas-ui.test.tsx`, `mantencion-schedule-editor-ui.test.tsx`; `app/(app)/mantencion/pautas/page.tsx`, `pautas/[id]/actions.ts`, `pautas/[id]/actions.test.ts`; `lib/services/mantencion/schedules.ts`, `schedule-assign.ts`, `catalog-admin.ts`; `lib/__tests__/mantencion-schedules-pglite.test.ts`, `mantencion-catalog-admin-pglite.test.ts`, `mantencion-pautas-actions.test.ts`.
- **Partes repartidas:**
  - PAU-8: completo en `schedules.ts`, con el mismo filtro que `listSchedules`. `equipos/page.tsx` sólo como referencia.
  - PAU-9: se envían sólo `added` y `removed`.
  - CAT-2.
  - PAU-6p: `assign-equipment-dialog`.
  - EQ-9p, TRV-2p, TRV-11p.

**P2g · PWA del mecánico y registro desde el PC.** Revisor: sí (`catalog.ts` y `catalog-items.ts`: alcance del catálogo propio y faena actual).
- **Archivos:**
  - `components/mantencion/app/`: `account-sheet.tsx`, `app-login.tsx`, `boot-screens.tsx`, `dialog.tsx`, `done-screen.tsx`, `flow-screen.tsx`, `home-lists.tsx`, `home-screen.tsx`, `mant-app.tsx`, `my-notes-sheet.tsx`, `observation-sheet.tsx`, `ot-entry-form.tsx`, `ot-items.tsx`, `ot-lists.tsx`, `ot-parts-section.tsx`, `ot-sheet.tsx`, `parts-note-form.tsx`, `parts-note-sheet.tsx`, `pauta-box.tsx`, `photo-slot.tsx`, `step-fotos.tsx`, `step-lectura.tsx`, `step-pauta.tsx`, `step-revisar.tsx`, `step-trabajo.tsx`, `trabajo-jobs.tsx`, `trabajo-parts.tsx`, `use-correction-link.ts`, `use-device-data.ts`, `use-mant-runtime.ts`.
  - `components/mantencion/app/__tests__/`: `mant-app.test.tsx`, `ot-ui.test.tsx`, `my-notes.test.tsx`, `home-lists.test.tsx`, `flow-lote2.test.tsx`, `parts-note.test.tsx`, `pin-pad.test.tsx`, `sheet-dirty.test.tsx`, `app-login.test.tsx`.
  - `components/mantencion/jefatura/ot/record/`: `ot-record-sheet.tsx`, `ot-record-sheet.test.tsx`, `record-step-lectura.tsx`, `record-step-trabajo.tsx`, `record-step-fotos-revisar.tsx`.
  - `lib/mantencion/client/`: `accounts.ts`, `api.ts`, `catalog-sync.ts`, `drafts.ts`, `flow-record.ts`, `flow-types.ts`, `flow-validate.ts`, `freshness.ts`, `home-model.ts`, `ot-model.ts`, `parts-notes-model.ts`, `photo-store.ts`, `pwa.ts`, `queue.ts`, `sync-engine.ts`, `fleet-view.ts`, `sync-labels.ts` **(nuevo)**.
  - `lib/mantencion/client/__tests__/`: `flow.test.ts`, `freshness.test.ts`, `ot-model.test.ts`, `parts-notes-model.test.ts`, `queue-sync.test.ts`, `pin-accounts.test.ts`, `sent-reflected.test.ts`.
  - `lib/mantencion/contracts.ts`, `lib/mantencion/__tests__/contracts.test.ts`.
  - `lib/services/mantencion/catalog.ts`, `lib/services/mantencion/work-orders/catalog-items.ts`; `lib/__tests__/mantencion-work-orders-sync-pglite.test.ts`, `mantencion-sync-catalog-pglite.test.ts`.
  - `app/(mecanico)/mant-app.css`, `app/(mecanico)/mant-screens.css`.
- **Partes repartidas:**
  - APP-5: «Por enviar» y `sync-labels.ts`.
  - APP-11p: `workOrderId` en `CatalogOwnRecord` y `CorrectionLink` (`ot=`), con su parte en `catalog.ts`.
  - APP-12: `outOfWorksite` según la faena actual.
  - APP-34p: `api.ts` distingue `device_revoked` y muestra `Revoked`.
  - APP-28: cliente, sin servidor.
  - APP-38p: «Cargo a».
  - OT-9, OT-25.
  - OT-8p, OT-14p, OT-23p: la parte de la app y del registro desde el PC.
  - IMP-2p: `ot-items` y `ot-sheet`.
  - NP-9p, NP-25p.
  - NP-26p: decimales sólo en unidades fraccionables y la vista previa; `partsNoteSchema`.
  - TRV-7p: ambos lados consumen `flow-text.ts`; se borra `otKindText`.
  - TRV-2p: `record-step-lectura`.
  - FIC-8p: `home-lists`.

**P2h · Panel: Planificación, Correctivo y Preventivo.** Revisor: sí.
- **Archivos:**
  - `components/mantencion/panel/looker/`: `checklist-matrix.tsx`, `compliance-bar.tsx`, `corrective-panel.tsx`, `corrective-panel.test.tsx`, `corrective-table.tsx`, `cross-filter-bars.tsx`, `cross-filter-bars.test.tsx`, `equipment-cell.tsx`, `equipment-check-sheet.tsx`, `equipment-check-sheet.test.tsx`, `filter-bar.tsx`, `filter-bar.test.tsx`, `planning-date-filter.tsx`, `planning-date-filter.test.tsx`, `panel-tabs.tsx`, `panel-tabs.test.tsx`, `planning-summary.tsx`, `planning-tables.tsx`, `preventive-panel.tsx`, `preventive-tables.tsx`, `remaining-bars.tsx`.
  - `lib/services/mantencion/looker/`: `corrective-summary.ts`, `corrective-union.ts`, `export-filters.ts`, `export-planning.ts`, `filter-chips.ts`, `filter-hrefs.ts`, `filters.ts`, `filters.test.ts`, `planning.ts` (sin tocar `toPlanningRow`), `planning.test.ts`, `planning-rules.ts`, `preventive-checks.ts`, `preventive-matrix.ts`, `preventive-summary.ts`, `preventive-summary.test.ts`, `resolve.ts`, `work-data.ts`, `work-data.test.ts`, `export.test.ts`, `looker-pglite.test.ts`, `looker-export-pglite.test.ts`.
  - `app/(app)/mantencion/panel/planificacion-tab.tsx`, `planificacion-tab.test.tsx`, `correctivo-tab.tsx`, `correctivo-tab.test.tsx`, `preventivo-tab.tsx`, `preventivo-tab.test.tsx`, `looker-export-action.ts`, `looker-export-action.test.ts`.
  - `components/charts/hours-records-combo-chart.tsx`, `monthly-work-chart.tsx`, `monthly-compliance-chart.tsx`; `qa/reports/mantencion-panel-reajuste-2026-11-27.md`.
- **Partes repartidas:**
  - PAN-1, opción mixta: las vencidas entran siempre; fila «Sin fecha estimada (N)»; sólo en `matchesDateRange` y `buildPlanningData`.
  - PAN-3p, opción B: sin mención al GPS en la pantalla ni en el Excel.
  - PAN-5p: atajo «Próximos 7 días».
  - PAN-7p: «Horas hombre».
  - PAN-9p: tiras accionables y filtro cruzado `x_foto`.
  - PAN-15: «62 % · 40 pautas»; con menos de 3, «Pocas pautas».
  - PAN-17p: barras por tono con el borde `--mant-orange-edge`; leyenda de tres colores.
  - PAN-20p: `resolve.ts`.
  - PAN-23: ver §4.4-1.
  - PAN-41p: retiro el 01-03-2027.
  - PAN-42p: `BarRankingChart` en Correctivo y Preventivo.
  - PAN-44: 15 más críticos con «Ver todos».
  - TRV-5: «faltan / pasada por / ya corresponde».
  - TRV-11p: `filter-bar`.
  - TRV-2p, TRV-7p.

**P2i · Panel: Hoy, informe y exportación.** Revisor: sí (PAN-39 exige `prevention:inspections:view`, que ya existe; PAN-43 reconstruye el libro en servidor con el alcance de quien exporta).
- **Archivos:** `app/(app)/mantencion/panel/page.tsx`, `page.test.tsx`, `hoy-tab.tsx`, `loading.tsx`, `trinorma-sections.tsx`, `trinorma-sections.test.tsx`, `indicators-sections.tsx`, `indicators-sections.test.tsx`, `indicators-charts.tsx`, `indicators-charts.test.tsx`, `reporte-equipos-section.tsx`, `reporte-equipos-section.test.tsx`, `actions.ts`, `actions.test.ts`; `components/mantencion/jefatura/panel/panel-today.tsx`, `panel-export.tsx`, `panel-render.test.tsx`, `panel-equipment-filter.tsx`; `lib/services/mantencion/panel.ts`, `indicators.ts`, `indicators.test.ts`, `indicators-pglite.test.ts`; `app/(print)/mantencion/informe/informe-document.tsx`, `informe.test.tsx`, `pdf/route.ts`.
- **Partes repartidas:**
  - PAN-5p: «Vencen en 7 días» reemplaza a las notas en la franja; `loadPautaState` suma km y h.
  - PAN-8p, PAN-9p, PAN-21p: textos y enlaces de las secciones de Hoy.
  - PAN-19p y PAN-20p: `hoy-tab` y `panel.ts`, con «(inactiva)».
  - PAN-36: el eje se corrige en el gráfico, sin tocar `lib/indicators/period.ts`.
  - PAN-38, PAN-43, PAN-27.
  - IMP-1p y TRV-10p: `PdfDownloadButton` con `FilePdf`, en `panel-export` y `informe/pdf/route.ts`.
  - IMP-7.
  - OT-11p: `indicators-charts`.
  - NP-8p: `panel-today`.
  - PAN-3p: el informe.

#### Ola 2b: guardas (una vez integrada la Ola 2)

**P2z · UI-TRV-13p (b, c, d, e).** Revisor: no.
- **Archivos:** `components/__tests__/chart-guard.test.ts`, `components/__tests__/modal-alto-estable.test.ts`, `components/__tests__/mantencion-colores-literales.test.ts` **(nuevo)**, `components/__tests__/mantencion-paridad-estados.test.ts` **(nuevo)**, `e2e/accessibility-targets.ts`, `e2e/accessibility-targets.test.ts`.
- **Qué agrega:**
  - (b) `chart-guard` también sobre `components/mantencion/panel/looker/`.
  - (c) Un test, no una regla de eslint, para no tocar `eslint.config.mjs`: sin hex ni `oklch(` en `jefatura/**` y sin `style=` con hex en `app/**`.
  - (d) Paridad de las claves de `OT_STATUS_TONES` con las clases de la PWA, y de `NOTE_STATUS_TEXT` con la app.
  - (e) Objetivos de axe para las seis fichas.
- **Por qué va aquí:** protege el refactor de la Ola 3.

#### Ola 3: UI-TRV-6 (paquete propio, en cuatro sub-paquetes paralelos con archivos exclusivos)

Primero se vuelve a medir `wc -l` sobre el código de Mantención (`components/mantencion`, `app/(app)/mantencion`, `app/(mecanico)`, `app/(print)/mantencion`, `app/api/mantencion`, `lib/mantencion`, `lib/services/mantencion`). Todo archivo de más de 500 líneas pasa al sub-paquete de su directorio. No cambia ningún comportamiento ni ningún test de aserción; sólo se mueven archivos y se ajustan imports. Cada archivo original queda como índice con reexportes.

- **P3a · OT.** Revisor: sí (orden de bloqueo y `recordAudit` intactos en `transitions`).
  - `components/mantencion/jefatura/ot/ot-action-dialogs.tsx` queda como índice; los diálogos van a `ot-action-dialogs/` **(nuevo)**, con un archivo por diálogo más `use-ot-action.ts`, `parts.tsx` y `ot-labor-hours.ts`.
  - `ot-actions.tsx` recibe props agrupadas (`detail` recortado o `execution`/`request`/`permissions`); se toca también `app/(app)/mantencion/ot/[id]/page.tsx`.
  - `ot-actions.test.tsx` (779 líneas) y `ot-render.test.tsx` (549) se dividen.
  - `ot-fixtures.ts` pasa a `components/mantencion/jefatura/ot/__tests__/ot-fixtures.ts` (UI-OT-26p), con los imports de `ot-print.test.tsx`, `ot-actions.test.tsx`, `ot-render.test.tsx` y `ot-table-cards.test.tsx`.
  - `lib/services/mantencion/work-orders/transitions.ts` (817) se divide en `transitions/` **(nuevo)**: ingreso, salida, recepción, anulación.
  - `work-orders/query.ts` (511).
- **P3b · Servicios.** Revisor: sí.
  - `lib/services/mantencion/maintenance-work.ts` (904) se divide en `work-sources/` **(nuevo)**: `loadHistoricalRows`, `loadOrderRows`, `loadRecordRows`, con `summarizeMaintenanceWork` aparte.
  - `equipment-resolve.ts` (751), `consolidated-import.ts` (747), `equipment.ts` (705), `consolidated-workbook.ts` (686), `equipment-import.ts` (637), `indicators.ts` (557).
  - `lib/services/mantencion/looker/looker-pglite.test.ts` (549).
- **P3c · PWA y contratos.**
  - `lib/mantencion/contracts.ts` (656).
  - `lib/mantencion/client/ot-model.ts` se divide y suma `ot-parts-model.ts` **(nuevo)**.
  - `components/mantencion/app/__tests__/mant-app.test.tsx` (528) se divide por tema.
  - `components/mantencion/jefatura/notas-pedido/parts-note-detail.test.tsx` (514).
- **P3d · Panel.**
  - `app/(app)/mantencion/panel/indicators-sections.tsx` (546) pasa a un archivo por pregunta, con `indicators-sections.test.tsx`.
  - UI-HIS-14: `WorkTypeChart` sale de `indicators-charts.tsx` a `components/charts/work-type-chart.tsx` **(nuevo)**, con el import de `components/mantencion/historial/history-summary.tsx`.

### 4.3 Contratos entre olas

**C1. Lectura.** P1e la entrega en `lib/mantencion/format.ts`; la usan la app, el registro desde el PC y los diálogos de OT.
```ts
export function readingFromTyping(previousStored: string, next: string): string
// Devuelve el nuevo `stored`. Si `next` empieza con parseReadingInput(previousStored).text (y no era inválido),
// parsea previousStored + resto; si no, parseReadingInput(next).stored. Pegar o editar en medio sigue marcando `invalid`.
```

**C2. Cantidades es-CL** (un solo parser para la PWA y el PC). P1d lo entrega en `lib/mantencion/quantity.ts`, un módulo puro que se puede usar en el cliente.
```ts
export const QUANTITY_MAX = 100_000
export function parseQuantity(text: string): number | null   // movida tal cual desde new-note-draft (reexportada allí): >0, ≤100.000, ≤2 decimales, «1.500»=1500, «1,5»=1,5
export function quantityIssue(text: string, unit?: string | null): "vacia" | "invalida" | "decimales" | "entera" | null // "entera" si requiresWholeQuantity(unit) y no es entero
export function formatQuantity(value: number): string        // «1,5», «1.500»
export function quantityPreview(value: number, unit?: string | null): string // «1,5 litros»
// parts-notes-format.ts conserva: parseQty(text: string): number  = parseQuantity(text) ?? 0 ; qtyInputText sin cambio
```

**C3. Estado de la nota de pedido.** Es la fuente única; P1d la entrega en `lib/mantencion/parts-note-status.ts`, y `parts-notes-format.ts` la reexporta con los mismos nombres. Exporta `NOTE_STATUS_TEXT`, `NOTE_STATUS_TONE: Record<PartsNoteStatus, "signal"|"info"|"success"|"danger"|"neutral">`, `NOTE_STATUS_DETAIL` (la frase de la app), `LINE_STAGE_TEXT` y `PARTIAL_ARRIVAL_TEXT = "Llegó una parte"`.

| Estado | Texto (pantalla, app, impreso y Excel) | Tono |
|---|---|---|
| enviada | Enviada | signal (naranja) |
| aceptada | Aceptada | signal (UI-NP-13 (3)) |
| en_espera | En espera | neutral |
| en_gestion | Por resolver (UI-NP-33 A con UI-NP-8) | signal (UI-NP-13 (3)) |
| en_compra | En compra | info |
| recibida_parcial | Llegó una parte (UI-NP-13 (1) B) | info (UI-NP-10) |
| cerrada | Cerrada | neutral (corrección de UI-NP-13; confirmar, §4.4-3) |
| rechazada | Rechazada | danger |
| anulada | Anulada | neutral (UI-NP-13 (2) A) |

Etapa de la línea: Pedido (signal), En compra (info), Reservado (success) o «En la faena» sin OT. Con llegada parcial dice «Llegó una parte» (info).

**C4. Estado de la OT.** No cambia: `OT_STATUS_LABELS` y `OT_STATUS_TONES` de `lib/mantencion/work-order-states.ts` (Por asignar = outline, Asignada = default, En taller = warning, Por recibir = warning, Por conformidad = default, Cerrada = success, Anulada = danger). P1c entrega las clases CSS de la PWA `.dtag.t-default|t-outline|t-warning|t-success|t-danger|t-signal|t-info|t-neutral`. P2g las usa como `` className={`dtag t-${OT_STATUS_TONES[s]}`} ``, y lo mismo con `NOTE_STATUS_TONE`.

**C5. Rótulos de la OT.** P1e los entrega en `work-order-states.ts`, `ot-labels.ts` y `format.ts`.
- `OT_STAGE_LABELS` contiene «Salida de taller», «Entrega estimada», «Conformidad en faena» y, para el talonario impreso, `conformityPaper: "Conformidad en faena (Recepción en faena)"`. El resto de los rótulos de etapa se toman literales de `ot-sections.tsx`. Ya no se usa «Fec.».
- `workshopDaysText(days: number | null, state: { exited: boolean }): string` devuelve «—», «Mismo día», «Desde hoy» o «N días». El detalle y el impreso agregan « (sigue en taller)» cuando la OT está `en_ejecucion`.
- `nextStepText` vive en `ot-labels.ts`.
- `formatHours(h)` muestra hasta 2 decimales («1,25 h»). `laborHoursText(null)` devuelve «—».
- Tipo de acción: «Sin clasificar» en pantalla, Panel e Historial; «No informado» sólo en el Excel de OT (`ACTION_TYPE_LABELS_EXPORT`). Lo deducido dice «Correctiva (según la casilla Reparación)».
- `UNIT_OPTIONS` y `unitLabel(unit)` están en `format.ts`.

**C6. Textos canónicos** (iguales en pantalla, app, impresos y Excel):

| Dónde | Texto |
|---|---|
| Registro por revisar | `REVIEW_LABEL.pendiente` = «Por revisar» |
| Cola de notas | «Por resolver», en la pestaña (`?estado=por_revisar` no cambia), el vacío, el Panel y «Mis pendientes» |
| Menú lateral | «N notas por resolver que te tocan a ti» / «N registros por revisar de tus faenas», como `title` y `aria-label` |
| Lo pendiente en la PWA | «Por enviar» / «Enviando…» / «Enviado» / «Falta entrar» / «Rechazado» (`lib/mantencion/client/sync-labels.ts`, P2g) |
| Faena cerrada | «(inactiva)» |
| Planificación | «Sin cálculo» (con «sin pauta, lectura o preventiva»); «faltan N km» / «pasada por N km» / «ya corresponde»; atajo «Próximos 7 días» |
| Panel | «Horas hombre»; cifra de Hoy «Vencen en 7 días» |
| Menú | «Marcas, talleres y tipos» |
| «Más filtros» | «Listo» |
| Dispositivos | «Desconectar» |
| Formularios | «Cargo a» |

**C7. Primitivas** (P1a, P1b, P1g; todos los cambios son aditivos y opcionales):
```ts
// components/ui/date-time-picker.tsx
dateLabel?: string; timeLabel?: string   // por defecto "Fecha" / "Hora"; envuelve en role="group" con el aria-labelledby de Field; la fecha usa `id`
// components/ui/confirm-dialog.tsx
children?: React.ReactNode               // entre la descripción y el motivo; umbral = REASON_MIN_LENGTH (10)
// components/ui/stage-tabs.tsx
historyMode?: "push" | "replace"         // por defecto "push"
// components/ui/export-button.tsx (ExportLink)
icon?: React.ComponentType<{ className?: string }> // por defecto EXPORT_ICON
// components/ui/pdf-download-button.tsx ("use client")
export function PdfDownloadButton(p: { href: string; label?: string /*"Descargar PDF"*/; pendingLabel?: string /*"Generando…"*/;
  ariaLabel?: string; fileName?: string; variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; className?: string }): JSX.Element
// error: lee JSON { error?: string } y hace toast.error(mensaje ?? "No se pudo generar el PDF. Inténtalo de nuevo."); ícono FilePdf
// components/charts/bar-ranking-chart.tsx
selectedKey?: string | null; linkMode?: "push" | "replace" // con "replace", Link replace scroll={false}
// components/ui/skeleton.tsx: SkeletonPage suma role="status", aria-busy y «Cargando…» sr-only
// Badge variant="signal" lleva el aro de 1,5 px
```

**C8. Tokens** (P1c): `.mant-looker` conserva `--mant-green` y `--mant-orange` (#f39200, sólo como relleno) y suma `--mant-orange-edge` (borde ≥3:1). P1c borra `--mant-bg` y P1h quita su uso en la misma ola. `.mant` queda con `--am: #ffd51e` y suma `--rj`, `--rjt`, `--pn`, `--pnt`; `--err` queda unificado.

**C9. Datos** (P1f; los campos nuevos son aditivos):
```ts
// lib/services/mantencion/maintenance-work.ts
interface MaintenanceWorkRow { /* … */ vehicleCode: string | null; vehiclePlate: string | null; vehicleType: string | null }
interface MaintenanceWorkDetail { /* … */ reading: string | null /* «40.312 km» o texto original */; readingWithoutUnit: boolean }
interface MaintenanceWorkSummary { /* … */ workshopDaysInPeriod: number | null } // row.workshopDays NO cambia de semántica
interface ScheduleComplianceStats { /* … */ countedUntil: string | null }   // FORMS_LAST_COUNTED_DATE si el período cruza el corte
export async function resolvePanelEquipmentInScope(viewer: MantViewer, vehicleId: string | undefined):
  Promise<(PanelEquipment & { currentWorksiteId: string }) | null>         // la de siempre (resolvePanelEquipment) se conserva
// lib/services/mantencion/work-orders/query.ts
listWorkOrderEquipmentOptions(viewer, options?: { vehicleId?: string })   // filtro en SQL
```

**C10. URL y API entre paquetes de la Ola 2:**
- Lista de OT: `/mantencion/ot?estado=<pestaña>&equipo=<vehicleId>` (ya existe).
- Nueva nota: `/mantencion/notas-pedido/nueva?ot=<id>`; P2b la precarga.
- Corrección: `/m/mantencion?corregir=<recordId>&ot=<workOrderId>`; la arma P2c y la lee P2g.
- Incorporar: `/mantencion/equipos/incorporar?vehiculo=<id>`.
- Historial: `tipo`, `periodo`, `desde`, `hasta`, `faena` y `equipo` conservan su nombre. Registros: `tipo=P`, `equipo`.
- `filter-hrefs.ts`: P2h no cambia firmas existentes, porque P2i las usa en el enlace de «Vencen en 7 días».
- 401 de sincronización con credencial revocada: `{ code: "device_revoked", message }`; sesión vencida: `{ code: "session_expired", message }`. Lo produce P2e y lo consume P2g.
- `changeSet` de los eventos de nota en la OT (UI-NP-15): P2b suma, si faltan, `itemDescription`, `quantity`, `noteCode` y `noteId`. P2a los lee con respaldo.

**C11. Firmas congeladas en la Ola 2:**
- Exportaciones de `ot-labels.ts` (P2a), porque las usa el impreso de P2c.
- `NoteStatusBadge` y su ruta, porque la usa P2e.
- Props de `EquipmentCell`: sólo se agrega `type?`.
- En P2i, el nombre `PanelPdfLink` se conserva, ahora implementado con `PdfDownloadButton`.

### 4.4 Choques con las condiciones y hallazgos sin archivo propio (con propuesta)

1. **UI-PAN-23 contra la condición 3 (no tocar `toPlanningRow`).** La corrección pide quitar `outOfRange` de `toPlanningRow` y de `PlanningRow`. Propuesta: no tocar ni la función ni el tipo; dejar de leer `outOfRange` en `export-planning.ts` y `export-filters.ts`, quitar la «Observación» y la nota del Excel, y dejar el campo muerto para el plan de hitos.
2. **UI-PAN-1 y la condición 3.** Se cambia sólo el filtrado (`matchesDateRange`) y el conteo (`buildPlanningData`), no el cálculo (`planning-estimate.ts`, `toPlanningRow`).
3. **UI-NP-13, UI-NP-33 y UI-NP-35 se contradicen en tono y rótulo.** El mockup de UI-NP-35 y UI-NP-33 pinta los estados en gris y llama «Resolviendo» a `en_gestion`. Las respuestas explícitas del plan dicen naranja para «En gestión» y «Aceptada» (UI-NP-13 (3)) y que la insignia toma el nombre de la pestaña, «Por resolver» (UI-NP-33 A). Propuesta (C3): mandan las respuestas explícitas, y de UI-NP-35 se aplica la prioridad junto al código y la columna «Etapa». Falta confirmar dos cosas: el tono de `cerrada` (neutral, según la corrección, o verde) y si la columna «Etapa» de la cola muestra «Resolviendo» como en el mockup.
4. **UI-IMP-2 (2) depende de `docs/mantencion/referencias/orden-trabajo-mantencion-32401.heic`.** Un agente no puede leer el HEIC de forma confiable. Propuesta: el orquestador o el usuario lo mira antes de la Ola 2; mientras tanto rige la opción B («Sí/No» en todas partes).
5. **UI-APP-5:** «Rechazado» (la plataforma no aceptó el envío) convive en la app con «Rechazada» (jefatura rechazó la nota). Propuesta: mantener el rótulo y que la frase de detalle diga la causa.
6. **UI-FIC-8:** se descarta el arreglo de raíz (espacio de no ruptura U+00A0 en `formatReading`). Cambiaría el texto de Excel y PDF y unas 20 pruebas de otros paquetes. Va `whitespace-nowrap` en la ficha (P2e) y en la app (P2g).
7. **UI-REG-10:** cambiar `StageTabs` a `replace` por defecto alteraría el botón «atrás» en Solicitudes, Compras, CAPA y otros módulos. Se agrega la prop `historyMode`, con «push» por defecto, y Mantención pasa «replace».
8. **UI-PAU-2 y UI-PAU-9** tocan los mismos archivos. PAU-9 no es de integridad según la condición 1; queda en P2f, sobre lo integrado de P0b.
9. **UI-HIS-14 y el traslado de fixtures de UI-OT-26 pasan a la Ola 3.** Mover archivos en la Ola 2 rompería imports de otros paquetes paralelos (`history-summary` de P2d importa desde `indicators-charts` de P2i; `ot-print.test` de P2c importa `ot-fixtures` de P2a).
10. **UI-TRV-13 se reparte:** (a) en P1c, (f) en P1g, y (b) a (e) en P2z. Así ninguna guarda falla sobre código que otro paquete paralelo todavía no corrige.
11. **UI-APP-9 y UI-APP-10:** UI-APP-10 propone `--ord` para el borde de «No realizado» y UI-APP-9 pide borrar `--ort`, `--ord` y `--gl`. P1c elige uno de los nuevos (`--pnt`) o conserva `--ord`, y lo deja escrito en `DESIGN.md`.
12. **UI-CAT-2** escribe en `fuel_vehicles.brand`, el padrón compartido con Flota. Va sin esquema y con `recordAudit` en la misma transacción. Requiere revisor.
13. **UI-PAN-39** puede ocultar «Reportes de equipos» a roles de Mantención sin permiso de Inspecciones. Es lo decidido; si hace falta, el permiso se otorga por rol fuera de esta fase.
14. **UI-HIS-11 y UI-NP-11:** no existe `/mantencion/ot/nueva`. El vacío de la hoja de vida abre la hoja «Crear orden de trabajo» de la ficha. «Pedir repuestos» apunta a `/mantencion/notas-pedido/nueva?ot=`, que sí existe.
15. **Archivos citados que no existen** y que crean sus dueños:
    - `error.tsx`: P1g.
    - `use-ot-action.ts`, `parts.tsx`, `ot-labor-hours.ts`, `ot-parts-model.ts`: P3a y P3c.
    - `price-history-section.tsx`, `supplier-prices-section.tsx`: P2b, UI-REP-3.
16. **Archivos citados sólo como referencia**, sin dueño y que nadie edita:
    - `lib/mantencion/status.ts`, `lib/mantencion/schedule.ts`, `lib/utils.ts`, `lib/validation/reason-thresholds.ts`, `lib/hooks/use-operation.ts`, `lib/indicators/period.ts`, `lib/mantencion/queue-owners.ts`, `lib/services/mantencion/parts-notes/badge-count.ts`, `lib/services/operational-work-queue.ts`, `lib/services/mantencion/consolidated-workbook.ts` (fuera de P3b), `lib/services/mantencion/records-create-validate.ts`.
    - `components/ui/period-control.tsx`, `checkbox.tsx` (UI-NP-19 y UI-REG-16 usan un envoltorio de 44 px en el consumidor), `responsive-data-list.tsx`, `header-signals.tsx`, `summary-bar-stat-cell.tsx`; `components/export-dialog.tsx`, `components/dashboard/dashboard-section.tsx`, `components/charts/bullet-bar.tsx`.
    - `app/(app)/error.tsx`, `app/global-error.tsx`, `app/(app)/layout.tsx`, `app/(print)/entregas/[id]/print/print-trigger.tsx`.
    - `components/AGENTS.md`, `app/AGENTS.md`, `app/(app)/AGENTS.md`: UI-REG-23 y UI-HIS-4 van con la opción A, sin cambio de reglas.
    - Los consumidores de `DateTimePicker` en Combustibles y Prevención (`otro-dia.tsx`, `cycle-workbench.tsx`, `plan-detail.tsx`, `cgrd-workbench.tsx`, `re20/fields.tsx`): sólo se verifican.
17. **Ningún paquete crea permisos.** UI-NAV-1, UI-NP-29, UI-NAV-2 y UI-PAN-39 sólo usan permisos existentes. Si un implementador encuentra que necesita uno, se detiene.

### 4.5 Puertas de verificación (proporcional)

**Dentro de cada paquete** (implementador y revisor): `npx vitest run <tests del paquete>`. En una sola invocación aparte, las PGlite del paquete: `npx vitest run --config vitest.pglite.config.ts <suites listadas en su ficha>`. No se corren typecheck, lint ni suites completas.

**Al integrar cada ola** (orquestador, una vez por ola): `npm run typecheck` y `npm run lint` sobre la rama integrada, más `npx vitest run` de los tests tocados en la ola, en una sola invocación. Hace falta porque la ola siguiente se construye encima.

**Al final, sobre la rama con las Olas 0 a 3 integradas** (una sola vez):
1. `npm run typecheck` y `npm run lint`.
2. Vitest del módulo y de las guardas de UI:
   `npx vitest run --config vitest.non-pglite.config.ts components/mantencion "app/(app)/mantencion" "app/(mecanico)" "app/(print)/mantencion" lib/mantencion lib/services/mantencion components/__tests__ components/ui components/layout components/charts lib/__tests__/navigation.test.ts lib/__tests__/mantencion-work-orders-notifications.test.ts lib/__tests__/mantencion-pautas-actions.test.ts`
3. PGlite sólo de las suites afectadas, en una invocación:
   - `lib/__tests__/`: mantencion-equipment, mantencion-equipo-nuevo-en-flota, mantencion-pautas-alcance, mantencion-incorporate-transfer, mantencion-equipment-life, mantencion-sync-http, mantencion-history, mantencion-trabajos-corte, mantencion-trabajos-panel, mantencion-ot-opciones-equipo, mantencion-history-export, mantencion-historical-import, mantencion-records, mantencion-records-review-batch, mantencion-work-orders, trinorma-ot, mantencion-work-orders-sync, mantencion-sync-catalog, mantencion-schedules, mantencion-catalog-admin, np-transiciones, np-bandeja-export, np-estados-historial, np-bandeja-pestanas, np-consumption, np-parts-notes, np-lote-lineas, mantencion-parts-allocations, operational-work-queue-mantencion, spare-parts-catalog. Todas con sufijo `-pglite.test.ts`.
   - `lib/services/mantencion/looker/looker-pglite.test.ts`, `lib/services/mantencion/looker/looker-export-pglite.test.ts`, `lib/services/mantencion/indicators-pglite.test.ts`.
4. E2E sólo de Mantención, en un worktree desechable con build de producción y base y puerto propios:
   `git worktree add ../bodega-e2e-ui ui/mantencion-2026-11-29 && cd ../bodega-e2e-ui && npm ci && E2E_POSTGRES_CONTAINER=bodega-e2e-ui-pg E2E_POSTGRES_PORT=55442 E2E_PORT=3117 bash scripts/run-e2e.sh <specs>`
   - `e2e/start-server.sh` hace `npm run build`.
   - El puerto propio es obligatorio porque `playwright.config.ts` usa `reuseExistingServer: true` y, si no, se engancha al servidor de otro árbol.
   - **Núcleo, se corre en local** (aprox. 30–40 min con 1 worker; avisar antes de lanzarlo): `mantencion-1-app.spec.ts`, `mantencion-2-jefatura.spec.ts`, `mantencion-3a-equipos.spec.ts`, `mantencion-3b-pautas.spec.ts`, `mantencion-3c-incorporar-flota.spec.ts`, `mantencion-5-ot.spec.ts`, `notas-pedido-ciclo.spec.ts`, `notas-pedido-bandeja-lote.spec.ts`, `mantencion-historial.spec.ts`, `mantencion-panel-looker-flujo.spec.ts`, `indicadores-mantencion.spec.ts`, `navegacion-por-rol.spec.ts`, `pdtp-objetivos.spec.ts` (por el rótulo «Listo»).
   - **Ampliado, lo cubre el CI:** `mantencion-4-permisos`, `mantencion-historico`, `mantencion-panel-looker`, `mantencion-panel-looker-export`, `mantencion-panel-looker-cobertura`, `ot-repuestos`, `notas-pedido`, `notas-pedido-ciclo-consumo`, `notas-pedido-ciclo-negativos`, `pendientes-mantencion`, `repuestos-catalogo`, `ficha-vehiculo`, `control-operacional-navegacion`, `keyboard-navigation`, `accessibility`.
5. El cierre dice qué se verificó en local y que el resto (test:fast, PGlite en dos shards y E2E completa) lo corre el CI antes del deploy.

### Archivos críticos para la implementación
- `lib/mantencion/format.ts` y `lib/mantencion/parts-note-status.ts` (nuevo): fuentes únicas de lectura, horas y estados.
- `components/mantencion/jefatura/ot/ot-action-dialogs.tsx`: el archivo más caliente; pasa por P1e, P2a y P3a.
- `lib/services/mantencion/maintenance-work.ts`: el contrato de datos de Hoy, el Historial y la hoja de vida (P1f, P3b).
- `app/(mecanico)/mant-app.css`: tokens y tipografía de la PWA (P1c, P2g).
- `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts`: vocabulario y parser de notas (P1d, P2b).


## 5. Decisiones del orquestador sobre los choques de §4.4

- **UI-NP-13, UI-NP-33 y UI-NP-35:** mandan las respuestas explícitas de §2.
  - «Aceptada» y «En gestión» van en naranja (UI-NP-13 (3)).
  - La insignia toma el nombre de la pestaña, «Por resolver» (UI-NP-33 A).
  - De UI-NP-35 sólo se aplica la prioridad junto al código: «Equipo detenido» y «Urgente» con ícono y texto, sin píldora.
  - La columna sigue llamándose «Estado». «Etapa» con valor «Por resolver» repetiría la cola, que es justo lo que UI-NP-35 quería evitar.
  - El mockup («Resolviendo», en gris) queda superado en este punto.
- **UI-IMP-2 (2):** en esta máquina no hay herramienta para decodificar `orden-trabajo-mantencion-32401.heic`. Rige la opción B, «Sí/No» en todas partes, como indica §2 cuando no se puede contrastar. Si el usuario confirma que el talonario dice «SÍ/NO», se cambia en un paquete aparte.
- **UI-PAN-23:** se acepta la propuesta 1. No se toca `toPlanningRow` ni `PlanningRow`; sólo dejan de leerse en el Excel.
- **Resto de §4.4:** se aceptan las propuestas tal como están escritas.
- **Commits:** cada paquete trabaja en su worktree (`.claude/worktrees/<paquete>`, rama `ui/mant-<paquete>`) sobre la punta de la rama de trabajo al comenzar su ola. Tras la revisión, el orquestador hace un commit por paquete, con los IDs en el mensaje, y lo integra en `ui/mantencion-2026-11-29` en el orden de §4.1.

## 6. Ajustes a los contratos y al reparto, surgidos en la Ola 1

- **C7 (`DateTimePicker`):** se mantiene el esquema de id `${id}-date` / `${id}-time`, porque cambiarlo rompía Combustibles, Prevención y dos E2E. Para cerrar UI-OT-10, P2a pone en `ot-action-dialogs.tsx` `htmlFor="ot-entry-at-date"`, `ot-exit-at-date` y `ot-receipt-at-date` (y el de conformidad), y pasa `dateLabel` y `timeLabel` («Fecha de ingreso» y «Hora de ingreso», etc.).
- **UI-TRV-16:** P1g hizo la elipsis del breadcrumb. La parte «Más acciones» va en P2a (ficha de la OT) y en P2e (ficha del equipo, junto con UI-FIC-7 B).
- **UI-APP-24:** P1c hizo `.sheet-stable` de 44 rem. El botón «Cerrar» en la cabecera de `Sheet` de la app va en P2g, incluido el ajuste de `equipment-history.test.tsx`, `ot-ui.test.tsx` y `sheet-dirty.test.tsx`.
- **UI-TRV-7 `reviewRows`:** no se extrae. Las filas de «Revisar» de la PWA y del PC quedan separadas, porque su contenido difiere. P2g sólo adopta `flow-text.ts`.
- **Tonos de notas (C3):** `NoteTone` usa el vocabulario canónico `signal|info|success|danger|neutral`.
  - «Llegó una parte» va en `signal`.
  - «Cerrada» y «Anulada» van en `neutral`.
  - «Aceptada» y «En gestión» van en `signal`; «En gestión» se rotula «Por resolver».
- **Tests de otros dueños ajustados en la Ola 1:** P1h ajustó `filters.test.ts` y `panel-tabs.test.tsx` (de P2h): el equipo viaja entre pestañas. P1e ajustó `ot-print.test.tsx` (de P2c): el impreso dice «Sin clasificar».
- **Para P2i:** usar `stats.countedUntil` (siempre presente, `string | null`) y `summary.workshopDaysInPeriod` (`number | null`). Si el equipo elegido está en otra faena (`currentWorksiteId`), no pisar la faena elegida con la suya.
- **Para P2e:** `app/(app)/flota/[id]/mantencion/page.tsx` llama `listWorkOrderEquipmentOptions(viewer, { vehicleId: id })` y lee el perfil una sola vez (UI-FIC-12).
- **Para P2b:** pasar `partial` a `stageMeta` en `parts-note-detail.tsx`. La pestaña «Por revisar» pasa a «Por resolver» (UI-NP-8). Usar `parseQuantity`/`quantityIssue`/`quantityPreview` de `lib/mantencion/quantity.ts`.
- **Para P2g:** `parts-note-form.tsx` usa `parseQuantity`/`quantityIssue`. `NOTE_TAG_TONE` de `my-notes-sheet.tsx` se reemplaza por `NOTE_STATUS_TONE` de C3.
- **Para P2a, P2c y P2i:** al cambiar «Descargar PDF» a `PdfDownloadButton`, ajustar `e2e/mantencion-5-ot.spec.ts:456`, `record-actions.test.tsx` y `ot-actions.test.tsx`, que buscan un `link`.
- **Seguimiento sin dueño (informe final):**
  - `RankedList` sin `selectedKey` bajo 360 px.
  - El párrafo «Esqueleto común de los tableros» de `app/(app)/AGENTS.md` ya no describe a «Hoy»; lo decide el usuario.
  - `panel-equipment-filter.tsx` quedó huérfano.
