# Reportes de turno: operador, saliente y supervisor desde la lista de personas (2026-12-16)

Pedido: «el operador entrante, saliente y el supervisor no deben ser campos libres sino una lista
desplegable cuya primera opción sea la mejor coincidencia con los usuarios de la plataforma».

## Qué cambió

- En la revisión de una página (`/mantencion/reportes-turno/[pageId]`), los tres campos son una lista
  desplegable con búsqueda (el `Combobox` que usa el RE-20 para personas). Ya no se puede escribir
  un nombre: lo tecleado sólo busca.
- **La lista**: los trabajadores activos de las faenas que ve quien revisa (`workers`; los
  operadores no tienen cuenta, así que «usuarios» se tomó como las personas registradas en la
  plataforma) y las cuentas asignadas a la faena que no son ya uno de esos trabajadores. Es el
  mismo registro que usa Turnos de flota para sus operadores.
- **El orden**:
  - Operador entrante: lo más parecido a lo escrito en el papel, quienes operaron el equipo, la
    faena (operadores y conductores primero, cuentas al final) y las otras faenas.
  - Saliente: quienes operaron el equipo antes (el papel sólo trae su firma).
  - Supervisor: quienes firmaron como supervisor los últimos reportes de la faena, y después las
    cuentas.
- **Lo que llega elegido**: sólo el operador entrante, cuando lo leído se parece claramente a una
  persona. Bajo el campo se ve lo que se leyó, para compararlo con la foto. Si no calza con nadie,
  lo dice y pide buscarlo por nombre.
- **Lo que se registra**: el nombre de la persona en la plataforma. El formulario manda la clave y
  el servidor la resuelve contra la misma lista. Una clave fuera de la lista (otra faena fuera de
  alcance, un trabajador dado de baja) se rechaza y la página sigue pendiente.
- **Registro automático**: el operador leído tiene que calzar sin dudas con alguien de la faena
  (casi exacto y sin otro parecido). Antes bastaba con que el nombre apareciera en un reporte
  anterior. Las reglas pasan a `limpia/2026-12-16-personas`, así que las páginas pendientes se
  vuelven a evaluar.

## Archivos

- `lib/services/prevention-inspections/paper-intake-people.ts` (nuevo, puro): distancia
  entre lo escrito y cada persona, a quién proponer (`probable`) o registrar sin nadie
  (`strict`), y el orden de cada lista.
- `paper-intake.ts`:
  - `listIntakePeople` arma la lista y los supervisores recientes de la faena.
  - `resolveIntakePeople` pasa las claves a nombres al registrar.
- `paper-intake-form.ts`:
  - El estado guarda claves.
  - La propuesta inicial sale de lo leído.
  - El orden de cada lista y el aviso bajo el operador.
- `paper-intake-auto.ts`: la regla nueva del operador.
- `review-screen.tsx`: los tres `Combobox`. Se quitan los chips y el `datalist` de operadores.
- `actions.ts`: valida que lleguen claves (`w:`/`u:`), no nombres.

## Lo medido

Con las 15 lecturas de operador que Opus 5.5 alto erró en los 56 papeles reales, más 3 que leyó
bien. Se compararon contra un registro inventado con apellidos completos y homónimos parecidos, con
un script local fuera del repositorio porque los nombres son reales.

| | Correctas | Erradas |
| --- | --- | --- |
| Primera opción de la lista | 17 de 18 | 1 |
| Llega elegida (`probable`) | 16 | 0 |
| Registro sin nadie (`strict`) | 9 | 0 |

- La que falló fue «J.C. Medina», que en el papel dice «S.C.». Empató con el homónimo puesto a
  propósito, así que no llegó nadie elegido; la persona correcta fue la segunda opción.
- Probar también el orden «Apellido Nombre» emparejaba el nombre de pila con el segundo apellido de
  otra persona. Se quitó: en los 56 papeles el nombre siempre viene primero.

## Verificación

- **Unitarias** (14 archivos de la zona, 235 pruebas, en verde):
  - `paper-intake-people.test.ts` (nuevo): inicial cambiada, apellido mal leído, homónimos, otra
    faena, orden de las listas.
  - Formulario, registro automático, armado de respuestas y firmas, pantalla de revisión (elegir de
    la lista, nada escrito queda, saliente y supervisor viajan como claves).
- **PGlite** (34 en verde):
  - La revisión trae la lista sin el trabajador de otra faena fuera de alcance.
  - Al registrar, respuestas y firmas llevan los nombres de la lista, y el supervisor queda primero
    en la revisión siguiente.
  - Una clave de otra faena se rechaza y deja la página pendiente.
  - El registro automático registra con la operadora del registro de trabajadores y deja para
    revisar un nombre que no es de nadie.
- **Navegador** (`bodega_e2e_letra`, API de Anthropic falsa en `:18081`, operadores inventados;
  no salió nada a Anthropic):
  - «Tomas Bravo S.» llegó elegido como «Tomás Bravo Silva», con «En el papel se leyó…:
    confírmalo con la foto».
  - Un nombre inventado tecleado no queda.
  - Se registró con saliente y supervisor elegidos buscando por nombre. En la base quedaron
    «Tomás Bravo Silva», «Iván Cáceres Opazo» y «Jefe Faena E2E» en respuestas y firmas.
  - «T. Bravo» no eligió a nadie (Teresa y Tomás primeros) y lo dijo. El registro automático lo
    dejó para revisar con el motivo nuevo.
  - En otra página, el supervisor recién usado encabezó su lista.
  - A 390 px no hay desborde. Cero errores de consola y cero respuestas ≥ 400.
- `npm run typecheck` y lint de lo tocado: en verde.

## Pendiente y riesgos

- **No se miró el registro de trabajadores de prod.** Si los operadores no están cargados ahí (la
  nómina completa no se importó y la sincronización con Talana sigue en simulación), la lista no
  los trae y la página no se puede registrar hasta que alguien los registre en Trabajadores.
  Conviene revisarlo antes de desplegar.
- La lista incluye a las cuentas asignadas a la faena (bodega, compras…). Van al final en los
  campos de operador, pero están.
- Los reportes ya registrados conservan el texto que se tecleó. Desde ahora, el historial del
  equipo queda con los nombres de la lista.
- El formulario genérico de inspecciones en Prevención sigue con texto libre para estos campos.
  El pedido era la revisión de los reportes de turno.
- Deploy sin migraciones. Las páginas pendientes se vuelven a evaluar para el registro automático
  con la regla nueva.
