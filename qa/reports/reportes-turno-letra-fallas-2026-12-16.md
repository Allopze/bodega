# Reportes de turno: bloques por tipo de equipo, resto de la letra y fallas (2026-12-16)

Rama `feat/reportes-turno-letra-fallas`, tres commits sobre `main` (`cb8de336b`):

- `89df848e5`: el acoplado, el ampliroll y las filas de cargador sólo aparecen si corresponden al
  tipo del equipo.
- `23ea4bc8e`: segunda lectura por página («detalle»): operador, área, control de mantención,
  observaciones y solucionado. Además, las observaciones se cruzan con las filas del papel.
- `c7fcb740a`: lo solucionado completa el comentario de una falla, y la cola deja de contar como
  «por revisar» las filas exclusivas en blanco.

Pedido del usuario: «si el report es de la H-14, es innecesario que salgan las opciones de
acoplado; el report debe automatizarse aún más, debe extraer la letra manuscrita y las fallas».

## Causa de lo del acoplado

La revisión ya ocultaba los bloques condicionales según el tipo del equipo, pero sólo si la
versión **aprobada** de la plantilla lo declara (`appliesToVehicleTypes`). Eso llegó con la v03, y
producción corre la v02 (según la memoria del proyecto; no se volvió a consultar producción). A
una grúa horquilla le salían Normal/Falla/N.A. del acoplado, del ampliroll y de rotor, garra,
link, orugas y balde. Un tachado de «no aplica» sobre garra y balde (papel de la H-16 del 04-12)
llegaba como dos fallas propuestas.

Ahora la carga de papeles usa los tipos de la definición vigente cuando la aprobada no los declara
(`sectionVehicleTypesOf`). Esos bloques no puntúan ni tienen ítems obligatorios en ninguna
versión, así que omitirlos no deja el reporte incompleto.

## Mediciones sobre los 56 papeles reales (`reports/`, fuera del repo)

| Qué | Resultado |
| --- | --- |
| Mosaico del encabezado tras el refactor | Idéntico byte a byte en las 56 páginas (sha256 antes y después) |
| Columna del acoplado usada (≥ 8 filas con marca) | En ninguna de las 56: como máximo 6 marcas sueltas |
| Páginas con observaciones escritas | 38 de 56 |
| Tinta del renglón vacío (operador o área) | Hasta 0,015: la «J» de un nombre del renglón de arriba baja hasta él |
| Tinta del área escrita más corta | 0,031. Umbral elegido: 0,02 |
| Renglones del encabezado no ubicados por el peine | 7 de 56, todas fotos torcidas. Ahí no se filtra por tinta |
| Preparar el mosaico del detalle | ~80 ms por página, entre 90 y 160 KB |

El recorte del detalle lleva los rótulos impresos dentro de cada pedazo. En una foto con la hoja
ondulada (20-11, pág. 2), la extrapolación desde la tabla se corre un renglón entero en el
encabezado y deforma la mitad izquierda del control de mantención.

## Verificación

- `npm run typecheck`: salida 0. ESLint de lo tocado: sin avisos.
- Vitest: 193 pruebas en verde.
  - `detail-read` (16 casos, con frases reales de los papeles).
  - `paper-reader-client` (23).
  - Revisión, cola y página de Reportes de turno (87).
  - Piezas puras de la carga (20).
  - El resto de `inspection-forms` (47), sin cambios de comportamiento.
- PGlite: 28/28.
  - `prevention-paper-header-reads-pglite` (13, 5 nuevos): lee las dos partes con un solo
    análisis, filtra por tinta, a una página con el encabezado ya leído sólo le lee el detalle,
    y devuelve a la cola sin gastar intento si el proveedor deja de atender.
  - `prevention-paper-intake-pglite` (15, 1 nuevo): el conteo de la cola.

### Navegador

Montaje:

- Base E2E desechable `bodega_e2e_letra` (:55432) y `next dev` en :3031.
- Plantilla **v02 aprobada**, recuperada de la historia del repo (`a4925c89a^`), como en
  producción.
- Grúas H-4, H-12, H-13, H-15 y H-16 (`grua_horquilla`) y un camión en «Faena E2E».
- Lector falso local con la API de llama-server. Responde, por la huella de cada mosaico, lo que
  dicen los papeles, transcrito a mano. **Ningún dato salió de la máquina.**
- Se subieron por la pantalla `Report De Equipos 07-12-2026.pdf` (4 páginas) y
  `report 23-11-2026.pdf` (7). El lector falso recibió exactamente los mosaicos calculados fuera de
  línea.

| Caso | Resultado |
| --- | --- |
| Cola mientras lee | «Leyendo la letra» hasta que terminan las dos lecturas |
| H-4 (07-12, pág. 2) | Llegan propuestos equipo, fecha, turno, área, operador, horómetros, 34 litros y observación, cada uno con «Leído del papel». Sólo «Estado del camión / maquinaria», sin acoplado ni bloques exclusivos |
| Falla de la H-4 | Tableros en Falla con el comentario «Código de falla = #522736-4». Cierre «Operativo con observaciones» |
| Registro de la H-4 con la v02 | INSP con las 19 filas comunes, ninguna respuesta en acoplado ni exclusivos, y el hallazgo abierto «Tableros de instrumentos. — Código de falla = #522736-4» |
| H-16 (07-12, pág. 3) | Área sin tinta: no se propone. Término vacío, con su aviso. La observación «problemas de arranque» queda en el texto: no es una fila |
| KPL-133 (07-12, pág. 1) | No está en la faena: «Se leyó «KPL-133», pero no calza». Al elegir un camión aparece el ampliroll, no las filas de cargador, y el acoplado queda plegado hasta «Mostrar la columna del acoplado» |
| H-15 (23-11, pág. 3) | Alarma de retroceso, que la grilla no decidió, se propone en Falla con su aviso. Carrocería en Normal se resalta: «Las observaciones dicen «vidrio trizado frontal»». Neumáticos en Falla: «Solucionado en el turno: Neumáticos 50%» |
| Conteo de la cola | Las grúas pasan de «6 filas por revisar» a 0 o 1 |
| Teléfono (390 px) | Cola y revisión sin desborde horizontal |
| Consola y red | Sin errores de consola ni respuestas ≥ 400 |

## Pendiente y riesgos

- **El detalle no se midió con un modelo real.** No se probó con el Qwen3-VL-2B local ni con
  Claude: la verificación usó transcripciones correctas. El encabezado se midió el 2026-12-10, el
  detalle no. Con el 2B local, el texto libre de observaciones y los nombres pueden llegar con
  errores. Todo llega como propuesta con «Leído del papel: confírmalo con la foto», pero conviene
  medir con las primeras páginas.
- Son **dos consultas por página**. Con el lector local, el tiempo de lectura casi se duplica; con
  un proveedor externo, el costo también. Con proveedor externo ahora sale el nombre del
  operador; el diálogo «Lector de letra» y `docs/deploy/LECTOR_MANUSCRITO.md` lo dicen.
- Con la v02, una página sin turno, área, término o alguna de las tres firmas sigue sin poder
  registrarse. Eso lo resuelve aprobar la v03, que no es parte de este cambio.
- La ficha de la inspección en Prevención no cambió: con la v02 sigue mostrando el acoplado sin
  responder.
- La cola sigue contando como falla una marca en un bloque exclusivo (el tachado de la H-16 en
  garra y balde), porque no sabe el tipo del equipo. La revisión de una grúa ya no la muestra ni
  la registra.
- Deploy sin migraciones. Lo que se lee va en `extraction.detail` de cada página. Las páginas
  pendientes con el encabezado ya leído se toman solas para leerles el detalle.
