# Mandantes

Módulo con dos lados. En `/mandantes`, la gente de Chome ve lo mismo que ve cada mandante, le publica informes e invita a
su gente. En `/portal`, esa gente ve en vivo los equipos de sus contratos y abre sus informes.

Un mandante es una fila de `clients`, el mismo catálogo de Facturación, y lo que ve sale de sus `contracts`. No hay otra
lista de mandantes: `fuel_mandantes` (Combustibles) sigue siendo la agrupación para la cuadratura y ya apunta a `clients`.

## Decisiones

Del usuario, 2026-12-30:

1. El mandante entra con **una cuenta por persona**, en un portal aparte.
2. Además de los informes, ve **equipos y mantención**. Seguridad, personal y retiros quedan fuera por ahora.
3. Los equipos se ven **en vivo**, sin que nadie los publique, incluidos los detenidos y los documentos vencidos.
4. Los informes que exigen los mandantes se especifican más adelante.

De diseño, corregibles:

- Se ven los equipos asignados **hoy** a un contrato **vigente** del mandante. Un equipo de la faena sin contrato no se ve:
  la ficha del mandante en Chome lo avisa.
- «Vigente» es activo y sin una fecha de término que ya pasó.
- Quien entra ve todos los contratos vigentes de su mandante. No hay acceso por contrato ni por faena.
- Un mandante inactivo en Facturación tiene el portal cerrado: su gente entra y no ve ni descarga nada, y Chome no puede
  publicarle ni dar acceso hasta activarlo.
- Mientras sólo se suban archivos ya terminados, publicar es crear: no hay borradores. Retirar conserva el archivo.
- Publicar no manda correo. El único correo que sale es la invitación.
- Un informe de «Todas sus faenas» sólo lo ve y lo publica quien alcanza todas las faenas.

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

1. Cargar los contratos con su mandante y asignar los equipos, en Administración › Faenas. Sin asignación el portal sale
   vacío. Una faena que no se divide en contratos necesita igual uno, con todos sus equipos.
2. Confirmar el mandante de cada contrato: es lo que decide qué empresa ve esos equipos.
3. Revisar en `/mandantes` qué vería cada uno: documentos vencidos, preventivas vencidas y equipos sin contrato.
4. Invitar a la primera persona.

El interruptor del módulo apaga los dos lados; al mandante el portal le dice que no está disponible.
