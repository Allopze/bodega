# Plan: adoptar las matrices de mantención aprobadas (2026-12-02)

Fecha: 2026-12-02. Estado: plan aprobado en sus decisiones, sin implementar.

## Origen

El usuario dejó 4 planillas en la raíz del repositorio y confirmó que son las pautas nuevas aprobadas:

- `Matriz_Mantencion_Camiones_300h_40000km (1).xlsx`
- `Matriz_Mantencion_Maquinaria_CAT_Tractores_300h.xlsx`
- `Matriz_Mantencion_Gruas_Rodantes_300h.xlsx`
- `Matriz_Mantencion_Ampliroll_Bateas_Carros (1).xlsx`

Cada punto de control trae un nivel:

| Nivel | Cuándo se hace | Horas | Km |
|---|---|---|---|
| A | En cada servicio | 300 h | 40.000 km |
| B | Cada 2 servicios | 600 h | 80.000 km |
| C | Cada 4 servicios | 1.200 h | 160.000 km |

Los niveles son acumulativos: el servicio B incluye A, y el C incluye A y B. Un punto «S» se revisa en cada servicio y se cambia según el seguimiento o el análisis de aceite.

Decisiones del usuario (2026-12-02):

1. **Unidades:** mandan las de la matriz.
   - KA-127, KA-128, KA-135, KA-136, KA-137, KPL-133 y KPL-134 pasan a horas.
   - KCH-130 y KCH-132 pasan a km.
2. **Cambio de ciclo:** las preventivas declaradas se re-anclan. Se conserva el hito y el servicio se fija según la pauta nueva, con fila en la historia del equipo y en la bitácora.
3. **Remolques (opción b):** los puntos de bateas y carros van en la preventiva del tracto o camión que los arrastra. Las bateas y los carros no entran a Mantención como equipos.
4. **Equipos que no están en ninguna matriz:** reciben la pauta de su tipo. Las camionetas, el minibús, la casa rodante y la station wagon no tienen matriz y siguen sin pauta.

Decisión de este plan: el filtro por característica se hace ahora y no en una segunda pasada. Prod tiene 0 registros nativos de Mantención, así que conviene cargar una sola vez la forma definitiva. Sin ese filtro, el checklist de un camión llegaría a unos 140 puntos marcados «No aplica».

## Estado de prod (lectura del 2026-12-02)

- **Pautas vivas.** Son 3, cíclicas, en versión 1 y con todo marcado:
  - maquinaria — horas: 300/600/900/1200, 37 ítems, 58 equipos;
  - camiones/tractos — km: 40/80/120 mil, 48 ítems, 22 equipos;
  - camiones/tractos — horas: 300/600/900, 48 ítems, 48 equipos.
- **Registros:** 0 en `mant_records`. Hay 43 fichas con lectura inicial.
- **Preventivas declaradas.** Las 7 son de Biodiversa:

  | Equipo | Hito declarado | Servicio | Servicio con el ciclo de 160.000 |
  |---|---|---|---|
  | KA-140 | 400.000 | 40.000 | 80.000 |
  | KA-141 | 400.000 | 40.000 | 80.000 |
  | KA-143 | 400.000 | 40.000 | 80.000 |
  | KCH-134 | 440.000 | 80.000 | 120.000 |
  | KCH-135 | 360.000 | 120.000 | 40.000 |
  | KCH-136 | 480.000 | 120.000 | 160.000 |
  | KCH-133 | sin hito (por confirmar) | 120.000 | queda por confirmar |

  Las 6 con hito cambian de servicio al pasar al ciclo de 160.000 y hay que re-anclarlas.
- **Tipos de equipo (`fuel_equipment_types`).** Batea y Carro tienen medidor `none` y quedan fuera de la incorporación a Mantención. Eso calza con la opción b.

## 1. Modelo de datos (migración 0408)

| Tabla | Columna nueva | Para qué |
|---|---|---|
| `mant_equipment_profiles` | `features text[] NOT NULL DEFAULT '{}'` | Características del equipo. El CHECK exige que cada valor sea del catálogo cerrado |
| `mant_schedule_items` | `detail text NULL` | Detalle del punto para ese tipo («Subchasis y bastidor del equipo», «Revisar nivel; cambiar según manual o análisis») |
| `mant_schedule_items` | `requires text[] NOT NULL DEFAULT '{}'` | Condición del punto. Vacío = siempre aplica; con valores = aplica si el equipo tiene **alguna** de esas características. El CHECK exige que sean del catálogo |
| `mant_schedule_brand_rules` | `note text NULL` | Especificación por marca (norma de aceite, scanner). Las 112 celdas no «Estándar» de la matriz de camiones |
| `mant_record_items` | `item_detail text NULL` | Detalle con que se firmó el punto, para el impreso y la hoja de vida |
| `mant_records` | `checklist_features text[] NULL` | Características con que se armó el checklist. Nulo = correctiva o registro anterior a 0408. El CHECK es el mismo catálogo |
| `mant_records` | `features_alert text NULL` | Aviso que ve jefatura: `features_outdated` o `features_missing`. Nulo = sin aviso |

La ficha al firmar (`equipment_snapshot.features`, dentro del JSON que ya existía) guarda las características del equipo en ese momento. Con eso, el aviso y su texto no cambian aunque la ficha se edite después.

Catálogo cerrado `MANT_EQUIPMENT_FEATURES`, en `lib/mantencion/features.ts`, con etiqueta en español:

| Grupo | Características |
|---|---|
| Equipo montado | `ampliroll`, `pluma`, `aljibe`, `recolector` |
| Camión | `tracto` (quinta rueda) |
| Combustible de grúa horquilla | `gas`, `diesel` |
| Tren de rodado | `orugas`, `ruedas` |
| Remolque arrastrado (opción b) | `remolque_batea`, `remolque_carro`, `semirremolque`, `acoplado`, `volteo`, `contenedor`, `forestal` |

Basta una lista «cualquiera de» por punto. Así se traduce cada condición de las matrices:

| Condición en la matriz | Requisito del punto |
|---|---|
| «Equipo montado» | `[ampliroll, pluma, aljibe, recolector]` |
| «Pluma» | `[pluma]` |
| «Tracto» | `[tracto]` |
| «Solo GAS» / «Solo DIESEL» | `[gas]` / `[diesel]` |
| «Solo ORUGAS» / «Solo RUEDAS» | `[orugas]` / `[ruedas]` |
| «Solo VOLTEO», «Solo SEMIRREMOLQUE», «Solo ACOPLADO», «Solo CONTENEDOR», «Solo FORESTAL» | la característica del mismo nombre |
| Columnas BATEA/CARRO con el mismo texto | `[remolque_batea, remolque_carro]` |
| Columnas BATEA/CARRO con textos distintos | dos puntos: uno `[remolque_batea]` y otro `[remolque_carro]`, cada uno con su detalle |
| Columna AMPLIROLL de la matriz de remolques | `[ampliroll]` |

«Si equipa» y «Si tiene cabina» no son condiciones. Quedan en el detalle y el mecánico marca N/A cuando no corresponde.

## 2. Lógica (`lib/mantencion`)

- **Snapshot (`MantScheduleSnapshot`):**
  - cada ítem gana `detail?: string` y `requires?: string[]`;
  - `brandRules` gana `note?: string`;
  - `buildScheduleSnapshot` (`lib/services/mantencion/schedule-versions.ts`) los llena;
  - los snapshots viejos sin estos campos siguen siendo válidos.
- **`checklistFor(schedule, intervalValue, brandId, features)`:**
  - un ítem con `requires` que no comparte ninguna característica con el equipo no entra;
  - `MantChecklistItem` gana `detail` y `brandNote`;
  - los 3 llamadores (`flow-lecture.ts`, `flow-record.ts`, `records-create-validate.ts`) pasan las características.
- **Características congeladas:**
  - el payload del registro lleva las características con que se armó el checklist, igual que la versión de la pauta;
  - el servidor valida contra esas características, que deben pertenecer al catálogo;
  - si el payload no las trae (app anterior o borrador anterior), el servidor arma el checklist con TODAS las características del catálogo, para que ningún punto se omita en silencio, y guarda la lista completa en `checklist_features` con el aviso `features_missing`. No usa las del perfil: el checklist de un borrador sin características es el de todas;
  - si el payload sí las trae y no son las de la ficha al firmar, el checklist sale de las del payload, se guarda y queda el aviso `features_outdated` con la diferencia («usó Ampliroll, que la ficha no tiene; la ficha tiene Gas, que no usó»). Jefatura lo ve en el detalle del registro y en el PDF, igual que las otras alertas;
  - así, un borrador hecho sin conexión no se rechaza si jefatura cambia las características mientras tanto;
  - el cliente es igual: si el equipo del catálogo no trae características, el checklist usa todas (`flow-env.ts`, `flow-lecture.ts`), y al reabrir un registro rechazado sin características el borrador vuelve sin mandarlas;
  - el registro guarda `item_detail`.
- **Sync de la app:** la fila del equipo del catálogo lleva `features`. `CATALOG_FORMAT` pasa de 10 a 11.
- **Ficha y asignación:**
  - `equipment-resolve.ts` y el guardado de «Editar» aceptan las características;
  - en la historia del equipo y en la bitácora queda el cambio, con la etiqueta en español;
  - la importación de equipos no se toca.

## 3. Datos: de las planillas a la carga

- **Las planillas se versionan** en `docs/mantencion/matrices-2026-12/`, con nombres sin espacios ni «(1)».
- **Generador** `scripts/generate-matrices-pautas.ts`:
  - lee con exceljs las hojas «Matriz Mantención» y «Pauta Lubricación»;
  - escribe `lib/services/mantencion/matrices-2026/data.generated.ts`, que también se versiona, para que la carga no dependa de exceljs ni de los xlsx en prod;
  - una prueba fija los totales: camiones 83 (61 A, 12 B, 8 C, 2 S), maquinaria 71 (51/7/6/7), grúas 78 (60/9/4/5) y remolques 53.
- **Pautas.** Son 10, cíclicas, con nombre «Pauta preventiva — …»:

  | Pauta | Unidad | Hitos | Contenido |
  |---|---|---|---|
  | Camiones y tractos — horas | h | 300/600/900/1.200 | Ver detalle abajo |
  | Camiones y tractos — km | km | 40/80/120/160 mil | Lo mismo que la de horas |
  | Camión pluma — horas | h | 300/600/900/1.200 | Ver detalle abajo |
  | Cargador | h | 300/600/900/1.200 | Puntos de su columna en la matriz de maquinaria, más lubricación L2/L3 de su tipo |
  | Excavadora | h | 300/600/900/1.200 | Igual, con su columna |
  | Bulldozer | h | 300/600/900/1.200 | Igual, con su columna |
  | Retroexcavadora | h | 300/600/900/1.200 | Igual, con su columna |
  | Minicargador | h | 300/600/900/1.200 | Igual, con su columna |
  | Tractor agrícola | h | 300/600/900/1.200 | Igual, con su columna |
  | Grúa horquilla | h | 300/600/900/1.200 | Columna GRÚA HORQUILLA de la matriz de grúas, más lubricación L2/L3 |

  - **Camiones y tractos.** Lleva los 83 puntos de la matriz de camiones, con los sistemas como grupos y las notas por marca. Además:
    - el grupo «Equipo ampliroll» (`[ampliroll]`);
    - el grupo «Remolque arrastrado», que reúne las columnas BATEA y CARRO;
    - el engrase L2/L3 de remolques.
  - **Camión pluma.** Lleva los puntos del camión, más la columna GRÚA PLUMA de la matriz de grúas y su lubricación L2/L3. La pluma va sin condición.
  - **Celdas por nivel:**
    - A aplica en los 4 hitos;
    - B aplica en el 2.º y el 4.º;
    - C aplica solo en el 4.º;
    - S aplica en los 4 hitos, con el detalle «revisar nivel; cambiar según seguimiento, manual o análisis».
  - **Lubricación:** L2 = A y L3 = C. L0 y L1 (10 h, 50 h, semanal) no se cargan y siguen en la hoja impresa «Check Lubricación».
  - **Columnas de la matriz:** «No aplica» en la columna del tipo = el punto no va en esa pauta. «Sí» = sin detalle. Cualquier otro texto pasa a ser el detalle.
  - **Claves de ítem estables:** prefijo de la pauta y N.º de la matriz, por ejemplo `cam-1.1`, `cam-amp-3.1`, `cam-rem-4.1b`, `crg-1.1`, `lub-1.1`.
- **Marcas.** Correspondencia de las columnas de la matriz con `mant_brands`:

  | Matriz | Catálogo |
  |---|---|
  | FORD | Ford Cargo |
  | FREIGHTLINER | Freightliner |
  | MERCEDES-BENZ | Mercedes |
  | VOLKSWAGEN | Volkswagen |
  | VOLVO | Volvo |
  | SCANIA | Scania |
  | MAN | MAN |
  | SINOTRUK | Sinotruk |

  La carga verifica que cada marca exista y se detiene si falta alguna.

## 4. Carga en prod (script de una vez)

`scripts/apply-matrices-pautas-2026-12.ts` usa un servicio en `lib/services/mantencion/matrices-2026/apply.ts`:

- `DRY_RUN=1` simula todo dentro de una transacción que se revierte;
- idempotente: una segunda corrida no cambia nada;
- carga de una sola vez: si la bitácora ya tiene una aplicación con cambios (`entity_type = 'mant_schedule_matrices'`), `--apply` se rechaza y pide `--force`; la simulación corre igual e informa «Ya aplicada el <fecha>»;
- candados: el advisory lock de la carga y `LOCK TABLE mant_equipment_profiles, mant_schedules IN SHARE ROW EXCLUSIVE MODE` antes de armar el plan;
- el script sale con código 2 mientras quede algo por decidir (pautas distintas, con borrador sin publicar o conservadas; equipos omitidos; datos por confirmar);
- actor `allopze@gmail.com`.

Orden:

1. **Seed de las 10 pautas.** Crea y publica la versión 1. La comparación es contra la **versión publicada**. Si lo publicado no es la matriz, la pauta queda «distinta»; si lo publicado sí lo es pero el borrador vivo tiene cambios sin publicar, queda «borrador sin publicar». Ninguna de las dos recibe equipos ni re-anclajes, y no se toca.
2. **Unidades de la decisión 1** con `setEquipmentUnit`, que conserva o asigna la pauta de la unidad nueva.
   - Pierden la lectura inicial en km: KA-127 (246.143), KA-135 (198.661), KA-136 (142.211) y KA-137 (160.344). Quedan sin lectura en horas hasta el primer registro o una carga de jefatura.
   - El informe lo deja dicho.
3. **Asignación por tipo** (`fuel_equipment_types`, por su **slug**: `camion`, `tracto`, `cargador`, `grua_horquilla`…, no por el nombre) con `assignEquipmentTx`. Los equipos con ficha cuyo tipo no tiene matriz («Camión 3/4», «Grúa», camionetas…) no cambian y se listan por tipo en el informe:

   | Equipo | Pauta |
   |---|---|
   | Camión o Tractocamión cuyo código empieza por KPL | Camión pluma — horas |
   | Otro Camión o Tractocamión | Camiones y tractos — su unidad |
   | Cargador | Cargador |
   | Minicargador | Minicargador |
   | Excavadora | Excavadora |
   | Bulldozer | Bulldozer |
   | Retroexcavadora | Retroexcavadora |
   | Tractor | Tractor agrícola |
   | Grúa horquilla | Grúa horquilla |
   | Camionetas y demás | Sin cambio |

   El cargador Volvo CR-50 entra a «Cargador» por tipo (decisión 4).
4. **Características iniciales, solo con lo que dicen las planillas:**
   - `tracto` en los tipo Tractocamión;
   - `pluma` en los KPL;
   - `ampliroll` en los 8 «Sí (EQUIPOS POR FAENA)»: KA-91, KA-108, KA-125, KA-138, KA-63, KA-120, KA-119 y KA-121;
   - `aljibe` en KA-90 y KA-72;
   - `recolector` en KA-59 y KR-22;
   - `gas` en H-1, H-2, H-10 y H-13;
   - `ruedas` en cargadores, minicargadores, retroexcavadoras, tractores y GR-09 (M322D);
   - `orugas` en las demás excavadoras y en los bulldozer.
   - **Quedan sin marcar**, en una lista para jefatura:
     - los KA de ampliroll «por confirmar»;
     - el combustible de H-4, H-12, H-14, H-15, H-16 y H-17;
     - qué remolque arrastra cada tracto o camión.
5. **Re-anclaje.** Cada perfil con `prior_preventive_milestone` recibe `prior_preventive_interval := serviceOfPoint(intervalos de la pauta nueva, hito, cyclic)`. Deja historia y auditoría con el motivo «Re-anclaje por cambio de ciclo (matrices 2026-12)». KCH-133 sigue por confirmar.
6. **Retiro de las 3 pautas actuales** con `deleteSchedule`, solo las que las matrices reemplazan y que quedan sin equipos. Cualquier otra pauta viva que no es de las matrices se conserva y se informa como «no prevista, se conserva» (con sus equipos, si los tiene). Una pauta vieja que todavía tiene equipos (p. ej. un «Camión 3/4» en camiones km) tampoco se retira.

Ensayo y ejecución:

- se ensaya sobre una copia del respaldo de prod en una base desechable, como con los hitos;
- en prod corre después del deploy (que corre el usuario) y del respaldo `pg_dump`, por bundle CJS y stdin.

## 5. Pantallas

- **Editor de pautas** (`components/mantencion/jefatura/pautas/`):
  - cada fila muestra el detalle y la condición como etiquetas;
  - se editan desde el menú del ítem: el detalle es texto y la condición es una selección múltiple del catálogo;
  - en las reglas por marca se edita la nota;
  - todo queda en borrador, que publica jefatura.
- **Ficha del equipo, «Editar»:** casillas de características, mostrando solo las que usa su pauta.
- **App del mecánico y registro desde el PC:**
  - el detalle va en una segunda línea del punto;
  - la nota de la marca se ve como texto secundario;
  - los textos ya están en español.
- **Excel de pautas (`export-schedules.ts`):** columnas Detalle, Aplica si y una nota por marca.
- **Impreso del registro y hoja de vida:** muestran el detalle firmado.
- **Panel y Looker:** sin cambios. Los conteos de ítems salen del checklist.

## 6. Pruebas (proporcionales)

- **Unitarias:**
  - `checklistFor` con características, detalle y notas;
  - snapshots viejos sin los campos nuevos;
  - totales del generador por nivel y por tipo;
  - re-anclaje con los 6 casos de prod.
- **PGlite:**
  - seed idempotente;
  - aplicación completa sobre un fixture: unidades, asignación por tipo, características, re-anclaje y retiro, con simulación sin escrituras;
  - registro con las características congeladas y rechazo de una característica fuera del catálogo;
  - `CATALOG_FORMAT` 11 en el sync.
- **Puertas:**
  - `npm run typecheck`, `npm run lint` y `npm run db:verify-migrations`;
  - solo las suites tocadas.
- **E2E:** el editor (detalle y condición) y «Editar» del equipo (características). Corren en un worktree desechable o en el CI.
- **Navegador** en `next dev` :3002 contra `bodega_dev`, después de aplicar el script ahí:
  - editor;
  - ficha;
  - registro preventivo de un camión con ampliroll en la PWA, con viewport móvil;
  - lo mismo en el PC;
  - Excel;
  - impreso;
  - consola y red limpias.

## 7. Ejecución

- **Dónde:** worktree `bodega-wt/matrices-pautas`, rama `feat/matrices-pautas-2026-12`, desde main.
- **Paquetes:**

  | Paquete | Qué incluye | Archivos | Depende de |
  |---|---|---|---|
  | **P1. Modelo y lógica** | Migración 0408, esquema, `features.ts`, snapshot, `checklistFor`, validación del registro, sync, ficha (servicio) | `db/`, `lib/mantencion/*`, `records-create-validate.ts`, `schedule-versions.ts`, `sync-*`, `equipment-*` | — |
  | **P2. Datos** | Generador, `data.generated.ts`, especificaciones de las 10 pautas y prueba de totales | `scripts/generate-matrices-pautas.ts`, `lib/services/mantencion/matrices-2026/` | Solo de la forma del §1 |
  | **P3. Carga** | `apply.ts`, script de una vez y PGlite | `lib/services/mantencion/matrices-2026/apply.ts`, `scripts/apply-*` | P1 y P2 |
  | **P4. Pantallas** | Editor, ficha, app/PC, Excel, impreso, E2E | `components/mantencion/**`, `app/(app)/mantencion/**`, `app/(print)/**`, `export-*` | P1 |

  - P1 y P2 corren en paralelo. P3 y P4 corren en paralelo después de P1.
  - Revisión final con Opus: integridad de la carga y del re-anclaje.
- **Deploy (lo corre el usuario):** lleva la migración 0408 y no necesita `db:sync-rbac`. Después:
  1. respaldo;
  2. `DRY_RUN`;
  3. revisión del informe con el usuario;
  4. aplicación;
  5. segunda corrida sin cambios.

## 8. Para jefatura (datos, sin código)

- **Equipos de las planillas que no están en prod:** H-10 (FBKT-14), CR-20 (TJ-8507) y KRR-005 (JN-1409). Hay que decidir si se dan de alta.
- **Camiones con ampliroll:** confirmar los KA «por confirmar» y marcar la característica en su ficha.
- **Combustible de las grúas horquilla:** H-4, H-12, H-14, H-15, H-16 y H-17.
- **Remolques arrastrados:** marcar en cada tracto o camión qué arrastra (batea o carro; semirremolque o acoplado; volteo, contenedor o forestal).
- **Lecturas iniciales en horas:** cargar las de KA-127, KA-128, KA-135, KA-136, KA-137, KPL-133 y KPL-134.
- **Hito de KCH-133:** confirmarlo en Registros.
- **Faenas:** 40 equipos tienen otra faena en la «Base Nov-2026». Se corrigen solo con «Trasladar equipos».

## Ajuste del 2026-12-02 (tarde): lo que confirman las planillas del repositorio

Se cruzaron los pendientes de jefatura con el consolidado de mantención 28-11, el consolidado de combustible, mantención e inspección del 20-11, el inventario 17-11, trazabilidad, las lecturas propuestas 30-11 y el reporte diario en papel de Santa Fe. Decisión del usuario: dejar en km los que nunca tuvieron horómetro y sumar a la carga lo confirmado.

- **Unidades:** KA-127, KA-135 y KA-137 siguen en km. Todas sus lecturas (Copec, GPS y formularios) son km, y la matriz había «asumido» horas.
- **Lecturas iniciales en horas:**
  - KA-128: 2.986 h al 23-11, del formulario de Cholguán.
  - KPL-133: 6.638 h al 09-11, del reporte diario.
  - KPL-134: 1.552 h al 09-11, del reporte diario.
- **Ampliroll:** se suman 16 camiones con trabajos hechos al equipo ampliroll o con hallazgos en «Sistema ampliroll» de la inspección diaria:
  - KA-107, KA-110, KA-112, KA-122, KA-123, KA-124, KA-136;
  - KA-140, KA-141, KA-142, KA-143, KA-145;
  - KA-86, KA-80, KA-75, KA-13.
  - Más los 7 «muy probables» de Cholguán (decisión del usuario): KA-111, KA-115, KA-79, KA-82, KA-81, KA-128, KA-139. Tienen equipo hidráulico con cajas, rodillos, gancho de caja y caja de válvulas.
- **Gas:** H-12, H-14, H-15 y H-16. Hay trabajos de bujías, GLP y distribuidor, y el TCM FG30T3C trae cambio de bujías en su cronograma.
- **Remolques:**
  - Los 11 tractos llevan batea semirremolque con volteo. KCH-133 a KCH-136 se ven en las inspecciones diarias de Biodiversa; los demás, en sus mantenciones.
  - KA-136 y KA-140 a KA-143 llevan carro acoplado base contenedor (inspecciones de Biodiversa).
  - KA-80, KA-128 y KA-134 llevan carro acoplado, en sus mantenciones.
- **KCH-133:** con el ciclo de 160.000 su preventiva declarada calza en el hito 440.000. El proceso de hitos lo fija si corre después de la carga.
- **Ensayo** sobre la copia del respaldo de prod del 02-12:
  - 247 cambios, con 6 unidades (253 al sumar los 7 muy probables);
  - una segunda corrida forzada no cambia nada;
  - el proceso de hitos fijó KCH-133 en 440.000.
- **Pendientes para jefatura:** van en `PENDIENTES_JEFATURA_PAUTAS_2026-12-02.xlsx`, en la raíz del checkout y sin versionar, con la evidencia de cada caso:
  - 17 camiones por confirmar ampliroll (3 con equipo hidráulico de tipo no claro y 14 sin evidencia);
  - 51 camiones y tractos sin remolque marcado;
  - el combustible de H-4 y H-17;
  - las lecturas de KA-136, KCH-130 y KCH-132;
  - el alta de H-10.
