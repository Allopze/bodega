# Recursos Humanos: contrato del módulo

Referencia de reglas del módulo `rrhh`: de dónde sale cada dato, quién puede qué y cómo se comporta. El código manda en los detalles (`db/schema/hr.ts`, `lib/hr/`, `lib/services/hr/`); si los dos se contradicen, uno está mal y se corrige.

Chome reemplaza a Talana por etapas. En la primera, Talana sigue siendo el origen de contratos y personas, y las ausencias pasan a Chome faena por faena. No entran asistencia, cálculo de sueldos, Previred, finiquitos ni registro en la Dirección del Trabajo.

## 1. Quién manda en cada dato

| Dato | Mientras la faena no se abre | Con la faena abierta |
| --- | --- | --- |
| Contratos y anexos | Talana | Talana (hasta la segunda entrega) |
| Ficha, contacto y jefatura | Talana, salvo lo que RR. HH. corrigió en Chome | Igual |
| Vacaciones, permisos y licencias | Talana | Chome |
| Saldo de vacaciones | Talana: se copia cada día | Chome: saldo inicial fijo más lo que se calcula |

Lo que decide es `hr_people.absences_source` de **la persona**, no el origen de cada fila. Con `talana`, sus ausencias y su saldo son de sólo lectura en Chome: pedir, registrar, resolver, anular o ajustar responde `HrError(..., "conflict")` con el texto «Las ausencias de esta persona todavía se registran en Talana.» Con `chome`, RR. HH. puede anular o cambiar también las que vinieron de Talana.

**No se guarda nunca:** sueldo, cuenta bancaria, AFP, isapre o Fonasa, grupo sanguíneo, alergias, enfermedades, discapacidad ni contactos de emergencia. Talana los entrega en las mismas respuestas: se descartan al leer y no llegan a registros ni a errores.

## 2. Quién ve y quién hace

| Permiso | Alcance |
| --- | --- |
| `rrhh:self:use` | Lo propio en `/mi`. Lo tienen todos los roles |
| Jefatura directa (no es permiso: lo dice `hr_people.manager_*`) | Las ausencias de su equipo, y resolver las que le tocan |
| `rrhh:absences:approve` | Las ausencias de las faenas asignadas a la cuenta, y resolver las que no tienen jefatura disponible. Un rol global de más no las amplía: todas es de `rrhh:absences:manage` |
| `rrhh:absences:manage` | Todas: registrar, corregir, resolver, anular y ajustar saldos |
| `rrhh:health:view` | Saber de qué es una ausencia reservada |
| `rrhh:people:manage` | Ficha y contratos de todos, e invitar |
| `rrhh:documents:view` | Abrir, subir y anular documentos de todos |
| `rrhh:transfer:manage` | Traslado, faenas abiertas y envíos a Talana |

La faena de una ausencia es la **actual** del trabajador (`workers.worksite_id`). Lo que está fuera de alcance responde `HR_NOT_FOUND`, igual que lo que no existe.

**Nadie resuelve, registra ni anula lo suyo con un permiso.** La excepción es retirar una solicitud propia que nadie ha resuelto. «Lo suyo» (`mayBeSelf`) es:

- lo de la ficha vinculada a la cuenta;
- lo de una persona con su mismo nombre, si la cuenta no tiene ficha: puede ser ella. Se arregla vinculándola en Administración › Usuarios. Nunca da acceso: para ver lo propio hay que estar vinculado;
- una solicitud que se pidió desde esa misma cuenta.

Tampoco cambia su jefatura, su antigüedad ni sus años acreditados, y no anula sus documentos: lo hace otra persona de RR. HH.

**Quien ya no trabaja** (su ficha está inactiva) no es jefatura de nadie ni aprueba en ninguna faena, aunque su cuenta siga activa.

**Ausencias reservadas.** Son las de salud (`isHealthAbsence`: licencias, permisos por salud, exámenes preventivos, vacunación y muerte de un hijo en gestación) y los demás permisos de ley (`isReservedAbsence`). Un matrimonio no es secreto, pero si se viera con su nombre, «Ausente» querría decir «salud». Las ven con su nombre la propia persona y quien tiene `rrhh:health:view`. Para el resto:

- `label` es «Ausente», y `type`, `legalKind`, `bucket`, `comment`, `decisionReason`, `cancelReason`, `approverLevel`, `approverName`, `registeredByName` y `certificateDocumentId` van nulos, y `needsCertificate` en falso. Ya resuelta, tampoco dice cuándo se pidió (`requestedAt`): que la pidiera la persona o la ingresara RR. HH. es la diferencia entre un permiso y una licencia;
- un filtro por tipo no la devuelve nunca: aparecer o no aparecer también lo contaría;
- ningún aviso, correo, fila de la cola ni registro de auditoría dice de qué es. Esto vale para todos, también para RR. HH.: se enteran al abrirla;
- la exportación de derechos del titular (Prevención › Privacidad) sale sin el tipo, la clasificación ni el certificado, y la planilla lo declara para que complete la entrega quien sí puede verlos.

De una ausencia de salud, además, no se guarda ningún texto: ni comentario ni el motivo que traía Talana.

## 3. Ausencias

Estados: `solicitada` → `aprobada` o `rechazada`; `solicitada` o `aprobada` → `anulada`. Nada vuelve atrás. Todo cambio bloquea primero la fila de `hr_people` de la persona (`FOR UPDATE`): así dos solicitudes a la vez no pasan las dos con el mismo saldo, ni se cruzan con el traslado. Quien resuelve, anula o cambia manda `expectedVersion`, que es la versión con que abrió el formulario y no la que haya llegado después. Si no calza no se guarda nada, se dice que la ausencia cambió y la pantalla se pone al día sola para ver cómo quedó.

Enviar dos veces lo mismo desde la misma cuenta (se cortó la señal y se reintentó) devuelve la que ya entró, no un error ni otra.

### Pedir

- Sólo la propia persona, con su faena abierta. Licencias no: las registra RR. HH.
- **Motivo de salud** (una hora médica): la persona elige fechas u horas y si es con goce, sin escribir nada. Va directo a RR. HH., que puede rechazarlo: la ley no lo da. Está para que nadie lo cuente en «otro motivo», que lo lee su jefatura.
- **Permisos de ley** (`isStatutoryKind`): el servidor fija que es con goce, la unidad y el último día según `LEGAL_KIND_RULES`, sin mirar lo que mandó el teléfono. El de nacimiento se puede partir: la suma de los pedidos y aprobados en 30 días no pasa de 5 hábiles.
- **Fechas:** vacaciones y «otro motivo», desde hoy. Permisos de ley, hasta 30 días atrás, porque muchas veces se avisa después. Nada a más de 18 meses.
- Vacaciones sin ningún día hábil: error. Medio día en un día no hábil: error.
- **Choque** con otra propia, solicitada o aprobada: error que dice cuál y sus fechas. Mañana y tarde del mismo día no chocan (`absencesOverlap`). Contra un permiso por horas, la mañana llega hasta las 14:00 y la tarde parte a las 12:00, porque la hora de colación cambia con el turno.
- **Saldo:** se proyecta al primer día, descontando lo aprobado y también lo que esa persona tiene pedido y sin resolver del mismo saldo. Negativo no impide pedir: manda la solicitud a RR. HH. y se avisa antes de enviar.
- Poco aviso (`noticeDays`): se avisa, no se impide.

### Quién resuelve

`routeApproval` (`lib/hr/routing.ts`), en este orden: ausencias reservadas, saldo negativo o sin saldo inicial → RR. HH.; jefatura directa que sigue trabajando, con cuenta activa, que no sea quien pide ni esté ausente hoy; quien aprueba en la faena (`getWorksiteAbsenceApproverIds`: asignado a ella, y no es RR. HH.) y tampoco esté ausente; RR. HH. Ausente es una ausencia aprobada por días completos que cubre hoy: con medio día o unas horas la persona igual está. A ninguna cuenta de quien pide (`accountIdsOf`) se le manda lo suyo. Si hoy falta todo RR. HH., el aviso llega también al administrador.

Puede resolver una `solicitada` quien no es la propia persona y además:

- tiene `rrhh:absences:manage`; o
- el nivel es `jefatura` o `faena`, y es su jefatura directa, o aprueba en esa faena.

El nivel `rrhh` lo resuelve sólo `rrhh:absences:manage`. Al aprobar se vuelve a mirar el choque con otra aprobada y el saldo: si quedaría negativo y quien resuelve no es RR. HH., la solicitud pasa a RR. HH. y se le dice a quien resolvía.

**Los permisos de ley no se rechazan, tampoco RR. HH.:** «Este permiso lo da la ley y no se rechaza. Si fue un error, anúlalo con el motivo.» RR. HH. los confirma con o sin certificado; si falta, sigue marcado como pendiente.

`reroutePendingAbsences` recalcula cuando cambia la jefatura y cada mañana. En la revisión diaria sólo mueve lo que quien lo tiene ya no puede resolver (sin cuenta, ausente, dejó de ser jefatura o de trabajar): si la jefatura vuelve, no se lo quita a la faena. Lo que está en manos de un grupo se vuelve a avisar, y sólo lo recibe quien se sumó a él. Las solicitudes de quien ya no trabaja no las resuelve nadie: esa misma revisión las anula con ese motivo.

**Recordatorio** (`remindUnresolvedAbsences`): si faltan tres días o menos para que parta y nadie la ha resuelto, se insiste una sola vez a quien la tiene y a RR. HH. El mismo día en que se pidió no: ya les llegó el primer aviso.

«Mis pendientes» y la bandeja usan la misma condición (`resolvableBy`), que es el espejo en SQL de `absenceRights().approve`. Las cifras de arriba cuentan lo mismo que la lista a la que llevan, con la misma faena y la misma búsqueda. De quien ya no trabaja, la bandeja, el calendario y las cifras muestran sólo lo que alcanzó a pasar (`stillApplies`): lo que venía después no va a ocurrir.

Quien resuelve ve, en el teléfono y en el escritorio, quién más falta por días completos en esas fechas, con lo aprobado y lo pedido: la jefatura directa, de su equipo; el resto, de la faena. El saldo de la persona no se le muestra.

### Registrar, anular y cambiar fechas

- **Registrar** (RR. HH. por otra persona): queda aprobada, con quién la ingresó. Acepta fechas de hasta un año atrás. Un permiso lleva siempre su motivo: sin él no se sabría si pide certificado ni si la jefatura puede ver de qué es. Las de salud piden además `rrhh:health:view` y no llevan comentario. Saldo negativo: se avisa y se permite.
- **Licencia o permiso de ley sobre vacaciones aprobadas:** error que dice el paso siguiente: primero se acortan o se anulan. La licencia, además, las suspende. Si las vacaciones están sólo pedidas, se avisa y sigue.
- **Anular una solicitada:** la propia persona, sin motivo; RR. HH., con motivo.
- **Anular una aprobada:** RR. HH. siempre, con motivo. La jefatura directa (desde `/mi/equipo`) y quien aprueba en la faena, con motivo, si todavía no parte y no es reservada.
- **Cambiar fechas:** sólo RR. HH., sólo aprobadas y por días completos. Antes de guardar se ven los días, el saldo y los choques con las fechas nuevas. Las mismas fechas no se aceptan. Anula la anterior y crea otra que la reemplaza (`replaces_absence_id`), en la misma transacción. El certificado pasa a la nueva.

### Certificados

`needsCertificate` es verdadero cuando el motivo lo pide (`LEGAL_KIND_RULES[..].certificate`), está solicitada o aprobada, no vino de Talana (allá lo presentó, también si después RR. HH. le cambió las fechas) y no tiene documento vigente. Lo adjunta la persona o RR. HH. En una licencia no se adjunta nada: se guardan sólo el tipo y las fechas.

Un permiso tiene un solo certificado vigente, y uno nuevo anula el anterior. La persona puede cambiarlo mientras nadie resuelve; ya aprobado, se lo pide a RR. HH. Una ausencia rechazada o anulada no admite certificado.

### `AbsenceView.can`

Lo calcula el servicio con estas mismas reglas y la pantalla no lo recalcula. Todo en falso si la persona sigue en Talana.

## 4. Saldo de vacaciones

`computeVacationBalance` (`lib/hr/balance.ts`): inicial + devengo ± ajustes − aprobadas que no estaban en el inicial. Se redondea a dos decimales, y con eso se decide si queda negativo. El devengo es de 1,25 días por mes, y el mes de cada persona parte el día de `seniority_on`; los días del mes en curso valen un treintavo cada uno. Es la cuenta de Talana: calza en las 103 personas en cinco fechas. Los progresivos van en saldo aparte.

- **Sin saldo inicial** (`known: false`) no se muestra un número: se dice que falta.
- **Ajustes:** sólo RR. HH., con motivo, y sólo con la persona ya en Chome. En Talana se corrige allá. El formulario trae el id del ajuste: enviado dos veces se guarda una, y si los datos ya no son los mismos se avisa.
- **Días progresivos** (art. 68): `grantProgressiveDays` abona los de cada aniversario de `seniority_on` posterior al saldo inicial. Uno por año calendario (lo impide la base), aunque la tarea se salte días o se repita. Si cambian la antigüedad o los años acreditados, los abonos ya hechos se corrigen, se mueven o se quitan (`reconcileProgressiveDays`), y cada cambio queda en la auditoría.
- **Más de dos períodos** (30 días normales, art. 70): aviso a RR. HH. No bloquea.
- Anular unas vacaciones que ya venían descontadas en el saldo inicial (`in_opening`) crea un `ajuste` que devuelve los días, ligado a esa ausencia.
- **Vacaciones de un contrato anterior**, cuando el saldo de éste partió en cero (`isBeforeContract`): registrarlas, aprobarlas o anularlas no lo cambia. Al registrarlas se avisa.

## 5. Traslado desde Talana

Sólo `GET`. La clave es la que ya usa la sincronización de trabajadores (`loadTalanaConfig`). Pasa al módulo lo de las personas con un contrato `activo`; lo demás se cuenta y queda fuera. En cada dato, `recibidos = pasan + quedan fuera + rechazados`.

### Lectura

Personas `/persona/`, contratos `/contrato-paginado/?show=all`, vacaciones `/vacations-resumed/?absent_since=2010-01-01`, ausencias `/absentism-resumed/?show_all=True&absent_since=2010-01-01` y saldos `/saldo-vacaciones-empresa/`. Talana descuenta las vacaciones al aprobarlas, así que saldo y vacaciones tienen que ser del mismo momento: se leen vacaciones, saldos y vacaciones otra vez, y si las dos lecturas difieren se repite.

### Cuándo se detiene

Sin escribir nada, y con un motivo que la pantalla explica (`BLOCK_MESSAGES`):

- una lista vino cortada, vacía cuando en Chome ya hay de lo mismo, con filas repetidas o con más de la cuarta parte ilegible, o no hay ningún contrato activo. No se acepta: hay que volver a leer;
- de lo que ya está en Chome desaparece de golpe más del 25 % de las personas sin finiquito ni plazo vencido que lo explique, más del 10 % de las vacaciones aprobadas, más del 10 % de los permisos y licencias, o más del 25 % de los saldos. Cada uno se mira por su lado y desde 10 filas, sin contar lo que el último traslado aplicado ya había dejado como `solo_en_chome` o `saldo_ausente`. Quien lleva el traslado lo revisa en Talana y puede aceptarlo: vale para ese motivo, hasta esa cantidad y hasta que una corrida se aplique.

Si una persona falla al guardar, las demás siguen y la corrida queda `partial`. Si la corrida se corta, lo que alcanzó a guardar vale y la siguiente termina el trabajo. La que lleva 15 minutos sin terminar se da por cortada.

Una fila ilegible, que no dice de quién es o que viene en una ficha rechazada no se da por borrada: lo que haya en Chome queda como estaba.

### Mapeo

| Talana | Chome |
| --- | --- |
| Persona | Por RUT (`cleanRut`): `talana_worker_links`, o `workers.rut`. Sin trabajador: rechazada, `sin_trabajador`. Con otro RUT que el de su ficha: rechazada, `rut_cambiado`, hasta que se corrija en Trabajadores |
| Dos fichas de la misma persona | Se juntan sus contratos y ausencias, y manda la que tiene contrato activo. Se sabe que son de la misma porque la otra ya se había trasladado o trae un contrato que está en Chome |
| Dos fichas con el mismo RUT y nada más que lo diga | Rechazada, `rut_repetido`: la que está inactiva o, si las dos tienen contrato, ambas. Puede ser un RUT mal escrito, y las licencias de una persona no pueden quedar en la ficha de otra |
| Contratos o ausencias de alguien que no vino en la lista de personas | Rechazada una vez, `persona_desconocida`, aunque traigan un RUT conocido. Lo que ya tuviera en Chome queda como estaba |
| `detalles[]` vigente: `emailPersonal`, `celular`, `telefono`, dirección | Contacto. Sólo el correo personal: el campo `email` de la persona no se usa |
| `jefe.rut` del contrato activo | `manager_worker_id` |
| `vacacionesReconocidoDesde` o, si falta, `fechaContratacion` | `seniority_on` |
| `mesesImponiblesreconocidos` mayor que cero | `prior_years`: años completos, máximo 10. Cero queda nulo: Talana lo trae en 11 de las 12 personas con días progresivos |
| Contrato: `documentoEsContratoOAnexo`, tipo `Indefinido` o `Plazo Fijo`, otro valor o vacío | `kind`; `indefinido`, `plazo_fijo`, `otro` |
| `activo` / `finiquitado` / ninguno | `vigente` / `finiquitado` / `terminado` |
| `tipoVacaciones`: `normales`, `progresivos` | `vacation_bucket` `normal`, `progresivo` |
| `mediosDias` | `medio_dia`, y vale la mitad de `numeroDias`; `jornada` M mañana, T tarde. Con `mediosDias` falso, `jornada` no dice nada |
| Permiso con `numeroDias` 0 y sin medio día | `horas`, sin saber cuáles |
| Motivo del permiso | `diasadministrativos` administrativo; `examanespreventivos` exámenes preventivos; `muertefamiliar` muerte de un familiar; `matrimoniounioncivil` matrimonio; `nacimientodelhijo` nacimiento; `postnatal`, `patología_del_embarazo` y cualquier otro que suene a salud (`HEALTH_WORDS`), salud y sin texto; el resto, `otro` con el nombre de Talana en `source_reason` |
| Ausencia rechazada | `rechazada`. Las vacaciones llegan todas aprobadas |

Los días se cuentan en Chome (`countAbsenceDays`). Si no calzan con `numeroDias`, manda el de Talana en lo trasladado y queda como diferencia `dias_distintos`.

### Lo que alguien corrigió en Chome

Fusión a tres bandas por campo, como en `talana-planner.ts`. `talana_base` guarda la huella del último valor de Talana aplicado:

- Chome y Talana iguales: se avanza la base.
- Sin base: se aplica sólo si Chome está vacío.
- Talana no cambió desde la base: se respeta Chome.
- Talana cambió y Chome sigue igual a la base: se aplica.
- Cambiaron los dos: se respeta Chome, se avanza la base y queda `conflicto`, `cambio_manual_en_chome`. Se ve sólo en esa corrida, así que ese día se avisa (§ 10), aunque sea igual a uno de ayer o ya haya salido al simular. Si la corrida se corta, pasa a la siguiente.
- Talana lo trae vacío: no borra nada.

### Cada mañana

En este orden, y cada persona en su transacción con su fila bloqueada:

1. Ficha, jefatura y contratos, para todos.
2. **Personas en Talana:** entran las ausencias nuevas y se actualizan las que cambiaron. Las que Talana ya no trae quedan anuladas, «Ya no está en Talana».
3. Antes de renovar el saldo inicial se compara: el anterior, más el devengo, menos lo aprobado desde entonces, tiene que dar el de hoy. Si no, diferencia `saldo_distinto`. El devengo usa la antigüedad que tiene Talana aunque RR. HH. la haya corregido en Chome: el mes de cada lado parte otro día, y con la de Chome saldrían diferencias de centésimos. Los progresivos de quien ya pide en Chome usan la de su ficha, que es con la que se le abonan: si Talana cuenta otros, faltan o sobran días enteros y hay que explicarlo. El saldo se copia igual, así que la diferencia pasa de una corrida a la siguiente hasta que alguien la explique o Talana la corrija, también si una corrida se corta o si un día la persona figura sin contrato. Termina con el finiquito. La explicación vale para esa vez: si vuelven a faltar los mismos días, es otra diferencia.
4. Se renueva el saldo inicial con la lectura del día (`fecha_corte`), menos los ajustes que esa persona ya tuviera en Chome, y todas sus vacaciones aprobadas quedan `in_opening`. Los días progresivos que se hubieran abonado en Chome se quitan, porque vienen en ese mismo saldo.
5. **Personas en Chome:** no se les cambia ninguna ausencia. Se compara, se confirman los envíos (§ 7) y se listan como diferencia las que están sólo en Talana (`solo_en_talana`), con la acción de traerlas. Las vacaciones que se habían aprobado antes de fijar el saldo inicial ya venían descontadas en él: al traerlas quedan `in_opening`. El saldo se compara cuando no quedan envíos sin confirmar.
6. Quien trabaja en una faena abierta y sigue en Talana pasa a Chome. Si Talana no le trae saldo:
   - con hasta 60 días de antigüedad (`NEW_HIRE_DAYS`) es normal, y parte en cero el día de su contratación;
   - con más, o si le reconocen años anteriores, queda la diferencia `saldo_ausente` y sigue en Talana hasta que alguien explique por qué no tiene. Desde ahí parte en cero;
   - si lo tiene y no se pudo leer (tampoco se lee si trae días por zona extrema), espera a que se lea. Explicarlo no basta.
7. **Quien vuelve a entrar** después de un contrato que terminó sigue con el saldo de su contrato nuevo (`vuelve_a_entrar`), y los movimientos del anterior se quitan y quedan en la auditoría. Si pedía en Chome y su faena está abierta, parte en cero el primer día de ese contrato y se le descuenta lo que haya pedido para él. Si la faena no está abierta vuelve a Talana, salvo que le quede algo por resolver o por anotar allá. Vale también si el contrato nuevo se anota tarde, con el saldo ya leído o fijo, siempre que el anterior siga en Talana y haya terminado antes. También le rige la antigüedad del contrato nuevo, aunque RR. HH. hubiera corregido la del anterior; los años acreditados y la jefatura que haya corregido quedan. No es un reingreso, y conserva su saldo, cuando el contrato nuevo reconoce la antigüedad anterior, cuando al mismo contrato le corrigen la fecha o lo hacen de nuevo, ni cuando es un anexo.

Repetir una corrida sin cambios en Talana no escribe nada más que la propia corrida.

### Lo que se resuelve a mano

`hr_transfer_items` con `por_resolver`: `sin_jefatura`, `jefatura_sin_contrato` (Talana nombra a alguien que Chome no reconoce o que ya no tiene contrato, y se conserva la que estaba), `correo_empresa`, `sin_correo`, `saldo_sin_contrato`, `indefinido_con_termino`, `progresivos_sin_anios_acreditados` (tiene días progresivos y la antigüedad conocida no los explica) y `progresivos_en_contra` (usó más de los que tiene). Una diferencia se puede explicar por escrito, y la explicación vale en las corridas siguientes mientras calcen entidad, id, motivo y huella. Si se puso por error se quita, y la diferencia vuelve a la lista. Lo propio lo explica otra persona. Lo que no se pudo guardar (`error_al_guardar`) no se explica: se aplica el traslado otra vez. `detail` lleva cantidades y nombres de campos, nunca un dato de contacto.

Los ítems se borran a los 180 días. Quedan los de comprobantes, que dicen cuántas noches se pidió cada uno.

### Datos de contacto

La configuración del traslado dice si se guardan reales o enmascarados, y parte en **enmascarados**. Enmascarar conserva la forma (`a•••@gmail.com`, `+569••••4321`), y del nacimiento deja sólo el año. Los datos reales se eligen en producción. `summary.contactMasked` hace que la pantalla lo diga. Al pasar de enmascarado a real, la fusión los reemplaza sola, porque la base es la huella del valor guardado. En la ficha y en «Mis datos», un contacto tapado se puede dejar como está o escribir completo, no corregir a medias.

## 6. Abrir y devolver una faena

- **Abrir:** pide una corrida aplicada en las últimas 36 horas y ninguna diferencia ni fila rechazada sin explicar en su gente. Si a alguien no se le pudo guardar en esa corrida, hay que aplicarla otra vez. Pasa a `chome` a sus personas activas y el saldo inicial queda fijo. Quien no tiene saldo en Talana parte en cero desde su contratación; quien tiene uno que no se pudo leer sigue allá, y la pantalla dice cuántas personas son antes y después de abrir. Que lleve cinco días hábiles seguidos sin diferencias se muestra y no bloquea.
- **Devolver a Talana:** sólo sin solicitudes por resolver y sin envíos por confirmar. Pide motivo. La corrida siguiente vuelve a renovar el saldo. Quien ya no trabaja y tiene algo sin resolver o sin anotar sigue en Chome: el saldo de allá no lo contaría.
- **Quien cambia de faena** sigue pidiendo en Chome aunque la nueva no esté abierta. La lista de faenas dice cuántas personas son, y desde ahí se las devuelve sin que la faena cambie.

## 7. Que las ausencias lleguen a Talana

Toda ausencia aprobada, registrada o anulada de una persona en Chome entra a `hr_talana_outbox` en la misma transacción. Estados: `pendiente` → `manual` (RR. HH. dijo que ya la anotó) → `confirmado` (la revisión diaria la encontró allá).

- Calza por id o, si no hay, por persona, tipo, primer y último día. Al confirmar un `crear` se guarda el id de Talana en el envío y en la ausencia.
- Un `anular` se confirma cuando Talana deja de traerla.
- Anular algo que nunca llegó a Talana deja el `crear` en `descartado` y no pide un `anular`.
- Vuelve a `pendiente` una marcada `manual` que la revisión no encuentra al día siguiente, salvo que algo de esa persona haya venido ilegible.
- Con el finiquito del último contrato, lo que faltaba anotar queda `descartado`. Si la persona vuelve a entrar, lo que sea de fechas del contrato nuevo vuelve a `pendiente`.
- Si Talana repone una que ya se había anulado allá y en Chome se anula otra vez, el mismo envío vuelve a `pendiente`.

Con el envío apagado (el contador no calcula en Talana) se sigue encolando, sin mostrarlo como tarea. Devolver una faena exige igual que todo esté confirmado: si no, su saldo volvería a leerse de un Talana que no sabe de esas ausencias. El envío automático necesita una clave de escritura y una prueba en el ambiente de Talana: no está construido.

## 8. Tareas programadas

| Tarea | Cuándo | Qué hace |
| --- | --- | --- |
| `rrhh-diario` | 06:45, después de la sincronización de trabajadores | Traslado y comparación → días progresivos → reasignar pendientes → recordar lo que está por partir → avisos |
| `rrhh-comprobantes` | De noche | Hasta 100 comprobantes de vacaciones en PDF, uno cada 3,5 segundos |

Cada paso de `rrhh-diario` corre aunque el anterior falle: que Talana no responda no puede dejar sin aviso un contrato que termina. Con el traslado apagado, los otros cuatro corren igual. Dentro de un paso, si falla una persona las demás quedan hechas. Responde `partial`, y así queda en la bitácora de tareas, si el traslado se detuvo, si un paso falló o si alguien quedó sin hacer.

`rrhh-comprobantes` baja sólo con el traslado en «Aplicar»; apagado, igual anota que corrió, para que la revisión de salud no la dé por caída. Un comprobante que falla se vuelve a pedir otras noches, hasta diez, y después queda en la lista para bajarlo a mano; subirlo en la ficha diciendo de qué vacaciones es lo saca de los que faltan. Se detiene si Talana limita las consultas o falla tres veces seguidas; que un comprobante no exista (404) no cuenta como falla. El que ya se bajó no se vuelve a pedir, aunque después cambien las fechas en Talana.

## 9. Rutas

| Ruta | Quién | Qué |
| --- | --- | --- |
| `/mi` | `rrhh:self:use` | Saldo, próxima ausencia y accesos |
| `/mi/entrar` | Sin sesión | El ingreso de la app |
| `/mi/pedir`, `/mi/solicitudes`, `/mi/solicitudes/[id]` | Con su faena abierta | Pedir y seguir lo propio |
| `/mi/documentos`, `/mi/datos` | Con ficha | Lo propio |
| `/mi/equipo`, `/mi/equipo/[id]` | Jefatura directa de alguien | Quién está, y resolver |
| `/rrhh` | `rrhh:people:manage` | Personas |
| `/rrhh/personas/[id]` | `rrhh:people:manage` | Ficha: datos, contratos, vacaciones, ausencias y documentos |
| `/rrhh/ausencias?vista=por-resolver\|calendario\|todas` | `manage` o `approve` | Ausencias |
| `/rrhh/ausencias?registrar=<workerId>` | `manage` | Abre el registro con esa persona elegida |
| `/rrhh/ausencias/[id]` | `manage` o `approve` | Detalle y acciones |
| `/rrhh/traslado` | `rrhh:transfer:manage` | Traslado, diferencias, envíos y faenas |
| `/api/rrhh/documentos/[id]` | Dueño o `rrhh:documents:view` | Abre un documento |

`/mi` no lleva barra lateral, como la app del mecánico. Quien sólo tiene el rol `trabajador` entra directo ahí. Al resto se le muestra el enlace en el menú de su cuenta si `hasMyHr` dice que tiene algo que ver. En la app del mecánico sale sólo para la cuenta de la sesión: en un teléfono compartido, quien entra con su PIN vería lo de otra persona.

**Se instala como «Mi Chome»** (`public/mi-manifest.json`, `app/(trabajador)/mi/app-metadata.ts`). Abre en `/mi` y entra por `/mi/entrar`: con el ingreso de la plataforma, que queda fuera de su alcance, el teléfono mostraría la barra del navegador. La invitación sale en el ingreso y en el inicio, sólo en un teléfono, y calla tres días con «Ahora no». Sin señal no abre: todo lo que muestra viene del servidor.

**Quien ya no trabaja** conserva en `/mi` sus documentos; no ve saldo, ni pide, ni cambia sus datos. Su ficha en `/rrhh/personas/[id]` se consulta, sin saldo; editarla o ajustarle el saldo lo rechaza también el servidor. No sale en la lista de personas: se llega desde sus ausencias.

**La ficha y «Mis datos»** se guardan con la versión con que se abrieron. Volver a enviar lo que ya quedó guardado (se perdió la respuesta) no choca ni escribe.

**Texto grande.** `/mi` tiene que servir a 360 px con la letra al 200 %. Los botones usan `MI_BUTTON`, los pares de botones `MI_PAIR` y las fechas `DatedText` (`app/(trabajador)/mi/_components/mi-screen.tsx`): crecen y se apilan en vez de cortarse.

**Peso.** `/mi` se abre con mala señal, así que sus pantallas no descargan zod. Lo que el teléfono revisa antes de enviar son reglas sin dependencias (`lib/hr/absence-rules.ts`), y el servidor aplica esas mismas dentro de sus esquemas. `lib/__tests__/client-server-boundary.test.ts` falla si una pantalla vuelve a llegar a zod.

## 10. Avisos

Campana y correo. Todos con `dedupeKey`.

**Al teléfono**, sólo a quien lo activó: a la jefatura directa, lo que le toca resolver (`hr_pending`); a la persona, la respuesta o el cambio de una ausencia suya (`hr_absence`) y el certificado que falta (`hr_certificate`). Quien administra la faena y RR. HH. no lo reciben, ni la jefatura cuando sólo se le informa. En la pantalla bloqueada no se dice quién pide, el motivo ni las fechas (`lib/push/urgent.ts`).

Es la misma suscripción de la campana (`usePlatformPush`): se ofrece en el inicio a quien ya instaló la app y queda en «Mis datos». Se quita al cerrar sesión, al crear una cuenta en un teléfono con otra abierta y cuando RR. HH. corrige el correo con que entra.

| Tipo | A quién | Lleva a |
| --- | --- | --- |
| `hr_absence_requested` | A quien le toca resolver. Si cambia de manos, a quien lo recibe; si es de un grupo, también a quien se suma a él. Es también el recordatorio, «Sin respuesta: …», que además va a RR. HH. | `/mi/equipo/<id>` a la jefatura; `/rrhh/ausencias/<id>` al resto |
| `hr_absence_approved`, `hr_absence_rejected` | A la persona | `/mi/solicitudes/<id>` |
| `hr_absence_registered` | A la persona, y a su jefatura cuando no fue ella quien la aprobó, la registró o le cambió las fechas. Si le cambiaron las fechas, también a quien la había aprobado en la faena | Según quién la recibe |
| `hr_absence_cancelled` | A la persona y, si estaba aprobada, a su jefatura y a quien la había aprobado en la faena, aunque después le cambiaran las fechas; nunca a quien anuló | Según quién la recibe |
| `hr_certificate_missing` | A la persona, cuando RR. HH. lo pide | `/mi/solicitudes/<id>` |
| `hr_contract_ending` | A RR. HH., un solo aviso al día con todos los que ese día entran en un plazo de 30, 15 o 5 días. Cuál fue el último queda en el contrato (`ending_notice`) | `/rrhh/personas/<id>`, o `/rrhh?ver=por-terminar` si son varios |
| `hr_vacation_accumulated` | A RR. HH., un solo aviso al mes con cuántas personas son | `/rrhh?vacaciones=acumuladas` |
| `hr_transfer_problem` | A RR. HH., si la corrida de la mañana falla, queda bloqueada o trae diferencias o conflictos nuevos. Uno por día | `/rrhh/traslado`, en las diferencias o, si sólo hay conflictos, en esa corrida |

RR. HH. es `getHrRecipientIds`: quienes tienen el permiso por su cargo, aunque además administren el sistema. Quien sólo es administrador recibe el aviso si no hay nadie más.

## 11. Documentos

El archivo va cifrado al almacén de `prevention_sensitive_files` con dominio `hr`; `hr_documents` guarda qué es. Toda lectura queda en `prevention_sensitive_access_audit` como `read_hr_document`, también la denegada.

Lo abre la propia persona si `visible_to_worker`, o quien tiene `rrhh:documents:view`. El certificado de una ausencia reservada pide además `rrhh:health:view`, y sin ese permiso ni se lista. Una jefatura no abre documentos de su equipo. Un documento no se borra: se anula con motivo y deja de verse en el teléfono.

## 12. Invitaciones

RR. HH. invita por faena al correo personal, con el rol `trabajador` y la faena fijados en el servidor. Vence en 30 días. No se invita a quien ya tiene cuenta (si está desactivada, el panel dice que TI la active), a quien no tiene correo, a quien tiene uno de la empresa, a dos personas con el mismo ni a quien invitó Administración, porque esa invitación lleva otros permisos.

- **Una persona, una invitación viva.** Volver a invitarla reemplaza la anterior, aunque haya ido a otro correo. Corregir el correo en la ficha anula la que salió al anterior: pudo llegarle a otro. Si el correo nuevo no sale, la invitación que reemplazaba vuelve a valer, siempre que fuera a la misma dirección.
- **De a diez.** La pantalla las manda en grupos de diez y muestra el avance: con toda una faena de una vez se pasaría del tiempo de respuesta. Si se corta, lo enviado queda y la lista se puede recargar.
- **Al registrarse,** el enlace usado, reemplazado, anulado o vencido lo dice con su nombre, y a quien invitó RR. HH. lo manda a pedir otro ahí y no al administrador.
- **Crear la cuenta también entra con ella** (`createAccount`, en `/registro`). Si lo segundo falla, la pantalla dice que la cuenta quedó creada y por qué no entró. Un reintento sobre una invitación ya usada prueba entrar antes de rechazarla: puede ser el mismo envío, que llegó y perdió la respuesta. Si tampoco puede entrar por falta de señal o porque la conexión está bloqueada, dice eso y no que la invitación no sirve.
- **Con otra cuenta abierta en el mismo equipo,** el enlace dice de quién es y avisa que se cierra al crear la nueva. Si es la de la propia persona, o la invitación ya no sirve, lleva a `/`.
- **Reenviar** y **cuenta parecida** se marcan una a una, con el aviso a la vista (`confirmedIds`); «Marcar las listas» no las incluye. Cuenta parecida es una cuenta activa sin ficha con el mismo nombre: si es la misma persona, TI la vincula en Administración › Usuarios, para no darle una segunda cuenta.

Administración › Usuarios usa el mismo núcleo (`createUserInvitation` en `lib/services/user-invitations.ts`). Al reenviar conserva la ficha.

**Vincular una cuenta a una ficha abre lo de esa persona:** su saldo, sus documentos y lo de su equipo. Lo hacen sólo quien administra administradores y quien tiene `rrhh:people:manage` (`lib/auth/worker-account-link.ts`). También son los únicos que cambian el correo de una cuenta con ficha, porque ahí llega la clave nueva, y que ven su enlace de invitación. El correo de una cuenta con permisos de RR. HH. lo cambia sólo quien administra administradores.

- **Toda la faena sale por el mismo wifi.** Al entrar, crear la cuenta o recuperar la contraseña, una cuenta se bloquea 15 minutos tras 5 fallos y una conexión tras 20 (`CONNECTION_LIMIT` en `lib/services/rate-limit.ts`), para que los errores de unos no dejen afuera a los demás. Se libera en `/admin/seguridad`.

**Corregir el correo personal en la ficha cambia también el de la cuenta si sólo tiene el rol `trabajador`** (`moveLogin` en `lib/services/hr/people.ts`). Es con el que se entra, donde llegan los avisos y con el que se recupera la clave. La contraseña se conserva. Las sesiones abiertas y los enlaces de recuperación pendientes se cierran, porque el correo anterior pudo ser de otra persona. No sale ningún correo: la pantalla pide avisarle. Si otra cuenta ya entra con ese correo, no se guarda nada y el campo lo dice.

El de la cuenta no cambia, y lo corrige TI en Administración › Usuarios, cuando tiene otro rol o un permiso directo, está desactivada o todavía no crea su contraseña. Tampoco al dejar vacío el de la ficha ni cuando llega corregido de Talana: nadie estaría ahí para avisarle. Si no son el mismo, la ficha y «Mis datos» dicen con cuál se entra.

**Todos los roles llevan `rrhh:self:use`.** Al estrenarse llega también a los creados en Administración › Roles, y un rol nuevo parte con él marcado. Si ahí se quita, se respeta.

**Una cuenta con sólo el rol `trabajador` no trabaja en la plataforma.** Los selectores de responsables, técnicos y destinatarios usan `operatingAccount` (`lib/auth/self-service-accounts.ts`) y no la ofrecen. Que alguien tenga cuenta tampoco dice que pueda abrir algo: la firma de la cuadrilla y los recordatorios de acuse de Prevención miran si puede.

## 13. Auditoría

`recordAudit` en toda escritura, con las entidades `hr_*` de `components/admin/audit-labels.ts`. De una ausencia reservada se registran fechas y estado, nunca el tipo; de una de salud, tampoco el motivo escrito. De la ficha, qué campos cambiaron, sin sus valores; si con el correo cambió el de la cuenta, queda además en ella (`user`) con el anterior y el nuevo, como al cambiarlo en Administración.
