# Re-verificación en vivo (15-12-2026)

Pasada en vivo de las correcciones hechas después de la verificación del 14-12: las fricciones nuevas F90–F97 (salvo F94, cerrada al confirmar producción) y los restos «cambio» que se corrigieron. Commit `main` local `3da556ffc`, build de producción en `127.0.0.1:3124`, base `bodega_verif_e2e`, RBAC de fábrica; 4 grupos en paralelo con un contexto de navegador aislado por rol.

## Resultado

| Estado | IDs |
|---|---|
| Corregido | 23 |
| Cambio (queda una parte) | 9 — 5 Medio, 4 Bajo |
| Nuevas | 7 (F106–F112): 2 Medio, 5 Bajo |

Las 7 fricciones de F90–F97 corregidas en esta tanda quedaron todas corregidas en vivo. Lo que queda abierto es menor y barato (costo S).

## Lo que queda abierto

| ID | Sev | Qué queda | Costo |
|---|---|---|---|
| F3 | Medio | Siguen con enlace de PC para el mecánico con app: llegada a faena de su nota con OT, «Se compró lo que pediste» / «va en camino» y «Se canceló la compra». | S |
| M13 | Medio | El jefe de mantención no ve la fecha estimada de la OC en el detalle de la nota ni en la fila de seguimiento (el teléfono sí). | S |
| F65 | Medio | Compras sigue con una fila por ítem en Mis pendientes (la aprobación ya es una por solicitud y el aviso lleva a «Aprobar»). | S |
| F17 | Medio | OC de texto libre: 5 toques (antes 7) en 3 pantallas; la revisión del borrador antes de emitir es decisión de producto. | S |
| M15 | Medio | La ficha cerrada lista las etapas sin registrar, pero nada lo advierte antes de cerrar. | S |
| F54 | Bajo | El error de «Riesgo residual» dice solo «El riesgo residual». | S |
| M17 | Bajo | La acción correctiva solo se precarga si el hallazgo trae medida inmediata; los de checklist no la traen. | S |
| F89 | Bajo | La alerta roja del paso del PPA sigue visible hasta el siguiente «Continuar». | S |
| F82 | Bajo | «Extender» permiso sigue pidiendo motivo (CHECK de la base, a propósito) y su diálogo no tiene «Cancelar» visible. | S |

## Fricciones nuevas

| ID | Sev | Personas | Fricción | Corrección | Costo |
|---|---|---|---|---|---|
| F106 | Medio* | CPH | El rol del comité trae `incidents:investigate` de fábrica: Mis pendientes le ofrece «Investigar» y «Completar preliminar» aunque su parte es la etapa 7 [verificar /admin/roles en producción]. | Emitir esas filas solo al equipo investigador o con un permiso propio. | S |
| F107 | Medio* | PRF | En la entrega desde el teléfono, un trabajador con etiqueta larga ensancha Trabajador, Bodega y Fecha a ~437 px y quedan cortados (`delivery-form.tsx:582`, grilla sin columna bajo `sm`). | `grid-cols-1` / `min-w-0` bajo `sm`. | S |
| F108 | Bajo | CPH | Seguimiento: el error de riesgo residual no dice qué hacer. | «Elige el riesgo residual: Bajo, Medio o Alto.» | S |
| F109 | Bajo | JPR | «Les avisamos a quienes pueden» al incorporar una plantilla sin planilla vinculada, y no sale aviso. | «Les avisaremos cuando vincules la planilla». | S |
| F110 | Bajo | SOL | «Pedir entrega a bodega» desde el aviso de stock del solicitante no confirma nada al llegar a la solicitud. | Toast y una línea en el seguimiento. | S |
| F111 | Bajo | JMA, APR | La línea de la nota cuya solicitud se canceló se rotula «Rechazado» y el historial repite «Motivo:». | Rotular «Cancelada» y un solo «Motivo». | S |
| F112 | Bajo | MEC | «Cancelar» de «Avisar a mi jefatura» pregunta «¿Descartar lo que escribiste?» con solo el equipo elegido. | Hoja sucia solo con texto escrito. | S |

`*` = depende de un supuesto o de los permisos reales de producción.

## Tabla por ID

### Prevención

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| F90 | nuevo Alto* | corregido | — | ambos | declaraciones/DIAT solo a quien ve reservados | — |
| F91 | nuevo Medio | corregido | — | ambos | fila del preliminar con su fecha | — |
| C1 | cambio Bajo | corregido | — | ambos | fila del caso Karin para Legal e Inicio sin «Nada urgente» | — |
| F73 | cambio Medio | corregido | — | ambos | selector DIAT deshabilita a quien no ve reservados | — |
| F55 | cambio Bajo | corregido | — | ambos | segunda pestaña guarda sola; «Reunión realizada» tras confirmar | — |
| F54 | cambio Bajo | cambio | Bajo | ambos | fechas y verificador precargados; error de riesgo residual dice solo «El riesgo residual» | S |
| M17 | cambio Bajo | cambio | Bajo | ambos | precarga solo si el hallazgo trae medida inmediata; checklist no la trae | S |
| F101 | nuevo Bajo | corregido | — | ambos | «Tu parte» arriba, tarjeta plegada | — |
| F102 | nuevo Bajo | corregido | — | ambos | sin «Derivar a la IT hasta» en cerrados | — |
| F103 | nuevo Bajo | corregido | — | ambos | «El programa no declara faenas» | — |
| F33 | cambio Medio | corregido | — | ambos | aviso a titulares y «no puedes ser tú» | — |
| M15 | cambio Medio | cambio | Medio | ambos | la ficha cerrada lista lo no registrado, pero nada lo advierte antes de cerrar | S |

### Compras, solicitudes y recepción

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| F93 | nuevo Medio* | corregido | — | ambos | «OC lista para recepción» solo a quien espera la compra | — |
| F65 | cambio Medio | cambio | Medio | ambos | aviso lleva a /aprobaciones, una fila por solicitud; Compras sigue con una fila por ítem | S |
| F41 | cambio Medio | corregido | — | ambos | insignia de Recepción = cola en 4 roles | — |
| A7 | cambio Bajo | corregido | — | ambos | toasts y motivo en la línea de la NP | — |
| F17 | cambio Medio | cambio | Medio | ambos | «Falta: proveedor en N líneas» y proveedor habitual precargado; texto libre 5 toques (antes 7) en 3 pantallas | S |
| M23 | cambio Medio | corregido | — | ambos | «Pedir entrega a bodega» para aprobador y Compras | — |
| F98 | nuevo Bajo | corregido | — | ambos | «Cancelar» vs «Eliminar definitivamente» | — |
| F104 | nuevo Bajo | corregido | — | ambos | vencidos como cifra roja propia | — |

### Mantención

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| F95 | nuevo Medio | corregido | — | ambos | aviso del pedido repetido; el servidor no duplica, ni sin señal | — |
| F3 | cambio Medio | cambio | Medio | ambos | estado de la nota abre la app; siguen con enlace de PC: llegada a faena (mant_ot_parts_received al autor), «Se compró lo que pediste»/«va en camino» (oc_created/dispatch_done) y «Se canceló la compra» | S |
| M11 | cambio Medio | corregido | — | ambos | renovación con señal y auditoría; revocada/vencida → 401 | — |
| M13 | cambio Medio | cambio | Medio | ambos | «Sin fecha de llegada todavía»/«Llega el …» en la app; JMA no ve la fecha en el detalle de la nota ni en la fila de seguimiento | S |

### PPA, permisos y entregas

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| F92 | nuevo Medio | corregido | — | ambos | el trabajador vuelve tras recargar con el Select real; el pie dice qué falta | — |
| F96 | nuevo Medio | corregido | — | ambos | maquinaria pesada continúa con aviso ámbar; el servidor detiene | — |
| F97 | nuevo Medio | corregido | — | ambos | «Ver todos los controles · 3 más» | — |
| A13 | cambio Bajo | corregido | — | ambos | un solo aviso de RUT; se retira al verificar | — |
| F89 | cambio Bajo | cambio | Bajo | ambos | toasts OK; la alerta roja inline del paso sigue hasta el próximo Continuar | S |
| F100 | nuevo Bajo | corregido | — | ambos | doble toque no cierra el diálogo (emulación táctil) | — |
| F99 | nuevo Bajo | corregido | — | ambos | un solo aviso coherente sin enlace | — |
| F82 | cambio Bajo | cambio | Bajo | ambos | cierre «Cerrar permiso»/«Cancelar» y sin aviso falso; «Extender» sigue con motivo (CHECK de BD) y sin «Cancelar» visible | S |

Sin verificar aquí: push en teléfono real, evento de red real, cámara y correo SMTP.

---

# Verificación de la ronda 4 (14-12-2026)
Re-prueba de las fricciones activas de la ronda 4 tras las oleadas 0 a 4 del plan de mitigación (`/Users/allopze/.claude/plans/crea-un-plan-de-fluttering-dusk.md`). Skill `auditoria-perspectivas`, modo `verificacion`, fuente `ambos`.

- **Commit verificado:** `main` local `31e62404d` (sin push).
- **Ambiente:** build de producción en `127.0.0.1:3124`, base desechable `bodega_verif_e2e`, RBAC de fábrica (grants del sistema), correo apagado. En producción mandan los permisos de `/admin/roles`.
- **Método:** 7 grupos por módulo en paralelo, cada uno contra el código actual y en vivo con un contexto de navegador aislado por rol (teléfono 375×812 para quien trabaja en terreno).

## Resultado

| Estado | IDs |
|---|---|
| Corregido | 87 |
| Cambio (queda una parte) | 28 — 17 Medio, 11 Bajo; ninguno Alto ni Crítico |
| No re-probado | 3 (con motivo) |
| Persiste igual | 0 |
| Nuevas | 16 (F90–F105): 1 Alto*, 7 Medio, 7 Bajo, 1 Informativo |

118 IDs re-probados (las 115 activas más A15, M21 y F27, ya corregidos, re-confirmados). Los Críticos de la ronda 4 (F1, A8, M3, M22, F11, F18, F19) quedaron corregidos salvo F1, que queda en Medio: la cadena RE-20 ya avisa y tiene filas, pero falta la fecha en la fila del preliminar y las declaraciones avisan a quien no puede abrirlas (F90, F91).

## Confirmación en producción (14-12-2026, solo lectura)

Consultas `BEGIN READ ONLY … ROLLBACK` sobre la base de producción (solo conteos, roles y faenas; sin relatos ni nombres). Producción todavía corre el código anterior a las oleadas; lo que se mide aquí son datos y permisos reales.

| ID | Resultado en producción | Consecuencia |
|---|---|---|
| F81 | **0 tipos de permiso de trabajo cargados.** | Persiste y es bloqueante: nadie puede pedir un permiso. Acción operativa: un administrador usa «Cargar tipos de Chome» en `/prevencion/permisos` (tras el deploy, el Callout de PT-3 lo dice). |
| F94 | 0 casos Ley Karin abiertos; Legal y RRHH (1 usuario activo) ya tiene `reserved_case:investigate`. | No hace falta sumar a Legal a casos antiguos al desplegar. Queda como riesgo solo si se abre un caso antes del deploy. |
| F93 | En cada faena tienen `receiving:register_faena` entre 10 y 17 usuarios activos (administradores, jefatura de mantención, secretaría, prevencionistas, jefe y supervisor de terreno, solicitantes). | Confirmado y mayor que en el ambiente: «OC lista para recepción» llegaría a todos ellos. Conviene dirigirlo al solicitante o autor de la NP y a un solo dueño de recepción. |
| C3 / F85 | Las 3 cuentas `jefa_chome` y las 2 `prevencionista` están asignadas a 6–7 faenas. | La jefa SÍ es dueña local: con «local primero» recibe los avisos. La salvedad de C3 en el ambiente no aplica en producción. |
| F85 (comprador) | Ningún usuario con rol `comprador` tiene permisos sueltos de Prevención. | La parte «comprador recibe avisos de PPA/permisos/Karin» no aplica en producción. |
| F90 | Por faena, 4 usuarios ven datos reservados (administradores y prevencionistas) y 5–7 investigan. Investigan sin ver reservados: 4 prevencionista_faena, 3 admin_contrato, 1 jefa_chome y 1 supervisor_terreno. | Confirmado: hoy el aviso de declaraciones/DIAT llegaría a esas 9 personas, que no pueden abrirlas. La corrección (exigir `view_sensitive`) deja como destinatarios a los prevencionistas de la faena. |

## Lo que queda abierto (cambio y no re-probado)

| ID | Estado | Sev | Qué queda | Costo |
|---|---|---|---|---|
| C3 | cambio | Medio | evento nuevo avisa al dueño local; responsable DIAT recibe aviso; jefa global sin aviso en no graves (D5 local primero) | S |
| F1 | cambio | Medio | fuente incidentes en pendientes + avisos de traspaso; fila preliminar «Sin fecha»; declaraciones avisan a quien no puede abrir | S |
| F17 | cambio | Medio | atajo 2 toques solo con catálogo+proveedor+precio; texto libre sigue 7 toques/3 pantallas y «Crear OC» habilitado sin proveedor falla al tocar | M |
| F3 | cambio | Medio | OT y registros abren en la app; avisos de estado de la nota al mecánico siguen con enlace de PC | S |
| F31 | cambio | Medio | dice que la revisa Jefatura (D12) | S |
| F32 | cambio | Medio | «La auditoría de accesos la lleva Jefatura» (D12) | S |
| F33 | cambio | Medio | dice a quién esperar; no avisa al titular; titulares son admin; import-template-dialog.tsx:124 dice «puedes ser tú» | S |
| F41 | cambio | Medio | sin «Registrar recepción» antes de tiempo; la insignia «Recepción 12» cuenta OC vía oficina que solo la oficina registra | S |
| F49 | cambio | Medio | impreso en blanco desde la convocada; sigue exigiendo firmada adjunta antes de cerrar y teclear el acta (CPHS-6 / D44=A) | M (decisión) |
| F62 | cambio | Medio | 10 toques (antes 15); litros, foto y «No se usaron repuestos» siguen obligatorios | S |
| F65 | cambio | Medio | una fila por solicitud con verbo; el aviso de la campana lleva a /solicitudes/<id> sin «Aprobar»; compras sigue fila por ítem | S |
| F73 | cambio | Medio | selector marca quién no puede ver reservados, pero se puede elegir y recibe el aviso | M |
| M11 | cambio | Medio | recuperar clave sin salir de la app; credencial del teléfono vence a 30 días sin renovación al abrir con señal | M |
| M13 | cambio | Medio | estado y «desde hace N días»; «Llega el …» solo si la OC trae entrega estimada (campo opcional) | S |
| M15 | cambio | Medio | «Avanzar a investigación» y panel de faltantes; siguen dos máquinas (estado vs etapas) | M |
| M2/M27 | cambio | Medio | cola sin señal sube en ~1 s en Chromium emulado; evento online real/iOS solo en teléfono / borrador de solicitud y recepción OK; ENTREGA: el trabajador no vuelve al recargar (estado se reinicia y pisa el borrador; jsdom no lo detecta por Select simulado) | S |
| M23 | cambio | Medio | SOL/PRF resuelto (stock visible, «Pedir entrega a bodega», entrega cierra); APR y Compras ven stock pero sin acción para pedir la entrega (D38/D40 informa) | M |
| A13 | cambio | Bajo | Enter verifica, mensajes claros; avisos de error de RUT se apilan 8 s sobre «Verificado» | S |
| A7 | cambio | Bajo | «No se consigue» y cancelar con motivo resuelven el callejón; falta toast de confirmación (efecto desmontado, mismo patrón F72) y la línea de NP devuelta no muestra motivo de cancelación | S |
| C1 | cambio | Bajo | Legal ve, investiga, recibe aviso con plazo y tile; falta fila en /pendientes (no hay fuente casos reservados) y banner «Nada urgente» | M |
| F40 | cambio | Bajo | preliminar 13 toques/5 campos (antes 30/14); guantes/sol solo teléfono real | S |
| F54 | cambio | Bajo | verificador y ejemplos precargados; quedan 2 fechas vacías y riesgo residual | S |
| F55 | cambio | Bajo | sin cuadro de conflicto; pide re-guardar con aviso rojo y muestra «Reunión realizada» antes de guardar | S |
| F76 | cambio | Bajo | panel avisa la CAPA faltante antes; precarga AR-4 solo por código | S |
| F82 | cambio | Bajo | pasos positivos en 1 clic; «Extender» aún pide motivo; diálogo de cierre con dos «Cerrar» y aviso de aislamientos inexistentes | S |
| F85 | cambio | Bajo | Legal recibe; resto depende de /admin/roles prod | S (operativo) |
| F89 | cambio | Bajo | toasts al ir al resultado limpios; «Faltan respuestas» y errores de RUT no se retiran al resolver | S |
| M17 | cambio | Bajo | botón activo y responsable sugerido; acción correctiva vacía | S |
| F2 | no_reprobado | — | interfaz y SW listos; push real solo en teléfono; observación/anulación fuera de la lista corta | S |
| F81 | no_reprobado | — | estado vacío solo con 0 tipos; confirmar 5 tipos en prod | — |
| M24 | no_reprobado | — | mensaje de negocio y Callout en código; sin quitar el ajuste compartido no se ve en vivo | — |

## Fricciones nuevas

| ID | Sev | Personas | Fricción | Corrección | Costo |
|---|---|---|---|---|---|
| F90 | Alto* | JPR, PRF, SUP, CPH | El aviso «Te toca: Declaraciones iniciales» (y entrevista y DIAT) y su fila en Mis pendientes llegan a quienes no pueden abrir datos reservados («Tu perfil no tiene acceso a datos reservados»); la jefa de Prevención, que sí puede, no lo recibe por «local primero». | Exigir también `prevention:incidents:view_sensitive` en la regla del aviso y en la rama de la cola para declaraciones, entrevista y DIAT; si no hay dueño local, escalar a quien lo tiene; el aviso dice quién lo hace. | S |
| F91 | Medio | SUP, PRF, JPR | La fila «Informe preliminar» de Mis pendientes dice «Sin fecha» mientras corre el plazo de 3 h (el expediente dice «Vence … en 2 h 59 min»). | Llenar `source_due_at` con el plazo del preliminar y de la DIAT en `operational-work-queue-incidents.ts`. | S |
| F92 | Medio | PRF | Al recargar una entrega con borrador, el trabajador elegido no vuelve (el estado se reinicia y pisa el borrador) y el pie dice «Falta la firma de quien recibe» aunque la firma esté guardada: lo que falta es el trabajador o el nombre del firmante. | Que la restauración conserve `workerId` (probar con el Select real, no simulado) y que el pie nombre lo que falta. | S |
| F93 | Medio* | APR, SOL, JMA | «OC lista para recepción» de una OC directa a faena llega a 6 personas de la faena, incluidos roles de prevención y terreno que no reciben repuestos [verificar /admin/roles en producción]. | Dirigirlo a quien pidió (autor de la NP o responsable de la OT) y a un solo dueño de recepción; el resto solo en Mis pendientes. | M |
| F94 | Medio* | GER | Los casos Karin que ya existían, con otro investigador, no aparecen a Legal y RRHH aunque ya tiene el permiso (404 y sin forma de sumarse) [verificar en producción si hay casos abiertos]. | Al desplegar AR-9, sumar a Legal como investigador de los casos abiertos (con auditoría) o permitir «Asumir» a quien tiene `investigate`. | M |
| F95 | Medio | MEC, JMA | «Avisar a mi jefatura» no advierte que ya hay un pedido esperando para el mismo equipo y crea una OT duplicada. | Decir «Ya pediste una OT para CR-52 (esperando)» con «Pedir otra igual»; en el servidor, tratar un pedido igual del mismo usuario y equipo en las últimas horas como el mismo. | S |
| F96 | Medio | TRB | El PPA del operador de maquinaria pesada no deja continuar sin escribir las 4 preguntas críticas: la misma salida que F18 corrigió para el EPP. | Dejar continuar y que el servidor detenga el trabajo con su motivo, o ofrecer «No lo sé» que detenga. | S |
| F97 | Medio | TRB, SUP | El acuse recorta los controles a 5 («y 3 más en el permiso; pídelo a tu supervisor») aunque el trabajador declara haberlos recibido todos. | «Ver todos los controles» plegado en la misma pantalla. | S |
| F98 | Bajo | SOL | En la solicitud enviada aparecen juntos «Eliminar» y «Cancelar solicitud» sin decir en qué se distinguen. | Un solo botón para quien no es admin; «Eliminar» solo en borradores. | S |
| F99 | Bajo | TRB | Sin enlace de faena y sin señal, el PPA muestra dos avisos que se contradicen («se guardará y enviará automáticamente» y «no podemos verificar tu RUT»). | Ocultar el banner general cuando no hay faena acreditada. | S |
| F100 | Bajo | TRB | Un doble toque en «Enviar PPA» de un PPA que se detiene abre y cierra el aviso «El trabajo se detendrá» y deja al trabajador sin mensaje. | Que el fondo del diálogo no lo cierre en los primeros 400 ms. | S |
| F101 | Bajo | CPH | En un accidente grave, la tarjeta roja de aviso telefónico empuja «Tu parte» del comité y la etapa 7 bajo el pliegue. | En la vista de comité, mostrar «Tu parte» primero y plegar la tarjeta a una línea. | S |
| F102 | Bajo | GER | El caso Karin cerrado sigue mostrando «Derivar a la IT hasta» con «Derivada a la IT: No». | Ocultar el plazo de derivación en casos cerrados o con informe a la DT. | S |
| F103 | Bajo | JPR, GER | Un programa PDTP en revisión sin faenas declaradas dice «Sin faenas asignadas a tu usuario» y culpa al usuario. | En borrador o revisión sin alcance, decir «El programa no declara faenas» con el paso pendiente. | S |
| F104 | Bajo | GER | «Equipos por vencer 0» en grande con «4 ya vencido(s)» en letra chica en el primer panel de la subgerencia. | Mostrar los vencidos como cifra propia o destacarlos. | S |
| F105 | Informativo | MEC | La observación y la anulación de un registro no suenan por push en el teléfono del mecánico (fuera de la lista corta D4). | Confirmar con Mantención; si van, sumar las clases a `lib/push/urgent.ts` con texto fijo. | S |

`*` = depende de un supuesto o de los permisos reales de producción.

## Cinco correcciones primero
1. **F90** — declaraciones, entrevista y DIAT solo para quien puede abrir datos reservados (regla del aviso y de la cola). S.
2. **F92 + M2/M27** — la entrega con borrador recupera al trabajador y el pie dice qué falta. S.
3. **F94** — al desplegar, sumar a Legal y RRHH a los casos Karin abiertos (o «Asumir»). M.
4. **F91 + F1** — fecha de vencimiento en las filas del preliminar y la DIAT. S.
5. **F95, F96, F97** — pedido de OT duplicado, preguntas críticas del operador y acuse con todos los controles. S cada una.

## Fallas del ambiente
- Los recorridos comparten la base y algunas cuentas: un grupo aprobó por error SOL-0121 y aceptó NP-2026-0005 de otros grupos, y otro marcó un aviso al comité en EV-2026-0002; se tuvo en cuenta al consolidar.
- `rate_limits` es compartida (IP `unresolved`): F23 se midió sembrando la fila antes de cada consulta.
- Datos sintéticos insuficientes: tramos de aprobación `demo-*` (sin «Monto alto» en vivo), MIPER con un solo peligro sin controles, todas las faenas con plan PDTP, 5 tipos de permiso cargados (F81 sin ver), ajuste de bodega de oficina compartido (M24 sin ver).
- No se corrieron los cron (recordatorios de CPHS y Karin): solo código.
- Sin teléfono real: push (F2), evento `online` real, recarga sin señal, Safari/iOS y cámara quedan como no re-probados o con salvedad.

## Lo que fluye bien (resumen)
- La cadena inspección → CAPA avisa en cada traspaso, con la tarea solo para quien puede darla.
- El mecánico entra a su app, pide la OT, pide corrección y ve cuándo llegan sus repuestos.
- El aprobador de notas se entera, ve el stock y aprueba desde «Por aprobar».
- El PPA deja avanzar sin EPP, se guarda sin señal y avisa «Tu PPA llegó»; el acuse muestra el AST.
- El comité registra una sesión realizada en un paso, sin perder el acta.
- Legal y RRHH ve, investiga y recibe el plazo de los casos Karin.

## Tabla por ID

### Mantención y app del mecánico

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| A5 | persiste Alto | corregido | — | ambos | pedir corrección, anular y reabrir, registro corregido precargado (fotos de nuevo por D28) | — |
| M2/M27 (MEC) | persiste Alto | no_reprobado | — | ambos | cola sin señal sube en ~1 s en Chromium emulado; evento online real/iOS solo en teléfono | — |
| M4 | persiste | corregido | — | ambos | «Esperando repuestos · En compra · pedido hoy» | — |
| M9 | persiste | corregido | — | ambos | «Para este equipo» | — |
| M10 | persiste Alto | corregido | — | ambos | mecánico cae en su app | — |
| M11 | persiste Alto | cambio | Medio | ambos | recuperar clave sin salir de la app; credencial del teléfono vence a 30 días sin renovación al abrir con señal | M |
| M13 | persiste Alto | cambio | Medio | ambos | estado y «desde hace N días»; «Llega el …» solo si la OC trae entrega estimada (campo opcional) | S |
| M14 | persiste | corregido | — | ambos | «Actualizado hoy HH:MM» | — |
| M19 | persiste Alto | corregido | — | ambos | «Avisar a mi jefatura», preasignado al pedir | — |
| F2 | persiste Alto | no_reprobado | — | ambos | interfaz y SW listos; push real solo en teléfono; observación/anulación fuera de la lista corta | S |
| F3 | persiste Alto | cambio | Medio | ambos | OT y registros abren en la app; avisos de estado de la nota al mecánico siguen con enlace de PC | S |
| F4 | persiste Alto | corregido | — | ambos | observar/responder avisan | — |
| F5 | persiste Alto | corregido | — | ambos | «Pedir anulación» | — |
| F6 | persiste | corregido | — | ambos | +3 días con atajos | — |
| F7 | persiste | corregido | — | ambos | «Pedir repuestos» en el pie | — |
| F8 | persiste | corregido | — | ambos | rechazo visible en app y OT | — |
| F9 | persiste | corregido | — | ambos | estado de la app al asignar | — |
| F10 | cerrado D2 | corregido | — | ambos | sin duplicados | — |
| F36 | persiste | corregido | — | ambos | conformidad deshabilitada con la razón | — |
| F60 | persiste | corregido | — | ambos | lectura del ingreso precargada | — |
| F61 | persiste | corregido | — | ambos | nota con línea rechazada sigue a la vista | — |
| F62 | persiste | cambio | Medio | ambos | 10 toques (antes 15); litros, foto y «No se usaron repuestos» siguen obligatorios | S |
| F63 | Informativo | corregido | — | ambos | «Resultado del trabajo» | — |

### Compras, notas de pedido y aprobaciones

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| A7 | persiste parcial | cambio | Bajo | ambos | «No se consigue» y cancelar con motivo resuelven el callejón; falta toast de confirmación (efecto desmontado, mismo patrón F72) y la línea de NP devuelta no muestra motivo de cancelación | S |
| M24 | cambio | no_reprobado | — | codigo | mensaje de negocio y Callout en código; sin quitar el ajuste compartido no se ve en vivo | — |
| F11 | persiste Crítico* | corregido | — | ambos | campana, fila «Aprobar nota», número en menú | — |
| F12 | persiste Alto* | corregido | — | ambos | stock libre visible para aprobador (solo líneas de catálogo) | — |
| F13 | Informativo | corregido | — | ambos | cerrado por decisión: solo acepta | — |
| F14 | persiste Alto | corregido | — | ambos | «Por aprobar» por defecto | — |
| F15 | persiste Medio | corregido | — | ambos | urgencia por motivo, sin fecha inventada | — |
| F16 | persiste Alto | corregido | — | ambos | avisos OC emitida y guía en camino | — |
| F17 | cambio | cambio | Medio | ambos | atajo 2 toques solo con catálogo+proveedor+precio; texto libre sigue 7 toques/3 pantallas y «Crear OC» habilitado sin proveedor falla al tocar | M |
| F35 | persiste Alto | corregido | — | ambos | monto por ítem y total; «Monto alto» no visible (tramos sintéticos) | — |
| F59 | persiste Alto* | corregido | — | ambos | Catalogar dentro de la OC | — |
| F65 | persiste Alto* | cambio | Medio | ambos | una fila por solicitud con verbo; el aviso de la campana lleva a /solicitudes/<id> sin «Aprobar»; compras sigue fila por ítem | S |
| F67 | persiste Medio* | corregido | — | ambos | «Fuera de la guía» + aviso línea $0 | — |
| F72 | persiste Medio | corregido | — | ambos | toast «Ítem aprobado en SOL-…» | — |

### Solicitudes, entregas y recepción

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| M23 | persiste Alto | cambio | Medio | ambos | SOL/PRF resuelto (stock visible, «Pedir entrega a bodega», entrega cierra); APR y Compras ven stock pero sin acción para pedir la entrega (D38/D40 informa) | M |
| M2/M27 (SRE) | persiste | cambio | Medio | vivo | borrador de solicitud y recepción OK; ENTREGA: el trabajador no vuelve al recargar (estado se reinicia y pisa el borrador; jsdom no lo detecta por Select simulado) | S |
| F41 | persiste Alto | cambio | Medio | ambos | sin «Registrar recepción» antes de tiempo; la insignia «Recepción 12» cuenta OC vía oficina que solo la oficina registra | S |
| F42 | persiste Alto | corregido | — | ambos | «En esta etapa desde … · llegada estimada …» | — |
| F43 | persiste Alto* | corregido | — | ambos | sin «Despacho sugerido» en EPP | — |
| F44 | persiste | corregido | — | ambos | fecha sugerida y «Faltan N cosas para enviar» | — |
| F45 | persiste | corregido | — | ambos | fila «Recibir <producto> en faena» | — |
| F46 | persiste | corregido | — | ambos | «Mis solicitudes» sin «Solicita» ni «Borrador» | — |
| F64 | persiste Alto | corregido | — | vivo | entrega desde stock cierra SOL y avisa | — |
| F66 | persiste | corregido | — | ambos | texto del pie | — |
| F68 | persiste | corregido | — | ambos | «Falta la firma de quien recibe» + autoguardado | — |

### Incidentes, RE-20, CAPA e inspecciones

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| C3 | cambio | cambio | Medio | ambos | evento nuevo avisa al dueño local; responsable DIAT recibe aviso; jefa global sin aviso en no graves (D5 local primero) | S |
| C6 | persiste | corregido | — | ambos | autor en línea de tiempo y CAPA | — |
| A8 | persiste | corregido | — | ambos | selector marca quién puede; jt abre su CAPA; /forbidden dice quién gestiona | — |
| M1 | persiste | corregido | — | ambos | Todo conforme por sección y global con Deshacer | — |
| M3 | persiste | corregido | — | ambos | preliminar con 4 datos del reporte | — |
| M15 | persiste | cambio | Medio | ambos | «Avanzar a investigación» y panel de faltantes; siguen dos máquinas (estado vs etapas) | M |
| M17 | cambio | cambio | Bajo | ambos | botón activo y responsable sugerido; acción correctiva vacía | S |
| F1 | persiste | cambio | Medio | ambos | fuente incidentes en pendientes + avisos de traspaso; fila preliminar «Sin fecha»; declaraciones avisan a quien no puede abrir | S |
| F29 | persiste | corregido | — | ambos | sin valor por defecto, «No lo sé», ayuda por nivel | — |
| F30 | persiste | corregido | — | ambos | jefa cierra CAPA con segregación | — |
| F31 | persiste | cambio | Medio | ambos | dice que la revisa Jefatura (D12) | S |
| F32 | persiste | cambio | Medio | ambos | «La auditoría de accesos la lleva Jefatura» (D12) | S |
| F40 | persiste | cambio | Bajo | ambos | preliminar 13 toques/5 campos (antes 30/14); guantes/sol solo teléfono real | S |
| F69 | persiste | corregido | — | ambos | «Soy yo» y motivo sin rojo prematuro | — |
| F70 | persiste | corregido | — | ambos | secuencia CAPA clara | — |
| F71 | persiste | corregido | — | ambos | aviso en cada traspaso inspección→CAPA | — |
| F73 | persiste | cambio | Medio | ambos | selector marca quién no puede ver reservados, pero se puede elegir y recibe el aviso | M |
| F74 | persiste | corregido | — | ambos | «Avanzar a investigación» | — |
| F75 | persiste | corregido | — | ambos | cierre sin Admin, sexo pedido en el reporte | — |
| F76 | persiste | cambio | Bajo | ambos | panel avisa la CAPA faltante antes; precarga AR-4 solo por código | S |
| F77 | persiste | corregido | — | ambos | errores junto al campo | — |
| F78 | persiste | corregido | — | ambos | «Todo cumple (13)» | — |
| F80 | persiste | corregido | — | ambos | «Reporte inicial» | — |
| F84 | persiste | corregido | — | ambos | «Lo verifica: …», fila solo para verify | — |
| F85 (Prev.) | persiste | corregido | — | ambos | PPA detenido y permiso por aprobar a dueños locales | — |

### Trabajador, PPA, acuse y permisos

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| A13 | cambio | cambio | Bajo | ambos | Enter verifica, mensajes claros; avisos de error de RUT se apilan 8 s sobre «Verificado» | S |
| A14 | persiste | corregido | — | ambos | filas Aprobar/Habilitar y aviso veraz | — |
| A15 | corregido | corregido | — | vivo | doble toque = 1 registro | — |
| M18 | cambio | corregido | — | ambos | sin modo manual sin enlace; dice qué hacer | — |
| M21 | corregido | corregido | — | ambos | buscador en padrón | — |
| M22 | persiste parcial | corregido | — | ambos | supervisor de terreno ve y crea permisos | — |
| F18 | persiste | corregido | — | ambos | avanza sin EPP y el servidor detiene | — |
| F19 | persiste | corregido | — | ambos | acuse muestra AST | — |
| F20 | persiste | corregido | — | ambos | Copiar/WhatsApp/QR | — |
| F21 | persiste | corregido | — | ambos | jerga explicada | — |
| F22 | cerrado por decisión | corregido | — | ambos | portada dice a quién aplica | — |
| F23 | persiste | corregido | — | ambos | cuotas por enlace y mensajes con salida (IP real de faena: medir en prod) | — |
| F24 | persiste Alto | corregido | — | ambos | «Tu PPA llegó» (emulado; teléfono real pendiente) | — |
| F25 | persiste | corregido | — | ambos | «Guarda esta página» + Actualizar | — |
| F26 | persiste | corregido | — | ambos | «¿Viste algo inseguro?» | — |
| F27 | corregido | corregido | — | vivo | doble toque = 1 | — |
| F28 | persiste | corregido | — | ambos | subir foto/archivo (cámara real pendiente) | — |
| F37 | persiste | corregido | — | ambos | sup. terreno confirma difusión | — |
| F38 | persiste | corregido | — | ambos | «Mías» por defecto con insignia igual | — |
| F39 | persiste | corregido | — | ambos | supervisor sugerido + «Falta: …» | — |
| F81 | persiste | no_reprobado | — | codigo | estado vacío solo con 0 tipos; confirmar 5 tipos en prod | — |
| F82 | persiste | cambio | Bajo | ambos | pasos positivos en 1 clic; «Extender» aún pide motivo; diálogo de cierre con dos «Cerrar» y aviso de aislamientos inexistentes | S |
| F83 | persiste | corregido | — | ambos | «Lo reanuda Prevención» + aviso + fila | — |
| F86 | persiste | corregido | — | ambos | texto veraz del AST + verificar en lote | — |
| F87 | persiste | corregido | — | ambos | avisos de cuadrilla completa | — |
| F88 | persiste | corregido | — | ambos | fechas, prioridad y estado en español | — |
| F89 | persiste | cambio | Bajo | ambos | toasts al ir al resultado limpios; «Faltan respuestas» y errores de RUT no se retiran al resolver | S |

### Comité Paritario

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| F47 | persiste Alto* | corregido | — | ambos | aviso «Reunión extraordinaria por decidir», fila en Mis pendientes, se resuelve al registrar | — |
| F48 | persiste Medio | corregido | — | ambos | convocar avisa y lista quiénes no tienen cuenta | — |
| F49 | persiste Alto* | cambio | Medio | ambos | impreso en blanco desde la convocada; sigue exigiendo firmada adjunta antes de cerrar y teclear el acta (CPHS-6 / D44=A) | M (decisión) |
| F50 | persiste Medio | corregido | — | ambos | Registrar sesión realizada en 5 toques (antes 14), plazo 30 días | — |
| F51 | persiste Medio | corregido | — | ambos | Esc confirma + borrador local | — |
| F52 | persiste Medio | corregido | — | ambos | CPHS abre en etapa 7 «Tu parte» | — |
| F53 | persiste Medio | corregido | — | ambos | acta alimenta reunión post accidente con precarga | — |
| F54 | persiste Medio | cambio | Bajo | ambos | verificador y ejemplos precargados; quedan 2 fechas vacías y riesgo residual | S |
| F55 | persiste Medio | cambio | Bajo | vivo | sin cuadro de conflicto; pide re-guardar con aviso rojo y muestra «Reunión realizada» antes de guardar | S |
| F56 | persiste Bajo | corregido | — | ambos | una acción principal + ⋯; Sesiones arriba | — |
| F57 | persiste Bajo | corregido | — | ambos | sin «Verificar/LeyChile»; un nombre | — |
| F58 | persiste Bajo | corregido | — | ambos | filas «Cerrar el acta» en pendientes | — |
| F79 | persiste Bajo | corregido | — | ambos | toast «Acta … cerrada» con Ver acta | — |

### Gerencia, Ley Karin, PDTP y plantillas

| ID | Antes | Ahora | Sev | Fuente | Nota | Costo rest. |
|---|---|---|---|---|---|---|
| C1 | persiste Alto | cambio | Bajo | ambos | Legal ve, investiga, recibe aviso con plazo y tile; falta fila en /pendientes (no hay fuente casos reservados) y banner «Nada urgente» | M |
| A11 | cambio | corregido | — | ambos | «X de Y» por faena, Inicio/ficha/tarjeta 27 % coherentes; «Sin plan» solo por código | — |
| A12 | cambio | corregido | — | ambos | borrador dice qué falta y quién; enlace sin 403 | — |
| M12 | persiste Alto | corregido | — | ambos | subgerente abre en Control operacional; Legal con tile propio | — |
| F33 | persiste Medio | cambio | Medio | ambos | dice a quién esperar; no avisa al titular; titulares son admin; import-template-dialog.tsx:124 dice «puedes ser tú» | S |
| F34 | persiste Medio | corregido | — | ambos | constancia por etapa, n.º DT en Mis denuncias | — |
| F85 (Karin) | persiste Medio | cambio | Bajo | ambos | Legal recibe; resto depende de /admin/roles prod | S (operativo) |

Sugerencia: validar F90, F92, F95, F96 y F97 con usuarios reales usando `references/guion-validacion-usuarios.md` de la skill.

---

# Auditoría de fricción por persona — toda la plataforma (ronda 4: código y vivo)

- **Fecha:** 13-12-2026
- **Fuente:** ambos: código (informe previo de esta misma ronda, 85 fricciones F1–F58 y previas) y pasada en vivo (build de producción de `main` c48f9504f en `http://localhost:3124`, base desechable `bodega_audit4_e2e`)
- **Personas:** MEC, PRF, JPR, GER, JMA, APR (fichas del equipo, hipótesis) + TRB, SUP, SOL, CPH (fichas generadas el 13-12, casi todo [validar])
- **Roles usados:** los roles de sistema con los grants por defecto de los manifiestos (RBAC sincronizado): mecanico (mecanico1, mecanico2), prevencionista (jefa.prevencion), prevencionista_faena (prev.faena), jefe_terreno (jt, jefe.faena), supervisor_terreno (audit.sup-terreno), jefe_mantencion (jefe.mant), supervisor_mantencion (supervisor), aprobador_np (aprobador.np), secretaria (audit.secretaria), solicitante_faena (scoped), jefa_chome (audit.jefatura), subgerente_operaciones (audit.subgerente), gerente_legal_rrhh (legal.rrhh), admin_contrato (admin.contrato), cphs (audit.cphs), administrador (admin; solo para destrabar y anotado), y el trabajador sin cuenta (`/ppa`, `/acuse`, `/reportar-incidente`). Las cuentas de Secretaría, Jefatura, Subgerente, Supervisor de terreno y CPHS se crearon para la ronda.

## Supuestos de la ronda
- **Modo:** completa. **Alcance:** toda la plataforma. **Fuente: ambos.** El informe de código de la ronda 4 se integró con una pasada en vivo de cuatro grupos de flujos (A: flujo 1; B: flujos 2 y 4; C: flujo 3 y Comité Paritario; D: flujos 5, 6 y 7 y gerencia), ejecutados en paralelo por cuatro ejecutores con contextos de navegador aislados por rol. Teléfono 375×812 (táctil) para el mecánico, la prevencionista de faena, el PPA y los acuses; escritorio 1440×900 para el resto.
- **Qué es y qué no es el tiempo:** los tiempos de las métricas en vivo son **del script**, no de una persona; no miden dudas ni lectura. Los toques sí se cuentan como clics, toques y teclas de avance. No hubo una evaluación separada por persona: la vivencia por persona de cada hallazgo la redactó el consolidador a partir de la evidencia en vivo y del informe de código. Las frecuencias siguen siendo supuestos de las fichas.
- **Foco:** (1) notificaciones y correos y (2) primer uso sin capacitación.
- **Ambiente de la pasada:** aislado y desechable (build de producción de `main` c48f9504f en `localhost:3124`; base `bodega_audit4_e2e` = fixture E2E + siembra sintética de dev, con el RBAC del sistema sincronizado: cada usuario con su rol de sistema y los grants por defecto de los manifiestos). **Correo apagado:** los avisos se comprobaron en la campana, en `/pendientes` y en la tabla `notifications`; el estado real del SMTP en producción sigue sin verificarse (E5). `devplataforma.portalchome.cl` respondió 524 (caído) y no se usó. La siembra sintética falló a medias (E7): OT, notas de pedido, incidentes, CAPA, permisos, PPA y casos Ley Karin partieron en cero y se crearon por la UI durante los flujos, lo que mide cada flujo de punta a punta.
- **Permisos:** en vivo se midió con los grants **de fábrica** de los manifiestos; en producción manda `/admin/roles`. Los hallazgos marcados antes **[verificar en vivo]** por depender de un permiso (A5, A8, C1, F5, F11, F12, F13, F30, F31, F32, F37, F43, M12, M22, M23, A14) quedaron **confirmados con los grants de fábrica**; la pregunta pendiente ya no es «¿ocurre?» sino «¿el rol de producción tiene otro permiso?» (**[verificar en `/admin/roles` de producción]**).
- **Frecuencias:** las fichas no las dan; son supuestos de cada persona (diaria/semanal/mensual). Cuando varias personas puntúan distinto, se tomó el valor más alto por eje. Excepción: CPH puntuó Frecuencia 2 en varios hallazgos pese a su propio supuesto «mensual o menos»; se corrigió a 1 y eso bajó varios de Alto a Medio (F48, F50 a F53, F55 a F58) y F49 de Crítico a Alto. Los ejecutores en vivo puntuaron algunas fricciones nuevas con Frecuencia 3 para inspecciones y entregas; se llevaron a 2 (semanal) según los supuestos de la ronda.
- **Recalculo con `severidad.md`:** donde el recálculo difiere de la severidad que puso la persona o el ejecutor, manda el rubro.
- **Marca `*`:** una severidad con `*` solo se sostiene por un supuesto (de perfil [validar], de frecuencia o de negocio). **El vivo no resolvió ninguno de esos supuestos** (son de perfil o de negocio): ningún `*` se quitó por lo medido; sí se quitó el `[verificar en vivo]` de los permisos.
- **Supuestos de negocio que cambian conclusiones:** (a) la jefa de prevención (JPR) es solo `prevencionista`, sin `jefa_chome` (en vivo, con el rol de fábrica `prevencionista`, F30, F31 y F32 se confirman; si ella tiene `jefa_chome`, no aplican); (b) el negocio quiere que `supervisor_terreno` solicite permisos y confirme difusiones (si no, M22 y F37 pasan a Informativo); (c) en producción quien aprueba las NP (`aprobador_np`) y quien las compra son personas distintas; (d) el negocio quiere que `jefe_terreno` y `supervisor_terreno` ejecuten CAPA (si no, A8 baja a Alto).
- **Correo:** el canal de aviso en código es solo campana y correo (`lib/services/notification-create.ts`); en vivo el correo estaba apagado y no hay web push (`public/sw.js` sin manejador `push`). No se verificó si el SMTP y el cron están activos en producción (E5) ni si cada usuario lee su correo.

## Mapa de fricción por persona
Riesgo de abandono = el valor más alto del eje Adopción entre sus hallazgos (el 3 con `*` viene de un choque con ficha [validar]). Toques en vivo = del script; entre paréntesis, lo estimado en el código.

| Persona | Perfil (en pocas palabras) | Tarea más costosa | Toques | Fricción principal | Choque con su perfil | Riesgo de abandono | Atajo probable |
|---|---|---|---|---|---|---|---|
| MEC | Teléfono con guantes, señal intermitente, baja familiaridad digital, lee poco | Correctiva completa con foto y litros obligatorios (F62); ingreso a taller 6 (+2 teclados) toques; primer ingreso a la app con PIN 8 toques; la correctiva sin OT ni se puede iniciar | 15 (código: 10 para el ingreso) | Entra por `/login` y cae en el tablero de PC (M10), la contraseña lo saca a páginas de PC (M11), ningún aviso de observación o repuesto llega a su teléfono (F4, F2, F3), vuelve a escribir el odómetro (F60) | Contraseña y lectura mínima (rasgo de la ficha) | 3 (M10, M11, M19) | Papel o WhatsApp, o que otro registre con su cuenta |
| PRF | Recorre la faena con el teléfono, menos dominio técnico que la jefa | Inspección con firmas: 22 toques para 5 ítems (extrapolado a 60 ítems, de 58 a 66); entrega de EPP 10 toques | 22 (código: 66) | Sin «Todo conforme» (M1); firma que apaga el botón sin decir por qué (F68); ningún paso inspección→CAPA avisa (F71); DIAT asignada que no puede abrir (F73); evidencia del PPA que no se sube (F28) | Clasificar potencial y gravedad sin ayuda (F29) [validar] | 3 (F28, F73*, M3*) | Registrar después desde la oficina o pegar un enlace cualquiera |
| JPR | Experta de escritorio; responde ante SUSESO y mutualidad | RE-20 completo: en vivo la jefa hizo declaraciones (~42), DIAT (~16-20) e investigación (~100 toques, 19 datos) que debía repartir, más un cierre de ~30 toques; solo Admin pudo cerrar | ~190 en 3 etapas (código: 80 en 7) | Le faltan permisos para cerrar lo que verifica (F30, F31, F32), nada del RE-20 avisa (F1), el caso se atrapa en «Medidas inmediatas» (F74), no ve quién hizo cada paso (C6) | Ninguno aplicado (rasgos [validar]) | 2 | Perseguir por teléfono o WhatsApp y llevar planilla aparte |
| GER | Mira 30 segundos; riesgo legal y costos | Ley Karin: ver el caso que le toca (0 toques: el caso no existe para su rol; lo destrabó Admin) | 0 | Legal no ve ni investiga el caso (C1); Inicio idéntico al de la subgerencia, sin su área (M12); cola de aprobaciones sin monto (F35) | «Un caso Karin que no le aparece» y «sin su área en 30 s» (condiciones de abandono de la ficha) | 3 (C1) | Pedir el estado al admin de TI o a jefatura |
| JMA | Escritorio y terreno; quiere ver lo anómalo sin revisar uno por uno | Asignar una OT 6 toques (+2 teclados) (código 3); corregir un dato no se ejecutó: el registro firmado no tiene acción de corregir | 6 | Corregir es anular y rehacer (A5); observar y que el mecánico responda no avisa a nadie (F4); el supervisor no puede anular (F5); ofrece «Cancelar solicitud» que falla al enviar (A7) | Revisar registro por registro (ficha, «Pierde») | 2 | Marcar revisado igual o llamar al mecánico |
| APR | Compras y trámites; no domina repuestos | Cancelar cuando el repuesto no se consigue: rodeo de 6+ pantallas con rol ajeno; emitir la OC con bloqueo «Cataloga el repuesto» (F59): 6 (+2) toques | 8+ | Nadie le avisa que hay notas por aprobar y su «Ver mis pendientes» lleva a «Sin acceso» (F11); decide sin ver stock (F12); callejón sin salida (A7); no puede emitir la OC (F59) | No domina repuestos ni equipos [validar] | 3* (F11) | WhatsApp al jefe de mantención; aprobar en lote cuando se acuerda |
| TRB | Sin cuenta, al inicio del turno, entra por enlace | PPA con enlace firmado 11 toques; con identificación manual, 13 toques y rechazo al final | 11 | El PPA no deja avanzar sin EPP ni herramientas (F18); el acuse firma un AST que no muestra (F19); un PPA manual sin señal nunca se envía (F24) | No conoce AST ni PPA (jerga) [validar] | 3 (F18, F19*, F24) | Marcar «sí» a todo o no registrar |
| SUP | Domina la operación, no la metodología de prevención | Preliminar en el teléfono: 30 toques, 14 datos (código 22); crear un permiso ~21 clics (código 14) con motivo de 10+ caracteres en cada paso (F82) | 30 | CAPA asignada que no puede abrir (A8); permisos sin acceso para `supervisor_terreno` (M22) y sin tipos que pedir (F81); detiene el trabajo y no puede reanudarlo (F83); nadie le avisa del preliminar de 3 h (F1) | Campos técnicos sin ayuda (F29) [validar] | 3 (A8*, M22*, F81*) | Dictar al prevencionista por teléfono; empezar sin permiso |
| SOL | Pide EPP y recibe en faena; no maneja compras | Pedir EPP cuando ya hay stock: 8 toques (código 17); seguir la solicitud; el stock entregado no cierra su pedido (F64) | 8 | Aviso de stock que no deja sacarlo (M23) y compra que sigue viva (F64); sin aviso de compra ni despacho (F16); botón de recepción que dice «Completamente recibido» cuando nada llegó (F41); Mis pendientes con su propio pedido (F65) | Vocabulario de compras (OC, despacho sugerido) [validar] | 2 | Llamar a la oficina |
| CPH | Entra poco, sin capacitación | Cerrar el acta de una sesión: 14 toques (código 26), 2 pantallas | 14 | Nadie le avisa que le toca la reunión ni el seguimiento (F1, F47); acta firmada antes del acta imprimible (F49); pierde el texto del acta con Esc (F51) | Uso esporádico sin capacitación [validar] | 3* (F1, F47, F49) | Papel o WhatsApp; que el prevencionista lo anote |

## Estado de fricciones previas
La ronda 4 re-probó 29 de los 41 IDs del registro en código y la pasada en vivo confirmó, refutó o matizó los que tocó. Donde dos personas llegaron a conclusiones distintas se concilió con la evidencia citada. «En vivo» = estado tras la pasada (el detalle, en cada hallazgo).

| ID | Antes | Ahora (código) | En vivo | Evidencia |
|---|---|---|---|---|
| C1 | persiste (ronda 2) | persiste, Alto. Se desdobla: visibilidad y aviso (C1) y etapas solo fecha (F34) | confirmado (ver C1) | `modules/prevention/manifest.ts:1376-1393`: `gerente_legal_rrhh` solo tiene `reserved_case:report`; los miembros del caso son quienes tienen `investigate` (`prevention-reserved-cases.ts:419`) |
| C3 | persiste (ronda 2) | cambio: la DIAT ya solo se asigna a quien tiene `incidents:notify` (corregido); persiste que asignar no avisa y el recordatorio llega 6 h antes del plazo | confirmado (ver C3) | `prevention-incidents.ts:2382-2388`; `prevention-incident-reminders.ts:63-103` |
| C6 | persiste (ronda 3) | persiste, Alto | confirmado (ver C6) | La línea de tiempo no imprime `actorUserId` (`incidentes/[id]/page.tsx:357`) |
| A5 | no_reprobado | persiste, Alto. Hoy hay alertas de datos imposibles (corregido el «no hay alerta»), pero corregir sigue siendo anular y rehacer | confirmado (ver A5) | `record-alerts.ts:59-200`; `record-lifecycle.ts:83-93` |
| A7 | persiste parcial (ronda 3: /compras) | persiste parcial: la lista de /compras ya no mezcla notas no aprobadas (corregido, APR); el callejón de «no se consigue» persiste (APR, JMA); la urgencia aplanada pasa a F15 | confirmado (ver A7) | `parts-notes/transitions.ts:280-309`; `request-link.ts:161-190`; `prefill.ts:93` |
| A8 | persiste (ronda 3) | persiste. Queda A8 = CAPA asignada a quien no la ve ni la puede abrir. Preliminar/DIAT/difusión pasan a F1 y F37 | confirmado (ver A8) | `prevention-capa.ts:1126-1133`; `capa/[id]/page.tsx:38-40` |
| A11 | no_reprobado | cambio: mejoró (JPR: el tablero de indicadores muestra HH, dotación y denominador; GER: la tarjeta PDTP dice «X de Y»); persiste el ranking por faena que pinta 0 % a una faena sin plan | confirmado (ver A11) | `canonical-indicators-dashboard.tsx:146-177`; `prevention-section.tsx:112-125` |
| A12 | no_reprobado | cambio: el medidor ya no se dibuja en 0 cuando no hay avance acreditado; persiste que el panel no dice la causa (borrador, sin acreditar, sin actividades) | cambio (ver A12) | `resumen-view.tsx:287-308`; `pdtp/page.tsx:104-107` |
| A13 | persiste (ronda 3) | cambio: identificación por RUT y respuesta «cambio» corregidas (PRF y TRB coinciden); persiste fricción residual (Enter no verifica, mensaje de formato) | confirmado (ver A13) | `evaluaciones.ts:144`; `ppa-form-steps.tsx:82-103` |
| A14 | persiste (ronda 3) | persiste en dos partes: permisos fuera de Mis pendientes y aviso de «habilitar» mal dirigido (A14); acuse que no muestra el AST y enlace sin aviso al trabajador (pasan a F19 y F20) | confirmado (ver A14) | `operational-work-queue.ts:674-1475`; `prevention-permits.ts:189-197`; `prevention-ack-public.ts:53-62` |
| A15 | persiste (ronda 3) | corregido en código (PRF): botón deshabilitado al guardar y `clientSubmissionId` idempotente en el reporte de incidente. Distinto es F27 (doble toque en el PPA) | corregido, refutado en vivo (EV-2026-0002: un solo registro) | `incident-report-form.tsx:547`; `prevention-incident-reports.ts` |
| M1 | no_reprobado | persiste, Alto: 66 toques y 62 respuestas (línea base 58 y 60) | confirmado (ver M1) | `section-block.tsx:57-109`; `item-answer-control.tsx:177-187` |
| M2 / M27 | persiste (ronda 3) | persiste fuera de Mantención. Conciliado: MEC encontró el service worker y la cola en el código de la app del mecánico (`lib/mantencion/client/pwa.ts:20-48`, falta confirmar en teléfono real); PRF, SOL y TRB muestran que inspecciones, entregas, solicitudes, recepción y acuse no tienen respaldo | cambio (ver M2) | `re20-pwa-register.tsx:7-20`; `use-request-form.ts`; `public/sw.js:100` |
| M3 | persiste | persiste, Crítico* (PRF, JPR, SUP): relato y potencial se piden de nuevo en el preliminar | confirmado (ver M3) | `re20/stages/preliminar.tsx:148-160,64-70` |
| M4 | no_reprobado | persiste, Medio (MEC, JMA); ya hay frases explicativas bajo cada estado de la nota (mejora) | confirmado (ver M4) | `work-order-states.ts:32-40`; `parts-note-status.ts:~17-45` |
| M9 | no_reprobado | persiste, Medio | no probado (ver M9) | `spare-part-search.ts:7-12,~84-99` |
| M10 | no_reprobado | persiste, Alto | confirmado (ver M10) | `mechanic-app-install-dialog.tsx:7-21`; `app/page.tsx` |
| M11 | no_reprobado | persiste, Alto | confirmado (ver M11) | `app-login.tsx:36-83`; `recuperar/[token]/page.tsx:39-57` |
| M12 | no_reprobado | persiste, Alto [verificar en vivo] | confirmado (ver M12) | `dashboard-domains.ts:72-131` |
| M13 | no_reprobado | persiste, Alto. Conciliado: MEC ve etapas y motivo (mejora desde la ronda 3); JMA muestra que al pasar a compra la nota sale de Mis pendientes | confirmado (ver M13) | `parts-note-model.ts:~120-140`; `work-queue-sources.ts:277-320` |
| M14 | no_reprobado | persiste, Medio | confirmado (ver M14) | `home-screen.tsx:~243-257` |
| M15 | persiste (ronda 2) | persiste, Alto | confirmado (ver M15) | `incident-workflow-panel.tsx:125-130,338-339`; `prevention-incidents.ts:1693-1766,2412-2421` |
| M17 | persiste (ronda 3) | cambio: el diálogo de CAPA ya abre y deriva (PRF y JPR coinciden); queda el botón apagado sin decir por qué y sin responsable sugerido | cambio (ver M17) | `finding-dialogs.tsx:73-90,102-142` |
| M18 | cambio (con el enlace firmado no ocurre) | cambio: sin enlace firmado, la identificación manual sigue rechazando al enviar (TRB); PRF lo ve mejorado porque usa el enlace | confirmado (ver M18) | `evaluaciones.ts:98,135-139` |
| M19 | no_reprobado | persiste, Alto | confirmado (ver M19) | `mant-app.tsx:~129-131`; `lib/mantencion/contracts/records.ts:15` |
| M21 | persiste (ronda 3) | corregido en código. Conciliado: JPR dijo «lista plana sin búsqueda» en el diálogo de CAPA; el `Select` compartido abre buscador desde 8 opciones (`components/ui/select.tsx:174-185`, verificado leyendo el código) y la entrega y el reporte usan selectores con búsqueda (PRF). Lo que queda de JPR (sin responsable sugerido) está en M17 | consistente en vivo: el selector de responsable de CAPA trae buscador (12 opciones) | `select.tsx:174-185`; `delivery-form.tsx:364` |
| M22 | corregido/retirado parcial | persiste parcial: `jefe_terreno` ya crea permisos (corregido); `supervisor_terreno` sigue sin acceso (SUP). Crítico* por supuesto de negocio | confirmado (ver M22) | `modules/prevention/manifest.ts:565-570,1138-1141` |
| M23 | no_reprobado | persiste. Conciliado: PRF lo ve Bajo (puede entrar a Entregas); SOL y APR Alto (el solicitante tiene solo `deliveries:view`). Manda el rol | confirmado (ver M23) | `request-form.tsx:585-648` |
| M24 | persiste (E6) | cambio: para el solicitante dejó de persistir (SOL); persiste en la recepción en oficina (APR, E6 no confirmable en código) | no probado (ver M24) | `receiving/actions.ts:126`; `lib/action-error.ts:18-35` |
| A4, A9, A10, A1 a A3, A6, B1–B16, C2, C4, C5, I1–I7, M5–M8, M16, M20, M25, M26 | — | no_reprobado (fuera de alcance o no tocado). Relaciones citadas por personas: C2 (F54), C5 (M17), M7 (F29), M26 (F35) | no probado en vivo | — |
| M6 | retirado | retirado | retirado | — |

## Ciclos ejecutados
Los siete flujos se corrieron en vivo, de punta a punta, con la cuenta de cada rol. Un paso hecho por un rol ajeno se anota como fricción en lugar de completarlo por encima en silencio.

| Ciclo | Resultado | Dónde se detuvo / pasos con rol ajeno |
|---|---|---|
| 1 OT con repuestos (grupo A, faena BIODIVERSA) | **Cerró.** OT-BIO-0001 creada por jefe.mant (6 toques) → asignada a mecanico1 → ingreso (app, 6 toques) → NP de 2 líneas (8 toques) → aprobador.np acepta y envía a compra (1 toque) → prueba de «no se consigue» → OC-2026-0004 emitida → recepción en faena por admin.contrato (2 toques) → correctiva MC-BIO-0001 → salida de taller (5 toques) → recepción del equipo por jefe.mant (2) → conformidad de admin.contrato (3) → OT cerrada → supervisor observó y el mecánico respondió | Se detuvo en la OC: «Cataloga el repuesto antes de emitir la OC…» sin botón (F59); hubo que eliminar la OC y rehacerla. El rodeo de «no se consigue» necesitó a Secretaría (A7: el jefe no puede cancelar la solicitud que genera la nota). La recepción en faena la hizo admin.contrato porque el solicitante real de la nota (aprobador.np) no recibe y scoped no comparte faena con la OT. Recepción en oficina (E6) no ejercida |
| 2 Inspección → hallazgo → CAPA (grupo B, Faena E2E) | **Cerró con rol ajeno.** prev.faena (teléfono) crea y ejecuta INSP-2026-0001 con 5 ítems, 1 no conforme, 2 firmas (22 toques) → jefa.prevencion revisa y cierra («Inspección revisada y cerrada.») tras derivar el hallazgo a CAPA-2026-0002 con responsable jt → jt no puede ver ni abrir la CAPA (A8) → la jefa la reasignó a prev.faena (rol ajeno) → prev.faena la inicia, sube evidencia y la envía a verificación → jefa.prevencion no puede verificarla por segregación (la creó) → audit.jefatura (jefa_chome) verifica y cierra | jt sin acceso a la CAPA asignada; la jefa no puede verificar lo que derivó; el cierre solo lo tiene jefa_chome o admin. Ningún paso avisó (F71) |
| 3 Accidente RE-20 (grupo C) | **Cerró** (EV-2026-0001 «Cerrado», stepper 7/7 coherente) con **cuatro pasos hechos por un rol distinto al previsto**: declaraciones y DIAT por jefa.prevencion (el responsable DIAT asignado, prev.faena, y jt no acceden a datos reservados; F73); calidad por audit.jefatura (la jefa integra el equipo; F31); confirmación de la difusión por jefa.prevencion porque audit.sup-terreno no puede (F37); cierre del incidente por **Admin** (audit.jefatura quedó bloqueada: «Quien completó la investigación no puede cerrar…», F75) | Se atrapó en «Medidas inmediatas» con el expediente completo (F74); «Avanzar» exigió una CAPA recién al tocarlo (F76); cierre bloqueado por el sexo no pedido (F75). En cada entrega «¿el siguiente se entera?»: **no, ninguna** (F1, 0 de 10). Reporte, preliminar (30 toques), seguimiento CPHS y sesiones del comité se hicieron por su rol |
| 4 EPP (grupo B) | **Cerró con una salvedad.** scoped crea SOL-0001 (casco con stock, «Continuar») y SOL-0002 (guantes + ítem libre) → audit.jefatura aprueba ambas → audit.secretaria crea OC-2026-0002, la emite, registra llegada a oficina (REC-2026-0001), despacha la guía GDI-000001 → scoped confirma llegada a faena (REC-2026-0002) → prev.faena (teléfono) entrega 2 cascos con firma desde stock (ENT-2026-0003, kardex «−2 · Saldo 8») | SOL-0001 («ya está en bodega») no se resolvió dentro del flujo: queda «Falta crear la orden de compra.» (F64); el ítem libre de SOL-0002 queda sin despachar (F67). El solicitante pudo seguir el pedido solo hasta la aprobación y la llegada a oficina; entre «OC emitida» y «guía despachada» no recibió ningún aviso (F16) |
| 5 PPA (grupo D) | **Cerró.** Prev.faena obtiene el enlace firmado en el teléfono (≈5 toques tras abrir la pantalla); el trabajador (RUT de la dotación de Faena E2E) hace 3 PPA autorizados (con «hubo cambio», doble toque y offline con sincronización) y 1 detenido → prev.faena revisa (9 toques, CAPA-2026-0001), vincula evidencia por enlace (la foto fue rechazada) y declara controles → jefa.prevencion verifica y autoriza el reinicio → el trabajador recarga y ve «El supervisor autorizó el inicio» | Foto rechazada (F28); la tarea «Verificar corrección» le aparece a quien no puede (F84); el trabajador no se entera de la autorización (F25). Sin enlace firmado: identificación manual rechazada al final (M18) y un PPA manual sin señal nunca se envía (F24). No se cerró administrativamente |
| 6 Permiso de trabajo (grupo D) | **Cerró con ayuda de Admin en un paso.** Sin tipos de permiso (E7) admin cargó los 5 de Chome por la UI (F81). jt creó PT-2026-0001 (Trabajo en altura, supervisor jefe.faena, peligro de MIPER, cuadrilla de 2), escribió el AST, verificó 6 controles, «Enviar a aprobación» (con motivo) → 2 trabajadores acusaron por enlace en el teléfono (1 toque c/u) → prev.faena aprobó y habilitó (con motivo) → extendió hasta 21:58 → jt detuvo → prev.faena habilitó de nuevo → prev.faena cerró | jt no puede reanudar tras detener (F83); motivo de 10+ caracteres en cada paso (F82); el enlace de acuse no le llega al trabajador por ningún canal (F20, F87); el permiso no está en `/pendientes` de nadie (A14). audit.sup-terreno: sin acceso (M22) |
| 7 Ley Karin (grupo D) | **Se detuvo en Legal y RRHH; cerró solo con Admin.** legal.rrhh presentó la denuncia (5 clics, 3 campos obligatorios, folio RES-2026-PCFD1DRX); no puede ver ni investigar el caso, tampoco audit.jefatura ni jefa.prevencion (C1). Admin destrabó: medidas de resguardo → inicio de investigación → informe a la DT → cierre (4 diálogos de solo fecha, 8 clics; la derivación a la IT queda «No») | C1: el caso no existe para Legal; el aviso «Nueva denuncia reservada» fue a admin y comprador. F34: nada escrito en las etapas |
| Gerencia en 30 s (grupo D) | Subgerente y Legal sin tablero propio e idénticos (M12); audit.jefatura con tablero completo; cola de aprobaciones sin monto (F35); PDTP con 13 % y 100 % para el mismo programa (A11); jefa sin auditoría de accesos (F32); audit.subgerente sin `/aprobaciones` | — |

## Fallas del ambiente
Las fallas del ambiente no se puntúan; se anota si bloquearon y qué ciclo detuvieron.
- **E1.** El almacenamiento reservado no tenía permisos de escritura (EACCES). Corregido (ronda 3). En vivo no se manifestó: la evidencia de CAPA («storage/capa-evidence/…») y el acta firmada (PNG) se subieron sin error.
- **E2.** Crear una OC fallaba. Corregido (ronda 3); en vivo se crearon OC-2026-0002, -0003 y -0004.
- **E3.** Faltaba la cuenta dev.sup-faena. Corregido (ronda 3); no se usó.
- **E4.** RUT anonimizados con dígito verificador inválido. Corregido (ronda 3); el RUT de la dotación de prueba verificó bien.
- **E5.** Correo configurado pero sin probar; en la pasada estuvo **apagado** (`SMTP_DISABLED`). Afecta a todos los hallazgos de aviso (F1, F2, F3, F4, F11, F16, F47, F48): se puntúan por el diseño del aviso (campana y tabla `notifications`), no por si el correo sale.
- **E6.** Falta `warehouse.office_worksite_id`; la recepción en oficina falla. **En este ambiente el ajuste existe** (`ws-oficina-e2e`) y la recepción en oficina funcionó: E6 no se pudo reproducir y M24 queda sin probar [verificar en producción].
- **E7 (nueva).** La siembra sintética de dev falló a medias sobre el fixture: OT, notas de pedido, registros de mantención, incidentes, CAPA, permisos, PPA y casos Ley Karin partieron en cero, y los tipos de permiso también (E-D-3). Se crearon por la UI durante los flujos. **No bloqueó**, pero costó un paso con rol ajeno (Admin cargó los 5 tipos de permiso) y explica F81.
- **E8 (nueva).** El fixture E2E traía roles propios en vez de los del sistema. Corregido sincronizando el RBAC: se midió con los grants de fábrica.
- **E9 (nueva).** Límite de login por IP: sin la cabecera de Cloudflare la clave es `unresolved` (`lib/security/login-rate-limit-ip.ts`, `lib/auth/auth.ts:90`), así que los cuatro recorridos compartieron un mismo contador y quedaron **bloqueados 8–15 min** (el log dice «CredentialsSignin: Blocked for 15 min»; la interfaz solo mostró «Correo o contraseña incorrectos.» sin decir que era un bloqueo). Lo anotaron los cuatro grupos (E-A-2, E-B-1, E-D-1). **Bloqueó** el inicio de sesión de todos los ciclos durante ~7–15 min (A, B y D esperaron o reutilizaron sesiones guardadas). En producción, detrás de Cloudflare, la clave es la IP real: es artefacto del ambiente; pero **una faena entera detrás de una misma IP pública compartiría el contador** (relacionado con F23) [verificar en producción]. Aparte, la interfaz no distingue «bloqueado» de «clave incorrecta».
- **E-A-1 (artefacto del método).** Restaurar el estado de Playwright con IndexedDB corrompe los Blob de las fotos en cola: el registro quedó «Failed to execute 'set' on 'FormData': parameter 2 is not of type 'Blob'». Se repitió en una sesión limpia y subió bien. Nota de producto: ese error nunca se mostró al usuario (el aviso decía «la plataforma no responde, se reintenta sola»). Bloqueó una repetición del registro del mecánico, no el ciclo.
- **E-A-3.** scoped no pudo iniciar sesión en el recorrido A (por el bloqueo E9) y no comparte faena con la OT: la recepción del solicitante «scoped» del flujo 1 no se hizo.
- **E-B-2 / E-D-2.** La cuenta scoped no entra con la clave por defecto de `login()`: el fixture le asigna otra clave (no es un defecto de la plataforma). El grupo D no pudo usarla y usó legal.rrhh para la denuncia Karin.
- **E-B-3.** En `jefa.prevencion` y `comprador` caen avisos de otros dominios (permisos de trabajo, OC, inspecciones) por los permisos de fixture: ruido de campana; D lo vio también en el PPA detenido y la denuncia Karin (F85). No bloqueó.
- **E-C-1.** Los usuarios `admin.contrato` y `contrato` no iniciaron sesión desde el script del grupo C (timeout en el login). El grupo A sí usó admin.contrato con éxito: pudo ser el bloqueo E9 en otra ventana de tiempo. No bloqueó: el paso «Administrador de contrato» de la DIAT lo hizo la jefa.
- **E-C-2.** `context.setOffline(true)` de Playwright hace fallar `reload()` aunque el service worker esté instalado y controle la página: «recargar sin señal» del RE-20 no se pudo medir (la cola local sí). No bloqueó ningún ciclo.
- **E-A-4.** Tras volver la señal por CDP, el registro del mecánico tardó ~60 s (sondeo); no se probó el evento `online` en un teléfono real.
- Sin 500 ni páginas caídas en las rutas recorridas por C ni por D.

## Crítico
Siete hallazgos, los siete confirmados en vivo. Solo F18 se sostiene sin supuestos de perfil ni de negocio (con la frecuencia del PPA diaria, supuesto). Los otros seis llevan `*`.


### F1. Nada del RE-20 llega como aviso ni como pendiente: el siguiente de la cadena no sabe que le toca *
- **ID:** F1 (nuevo; parte de A8 desdoblada)
- **Tipo:** visibilidad
- **Persona:** JPR, PRF, SUP, CPH
  - JPR: «Tengo que preguntarle a cada responsable si ya hizo su etapa y ellos no saben que les toca; llevo el caso persiguiendo a la gente.»
  - PRF: «Reporté el accidente y no veo en ninguna lista que me faltan el preliminar y las declaraciones; me acuerdo yo.»
  - SUP: «No sé que tengo que hacer el preliminar hasta que me llama el prevencionista; la plataforma no me dice nada y las 3 horas corren igual.»
  - CPH: «Nadie me dijo que me tocaba. Me entero si el prevencionista me llama o si se me ocurre entrar a Incidentes y abrir el expediente.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 3 · Adopción 3* → Crítico*
- **Choque con el perfil:** CPH, uso esporádico sin capacitación [validar]: de ahí sale la Adopción 3. Sin esa subida, Adopción 2 y el hallazgo es Alto. SUP «enterarse sin entrar a buscar» [validar]. La Frecuencia 2 es supuesto de JPR/PRF (accidente mensual o menos en SUP y CPH).
- **Origen:** exploración (JPR, SUP, CPH) y checklist (PRF)
- **Dónde:** Mis pendientes y notificaciones de `/prevencion/incidentes/[id]` · `lib/services/prevention-incidents.ts:72,999` (única `createNotifications` del servicio), `993-1010` · `lib/services/operational-work-queue.ts` (sin fuente de incidentes; `1344-1410` solo cadencia, mandato y programa del comité) · `lib/services/prevention-attention.ts` · `lib/services/prevention-incident-reminders.ts:40-125` · `lib/prevention/incidents.ts:559-560` (tareas con rol «Comité Paritario»)
- **Evidencia:** en todo `prevention-incidents.ts` solo hay un envío de aviso (el caso «No lo sé» al reportar, a `incidents:notify`). Completar la investigación, aprobar calidad, marcar difusión (`pending_confirmation`, línea 3401), dejar un seguimiento o crear el preliminar y la difusión no notifican a quien sigue. `grep` de «incident» en `operational-work-queue.ts`: sin resultados. El recordatorio cada 3 h solo cubre los carriles legales (DIAT, DT, SEREMI, reinicio). Las tareas `post_accident_meeting` y `accident_followup` solo viven dentro del expediente.
- **En vivo (confirmado):** flujo 3 (EV-2026-0001): en las 10 entregas de la cadena `notifications` con `entity_href like '%incident%'` = 0 filas; `/pendientes` de jt, audit.sup-terreno, audit.cphs, prev.faena y jefa.prevencion nunca listó el accidente y la campana de audit.cphs dice «Sin notificaciones». Cada etapa solo dice «Quién: Investigador / Administrador de contrato / Revisor de calidad / Jefatura de terreno / Comité Paritario» (un rol, no una persona). Un accidente «Grave» (EV-2026-0003) muestra bien la guía «avisa ahora por teléfono 600 42 000 22», pero no avisa a nadie de la plataforma, ni a Prevención (refuerza C3 y F47). El que entregó sí ve en qué va, pero solo si abre el caso. Ejes sin cambio; la Adopción 3* sigue siendo supuesto de perfil.
- **Atajo probable:** perseguir por teléfono o WhatsApp con una planilla aparte de quién debe qué (JPR); dictarle los datos al prevencionista (SUP); hacer la reunión y el seguimiento de palabra sin registrarlos (CPH).
- **Requisito:** informe preliminar en 3 h, DIAT con plazo legal, reunión al reintegro y seguimiento cada 14 días (RE-20-08), difusión confirmada por otra persona.
- **Corrección:** no quita ningún paso, solo lo anuncia. (1) Aviso inmediato al siguiente de la cadena: reporte → quienes tienen `incidents:investigate` e `incidents:diffuse` de la faena («Preliminar de INC-xxxx: te quedan 3 h»); investigación completa → revisores de calidad; calidad aprobada → quienes confirman la difusión; informe definitivo → CPHS de la faena. (2) Una fuente «incidente» en la cola con la misma regla de elegibilidad por permiso (`work-queue-eligibility.ts`) y enlace a `?etapa=`. (3) Ver C3, F37 y F47 para los avisos que se solapan.

### A8. Una CAPA se le puede asignar a quien no la ve ni la puede abrir, y el aviso llega al día siguiente y lleva a «Sin permisos» *
- **ID:** A8 (previo, ahora solo la parte CAPA)
- **Tipo:** bloqueo, visibilidad
- **Persona:** JPR, SUP
  - JPR: «Asigno la CAPA y no sé si la persona la ve, la puede abrir o la puede cumplir; después tengo que llamarla para que haga lo que le asigné.»
  - SUP: «Me llegó un correo que dice que tengo una CAPA, hago clic y me dice que no tengo permisos; en Mis pendientes no sale, y el botón de volver me lleva a otra pantalla que tampoco abre.»
- **Ejes:** Bloqueo 3 · Frecuencia 2 · Alcance 2 · Adopción 3* → Crítico*
- **Choque con el perfil:** SUP «enterarse de lo que le toca sin entrar a buscarlo» [validar] (de ahí la Adopción 3). La Bloqueo 3 y la Frecuencia 2 dependen de dos supuestos: que el negocio quiera CAPA ejecutadas por terreno y que se asignen semanalmente (JPR; SUP dice mensual). Si el negocio no lo quiere, queda el defecto del selector y del aviso tardío (Alto). **[verificar en vivo]** los permisos `capa:*` de `jefe_terreno` y `supervisor_terreno` en `/admin/roles`.
- **Origen:** checklist (JPR) y checklist (SUP)
- **Dónde:** `/prevencion/inspecciones/[runId]` y `/prevencion/capa/[id]` · `app/(app)/prevencion/inspecciones/[runId]/page.tsx:59-61` · `lib/services/prevention-capa.ts:1111-1133,363-370` · `lib/services/work-queue-eligibility.ts:56-61` · `lib/services/prevention-capa-reminders.ts:25-35,80-96` · `lib/cron-cadence.ts:15` · `app/(app)/prevencion/capa/[id]/page.tsx:38-40` · `lib/services/operational-work-queue.ts:1224-1236`
- **Evidencia:** el selector lista a todo usuario activo de la faena (`listWorksiteAssignableUsers`) sin mirar permisos; `assertActiveResponsible` solo valida que esté activo. La fila de CAPA en Mis pendientes se arma solo para quien tenga `capa:manage/complete/verify/close`. El aviso «CAPA asignada» lo crea el cron diario (cadencia 26 h), no al derivar. La página exige `prevention:capa:view` y si falta redirige a `/forbidden?desde=/prevencion/capa`; `jefe_terreno` y `supervisor_terreno` no tienen ningún `prevention:capa:*` (solo `pdtp:action:manage`). La página prohibida ofrece «Volver a Acciones CAPA», que tampoco puede abrir.
- **En vivo (confirmado):** jefa.prevencion derivó el hallazgo de INSP-2026-0001 a CAPA-2026-0002 con responsable «JT Asignado E2E»; el selector «Responsable» lista a todos (jt, jefe faena, scoped, Comité Paritario, supervisor de terreno). jt: `notifications` = 0, campana «Sin notificaciones», `/pendientes` (10 acciones) sin CAPA, sin «Acciones correctivas» en el menú; `/prevencion/capa/<id>` redirige a `/forbidden?desde=%2Fprevencion%2Fcapa`: «Sin acceso · Sin permisos suficientes · Tu cuenta no autoriza esta vista… pide a un administrador que revise tus roles…», y «Volver a CAPA» lleva a otra vista prohibida. Reasignarla a prev.faena tampoco avisó (0 filas), aunque sí le apareció en Mis pendientes («Gestionar CAPA-2026-0002 · Abrir CAPA»): para seguir el flujo la jefa tuvo que reasignarla (paso con rol ajeno). Mismo resultado en la CAPA del incidente (CAPA-2026-0003). Con grants de fábrica; en producción manda `/admin/roles`. Lo del aviso «al día siguiente» (cron) no se midió: al asignar hubo 0 avisos. Supuesto de negocio sin cambio, la severidad conserva el `*`.
- **Atajo probable:** ignorar el aviso y pedirle por WhatsApp al prevencionista que cierre la CAPA por él, o dejarla vencer hasta que escale; llamar al responsable (JPR).
- **Requisito:** segregación y verificación de la CAPA (quien ejecuta no verifica); el responsable debe poder declarar la implementación con evidencia.
- **Corrección:** (1) en el selector, excluir o marcar «no puede cumplirla» a quien no tiene `capa:complete` en esa faena; (2) si el negocio quiere CAPA en terreno, dar `capa:view` y `capa:complete` a esos roles y que la rama `capa` de la cola use ese permiso; (3) crear el aviso al asignar o reasignar (el `dedupeKey` actual evita repetirlo en el cron) con enlace a la CAPA; (4) mientras tanto, que el aviso de un responsable sin acceso vaya también a quien tiene `capa:manage` de la faena, y que `/forbidden` diga «Esta acción no puede abrirla tu rol; la gestiona Prevención».

### M3. El informe preliminar vuelve a pedir el relato, el potencial, la fecha y la jefatura que el reporte y la sesión ya tenían *
- **ID:** M3 (previo)
- **Tipo:** esfuerzo, retrabajo
- **Persona:** PRF, JPR, SUP
  - PRF: «Ya conté qué pasó y ya dije el potencial; ahora me lo pregunta de nuevo y con otras palabras.»
  - JPR: «Escribo el relato y el potencial en el reporte y me los vuelven a pedir en el preliminar.»
  - SUP: «Ya conté qué pasó cuando reporté y ahora me lo piden otra vez, más mi propio nombre y la fecha de hoy.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 3* → Crítico*
- **Choque con el perfil:** PRF «sabe menos de prevención que la jefa» y «qué decisiones técnicas le cuestan» está [validar]: la Adopción 3 es supuesto. Sin la subida, Adopción 2 con Frecuencia 2 da Alto. La Frecuencia 2 es de JPR; PRF y SUP dicen mensual o menos.
- **Origen:** checklist (PRF, JPR, SUP)
- **Dónde:** `/prevencion/incidentes/[id]` etapa Aviso y preliminar · `app/(app)/prevencion/incidentes/[id]/re20/stages/preliminar.tsx:64-70,131-134,141-160` · `lib/services/prevention-incident-re20-schema.ts:28-36` · `reportar/incident-report-form.tsx:503-514` · `lib/services/prevention-incidents.ts:188,197,859,869,2554` · `incidentes/[id]/page.tsx:284` · `re20/stages/diat.tsx:160-177`
- **Evidencia:** el reporte guarda `potentialSeverity` (Baja/Media/Alta/Crítica/Fatal, por defecto `low`) e `initialNarrative`. El preliminar los pide de nuevo: «Potencial del evento» (Bajo/Medio/Alto/Grave o fatal) con «Sin indicar» y «Descripción de lo ocurrido» obligatoria y vacía, más «Jefatura a cargo» y «Fecha del informe» vacías aunque `ws.currentUser` y `todayInChile()` están a mano. Son 4 de 13 a 15 datos obligatorios. Ninguna lectura de `potentialSeverity` ni de `initialNarrative` en `re20/`. La DIAT sí reutiliza el relato y los datos del reporte (mejora) pero pide «Gravedad» y «Qué hacía la persona» otra vez.
- **En vivo (confirmado):** jt, teléfono 375×812, etapa 1 «Aviso y preliminar» del flujo 3: al abrir, Jefatura a cargo vacío, Fecha del informe «Seleccionar fecha», Potencial «Sin indicar» y Descripción vacía, aunque el reporte tenía el relato y el potencial «Alta». El bloque «Qué pasó» muestra tipo, fecha y lugar del reporte («Estos datos vienen del reporte…») pero no el relato. 4 de 13 datos repetidos. La DIAT sí reutiliza el relato («Lo que ya sabemos») pero pide otra vez «Gravedad*» y «Qué hacía la persona…*»; las declaraciones piden otra vez «Nombre de la persona*» (ya está «Trabajador E2E» en el caso) y el triage pide por tercera vez «Medidas inmediatas» (reporte, preliminar y triage).
- **Atajo probable:** pegar el relato resumido o «ver reporte» y elegir cualquier potencial para poder terminar.
- **Requisito:** el informe preliminar (RE-20-02) tiene sus campos y plazo normados; el potencial «Grave o fatal» activa el árbol de causas.
- **Corrección:** precargar la descripción con `initialNarrative`, el potencial con la traducción de la gravedad del reporte (Crítica y Fatal a «Grave o fatal»), la jefatura con la sesión y la fecha con hoy; todo editable, obligatorio y marcado «Viene del reporte». Mostrar la misma escala en el reporte y en el preliminar. En la DIAT, precargar «Gravedad». Ver F29 (ayuda al elegir) y la tensión «preliminar» de la matriz.

### M22. El supervisor de terreno no tiene ningún acceso a permisos de trabajo: ni los ve ni puede solicitarlos *
- **ID:** M22 (previo)
- **Tipo:** bloqueo
- **Persona:** SUP
  - SUP: «Soy el que está en la cuadrilla y necesita el permiso, pero la opción ni existe en mi menú; tengo que pedírselo al jefe de terreno.»
- **Ejes:** Bloqueo 3 · Frecuencia 2 · Alcance 1 · Adopción 3 → Crítico*
- **Choque con el perfil:** «pierde tiempo en trámites» [validar]. **Se sostiene solo por un supuesto de negocio**: que `supervisor_terreno` deba solicitar permisos (la ficha SUP lo dice, el negocio no lo ha confirmado). Si el negocio dice que es solo del jefe de terreno, pasa a Informativo y queda como decisión documentada. **[verificar en vivo]** `prevention:permits:*` de `supervisor_terreno` en `/admin/roles`.
- **Origen:** checklist
- **Dónde:** menú y `/prevencion/permisos` · `modules/prevention/manifest.ts:565-570` (nav exige `permits:view`), `1138-1141` (solo `jefe_terreno` recibe view/request/verify/suspend) · `app/(app)/prevencion/permisos/page.tsx:25-27` · `lib/services/prevention-permits.ts:353`
- **Evidencia:** `supervisor_terreno` no tiene `prevention:permits:*`: el ítem del menú no aparece y la ruta redirige a `/forbidden`. `createWorkPermit` exige `permits:request` en la faena. M22 queda corregido solo para `jefe_terreno`.
- **En vivo (confirmado):** audit.sup-terreno: `/prevencion/permisos` → `/forbidden` «Sin acceso / Sin permisos suficientes»; el menú no muestra «Permisos de trabajo»; jt sí. Con grants de fábrica (`permits:*` en `/admin/roles` en producción). Supuesto de negocio sin cambio.
- **Atajo probable:** empezar el trabajo crítico sin permiso o con uno en papel cargado después, o pedirle al jefe de terreno que lo cree.
- **Requisito:** cadena solicitar, verificar, aprobar y habilitar con roles distintos.
- **Corrección:** decisión de negocio. Si debe solicitar: `permits:view` y `permits:request` por faena (la aprobación sigue siendo de otros). Si no: decirlo en el menú o la pantalla («Los permisos los solicita el jefe de terreno») y cerrar el ID como decisión. Ver F37 (misma decisión para la difusión).

### F11. Quien aprueba las notas de pedido no recibe aviso, ni Mis pendientes, ni número en el menú *
- **ID:** F11 (nuevo)
- **Tipo:** visibilidad
- **Persona:** APR
  - APR: «Nadie me dice que hay notas esperándome. Tengo que entrar a mirar la bandeja a cada rato, o esperar que el jefe de mantención me llame.»
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 2 · Adopción 3* → Crítico*
- **Choque con el perfil:** «tiempo y atención [validar]: necesita enterarse sin ir a buscar» (supuesto); sin la subida, Adopción 2 con Frecuencia 3 da Alto. La Frecuencia 3 (aprueba a diario) es supuesto. Depende de que en producción `aprobador_np` siga con los grants iniciales **[verificar en vivo]** y de que sea una persona distinta de quien compra.
- **Origen:** exploración
- **Dónde:** aviso `lib/services/mantencion/parts-notes/notifications.ts:47-48` · Mis pendientes `app/(app)/pendientes/page.tsx:13`, `lib/services/work-queue-eligibility.ts:134` · número del menú `lib/services/mantencion/parts-notes/badge-count.ts:26-31` · `modules/mantencion-equipos/manifest.ts:111`
- **Evidencia:** `notifyPartsNoteCreated` avisa a quienes resuelven (`mant:np:manage`). `aprobador_np` solo tiene `mant:np:approve`, `mant:np:view_worksite` y `prevention:reserved_case:report`; sin `operations:view_work`, `/pendientes` lo manda a `/forbidden`. `partsNotesBadgeTier` devuelve null para él: «Notas de pedido» no lleva número. El ítem del menú no lista `mant:np:approve`.
- **En vivo (confirmado):** aprobador.np, NP-2026-0001 (equipo detenido): los avisos al enviarla fueron a supervisor, jefe.mant y admin.contrato; aprobador.np recibió 0. Su inicio dice «Nada urgente hoy en tus faenas»; el botón «Ver mis pendientes» lleva a `/pendientes` = «Sin acceso · Tu cuenta no autoriza esta vista» (variante: el propio inicio lo manda a una pantalla prohibida); el menú «Notas de pedido» no lleva número. Solo se entera entrando a Notas de pedido (pestaña Pendientes 1, urgente). Con grants de fábrica; en producción manda `/admin/roles`.
- **Atajo probable:** pedirle al jefe de mantención o al mecánico que le avisen por WhatsApp, o aprobar en lote cuando se acuerde con las urgentes esperando.
- **Requisito:** aprobar la compra es un control (D35, ADR 0001); se conserva la separación entre quien resuelve y quien aprueba.
- **Corrección:** (1) avisar también a quienes tienen `mant:np:approve` en la faena, con el texto y la urgencia actuales; (2) rama «Aprobar nota» en Mis pendientes con ese permiso y `operations:view_work` al rol (o una vista propia); (3) nivel «approve» en `partsNotesBadgeTier` que cuente las notas «enviada»; (4) `mant:np:approve` en la lista de permisos del ítem de menú.

### F18. El PPA no deja avanzar si no tienes EPP o herramientas: la única salida es marcar que sí las tienes
- **ID:** F18 (nuevo)
- **Tipo:** bloqueo
- **Persona:** TRB
  - TRB: «No tengo guantes hoy y el sistema no me deja seguir; marco igual que los tengo y listo, o dejo el celular.»
- **Ejes:** Bloqueo 3 · Frecuencia 2 · Alcance 1 · Adopción 3 → Crítico
- **Choque con el perfil:** poco tiempo y atención al inicio del turno [validar]. La Frecuencia (PPA diaria) es supuesto: la ficha no la fija. El bloqueo en sí está en el código y no depende de supuestos.
- **Origen:** exploración
- **Dónde:** `/ppa` paso 2 «Riesgos y controles» → Continuar · `app/(public)/ppa/ppa-form.tsx:55` · `app/(public)/ppa/ppa-form-steps.tsx:248` · `lib/ppa/evaluation.ts:60-65` · `lib/ppa/types.ts:62`
- **Evidencia:** `nextStep()` hace `if (PPA_REQUIRED_CONTROLS.some((control) => !controles.includes(control))) return showStepError("Confirma los controles mínimos antes de continuar.")` con `PPA_REQUIRED_CONTROLS = ["epp","herramientas"]`. En cambio `evaluatePpa` trata la falta de esos controles como motivo de detención («faltan_controles») y el diálogo «El trabajo se detendrá» existe para eso, pero nunca se llega a él. Lo mismo con «¿Qué cambió?» y «¿Cuál es el peligro?»: la ayuda dice «Si no lo describes, el trabajo se detendrá» y el formulario bloquea el paso en vez de detener.
- **En vivo (confirmado):** TRB, `/ppa` paso 2, teléfono: sin marcar EPP/herramientas, «Confirma los controles mínimos antes de continuar.» y no avanza (solo EPP: mismo texto); con «hubo cambio» sin texto, «Describe el cambio antes de continuar.» aunque la ayuda dice «Si no lo describes, el trabajo se detendrá». Nunca se llega al diálogo «El trabajo se detendrá» por falta de controles. Camino feliz: 11 toques + el RUT.
- **Atajo probable:** marcar «epp» y «herramientas» aunque no las tenga, o no registrar el PPA. El control se vuelve una declaración falsa.
- **Requisito:** el PPA existe para detener el trabajo cuando faltan controles mínimos; el motivo de detención debe quedar registrado.
- **Corrección:** conservar el control y abaratarlo: dejar continuar con los controles sin marcar y que el servidor evalúe, mostrando «El trabajo se detendrá. Faltan controles: EPP». Cambiar la pregunta a «Marca los que sí tienes» con un botón «Me falta uno» que pase a la decisión final; igual para cambio y peligro sin texto.

### F19. El acuse del permiso pide «declarar haber recibido el AST y los controles» sin mostrar ni uno *
- **ID:** F19 (nuevo; parte del acuse de A14)
- **Tipo:** comprensión
- **Persona:** TRB
  - TRB: «Me mandan un enlace, aprieto el botón y quedé firmado de algo que no leí. No sé ni qué es un AST.»
- **Ejes:** Bloqueo 0 · Frecuencia 2 · Alcance 2 · Adopción 3* → Crítico*
- **Choque con el perfil:** «conoce su tarea, no los términos de prevención (AST)» [validar]. **Se sostiene solo por ese supuesto de perfil**: tocar «Acuso recibo» sin leer es un atajo (Adopción 2); la subida a 3 es la del perfil. Sin ella es Alto. La Frecuencia 2 es supuesto.
- **Origen:** checklist
- **Dónde:** `/acuse/permiso/[id]/[token]` · `app/(public)/acuse/[kind]/[targetId]/[token]/ack-form.tsx:127-129` · `lib/services/prevention-ack-public.ts:53-62`
- **Evidencia:** la vista devuelve solo `title: Permiso ${code}`, `detail: ${taskDescription} · ${location}` y el nombre. El formulario dice «Declaro haber recibido el AST y los controles de este permiso.» y un solo botón «Acuso recibo». No hay peligros, controles, aislamientos ni cuadrilla en pantalla, ni enlace para verlos.
- **En vivo (confirmado):** TRB, `/acuse/permiso/…` (teléfono), PT-2026-0001. Texto completo de la pantalla: «Permiso PT-2026-0001 / tarea · lugar / Trabajador: … / Declaro haber recibido el AST y los controles de este permiso. / Acuso recibo». Ni peligros, ni controles, ni cuadrilla, ni enlace al AST. 1 toque, botón 309×44 px.
- **Atajo probable:** tocar «Acuso recibo» sin leer, o pedirle al supervisor que lo acuse. El acuse deja de ser evidencia de que recibió la información.
- **Requisito:** PER-001: cada integrante debe haber acusado el AST antes de activar el permiso; la constancia es legal.
- **Corrección:** conservar el acuse de un toque, pero poner sobre el botón un resumen de 3 a 5 líneas (peligros principales y controles del AST) y «Ver AST completo» plegado; cambiar la frase a «Confirmo que me explicaron los riesgos y las medidas de este trabajo». Ver F20 y F21.

## Alto
Las marcas `*` significan que el nivel depende de un supuesto (perfil [validar], frecuencia o negocio). `[verificar en vivo]`: depende de permisos reales en `/admin/roles`.
El vivo confirmó o matizó todos los hallazgos de este nivel que probó; los nuevos del vivo (F59 en adelante) y F24 (que sube de Medio) van al final.

### M2 / M27. Sin señal solo algunas pantallas tienen cola o respaldo: entregas, solicitudes, recepción, acuse, el PPA al recargar y la inspección con avance sin servidor
- **ID:** M2 / M27 (previo)
- **Tipo:** campo
- **Persona:** PRF, SOL, TRB, MEC (contraste)
  - PRF: «En la faena se me va la señal: si recargo la inspección o la entrega, o abro sin señal, no carga o pierdo lo respondido.»
  - SOL: «Estaba llenando el pedido en la bodega de la faena, se cayó la señal, recargué y empecé de nuevo.»
  - TRB: «Si se me cae la señal o la pantalla se recarga, vuelvo a escribir el RUT y a marcar todo.» / «No hay señal en el cerro y no puedo abrir el enlace hasta bajar.»
  - MEC: en Mantención sí hay service worker y cola; confirmado en vivo (Informativo).
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** señal intermitente en faena, [validar] para SOL y TRB.
- **Origen:** checklist (PRF, SOL) y exploración (TRB)
- **Dónde:** `components/pwa/re20-pwa-register.tsx:7-20` (alcance solo `/prevencion/incidentes/`) · `inspecciones/[runId]/offline-inspection-queue.ts` (solo el cierre) · `entregas/delivery-form.tsx:155-177` · `app/(app)/solicitudes/use-request-form.ts:288-289,747-750,783-792` · `recepcion/receipt-form.tsx:88-92,128-133` · `app/(public)/ppa/ppa-form.hooks.ts:70-97` (todo es estado de React) · `app/(public)/acuse/actions.ts:176-181`, `ack-form.tsx:111-136` · `public/sw.js:100-120` · contraste `reportar-incidente/report-form.tsx:23-35` y `lib/mantencion/client/pwa.ts:20-48`
- **Evidencia:** el service worker solo se registra en las rutas de incidentes, PPA y TAE. La inspección guarda en cola solo el cierre y las respuestas viven en memoria (`use-inspection-draft` sin localStorage). La entrega reintenta con el mismo id pero no tiene cola. El borrador y `beforeunload` de la solicitud solo existen para repuestos y servicios; ninguno para EPP. El PPA y el acuse no guardan el avance; `/acuse` no tiene caché ni cola. `useFormAction` sí conserva lo escrito si el fetch rechaza, y solicitud y recepción llevan clave de idempotencia, así que un reintento no duplica.
- **En vivo (cambio):** el cuadro es más matizado que el del código. MEC: el service worker está activo (`/mant-sw.js`, alcance `/m/mantencion`); sin señal dice «Sin señal · se guarda en el teléfono», la correctiva queda «Registro guardado · Folio pendiente», recargar sin señal abre la app con «Sin señal · 1 registro guardado…» y hay borrador persistente («Correctiva sin terminar · Seguir / Descartar»); al volver la señal el aviso siguió «Sin señal» y el registro tardó ~60 s en subir (MC-BIO-0001): esperó al sondeo de 60 s (en un teléfono real el evento `online` podría acortarlo, no verificado; Safari/iOS tampoco). SOL (scoped): al recargar con producto y nota se pierde todo (cantidad vuelve a 1); sin red «Sin conexión: tus datos siguen aquí. Revisa la señal y vuelve a intentarlo.» y el reintento crea la solicitud (SOL-0002). Entrega (prev.faena): mismo patrón sin red («…volver a registrarla desde aquí no descuenta el stock dos veces.»); al recargar se pierde todo; `serviceWorker.getRegistrations()` = [] en `/entregas`, `/dashboard` y la inspección. Inspección (cambio frente al código): sí hay borrador local (`localStorage chome:inspection-draft:<run>:<tab>` + IndexedDB `chome-prevention-offline`), pero sin red la barra dice «Guardado, salvo 1 respuesta incompleta» aunque el servidor no la recibió; el servidor solo guarda al «Guardar»/«Declarar». PPA: con señal instala el SW en `/ppa` y guarda en IndexedDB `ppa-offline`; recargar en el paso 2 vuelve al paso 1 sin nada. Acuse: sin SW; sin red «Sin conexión: tus datos siguen aquí…». RE-20: ver F40 (la recarga sin señal no concluyó por E-C-2). Recepción: no probada. El hueco de M2 parte MEC (¿existe la cola?) queda cerrado: existe y funciona.
- **Atajo probable:** anotar en papel o por WhatsApp y pasar los datos desde la oficina; pedir que otro cargue el pedido.
- **Requisito:** ninguno.
- **Corrección:** registrar el worker de respaldo también en `/prevencion/inspecciones`, `/entregas`, `/solicitudes/nueva` y `/recepcion/nueva`; guardar el borrador (respuestas de la inspección, EPP, PPA en `sessionStorage` sin textos sensibles) y reponerlo al abrir; dejar la página del acuse en caché al abrir el enlace. Confirmar M2 de Mantención en Chrome Android y Safari iOS reales (en iOS no hay Background Sync; el sondeo de 60 s lo cubre).

### M23. EPP que ya está en bodega: el aviso aparece al enviar, dice «cancela para utilizarlo» y no hay camino para sacarlo
- **ID:** M23 (previo)
- **Tipo:** bloqueo
- **Persona:** SOL, APR, PRF
  - SOL: «Ya llené todo y me dice que hay en bodega; ¿quién me lo da? Si cancelo pierdo lo escrito, así que sigo con la compra igual.»
  - APR: «Me dice que hay en bodega, pero no me dice cómo lo saco. Termino mandando la compra igual, y se compra lo que ya tengo.»
  - PRF: «Me avisa que hay stock, bien, pero luego tengo que salir y buscar el producto en Entregas.» (Bajo para ella: puede entregar.)
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** SOL y APR no conocen el circuito de bodega y entregas [validar]. Conciliado: PRF Bajo porque tiene `deliveries:create`; SOL tiene solo `deliveries:view` **[verificar en vivo]**.
- **Origen:** checklist
- **Dónde:** `app/(app)/solicitudes/request-form.tsx:585-648` (diálogo «Hay EPP disponible en bodega») · `solicitudes/actions-module/submit.ts:187-199` · `lib/services/epp-stock-availability.ts` · `solicitudes/item-editor.tsx` (el selector no muestra stock) · `use-request-form.ts:303`
- **Evidencia:** el stock se revisa solo en el envío (`createSubmittedRequest` devuelve `epp-stock-warning`). Los botones son «Cancelar y volver al formulario» y «Continuar con la solicitud»; ningún enlace a Bodega ni a Entregas con el producto cargado. El texto dice «Puedes cancelar para utilizarlo o continuar de forma explícita con la solicitud de compra».
- **En vivo (confirmado):** scoped, `/solicitudes/nueva`: al enviar, el diálogo «Hay EPP disponible en bodega … Puedes cancelar para utilizarlo o continuar de forma explícita con la solicitud de compra.» con «Casco EPP E2E · Ubicación: Faena E2E · Cobertura total · Solicitado: 2 · Disponible: 10» y solo «Cancelar y volver al formulario» / «Continuar con la solicitud», sin enlace a Bodega ni a Entregas; el selector de producto no muestra stock. Seguimiento del caso: el aviso no se ve en `/aprobaciones` ni en `/compras/nueva`, y cuando prev.faena entregó los 2 cascos desde stock (ENT-2026-0003, kardex «−2 · Saldo 8») la solicitud SOL-0001 siguió viva: ver F64. Solicitud: 8 toques; entrega: 10 toques.
- **Atajo probable:** continuar con la compra aunque haya stock, o pedir por WhatsApp al prevencionista que lo entregue.
- **Requisito:** evitar compras duplicadas de EPP con stock es un control.
- **Corrección:** mostrar la disponibilidad en la fila del ítem apenas se elige producto y talla, y en el diálogo agregar una acción real: «Entregar desde bodega» (abre `/entregas` con faena y producto cargados) o «Pedir entrega» con aviso a quien entrega. Conservar «Continuar con la solicitud». Si la cobertura es parcial, ofrecer sacar lo disponible y comprar la diferencia.

### F2. Los avisos urgentes llegan solo por campana y correo; ningún aviso llega al teléfono
- **ID:** F2 (nuevo)
- **Tipo:** visibilidad
- **Persona:** PRF, MEC (JMA relacionado en F9)
  - PRF: «Recorro la faena con el teléfono y no abro el correo: me entero de que un trabajo está detenido cuando vuelvo a la oficina.»
  - MEC: «Me llega un correo que abre otra pantalla de computador… mejor abro la app o llamo.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** PRF «tiempo y atención repartidos en terreno» (ficha); MEC poca lectura [validar].
- **Origen:** exploración
- **Dónde:** `lib/services/notification-create.ts:62-110,160-195` · `lib/services/ppa-module/evaluaciones.ts:255-269` · `lib/services/prevention-permits.ts:177-187` · `components/mantencion/app/use-mant-runtime.ts` (sin push ni lista de avisos)
- **Evidencia:** «PPA detenido: requiere revisión» y «Permiso de trabajo por aprobar» crean una fila en la campana y un correo; no hay web push ni SMS (sin `pushManager` ni `web-push` en el repositorio; ya existe `pwa_devices`). El aviso de PPA llega a todos los usuarios con `ppa:review` de la faena, sin dueño. Dentro de `/m/mantencion` no hay campana. El estado del correo en dev es «configurado pero sin probar» (E5).
- **En vivo (confirmado):** mecánico en el teléfono: los avisos (OT asignada, observación, repuesto llegado) solo existen como campana y correo; la app no tiene lista de avisos, solo el aviso dentro del inicio al abrir o actualizar. prev.faena: `serviceWorker.getRegistrations()` = 0 y sin permiso de notificaciones; la tabla `notifications` solo alimenta la campana. `public/sw.js` no tiene manejador `push` (0 coincidencias). Los avisos del PPA detenido, del permiso por aprobar y de la denuncia llegan en bloque a todo el que tenga el permiso, incluido `comprador` (ver F85). No se probó el push del navegador (el correo está apagado).
- **Atajo probable:** que el trabajador llame o escriba por WhatsApp; esperar a que jefatura llame.
- **Requisito:** ninguno.
- **Corrección:** aviso al teléfono solo para lo urgente (PPA detenido, permiso por aprobar, «No lo sé», OT asignada o devuelta, observación) con enlace directo (usar `pwa_devices`); el resto sigue en la campana. Mientras tanto, mostrar en el inicio de la app «Nueva: OT-…» al refrescar el catálogo. Ver F10 para no añadir ruido.

### A5. Un dato mal ingresado no se corrige: el mecánico no tiene acción y el jefe debe anular y rehacer el registro entero, incluso reabrir la OT
- **ID:** A5 (previo)
- **Tipo:** retrabajo
- **Persona:** MEC, JMA
  - MEC: «Puse mal el horómetro al ingresar o pedí el filtro equivocado y no puedo arreglarlo; tengo que llamar al supervisor.»
  - JMA: «Solo se equivocó en el horómetro y tengo que anular todo, reabrir la OT y llenar de nuevo el checklist en una pantalla de teléfono.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** MEC poco tiempo; JMA tiempo repartido entre escritorio y terreno [validar]; rehacer un formulario largo en la vista de teléfono pesa más.
- **Origen:** checklist
- **Dónde:** `components/mantencion/app/record-detail-sheet.tsx:~129-165` · `ot-sheet.tsx:~84,~244-250` · `my-notes-sheet.tsx` · `app/(app)/mantencion/registros/[id]/page.tsx:62,132-136` · `components/mantencion/app/use-correction-link.ts:6-9` · `lib/services/mantencion/record-lifecycle.ts:83-93` · `records-filters.ts:259-263`
- **Evidencia:** «Corregir y reenviar» solo existe para registros rechazados por el servidor o con enlace `?corregir=` que genera jefatura tras anular. El odómetro del ingreso o la cantidad de la nota ya enviada no tienen acción (el mecánico no tiene `mant:np:manage`). `correctionHref` abre un registro nuevo en la app del mecánico. Anular responde «La OT {folio} ya salió de taller: reábrela antes de anular {registro}». No existe edición de un campo con historial. Mejora respecto de la ronda anterior: las alertas de datos imposibles ya existen (`record-alerts.ts:59-200`).
- **En vivo (confirmado):** app del mecánico: el registro enviado no tiene acción de corregir; la hoja de la observación solo trae «Tu respuesta»; el paso 5 dice «Después de guardar no se puede editar». Anular desde el jefe no se ejecutó (se dejó el registro). El detalle del supervisor tampoco tiene «Anular» (ver F5).
- **Atajo probable:** dejar el error y avisar de palabra; marcar revisado igual; pedir al supervisor o al mecánico que lo reingrese.
- **Requisito:** un registro firmado no se edita (regla 13); la anulación deja motivo y bitácora.
- **Corrección:** conservar la inmutabilidad. (1) Botón «Pedir corrección» (24 h o hasta la revisión) en el detalle del registro, el ingreso y la nota, con motivo breve, que notifique a la jefatura y abra el flujo `?corregir=`; (2) anulación más registro nuevo precargado con todo lo del original, donde solo cambia el campo malo; (3) «Reabrir OT y anular registro» en un solo diálogo; (4) permitir anular la nota propia si sigue «Enviada». Ver F5.

### A7. Un pedido cuyo repuesto no se consigue queda sin salida: la solicitud nació a nombre de quien aprueba, al cancelarla la línea vuelve a «pendiente» sin motivo y el rechazo dice «Jefatura no aprobó»
- **ID:** A7 (previo, parte «callejón»; /compras ya no mezcla notas no aprobadas, corregido)
- **Tipo:** bloqueo
- **Persona:** APR, JMA
  - APR: «El sistema me manda a anular una solicitud que yo no hice y no me deja. Termino llamando a Secretaría o a la jefa para que lo haga.» / «Ya averigüé que el repuesto no existe y lo cancelé, y el sistema vuelve a pedírmelo. Nadie sabe por qué.»
  - JMA: «No es que no lo apruebe, es que nadie lo consigue; rechazo la línea y el mecánico cree que dije que no.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** checklist (APR H1, JMA) y exploración (APR H2)
- **Dónde:** `lib/services/mantencion/parts-notes/transitions.ts:280-309` · `app/(app)/solicitudes/actions-module/cancel.ts:18-36` · `lib/requests/request-service-module/cancel-request.ts:109-112` · `parts-notes/request-link.ts:161-190` · `components/mantencion/jefatura/notas-pedido/note-line-actions.tsx` · `parts-notes/notifications.ts:100-111` · `lib/mantencion/parts-note-status.ts:50-52`
- **Evidencia:** el bloqueo dice «tiene una compra en curso: anula esa solicitud antes de anular la nota» y enlaza a la solicitud, creada con `requesterId` = quien aprobó. `cancelRequest` exige `requests:create` o `view_all` y ser el solicitante: «Sin permisos para cancelar solicitudes» (aprobador_np) o «Solo puedes cancelar tus propias solicitudes» (jefe de mantención). Al cancelar, `unlinkNoteItemsFromRequestTx` deja la línea en «pendiente» con «Vuelve a pendiente: la solicitud que la compraba ya no existe»; el motivo de Secretaría no viaja y no se avisa a nadie. Las salidas de una línea son reservar, mandar a compra o rechazar, y el estado `rechazada` se explica «Jefatura no aprobó ningún repuesto».
- **En vivo (confirmado):** flujo 1 con «no se consigue»: jefe.mant, en la solicitud REP-2026-0001, ve y abre el diálogo de «Cancelar solicitud» (con motivo) y solo al enviar recibe «Solo puedes cancelar tus propias solicitudes» (el botón se ofrece a quien no puede, variante nueva). Secretaría SÍ pudo cancelar (el informe no lo anticipaba). Tras cancelar: la NP vuelve a «Aceptada», cada línea queda con «Solicitud REP-2026-0001 · Rechazado» sin motivo (la solicitud se canceló, no se rechazó), a aprobador.np le reaparece «Enviar esta línea a compra» y hay que reenviar línea por línea (nació REP-2026-0002), y no hay aviso a jefe, mecánico ni aprobador. La cancelación es de toda la solicitud, no de una línea. «Rechazar esta línea» (jefe): 3 toques, motivo ≥10 caracteres, el mecánico recibe el aviso con el motivo y lo ve en Mis notas. El rodeo completo cuesta 6+ pantallas.
- **Atajo probable:** dejar la nota abierta y avisar por WhatsApp a Secretaría; rechazar con un motivo largo o resolverlo por teléfono; llevar «no se consigue» en planilla.
- **Requisito:** cancelar exige motivo y trazabilidad.
- **Corrección:** un motivo estándar «No se consigue» que, desde la fila de `/compras`, cancele los ítems con motivo y rechace la línea de la nota en un solo paso, con aviso al autor y a quien resuelve, y que sugiera cambiar el trabajo o reprogramar la entrega estimada. El enlace del bloqueo solo debe salir a quien puede actuar y, si no puede, decir a quién pedirlo. Alternativa: permitir cancelar la solicitud generada por una nota a quien tiene `mant:np:manage` sobre ella.

### M13. Notas detenidas sin visibilidad: el mecánico ve el estado pero no cuándo llega, y al pasar a compra la nota sale de Mis pendientes del jefe sin avisar si se atrasa
- **ID:** M13 (previo)
- **Tipo:** visibilidad
- **Persona:** MEC, JMA
  - MEC: «Veo "En compra" pero no sé si llega hoy o en una semana; sigo llamando a la oficina.»
  - JMA: «Mi equipo está detenido esperando un filtro y desde que Compras la tomó ya no me aparece en ningún lado; tengo que abrir la bandeja o llamar a Compras.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** JMA necesita saber qué equipo está detenido sin llamar (ficha, «Gana»).
- **Origen:** checklist
- **Dónde:** `lib/mantencion/client/parts-notes-model.ts:~120-140` · `lib/services/mantencion/parts-notes/notifications.ts:17-19` (solo created, rejected, arrived) · `components/mantencion/app/my-notes-sheet.tsx` · `lib/mantencion/contracts/catalog-parts.ts` (sin fecha estimada) · `lib/services/mantencion/work-queue-sources.ts:277-320` (`notesBranch`, línea 315 `pending_count > 0`) · `db/schema/audit.ts:158-161`
- **Evidencia:** las etapas dicen «Pedido», «En compra», «Llegó 2 de 5» (mejora desde la ronda 3: motivo de espera y progreso por línea) pero no hay fecha de llegada. `notesBranch` solo emite notas con `pending_count > 0`: al pasar a `en_compra` o `recibida_parcial` la fila sale de la cola; la prioridad es solo `equipmentStopped ? 'high' : 'normal'`. No hay aviso de compra rechazada ni de «lleva N días en compra»; aceptada, en espera y en compra no avisan al mecánico.
- **En vivo (confirmado):** jefe.mant: tras pasar a compra la NP deja de estar en su Mis pendientes (solo quedan «Recibir OC…»). Mecánico: «Llegó 2 de 2 / Rechazado: motivo», sin fecha comprometida. Los avisos de «llegó» sí existen: la recepción en faena avisó a mecánico, aprobador y jefe.
- **Atajo probable:** llamar a Compras, a la oficina o a la bodega; llevar su propia planilla de repuestos pendientes.
- **Requisito:** ninguno.
- **Corrección:** mostrar la fecha comprometida de la compra (cuando exista en la solicitud o la OC) y la de último cambio de estado; avisar al mecánico cuando su nota pase a «En compra» o «En espera» con el motivo; reabrir en Mis pendientes del jefe, solo como seguimiento, las NP con equipo detenido que siguen en `en_compra` o `recibida_parcial` pasados N días (`parts-notes-age.ts` ya los calcula) y avisarle cuando la compra de una línea muere o se rechaza.

### F3. El enlace del aviso no lleva a la tarea en el canal de quien lo recibe
- **ID:** F3 (nuevo)
- **Tipo:** visibilidad
- **Persona:** MEC, GER
  - MEC: «Me llega un correo que abre otra pantalla de computador, me pide la clave de nuevo y no es la app que uso.»
  - GER: «Me llega "Nueva denuncia reservada" pero desde el teléfono sin HTML no hay un enlace, y no sé cuánto plazo me queda.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** MEC contraseña difícil, cada salto la corta [validar]; GER mira 30 s (supuesto).
- **Origen:** exploración
- **Dónde:** `lib/services/mantencion/work-orders/notifications.ts:~170-185` y `parts-notes/notifications.ts:~112,~160` (`entityHref` `/mantencion/ot/{id}`, `/mantencion/notas-pedido/{id}`) · `lib/services/notification-create.ts:62-110,168-185` · `lib/services/prevention-reserved-cases.ts:365-379` · `use-correction-link.ts` · `lib/auth/auth.ts`
- **Evidencia:** el aviso de OT asignada dice «Entra a taller y registra el ingreso desde la app o el PC.» y enlaza fuera de `/m/mantencion`: abre el login de escritorio (correo y contraseña, sin PIN) y luego la OT de PC. En el correo, `const text = `${input.title}\n\n${input.body}``: la versión de texto plano no incluye el enlace; solo el HTML lleva «Ver detalle en Chome». El aviso de caso reservado huérfano apunta a la lista y no al caso; un enlace relativo sin sesión cae en el login y vuelve al caso tras entrar (refutado en vivo). Para Karin el cuerpo no trae plazo.
- **En vivo (refutado en parte):** (a) Mecánico, confirmado: la notificación de OT asignada trae `entity_href = /mantencion/ot/<id>` (página de PC, no `/m/mantencion`), y la OT pendiente del tablero del mecánico en teléfono abre la misma página de PC. (b) Refutado: un enlace relativo de aviso abierto sin sesión va a `/login?callbackUrl=%2Fprevencion%2Fcapa%2F<id>` y, tras iniciar sesión, aterriza en la misma CAPA; los enlaces de los avisos del flujo 2 apuntan a la tarea correcta (`/prevencion/inspecciones/<run>`, `/solicitudes/<id>`), salvo el de «solicitud aprobada», que lleva al detalle y no a `/aprobaciones`. (c) No probado: el correo de texto plano sin enlace y el caso reservado huérfano (correo apagado).
- **Atajo probable:** no abrir el correo y esperar a que jefatura llame; entrar a la plataforma a buscar el caso por su cuenta.
- **Requisito:** reserva Karin: no se puede copiar el relato ni la faena al correo.
- **Corrección:** para quien tiene `mant:app:use`, enlace `/m/mantencion?ot={id}` (la app ya lee `?corregir=` con el mismo patrón); enlace también en el cuerpo de texto; plazo en el aviso sin datos del caso; el aviso huérfano a `/casos-reservados/<id>`.

### F4. Cuando el supervisor observa o anula un registro el mecánico no se entera, y cuando el mecánico responde nadie se entera
- **ID:** F4 (nuevo)
- **Tipo:** visibilidad
- **Persona:** MEC, JMA
  - MEC: «El supervisor me dejó una observación y nadie me avisa; me entero si abro la app, y si no, el registro queda colgado o me llaman por WhatsApp.»
  - JMA: «Le puse una observación y quedó ahí; para saber si ya contestó tengo que abrir la pestaña Observados y revisar uno por uno.»
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** MEC lee poco y tiene poco tiempo [validar]; JMA «pierde tiempo revisando registros uno por uno» (ficha).
- **Origen:** exploración
- **Dónde:** `lib/services/mantencion/record-lifecycle.ts:359-405` (comentario `356-357`) · `db/schema/audit.ts:148-161` · `components/mantencion/app/home-screen.tsx:~175` · `lib/services/mantencion/work-queue-sources.ts:322-326` · `lib/services/mantencion/records-query.ts:175-179`
- **Evidencia:** `grep` de `notifyUser/notifyManyUser` en `lib/services/mantencion`: solo parts-notes, consumo de repuestos y work-orders. `observeRecord` pone `review='observado'` y no notifica; `replyObservation` «no cambia el estado de revisión» y no notifica. `reviewableRecordsWhere` exige `review = 'pendiente'`, así que el registro respondido no vuelve a Mis pendientes; solo la lista distingue `lastObservationAnswered`.
- **En vivo (confirmado):** supervisor observa el registro MC-BIO-0001 (3 toques; el diálogo dice «El mecánico la verá en su inicio»): ninguna notificación a mecanico1; el aviso queda en el inicio de la app («1 observación por responder» · Ver). Al responder (4 toques) ninguna notificación a supervisor ni a jefe.
- **Atajo probable:** el mecánico espera que el supervisor llame o responde de palabra; el jefe marca revisado sin esperar (el sistema cierra la observación «sin respuesta», `record-lifecycle.ts:132`) o llama al mecánico.
- **Requisito:** observar y revisar son la regla 14 de mantención.
- **Corrección:** tipos de aviso `mant_record_observed` y `mant_record_voided` al autor, con enlace a la app y deduplicados por observación; contar en la fila «Revisar registros» de Mis pendientes los observados con `lastObservationAnswered` y avisar con enlace a quien observó. Sin tocar el flujo de estados.

### A14. El permiso por aprobar o habilitar no está en Mis pendientes y el aviso «falta habilitarlo» llega a quien no puede habilitar
- **ID:** A14 (previo, parte permisos; el acuse pasa a F19 y F20)
- **Tipo:** visibilidad, bloqueo
- **Persona:** PRF, SUP
  - PRF: «Si no abro la pantalla de permisos, no sé que hay uno esperando a que lo habilite; en Mis pendientes no sale.»
  - SUP: «Me avisan que está aprobado y que lo habilite, entro y no hay botón; tengo que buscar al prevencionista para que lo active.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** SUP poco tiempo para trámites [validar].
- **Origen:** checklist (PRF) y exploración (SUP). **[verificar en vivo]** `permits:activate` de `jefe_terreno` y `prevencionista_faena`.
- **Dónde:** `lib/services/operational-work-queue.ts:674-1475` · `lib/services/prevention-permits.ts:166-208` (aviso `189-197`), `738-746` · `modules/prevention/manifest.ts:1138-1141`
- **Evidencia:** las fuentes de la cola son solicitudes, aprobaciones, compras, entregas, pdtp, capa, inspecciones, ppa, sst, cphs, miper y documentación; no hay permisos. El aviso «Permiso de trabajo por aprobar» va solo por campana y correo al aprobador. El aviso «aprobado: Falta habilitarlo en terreno antes de iniciar» va a solicitante y supervisor, no a quienes tienen `permits:activate`; `TRANSITION_PERMISSION.active` = `permits:activate`, que `jefe_terreno` no tiene (sí `prevencionista_faena` y `prevencionista`).
- **En vivo (confirmado):** PT-2026-0001 no aparece en `/pendientes` de nadie (jefa.prevencion 160, audit.jefatura 157, prev.faena 19, jt 10 acciones). El aviso «Permiso de trabajo aprobado… Falta habilitarlo en terreno antes de iniciar.» llegó a jt y jefe.faena, que no ven el botón «Habilitar» (solo prev.faena y audit.jefatura). Con grants de fábrica.
- **Atajo probable:** pedir por WhatsApp al solicitante que avise; habilitar de memoria al llegar a la faena; empezar con el permiso aprobado sin habilitar.
- **Requisito:** segregación: quien solicitó no aprueba; habilitar exige verificar controles, acuses y competencias en el momento.
- **Corrección:** fuente «permiso» en la cola (por aprobar con `permits:approve`, por habilitar con `permits:activate`, por faena, con enlace a `/prevencion/permisos/[id]`); dirigir «falta habilitarlo» a quienes pueden activar (el solicitante recibe «aprobado, lo habilita Prevención») o dar `activate` al jefe de terreno si es quien está en el lugar.

### A12. El PDTP marca 0 % o «sin avance» sin decir por qué: borrador, sin acreditar, sin actividades o programa sin activar
- **ID:** A12 (previo)
- **Tipo:** comprensión
- **Persona:** JPR, GER
  - JPR: «El panel me dice 0 % sin explicación y yo no sé si es que nadie ejecuta o que el programa aún no está activo.»
  - GER: «Veo "sin avance" y no sé si es que el programa no se activó o que no se ha hecho nada.»
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 2 · Adopción 1 → Alto (suma 7; antes Adopción 2: en vivo la tarjeta ya dice «Avance acreditado» y «Sin corte mensual comparable»)
- **Choque con el perfil:** GER, lo no medido se ve igual que lo no cumplido (supuesto). Frecuencia 3 es de GER (Inicio diario).
- **Origen:** checklist
- **Dónde:** `app/(app)/prevencion/pdtp/page.tsx:104-107,285-289` · `pdtp/[programId]/page.tsx:235-237` · `lib/services/pdtp/approval-flow.ts:30-44` · `modules/prevention/manifest.ts:717,751` · `app/(app)/dashboard/views/resumen-view.tsx:287-308` · `sections/prevention-section.tsx:168-172` · `pdtp-compliance-card.tsx:99-103`
- **Evidencia:** con un programa del año en borrador, `focusProgram` lo toma igual y dibuja las cuatro tarjetas y los gráficos; el único indicio es la etiqueta «Programa en borrador». Mejoró: con `percent = null` el Resumen dice «no tiene avance acreditado» y el medidor ya no se dibuja en cero. Pero todos los casos de null (borrador, sin plantillas, actividades sin ejecución, inspecciones vacías) comparten el texto, y con 0 de N la tarjeta pinta «0%» con la barra vacía sin causa. Activar y firmar como representante legal son de `jefa_chome` y administrador.
- **En vivo (cambio):** jefa.prevencion, audit.subgerente y legal.rrhh: la tarjeta PDTP ahora dice «Avance acreditado», «Esperado al período 100 %», «Sin corte mensual comparable» y el panel «3 ejecuciones por aprobar →»: mejoró. No se probó el caso borrador / sin acreditar (el programa de la base está activo).
- **Atajo probable:** preguntar por fuera quién debe activarlo o por qué está en cero; armar el avance en una planilla propia.
- **Requisito:** aprobación y firma legal del programa (art. 8 DS 44).
- **Corrección:** devolver desde `loadPdtpComplianceSummary` el motivo (borrador / sin actividades / sin acreditar) y mostrarlo bajo la cifra: «Borrador: no acredita ejecuciones. Falta: firma legal de Legal y RRHH y activación por Jefatura», con enlace a quien corrige; avisar al siguiente aprobador al terminar la revisión técnica.

### F16. Al emitir la OC o despachar la guía no se avisa a quien pidió ni a quien recibe en faena
- **ID:** F16 (nuevo)
- **Tipo:** visibilidad
- **Persona:** APR, SOL
  - APR: «Me llega un aviso de una OC que acabo de emitir yo. Y el jefe no sabe que ya se pidió hasta que llega.»
  - SOL: «Después de aprobado no sé más de mi pedido hasta que alguien me dice que ya llegó; si no me avisan, llamo.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** SOL «ver en qué va lo pedido sin preguntar» [validar].
- **Origen:** exploración
- **Dónde:** `app/(app)/compras/actions/order-status.ts:81-107` (`getUserIdsWithPermission("receiving:register_office")`) · `lib/services/dispatch-guides.ts:1074-1100` · `lib/services/receiving.ts:127-146,679-691`
- **Evidencia:** `oc_sent` («OC lista para recepción: {código}», enlace a `/recepcion/nueva?oc=…`) va a todos los que tienen `receiving:register_office`, incluida quien emite, y sin mirar `deliveryMode`; en una OC directa a faena el receptor no recibe nada. Al despachar una guía no se notifica a quien confirma en faena (`warehouse:receive_guide`). El solicitante recibe aviso al aprobarse, al llegar a oficina, a faena y por faltantes, pero nunca «ya se compró» ni «va en camino»; el autor de la nota ni se entera de la emisión.
- **En vivo (confirmado):** A: al emitir OC-2026-0004 los avisos fueron a admin, jefa.prevencion, comprador y secretaria (quien emitió); ninguno a aprobador.np (solicitante), jefe.mant ni mecanico1; tampoco hubo aviso a Secretaría al enviar la REP a compra. B: al emitir OC-2026-0002 `oc_sent` «OC lista para recepción: OC-2026-0002» llegó a admin, comprador, jefa.prevencion y audit.secretaria (la que emitió); scoped recibió 0; al despachar la guía GDI-000001, 0 notificaciones a cualquiera. scoped solo recibió `request_approved` (×2) y `receipt_done` «Pedido recibido en Oficina Central E2E»; descubre la guía por la tarea «Recibir OC-2026-0002 en faena» en Mis pendientes, sin aviso previo. Lo que sí avisa: la recepción en faena a aprobador.np («Tu pedido llegó a faena»), mecanico1 («Ya está en la bodega de la faena, reservado para esta OT») y jefe.mant.
- **Atajo probable:** llamar o escribir a la oficina; avisar por WhatsApp al jefe o al mecánico que ya se pidió.
- **Requisito:** ninguno.
- **Corrección:** al emitir, excluir a quien emite, avisar a la oficina solo cuando la OC pasa por ella (`via_oficina`) y avisar al solicitante o al autor de la nota «Tu pedido SOL-xxxx fue comprado, llega el <estimatedDelivery>»; al despachar, «Tu pedido va en camino (guía GDI-xxxx)»; en OC directa y guías, avisar también a quienes tienen `register_faena` o `receive_guide` con enlace al formulario.

### F29. Gravedad, potencial, peligro o fuente y desviaciones piden criterio de prevención sin definición ni ejemplo *
- **ID:** F29 (nuevo; relacionado con M7, fuera de alcance)
- **Tipo:** comprensión
- **Persona:** PRF, SUP
  - PRF: «No sé si esto es "Alta" o "Crítica" de potencial; dejo lo que viene porque me piden reportar rápido.»
  - SUP: «No sé qué poner en desviaciones ni cómo distinguir un potencial alto de uno grave; escribo cualquier cosa para poder terminar.»
- **Ejes:** Bloqueo 1 · Frecuencia 1 · Alcance 2 · Adopción 3* → Alto*
- **Choque con el perfil:** PRF «sabe menos de prevención que la jefa» (indicado por el equipo) pero qué decisiones le cuestan está [validar]; SUP «domina la operación, no la metodología» [validar]. Sin la subida, suma 6 y sería Medio.
- **Origen:** exploración (PRF) y checklist (SUP)
- **Dónde:** `/prevencion/incidentes/reportar` · `incident-report-form.tsx:476-514` · `lib/services/prevention-incidents.ts:197` (`potentialSeverity` parte en `low`) · `re20/stages/preliminar.tsx:106-108,149-155,181-183,189-193`
- **Evidencia:** los dos desplegables de gravedad tienen opciones sin ejemplo ni ayuda («Con tiempo perdido», «Crítica», «Fatal») y el potencial parte en «Baja». En el preliminar, «Peligro o fuente» es un catálogo físico, «Qué desviaciones…» es texto libre obligatorio de hasta 5000 caracteres sin ejemplo y el potencial no explica cada nivel; solo «Descripción» tiene ayuda («Cuenta los hechos en orden, sin juicios»). Los 13 a 15 campos abren cerrados en 8 bloques plegables.
- **En vivo (confirmado):** jt/prev.faena: el reporte parte en «Baja» y su lista (Baja/Media/Alta/Crítica/Fatal) no trae ayuda; el preliminar usa otra escala (Sin indicar/Bajo/Medio/Alto/Grave o fatal) sin ayuda; la DIAT para un accidente «Con tiempo perdido» solo ofrece Sin indicar/Grave/Fatal/Otro (hubo que elegir «Otro»); «Qué desviaciones…» y «Peligro o fuente» sin ejemplo. 6 desplegables en el preliminar.
- **Atajo probable:** dejar «Baja» por defecto o escribir algo corto («falla de procedimiento») y que la jefa lo corrija después.
- **Requisito:** la gravedad potencial define si es grave o fatal y activa avisos; el potencial decide si el árbol de causas es obligatorio.
- **Corrección:** una línea de ayuda por opción («Alta: pudo causar una lesión con tiempo perdido»), la regla «si pudo haber causado una muerte o lesión grave, elige Grave o fatal», ejemplos de una línea bajo cada campo, «No lo sé: que lo clasifique Prevención» y el potencial sin valor hasta elegir; permitir que Prevención ajuste el potencial en la revisión sin rehacer el informe.

### M24. Un error de configuración llega con su nombre técnico al usuario: la recepción en oficina nombra `warehouse.office_worksite_id` y Secretaría no puede arreglarlo
- **ID:** M24 (previo; E6)
- **Tipo:** comprensión
- **Persona:** APR (SOL: para el solicitante ya no persiste)
  - APR: «Cargué todo, apreté confirmar y me sale una clave técnica. No sé qué es ni quién la arregla.»
  - SOL: «Me sale "Error al crear la solicitud" y no sé si volver a intentar o llamar.» (Bajo: los errores del solicitante ya salen en texto de negocio.)
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** APR no es técnica [validar]. E6 no se pudo confirmar en código **[verificar en vivo]**.
- **Origen:** checklist
- **Dónde:** `lib/services/dispatch-guides.ts:185-188,199-205` · `lib/services/receiving.ts:302` · `app/(app)/recepcion/actions.ts:126` · `app/(app)/admin/parametros-operativos/page.tsx:18` (`admin:ops_settings`) · `bodega/guias/guide-form-data.ts:29` · `lib/action-error.ts:18-35`
- **Evidencia:** el mensaje que llega al formulario es «No se pudo determinar la bodega de la oficina para el despacho. Configura el ajuste "warehouse.office_worksite_id" con el id de la faena que representa la oficina.» (menos de 500 caracteres, no lo filtra `userFacingErrorText`). La pantalla que lo arregla pide `admin:ops_settings`, que Secretaría no tiene. La página de recepción no avisa antes (`officeWorksiteLabel` cae en «Oficina CHOME»); `guide-form-data.ts:29` llama a `resolveOfficeWorksite` sin protección (500). En los caminos del solicitante no aparecen rutas internas; quedan frases como «Error al crear la solicitud» o «Revisa los datos de recepción».
- **En vivo (no probado):** el ambiente tiene `warehouse.office_worksite_id = ws-oficina-e2e` y otro grupo registró la recepción en oficina sin error (E6 no se manifiesta aquí); no se pudo ver el mensaje técnico. Sigue siendo [verificar en producción] si el ajuste existe.
- **Atajo probable:** anotar la llegada en papel o correo y registrarla cuando alguien de TI arregle el ajuste; registrarla directo en faena.
- **Requisito:** resolver mal la bodega corrompe el kardex: el servicio debe seguir lanzando donde mueve stock.
- **Corrección:** mensaje para ella «No se puede registrar la llegada a oficina porque la bodega de oficina no está configurada. Avisa a un administrador.» (el detalle al log); avisar al abrir `/recepcion/nueva` y deshabilitar la etapa oficina; que el despliegue falle o corrija el ajuste (seed); y fallbacks del solicitante con acción: «No se pudo crear la solicitud. Revisa tu conexión y vuelve a tocar Enviar: no se duplicará.»

### C1. Legal y RRHH no pueden ver ni investigar un caso Ley Karin ni se enteran de que existe
- **ID:** C1 (previo; las etapas solo fecha pasan a F34)
- **Tipo:** visibilidad, bloqueo
- **Persona:** GER
  - GER: «Soy el responsable legal de la denuncia y en la plataforma solo puedo denunciar yo mismo; el caso lo ve el admin de TI.» / «No me llega ningún aviso ni pendiente de una denuncia; me entero si alguien me lo dice.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 2 · Adopción 3 → Alto (suma 9; Crítico exigiría Frecuencia 2)
- **Choque con el perfil:** «un caso Ley Karin que no le aparece» es condición de abandono de la ficha GER [validar].
- **Origen:** checklist (H0) y exploración (aviso)
- **Dónde:** `/prevencion/casos-reservados` · `modules/prevention/manifest.ts:1376-1393` · `app/(app)/prevencion/casos-reservados/[id]/page.tsx:37` · `lib/services/prevention-reserved-cases.ts:365-401,419` · `lib/services/operational-work-queue.ts` (sin fuente de casos reservados)
- **Evidencia:** `gerente_legal_rrhh` = {admin:workers_hr, operations:view_work, constancias, pdtp, reserved_case:report, risk:*}. Ninguna fila `defaultGrants` otorga `reserved_case:view` ni `:investigate`; los miembros del caso son quienes tienen `investigate` en la faena, así que solo Admin queda como investigador. La lista le muestra «Mis denuncias» y «Denunciar». `notifyNewReservedCase` solo avisa a los miembros; `notifyOrphanReservedCase` avisa a quien tiene `privacy:manage_requests` (nunca Legal) y apunta a la lista. El plazo de 3 días corre sin aviso a Legal. **[verificar en vivo]** en `/admin/roles`.
- **En vivo (confirmado):** legal.rrhh (gerente_legal_rrhh): `/prevencion/casos-reservados` solo ofrece «Mis denuncias» y «Denunciar acoso o violencia»; la denuncia que ella misma presentó (RES-2026-PCFD1DRX) aparece «Recibida», sin enlace, y la URL directa del caso lleva a `/forbidden`. Sin pendiente. El aviso «Nueva denuncia reservada» fue a admin y a comprador, no a Legal. Igual con audit.jefatura y jefa.prevencion: lo destrabó admin. Flujo 7 detenido aquí. Con grants de fábrica.
- **Atajo probable:** pedirle al admin de TI que le cuente el estado, o llevar el caso en planilla o correo; preguntar por fuera si hay denuncias nuevas.
- **Requisito:** Ley 21.643: derivar en 3 días o investigar en 30; el contenido es reservado y solo lo abren los miembros designados.
- **Corrección:** otorgar `investigate` (y `view`) a `gerente_legal_rrhh` en el manifiesto y en `bootstrap` y `sync-rbac`, o una vista de supervisión que muestre código, etapa y plazos sin el relato; fuente «Casos reservados» en Mis pendientes (solo código, etapa y plazo); avisar también a Legal. Mantiene la reserva.

### C3. El accidente nuevo no avisa a Prevención y quien recibe la DIAT se entera seis horas antes del plazo
- **ID:** C3 (previo; la asignación a quien no puede abrirla está corregida)
- **Tipo:** visibilidad
- **Persona:** JPR
  - JPR: «Me entero del accidente cuando abro la bandeja; y a quien le asigno la DIAT no le llega nada hasta que casi vence.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración
- **Dónde:** `lib/services/prevention-incidents.ts:990-1010,1560-1610,2382-2388` · `lib/services/prevention-incident-reminders.ts:63-103` · `lib/cron-cadence.ts:25`
- **Evidencia:** reportar un incidente no notifica a Prevención salvo el caso «No lo sé» (línea 995). Al hacer el triage se asigna `notificationResponsibleUserId` sin crear aviso (1600-1610). El recordatorio solo crea notificación dentro de 6 horas del plazo, vencido, o si es fatal o grave inmediato. La lista de responsables posibles sí se limita a quienes tienen `incidents:notify`.
- **En vivo (confirmado):** prev.faena reporta un accidente con tiempo perdido: 0 avisos a Prevención. En el triage el «Responsable DIAT/DIEP» = Prevencionista Faena E2E quedó guardado (`prevention_incident_notifications.responsible_user_id`) y 0 notificaciones a ese usuario.
- **Atajo probable:** llamar a la faena y al responsable de la DIAT apenas se reporta.
- **Requisito:** la DIAT tiene plazo legal y el aviso fatal o grave es inmediato.
- **Corrección:** notificar a quienes tienen `incidents:triage` al reportar (todos los tipos) y al responsable de DIAT al asignarlo, con enlace a `?etapa=diat`. Ver F1.

### C6. En el expediente del incidente no se ve quién hizo cada paso: la línea de tiempo no trae autor
- **ID:** C6 (previo)
- **Tipo:** visibilidad
- **Persona:** JPR
  - JPR: «Veo que el caso cambió de estado, pero no sé quién lo hizo ni quién completó cada etapa; tengo que preguntarle a la faena.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** checklist
- **Dónde:** `app/(app)/prevencion/incidentes/[id]/page.tsx:357` · `re20/types.ts:133` · `re20/stages/calidad.tsx:95` · `prevencion/capa/[id]/page.tsx:104-110` · `audit-log.tsx:183,207`
- **Evidencia:** la línea de tiempo imprime fecha, transición y motivo, pero no `actorUserId` aunque `preventionIncidentHistory` lo guarda. Las etapas solo muestran el último que guardó todo el expediente (`updatedByName`) y, en calidad, el revisor. En CAPA el historial sí muestra el actor, pero la evidencia no dice quién la subió. `/admin/auditoria` muestra «Sistema» y la jefa no tiene `admin:audit_log`.
- **En vivo (confirmado):** jefa.prevencion, «Línea de tiempo» del expediente cerrado EV-2026-0001: ~25 entradas («Expediente RE-20 actualizado» ×12, «Cambio de estado», «Avance controlado a…») sin nombre de quien las hizo ni la etapa; `prevention_incident_history.actor_user_id` sí lo guarda. `/admin/auditoria` para la jefa: `/forbidden`. Variante en CAPA (CAPA-2026-0002): el historial «inmutable» imprime el id técnico en vez del nombre («Acción creada 13-12-2026 16:19 · user-jefa-prev-e2e», «audit-r4-jefa») y la evidencia «Fotografía · storage/capa-evidence/ocpUs2Rezq_jGBdwFrQK.png» sin vista previa. 0 de 25 entradas con autor.
- **Atajo probable:** preguntar por teléfono o llevar su propio cuaderno de «quién hizo qué».
- **Requisito:** trazabilidad del expediente ante SUSESO y mutualidad.
- **Corrección:** nombre del autor en cada ítem de la línea de tiempo (el dato ya está), «hecha por X el …» en el encabezado de cada etapa y en cada evidencia de CAPA.

### M15. Dos máquinas de estado: el incidente puede quedar «Cerrado» con las etapas 5, 6 y 7 sin hacer, y después ya no se pueden hacer
- **ID:** M15 (previo)
- **Tipo:** comprensión
- **Persona:** JPR
  - JPR: «El caso dice "Pendiente verificación" y "Cerrar el evento" mientras el recorrido dice que falta calidad y difusión; si cierro, esas etapas quedan pendientes para siempre.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 3 · Adopción 2 → Alto
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** checklist
- **Dónde:** `incidentes/[id]/re20/stages.ts:56-64` · `incident-workflow-panel.tsx:125-130,338-339` · `lib/services/prevention-incidents.ts:1693-1766,2412-2421` · `lib/prevention/incidents.ts:257-287` · `re20-workspace-shell.tsx:187-190`
- **Evidencia:** el estado (Reportado … Cerrado) y las 7 etapas avanzan por separado. `assertIncidentTransition` al cerrar solo mira investigación completa, CAPA cerradas, avisos y sexo; no exige calidad, difusión ni seguimiento. Una vez «closed», `getInvestigableIncident` lanza «el expediente … es inmutable» (línea 2421) y el shell solo lectura bloquea calidad y difusión. La bandeja dice «Qué falta» según el estado, no según la etapa.
- **En vivo (confirmado):** audit.jefatura, panel de estado: con las 7 etapas completas el estado seguía «En triage» y la bandeja decía «Pasar a medidas inmediatas»; luego «La investigación empieza al guardar el expediente RE-20…» sin botón para avanzar (ver F74). «Avanzar» a Pendiente verificación exigió una CAPA («La clasificación exige al menos una acción CAPA.», solo al tocar Avanzar; ver F76). Cierre bloqueado hasta cargar el sexo (ver F75). 4 transiciones de estado + 1 CAPA para cerrar lo ya completo. El subcaso «cerrar con etapas 5 a 7 sin hacer» no se probó.
- **Atajo probable:** cerrar el incidente con las etapas 5 a 7 pendientes, o llevar el seguimiento real en planilla.
- **Requisito:** el protocolo RE-20 y el cierre del expediente (evidencia ante SUSESO y mutualidad).
- **Corrección:** una sola fuente de verdad: derivar el estado de las etapas (cerrar solo con calidad aprobada, difusión confirmada y seguimiento al menos agendado, o decir en el diálogo de cierre qué etapas quedan fuera); «Qué falta» nombra la etapa; permitir completar difusión y seguimiento tras el cierre sin reabrir.

### M12. Inicio no es acorde al rol: la subgerencia de operaciones no ve nada de operaciones y Legal solo ve prevención
- **ID:** M12 (previo)
- **Tipo:** visibilidad
- **Persona:** GER
  - GER: «Abro Inicio para ver cómo va operaciones y me muestra el programa de prevención; tengo que preguntar a otro por las cifras.»
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 1 · Adopción 2 → Alto
- **Choque con el perfil:** «no le muestra su área en 30 segundos» (condición de abandono de la ficha) [validar].
- **Origen:** checklist. **[verificar en vivo]** los grants en `/admin/roles`.
- **Dónde:** `app/(app)/dashboard/dashboard-domains.ts:72-131` · grants de `subgerente_operaciones` en `modules/*/manifest.ts`
- **Evidencia:** `subgerente_operaciones` (operations:view_work, constancias, pdtp, ti:view) no tiene `flota:view`, `combustibles:view`, `purchasing:view`, `requests:view_all` ni `mant:*`: no cumple ninguna vista salvo «Prevención» (por `pdtp:view`). TI no tiene vista en el tablero. `gerente_legal_rrhh` solo ve Prevención y PDTP; no hay KPI de casos Ley Karin, contratos ni nómina.
- **En vivo (confirmado):** audit.subgerente y legal.rrhh: `/dashboard` idéntico en los dos: «Nada urgente hoy en tus faenas» + «Cumplimiento PDTP 13 % avance real / Esperado 100 % / Meta 90 %» + «Actividad reciente: Todavía no hay movimientos»; «Por área» solo ofrece «Prevención». Legal no ve su caso Karin. audit.jefatura sí tiene tablero completo (126 vencidas, 10 ítems por aprobar…). Carga 1,2 s. Con grants de fábrica.
- **Atajo probable:** pedir el resumen a jefatura o a mantención por WhatsApp.
- **Requisito:** ninguno.
- **Corrección:** decidir con gerencia qué mira cada cargo y otorgar lectura (`flota:view`, `mant:ot:view_all`, `combustibles:view`, `purchasing:view`) al subgerente; en Legal, una tarjeta con casos Ley Karin abiertos, plazos y semestre de difusión de canales.

### M18. Sin enlace firmado, la identificación manual del PPA deja llenar tres pasos y rechaza al enviar
- **ID:** M18 (previo; con el enlace firmado no ocurre)
- **Tipo:** retrabajo
- **Persona:** TRB (PRF ve el caso mejorado porque usa el enlace)
- **Vivencia TRB:** «Llené todo, me dijo que estaba pendiente de validación y al final me rechaza: pierdo el turno de la mañana.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 1 · Adopción 2 → Alto (suma 7)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** checklist
- **Dónde:** `app/(public)/ppa/page.tsx:51-54` · `ppa-form-steps.tsx:126-158` · `lib/services/ppa-module/evaluaciones.ts:98,135-139`
- **Evidencia:** el formulario ofrece «No estoy en la lista (identificación manual)» con «quedará marcada como pendiente de validación» y permite elegir faena a mano. Al enviar, `createPpaSubmission` lanza «Este enlace no acredita la faena. Escanea el QR o abre el enlace de tu faena, o identifícate con tu RUT…». El comentario del servicio lo reconoce como decisión de producto pendiente.
- **En vivo (confirmado):** TRB, `/ppa` sin enlace firmado: «No estoy en la lista (identificación manual)» → faena, nombre, RUT, empresa, tarea y 3 pasos (13 toques, 5 s) y solo en «Enviar PPA»: «Este enlace no acredita la faena. Escanea el QR o abre el enlace de tu faena, o identifícate con tu RUT para que el sistema la reconozca.» Se queda en el paso 3; no se crea fila.
- **Atajo probable:** pedirle a un compañero del catálogo que lo responda, o no hacerlo y avisar de palabra.
- **Requisito:** la faena del PPA debe estar acreditada por algo que verifique el servidor (PPA-001).
- **Corrección:** si no hay token ni RUT verificado, ocultar «identificación manual» y decir al inicio «Abre el enlace o el QR de tu faena»; si se mantiene, validar la acreditación al pasar del paso 1 al 2; y que el acceso instalado a `/ppa` sin parámetros recuerde la última faena con token.

### M1. La captura de la inspección no tiene «Todo conforme»: cada ítem es un toque propio (66 toques, 62 respuestas)
- **ID:** M1 (previo)
- **Tipo:** esfuerzo
- **Persona:** PRF
  - PRF: «Tengo 60 ítems de EPP y casi todos están bien: tengo que tocar uno por uno para dejar constancia de lo que sí está bien.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 1 · Adopción 2 → Alto
- **Choque con el perfil:** «Abandona si no hay Todo conforme» (ficha, hipótesis); no se aplicó la subida porque esa línea no está en el bloque «Perfil». Con la subida (Adopción 3, Frecuencia 2) sería Crítico.
- **Origen:** checklist
- **Dónde:** `/prevencion/inspecciones/[runId]` · `app/(app)/prevencion/inspecciones/[runId]/_components/section-block.tsx:57-109` · `item-answer-control.tsx:177-187`
- **Evidencia:** `SectionBlock` pinta un `ItemCapture` por ítem con un `ChoiceCardGroup`; no hay botón para marcar la sección o la lista entera como conforme. «Todo conforme» solo aparece en tests y como comentario. «Todo realizado» existe en Mantención (`step-pauta.tsx`) pero no aquí. Línea base 12-12-2026: 58 toques y 60 respuestas; esta ronda cuenta 66 toques y 62 campos (criterio de conteo en código).
- **En vivo (confirmado):** prev.faena, teléfono, INSP-2026-0001: no existe «Todo conforme» ni acción de sección (búsqueda del texto en la página: nulo). Plantilla aprobada disponible = Extintores, 5 ítems: 5 toques de respuesta (4 «Bueno» + 1 «Malo» con motivo). Con un toque por ítem, extrapolado a 60 ítems de EPP son 60 más firmas, coherente con 58–66 de la línea base y del código. La plantilla de EPP no existe en el ambiente. «Bueno/Malo» 169×44 px (cumple).
- **Atajo probable:** dejar la inspección para la oficina y marcar todo de una vez sin haber mirado, o no registrarla en el momento.
- **Requisito:** cada ítem debe tener un resultado para que la inspección respalde una fiscalización.
- **Corrección:** «Marcar la sección como conforme» y «Todo conforme» sobre los ítems aún sin responder: rellena solo los vacíos, deja editar las excepciones, mantiene el resultado por ítem y no pisa lo ya marcado; al tocar un ítem pasa a «No cumple» y abre el motivo.

### M10. Un mecánico nuevo no encuentra su app: no está en la plataforma y entrar por `/login` lo deja en el tablero de PC
- **ID:** M10 (previo)
- **Tipo:** bloqueo
- **Persona:** MEC
  - MEC: «Me dieron un correo y una clave, entro y aparece un tablero de computador; no sé dónde está "la app" para registrar la pega.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 1 · Adopción 3 → Alto
- **Choque con el perfil:** baja familiaridad digital y poco tiempo: no explora menús para descubrir una app instalable (ficha).
- **Origen:** checklist
- **Dónde:** `components/mantencion/jefatura/shared/mechanic-app-install-dialog.tsx:7-21` · `app/page.tsx` · `lib/hooks/use-login.ts:66-80` · `lib/apps/field-apps.ts:~38`
- **Evidencia:** el comentario del diálogo dice «La app no está en el menú de la plataforma: jefatura o supervisión muestran este código». Quien abre el sitio por su cuenta pasa por `/login` y `/dashboard`; no hay redirección a `/m/mantencion` para quien solo tiene `mant:app:use`.
- **En vivo (confirmado):** mecánico entra por `/login` y aterriza en `/dashboard` (PC, «Buenas tardes, Mecánico», «Ingresar KA-140 a taller»); ese pendiente abre `/mantencion/ot/…` de PC. La app hay que saber que es `/m/mantencion`; primer ingreso allí: PIN de 4 dígitos y repetirlo = 8 toques.
- **Atajo probable:** seguir con el papel y pedirle a otro que registre.
- **Requisito:** ninguno.
- **Corrección:** en el login de escritorio y en `/`, si la sesión tiene `mant:app:use` y ninguna vista de PC útil, redirigir a `/m/mantencion`; incluir el enlace y los pasos de instalación en el correo de invitación; en `/m/mantencion/entrar`, «tu correo es el de la invitación».

### M11. El ingreso es correo y contraseña; olvidada, la recuperación lo saca de la app a páginas de PC y termina en `/login`
- **ID:** M11 (previo)
- **Tipo:** campo
- **Persona:** MEC
  - MEC: «Me vuelve a pedir la clave que no me acuerdo, y al recuperarla caigo en una pantalla de computador y ya no sé volver a mi app.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 1 · Adopción 3 → Alto
- **Choque con el perfil:** «le cuesta la contraseña» y «abandona si le vuelven a pedir la contraseña» (ficha) [validar].
- **Origen:** checklist
- **Dónde:** `components/mantencion/app/app-login.tsx:36-83` · `app/(auth)/recuperar/[token]/page.tsx:39-57` · `lib/services/mantencion/device-credentials.ts:23` · `components/mantencion/app/pin-setup.tsx`
- **Evidencia:** el PIN de 4 dígitos solo protege el cambio de cuenta en el teléfono; no reemplaza a la contraseña (la ficha habla de PIN, el ingreso es la contraseña de la plataforma). Con la credencial vencida (30 días) ve «Tu sesión venció». «¿Olvidaste tu contraseña?» va a `/recuperar` y cada salida de esas páginas va a `/login`, no a `/m/mantencion/entrar`.
- **En vivo (confirmado):** `/m/mantencion/entrar` → «¿Olvidaste tu contraseña?» va a `/recuperar` (página de la plataforma, «← Volver al inicio de sesión»), fuera de la app. No se completó el correo (SMTP apagado).
- **Atajo probable:** pedirle a un compañero que registre con su teléfono o su cuenta (también rompe la trazabilidad).
- **Requisito:** la credencial de dispositivo vence a los 30 días por seguridad.
- **Corrección:** mantener la caducidad pero renovarla sola con señal al abrir (verificar que la cookie JWT dura lo mismo); que `/recuperar` y su token vuelvan a `/m/mantencion/entrar` cuando vengan de la app; jefatura puede generar la clave inicial con el QR.

### M19. Correctiva de emergencia sin OT: la app la rechaza con «Pídela a tu jefatura» y no da cómo pedirla
- **ID:** M19 (previo)
- **Tipo:** bloqueo
- **Persona:** MEC
  - MEC: «El equipo está detenido y quiero dejar anotada la reparación; la app dice que pida la OT a mi jefe, pero no cómo, y la hago igual y anoto después.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 1 · Adopción 3 → Alto
- **Choque con el perfil:** poco tiempo y equipo detenido: un aviso de 4 s sin acción no lo guía [validar].
- **Origen:** checklist
- **Dónde:** `components/mantencion/app/mant-app.tsx:~129-131` · `home-screen.tsx:~156-165` · `lib/mantencion/contracts/records.ts:15`
- **Evidencia:** `if (!(preset ?? patch).workOrderId) { toast(MANT_SIN_OT_MESSAGE); return }`: «Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.» El inicio sin OT solo repite el texto; no hay «Pedir OT». El mecánico no tiene `mant:ot:create`.
- **En vivo (confirmado):** app, inicio sin OT abierta: texto plano «Nuevo registro · Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.», no es un botón; no hay «Avisar a mi jefatura». Con la OT en taller «Registrar correctiva» sí existe. La correctiva de emergencia sin OT no se puede iniciar.
- **Atajo probable:** hacer la reparación y registrar después en papel o por WhatsApp; pedir a otro que le cree la OT.
- **Requisito:** decisión Trinorma 2026-12: todo registro nace de una OT. Se conserva.
- **Corrección:** mantener la regla y abaratar la salida: «Avisar a mi jefatura» que envía desde el teléfono (equipo y una línea de texto, con cola sin señal) y crea la OT «por asignar» con aviso urgente; mostrarla en «Mis OT» como «Esperando OT» y permitir adjuntar el registro cuando se asigne.

### F5. El supervisor de faena puede observar y revisar pero no anular: la alerta le dice «anúlalo» y el botón no está
- **ID:** F5 (nuevo)
- **Tipo:** bloqueo
- **Persona:** JMA
  - JMA: «La alerta me dice que anule el registro duplicado, pero el botón no está: le escribo al jefe.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 1 · Adopción 1 → Alto
- **Choque con el perfil:** ninguno.
- **Origen:** exploración. **[verificar en vivo]** `mant:records:void` de `supervisor_mantencion`.
- **Dónde:** `lib/services/mantencion/record-lifecycle.ts:153` · `app/(app)/mantencion/registros/[id]/page.tsx:93` · `record-alerts.ts:69,98,161`
- **Evidencia:** `supervisor_mantencion` tiene `mant:records:observe` y `review` pero no `void`; `voidRecord` devuelve «No tienes permiso para anular registros.» y `canVoid` oculta el botón. El texto del propio detalle dice «anúlalo y que lo registren de nuevo» a quien no puede.
- **En vivo (confirmado):** supervisor, detalle del registro MC-BIO-0001: botones «Marcar revisado y siguiente», «Observar», «Más acciones» (solo Exportar Excel y Descargar PDF); no hay «Anular». Con grants de fábrica.
- **Atajo probable:** marcarlo revisado con la alerta puesta, o pedirle al jefe por WhatsApp que lo anule.
- **Requisito:** la anulación es destructiva (devuelve stock, invalida PDF) y se reservó a jefatura.
- **Corrección:** mantener el permiso en jefatura; cambiar el texto de la alerta según el rol («Pide al jefe de mantención que lo anule») y un botón «Pedir anulación» que cree el pendiente del jefe con el motivo; o `void` acotado a su faena solo para alertas «duplicado» y «fuera de faena».

### F12. Quien aprueba decide sin ver el stock de la bodega *
- **ID:** F12 (nuevo)
- **Tipo:** comprensión
- **Persona:** APR
  - APR: «Me piden aprobar una compra y no veo si ya hay uno en bodega. Apruebo a ciegas, o llamo al jefe.»
- **Ejes:** Bloqueo 1 · Frecuencia 3 · Alcance 1 · Adopción 2* → Alto*
- **Choque con el perfil:** «no domina repuestos ni equipos [validar]»; sin la subida, suma 6 y es Medio. La ficha pide urgencia y stock en la misma pantalla.
- **Origen:** exploración. **[verificar en vivo]** grants de `aprobador_np`.
- **Dónde:** `lib/services/mantencion/parts-notes/query.ts:184-187,206`
- **Evidencia:** `freeInWorksite: state.productId && canManage ? free.get(...) : null`; `canManage` exige `mant:np:manage`, que `aprobador_np` no tiene. El comentario NP-6 dice que el stock libre es de quien gestiona la nota.
- **En vivo (confirmado):** aprobador.np, detalle de NP-2026-0001: las líneas no muestran «En bodega: N». Matiz: eran líneas de texto libre (sin producto), así que tampoco habría dato; no se midió con una línea de catálogo (el catálogo del ambiente tiene 1 repuesto).
- **Atajo probable:** aprobar todo en lote sin mirar, o preguntar por fuera si hay en bodega.
- **Requisito:** aprobar es control: conviene que quien aprueba vea por qué se compra y no se saca de bodega.
- **Corrección:** mostrar «En bodega: N» (solo lectura) a quien tiene `mant:np:approve` y marcar las líneas que ya tienen stock libre; sin dar permiso de reservar.

### F14. La pestaña «Por revisar» de quien aprueba mezcla las notas que le tocan con las ya aceptadas, en espera o en gestión
- **ID:** F14 (nuevo)
- **Tipo:** comprensión
- **Persona:** APR
  - APR: «Veo todo mezclado: lo que me toca, lo que ya acepté y lo que tiene el jefe en espera. Tengo que abrir cada nota para saber si me toca.»
- **Ejes:** Bloqueo 0 · Frecuencia 3 · Alcance 1 · Adopción 2 → Alto (Adopción 2 con Frecuencia 3; APR lo puntuó Medio)
- **Choque con el perfil:** «todo a la vista sin conocer el repuesto» [validar].
- **Origen:** checklist
- **Dónde:** `lib/services/mantencion/parts-notes/list-filters.ts:50` · `components/mantencion/jefatura/notas-pedido/parts-notes-format.ts:88-90`
- **Evidencia:** `por_revisar = status in ('enviada','aceptada','en_espera','en_gestion')`; `defaultInboxTab` abre «por_revisar» cuando no gestiona ni compra. No hay pestaña ni filtro «Esperan mi aprobación»; solo las urgentes tienen señal.
- **En vivo (no probado):** con una sola nota no hay mezcla que comparar. Sigue siendo evidencia de código.
- **Atajo probable:** aprobar de una en una por orden de llegada sin distinguir, o confiar en el aviso del jefe.
- **Requisito:** ninguno.
- **Corrección:** para quien tiene `mant:np:approve`, pestaña propia «Por aprobar» (status `enviada` o con líneas pendientes) con su número, abierta por omisión. Va junto con F11.

### F20. El trabajador no se entera de que le toca acusar: el enlace lo copia un tercero desde la ficha del permiso
- **ID:** F20 (nuevo; parte del acuse de A14)
- **Tipo:** visibilidad
- **Persona:** TRB
  - TRB: «Mi jefe me pasa un enlace por WhatsApp, o no me llega, y nadie me dice que vence.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** sin cuenta: no tiene bandeja ni notificaciones (ficha).
- **Origen:** exploración
- **Dónde:** `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:538-557` · `lib/env.ts:17` (14 días)
- **Evidencia:** un `<a target=_blank>` «Enlace de acuse de {nombre}» con «vigente hasta…»; no hay «Copiar» ni «Compartir por WhatsApp»: el enlace abre la página de acuse en el navegador del supervisor y de ahí debe copiar la URL. La plataforma no envía nada al trabajador. El vencimiento solo lo ve quien tiene la ficha.
- **En vivo (confirmado):** jt, ficha del permiso PT-2026-0001: solo `<a target=_blank>` «Enlace de acuse de {nombre}» + «vigente hasta 27-12-2026»; sin «Copiar» ni WhatsApp. `notifications` sin filas de acuse: 0 avisos al trabajador.
- **Atajo probable:** que el supervisor firme verbalmente o en papel, dejando el acuse en «Pendiente» y bloqueando la activación.
- **Requisito:** constancia de acuse de cada integrante antes de activar (PER-001).
- **Corrección:** «Copiar enlace» y «Enviar por WhatsApp» con texto precargado («Confirma que recibiste el AST del permiso X») y mostrar el vencimiento en el mensaje del enlace vencido.

### F21. Jerga sin explicar en el acuse y en el PPA: «AST», «Acuso recibo», «peligro sin controlar» *
- **ID:** F21 (nuevo)
- **Tipo:** comprensión
- **Persona:** TRB
  - TRB: «No sé qué es un AST ni qué controles me preguntan.»
- **Ejes:** Bloqueo 0 · Frecuencia 2 · Alcance 1 · Adopción 2 → Alto* (TRB lo puntuó Medio; con Adopción 2 y Frecuencia 2 el rubro da Alto)
- **Choque con el perfil:** «conoce su tarea, no los términos de prevención (AST, PPA)» [validar]; la Frecuencia 2 es supuesto. Si baja a Frecuencia 1, es Medio.
- **Origen:** checklist
- **Dónde:** `app/(public)/acuse/[kind]/[targetId]/[token]/page.tsx:39,57` · `ack-form.tsx:127` · `app/(public)/ppa/ppa-form-steps.tsx:226,237,248` · `ppa-form.tsx:187-193`
- **Evidencia:** el PPA se explica en la cabecera («Para, Piensa y Actúa»), pero AST no se define en el acuse. «Realizar otro PPA» y «Este PPA detendrá el trabajo» repiten la sigla. «¿Existe un peligro que no esté controlado?» y «¿Tengo todos los controles implementados?» mezclan en una pregunta marcar una lista.
- **En vivo (confirmado):** TRB: «AST» sin definir en el acuse; el PPA usa «¿Existe un peligro que no esté controlado?» y «¿Tengo todos los controles implementados?» seguida de una lista para marcar.
- **Atajo probable:** contestar «No» a todo y «Sí» al final.
- **Requisito:** ninguno.
- **Corrección:** lenguaje de terreno («análisis de riesgos del trabajo», «¿Hay algo peligroso que todavía no está resuelto?», «Marca lo que sí tienes hoy») y definir la sigla una vez al abrir.

### F22. «¿Qué trabajo voy a realizar?» ofrece solo tres cargos de conductor u operador *
- **ID:** F22 (nuevo)
- **Tipo:** comprensión
- **Persona:** TRB
  - TRB: «Yo soy [otro oficio] y ninguna opción es lo que voy a hacer: pongo la que más se parece.»
- **Ejes:** Bloqueo 2 · Frecuencia 3 · Alcance 2 · Adopción 2 → Alto*
- **Choque con el perfil:** conoce su tarea, no los términos del sistema [validar]. **Se sostiene por un supuesto de negocio**: que el PPA no sea solo para esos tres cargos. Si lo es, pasa a Informativo [verificar con Prevención].
- **Origen:** exploración
- **Dónde:** `app/(public)/ppa/ppa-form-steps.tsx:178-190` · `lib/ppa/types.ts:15-19` · `lib/sst/cargos.ts:1-5`
- **Evidencia:** `PPA_TIPO_TRABAJO_OPTIONS` se arma con `CARGO_KEYS = {conductor_ampliroll, conductor_batea, operador_maquinaria_pesada}`; la pregunta dice «trabajo» pero la lista es de cargos. Elegir «Operador Maquinaria Pesada» vuelve críticas las 4 preguntas «Para, Piensa y Actúa»; lo demás no las pide.
- **En vivo (confirmado):** TRB, `/ppa` paso 1: «¿Qué trabajo voy a realizar?» ofrece solo Conductor Ampliroll, Conductor Batea, Operador Maquinaria Pesada; Operador suma 4 textareas obligatorias en el paso 2 («¿Cuál es el peligro más crítico…?», etc.).
- **Atajo probable:** elegir la opción que menos preguntas pide (conductor) aunque no sea su trabajo; el registro queda con una tarea falsa.
- **Requisito:** ninguno declarado.
- **Corrección:** confirmar con Prevención si el PPA es solo para esos cargos. Si no, lista por tarea real de la faena con «Otra tarea» y texto corto, con la criticidad por tarea; si sí, decirlo arriba («Solo para conductores y operadores»).

### F23. Al arrancar el turno, una faena entera detrás de una misma IP agota las cuotas del PPA [verificar en vivo]
- **ID:** F23 (nuevo)
- **Tipo:** bloqueo
- **Persona:** TRB
  - TRB: «Somos muchos y a los últimos nos dice que esperemos 15 minutos para empezar a trabajar.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 2 · Adopción 2 → Alto (suma 7)
- **Choque con el perfil:** poco tiempo al inicio del turno [validar]. **Se sostiene por el supuesto** de que muchas personas comparten una IP de salida en la faena; falta medirlo.
- **Origen:** exploración
- **Dónde:** `lib/security/public-identity-lookup.ts:50` (30 consultas / 15 min por IP) · `app/(public)/ppa/actions.ts:116-117,138-143` (30 envíos / 5 min por IP)
- **Evidencia:** ambas cuotas se cuentan por IP con aciertos incluidos. El comentario del código dice que el umbral es «holgado»; el mensaje «Demasiadas consultas desde esta conexión. Intenta de nuevo en 15 minutos.» no ofrece salida concreta.
- **En vivo (confirmado):** el mecanismo: tras ~30 consultas desde una misma IP (16 en el último tramo, más las previas): «Demasiadas consultas desde esta conexión. Intenta de nuevo en 15 minutos.», sin salida alternativa en pantalla. Que una faena real comparta IP de salida sigue sin medirse [verificar en producción]; el ambiente tuvo un problema parecido en el login (E9).
- **Atajo probable:** que uno responda por varios, o empezar sin PPA.
- **Requisito:** las cuotas limitan escritura y enumeración de identidades sin autenticación (S-PPA-01, PPA-002); se conservan.
- **Corrección:** medir cuántos PPA por IP y ventana ocurren en una faena grande; si llega al límite, subir la cuota por IP solo para envíos con token de faena válido y mantener estrecha la de consulta por RUT.

### F28. En un PPA detenido la evidencia de fotografía o documento no se puede subir: el formulario la rechaza
- **ID:** F28 (nuevo)
- **Tipo:** bloqueo
- **Persona:** PRF
  - PRF: «Saqué la foto del control instalado y la pantalla me pide una ruta que no existe; solo acepta un enlace.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 1 · Adopción 3 → Alto (suma 8; Crítico exigiría Frecuencia 2)
- **Choque con el perfil:** «escribir rutas o enlaces a mano no es una tarea de terreno» (supuesto; familiaridad [validar]).
- **Origen:** exploración
- **Dónde:** `/prevencion/ppa/[id]` · `app/(app)/prevencion/ppa/[id]/ppa-workflow-panel.tsx:208-233,269-281`
- **Evidencia:** helper de «Referencia»: «Ruta del archivo ya almacenado. Este formulario todavía no sube archivos ni calcula su checksum, así que documento y fotografía serán rechazados.» «Declarar controles implementados» queda deshabilitado con `evidenceCount === 0`.
- **En vivo (confirmado):** prev.faena, `/prevencion/ppa/<id>`, con «Fotografía»: «Este formulario todavía no sube archivos ni calcula su checksum, así que documento y fotografía serán rechazados.»; no hay `input[type=file]`. Al vincular una ruta: «La ruta de evidencia debe apuntar a storage/inspection-evidence/ o storage/pdtp-evidence/ o … storage/capa-evidence/». Solo «Enlace verificable» pasa.
- **Atajo probable:** mandar la foto por WhatsApp y pegar un enlace cualquiera, o autorizar el reinicio fuera de la plataforma.
- **Requisito:** evidencia verificable de la corrección antes de autorizar el reinicio.
- **Corrección:** subir foto o documento desde el teléfono (cámara o galería) con el mismo cargador de inspecciones y entregas, con checksum en el servidor; mientras tanto, decir al inicio del bloque que solo acepta enlace.

### F30. La jefa verifica la CAPA pero no puede cerrarla: «Cerrar CAPA» es de otro rol, y sin CAPA cerradas el accidente no cierra *
- **ID:** F30 (nuevo)
- **Tipo:** bloqueo
- **Persona:** JPR
  - JPR: «Verifico la eficacia, me queda una CAPA "Verificada" sin botón para cerrarla y tengo que llamar a quien sí puede; el accidente no cierra hasta que alguien, sin aviso, la cierre.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 3 · Adopción 2 → Alto*
- **Choque con el perfil:** ninguno. **Se sostiene por un supuesto de negocio**: que la jefa es solo `prevencionista`, sin `jefa_chome`. Si tiene `jefa_chome`, no aplica **[verificar en vivo]** en `/admin/roles`.
- **Origen:** exploración
- **Dónde:** `/prevencion/capa/[id]` · `capa/[id]/capa-controls.tsx:215` · `modules/prevention/manifest.ts:1007,1012` · `lib/services/prevention-incidents.ts:1738` · `lib/services/prevention-capa-reminders.ts:98,113`
- **Evidencia:** el botón solo se dibuja con `prevention:capa:close`, que por defecto es solo de `jefa_chome` y `administrador`; `prevencionista` tiene manage, complete y verify. `assertIncidentTransition` exige «Todas las acciones CAPA deben estar cerradas». El aviso del cron solo notifica a quien debe verificar; una CAPA «verified» se salta (línea 113) y no avisa a quien debe cerrarla.
- **En vivo (cambio):** CAPA-2026-0002: jefa.prevencion (rol prevencionista) no pudo ni verificarla porque la derivó ella: «La verificación debe hacerla una persona distinta de quien creó, ejecutó o completó la acción.» (segregación bien aplicada). La verificó y la cerró audit.jefatura (jefa_chome) con «Verificar eficacia» y «Cerrar CAPA»: la misma persona verifica y cierra sin bloqueo, así que «verificar y cerrar por personas distintas» no se aplica a jefa_chome (hecho de control, fuera de alcance; solo se anota). En una CAPA «Verificada» (la de CAPA-2026-0001, del PPA), jefa.prevencion no ve ningún botón ni tarea; `prevention:capa:close` solo `admin` y `jefa` (jefa_chome). En el flujo 3, quien creó la CAPA (audit.jefatura) tampoco pudo verificarla y la verificó jefa.prevencion, que no vio «Cerrar CAPA». Con grants de fábrica; el supuesto «la jefa no es jefa_chome» sigue sin confirmarse.
- **Atajo probable:** pedirle por WhatsApp a la jefatura que cierre la CAPA, o cerrar el incidente fuera de plataforma.
- **Requisito:** segregación: verificar y cerrar por personas distintas.
- **Corrección:** decidir si el cierre de una CAPA ya verificada es de Prevención (dar `capa:close` a `prevencionista`) o de jefatura. Si queda en jefatura: aviso al pasar a «Verificada» y fila en Mis pendientes con «Cerrar CAPA»; mostrar a quien verificó «Espera el cierre de X».

### F31. En el RE-20 la etapa 5 «Revisión de calidad» le queda solo lectura a la jefa *
- **ID:** F31 (nuevo)
- **Tipo:** bloqueo
- **Persona:** JPR
  - JPR: «El expediente que llevo se me detiene en la etapa 5: me muestra una lista de quién puede aprobar y yo, que soy la experta, no puedo.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 2 · Adopción 2 → Alto (suma 7)
- **Choque con el perfil:** ninguno. **Mismo supuesto de negocio que F30** (jefa sin `jefa_chome`) **[verificar en vivo]**.
- **Origen:** exploración
- **Dónde:** `/prevencion/incidentes/[id]?etapa=calidad` · `incidentes/[id]/page.tsx:256` · `re20/stages/calidad.tsx:34-37,57-63` · `modules/prevention/manifest.ts:1072-1075` · `lib/services/prevention-incidents.ts:2815,3224`
- **Evidencia:** `canReview = can(session, 'prevention:incidents:review_quality')`, de `jefa_chome` y `administrador`. `progress()` devuelve done 0 / total 1 sin faltantes; la pantalla solo dice «Pueden aprobar: …». La difusión exige esa revisión aprobada. No hay aviso al revisor cuando la investigación queda completa (ver F1).
- **En vivo (confirmado):** jefa.prevencion, etapa 5 del flujo 3: «Pueden aprobar: Admin E2E, Comprador E2E, PRUEBA AUDITORIA Jefatura» (ella no figura); además «Integras el equipo investigador: no puedes revisar… Pídele la revisión a la Jefa del Dpto. de Prevención de Riesgos…» (le manda a pedírselo a sí misma). Solo «Guardar» y «Avanzar», sin los 13 criterios. audit.jefatura sí los ve y revisó.
- **Atajo probable:** llamar a quien tiene el permiso o pedirle que lo haga por ella.
- **Requisito:** la revisión de calidad la hace una persona fuera del equipo investigador (control RE-20-13).
- **Corrección:** si la jefa debe revisar calidad cuando no integra el equipo, darle `review_quality` (la segregación ya se valida por actor); si no, decirlo al abrir el caso y avisar al revisor.

### F32. La jefa no puede revisar quién accedió a datos reservados: la auditoría de accesos ni aparece en su menú *
- **ID:** F32 (nuevo)
- **Tipo:** bloqueo
- **Persona:** JPR
  - JPR: «Para saber quién abrió una vista reservada tengo que pedirle a otra persona que entre y me cuente; yo no encuentro dónde mirarlo.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 1 · Adopción 2 → Alto (suma 7)
- **Choque con el perfil:** ninguno. **Mismo supuesto de negocio que F30** **[verificar en vivo]**.
- **Origen:** checklist
- **Dónde:** `/prevencion/privacidad/auditoria` · `app/(app)/prevencion/privacidad/auditoria/page.tsx:36` · `modules/prevention/manifest.ts:666-684,986-988` · `app/(app)/admin/auditoria/page.tsx:27` · `audit-log.tsx:183,207`
- **Evidencia:** ruta y menú exigen `prevention:privacy:audit`; por defecto solo `jefa_chome` y `administrador`. `prevencionista` recibe redirect a `/forbidden` y no ve «Datos personales». `/admin/auditoria` exige `admin:audit_log`, que tampoco tiene; además los servicios de prevención escriben su propia historia y el log general muestra «Sistema».
- **En vivo (confirmado):** jefa.prevencion: `/prevencion/privacidad/auditoria` → `/forbidden`; el menú no ofrece «Datos personales». audit.jefatura sí la ve (lista de accesos con actor, acción y propósito).
- **Atajo probable:** pedirle el listado a administración o a TI por fuera.
- **Requisito:** Ley 21.719: auditar accesos sensibles sin exponer contenido clínico. Se conserva.
- **Corrección:** dar `privacy:audit` al jefe del Departamento (audita accesos, no lee contenido) o poner en cada caso reservado «Accesos a este caso» en solo lectura.

### F35. La cola de aprobaciones no muestra monto ni cotización: no se puede aprobar «con la información a la vista» ni aislar las compras altas
- **ID:** F35 (nuevo; relacionado con M26, fuera de alcance)
- **Tipo:** comprensión
- **Persona:** GER
  - GER: «Me piden aprobar y no veo cuánto cuesta; apruebo a ciegas o llamo a secretaría.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto (GER lo puntuó Medio; Adopción 2 con Frecuencia 2 da Alto)
- **Choque con el perfil:** información que hay que buscar en otro lado para quien mira 30 s y cuida los costos (ficha GER) [validar].
- **Origen:** exploración
- **Dónde:** `app/(app)/aprobaciones/types.ts:21-50` · `app/(app)/aprobaciones/page.tsx:120-140`
- **Evidencia:** los ítems traen producto, cantidad, urgencia, fecha y proveedor sugerido; ningún valor ni total. Los filtros son faena, urgencia y antigüedad, sin umbral de monto. La OC no se aprueba por monto (M26), así que quien debe frenar una compra alta no tiene dónde.
- **En vivo (confirmado):** audit.jefatura, `/aprobaciones`: la cola trae código, tipo, faena y «1 ítem · N días»; ningún monto ni total. «Por elegir cotización (10)». El monto ($763.610) aparece solo al abrir cada solicitud, y ahí «Seleccionar» queda junto a «Eliminar» y «Cancelar solicitud». audit.subgerente: `/aprobaciones` → `/forbidden`. 1 clic extra por solicitud para ver el monto.
- **Atajo probable:** aprobar todo en bloque, o pedir a secretaría que avise cuando algo es caro.
- **Requisito:** control de gasto: la aprobación por monto es un control del negocio. Se conserva.
- **Corrección:** valor estimado o última compra junto al ítem y una etiqueta o filtro «monto alto» sobre un umbral que defina gerencia; escalar solo la OC alta a aprobación en vez de agregar un paso para todas.

### F37. El supervisor de terreno no puede confirmar la difusión, y el texto le dice que la confirma «el supervisor de faena» *
- **ID:** F37 (nuevo; parte de A8 desdoblada)
- **Tipo:** bloqueo
- **Persona:** SUP
  - SUP: «La pantalla me manda a hablar con el supervisor de faena; yo soy supervisor y no me sale el botón.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 2 · Adopción 2 → Alto (suma 8)
- **Choque con el perfil:** la ficha lista a este rol como quien confirma [validar]. **Se sostiene por el supuesto de negocio** de que `supervisor_terreno` deba confirmar; si es solo del `jefe_terreno`, pasa a Informativo (mismo criterio que M22) **[verificar en vivo]**.
- **Origen:** checklist
- **Dónde:** `app/(app)/prevencion/incidentes/actions.ts:355-357` · `lib/services/prevention-incidents.ts:3434` · `re20/stages/difusion/diffusion-lane.tsx:106-118` · `modules/prevention/manifest.ts`
- **Evidencia:** `confirmIncidentDiffusionAction` exige `prevention:incidents:diffuse`; `supervisor_terreno` tiene investigate, report y view pero no diffuse (sí `jefe_terreno`, `admin_contrato`, prevencionistas y jefatura). El texto: «Quien la marcó no puede confirmarla; la confirma el supervisor de faena.» El botón «Confirmar que se difundió» ni se dibuja para él. Quien tiene `investigate` puede marcar la difusión, pero entonces no puede confirmarla él mismo.
- **En vivo (confirmado):** audit.sup-terreno, etapa 6: en «Difusión en turnos» y «Difusión de medidas», «Quien la marcó no puede confirmarla; la confirma el supervisor de faena.» y ningún botón «Confirmar». jefa.prevencion sí ve «Confirmar que se difundió»; jt puede marcar y publicar el ONE PAGE. Supuesto de negocio sin cambio.
- **Atajo probable:** pedirle a la jefatura o a Prevención que confirme sin haber visto la difusión, o no confirmar y dejar la n=71/75 sin acreditar.
- **Requisito:** doble confirmación: marca una persona y confirma otra distinta.
- **Corrección:** decidir quién es el «supervisor de faena» del flujo: si es `supervisor_terreno`, darle `incidents:diffuse`; si es `jefe_terreno`, cambiar el texto por «la confirma el jefe de terreno» y mostrar el nombre o los roles con permiso.

### F41. El botón «Registrar recepción» aparece en la solicitud antes de que el pedido llegue a oficina y lleva a un formulario que no puede guardar
- **ID:** F41 (nuevo)
- **Tipo:** bloqueo
- **Persona:** SOL
  - SOL: «Me dice Registrar recepción, entro, no me deja marcar nada y al guardar me reclama cantidades: ¿llegó o no llegó mi pedido?»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 1 · Adopción 2 → Alto
- **Choque con el perfil:** no domina el proceso de compras (no sabe que falta el paso de la oficina) [validar].
- **Origen:** exploración
- **Dónde:** `app/(app)/solicitudes/[id]/page.tsx:437-476` · `app/(app)/recepcion/nueva/page.tsx:45-62,214-236` · `recepcion/receipt-form.tsx:88-98,184-205` · `recepcion/receipt-remaining.ts:24-27` · `recepcion/actions.ts:98-105` · `operational-work-queue.ts:866-870`
- **Evidencia:** `pendingOrder` usa `RECEIVABLE_ORDER_STATUSES`, que incluye `sent`; `canReceiveOrder` es verdadero con `receiving:register_faena`. Para una OC vía oficina, la etapa «faena» queda sin capacidad («Disponible una vez registrada la llegada a oficina»), las cantidades precargadas son 0 y «Registrar recepción en faena» sigue habilitado: responde «Ingresa al menos una cantidad (recibida, rechazada o dañada)». La cola de pendientes sí lo esconde (exige `partially_office_received` o `office_received`).
- **En vivo (confirmado):** scoped, `/solicitudes/<SOL-0002>` y `/recepcion/nueva?oc=…`, con la OC recién emitida: el panel dice «Falta que lleguen los ítems del proveedor.» y ofrece «Registrar recepción»; el formulario muestra «Recepción en faena · Pendiente · Disponible una vez registrada la llegada a oficina.» y, peor de lo previsto, rotula cada ítem «Pedido: 4 unidades · Completamente recibido» y «Líneas pendientes 0» cuando nada ha llegado (la parte «Completamente recibido» es variante nueva; relacionada con M26, fuera de alcance). El botón «Registrar recepción en faena» sigue habilitado y al tocarlo responde (×2) «Revisa los datos de recepción» (no el «Ingresa al menos una cantidad…» del informe). La barra lateral suma +1 en «Recepción» desde el envío de la OC. 2 toques perdidos y 1 pantalla de más.
- **Atajo probable:** llamar a la oficina para preguntar si ya llegó, o dejar de usar el botón de la solicitud.
- **Requisito:** ninguno.
- **Corrección:** ofrecer «Registrar recepción» solo cuando la OC esté recibida en oficina (vía oficina) o `sent` o parcial (directo a faena), la misma condición de la cola; en `/recepcion/nueva`, si no hay nada que registrar, un EmptyState «Tu pedido aún no llega a faena: la oficina debe registrar su llegada», y deshabilitar el envío con todo en 0.

### F42. El seguimiento dice la etapa pero no cuándo llega ni desde cuándo está ahí, y usa «OC» sin explicarla
- **ID:** F42 (nuevo)
- **Tipo:** visibilidad
- **Persona:** SOL
  - SOL: «Veo que está en compra, pero ¿hace cuánto?, ¿para cuándo llega?, ¿qué es la OC?»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 1 · Adopción 2 → Alto
- **Choque con el perfil:** no maneja el vocabulario de compras [validar].
- **Origen:** checklist
- **Dónde:** `/solicitudes` y `/solicitudes/[id]` · `lib/work-queue-labels.ts:99-130` · `components/states/request-progress-panel.tsx:54-120` · `app/(app)/solicitudes/request-list.tsx:44-54` · `operational-work-queue.ts:853`
- **Evidencia:** «Falta crear la orden de compra.», «Falta emitir la OC.», «Falta que lleguen los ítems del proveedor.»: impersonales a propósito (decisión de producto 2026-10-05) y sin fecha. La OC ya guarda `estimatedDelivery` pero el panel no la muestra ni el tiempo en la etapa. El solicitante no tiene `warehouse:view_traceability`: el panel es su única vista.
- **En vivo (confirmado):** scoped, `/solicitudes/<id>`: «Falta aprobar 1 ítem.», «Falta crear la orden de compra.», «Falta que lleguen los ítems del proveedor.», «Falta despachar los ítems a faena.». Sin fecha estimada (la OC tenía «Entrega estimada 22-12-2026» y el solicitante no la ve), sin «desde cuándo», y «OC» sin explicar (aparece como «OC-2026-0002» en el Expediente).
- **Atajo probable:** llamar a compras o a la oficina para preguntar la fecha.
- **Requisito:** ninguno.
- **Corrección:** agregar «En esta etapa desde el 05-12 · llegada estimada 14-12» y escribir «orden de compra» al primer uso o con un `title`; mantener el texto impersonal.

### F43. Cada solicitud de EPP pide decidir el «Despacho sugerido», una decisión de compras que el solicitante no conoce *
- **ID:** F43 (nuevo)
- **Tipo:** comprensión
- **Persona:** SOL
  - SOL: «¿Qué pongo? No sé cómo lo despachan; lo dejo como viene y espero que esté bien.»
- **Ejes:** Bloqueo 0 · Frecuencia 3 · Alcance 1 · Adopción 2* → Alto*
- **Choque con el perfil:** no domina el proceso de compras [validar]; sin la subida, suma 5 y es Medio. La Frecuencia 3 es supuesto.
- **Origen:** exploración
- **Dónde:** `/solicitudes/nueva` · `app/(app)/solicitudes/request-form.tsx:141-165` · `use-request-form.ts:316-321`
- **Evidencia:** Select «Despacho sugerido» con «Vía oficina (Estándar)» y «Directo a faena (Urgencia/Directo)»; helper «La jefatura confirma al aprobar». Parte en vía oficina para EPP y en directo para repuestos y servicios. No explica qué cambia para quien recibe (con vía oficina hay dos recepciones y una guía).
- **En vivo (confirmado):** scoped, `/solicitudes/nueva`: select «Despacho sugerido» con «Vía oficina (Estándar)» preseleccionado para EPP y el helper «Vía oficina (estándar) o Directo a faena (urgencia/volumen). La jefatura confirma al aprobar.»; el aprobador ve otro selector «Vía oficina» por ítem en `/aprobaciones`. No explica qué cambia para quien recibe.
- **Atajo probable:** dejar el valor por defecto sin leerlo.
- **Requisito:** ninguno.
- **Corrección:** ocultar el campo para EPP y «otro» (decide la jefatura al aprobar, como ya dice el helper) o reemplazarlo por «¿Lo necesitas con urgencia en faena?»; si se mantiene, un helper que diga qué cambia para quien recibe.

### F47. La reunión extraordinaria por accidente grave o fatal queda como sugerencia sin aviso: solo se ve si el comité abre su propia página *
- **ID:** F47 (nuevo)
- **Tipo:** visibilidad
- **Persona:** CPH
  - CPH: «Hubo un accidente grave y el comité debía reunirse, pero a mí no me llegó nada. Me enteré por los compañeros.»
- **Ejes:** Bloqueo 1 · Frecuencia 1 · Alcance 2 · Adopción 3* → Alto*
- **Choque con el perfil:** uso esporádico [validar]: quien entra poco no pasa a ver un callout escondido. Sin la subida, suma 6 y es Medio.
- **Origen:** exploración
- **Dónde:** `lib/services/prevention-incidents.ts:653-668` · `lib/services/prevention-cphs-deliveries.ts:139-169` · `app/(app)/prevencion/cphs/[committeeId]/committee-suggestions.tsx:43-61` · `lib/services/prevention-cphs-reminders.ts:80-150`
- **Evidencia:** `suggestExtraordinaryMeeting` hace un INSERT en `prevention_committee_meeting_suggestions` y no llama a `createNotifications`. La bandeja `cphs` no la lista. Solo la muestra el callout «Reunión extraordinaria por decidir (N)» dentro de `/prevencion/cphs/{id}`.
- **En vivo (confirmado):** audit.cphs, accidente «Grave» (EV-2026-0003): `prevention_committee_meeting_suggestions` creó la fila (`accidente_grave`), 0 notificaciones, nada en `/pendientes` de audit.cphs (1 pendiente, ajeno) ni en el de la jefa. La sugerencia se ve solo dentro de la ficha: «Reunión extraordinaria por decidir (1) · Accidente grave · Incidente reportado · Citar reunión / Descartar» (primer bloque de la ficha: bien puesto, si entra). Su dashboard muestra «Incidentes abiertos 2 · 1 fatal o grave».
- **Atajo probable:** el comité se junta por WhatsApp con el prevencionista y no deja acta, o la deja días después.
- **Requisito:** art. 39 DS 44: reunión extraordinaria ante accidente grave o fatal.
- **Corrección:** al crear la sugerencia, notificar a los usuarios con `prevention:cphs:manage` de la faena (mismo patrón de `prevention-cphs-reminders.ts`) y mostrarla en Mis pendientes con «Citar reunión». Ver F1.

### F49. El acta firmada es obligatoria para cerrar, pero el acta imprimible solo existe después de cerrar *
- **ID:** F49 (nuevo)
- **Tipo:** bloqueo
- **Persona:** CPH
  - CPH: «Para cerrar me piden el acta firmada, pero la plataforma recién me da el acta para firmar cuando ya la cerré. Tengo que escribir el acta a mano, que firmen todos, escanearla, y después volver a escribir lo mismo en la pantalla.»
- **Ejes:** Bloqueo 2 · Frecuencia 1 · Alcance 1 · Adopción 3* → Alto* (CPH lo puntuó Crítico con Frecuencia 2; con su propio supuesto «mensual o menos» la Frecuencia es 1 y el rubro da Alto)
- **Choque con el perfil:** «sin capacitación y sin tiempo» [validar]; sin la subida, suma 6 y sería Medio.
- **Origen:** exploración
- **Dónde:** `app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:382-384,648-655,738` · `app/(print)/prevencion/cphs/reuniones/[id]/print/document.tsx:60-135` · `lib/prevention/cphs.ts:377-384` · `lib/services/prevention-cphs.ts:1147`
- **Evidencia:** «Ver acta» sale solo con `meeting.status === 'closed'`. «Cerrar acta» queda deshabilitado si `requiresSignedMinutes && !signedMinutesPath`. La hoja imprimible trae «Desarrollo de la sesión» y «Acuerdos» solo cuando ya están guardados y deja en blanco las firmas. `CPHS_SIGNED_MINUTES_REQUIRED_FROM = "2026-12-11"` (`lib/prevention/cphs.ts:377`, verificado): hasta hace dos días no se exigía. No hay acción para adjuntar el acta firmada después de cerrar.
- **En vivo (confirmado):** audit.cphs, «Cerrar acta»: «Acta firmada» obligatoria («Obligatoria: escaneo del acta firmada, o la impresa y firmada»); el botón queda deshabilitado sin adjunto. En la fila de la sesión convocada no hay «Imprimir/Ver acta» (solo Cerrar acta, Marcar tabla enviada, Agregar invitado, Cancelar); «Ver acta» solo en sesiones ya «Acta cerrada».
- **Atajo probable:** no cerrar el acta en la plataforma, subir cualquier PDF o imagen para destrabar el botón, o pedirle al prevencionista que la cierre.
- **Requisito:** CTL-09: las reuniones nuevas deben dejar constancia firmada del acta.
- **Corrección:** conservar la exigencia y abaratarla: «Imprimir acta para firmar» desde una sesión convocada (con asistencia, acuerdos y espacio de firmas); permitir cerrar con el acta escrita y dejar «Falta el acta firmada» como pendiente con plazo y un «Adjuntar acta firmada» después del cierre.

### F24. Un PPA guardado sin señal sin enlace firmado nunca se envía: el trabajador ve «se enviará» y nada más
- **ID:** F24 (previo de la ronda 4; sube de Medio a Alto con el vivo)
- **Tipo:** visibilidad, bloqueo
- **Persona:** TRB
  - TRB: «Dije que lo guardé y empecé a trabajar; después seguía diciendo pendiente y nadie me dijo que no se registró.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 1 · Adopción 2 → Alto (suma 7; en el código eran 2 · 1 · 1 · 2 = Medio)
- **Choque con el perfil:** poco tiempo y atención al inicio del turno [validar]. La Frecuencia 1 es supuesto: ocurre solo con identificación manual (sin enlace firmado) y sin señal.
- **Origen:** exploración
- **Dónde:** `/ppa` sin señal · `lib/pwa/hooks.ts:98-103` · `app/(public)/ppa/offline-saved.tsx:52-77` · `lib/services/ppa-module/evaluaciones.ts:98,135-139`
- **Evidencia:** `lastError` no lo lee ninguna pantalla pública. En vivo: offline + identificación manual sin token: «PPA guardado offline… 1 PPA pendiente de envío»; al reconectar «Se enviará ahora automáticamente» y a los 10 s no hay fila en `ppa_submissions` ni error ni enlace de resultado (el servidor exige acreditar faena). Con enlace firmado sí sincroniza, pero la pantalla solo dice «Se enviará ahora» y nunca muestra el resultado ni el enlace, pese a «Podrás ver el resultado una vez sincronizado».
- **En vivo (confirmado, peor que el código):** el trabajador cree que registró el PPA y el servidor lo descartó sin dejar rastro; el PPA detenido ni siquiera llegaría a Prevención. Folio de prueba: ver «Datos de prueba».
- **Atajo probable:** empezar a trabajar creyendo que quedó registrado, o repetir el PPA al tener señal.
- **Requisito:** el PPA debe quedar acreditado por la faena (PPA-001).
- **Corrección:** mostrar el motivo del rechazo con «Volver a identificarme» y, al sincronizar, el enlace de resultado; no ofrecer «Guardar offline» en identificación manual (decirlo antes: «Abre el enlace o el QR de tu faena»). Ver M18.

### F59. La OC no se puede emitir porque pide «Catalogar» el repuesto y la OC no tiene el botón *
- **ID:** F59 (nuevo, en vivo)
- **Tipo:** bloqueo
- **Persona:** APR (Secretaría). Vivencia: «Armo la orden, le doy Emitir y me dice que catalogue; el botón de catalogar no está aquí y no sé dónde.»
- **Ejes:** Bloqueo 2 · Frecuencia 3* · Alcance 1 · Adopción 2 → Alto* (suma 8; la Frecuencia 3 supone que todo repuesto escrito en texto libre por el mecánico cae aquí)
- **Choque con el perfil:** APR no conoce el catálogo de repuestos [validar].
- **Origen:** exploración (flujo 1, grupo A)
- **Dónde:** OC borrador de la REP de la NP-2026-0001 · el botón «Catalogar» solo existe en el formulario «Nueva OC» (`oc-form-items`)
- **Evidencia (en vivo):** texto exacto: «Cataloga el repuesto antes de emitir la OC: PRUEBA AUDITORIA A filtro de aceite.». Camino de salida: Más acciones → Eliminar orden → «¿Eliminar orden de compra?… No se puede deshacer» → Generar OC → Catalogar → Vincular → Emitir (6 toques + 2 para catalogar, ~35 s de script). La OC eliminada queda como OC-…-DELETED-…. Sin catálogo: 4 toques hasta el borrador y Emitir bloqueado.
- **Atajo probable:** pedirle el repuesto al que tenga el catálogo, o emitir la OC fuera de la plataforma.
- **Requisito:** control: no comprar un repuesto sin identificar.
- **Corrección:** botón «Catalogar» junto al error en la OC borrador, o catalogar al aceptar la nota; no obligar a eliminar y rehacer la orden.

### F64. Entregar EPP desde bodega no cierra la solicitud ni la tarea de compra: la compra sigue viva y el solicitante no se entera
- **ID:** F64 (nuevo, en vivo)
- **Tipo:** visibilidad, bloqueo
- **Persona:** SOL, APR (Secretaría), PRF. Vivencia: «Le entregué los cascos desde bodega y la solicitud sigue diciendo que falta la orden de compra; Secretaría la compra igual.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 2 · Adopción 2 → Alto
- **Choque con el perfil:** SOL no conoce el circuito bodega–entregas [validar].
- **Origen:** exploración (flujo 4, grupo B)
- **Dónde:** `/entregas` (formulario sin campo de solicitud) y `/solicitudes/<SOL-0001>` · continuación de M23
- **Evidencia (en vivo):** ENT-2026-0003 entregó 2 cascos desde stock (kardex «−2 · Saldo 8») con «Solicitud —»; SOL-0001 quedó «Falta crear la orden de compra.» y la secretaria conserva «Comprar Casco EPP E2E → Crear orden de compra». Ningún aviso al solicitante ni a Compras. Compra duplicada probable.
- **Atajo probable:** la secretaria compra igual, o pregunta por WhatsApp.
- **Requisito:** evitar compras duplicadas de EPP con stock es un control (ver M23).
- **Corrección:** en la entrega, buscar por solicitud y ofrecer «Entregar contra SOL-0001» que cierre los ítems cubiertos y avise al solicitante y a Compras; desde M23, enlazar el diálogo de stock a esa entrega.

### F65. Mis pendientes se llena de tareas que el usuario no puede resolver: su propia solicitud y dos filas por solicitud (una por ítem y otra por la solicitud) *
- **ID:** F65 (nuevo, en vivo)
- **Tipo:** esfuerzo
- **Persona:** SOL, APR, secretaria. Vivencia: «Veo mi propio pedido como tarea y por cada solicitud aparecen dos o tres filas; no sé cuál es la mía.»
- **Ejes:** Bloqueo 1 · Frecuencia 3* · Alcance 2 · Adopción 1 → Alto* (suma 7; la Frecuencia 3 es supuesto de uso diario)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 4, grupo B)
- **Dónde:** `/pendientes` de scoped, audit.secretaria y audit.jefatura
- **Evidencia (en vivo):** scoped ve «Revisar Casco EPP E2E · SOL-0001 · Enviada» (su propio pedido, sin acción posible); secretaria y jefatura ven dos filas por solicitud («Aprobar …» por ítem + «Revisar solicitud»: con 2 solicitudes y 3 ítems son 5 filas). Las acciones son íconos con el texto solo al pasar el cursor (`aria-label="Aprobar o rechazar"`). El aviso «Solicitud SOL-000X aprobada» lleva al detalle, donde el aprobador no tiene botón de aprobar (hay que ir a `/aprobaciones`). Contradice lo que el código ya daba por bueno («la solicitud propia aparece como Revisar <producto>»).
- **Atajo probable:** ignorar Mis pendientes y trabajar desde `/aprobaciones` o por aviso del jefe.
- **Requisito:** ninguno.
- **Corrección:** una tarea por solicitud, sin tarea propia para el solicitante, con el texto del botón visible y el aviso apuntando a `/aprobaciones`.

### F70. La CAPA falla al final y esconde su secuencia: «Enviar a verificación» sin evidencia, «Verificar eficacia» por partes, y la tarea «Gestionar» le llega a quien no puede verificar *
- **ID:** F70 (nuevo, en vivo)
- **Tipo:** retrabajo
- **Persona:** PRF, JPR. Vivencia: «Toco Enviar y me dice que falta evidencia, que estaba en un desplegable cerrado; después me pide otro texto y al final me dice que no puedo verificar yo.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto (suma 7)
- **Choque con el perfil:** PRF sabe menos de prevención (ficha): una secuencia escondida le cuesta más [validar].
- **Origen:** exploración (flujo 2, grupo B)
- **Dónde:** `/prevencion/capa/<id>` (CAPA-2026-0002)
- **Evidencia (en vivo):** «Enviar a verificación» está habilitado sin evidencia y falla con «La acción exige evidencia antes de enviarse a verificación.» (el formulario de evidencia está en un desplegable cerrado); el segundo intento (con motivo) repite el mensaje. «Verificar eficacia» falla primero con «Documenta la inspección y la evaluación de eficacia.» (falta el motivo de la transición además del campo de eficacia) y luego, ya llena, por segregación. La tarea «Gestionar CAPA-2026-0002 · Pendiente de verificación» aparece en Mis pendientes de quien creó la CAPA y no puede verificarla. Medido: ejecutar = 1 + 4 + 3 toques (+2 fallidos); verificar + cerrar = 3 + 2 (+3 fallidos de jefa.prevencion).
- **Atajo probable:** subir cualquier evidencia o dejar la CAPA sin enviar; pedirle a otro que verifique.
- **Requisito:** evidencia de la acción y verificación por persona distinta de quien la ejecuta.
- **Corrección:** deshabilitar el botón con el motivo («Falta la evidencia») o abrir el desplegable; unir motivo y eficacia en un solo formulario; nombrar la tarea «Verificar CAPA» y mostrarla solo a quien puede.

### F71. Ningún paso de inspección → CAPA avisa a quien sigue ni a quien entregó
- **ID:** F71 (nuevo, en vivo)
- **Tipo:** visibilidad
- **Persona:** PRF, JPR, SUP (jt). Vivencia: «Cierro la inspección y no sé si alguien la vio; la jefa deriva una CAPA y nadie sabe.»
- **Ejes:** Bloqueo 2 · Frecuencia 2 · Alcance 2 · Adopción 2 → Alto (suma 8)
- **Choque con el perfil:** PRF: tiempo repartido en terreno (ficha).
- **Origen:** exploración (flujo 2, grupo B)
- **Dónde:** cadena `/prevencion/inspecciones/<run>` → `/prevencion/capa/<id>` · relacionado con F1 y A8
- **Evidencia (en vivo):** `notifications` solo registra «Inspección pendiente de revisión» a admin, jefa.prevencion, comprador y audit.jefatura (llegó bien, con enlace directo a la inspección). Sin aviso: cierre de la inspección (a prev.faena), derivar CAPA, reasignar, enviar a verificación (a los verificadores; a jefa.prevencion y audit.jefatura solo les aparecía en Mis pendientes), verificar y cerrar. «Comprador E2E» es destinatario de avisos de revisión (ruido de permisos de fixture, E-B-3).
- **Atajo probable:** avisar por WhatsApp a quien sigue, o esperar a que se acuerden.
- **Requisito:** ninguno.
- **Corrección:** un aviso al siguiente de la cadena en cada traspaso (cerrar inspección, derivar, reasignar, enviar a verificación, verificar) con enlace directo; misma pieza que F1.

### F73. El responsable de la DIAT que se asigna no puede abrir la DIAT ni las declaraciones: solo la jefa, y tecleando el propósito en cada carga *
- **ID:** F73 (nuevo, en vivo)
- **Tipo:** bloqueo, visibilidad
- **Persona:** PRF, SUP, JPR. Vivencia: «Me asignaron la DIAT y la pantalla me dice que mi perfil no tiene acceso; hay que pedirle a Prevención que la complete.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 2 · Adopción 2* → Alto* (suma 8; Frecuencia supuesto: RE-20 mensual salvo JPR)
- **Choque con el perfil:** SUP no domina la metodología [validar].
- **Origen:** exploración (flujo 3, grupo C)
- **Dónde:** etapas 2 (declaraciones) y 3 (DIAT) del expediente RE-20 · relacionado con C3 y A8
- **Evidencia (en vivo):** texto: «Tu perfil no tiene acceso a datos reservados. Pide a Prevención de Riesgos que complete esta parte.» (prev.faena y jt, sin dato dónde pedirlo). El triage ofrece a «Prevencionista Faena E2E» como «Responsable DIAT/DIEP» y se asigna sin aviso, pero ese usuario no puede abrir los datos; solo jefa.prevencion lo logra y debe teclear «Para qué la necesitas» + «Ver con propósito» en cada carga de la página (la DIAT, las declaraciones, la vista reservada). Resultado: la jefa hizo declaraciones (~42 toques), DIAT (~16-20) e investigación (~100) que debía repartir.
- **Atajo probable:** que todo lo termine la jefa; o dictarle los datos.
- **Requisito:** acceso a datos reservados con propósito (se conserva).
- **Corrección:** que la lista de responsables solo ofrezca a quien tiene acceso nominativo; recordar el propósito mientras dura la sesión (el acceso queda auditado igual); mostrar al asignar quién completa cada etapa.

### F74. El incidente queda atrapado en «Medidas inmediatas» con el expediente completo y no hay botón para avanzar *
- **ID:** F74 (nuevo, en vivo)
- **Tipo:** bloqueo
- **Persona:** JPR, SUP. Vivencia: «Terminé todo y el caso sigue en triage; para que avance tuve que reabrir el preliminar y terminarlo otra vez.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 2 · Adopción 2 → Alto* (la Frecuencia supone que el triage posterior al trabajo del expediente es el caso normal si el preliminar corre contra las 3 h)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 3, grupo C)
- **Dónde:** panel de estado del expediente RE-20 · `incident-workflow-panel.tsx` · variante de M15 (dos máquinas de estado)
- **Evidencia (en vivo):** audit.jefatura: con las 7 etapas completas el estado seguía «En triage» y la bandeja decía «Pasar a medidas inmediatas»; después: «La investigación empieza al guardar el expediente RE-20 de este caso: completa el informe preliminar y guarda.» con todo completo. Solo se destraba con «Reabrir para corregir» (jt) y «Terminar el informe preliminar» de nuevo.
- **Atajo probable:** reabrir y volver a terminar el preliminar, o pedirle al admin.
- **Requisito:** ninguno.
- **Corrección:** avanzar el estado al hacer el triage cuando el expediente ya está guardado, o mostrar «Avanzar» sin condición.

### F75. Cerrar el incidente exige «otra persona» y un dato (sexo) que el teléfono no pidió: solo Admin pudo cerrarlo *
- **ID:** F75 (nuevo, en vivo)
- **Tipo:** bloqueo
- **Persona:** JPR. Vivencia: «Lo investigué todo y no puedo cerrarlo: me dice que lo firme otra persona y que falta el sexo de alguien.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 2 · Adopción 2 → Alto* (suma 8; Frecuencia 2 es la de JPR en RE-20)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 3, grupo C)
- **Dónde:** cierre del incidente · `lib/services/prevention-incidents.ts` (segregación y registro art. 73 DS 44)
- **Evidencia (en vivo):** «Quien completó la investigación no puede cerrar el incidente: debe firmarlo otra persona.» (audit.jefatura, que solo revisó la calidad, quedó bloqueada; solo admin pudo cerrar: paso con rol ajeno) y «No se puede cerrar: una persona del incidente no tiene sexo registrado (registro art. 73 DS 44)…», dato que en el reporte del teléfono es «Sexo: Sin registrar» (opcional) y solo aparece como bloqueo al final.
- **Atajo probable:** pedirle al admin que cierre; cargar cualquier sexo para pasar.
- **Requisito:** separación entre quien investiga y quien cierra; registro del sexo (art. 73 DS 44). Se conservan.
- **Corrección:** pedir el sexo al reportar (con «No sé»), y decir en el cierre quién puede firmar.

### F76. La CAPA del incidente nace sin responsable y sin aviso: «La clasificación exige al menos una acción CAPA» aparece solo al tocar Avanzar *
- **ID:** F76 (nuevo, en vivo)
- **Tipo:** retrabajo, bloqueo
- **Persona:** JPR, SUP. Vivencia: «Avanzo el caso y recién ahí me dice que falta una CAPA, y al crearla me vuelve a pedir lo mismo que ya escribí en la investigación.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 2 · Adopción 2 → Alto*
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 3, grupo C)
- **Dónde:** expediente RE-20, «Avanzar» y «Crear CAPA» · relacionado con A8, F30 y C5 (fuera de alcance)
- **Evidencia (en vivo):** «La clasificación exige al menos una acción CAPA.» solo al tocar Avanzar (el botón no avisa); «Crear CAPA» vuelve a pedir Hallazgo/Acción aunque la investigación ya tenía su medida; nace «Sin asignar / Requiere asignación»; asignada a jt abre `/forbidden` y no sale en su `/pendientes` (A8); jefa.prevencion verifica pero no ve «Cerrar CAPA» (F30).
- **Atajo probable:** crear una CAPA «de relleno» para poder avanzar.
- **Requisito:** todo hallazgo alto exige CAPA (ver C5).
- **Corrección:** precargar la CAPA con la medida de la investigación y el responsable; avisar la exigencia antes de Avanzar.

### F81. Sin tipos de permiso, el jefe de terreno no ve cómo pedir uno y la pantalla no explica por qué *
- **ID:** F81 (nuevo, en vivo)
- **Tipo:** bloqueo, visibilidad
- **Persona:** SUP (jt). Vivencia: «Entro a Permisos y no hay ningún botón; no sé si no tengo acceso o si falta algo.»
- **Ejes:** Bloqueo 3 · Frecuencia 1 · Alcance 1 · Adopción 2* → Alto* (suma 7; ocurre solo si los tipos no están cargados; E7)
- **Choque con el perfil:** poco tiempo para trámites [validar].
- **Origen:** exploración (flujo 6, grupo D)
- **Dónde:** `/prevencion/permisos` con 0 tipos
- **Evidencia (en vivo):** solo «Accesorios de izaje» y «Todos 0»; no hay «Nuevo permiso» ni explicación; solo admin ve «Cargar tipos de Chome» (admin cargó 5 por la UI para seguir el flujo: paso con rol ajeno). En producción esto no ocurre si los tipos están cargados [verificar en producción].
- **Atajo probable:** pedírselo al admin o empezar el trabajo sin permiso.
- **Requisito:** ninguno.
- **Corrección:** estado vacío «No hay tipos de permiso: pídele a Administración que los cargue» y avisar a Admin; cargar los tipos de Chome en el despliegue.

### F82. Cada paso del permiso (enviar, aprobar, habilitar, detener, extender, cerrar) exige un «Motivo» de 10 o más caracteres, también los pasos positivos *
- **ID:** F82 (nuevo, en vivo)
- **Tipo:** esfuerzo
- **Persona:** SUP, PRF. Vivencia: «Para aprobar o habilitar me pide escribir diez letras; pongo cualquier cosa.»
- **Ejes:** Bloqueo 1 · Frecuencia 2 · Alcance 2 · Adopción 2* → Alto* (suma 7)
- **Choque con el perfil:** poco tiempo en terreno [validar].
- **Origen:** exploración (flujo 6, grupo D)
- **Dónde:** diálogos de transición del permiso en `/prevencion/permisos/[id]` · `lib/services/prevention-permits.ts`
- **Evidencia (en vivo):** «Enviar a aprobación», «Aprobar», «Habilitar», «Detener», «Extender» y «Cerrar» abren un diálogo con textarea obligatorio («Mínimo 10 caracteres»): 2 clics y 1 motivo cada uno. En el cierre hay dos botones «Cerrar» (confirmar y descartar) en el mismo diálogo.
- **Atajo probable:** escribir «ok ok ok ok ok».
- **Requisito:** la trazabilidad de la decisión: se conserva en rechazar, detener y cerrar con pendientes.
- **Corrección:** motivo obligatorio solo al rechazar, detener o cerrar con pendientes; en el resto, opcional con valor sugerido; un solo «Cerrar» claro.

### F83. El jefe de terreno puede detener el trabajo pero no reanudarlo, aunque el diálogo dice «Se reactiva desde este mismo panel» *
- **ID:** F83 (nuevo, en vivo)
- **Tipo:** bloqueo
- **Persona:** SUP (jt), PRF. Vivencia: «Detuve el trabajo y no hay cómo seguir; tengo que llamar al prevencionista para que lo habilite.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 1 · Adopción 2* → Alto* (suma 7)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 6, grupo D)
- **Dónde:** ficha del permiso PT-2026-0001, tras «Detener trabajo»
- **Evidencia (en vivo):** el diálogo dice «Se reactiva desde este mismo panel»; tras detener, jt ve solo «Cancelar»; reanudar es «Habilitar» de prev.faena o audit.jefatura, y el aviso «Permiso de trabajo suspendido» fue solo al supervisor (jefe.faena), no a Prevención. Misma causa que A14.
- **Atajo probable:** llamar a Prevención por teléfono; no detener.
- **Requisito:** habilitar exige verificar controles y acuses (se conserva).
- **Corrección:** texto del diálogo según el rol («Lo reanuda Prevención») y aviso de suspensión a quienes pueden habilitar, o `activate` al jefe de terreno.

### F84. Un PPA pendiente de verificación se le muestra a quien no puede verificarlo, y quien sí puede no se entera *
- **ID:** F84 (nuevo, en vivo)
- **Tipo:** visibilidad, bloqueo
- **Persona:** PRF, JPR. Vivencia: «Me sale Verificar corrección pero yo declaré los controles; y la jefa que sí puede no tiene nada en sus pendientes.»
- **Ejes:** Bloqueo 2 · Frecuencia 2* · Alcance 1 · Adopción 2* → Alto* (suma 7)
- **Choque con el perfil:** ninguno aplicado.
- **Origen:** exploración (flujo 5, grupo D)
- **Dónde:** `/pendientes` y `/prevencion/ppa/[id]`
- **Evidencia (en vivo):** prev.faena ve en `/pendientes` «Verificar corrección», pero declaró los controles ella misma y el detalle no muestra el formulario ni dice quién debe verificar. jefa.prevencion y audit.jefatura (quienes pueden) no lo ven en pendientes ni reciben aviso: el aviso inicial «PPA detenido» sí les llegó, pero no «Pendiente de verificación» ni «Autorizado» (0 notificaciones). El trabajador lo ve recargando su URL (F25).
- **Atajo probable:** avisar por teléfono a la jefa.
- **Requisito:** verificación por persona distinta de quien declaró (se conserva).
- **Corrección:** mostrar «Verificar corrección» solo a quien puede y avisarle; decir en el detalle quién debe verificar.

## Medio
Una línea por hallazgo: ID, tipo, personas y vivencia, ejes, dónde, evidencia y corrección. Requisito: ninguno salvo que se diga. El vivo confirmó o matizó los que probó; los nuevos del vivo (F60 en adelante) van al final.
- **A11. Algunos porcentajes siguen sin decir qué universo midieron (ranking por faena)** (previo; comprensión). GER, JPR: «Veo faenas en 0 % y no sé si es incumplimiento o que no tienen programa.» Ejes 0 · 3 · 2 · 1. `app/(app)/dashboard/sections/prevention-section.tsx:112-125`, `pdtp-compliance-card.tsx:118-150`. Mejoró (JPR: el tablero muestra HH, dotación y denominador, `canonical-indicators-dashboard.tsx:146-177`; GER: «X de Y planificado»); persiste que el ranking pinta 0 % a una faena sin plan (`value = percent ?? 0`). Corrección: «Sin plan» en gris cuando `planned = 0` y denominador visible junto a la barra. **En vivo (confirmado):** jefa.prevencion, `/prevencion/pdtp`: «Avance anual por faena» deja a Biodiversa, Cholguán, FaenaRestringida, Sin CPHS, Oficina Central y Teno sin barra ni rótulo «Sin plan»; Faena E2E con barra al 100 %, mientras el Inicio dice 13 % «avance real» del mismo programa (1 de 8): dos cifras distintas sin explicación.
- **A13. Fricción residual del PPA al identificarse: con el enlace de la faena igual hay que escribir el RUT y tocar «Verificar» (Enter no verifica) y el error culpa al formato** (previo; esfuerzo). TRB: «Escribo mi RUT, le doy ir en el teclado y me sale un error rojo.» Ejes 1 · 3 · 1 · 1. `app/(public)/ppa/ppa-form-steps.tsx:82-103`, `ppa-form.tsx:90-96,159`, `app/(public)/ppa/actions.ts:194-196`, `lib/rut.ts:23-27,44-53`. Cada edición del RUT borra la verificación; `findWorkerByRutAction` devuelve siempre «RUT inválido. Debe tener formato 12345678-9 o similar.» aunque `cleanRut` acepta cualquier escritura. Lo de la ronda 3 (identificar por RUT, perder la respuesta «cambio») está corregido. Corrección: verificar sola al completar un RUT válido o capturar Enter, y usar `describeRutProblem` («Revisa el último dígito»). Requisito: identidad por RUT contra el catálogo (PPA-001/002). **En vivo (confirmado):** TRB, `/ppa`: Enter en el RUT no verifica (hay que tocar «Verificar»); `11111111-2` (dígito malo), `abc` y `11111111` dan el mismo «RUT inválido. Debe tener formato 12345678-9 o similar.»; `111111111` y `11.111.111-1` sí se aceptan. Con RUT desconocido: «No pudimos identificarte automáticamente. Revisa el RUT o continúa ingresando tus datos manualmente.» (buen mensaje). El error anterior queda en pantalla junto a «Trabajador verificado.».
- **M17. «Derivar a CAPA» ya abre y funciona, pero el botón queda apagado sin decir por qué y el responsable no trae sugerencia** (previo; comprensión). PRF, JPR: «Escribí la acción y el botón no responde hasta que veo que me falta el responsable.» / «Cada hallazgo alto me pide escribir y elegir de una lista larga antes de poder cerrar la inspección.» Ejes 0 · 2 · 1 · 1. `finding-dialogs.tsx:73-90,102-142`, `review-dialog.tsx:97-128`. El botón tiene `disabled={!responsibleUserId}` y el motivo está solo en el hint; JPR dice «lista plana sin búsqueda» pero el `Select` compartido abre buscador desde 8 opciones (`components/ui/select.tsx:174-185`, verificado). Corrección: preseleccionar al responsable de la faena o mostrar «Elige un responsable» junto al botón, y sugerir la acción desde el hallazgo. Requisito: todo hallazgo alto o crítico exige CAPA antes de cerrar (ver C5, fuera de alcance). **En vivo (cambio):** jefa.prevencion, diálogo «Derivar hallazgo a CAPA»: deriva y funciona; «Derivar con responsable» queda deshabilitado aun con la acción escrita y el único motivo es el hint «Debe quedar una persona a cargo antes de derivar.»; «Acción correctiva» vacía («Mínimo 10 caracteres.»), responsable sin sugerencia. El selector sí trae buscador (12 opciones): «lista plana sin búsqueda» refutado. Plazo sugerido por gravedad («Alta · 7 días · 20-12-2026») correcto. 5 toques, 1 campo.
- **M4. OT y nota de pedido tienen vocabularios distintos y con jerga: «Por recibir», «Por conformidad», «Aceptada», «En gestión»; la OT sigue «En taller» mientras su nota está «En compra»** (previo; comprensión). MEC, JMA: «La OT dice En taller, la nota dice En gestión y Compras dice otra cosa: no sé si el equipo está parado por el repuesto o por el mecánico.» Ejes 0 · 2 · 2 · 1. `lib/mantencion/work-order-states.ts:31-40`, `parts-note-status.ts:~17-45`, `ot-table.tsx:38-40,91`, `work-queue-sources.ts:268`. Corrección: «Esperando repuestos · en compra hace 6 días» en la lista de OT del jefe (igual que la fila del mecánico) y etiquetas desde el mecánico («Esperando a la faena que reciba el equipo», «Jefatura la revisa»). **En vivo (confirmado):** lista de OT del jefe y app: la OT dice «En taller · Desde hoy» sin señal de «esperando repuestos» mientras la nota estaba en compra; estados NP «En compra» / «Aceptada» / «En gestión» / «Cerrada» (la NP quedó «Cerrada» con una línea rechazada: «Lo aprobado ya llegó a la faena»).
- **M9. La búsqueda de repuestos del teléfono no usa el equipo de la OT: baja todo el catálogo y muestra 6 resultados por texto** (previo; esfuerzo). MEC: «Escribo "filtro" y me salen filtros de todo tipo; con guantes me cuesta afinar y termino escribiendo a mano.» Ejes 1 · 2 · 1 · 1. `lib/mantencion/client/spare-part-search.ts:7-12,~84-99`, `catalog-parts.ts:54-62`, `spare-parts-catalog.ts:545-657`. La web sí filtra con `onlyVehicleMatches`. Corrección: llevar al catálogo del teléfono los compatibles por equipo y mostrar primero «Para este equipo» y los pedidos anteriores. **En vivo (no probado):** el catálogo del ambiente tiene 1 repuesto (QA_Filtro…); «filtro» devolvió ese único resultado: no hay cómo medir la compatibilidad por equipo.
- **M14. La marca de «al día» solo está al pie del inicio; «Mis notas» y las OT no dicen de cuándo es lo que muestran** (previo; campo). MEC: «Veo "En compra" y no sé si es de hoy o de hace tres días sin señal.» Ejes 0 · 2 · 1 · 1. `home-screen.tsx:~243-257`, `my-notes-sheet.tsx`, `use-mant-runtime.ts:96-113`. Corrección: «Actualizado hoy 08:40» en la cabecera de «Mis notas» y de la hoja de la OT; en ámbar pasadas 24 h sin señal. **En vivo (confirmado):** app, inicio y «Mis notas»: solo «Equipos al 13-12-2026 16:01 · Actualizar» al pie del inicio; la hoja «Mis notas» no dice de cuándo es.
- **F6. El ingreso a taller pide la entrega estimada sin valor sugerido y con selectores nativos de fecha y hora** (nuevo; esfuerzo). MEC: «Antes de poder anotar que el equipo entró, me piden adivinar cuándo lo entrego.» Ejes 1 · 2 · 1 · 1. `components/mantencion/app/ot-entry-form.tsx:~60-139`. La estimada empieza vacía (`if (!estimate) next.estimate = "Indica la entrega estimada."`). Requisito: alimenta el aviso «vencida» de la OT. Corrección: precargar con una regla simple (+3 días) con botones «Hoy / +3 / +7» y plegar encargado y operador bajo «Más datos». [verificar en vivo] **En vivo (confirmado):** app, Ingreso a taller: «Entrega estimada» (input date nativo) arranca vacía y es obligatoria («Indica la entrega estimada.»); obligatorios: tipo de taller (Interno/Externo), odómetro y entrega; el operador es un select nativo con 27 trabajadores. Errores inline y visibles (bien). 6 toques + 2 teclados, 3 pantallas.
- **F7. «Pedir repuestos» queda escondido en «Más acciones» mientras el equipo espera repuestos** (nuevo; visibilidad). MEC: «Mi equipo está detenido esperando un repuesto y el botón para pedirlo está al fondo, entre otros botones del mismo peso.» Ejes 0 · 2 · 1 · 1. `ot-sheet.tsx:~233-246,~360-370`, `ot-parts-section.tsx:43-70`. Corrección: en las etapas «En taller» y «Registrar trabajo», «Pedir repuestos» como segundo botón visible bajo el principal. [verificar en vivo] **En vivo (confirmado):** app, OT «En taller»: botón principal fijo «Registrar correctiva»; «Registrar salida de taller» y «Pedir repuestos» van bajo «Más acciones», del mismo peso que «Cambiar entrega estimada». En la etapa «Asignada» «Pedir repuestos» sí está visible. Además el aviso «Ingreso registrado…» tapa los botones de la hoja unos segundos.
- **F8. Un registro que el servidor rechaza al sincronizar (lectura menor, fecha futura) queda solo en el teléfono: el jefe ve la OT «En taller» y no sabe por qué no avanza** (nuevo; visibilidad). JMA: «Pasan los días, la OT sigue En taller y no hay registro: no sé si el mecánico no trabajó o si su envío se cayó.» Ejes 1 · 3 · 1 · 1. `records-create-validate.ts:37-47,57-58`, `lib/mantencion/readings.ts:101`. No hay tabla ni vista de envíos rechazados. Corrección: guardar los rechazos con equipo, OT, motivo y fecha y mostrarlos en la ficha de la OT. [verificar en vivo] **En vivo (no probado):** el intento con lectura menor desde mecánico2 no completó por falla del script.
- **F9. El diálogo de asignar promete «Le avisamos por la app» pero no dice si ese mecánico tiene la app conectada ni cuándo sincronizó** (nuevo; campo; relacionado con M14 y F2). JMA: «La asigné y el mecánico dice que no le aparece; no sé si no tiene la app, si no sincronizó o si no le llegó el correo.» Ejes 1 · 3 · 1 · 1. `assign-dialog.tsx:13-18`, `mechanic-picker.tsx:19-30`, `app/(app)/mantencion/dispositivos/page.tsx`. Corrección: «Sin app conectada» o «Última conexión: hace 3 días» con `lastUsedAt` y cambiar el texto a «Le llega un correo y la verá al abrir la app». [verificar en vivo] **En vivo (confirmado):** jefe, diálogo Asignar: «El equipo está en Biodiversa: primero va su gente. También puedes elegir a alguien de otra faena. Le avisamos por la app.» Lista agrupada por faena con «N OT abiertas» (bien), pero sin estado de conexión ni última sincronización. El selector de «Nueva orden» muestra a todos (admin, comprador, mecánico de Cholguán) sin agrupar por faena.
- **F10. El jefe global recibe correo y campana por cada salida de taller de todas las faenas aunque la cola se la deje al administrador de contrato** (nuevo; comprensión). JMA: «Me llegan correos de todas las faenas y después en Pendientes no está; ya no sé cuáles son mías.» Ejes 0 · 3 · 1 · 1. `work-orders/notifications.ts:139-168`, `notification-targeting.ts:89-130`, `lib/mantencion/queue-owners.ts:1-30`. Corrección: reusar `queue-owners` en `recipients()` para finished, received y created (avisar al dueño de la faena y escalar al jefe si no hay nadie). Contrapeso de F2: el aviso al teléfono debe usar la misma regla. **En vivo (confirmado):** la salida de taller de KA-140 notificó a jefe.mant y a admin.contrato; solo admin.contrato tiene el pendiente «Recibir KA-140 del taller»; jefe.mant tiene correo y campana pero ningún pendiente (aunque sí puede «Recibir equipo» desde la OT). Igual con el aviso de cierre.
- **F15. La urgencia de la nota se aplana al pasar a Compras: «equipo detenido» y «urgente» se funden en «Crítica» y la fecha requerida es inventada** (nuevo; comprensión; parte de A7). APR: «Todo viene como alta. No sé qué es lo que tiene un camión detenido y qué es de rutina, ni cuándo se necesita de verdad.» Ejes 0 · 3 · 2 · 1. `parts-notes/prefill.ts:93`, `send-to-purchase.ts:77-80,177`. Corrección: equipo detenido a Crítica, urgente a Alta y el resto a Media, con el motivo en la fila de `/compras` y la fecha requerida vacía si nadie la declaró. **En vivo (confirmado):** REP-2026-0001: `urgency=critical`, `required_date` = 13-12-2026 (hoy; nadie la declaró), solicitante = aprobador.np, `delivery_mode=directo_faena`. La fila de `/compras`: «Solicita: Aprobador de Notas E2E», «Crítica».
- **F17. De la nota a la OC emitida hay tres pantallas y dos acciones de Secretaría, y proveedor y precio se completan ítem por ítem** (nuevo; esfuerzo). APR: «Para cada repuesto tengo que poner proveedor y precio, y recién ahí emitir. Son varias pantallas por una nota.» Ejes 0 · 3 · 1 · 1. `compras/pending-purchase-list.tsx:218`, `compras/actions/create-order.ts:94`, `compras/[id]/oc-actions.tsx:239-259`, `send-to-purchase.ts:30-36`. Requisito: revisar el borrador antes de emitir es decisión de producto (2026-10-06). Corrección: precargar el proveedor sugerido de la nota y, con un solo proveedor, «Crear y emitir». Línea base de pantallas (3). **En vivo (cambio):** secretaria: `/compras` → Generar OC → OC borrador → Emitir = 3 pantallas. Con el proveedor por defecto el ítem lo hereda y el precio sugerido del catálogo viene precargado (mejora). Bloqueo nuevo: ver F59. Sin catálogo: 4 toques hasta el borrador y Emitir bloqueado; con el rodeo: 6 toques (+2 para catalogar), ~35 s de script.
- **F25. Tras un PPA detenido nadie le dice cómo enterarse de que el supervisor autorizó** (nuevo; visibilidad). TRB: «Me dijo que parara. ¿Y ahora cómo sé cuándo puedo empezar? Lo llamo por radio.» Ejes 1 · 1 · 1 · 2. `app/(public)/ppa/result/[token]/page.tsx:76-111`, `lib/ppa/badges.ts:119-141`. El único botón es «Realizar otro PPA». Corrección: «Guarda esta página: cuando el supervisor autorice, aquí dirá que puedes empezar», con «Actualizar» y «Copiar enlace». **En vivo (confirmado):** TRB, `/ppa/result/<token>` detenido: «Detenga el trabajo… Comuníquese con su supervisor… Estado: Trabajo detenido» y un solo botón «Realizar otro PPA»; no dice «guarda esta página» ni «actualiza». Tras la autorización, al recargar la URL dice «El supervisor autorizó el inicio» (funciona, pero el trabajador no sabe que debe volver). Nadie le avisa.
- **F26. El trabajador no encuentra el reporte de incidentes: ninguna pantalla pública lo enlaza** (nuevo; visibilidad; primer uso). TRB: «Vi algo peligroso, pero no sé dónde se avisa; se lo cuento al jefe.» Ejes 1 · 1 · 1 · 2. `app/(public)/reportar-incidente/page.tsx:22-26`, `ppa/result/[token]/page.tsx`, `lib/security/public-paths.ts:25`. Corrección: «¿Viste algo inseguro? Repórtalo aquí» en el resultado del PPA y en el QR de la faena, con la faena elegida. **En vivo (confirmado):** sin sesión, teléfono: `/`→`/login`, `/login` (solo «¿La olvidaste?») y `/ppa` (0 enlaces): ninguna lleva a `/reportar-incidente`. La página existe y funciona sin cuenta (200): «Reporte recibido… RPT-2026-0001»; 8 toques. La jefa lo ve en «Reportes del canal del trabajador» de la bandeja de incidentes, no en `/pendientes`.
- **F33. Una plantilla oficial que la jefa incorporó no puede aprobarla sola: la paridad la declara otra persona** (nuevo; bloqueo). JPR: «Subí la plantilla y me falta que otra persona firme que coincide con el papel; no sé quién ni cuándo.» Ejes 1 · 1 · 1 · 1. `lib/services/prevention-inspections/templates.ts:540-543,667-685`, `modules/prevention/manifest.ts:1221,1242`. Requisito: el cotejo contra el papel lo hace una persona distinta de quien transcribe. Corrección: en la plantilla en borrador «Espera paridad de X» y avisar a quien puede hacerlo. **En vivo (no probado):** el borrador pendiente era «Sin origen en catálogo» (no oficial): jefa.prevencion lo aprobó sola con «Aprobar» + motivo obligatorio («Plantilla aprobada.»), 2 clics + 1 campo. No se ejerció la paridad de una plantilla oficial incorporada.
- **F34. Cada etapa Karin es solo una fecha: no se guarda quién, qué medidas, ni el informe a la DT** (nuevo; comprensión; parte de C1). GER: «Veo fechas, no sé qué se hizo ni puedo mostrar el informe al auditor.» Ejes 1 · 1 · 1 · 2. `casos-reservados/_components/case-steps.tsx:60-95`, `[id]/page.tsx:106-111`, `lib/prevention/karin.ts:56-62`. Requisito: constancia escrita de medidas, informe a la DT y cierre. Corrección: nota breve obligatoria de medidas adoptadas y adjunto o n.º de ingreso en el informe DT, mostrados sin exponer el relato. **En vivo (confirmado):** admin, caso reservado RES-2026-PCFD1DRX: cada etapa es un diálogo con solo «Fecha*» (hoy por defecto); sin nota de medidas, sin adjunto ni n.º de ingreso del informe a la DT. Caso cerrado en 8 clics (4 etapas × 2) sin nada escrito; la denunciante (legal.rrhh) solo ve la etapa «Cerrada» y nadie le explica qué se hizo.
- **F36. La conformidad de la OT puede rechazarse al final por faltantes de cierre que quien la da no puede resolver** (nuevo; esfuerzo). GER: «Pongo la conformidad y me dice que falta algo que no es mío.» Ejes 1 · 1 · 1 · 1. `work-orders/transitions/recepcion.ts:73-90`, `receipt-dialog.tsx:70-85`, `ot-sections.tsx:181`. Requisito: no cerrar la OT sin su evidencia mínima (Trinorma). Corrección: mostrar los faltantes dentro del diálogo, deshabilitar «Dar conformidad» y decir a quién le toca cada uno. **En vivo (no probado):** la conformidad cerró la OT-BIO-0001 a la primera (3 toques desde Mis pendientes: «Dar conformidad», confirmar); la OT estaba completa, así que el diálogo no listó faltantes.
- **F38. Mis pendientes del jefe de terreno mezcla todo lo de la faena y no abre filtrado en «Mías»; la insignia cuenta el total** (nuevo; esfuerzo; primer uso). SUP: «La insignia dice 20 pendientes y no sé cuáles son mías ni cuáles son de otro.» Ejes 1 · 1 · 2 · 1. `operational-work-queue.ts:1205-1215,1596`, `app/(app)/layout.tsx:197`. Corrección: contar en la insignia y abrir por defecto «Mías» para roles de terreno, con las no asignadas como segunda sección. [verificar en vivo] **En vivo (confirmado):** jt, `/pendientes`: «10 acciones dentro de tus permisos y faenas» y la insignia «Mis pendientes 10». Mezcla 3 tareas de MIPER («Vencida»), recepciones de OC ajenas (OC-2026-0094/0193/0451/0452 y la OC-2026-0002 del pedido de scoped) e inspecciones planificadas de fixture. Filtros: Todas/Críticas/Vencidas/Hoy/Bloqueadas, «Todas las faenas», «Ordenar por vencimiento» y «Más filtros»; no hay «Mías» ni «Asignadas a mí». En jefatura crece: jefa.prevencion y audit.jefatura 157–160 acciones («99+» en el menú) y el único permiso por aprobar no aparece (A14).
- **F39. El formulario de permiso preselecciona como supervisor a la primera persona de la lista y deshabilita el botón sin decir qué falta** (nuevo; esfuerzo). SUP: «No sé quién quedó de supervisor y el botón no se activa sin decirme qué falta.» Ejes 1 · 2 · 1 · 1. `permisos/permit-dialogs.tsx:185,234,285,307-322,466`, `prevention-permits.ts:359-361`. Requisito: el supervisor debe poder verificar en esa faena. Corrección: preseleccionar al solicitante si puede verificar (o dejar vacío) y mostrar junto al botón «Falta: peligro de la MIPER vigente». [verificar en vivo] **En vivo (confirmado):** jt, «Nuevo permiso»: supervisor preseleccionado «Admin E2E» (primero de la lista, que además incluye a Comprador y Contrato). «Crear permiso» deshabilitado sin `title` ni `aria-describedby`: hay que adivinar que falta el peligro de la MIPER (se habilita al marcarlo). 7 clics + 2 campos.
- **F40. El preliminar de 3 horas en el teléfono: 8 bloques plegables, 14 datos y fotografía** (nuevo; campo). SUP: «Con guantes y sol me demoro mucho en llenar tanto campo.» Ejes 1 · 1 · 1 · 1. `re20/stages/preliminar.tsx:129-241`, `re20-offline/offline-shell.tsx:221`. Existe shell offline (bien); tamaño táctil y tiempos no se miden en código. Corrección: medir en vivo; guardado por bloque y «Terminar» que marque lo que falta sin abrir todos los bloques. [verificar en vivo] **En vivo (confirmado):** jt, teléfono 375×812, etapa 1 del flujo 3: 13 datos obligatorios + 1 que aparece al marcar una acción («Responsable» de primeros auxilios). 9 bloques plegables cerrados: 14 toques solo para abrirlos; 30 toques, ~11 s de script (código: 22–24). Cabeceras de bloque 65 px; casillas de acciones 20×20 con fila de 44 px; todos los campos 44 px. «Terminar el informe preliminar» queda deshabilitado hasta completar y el aviso «Falta:» nombra un dato por vez («parte del cuerpo… y 7 más»). Sin señal: «Guardado en este equipo. Para enviarlo, abre el caso con conexión y guarda.» + banner «Sin conexión · tus cambios se guardan en este equipo». Recargar sin señal dio `ERR_INTERNET_DISCONNECTED` aun con `re20-sw.js` activo, pero la caché `chome-re20-shell-v1` sí tiene `/prevencion/incidentes/re20-offline`: puede ser artefacto de `setOffline` (E-C-2), no concluyente.
- **F44. La fecha requerida es obligatoria y parte vacía; si falta algo el envío muestra solo el primer problema en un aviso que desaparece** (nuevo; retrabajo). SOL: «Toco enviar y me sale un cartel que se va; no sé qué más me falta.» Ejes 1 · 3 · 1 · 1. `request-form.tsx:520-531,466-481`, `use-request-form.ts:312-316`, `request-form.helpers.ts:231-236`. El panel «Pendientes» queda debajo del formulario en teléfono. Corrección: precargar una fecha sugerida según la urgencia (hoy + 7 días hábiles, editable) y, al fallar, llevar el foco al primer campo con error marcando todos a la vez. [verificar en vivo] **En vivo (cambio):** scoped, `/solicitudes/nueva`: la fecha parte vacía («Seleccionar fecha»). Al enviar sin ella: aviso arriba a la derecha «Indica la fecha requerida.» (solo el primer error) de ~8,5 s, ningún campo queda `aria-invalid` y el foco no se desplaza. Diferencia con el código: el panel «Pendientes» del Resumen (derecha en escritorio) sí lista los dos faltantes a la vez («Indica la fecha requerida.» e «Ítem 1: selecciona o describe un producto.»); en teléfono ese panel queda debajo.
- **F45. El pendiente de recepción se llama «Recibir OC-0065 en faena»: el solicitante reconoce el producto y su SOL, no el código de la orden** (nuevo; comprensión). SOL: «Me dice recibir OC-0065 de un proveedor, pero yo pedí cascos y guantes: ¿es esto?» Ejes 0 · 3 · 1 · 1. `operational-work-queue.ts:848-856,868-870,417-433`, `dashboard-today.ts`. Corrección: «Recibir casco blanco y 2 ítems más en faena» con el código de la OC en un segundo renglón. **En vivo (confirmado):** scoped, `/dashboard` y `/pendientes`: «Recibir OC-2026-0094 en faena», «Recibir OC-2026-0002 en faena» (subtítulo «OC-2026-0002 · Proveedor E2E»); nunca dice qué productos.
- **F48. «Convocar sesión» dice que convoca a los integrantes pero no avisa a nadie; la tabla se «envía» por fuera y se marca a mano** (nuevo; visibilidad). CPH: «Toqué Convocar y creí que ya les había llegado a todos. Después me avisan que nadie sabía de la reunión.» Ejes 1 · 1 · 1 · 2 (CPH puso Frecuencia 2; corregida a 1). `committee-schedule-dialog.tsx:67`, `committee-maturity-dialogs.tsx:23-33,398`, `lib/services/prevention-cphs.ts:669-690`, `db/schema/prevention/cphs.ts:150-153`. Los integrantes del padrón son `workers` sin enlace a un usuario. Corrección: cambiar el texto a «Deja registrada la sesión. Avisa a los integrantes por tu medio y marca la tabla como enviada», o enviar el aviso real a quienes tengan usuario y listar «sin cuenta, avisar por fuera»; la sesión convocada en Mis pendientes el día de la sesión. **En vivo (confirmado):** audit.cphs, «Citar reunión» / «Convocar sesión»: «Convoca a todos los integrantes activos. La asistencia se marca al cerrar el acta.»; tras convocar, 0 notificaciones y `agenda_sent_at` vacío; la tabla se «envía» por fuera con «Marcar tabla enviada». 3 toques.
- **F50. Registrar una reunión ya realizada son dos diálogos largos (Convocar y luego Cerrar acta) con la asistencia marcada uno por uno** (nuevo; esfuerzo). CPH: «Si la reunión fue ayer, igual tengo que convocarla primero y luego cerrarla. Marco a uno por uno quién vino, y por cada acuerdo me piden tres cosas más.» Ejes 1 · 1 · 1 · 2 (Frecuencia corregida a 1). `committee-schedule-dialog.tsx:60-97`, `committee-detail.tsx:541-742`, `lib/services/prevention-cphs.ts:1089-1102`. Requisito: arts. 36 y 39 DS 44 (acta, asistencia, quórum). Corrección: «Registrar sesión realizada» que combine convocar y cerrar, «Marcar a todos presentes» y plazo del acuerdo con un valor sugerido de 30 días. **En vivo (confirmado):** audit.cphs: registrar una sesión = «Convocar sesión» (3 toques) + «Cerrar acta» (11 toques): 14 toques, ~12 s de script (código: 26); 2 pantallas. Asistencia: 4 casillas una por una (24 px de alto), sin «marcar a todos». Por acuerdo: Descripción, Acción, Responsable, Prioridad y Plazo* (obligatorio, sin sugerencia). Quórum calculado en vivo («2 de 1 requeridos · Alcanzado»).
- **F51. El texto del acta, lo más largo de escribir, se pierde si se cierra el diálogo por un toque fuera o la tecla Esc** (nuevo; retrabajo). CPH: «Escribí el acta completa, toqué sin querer afuera y se borró. Marcó a todos presentes pero el texto no está.» Ejes 1 · 1 · 1 · 2 (Frecuencia corregida a 1). `committee-detail.tsx:546-552,657-659`, `components/ui/dialog.tsx:86-88`. El `Textarea name="minutes"` no está en el estado del padre y el diálogo no confirma cambios sin guardar. Corrección: estado controlado y confirmación antes de cerrar con cambios sin guardar. [verificar en vivo] **En vivo (confirmado):** audit.cphs, «Cerrar acta»: escribí el acta y apreté Esc: el diálogo se cerró sin confirmar y al reabrirlo `minutes = ""`; igual con clic fuera (2 de 2 veces).
- **F52. Al abrir el expediente RE-20 el integrante cae en el primer paso pendiente y nada lo lleva a la etapa 7 «Seguimiento y eficacia»** (nuevo; visibilidad; primer uso). CPH: «Abrí el accidente y me apareció el informe preliminar. No sé cuál de las siete etapas es la mía.» Ejes 1 · 1 · 1 · 2. `re20-workspace-shell.tsx:42`, `incidentes/[id]/page.tsx:271`, `re20/stages.ts:62`, `cphs/[committeeId]/committee-functions.tsx:45`. Corrección: para el rol `cphs` abrir en la etapa 7 con el rótulo «Tu parte: reunión post accidente y seguimiento» y enlazar a la lista de accidentes con la reunión pendiente. [verificar en vivo] **En vivo (cambio):** audit.cphs: con la etapa 2 pendiente abrió en «Siguiente paso: 2. Declaraciones» (no en la suya); cuando las etapas 1 a 6 estaban hechas abrió en «7. Seguimiento y eficacia / Quién: Comité Paritario» por simple coincidencia (es la primera pendiente). El rótulo «Quién: Comité Paritario» existe, pero antes de eso nada lo lleva ni se lo dice.
- **F53. La reunión post accidente y el seguimiento «en la reunión del Comité» se registran en el expediente, aparte del acta de la sesión** (nuevo; retrabajo). CPH: «Lo hablamos en la reunión del comité y lo anoté en el acta; después me piden entrar a otra pantalla y escribirlo otra vez para el accidente.» Ejes 1 · 1 · 1 · 2. `re20/stages/seguimiento.tsx:91-93`, `seguimiento/meeting-block.tsx:44-79`, `committee-detail.tsx:665-699`. Requisito: RE-20 pide el seguimiento de las medidas y el DS 44 el acta. Corrección: desde «Cerrar acta» de una sesión extraordinaria con `triggerRef` de incidente (`incidentIdFromTriggerRef`), «Registrar también como reunión post accidente», precargando fecha y texto. **En vivo (confirmado):** audit.cphs escribió el acta de CPHS-2026-0001 y, aparte, «Registrar la reunión realizada» en la etapa 7 del expediente (fecha de reintegro + 3 textos): dos registros sin vínculo; el segundo cuesta 11 toques.
- **F54. El seguimiento de una medida pide hasta 7 datos obligatorios y tres estados técnicos (Implementada, Verificada, Eficaz); quien verifica no viene preseleccionado** (nuevo; comprensión; incluye la parte de C2 vista por el CPHS, control fuera de alcance). CPH: «No sé si lo mío es Implementada, Verificada o Eficaz. Y para marcar una cosa me piden como siete datos.» / «¿Tengo que buscarme a mí mismo para decir que yo lo verifiqué?» Ejes 1 · 1 · 1 · 2. `seguimiento/followup-sheet.tsx:30-34,112-148`, `seguimiento/model.ts:118-125`, `prevention-incidents.ts:3273-3300`. Requisito: RE-20-08, estado triple y verificador distinto del responsable. Corrección: precargar «Quién verificó» con la sesión (sin cambiar la regla del distinto responsable), ejemplos cortos por estado y el bloqueo del verificador al elegirlo, no al guardar. **En vivo (confirmado):** audit.cphs, «Registrar seguimiento», al elegir «Eficaz»: Qué se constató*, Fecha en que se implementó*, Quién verificó (arranca «Sin asignar», sin la sesión), Fecha de verificación, Riesgo residual (Sin indicar/Bajo/Medio/Alto) y fecha del seguimiento; los tres estados traen una línea de ayuda. 8 toques, 7 datos.
- **F55. El CPHS comparte un único expediente RE-20 con otros roles: si dos personas guardan a la vez, aparece un diálogo de conflictos por partes** (nuevo; esfuerzo). CPH: «Guardé mi reunión y me salió un cuadro pidiéndome elegir qué conservar de cosas que no son mías.» Ejes 1 · 1 · 1 · 1. `re20-workspace-shell.tsx:90-103`, `prevention-incidents.ts:2650-2652,2799-2815`, `use-re20-workspace.ts:381`. Corrección: guardar la etapa 7 con su propia acción (como los seguimientos de medidas) o limitar al rol `cphs` a esa etapa. [verificar en vivo] **En vivo (no probado):** jt y audit.jefatura, mismo expediente en dos pestañas: A guarda y B guarda otro campo: lo de B no persistió (`data` solo tiene el valor de A) y no se vio diálogo de conflictos; no se reprodujo el texto exacto (la repetición chocó con estado ya guardado). No concluyente (podría ser pérdida silenciosa: vale repetirlo).
- **F60. La correctiva del mecánico vuelve a pedir el odómetro que el ingreso a taller ya tenía** (nuevo en vivo; retrabajo). MEC: «Ya puse el kilometraje al ingresar y la correctiva lo pide de nuevo.» Ejes 1 · 3 · 1 · 1. App del mecánico: ingreso con 40.000 → la correctiva empieza vacía en «Odómetro actual» (el pie «Última lectura registrada: 39.900 km» sí ayuda). Corrección: precargar la lectura del ingreso, editable.
- **F61. «Mis notas» queda vacía y la nota «Cerrada» oculta que una línea fue rechazada** (nuevo en vivo; comprensión; relacionado con M13). MEC: «Dice Lo aprobado ya llegó y mi manguera era la que rechazaron.» Ejes 1 · 2 · 1 · 1. App, «Mis notas»: «No tienes pedidos en curso» + «Cerradas, rechazadas y anuladas (1)» detrás de un toque; la NP quedó «Cerrada» con una línea rechazada y el texto «Lo aprobado ya llegó a la faena». Corrección: mostrar la línea rechazada con su motivo en la nota cerrada y no esconderla tras un toque.
- **F62. La correctiva pide foto y litros obligatorios y no tiene modo rápido: 15 toques y 4 pasos con red** (nuevo en vivo; esfuerzo). MEC: «Con guantes, para anotar un cambio de aceite hago quince toques.» Ejes 1 · 3 · 1 · 1. App, paso 4: «Falta al menos una foto.»; «Indica los litros de Motor (mayor que cero).» aparece solo tras marcar Motor. Medido: 15 toques, 5 pantallas, ~8 s de script. Requisito: evidencia mínima del trabajo (se conserva). Corrección: valores frecuentes sugeridos y los litros pedidos junto a la casilla.
- **F66. Detalle de la solicitud: «Puedes editar por separado los ítems que siguen pendientes…» junto a «Esta solicitud está en estado Enviada y no puede modificarse.»** (nuevo en vivo; comprensión). SOL: «Me dice que puedo editar y que no puedo, con tres botones.» Ejes 0 · 2 · 1 · 1. SOL-0001 «Enviada» con los botones «Editar ítem», «Eliminar», «Cancelar solicitud». Corrección: mostrar solo lo que el estado permite.
- **F67. Un ítem fuera de catálogo no entra a la guía de despacho y la OC se crea con $0 sin advertencia** (nuevo en vivo; bloqueo, no se profundizó). SOL, secretaria: «Despaché la guía y el ítem libre quedó Recibido en oficina y sigue faltando despachar.» Ejes 2* · 1 · 1 · 2* → Medio*. OC-2026-0002 con Guante E2E (4) y «PRUEBA AUDITORIA B bolsa de basura industrial» (10, texto libre, «$0»): la guía GDI-000001 salió con «1 línea · 4 en total»; el libre quedó «Recibido en oficina» con «Falta despachar los ítems a faena.» y la tarea «Recibir OC-2026-0002 en faena» abierta. No se probó si «Preparar otro despacho» lo resuelve. Corrección: incluir el ítem libre en la guía o decir por qué no; advertir precio $0.
- **F68. Firma de la entrega de EPP en el teléfono: el botón «Registrar entrega» se apaga sin decir por qué y exige «Guardar firma» como toque extra** (nuevo en vivo; comprensión). PRF: «Cargué todo y el botón no responde.» Ejes 1 · 2 · 1 · 2. Con trabajador y producto cargados sigue deshabilitado hasta dibujar y tocar «Guardar firma» (después del trazo sigue deshabilitado); la firma queda bajo el pliegue y el pie fijo solo dice «1 producto». El comprobante (`/entregas/<id>/print`) no muestra la firma y el aviso «Entrega registrada: 1 producto. EPP sin certificación registrada: Casco EPP E2E.» no enlaza a él. Corrección: «Falta la firma de quien recibe» junto al botón y registrar al guardar la firma.
- **F69. Inspección en el teléfono: el nombre del firmante no se precarga y «Falta el motivo» aparece antes de poder escribirlo** (nuevo en vivo; esfuerzo). PRF: «Toco Malo y ya me reta.» Ejes 1 · 2 · 1 · 2. Dos firmas = dos nombres tipeados («Nombre de quien firma» vacío; la entrega sí precarga al trabajador); al tocar «Malo» sale en rojo «Falta el motivo: escribe al menos 3 caracteres.» de inmediato; diálogo extra de confirmación al «Declarar ejecutada» (+1 toque). Medido: 22 toques para 5 ítems, 4 pantallas, 11 campos. Corrección: precargar el firmante con la sesión y mostrar el error del motivo al salir del campo.
- **F72. Aprobar no da confirmación: «Aprobar» y «Aprobar todos» ejecutan sin aviso ni diálogo y el ítem solo desaparece** (nuevo en vivo; visibilidad). APR/jefatura: «Aprobé y no sé si quedó.» Ejes 0 · 3 · 1 · 1. `/aprobaciones?solicitud=…` queda vacío; el aviso al solicitante sí sale (verificado en la base). Requisito: ver F35 (aprobar con la información a la vista). Corrección: un aviso breve «SOL-0001 aprobada» con deshacer.
- **F77. Tres formularios fallan en silencio o con texto técnico** (nuevo en vivo; comprensión). JPR, CPH: «No hace nada» / «Cadena inválida». Ejes 1 · 2 · 1 · 1. (a) «Guardar triage» sin «Medidas inmediatas» ni «Fundamento» no hace nada visible (validación nativa del navegador, sin texto en la página). (b) En el acta, un acuerdo sin Plazo: «Revisa los campos marcados: Cadena inválida: debe coincidir con el patrón /^\d{4}-\d{2}-\d{2}$/». (c) Declaración: «Falta: aceptación de la cláusula (prueba auditoria testigo uno)» en minúscula y sin decir dónde está la casilla (al fondo de la tarjeta). Corrección: mensajes de negocio junto al campo.
- **F78. Revisión de calidad del RE-20: 13 criterios son 13 toques, sin «Todo cumple»** (nuevo en vivo; esfuerzo). Revisor de calidad (jefatura): «Marco trece veces Cumple.» Ejes 1 · 2* · 1 · 2* → Medio*. Medido: 15 toques (13 + decisión + «Registrar la revisión»), 14 datos, ~7 s de script. Atajo: marcar «Cumple» sin leer. Requisito: cada criterio revisado. Corrección: «Todo cumple» que rellena los vacíos y deja editar las excepciones (como M1).
- **F85. Los avisos del PPA detenido, del permiso por aprobar y de la denuncia Karin llegan a todo el que tenga el permiso, incluido `comprador`, y no a quien debe actuar** (nuevo en vivo; visibilidad; relacionado con F2 y C1). Cualquiera: «Me llegan avisos que no son míos.» Ejes 0 · 3* · 2 · 1*. Un PPA detenido generó 6 filas (incluidos `comprador` y `contrato`) sin dueño; «Nueva denuncia reservada RES-2026-PCFD1DRX» llegó a `comprador@e2e` y no a Legal (más una cuestión de privacidad que de fricción; depende de `/admin/roles`). Corrección: avisar al dueño por faena (`queue-owners`) y no a roles ajenos.
- **F86. Al crear el permiso dice que el AST se precarga con la MIPER, pero la ficha nace con «Sin pasos registrados» y hay que verificar los 6 controles de a uno** (nuevo en vivo; comprensión, esfuerzo). SUP: «Me dijo que venía cargado y está vacío.» Ejes 1 · 2* · 1* · 2*. El diálogo dice «El AST/JSA se precarga con los peligros y controles de la MIPER que vincules»; la ficha nace con «Sin pasos registrados» (escribir el paso a mano: 2 clics + 3 textareas); verificar los 6 controles: 2 clics cada uno, 12 clics, 11 s, sin «verificar todos». Corrección: precargar los pasos o corregir el texto; «Verificar todos».
- **F87. Tras el acuse nadie se entera: ni el trabajador ni quien armó la cuadrilla** (nuevo en vivo; visibilidad; relacionado con F20). TRB, SUP: «Acusé y no sé qué pasa.» Ejes 0 · 2 · 1 · 1. Tras «Acuse registrado. No hace falta hacer nada más.» no se dice qué pasa luego, y nadie recibe aviso de que la cuadrilla completó los acuses (0 notificaciones). Corrección: avisar al solicitante cuando el último integrante acusa.
- **F88. El rastro del PPA muestra formatos internos: fecha «2026-12-20», prioridad «alta» y rutas `storage/capa-evidence/`** (nuevo en vivo; comprensión; relacionado con C6 y F28). PRF, JPR: «Veo rutas y códigos.» Ejes 1 · 2* · 1 · 1*. En la revisión del PPA, la fecha sale «2026-12-20», la prioridad «alta» (minúscula) y la evidencia rechazada enseña la ruta interna. Corrección: `formatDate`, etiquetas en español y nombre del archivo.
- **F89. Los mensajes de estado del PPA se acumulan: «Faltan respuestas obligatorias.» y «Trabajador verificado.» quedan visibles con el paso resuelto y también en el resultado «Puede iniciar el trabajo de forma segura»** (nuevo en vivo; comprensión). TRB: «Dice que faltan respuestas y que puedo empezar.» Ejes 1 · 3 · 1 · 1. Corrección: limpiar el estado al resolver el paso y no mostrar mensajes de formulario en el resultado.

## Bajo
- **F46. Primer uso: la lista dice «Solicitudes de compra… por faena» y trae la columna «Solicita» y el filtro «Borrador» cuando el solicitante solo ve lo propio y EPP no tiene borrador** (nuevo; comprensión; primer uso). SOL: «Dice solicitudes de compra y yo solo quiero pedir cascos.» Ejes 0 · 1 · 1 · 1. `app/(app)/solicitudes/page.tsx:53-55,200-216,283-296`, `request-list.tsx:44-54,166-170`, `request-stage.ts:25-31`. Corrección: para quien tiene solo `view_own` titular «Mis solicitudes», sin la columna «Solicita» y sin la pestaña «Borrador» cuando está en 0. **En vivo (confirmado):** scoped, `/solicitudes`: título «Solicitudes de compra», subtítulo «Historial de solicitudes de compra por faena.», columna «Solicita» (siempre «Scoped E2E»), pestaña «Borrador 0», filtros «Toda urgencia» y «Todas las faenas». Además su `/dashboard` dice «Solicitudes creadas 131» y «Solicitudes activas 128» cuando su lista tiene 0 al entrar (el tablero cuenta toda la faena, la lista solo las propias).
- **F56. La fila de una sesión convocada tiene cuatro botones del mismo peso y la ficha del comité es una página larga de unas diez secciones** (nuevo; esfuerzo; primer uso). CPH: «Entro una vez al mes y no sé cuál de los cuatro botones es el que sigue.» Ejes 0 · 1 · 1 · 1 (Frecuencia corregida a 1). `committee-detail.tsx:189-437,391-406`, `cphs/[committeeId]/page.tsx:59-71`. Corrección: una acción principal por fila según el estado (TB4) con el resto en un menú, y «Sesiones» y «Pendientes» sobre integrantes y orientación. **En vivo (confirmado):** audit.cphs, ficha del comité: fila de sesión convocada con 4 botones iguales (Cerrar acta, Marcar tabla enviada, Agregar invitado, Cancelar) de 30 px de alto. Ficha larga: Estado, extraordinaria, Elección DT, Integrantes (4), Curso de orientación, Sesiones (4), Documentación recibida, Funciones del comité, Comisiones (3), Zona de riesgo (~10 bloques; 4.800 caracteres).
- **F57. La ficha del comité muestra notas internas de desarrollo («Verificar», «confirmar en LeyChile») y el mismo lugar se llama de tres formas** (nuevo; comprensión; primer uso). CPH: «Me dice que verifique y que confirme en LeyChile. ¿Verificar qué, y lo tengo que hacer yo?» Ejes 0 · 1 · 1 · 1 (Frecuencia corregida a 1). `lib/prevention/cphs.ts:350`, `committee-functions.tsx:45-46`, `cphs/page.tsx:34`, `modules/prevention/manifest.ts:518`. El menú dice «Comités paritarios», el título «CPHS y gobernanza» y el breadcrumb «CPHS». Corrección: sacar la nota «Verificar» de la vista del usuario y usar «Comité paritario» en menú, título y breadcrumb. **En vivo (confirmado):** audit.cphs, ficha: «Verificar: falta el sexo registrado de al menos un titular… Alcance exacto por verificar en LeyChile.», «Art. 47 DS 44. Verificar: sólo la investigación de accidentes… confirmar el resto de la enumeración en LeyChile.», columna «Fuero (verificar)» y «Verificar» pegado a cuatro funciones. Menú «Comités paritarios» (grupo Prevención, cerrado por defecto), título «CPHS y gobernanza», ficha «CPHS Faena E2E».
- **F58. Una sesión convocada que ya pasó sin cerrar su acta queda «Convocada» para siempre y no avisa a nadie** (nuevo; visibilidad). CPH: «La reunión ya fue, pero el acta sigue pendiente y nadie me lo recuerda hasta que el comité sale en rojo dos meses después.» Ejes 0 · 1 · 1 · 1 (Frecuencia corregida a 1). `lib/services/prevention-cphs-reminders.ts:80-150`, `operational-work-queue.ts:1344-1384`. Requisito: art. 39 DS 44. Corrección: «Cerrar acta de la sesión del {fecha}» en la bandeja del rol `cphs` con recordatorio a los 3 y 7 días. **En vivo (confirmado):** cuatro sesiones sembradas «Convocada» para hoy 15:30 (ya pasadas a las 16:40): `/pendientes` de audit.cphs solo tiene 1 fila (una actividad atrasada); ninguna dice «Cierra el acta».
- **F79. «Cerrar acta» no confirma nada: el diálogo se cierra sin mensaje de éxito** (nuevo en vivo; visibilidad). CPH: «Cerré y no sé si quedó.» Ejes 0 · 1 · 1 · 1. `[role=status]` vacío tras «Cerrar acta». Corrección: aviso «Acta cerrada» con enlace a «Ver acta».
- **F80. El primer reporte del incidente figura en la línea de tiempo como «Sincronización de reporte offline» aunque se envió con señal** (nuevo en vivo; comprensión). JPR: «¿Estaba sin señal? No.» Ejes 0 · 1 · 1 · 1. El `client_submission_id` empieza con «offline-» aunque se envió con señal. Corrección: rotularlo «Reporte recibido».

## Informativo
- **F13. Quien aprueba solo puede aceptar: no puede rechazar, poner en espera ni preguntar. Decisión de negocio por confirmar** (nuevo; bloqueo). APR: «Si algo no me cuadra no puedo decir que no ni pedir una aclaración desde ahí. Tengo que aprobar o dejarla colgando.» `lib/services/mantencion/parts-notes/transitions.ts:58-62`, `bulk-lines-bar.tsx:48`. La ficha APR lista «aprobar, rechazar o reservar», pero el rol está diseñado así (la descripción del rol dice «No las resuelve, no las rechaza ni recibe»; ADR 0001 D35). Si el negocio quiere que el aprobador devuelva, sería Alto (2 · 2 · 2 · 2). Corrección posible sin romper la separación: «Devolver a jefatura» con motivo (pone la nota en espera y avisa al autor y a quien resuelve), sin darle resolver ni reservar. [verificar en vivo] grants de `aprobador_np`. **En vivo (confirmado):** aprobador.np solo ve «Aceptar y enviar a compra» y «Enviar esta línea a compra»; jefe.mant sí ve Poner en espera, Rechazar nota, Anular nota, Reservar de bodega y Rechazar esta línea. Con grants de fábrica.
- **F63. El inicio del supervisor muestra «Revisar 1 registro de mantención» (correcto) pero la lista dice «Fuera de taller» como Resultado del registro hecho con la OT en taller** (nuevo en vivo; comprensión; sin medir). JMA: no se midió impacto. Corrección: confirmar con Mantención qué significa «Resultado» y rotularlo.

## Corregidos o retirados en vivo
- **F27. Un doble toque en «Enviar PPA» puede generar dos PPA** — `corregido` (refutado en vivo; sale de las fricciones activas). TRB: dos toques seguidos con red lenta (1,5 s de retraso) dejaron una sola fila en `ppa_submissions` (id `3g54wHZr5y6Sn5Y3gjGVc`); el botón se bloquea al primer toque. La lectura de código («cada toque crea su propia clave de idempotencia») no se sostiene en la práctica.
- **A15. Un doble toque crea dos incidentes** — `corregido`, confirmado en vivo (ya estaba corregido en código). PRF, teléfono, `/prevencion/incidentes/reportar`: `dblclick` (30 ms) en «Reportar incidente» = un solo registro (EV-2026-0002).
- **M2, parte MEC («falta confirmar la cola en un teléfono real»)** — cerrada: el service worker (`/mant-sw.js`) y la cola existen y funcionan (ver M2 / M27); queda por medir el evento `online` y Safari/iOS en teléfono real.
- **F3, parte «un enlace relativo sin sesión no vuelve al caso»** — refutada (ver F3): tras el login vuelve a la misma CAPA. El hallazgo sigue activo por el enlace de PC del mecánico.
- **M17, «lista plana sin búsqueda»** — refutada (el responsable de la CAPA trae buscador de 12 opciones); el hallazgo sigue por el botón apagado sin motivo.

## Lo que fluye bien
- **Mantención (MEC):** botones, filas, chips e inputs de 44 px o más (`app/(mecanico)/mant-app.css`); una acción principal al pie por etapa de la OT y «Más acciones» para lo demás; todo se guarda en el teléfono y se envía solo, con borradores únicos por tipo y avisos con el motivo del rechazo; «Mis notas» dice el estado en palabras («Llegó 2 de 5») con motivo de espera o rechazo; el aviso de «Llegó a faena» trae repuesto, NP y OT; cambio de cuenta en teléfono compartido con PIN y borrado del shell al cerrar sesión; las rutas de `/m/mantencion` redirigen a su propio login, nunca al de escritorio.
- **Mantención (JMA):** asignar una OT son unos 3 toques, con el selector agrupado por faena y la carga de cada mecánico; «Marcar revisado y siguiente» y revisión en lote; las alertas de datos imposibles que pedía A5 existen y dicen qué hacer; anular deja motivo, bitácora y devuelve stock; recibir el equipo es un diálogo con fecha y receptor precargados; la lista de OT marca «Esperando repuesto».
- **Compras y recepción (APR, SOL):** el aviso de nota nueva dice «NP-… · OT … · 2 repuestos · equipo detenido» y lleva directo a la nota; «Emitir OC» es un clic; la lista de `/compras` usa el mismo predicado que el contador (ya no mezcla notas no aprobadas); la recepción en faena precarga lo pendiente y el diálogo de la guía pide motivo solo si hay diferencia; enviar la solicitud y registrar la recepción llevan clave idempotente; el selector de colaborador de EPP sugiere tallas y avisa si ya hay una solicitud en trámite; los errores del servidor ya no filtran SQL ni Zod.
- **Prevención (PRF, JPR):** el reporte de incidente deshabilita el botón al guardar y es idempotente (A15), guarda sin conexión y ofrece «No lo sé: avisar a Prevención ahora»; la entrega de EPP es un solo formulario con selector con búsqueda por nombre, RUT, cargo o faena; el cierre de la inspección sin señal se guarda y se envía solo, y el diálogo dice qué falta; PPA detenido sí está en Mis pendientes; una inspección terminada notifica a quienes pueden revisarla; la DIAT arrastra los datos del reporte; el historial de CAPA registra cada transición (en vivo la pantalla imprime el id técnico del usuario en vez del nombre, ver C6); «Aprobar plantillas base» en lote.
- **PPA y acuse (TRB):** asistente de 3 pasos con barra de progreso y botones de 44 px; con el enlace firmado la faena queda acreditada sin elegirla; la respuesta «cambio» y su descripción se guardan; sin señal el PPA se guarda en cola y reintenta solo, idempotente por clave; el acuse es de un toque, idempotente en recarga y doble toque; el reporte de incidente permite no dar el nombre, conserva el borrador y entrega un folio copiable.
- **Gerencia y Ley Karin (GER):** la ficha del caso muestra la cuenta regresiva de 30 días y el aviso rojo de la derivación vencida; el formulario de denuncia está disponible para todos los roles; el medidor PDTP ya no se dibuja en 0 sin avance acreditado; el aviso de un caso Karin no lleva contenido y su enlace va al caso.
- **CPHS y terreno (CPH, SUP):** el rol `cphs` sí puede hacer la parte del accidente (tiene `incidents:investigate` y `view`); la reunión post accidente se explica y calcula su plazo; el cierre del acta calcula el quórum en vivo; los recordatorios del comité llevan a la ficha o al programa; las acciones correctivas PDTP aparecen en Mis pendientes de jefe y supervisor de terreno; `jefe_terreno` puede solicitar permisos y el botón se gatea con la misma condición que el servidor; el RE-20 tiene shell offline y la doble confirmación de la difusión se explica en pantalla.
- **En vivo (grupo A, Mantención):** crear y asignar una OT son 6 toques y el diálogo agrupa a los mecánicos por faena con su carga («1 OT abierta»); en la app, botones de 44–56 px, borrador persistente de la correctiva, aviso «Sin señal · se guarda en el teléfono», cola que sobrevive a la recarga y repuestos recibidos que aparecen como «Disponibles para esta OT»; el aviso al mecánico trae el motivo del rechazo y «Llegó a faena» avisa a mecánico, solicitante y jefe; recepción en faena (2 toques) y conformidad (3 toques) con datos precargados y línea de tiempo de la OT; el supervisor ve «Revisar 1 registro de mantención» con foto, repuestos y alertas en una pantalla y observa en 3 toques; el teléfono compartido funciona (cambiar de cuenta, PIN propio, historial y catálogo por usuario).
- **En vivo (grupo B, EPP e inspección):** el diálogo de stock da cobertura y cantidades; sin red la solicitud y la entrega conservan lo escrito y dicen cómo reintentar sin duplicar («Sin conexión: tus datos siguen aquí…»); Mis pendientes y campana avisan a aprobadores, secretaria y jefa en cada traspaso humano con enlace directo y «Alta» marca la revisión de la inspección; OC → recepción en oficina → guía → confirmación en faena es corto (1–2 toques por paso, cantidades precargadas) y deja kardex; la inspección muestra a quién le toca revisar («Puede cerrarla: …»), permite «Recordar a quien revisa» y exige independencia; el diálogo de CAPA trae plazo por gravedad y buscador de responsable; la segregación de la CAPA funciona y el mensaje dice por qué; la firma en pantalla del teléfono tiene lienzo de 299×160 y botones ≥44 px; un aviso sin sesión vuelve a la tarea tras iniciar sesión.
- **En vivo (grupo C, RE-20 y comité):** reporte de accidente en el teléfono con controles de 44 px, faena preseleccionada, hora prellenada, persona del padrón buscable, **doble toque = un registro** (A15 corregido) y **sin señal queda en cola local y se sincroniza solo** al reabrir con red; un accidente «Grave» muestra al tiro la guía de avisar por teléfono con número y pasos; el stepper de 7 etapas con «Falta:», plazo («Vence 13-12 18:47 · 3 h») y «Quién»; la DIAT reutiliza el relato del preliminar; la regla de doble confirmación se explica en pantalla (difusión, calidad, verificador de la CAPA); la sugerencia de reunión extraordinaria es el primer bloque de la ficha del comité y «Citar reunión» precarga motivo y referencia del incidente; el acta calcula el quórum en vivo; convocar y cerrar el acta suman 14 toques; el reporte público no pide nombre y entrega folio.
- **En vivo (grupo D, PPA, permisos, Karin, gerencia):** con el enlace firmado la faena sale precargada, el RUT con puntos o sin guion se acepta y el mensaje de RUT desconocido ofrece la salida manual; el PPA offline cambia el botón a «Guardar offline», guarda en IndexedDB, sincroniza al volver la señal y el doble toque no duplica; el diálogo «El trabajo se detendrá» explica los motivos y deja «Revisar respuestas / Enviar de todos modos»; un PPA detenido llega a prev.faena en campana y en `/pendientes` como «Bloqueada · Trabajo detenido» y la revisión cabe en 9 toques; el detalle del permiso lista qué falta para habilitar («Aún no puede habilitarse: …») y el acuse del trabajador es de un toque y queda registrado; denuncia Karin: 5 clics, texto claro de reserva, folio inmediato y el panel dice qué falta («Derivar a la IT o iniciar la investigación»); la jefa aprueba una plantilla en 2 clics y el diálogo deja claro que reemplaza la versión anterior.

## Matriz de tensiones
| Tensión | Lado A | Lado B | Diseño que deja bien a ambos | Hallazgos |
|---|---|---|---|---|
| **Pantalla compartida: informe preliminar del accidente** (lo llena PRF o la jefatura de terreno, lo revisa JPR) | PRF y SUP: menos dominio técnico, poco tiempo en terreno; necesitan guía, ejemplos y valores sugeridos. En vivo: 30 toques, 9 bloques plegables, escala de potencial distinta a la del reporte | JPR: criterio experto, quiere corregir sin rehacer | Diseñar para quien llena: precargar del reporte, definición breve por nivel de potencial y ejemplos de una línea; el criterio y la corrección van en la revisión (JPR ajusta el potencial sin rehacer el informe) | M3, F29, F40, F1 |
| **Pantalla compartida: Mis pendientes y los avisos** | Cada rol (MEC, APR, SUP, CPH, GER, SOL) debe enterarse sin buscar | Jefatura global y roles ajenos (`comprador`): ruido (157–160 acciones, avisos que no son suyos) | Una sola regla de dueño por faena para el aviso y para la cola (`queue-owners`, elegibilidad por permiso), una tarea por solicitud y el aviso al teléfono solo para lo urgente | F1, F2, F10, F11, F65, F71, F85, F38, A14, C1 |
| **Pantalla compartida: solicitud de EPP** (la llena SOL, la revisa APR o Compras) | SOL: no conoce compras; no debe decidir el despacho | Compras: necesita el dato de despacho y evitar duplicar una compra con stock | Ocultar «Despacho sugerido» al solicitante, mostrar el stock al elegir producto y que la entrega desde bodega cierre la solicitud contra su folio | F43, M23, F12, F64 |
| **Texto libre del mecánico vs catálogo de repuestos** | MEC: escribe «filtro de aceite» sin buscar en el catálogo (cada campo extra le cuesta) | Compras y control: no se compra un repuesto sin identificar | Catalogar en la NP (al aceptarla) o con un botón «Catalogar» junto al error en la OC, sin eliminar y rehacer | F59, F17, M9 |
| **Corregir sin rehacer** | MEC y JMA: un dato malo no debe costar anular y rehacer todo | Control: el registro firmado es inmutable y la anulación es destructiva | «Pedir corrección» con motivo + anulación y registro nuevo precargado; el supervisor «pide anulación» y el jefe la ejecuta | A5, F5, F60 |
| **Cancelar la compra que no se consigue** | APR y JMA: la solicitud nació a nombre de otro y no la pueden cancelar; el botón se ofrece igual | Control: cancelar exige motivo y trazabilidad; solo el solicitante o un rol con permiso | Un motivo estándar «No se consigue» desde `/compras` o la nota, que cancele los ítems y rechace la línea con aviso, y que el botón solo se muestre a quien puede | A7, F15 |
| **Menos campos para el mecánico vs la entrega estimada que alimenta el aviso «vencida»** | MEC: cada campo extra le cuesta tiempo | JMA: necesita la fecha para ver vencidas | Precargar la estimada con una regla editable (+3 días) en vez de dejarla vacía | F6 |
| **Control mínimo del PPA vs que el trabajador pueda reportar la verdad** | TRB: si le falta EPP no puede enviar y marca «sí» | Prevención: el control debe detener el trabajo | Dejar enviar con «Me falta uno» y que el sistema detenga el trabajo con el motivo; el control se cumple y la declaración deja de ser falsa | F18, F22, F24 |
| **Acuse de un toque vs constancia de que recibió el AST** | TRB: poco tiempo, jerga | PER-001: constancia legal | Un toque, pero con resumen de 3 a 5 líneas encima y la sigla definida; enlace por WhatsApp desde la ficha; aviso a quien armó la cuadrilla cuando acusan todos | F19, F20, F21, F87 |
| **Motivo escrito en cada paso del permiso vs agilidad en terreno** | SUP y PRF: cada paso positivo pide 10+ caracteres y acaban escribiendo «ok ok ok» | Trazabilidad del permiso (decisión, detención, cierre con pendientes) | Motivo obligatorio solo al rechazar, detener o cerrar con pendientes; en los pasos positivos, opcional | F82, F83, F81 |
| **Segregación de funciones vs que cada responsable vea y pueda cerrar su paso** | JPR: verifica y no puede cerrar, ni revisar calidad; no persigue; el responsable asignado no puede abrir lo que se le asignó | Control: verificar y cerrar por personas distintas; calidad fuera del equipo; acceso a datos reservados con propósito | Conservar las firmas distintas, pero avisar a quien sigue, mostrar «Espera el cierre de X», no ofrecer asignar a quien no puede cumplir y dejar el acceso nominativo al responsable asignado con propósito recordado por sesión. En vivo además jefa_chome verificó y cerró la misma CAPA: el control de «distinta persona» entre verificar y cerrar no se aplica a ese rol (hecho de control, fuera de alcance, se anota) | F30, F31, F73, F75, F76, A8, F1 |
| **Reserva de Ley Karin vs visibilidad de Legal y RRHH** | GER: necesita ver el caso y su plazo; en vivo solo Admin lo vio | Ley 21.643 y 21.719: relato reservado, acceso solo de miembros | Dar a Legal la vista de supervisión (código, etapa, plazo) y el aviso, sin el relato; el contenido sigue por miembros; el aviso no debe ir a roles ajenos (`comprador`) | C1, F34, F3, F85 |
| **Aprobador de NP: ver y devolver vs separación entre quien resuelve y quien aprueba** | APR: decide sin ver stock ni poder devolver; sin aviso y con «Ver mis pendientes» a una pantalla prohibida | Control D35 (ADR 0001): quien aprueba no resuelve ni reserva | Stock de solo lectura, «Devolver a jefatura» con motivo y su propia bandeja «Por aprobar» con aviso, sin permiso de reservar ni resolver | F11, F12, F13, F14, F72 |
| **Acta firmada y quórum vs el CPHS que entra una vez al mes** | CPH: no sabe el orden, pierde el texto (Esc), la reunión se registra dos veces | CTL-09 y art. 39 DS 44: acta firmada, asistencia, quórum | Imprimir el acta para firmar desde la sesión convocada, cerrar y adjuntar la firmada después con plazo; «Todos presentes»; registrar también como reunión post accidente | F49, F50, F51, F53 |
| **Cuotas por IP vs inicio de turno de una cuadrilla grande** | TRB: no puede enviar el PPA (en vivo, tras ~30 consultas desde una IP) | Seguridad: limitar enumeración y escritura sin autenticación | Cuota alta solo para envíos con token de faena válido; la de consulta por RUT sigue estrecha; el mensaje debe dar una salida | F23, E9 |
| **Aprobar con la información a la vista vs control de monto** | GER: 30 s, quiere ver cuánto cuesta | Control de gasto: umbral y escalamiento | Monto o última compra en la fila, etiqueta «monto alto», y escalar solo la OC alta; «Aprobar» con confirmación breve y deshacer | F35, F72 |

## Métricas por tarea
Fuente: **medidas en vivo** (script de cada ejecutor); donde no se midió en vivo se conserva el conteo de código y se dice. **El tiempo es el del script, no el de una persona** (no incluye lectura, dudas ni errores humanos), por eso no se pone como columna: sirve solo para ordenar (la mayoría cabe en 3–12 s de script salvo la investigación RE-20, ~24 s). Toques = clics, toques y teclas de avance; «Campos» = campos obligatorios a llenar; «Rep.» = datos repetidos; «Rol ajeno» = pasos que tuvo que hacer otro rol; «Esperas» = veces que quedó esperando sin visibilidad. Última columna: conteo de código de esta misma ronda y, entre paréntesis, la línea base del 12-12-2026.

| Tarea | Persona | Toques (vivo) | Pantallas | Campos | Rep. | Rol ajeno | Esperas | Código ronda 4 (línea base 12-12) |
|---|---|---|---|---|---|---|---|---|
| Crear y asignar una OT (jefe, PC) | JMA | 6 (+2 teclados) | 2 | 3 | 0 | 0 | 1 | 3 desde «Por asignar» |
| Primer ingreso a la app (PIN, 4 dígitos ×2) | MEC | 8 | 2 | 0 | 0 | 0 | 0 | — |
| Ingreso a taller | MEC | 6 (+2 teclados) | 3 | 3 | 0 | 0 | 0 | 10 |
| Pedir repuestos, 2 líneas | MEC | 8 | 2 | 2 + casilla «detenido» | 0 | 0 | 1 | 7 (una línea) |
| Correctiva completa (horas, repuestos, aceite + litros, trabajo, foto) | MEC | 15 | 5 | 5 | 1 (odómetro) | 0 | 0 | — |
| Salida de taller | MEC | 5 | 2 | 2 | 0 | 0 | 0 | — |
| Observar un registro (supervisor) / responder (mecánico) | JMA / MEC | 3 / 4 | 2 / 2 | 1 / 1 | 0 | 0 | 1 | 4 (responder) |
| Correctiva de emergencia sin OT | MEC | no se puede iniciar (texto sin botón) | 1 | 0 | 0 | 1 | 1 | 1 |
| Aceptar y enviar a compra (aprobador) | APR | 1 | 1 | 0 | 0 | 0 | 0 | 3 |
| Rechazar una línea (jefe) | JMA | 3 | 1 | 1 (motivo) | 0 | 0 | 0 | — |
| Generar y emitir la OC (Secretaría) | APR | 6 + 2 para catalogar (4 + bloqueo sin catalogar) | 3 | 2 | 0 | 0 | 0 | 5 |
| Cancelar o anular cuando el repuesto no se consigue | APR, JMA | rodeo de 6+ pantallas | 6+ | 2 | 0 | 1+ (Secretaría) | 1 | 8 toques, 4 pantallas |
| Recepción en faena | SOL | 2 | 2 | 0 | 0 | 1 (admin.contrato recibió) | 0 | 4 |
| Recepción del equipo (jefe) / conformidad (admin.contrato) | JMA / GER | 2 / 3 | 1 / 2 | 0 | 0 | 0 | 0 | 3 / 3 |
| Pedir EPP con aviso de stock | SOL | 8 | 3 | 3 | 0 | 0 | 2 | 17 |
| Pedir EPP + ítem libre | SOL | 12 | 2 | 5 | 0 | 0 | 2 | 14 (1 ítem) |
| Aprobar 1 solicitud / crear + emitir OC / llegada a oficina / despachar guía / confirmar llegada a faena | APR / secretaria / SOL | 2 / 5 / 1 / 2 / 2 (+1) | 1–2 | 0–2 | 0 | 0 | 2 | — |
| Entregar EPP con firma (teléfono) | PRF | 10 | 2 | 3 + firma | 0 | 0 | 0 | 12 |
| Inspección completa (teléfono): 5 ítems, 1 no conforme, 2 firmas | PRF | 22 | 4 | 11 | 0 | 0 | 1 | 66 con 60 ítems (58 / 60 respuestas) |
| Revisar y cerrar una inspección | JPR | 3 | 2 | 1 | 0 | 0 | 0 | 3 |
| Derivar a CAPA / ejecutar CAPA (iniciar, evidencia, enviar) / verificar + cerrar | JPR, PRF | 5 / 8 (+2 fallidos) / 5 (+3 fallidos) | 2 / 1 / 1 | 3 / 3 / 3 | 0 | 1 (reasignar a prev.faena) | 1 | 9 / — / 5 |
| Reporte de accidente (teléfono) | PRF | 10 (11 con doble toque) | 1 | 6 + persona | 0 | 0 | 1 | 14 |
| Informe preliminar (teléfono) | SUP | 30 (14 solo para abrir bloques) | 1 | 13 (+1) | 4 | 0 | 1 | 22–24 (13 a 15 datos, 6 desplegables) |
| Declaraciones (entrevista + 1) | JPR | ~42 | 1 | 18 | 1 | 1 | 1 | 18 datos |
| DIAT | JPR | ~16–20 | 1 | 9 | 2 | 1 | 1 | — |
| Investigación RE-20 | JPR | ~100 | 1 | 19 | 0 | 0 | 1 | 14 a 19 datos |
| Revisión de calidad (13 criterios) | JPR / jefatura | 15 | 1 | 14 | 0 | 1 | 1 | — |
| Difusión (marcar 2 + confirmar 2) | SUP | 4 + 4 + 4 | 1 | 3 | 0 | 1 (F37) | 1 | 4 / 0 (no puede) |
| Seguimiento CPHS (reunión + seguimiento) | CPH | 23 | 1 | 7 (+3) | 0 | 0 | 1 | 10 + 20 |
| Cierre del incidente (avanzar ×4, CAPA, sexo, cerrar) | JPR | ~30 | 3 | 6 | 3 | 2 (admin, jefatura) | 2 | — |
| Sesión del comité (convocar + cerrar acta) | CPH | 3 + 11 = 14 | 2 | 6 | 0 | 0 | 0 | 7 + 26 |
| Enterarse de que le toca (RE-20 y comité) | JPR, SUP, CPH | 0 avisos en 10 entregas | 0 | 0 | 0 | 1 | 1 por entrega | 0 (no hay aviso) |
| Reporte público (sin cuenta) | TRB | 8 | 1 | 4 | 0 | 0 | 0 | — |
| PPA con enlace firmado (camino feliz) | TRB | 11 + el RUT | 3 pasos | 1 (RUT) | 0 | 0 | 0 | 11 |
| PPA con identificación manual hasta el rechazo | TRB | 13 | 3 | 3 textos | 0 | 0 | 0 | — |
| Obtener el enlace firmado del PPA (prev.faena, teléfono) | PRF | ≈5 tras abrir la pantalla (+2–3 hasta llegar) | 1 + diálogo | 0 | 0 | 0 | 0 | — |
| Revisión del PPA detenido (responsable) / evidencia por enlace / verificar + autorizar | PRF, JPR | 9 / 3–4 / 2 + 1 | 1 | 2 / 2 / 2 | 0 | 0 | 1 | 14 |
| Crear un permiso (jt) / AST / verificar 6 controles | SUP | 7 / 2 / 12 clics | 1 diálogo | 2 textos + 6 obligatorios / 3 textareas / 0 | 0 | 1 (admin cargó los tipos) | 0 | 14 |
| Aprobar, habilitar, detener, extender, cerrar (cada uno) | PRF, SUP | 2 | 1 | 1 (motivo ≥10) | 0 | 0 | 1 | 6 |
| Acusar recibo del permiso | TRB | 1 | 1 | 0 | 0 | 1 | 1 | 1 |
| Denuncia Karin / cerrar el caso (admin, 4 etapas) | GER | 5 / 8 | 2 / 1 | 3 / 1 fecha | 0 | 0 / 1 (admin) | 0 / 1 | 3 por etapa |
| Aprobar una plantilla de inspección | JPR | 2 | 1 | 1 | 0 | 0 | 0 | 3 |
| Leer el Inicio en 30 s (subgerente y Legal, idénticos) | GER | 1,2 s de carga; sin su área | 1 | 0 | 0 | 0 | 0 | 2 |

**Frente a la línea base del 12-12-2026** (medidos en vivo en el mismo criterio de conteo): el informe preliminar (13 datos, 6 desplegables) coincide; las declaraciones (18 datos) y la investigación (19 datos) coinciden con su línea base; la inspección de EPP de 58 toques y 60 respuestas no se re-midió con 60 ítems: en vivo, con 5 ítems, son 22 toques y 5 respuestas + 2 firmas, lo que extrapolado a 60 ítems con un toque cada uno es coherente con 58–66. La preventiva de 66 ítems con «Todo realizado» no se re-midió. **Frente a la ronda 4 en código:** el código sobreestimó el pedido de EPP con stock (17 contra 8 toques medidos), el ingreso a taller (10 contra 6) y el cierre del acta (26 contra 14), y subestimó el preliminar en el teléfono (22–24 contra 30), la creación de un permiso (14 contra ~21 con AST y controles) y la OC (5 contra 6 + 2); la investigación RE-20 completa (~100 toques en una sola etapa) pesa más que lo estimado (80 en siete).
**Dudas y tiempos de persona:** no se miden: el ejecutor es un script. «Dudas» queda sin línea base hasta una prueba con usuarios reales.

## Supuestos de persona por validar
Todo lo de TRB, SUP, SOL y CPH viene de fichas generadas hoy sin validar con usuarios; lo de MEC, PRF, JPR, GER, JMA y APR, de fichas del equipo que son hipótesis. Cada punto cambia la conclusión o la severidad del hallazgo que se indica.
- **Perfil de JPR: «la jefa es solo `prevencionista`, sin `jefa_chome`».** Si en producción tiene además `jefa_chome`, F30, F31 y F32 no aplican y A12 pierde la parte de activación. Revisar `/admin/roles` y las asignaciones reales.
- **Negocio: «el supervisor de terreno solicita permisos y confirma difusiones».** Si el negocio decide que es solo del jefe de terreno, M22 y F37 pasan a Informativo; la decisión debe quedar escrita en el menú o la pantalla.
- **Negocio: «el jefe y el supervisor de terreno ejecutan CAPA».** Si no, A8 baja a Alto y la corrección es solo el selector y el aviso al asignar.
- **Negocio: «el PPA es para cualquier tarea de la faena» (F22).** Si es solo para conductores y operadores de maquinaria pesada, F22 es Informativo y basta decirlo arriba.
- **Negocio: «el aprobador de NP puede rechazar o devolver» (F13).** El rol está diseñado para solo aceptar (ADR 0001 D35); confirmar con Jefatura.
- **APR: quien aprueba y quien compra son personas distintas, y `aprobador_np` conserva los grants iniciales.** F11, F12, F13 y F14 dependen de eso. Familiaridad digital, lectura y tiempo de APR están [validar]; las subidas de Adopción de F11 y F12 son supuesto.
- **GER:** la ficha pide «Legal y RRHH investigan Ley Karin»; se asumió que es así. Familiaridad y lectura [validar]; las subidas por «30 segundos» (M12, A12, F35) son supuesto.
- **MEC:** la ficha habla de «PIN»; el ingreso real es correo y contraseña de la plataforma, y el PIN solo protege el cambio de cuenta. Si los mecánicos reales usan solo el PIN, M11 baja. «Lee poco» y «le cuesta la contraseña» son hipótesis sin validar con mecánicos.
- **PRF:** «qué decisiones técnicas le cuestan» está [validar]; la subida de F29 y de M3 es supuesto. Si «Abandona si no hay Todo conforme» se acepta como rasgo de perfil, M1 pasa a Crítico (Adopción 3, Frecuencia 2).
- **TRB:** que el trabajador no conoce AST y PPA, que usa su propio teléfono y a veces sin señal, que comparten IP en la faena (F23) y que el PPA es diario son [validar]. F19 es Crítico solo por el primer rasgo.
- **SOL:** familiaridad baja a media y que no maneja compras: [validar]. Además se asume que quien pide también recibe en faena (si son personas distintas, el aviso «llegó a faena» no le llega al receptor).
- **CPH:** que el integrante tiene usuario con rol `cphs` en su faena (el padrón enlaza a `workers`, no a usuarios, así que un integrante sin cuenta no recibe nada) y que entra «mensual o menos». Toda subida por «uso esporádico sin capacitación» es supuesto (F1, F47, F49).
- **Frecuencias.** Ninguna ficha las fija. Se tomaron las de cada persona: Mis pendientes y aprobar notas, diarias (3); inspecciones, CAPA, permisos, EPP, recepción y PPA detenido, semanales (2); accidentes RE-20, Karin y CPHS, mensuales o menos (1, salvo la de JPR en RE-20, que puso 2). Con Frecuencia 1 (accidente RE-20 mensual o menos), F1 y M3 bajan de Crítico a Alto; A8 baja igual si las CAPA asignadas a terreno son mensuales (SUP).
- **Canal.** Se asume que el correo es el canal que usa cada persona y que llega; el SMTP y el cron no se verificaron (E5). Si en producción el correo no sale, todos los hallazgos de aviso empeoran.
- **Permisos reales.** Los hallazgos marcados **[verificar en vivo]** por permiso (A5, A8, A14, C1, F5, F11, F12, F13, F30, F31, F32, F37, M12, M22, M23) se confirmaron en vivo con los grants de fábrica; en producción dependen de `/admin/roles`, que no se consultó.
- **Lo que el vivo cambió en estos supuestos.** (i) Con los grants de fábrica `prevencionista` no cierra CAPA, no revisa calidad ni audita accesos, y `jefa_chome` sí: F30, F31 y F32 se confirman, pero siguen pendientes de saber qué rol tiene la jefa real. (ii) `supervisor_terreno` sin permisos de permiso, CAPA ni difusión se confirmó (M22, F37, A8): la decisión de negocio sigue abierta. (iii) La frecuencia del PPA (diaria) y las demás siguen sin medirse: ninguna fricción pudo bajar de Frecuencia por lo visto. (iv) Que TRB, SOL y CPH tengan usuario propio sigue siendo supuesto; en vivo se usó una cuenta por rol.
- **Cuentas de prueba.** `scoped`, `admin.contrato` y `contrato` no iniciaron sesión en algunos recorridos (E-B-2, E-C-1, E-D-2); no se pudo decir si eso es fixture o bloqueo (E9).

## Las 5 correcciones primero
Prioridad por severidad por personas afectadas y facilidad, con la evidencia combinada (código y vivo). Ninguna quita un requisito.

1. **Avisar y poner en Mis pendientes cada traspaso de la cadena (F1, F71, F47, C3; Crítico* y Alto).** En vivo hubo 0 avisos en las 10 entregas del RE-20 y en cada paso de inspección → CAPA; el comité tampoco se entera de un accidente grave. Notificar al siguiente de la cadena (reporte, triage, preliminar, investigación, calidad, difusión, seguimiento; cierre de inspección, derivar, enviar a verificación, verificar) con enlace a la etapa, y sumar una fuente «incidente» y «CAPA» a la cola con elegibilidad por permiso. Es la misma pieza que repara C3, F47, F58 y parte de A14.
2. **No asignar a quien no puede cumplir, y avisarle al asignar (A8, F73, F76; Crítico* y Alto*).** En vivo la CAPA a jt, la DIAT a prev.faena y la CAPA del incidente quedaron en manos de quien no las abre, sin aviso, y la jefa hizo ~160 toques que debía repartir. Filtrar o marcar en los selectores a quien no tiene el permiso de cumplir esa etapa, avisar al asignar o reasignar con enlace, y que `/forbidden` diga qué rol la gestiona. Si el negocio quiere CAPA en terreno, dar `capa:view` y `capa:complete`.
3. **F18. El PPA bloquea al trabajador que no tiene EPP o herramientas (TRB; Crítico).** Confirmado en vivo con el texto «Confirma los controles mínimos antes de continuar.». Dejar continuar con los controles sin marcar y que el servidor detenga el trabajo con el motivo, para lo que existe el control. Con F24 (el PPA manual sin señal nunca se envía) en el mismo cambio de mensajes.
4. **F11. El aprobador de notas de pedido no se entera de que le toca (APR; Crítico*) y F59 (la OC que no se puede emitir).** En vivo: 0 avisos, «Ver mis pendientes» → «Sin acceso» y, más abajo en la cadena, «Cataloga el repuesto antes de emitir la OC» sin botón. Avisarle en `notifyPartsNoteCreated`, darle una rama en Mis pendientes y el número en el menú (con F14 «Por aprobar» y F12 stock); y un botón «Catalogar» junto al error de la OC.
5. **M3. El preliminar vuelve a pedir lo que el reporte ya tiene (PRF, JPR, SUP; Crítico*).** Medido: 4 de 13 datos repetidos, 30 toques en el teléfono. Precargar relato, potencial, fecha y jefatura, editables y marcados «Viene del reporte»; y F29 (definición por nivel) y F40 (abrir bloques con faltantes) en el mismo cambio.

Siguientes, en orden: C1 (en vivo Legal no ve su propia denuncia y solo Admin cerró el flujo 7: grants de Legal o vista de supervisión), F74 y F75 (el incidente atrapado y el cierre por «otra persona»), F82 y F83 (motivo y reanudar en el permiso), F64 (la entrega desde bodega que no cierra la solicitud), F19 y F20 (el acuse que muestra el AST y llega al trabajador), A14 (permisos por aprobar y habilitar en la cola), F2 y F3 (aviso al teléfono con enlace al canal), M2 / M27 (borrador local en entregas, solicitudes y recepción), M10 (el mecánico cae en el tablero de PC). Decisiones de negocio pendientes que destraban hallazgos: M22 y F37 (supervisor de terreno), F30, F31 y F32 (qué cierra y audita la jefa), F13 (aprobador), F22 (alcance del PPA).

## Datos de prueba que quedaron
Todo está en la base desechable `bodega_audit4_e2e` (contenedor `bodega-e2e-postgres`); no tocan dev ni prod. Textos de prueba empiezan con «PRUEBA AUDITORIA».
- **Grupo A (flujo 1):** OT-BIO-0001 (cerrada), OT-BIO-0002 (asignada a mecanico2, sin ingreso), NP-2026-0001 (cerrada), REP-2026-0001 (cancelada), REP-2026-0002, OC-2026-0003 (eliminada, queda como OC-…-DELETED-…), OC-2026-0004, REC-2026-0003, MC-BIO-0001 (observado y respondido).
- **Grupo B (flujos 2 y 4):** SOL-0001 (casco con stock), SOL-0002 (guantes + ítem libre), OC-2026-0002, REC-2026-0001 (oficina), REC-2026-0002 (faena), GDI-000001, ENT-2026-0003, INSP-2026-0001 (corrida `insrun-k0ml6IJlkHUy2eHQyLJGQ`) y su hallazgo, CAPA-2026-0002 (`capa-wFxHH7xGa3tx3NOACiob7`, cerrada).
- **Grupo C (flujo 3 y comité):** EV-2026-0001 (accidente con tiempo perdido, cerrado), EV-2026-0002 (doble toque, abierto, con 2 guardados sueltos en su preliminar), EV-2026-0003 (accidente grave, abierto; creó la sugerencia de reunión), RPT-2026-0001 (reporte público), CAPA-2026-0003 (cerrada), CPHS-2026-0001 (extraordinaria, cerrada), CPHS-2026-0002 (ordinaria, cerrada), DIAT FOLIO-PRUEBA-0001, 1 acuerdo del acta.
- **Grupo D (flujos 5, 6 y 7):** 4 PPA (ids `E-yYJ4Uh_-Zmt22rcWmmp`, `3g54wHZr5y6Sn5Y3gjGVc`, `nT3cJBK00f1n5PNfXBJmQ` autorizados y `0RlPsBCVA2WU2-x2bUaf2` detenido → autorizado) y CAPA-2026-0001; permiso PT-2026-0001 (cerrado, `permit--P93L89npz1jXK_TMbofu`); caso reservado RES-2026-PCFD1DRX (cerrado, `prc-BB0YXK9tTYPTMpCFd1DRx`); 5 tipos de permiso cargados por admin («Cargar tipos de Chome»); la plantilla «Auditoría interna del SGSST E2E» pasada a aprobada por jefa.prevencion.
- **Cuentas creadas para la ronda:** audit.secretaria, audit.jefatura, audit.subgerente, audit.sup-terreno, audit.cphs.
- Ninguna nota ni este informe contiene contraseñas, cookies ni tokens.
