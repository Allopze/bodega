# Mandantes

La plataforma le muestra a cada mandante, siempre al día, la información que Chome define. Se elige en Administración ›
Portal de mandantes (`/admin/portal-mandantes`); en `/mandantes` se ve lo mismo que ve cada uno y se invita a su gente; en
`/portal` entra esa gente. Subir un archivo queda como complemento.

Un mandante es una fila de `clients`, el mismo catálogo de Facturación, y lo que ve sale de sus `contracts`. No hay otra
lista de mandantes: `fuel_mandantes` (Combustibles) sigue siendo la agrupación para la cuadratura y ya apunta a `clients`.

## Decisiones

Del usuario, 2026-12-30:

1. El mandante entra con **una cuenta por persona**, en un portal aparte.
2. Además de los informes, ve **equipos y mantención**. Seguridad, personal y retiros quedan fuera por ahora.
3. Los equipos se ven **en vivo**, sin que nadie los publique, incluidos los detenidos y los documentos vencidos.
4. Los informes que exigen los mandantes se especifican más adelante.
5. El centro no es subir informes: es mostrar lo que la plataforma ya sabe, según lo que uno defina (2027-01-01). Además de
   equipos y mantención se pueden ofrecer disponibilidad, uso, seguridad y personal, lo que reemplaza el punto 2.
6. Todo se configura desde Administración, y lo definen la jefatura y el administrador de contrato (2027-01-01).
7. Lo que hay que hacer en `/mandantes` se tiene que entender apenas se entra (2026-12-31).

De diseño, corregibles:

- Se ven los equipos asignados **hoy** a un contrato **vigente** del mandante. Un equipo de la faena sin contrato no se ve:
  la ficha del mandante en Chome lo avisa.
- «Vigente» es activo y sin una fecha de término que ya pasó.
- Quien entra ve todos los contratos vigentes de su mandante. No hay acceso por contrato ni por faena.
- Un mandante inactivo en Facturación tiene el portal cerrado: su gente entra y no ve ni descarga nada, y Chome no puede
  publicarle ni dar acceso hasta activarlo.
- Mientras sólo se suban archivos ya terminados, publicar es crear: no hay borradores. Retirar conserva el archivo.
- Subir un informe no manda correo; el formulario lo dice. El único correo que sale es la invitación.
- Un informe de «Todas sus faenas» sólo lo ve y lo publica quien alcanza todas las faenas.

## Qué se le puede mostrar

Los bloques viven en `lib/client-portal/blocks.ts`, con la frase que lee quien los enciende. Lo elegido por mandante está en
`client_portal_settings`; sin fila rige `DEFAULT_PORTAL_BLOCKS`, que es lo que el portal mostraba antes: **un bloque nuevo
nace apagado para todos**.

| Bloque | De dónde sale | Alcance |
|---|---|---|
| Equipos, documentos, preventiva | `loadClientEquipment` | Equipos asignados hoy a sus contratos vigentes |
| Disponibilidad | Historial de estado, con la fórmula de Control operacional | De cada equipo, los días en que estuvo asignado |
| Uso | Lecturas de GPS, con la regla de fuente y saltos de los Indicadores de Flota | Lo mismo |
| Accidentes y tasas | Indicadores de Prevención (art. 73) | Faena completa |
| Capacitaciones, inspecciones | Sesiones cerradas e inspecciones ejecutadas del año | Faena completa |
| Dotación, licencias, curso | Trabajadores activos, licencias y curso obligatorio | Faena completa |
| Informes | `client_reports` | Los que se le suben |

- **Un bloque apagado no se lee ni se envía.** El servicio deja fuera sus datos, la sección responde como inexistente y el
  archivo de un informe da 404 aunque se conozca su dirección.
- **Seguridad y personal son cantidades**: ningún nombre, RUT, folio ni relato.
- **Una faena compartida no muestra cifras de seguridad ni de personal.** La plataforma las lleva por faena y no por contrato:
  se mezclaría a la gente de dos mandantes. En las cifras de un año basta con que la hayan compartido ese año. Quien
  configura lo ve antes de encenderlas; al mandante sólo se le dice que esa faena falta.
- **Lo que no se sabe no es cero.** Un accidente sin clasificar deja la cifra «En revisión»; las tasas esperan las horas y la
  dotación aprobadas de todos los meses terminados; un equipo sin GPS sale «Sin medición».
- Lo elegido vale para todo el mandante, así que lo cambia quien alcanza todos sus contratos no cerrados. El administrador de
  contrato con sólo una parte lo ve, sin poder cambiarlo. Cada cambio queda en la auditoría.

## La portada

`/mandantes` contesta por cada mandante las tres preguntas del módulo, una por columna: qué ve en su portal, quién tiene
acceso y cuál fue su último informe. Las cantidades sueltas de la primera versión no decían qué hacer.

- **Lo que falta se resuelve en la celda donde falta.** El orden es el de resolverlo: elegir qué ve, asignar equipos,
  invitar, reenviar una invitación vencida. No tener informes no es una falta. Un paso no aparece mientras dependa de otro (`pendingPortalSteps`,
  `lib/client-portal/next-step.ts`).
- Cada fila lleva a lo más un botón, el del primer paso que puede hacer quien mira (`portalStepsFor`). Lo que hace otra persona
  dice quién. Es la misma condición del filtro «Requiere tu atención» y del orden de la lista.
- Un administrador de contrato ve sólo lo de sus faenas, y la pantalla lo dice: «ninguno» no es «ninguno en todo el mandante».
- Un contrato sin faena no sirve para el portal, porque los equipos se asignan por faena: la fila manda a crearlo en la faena.
- El ámbar queda para lo que se resuelve ahí. Los documentos vencidos y los equipos en taller van en gris: es lo que el
  mandante está viendo, y se arregla en Flota y Mantención.
- «Quién tiene acceso» nombra a quien ya puede entrar. A quien no ha creado su contraseña lo nombra por lo que le falta.
- Sin ningún contrato, la portada son los tres pasos para abrir el primer portal, según dónde pueda crear contratos quien
  mira: Faenas (administrador) o Facturación (jefatura, que no puede asignar equipos).
- Las ventanas que se abren desde una fila viven en la tabla: al resolverse, la fila cambia y se las llevaría, con el enlace de
  la invitación adentro.

## Qué ve un mandante de un equipo

La lista cerrada es `PortalEquipment` (`lib/client-portal/equipment-view.ts`): código, patente, tipo, marca, año, contrato,
faena, si está en taller y desde cuándo, vencimiento de permiso de circulación, revisión técnica y SOAP, y estado, próxima
y últimas mantenciones preventivas.

No salen folios, motivos, observaciones, talleres, nombres de personas, costos ni notas. **Agregar un campo ahí es decidir
mostrárselo a otra empresa.** Una prueba compara la lista completa de campos.

- El estado sale de `loadFleet`, la misma fuente que Mantención: Chome y el mandante leen lo mismo.
- «Sin pauta», «sin lecturas» y «sin preventiva» son pendientes internos; afuera se leen como «Sin información».
- Un equipo sin patente no circula: sus documentos dicen «No corresponde».
- Los dados de baja y los que están en uso personal no aparecen.

## Cómo se aísla una cuenta externa

Una cuenta es externa por su fila en `client_portal_users`, no por un rol. Cada capa funciona aunque fallen las otras:

| Capa | Dónde | Qué hace |
|---|---|---|
| Sesión | `getUserRbacById` | No carga roles, permisos ni faenas: `can()` siempre es falso |
| Proxy | `proxy.ts` | Sólo deja llegar a `/portal` y `/api/portal`; el resto redirige o responde 403 |
| Puertas | `requireAuth` | Rechaza la cuenta en lo que se abre con sólo tener sesión |
| Marco | `app/(app)/layout.tsx` | La devuelve a `/portal` cuando pide algo que no existe y que el proxy deja pasar: bajo `/portal`, o con un punto en la dirección |
| Consultas | `lib/services/client-portal/` | El mandante sale de `session.user.clientId`, que se relee en cada petición; nunca de la URL |
| Base | triggers `CLIENT_PORTAL_ACCOUNT` (0443) | Impiden darle un rol, un permiso o una faena, y pasar una cuenta de Chome a un mandante |

La capa de la base existe porque los avisos por correo y las listas de responsables leen roles y permisos directo de sus
tablas, sin pasar por la sesión.

Quitar el acceso desactiva la cuenta y corta la sesión en la siguiente petición. **El vínculo no se borra nunca**: sin él,
la misma cuenta volvería como una interna sin roles. Ningún enlace devuelve un acceso quitado; el registro lo comprueba
(`isPortalAccessRevoked`).

Una cuenta es de un solo mandante. Si se invitó a alguien al equivocado, se le quita el acceso allá y se lo invita desde el
correcto: el vínculo se mueve y la persona crea su clave de nuevo. Un correo con una invitación de Chome pendiente no se
puede invitar, porque la del portal la anularía.

Al ofrecer personas en un selector usa `operatingAccount` (o `activeChomeAccount` si también valen las cuentas de sólo
`/mi`): las dos dejan fuera a la gente de los mandantes.

## Permisos

| Permiso | De partida |
|---|---|
| `mandantes:view` | Jefatura, subgerencia de operaciones y administrador de contrato |
| `mandantes:publish` | Jefatura y administrador de contrato |
| `mandantes:configure` | Jefatura y administrador de contrato. Sólo lo concede un administrador |
| `mandantes:manage_access` | Jefatura. Exige además un rol global, y sólo lo concede un administrador |

El administrador de contrato ve y publica sólo lo de sus faenas.

## Informes que hoy piden los mandantes

Salen de los archivos locales de prevención y de estados de pago (no versionados), así que dicen qué se ha entregado, no
necesariamente qué exige el contrato. Sirven de punto de partida cuando se especifiquen; ninguno está construido.

| Informe | Mandante | Cada cuánto | Qué parte ya está en la plataforma |
|---|---|---|---|
| Informe ejecutivo semanal: 41 controles con estándar, resultado, semáforo y observación; eventos y compromisos | Biodiversa | Semanal, primer día hábil siguiente | Flota, documentos, licencias, preventivas, incidentes, capacitación. Falta lo operacional (retiros y órdenes de transporte) y lo previsional |
| Matriz de cumplimiento del contrato: requisito, estado, vencimiento, periodicidad, multa y verificador | Biodiversa | Mensual, con la proforma | Parte de los documentos SST |
| Estadística de accidentes y tasas | Biodiversa la pide en su matriz; de Arauco hay archivos, no el requisito | Mensual | El cálculo, en Indicadores de Prevención. Falta cotejar el formato de cada uno |
| Seguimiento de residuos y estado de pago | Arauco | Mensual | Nada: viajes, guías y kilos se llevan en planillas |
| Disponibilidad de equipos | Sin confirmar: la planilla está en la carpeta de Masisa, pero trae toda la flota y parece interna | Por confirmar | El estado de cada equipo, en Flota y Mantención |

Al construir uno: conserva `client_reports` como el lugar donde queda publicado y suma ahí lo que falte (tipo, período,
contenido, borrador). El portal ya muestra lo que esté publicado, sin cambios.

## Para encenderlo

1. Elegir qué ve cada mandante, en Administración › Portal de mandantes.
2. Cargar los contratos con su mandante y asignar los equipos, en Administración › Faenas. Sin asignación el portal sale
   vacío. Una faena que no se divide en contratos necesita igual uno, con todos sus equipos.
3. Confirmar el mandante de cada contrato: es lo que decide qué empresa ve esos equipos.
4. Revisar en `/mandantes` qué vería cada uno: documentos vencidos, preventivas vencidas y equipos sin contrato.
5. Invitar a la primera persona.

El interruptor del módulo apaga los dos lados; al mandante el portal le dice que no está disponible.
