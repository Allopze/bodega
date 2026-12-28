# Recursos Humanos: auditoría de la entrega A (2026-12-27)

Auditoría de todo lo que cambia la rama `feat/rrhh-entrega-a` frente a `main` `070a51885`: errores, seguridad, rendimiento y mejoras. Lo encontrado se corrigió en la misma rama. No se desplegó ni se tocó producción.

Las reglas del módulo, ya con estos cambios, están en [docs/rrhh/contrato.md](../../docs/rrhh/contrato.md).

## Resultado

- **Cerca de 100 puntos corregidos:** 9 de gravedad alta, unos 30 media, unos 30 baja y el resto mejoras, rendimiento o pruebas.
- **Ninguno crítico.** En el uso normal nadie veía datos de salud ajenos ni un saldo equivocado.
- **Uno de los altos lo introdujo una corrección de esta misma auditoría** (Z1). Lo encontró la revisión independiente de los arreglos.
- **Dieciséis ya estaban en la plataforma** antes del módulo: quince en el registro y el ingreso, y uno en Mantención. Van marcados como «previo». Los del registro pesan más ahora, porque por ahí entrarán todos los trabajadores.
- **Cuatro cosas quedan como están a propósito.** De las cuatro decisiones que dejó la auditoría, tres se tomaron el mismo día. Faltan las dudas legales.

## Cómo se hizo

1. Seis revisiones por área: traslado; ausencias y saldos; seguridad y documentos; escritorio; teléfono; y lo que la rama toca fuera del módulo. Los hallazgos importantes se reprodujeron antes de corregirlos.
2. Un simulador que juega meses de uso con el código real y compara el resultado con reglas escritas aparte.
3. Alteraciones a propósito: se cambió una por una cada condición del código para ver si alguna prueba lo notaba.
4. Dos revisiones independientes de las correcciones, una de pantallas y otra de integridad de datos.
5. Lectura de Talana real, sólo con consultas `GET`, sobre una base local que después se borró.

## Gravedad alta

| Id | Qué pasaba | Cómo quedó |
| --- | --- | --- |
| R1 | Al abrir una faena, a quien Talana traía con un saldo ilegible se le inventaba uno (73,58 días en la prueba) | Sigue en Talana hasta que el saldo se lea, y la pantalla dice cuántas personas son |
| A1 | Si la jefatura era la única que aprobaba en la faena y salía de vacaciones, las solicitudes volvían a ella | Pasan a la faena, a RR. HH. o, si todos faltan, a un administrador |
| T1 | La jefatura no tenía dónde anular algo aprobado, aunque la persona leía «pídeselo a tu jefatura» | Lo anula desde «Mi equipo», con motivo, mientras no parta |
| D1 | Cambiar las fechas de una ausencia no daba ningún aviso | Muestra días, saldo y choques antes de guardar, avisa y sigue en la ausencia nueva |
| D2 | La ficha de quien ya no trabaja daba «no encontrada» | Se consulta, dice que ya no trabaja y no ofrece editarla |
| G5, previo | «Crear cuenta» sin señal cambiaba la página entera por «Error inesperado» y se perdía lo escrito | Conserva lo escrito y dice que falta señal |
| G6, previo | Un doble toque en «Crear cuenta» creaba la cuenta y decía «Invitación inválida» | Entra con la cuenta que ya quedó creada |
| G7, previo | Un corte durante el ingreso automático dejaba la pantalla en «Iniciando sesión…» para siempre | Dice que la cuenta quedó creada y por qué no entró |
| Z1 | Cambiar fechas sin señal no decía nada: parecía guardado. **Lo introdujo la corrección de D1** | El error queda junto al formulario |

## Teléfono (`/mi`)

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| T2 | Media | Si otra persona resolvía primero, la tarjeta seguía con el estado viejo | Se pone al día sola |
| T3 | Media | «Mis datos» fallaba para quien ya no trabaja o no tiene ficha, y su saldo seguía creciendo | Conserva sus documentos, sin saldo |
| T4 | Media | Para un lector de pantalla las dos fechas se llamaban «Elegir» | Cada una dice cuál es |
| T5 | Media | La foto del certificado se subía a tamaño completo | Se achica antes de subir |
| Y4 | Media | En «Mis datos», tras un choque, el segundo intento pisaba lo que había cambiado otra persona | Vuelve a chocar hasta que se mire lo nuevo |
| T6 | Baja | No se podía cambiar un certificado con la solicitud sin resolver | Se puede |
| T7 | Baja | Un permiso por horas contaba como «Hoy no está» | Sólo cuentan los días completos |
| T8 | Baja | Los permisos en días corridos se titulaban en hábiles | Dicen corridos |
| T16, Y5 | Mejora | Con la letra al 200 % se cortaban botones y fechas | Crecen y se apilan |
| T9 | Mejora | La jefatura decidía sin saber quién más falta | Lo ve, y también cuándo vuelve la persona |
| T10 | Mejora | El último día se rellenaba solo con el primero | Se elige, y el botón dice qué falta |
| T11 | Mejora | El mecánico no tenía cómo llegar a sus vacaciones | Enlace en su app, sólo para la cuenta de la sesión |
| T12 | Mejora, previo | Un enlace ya usado decía «inválida», y para pedir otro mandaba siempre al administrador | Dice que la cuenta ya existe. Los trabajadores piden otra a RR. HH. |
| T13 | Mejora | Reintentar tras un corte daba un choque con la propia solicitud | Lleva a la que ya había entrado |
| T14 | Rendimiento | Cinco pantallas hacían 9 o 10 consultas sólo para saber si dejar entrar | 2 |
| T15 | Rendimiento | Pedir, resolver y ver una solicitud descargaban la librería de validación (zod) | Ninguna pantalla de `/mi` la descarga |

## Escritorio (`/rrhh`)

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| D3 | Media | Tras un choque, o si la decisión pasaba a RR. HH., la pantalla no se actualizaba | Se pone al día |
| D4 | Media | Al vaciar la página 2 decía «Estás al día» con 25 pendientes | Muestra la última página que existe |
| D5 | Media | Las cifras de arriba no calzaban con la lista a la que llevan | Cuentan lo mismo |
| D10, A4 | Media | El mismo ajuste de saldo enviado dos veces sumaba dos veces | Se guarda una |
| D6 | Baja | Al volver atrás, la búsqueda aparecía vacía con el filtro puesto | Se conserva |
| D7 | Baja | Para elegir un nacimiento había que retroceder mes a mes | Listas de mes y año |
| D8 | Baja | Al cambiar de motivo quedaba pegado el medio día anterior | Parte de cero |
| D9 | Baja | El error de «Editar ficha» quedaba fuera de la vista | Se ve |
| D11 | Baja | Si fallaba la carga de «Invitar por faena» no se podía reintentar | «Reintentar» |
| Consultas | Rendimiento | La ficha hacía 26 consultas y el calendario 12 | 17 y 4 |

## Ausencias, saldos y avisos

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| A2 | Media | La jefatura no se enteraba de lo que aprobaba o anulaba otra persona | Le llega el aviso |
| A3, S1 | Media | En tres motivos de salud se podía escribir un texto libre | El formulario y la base lo rechazan |
| V4 | Media | RR. HH. podía registrar un permiso sin motivo: no pedía certificado ni quedaba reservado | El motivo es obligatorio |
| A7 | Baja | Si fallaba una persona, las demás se quedaban sin aviso | El resto sigue y el registro lo dice |
| A8 | Baja | Quien ya no trabaja aparecía «Ausente hoy» | No aparece |
| A9 | Baja | Una tarde de vacaciones chocaba con un permiso de 9 a 10; cambiar a las mismas fechas se aceptaba; un duelo en vacaciones no decía qué hacer | Corregido en los tres |
| Y1 | Mejora | Al abrir una faena, los permisos ya aprobados en Talana salían con «Falta el certificado» | No se pide: allá lo presentaron |
| A5 | Mejora | Nadie insistía con una solicitud sin resolver | Un recordatorio si parte en tres días o menos |
| A6 | Mejora | Los avisos de término salían de a uno: 40 contratos eran 120 correos | Un correo al día con todos |

**A10, media, encontrado después de fusionar.** Al leer los roles de producción se vio que Paulette además administra el sistema. Quien está en ese caso no contaba como Recursos Humanos: los avisos les habrían llegado a todos los administradores. Por lo mismo, un administrador de contrato que también administre el sistema dejaba de recibir las solicitudes de su faena. Ahora cuenta el cargo, tenga o no además el rol de administrador. La auditoría no lo notó porque probaba a esas personas por separado.

## Traslado desde Talana

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| R2 | Media | Corregir la antigüedad en Chome daba cada mes una diferencia de saldo falsa | Se compara con la que tiene Talana |
| R3, Z9 | Media | Un choque entre Talana y Chome no avisaba, y el de una corrida cortada se perdía | Avisa, lleva a la corrida y pasa a la siguiente |
| R4 | Media | Una jefatura nueva que Chome no reconoce dejaba la anterior sin decirlo | Queda en la lista por resolver |
| Y2 | Media | Quien volvía a la empresa conservaba la antigüedad corregida de su contrato anterior | Rige la del contrato nuevo |
| Z11 | Media | Una diferencia de días progresivos enteros pasaba callada | Queda como diferencia |
| R5 | Baja | Lo que no se pudo guardar se podía dar por explicado | Se aplica otra vez |
| R6 | Baja | Una corrida cortada decía que no había cambiado nada | Dice que lo guardado vale |
| R7 | Baja | La limpieza semestral olvidaba qué comprobantes ya se habían dado por perdidos | Los conserva |
| R9, Y3 | Baja | Quien lleva años y no trae saldo partía en cero sin avisar | Queda pendiente hasta que alguien lo explica |
| R8 | Mejora | Una explicación puesta por error no se podía quitar | Se puede |

También se quitaron un guion, cuatro columnas y dos estados de envío que nadie usaba (migración 0442).

## Seguridad e invitaciones

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| S2 | Media | Si fallaba el reenvío de una invitación, la persona quedaba sin ningún enlace | Vuelve a valer el anterior |
| Z8 | Media, previo | Abrir la invitación con la sesión de otra persona llevaba al inicio de esa persona | Dice de quién es la sesión y deja registrarse |
| G3 | Media | Corregir el correo en la ficha no cambiaba el de ingreso, y nada lo decía | Lo cambia en las cuentas que sólo son de trabajador. En las demás, la ficha y «Mis datos» dicen con cuál se entra |
| P7 | Baja | Los roles creados a mano no podían entrar a lo propio | Entran. Si se les quita, se respeta |
| S3 | Baja | «La ingresó» delataba en parte que una ausencia era licencia | No se muestra a quien no puede saberlo |
| P6 | Baja | Suplencias ofrecía cuentas que sólo sirven para ver lo propio | No las ofrece |
| Z13 | Baja | El servidor aceptaba editar o ajustar el saldo de quien ya no trabaja | Lo rechaza |
| P5 | Rendimiento | Con cada carga de la bandeja, una cuenta sin ficha leía la lista de todos los trabajadores | Sólo la de quien decide sobre otros |

## Ingreso y registro

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| G1 | Media, previo | El bloqueo por intentos se mostraba como contraseña equivocada | Dice que es la conexión y que hay que esperar 15 minutos |
| Z7 | Media, previo | Enviar el ingreso antes de que cargara la página dejaba correo y contraseña en la dirección | No viajan ahí, y el envío se repite solo al cargar |
| Z3 | Media, previo | Sin conexión, el ingreso quedaba en «Ingresando...» sin fin | Dice que no hay conexión y conserva lo escrito |
| G10 | Media, previo | Con señal débil, el ingreso caía en la página de error del navegador | Dice qué pasó y conserva lo escrito y el destino |
| G11 | Media, previo | Lo mismo en la app del mecánico: recargaba sin decir nada | Igual |
| G8 | Media, previo | Repetir mal la contraseña borraba las dos | Se conservan |
| G9, Z2 | Media, previo | Un registro que sí había llegado terminaba en «Invitación inválida» o en el ingreso, sin explicación | Dice que la cuenta existe y por qué no entró |
| G12 | Baja, previo | «Recuperar contraseña» con un correo mal escrito no decía nada y lo borraba | Lo dice y lo conserva |
| G13 | Baja, previo | «¿La olvidaste?» era difícil de tocar en el teléfono | Área más grande |

## Formularios

| Id | Gravedad | Qué pasaba | Cómo quedó |
| --- | --- | --- | --- |
| V1 | Media | «Registrar ausencia» sin fechas contestaba en inglés | En español, corregido en la función compartida |
| V3 | Baja | Los años acreditados mal escritos borraban el dato sin avisar | Lo avisa |
| V2 | Baja | «Dos» en el ajuste de saldo contestaba en inglés | En español |
| Z4 | Baja | Reenviar una ficha ya guardada decía que otra persona la había cambiado | No choca |
| Z5 | Baja | En el teléfono, el rechazo de un certificado salía en un aviso que se va solo | Queda junto a lo que se envió |
| Z10 | Baja | Quien aprobó en la faena dejaba de enterarse si antes le cambiaban las fechas | Se entera |
| Z12 | Baja | A un permiso de Talana se le pedía certificado al cambiarlo | No |
| V5 | Mejora | Los errores aparecían de a uno | Se marca todo lo que falta |

## Pruebas y limpieza

- **P1, P2:** faltaban pruebas de lo que se oculta de una ausencia reservada, de quién puede aprobar qué y de los límites de fechas. Agregadas.
- **P4:** una prueba de documentos dependía del orden en que corrían las demás. Corregida.
- **P8:** apagar el traslado hacía que la revisión de salud diera por caída la tarea de comprobantes. Ahora anota que corrió.
- **Z14, previo:** una prueba de «Mis notas» de Mantención vencía el 27 de diciembre de 2026 y desde ese día falla también en `main`. Corregida en esta rama.
- Se quitaron piezas repetidas: dos selectores propios que hacían lo mismo que `OptionSelect`, una sección que repetía `Section`, la regla de choque escrita dos veces, y la búsqueda y la paginación del servidor que la lista de personas no usaba.

Alteraciones que ninguna prueba notaba, antes y después:

| Código | Antes | Ahora |
| --- | --- | --- |
| Quién ve, quién resuelve y consultas | 92 de 391 | 23 |
| Traslado | 173 de 664 | 19 de 657 |
| Servicios de RR. HH. | 279 de 669 | cerca de 56 |
| Cálculo y formularios | 56 de 371 | 24 |

Las que quedan no cambian el resultado: son atajos, filtros que se repiten más adelante y candados que PGlite no puede ejercitar.

## Rendimiento

Las consultas se contaron con los datos de prueba. El peso es el JavaScript comprimido de la primera carga, medido en el build de producción.

| Pantalla | Antes | Ahora |
| --- | --- | --- |
| Ficha de una persona | 26 consultas | 17 |
| Calendario de ausencias | 12 consultas | 4 |
| Entrada a cinco pantallas de `/mi` | 9 o 10 consultas | 2 |
| `/mi/pedir`, primera carga | 266 KB | 234 KB |
| `/mi/solicitudes/[id]`, primera carga | 228 KB | 197 KB |

El primer intento de sacar zod del teléfono sólo alcanzó a las pantallas de la jefatura. Se vio al medir el build: seguía en «Pedir» y en el detalle de una solicitud. Una de las puertas era `ConfirmDialog`, que usa toda la plataforma, así que otras 32 rutas también dejaron de descargarlo (de 215 a 183).

`lib/__tests__/client-server-boundary.test.ts` sigue los imports de cada pantalla del teléfono y falla, con la cadena completa, si alguna vuelve a llegar a zod.

## Se dejó así a propósito

- **Secretaría y Prevención ya no pueden vincular una cuenta con una ficha.** Vincularlas abre el saldo, los documentos y el equipo de esa persona. Lo hacen quien administra administradores y RR. HH.
- **Sesión vencida con un formulario abierto (Y6, previo).** Sale un mensaje general en vez de pedir que se entre de nuevo. Lo escrito se conserva. Es de una pieza que usa toda la plataforma: conviene corregirlo aparte.
- **La bandeja de trabajo no se apaga con el módulo (S4, previo).** Es así con todos los módulos: si se apaga Recursos Humanos con solicitudes sin resolver, siguen apareciendo ahí.
- **Z6.** Si falla una segunda lectura interna del ingreso, aparece la página de error de Auth.js. No se logró que pasara sin forzarlo.

## Decisiones

Tomadas el 27 de diciembre:

1. **Límite de intentos: 20 por conexión y 5 por cuenta.** Con 5 por conexión, los errores de unos pocos dejaban 15 minutos sin entrar a todos los del mismo wifi. Rige al entrar, al crear la cuenta y al recuperar la contraseña. La recuperación, que sólo contaba por conexión, cuenta ahora también 5 por correo: subir el límite no puede servir para llenarle el buzón a alguien.
2. **Corregir el correo en la ficha cambia también el de ingreso,** sólo en cuentas que no tienen más que el rol `trabajador`. Conservan su contraseña y se cierran las sesiones y los enlaces de recuperación que tenían abiertos. No alcanza a las cuentas con otro rol ni al correo que llega corregido desde Talana: ésos los cambia TI.
3. **Fusionar a `main`.** Subirla hace correr la CI y no despliega nada. También lleva la corrección de Z14: sin ella, esa prueba hace fallar la CI de `main` desde el 27 de diciembre.

Pendiente, para Recursos Humanos y Legal:

4. **Cuatro dudas legales:** si el sábado cuenta en los permisos de los arts. 66, 195 y 207 bis; si el del art. 66 bis se limita a una vez al año; cómo se trata el primer año de feriado (art. 67); y si un duelo suspende vacaciones ya aprobadas.

## Verificación

| Qué | Resultado |
| --- | --- |
| Tipos y lint | Sin errores |
| Pruebas rápidas, todas | 32.067 pasan. Fallan 3 de peajes (`facturas-isa.test.ts`), por tiempo agotado: en este Mac ese archivo también falla en `main` |
| Pruebas con PGlite, todas | 8.846 pasan, ninguna falla |
| Concurrencia contra Postgres real | 36 archivos, 308 pruebas, todas pasan |
| Recorridos en navegador (E2E) con build de producción | 49 de 49 en Chromium, iPhone y Android emulados. Tras el último cambio, 19 de 19 en Chromium y Android |
| Simulador | 768 partidas sin diferencias |
| Migraciones | Cadena completa hasta la 0442, sin cambios de esquema pendientes |
| Pantallas y diálogos | 80 revisados, sin faltas de accesibilidad (axe) ni desbordes |

Las suites completas y las de Postgres real se corrieron sobre el código final (`da7524c22`). Dos pasadas completas anteriores habían encontrado una falla causada por la rama y la prueba vencida de Z14: las dos están corregidas.

Los dos cambios decididos después, límite de intentos y correo de ingreso, se probaron aparte: tipos, lint, 2.558 pruebas en los 208 archivos que usan lo que tocaron, y 21 recorridos en Chromium y Android. De 16 alteraciones a propósito, las pruebas notaron todas. El caso del wifi compartido se repitió en el navegador: cinco personas se equivocan una vez y la sexta entra.

Con Talana real, sólo consultas: los saldos de las 103 personas con contrato vigente calzan, y repetir el traslado no cambia nada. Calzan también al 10 de febrero y al 30 de junio de 2027, salvo los progresivos de 4 personas en junio: les faltan los años acreditados que RR. HH. tiene que completar.

La CI de `main` pasó completa sobre la fusión (`44828b880`).

## Límites

- Se usó un teléfono emulado y WebKit de escritorio, no un teléfono físico.
- Los contactos de Talana se guardaron enmascarados. El modo «reales» sólo se probó con datos inventados.
- No se envió ninguna invitación real.
- Producción se revisó después de fusionar, sólo con consultas. La llave `PREVENTION_DATA_ENCRYPTION_KEY` es válida, la última prueba de correo desde ahí (18 de diciembre) salió bien y no hay roles hechos a mano. Falta darle a Paulette el rol `gerente_legal_rrhh`.
- Teléfonos mínimos: iPhone con iOS 16.4 o Android con Chrome 111. Con uno más viejo se pide a través de RR. HH.
- Volver a la imagen anterior es seguro sólo mientras no se haya invitado a nadie: esa versión no conoce el rol `trabajador`.
