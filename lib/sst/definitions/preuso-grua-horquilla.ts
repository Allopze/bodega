import type { ChecklistDefinition, ChecklistSection } from '../types'
import { PREUSO_OBSERVATIONS_SECTION, chequeo, datosEquipoSection, preusoDefinition } from './preuso-izaje-common'

/**
 * Chequeo preuso de grúa horquilla (Tanda 3, CTL-01 y CTL-03). Ítems vitales (daño
 * fatal): horquillas y seguro del tablero, cadenas y mástil, frenos y dirección.
 */
export const PREUSO_GRUA_HORQUILLA_SECTIONS: ChecklistSection[] = [
  datosEquipoSection(),
  {
    id: 'documentos_horquilla',
    title: '1. Documentos y operador',
    description: 'La autorización del operador y la placa de capacidad son exigencia del mandante [MANDANTE] o buena práctica [BP].',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('operador_autorizado', 'El operador está autorizado por la empresa para operar esta grúa horquilla.', 'grave'),
      chequeo('placa_capacidad', 'Placa de capacidad legible y a la vista del operador.', 'grave'),
    ],
  },
  {
    id: 'levante_horquilla',
    title: '2. Horquillas, mástil y cadenas',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('horquillas', 'Horquillas sin grietas, deformaciones ni desgaste excesivo, con su seguro de posición.', 'fatal'),
      chequeo('cadenas_mastil', 'Cadenas de levante y mástil sin eslabones alargados, fisuras ni juego excesivo.', 'fatal'),
      chequeo('tablero_proteccion', 'Tablero de protección de la carga completo y firme.', 'grave'),
      chequeo('techo_protector', 'Techo protector del operador sin daños.', 'grave'),
    ],
  },
  {
    id: 'mecanica_horquilla',
    title: '3. Frenos, dirección y energía',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('frenos', 'Frenos de servicio y de estacionamiento funcionando.', 'fatal'),
      chequeo('direccion', 'Dirección sin juego excesivo.', 'fatal'),
      chequeo('sistema_hidraulico', 'Sistema hidráulico sin fugas en mangueras ni cilindros.', 'grave'),
      chequeo('neumaticos', 'Neumáticos o ruedas sin cortes ni desgaste excesivo.', 'grave'),
      chequeo('bateria_gas', 'Batería o sistema de gas sin fugas, bien fijo y sin cables expuestos.', 'moderado'),
    ],
  },
  {
    id: 'cabina_emergencia_horquilla',
    title: '4. Puesto del operador y emergencia',
    countsForCompliance: true,
    hasActionCorrectiva: true,
    items: [
      chequeo('cinturon_seguridad', 'Cinturón de seguridad o retención del operador en buen estado.', 'grave'),
      chequeo('alarma_retroceso', 'Alarma de retroceso, bocina y baliza funcionando.', 'grave'),
      chequeo('luces', 'Luces funcionando.', 'moderado'),
      chequeo('extintor', 'Extintor vigente, cargado y accesible.', 'moderado'),
    ],
  },
  PREUSO_OBSERVATIONS_SECTION,
]

export const PREUSO_GRUA_HORQUILLA: ChecklistDefinition = preusoDefinition({
  code: 'preuso_grua_horquilla',
  title: 'Chequeo preuso de grúa horquilla',
  subtitle: 'Antes de operar: uno por equipo y por turno.',
  applicableTo: 'Supervisor o jefe de faena junto al operador, en la puerta del equipo, desde el teléfono. Aplicable a cada grúa horquilla de la faena.',
  objective: 'Verificar antes de operar las horquillas, el mástil, los frenos y la dirección de la grúa horquilla, y detener el equipo (NO OPERAR) ante una falla vital.',
  sections: PREUSO_GRUA_HORQUILLA_SECTIONS,
})
