# Talleres propios en Mantención: verificación (2026-12-17)

Rama `feat/talleres-propios`. El ambiente fue aislado:
- worktree `bodega-wt/talleres-propios`;
- build de producción con webpack, servido en `127.0.0.1:3110`;
- base `bodega_e2e_talleres` en la instancia `.pg-e2e` (:55432), armada con el fixture E2E (`e2e:setup`) y con la migración 0432 aplicada.

Producción no se tocó, salvo una consulta de solo lectura autorizada (ver más abajo).

## Puertas

| Qué | Resultado |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 |
| Vitest unitarias de `components/mantencion`, `lib/mantencion`, `app/(app)/mantencion`, `app/(print)/mantencion` | 3004 pruebas. Al principio fallaron 2 por una carrera en la prueba del diálogo «Nuevo taller», ya corregida; sola pasa 3/3 |
| PGlite afectadas (57 archivos que tocan talleres, OT, registros, catálogo o historial) + `db/schema-consistency` | 58 archivos, 1357 pruebas, todas en verde |
| `npm run db:verify-migrations`, `npm run db:generate` | 433 entradas verificadas; «No schema changes» |
| Revisión Sonnet (`revisor-mantencion`) y auditoría Opus (`auditor-critico`) | Sin hallazgos bloqueantes. Los arreglos están en la rama: nombre «Taller interno» reservado, prueba del ejecutor externo propio y aviso del taller desactivado al corregir |

## E2E (Playwright, Chromium headless 1259 de la caché)

| Spec | Resultado |
|---|---|
| `mantencion-7-talleres-propios` (nueva) | 4/4. En la primera corrida falló un localizador: el encabezado de una columna ordenable se llama «Ordenar por Tipo» |
| `mantencion-5-ot` | 8/8. El PDF de la OT necesita `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` en el Mac; sin esa variable falla por ambiente, no por la app |
| `notas-pedido-ciclo-consumo` | 4/4 |
| `notas-pedido` | 6/7. **Falla previa y ajena a esta rama**, explicada abajo |

**La falla de `notas-pedido`:** el paso 7 espera el texto viejo de la conformidad: «sin recibir (NP-… «…», sin resolver).». El commit `cd4b55dc1` (2026-12-14, MEC-CIE-1) lo cambió a «sin recibir: NP-…, sin resolver. Lo resuelve…» y no actualizó la spec. Esta rama sólo cambió «Interno» → «Propio» en esa spec.

## Recorrido en el navegador

Lo hizo una spec temporal que no se versiona. Las capturas `.png` quedan en esta carpeta, fuera de git.

1. **Catálogo.**
   - Alta de dos talleres propios con faena (Biodiversa, Cholguan); el diálogo pide Tipo, Faena y Nombre (`01`, `02`).
   - Se editó la faena de uno: «Sin faena» y vuelta a Cholguan (`03`).
2. **Ingreso desde el PC.**
   - La OT de un equipo de Biodiversa preselecciona el único taller propio de esa faena (`04`).
   - Elegir el de Cholguan muestra el aviso «… es de Cholguan y esta orden se ejecuta en Biodiversa …» sin bloquear (`05`).
   - Con «Sin taller (en la faena)» el aviso desaparece.
   - La ficha dice «Propio · <taller>» (`06`), y la base guarda `workshop_kind = interno` con el id y el nombre del taller.
3. **Catálogo con uso.** El taller que ya tiene una OT muestra «1 OT» y el Tipo deshabilitado con «El tipo no cambia: el taller ya tiene uso.» (`07`).
4. **App del mecánico, 390×844.**
   - «Propio» preselecciona el taller de la faena (`08`). El aviso de otra faena también aparece aquí (`09`).
   - Sin señal, el ingreso queda en el teléfono y el servidor sigue con la OT «asignada» (`10`).
   - Al volver la señal se sincroniza: OT «en_ejecucion» con el taller propio (`11`).
5. **Historial.**
   - «Hecho por» = «Propio · <taller>» deja las 2 OT, con «Hecho por: Propio · …» (`12`).
   - El Excel trae el encabezado «Taller o ejecutor» (no «… externo») y el nombre del taller en las filas y en los filtros aplicados.
6. **Consola.** Sin errores de consola en ningún paso; en el paso sin señal se toleran los errores de red esperados.

## Segunda pasada: talleres de faenas cerradas y Excel de OT

Dos puntos que habían quedado diferidos, en el commit `c4bdb3692`:

- Un taller propio cuya faena cerró deja de ofrecerse en el PC y en la app, y el servidor rechaza elegirlo de nuevo. Catálogos lo marca «Faena cerrada».
- El Excel de OT dice «Sin taller asignado» en vez de dejar la celda en blanco.

| Qué | Resultado |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 |
| Unitarias: `catalogs-workbench`, `ot-actions-dialogos`, `workshops` | 3 archivos, 74 pruebas |
| PGlite: `mantencion-catalog-admin`, `mantencion-work-orders`, `mantencion-sync-catalog`, `mantencion-sync` | 4 archivos, 184 pruebas. Incluye pruebas nuevas: el taller no se ofrece y el servidor lo rechaza; la corrección lo conserva con el motivo; el cierre de la faena cambia la versión del catálogo del teléfono; el Excel dice «Sin taller asignado» |
| E2E `mantencion-historial` | 9/9. Incluye «la búsqueda, el orden y la agrupación viajan en la URL», que falla en el CI de `main` (corrida 49933705070); con esta rama pasa en local |
| E2E `mantencion-7-talleres-propios` | 4/4 |
| E2E `mantencion-5-ot` | 8/8 |

Recorrido en el navegador con otra spec temporal (3/3, sin errores de consola). Se arma por SQL una faena con un taller propio:

1. Con la faena abierta, el ingreso desde el PC ofrece el taller y avisa que es de otra faena.
2. Se cierra la faena por SQL, como lo deja `setWorksiteActive`.
   - Catálogos muestra la fila «Activa» con su faena y la marca «Faena cerrada» (`13`). Al editarla, «Faena» la muestra como «(inactiva)».
   - «Corregir ingreso» de la OT que ya tenía ese taller lo conserva elegido, rotulado «(faena cerrada)» y con el aviso de otra faena (`14`).
3. En otra OT, la lista «Taller propio» ya no lo ofrece y solo queda «Sin taller (en la faena)» (`15`).

Detalle visto: un nombre de taller largo se corta en el selector y oculta el «(faena cerrada)» del final. Con nombres reales («Taller Cholguán (faena cerrada)») cabe.

## Producción (solo lectura, 2026-12-17)

Consulta dentro de `BEGIN READ ONLY … ROLLBACK`:
- **Talleres:** 10 talleres externos, todos sin uso (0 OT, 0 correctivas), y ningún nombre que choque con «Taller Cholguán», «Taller Biodiversa» o «Taller interno».
- **Faenas:** «Biodiversa» y «Cholguan - Arauco».
- **OT:** 5 en total, ninguna con taller, así que la 0432 no tiene filas que validar.
- **Migraciones:** aplicadas hasta la 0431.

## Lo que no se recorrió

- Safari y Chrome móvil reales (sólo Chromium de escritorio con viewport de teléfono).
- El PDF de la OT con un taller propio se generó en `mantencion-5-ot`, pero su contenido no se abrió a mano.
- El paso «recargar sin señal» de la app (ver `auditoria-vivo-ambiente-aislado`: `setOffline` impide recargar).
- El deploy y el alta real de Taller Cholguán y Taller Biodiversa en producción: los hace el usuario.
