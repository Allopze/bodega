import type { ChecklistDefinition, ChecklistItem } from '../types'
import { NORMALIZED_ONLY_SCORING } from '../scoring-policies'

/**
 * Chequeo rápido preuso — plan normativo, Tanda 3 (CTL-03).
 *
 * Diez ítems vitales que quien opera o supervisa verifica en la puerta del
 * equipo, desde el teléfono, antes de operar y en menos de un minuto. Es el
 * complemento corto del Reporte de Equipos (que transcribe el papel del turno):
 * una falla vital aquí deja el equipo en «No operar» en el mismo guardado.
 *
 * Criterio de buena práctica (no es cita legal): el art. 10 del DS 44 obliga a
 * controlar los riesgos del equipo; la lista y la criticidad de cada ítem son
 * una propuesta que Prevención debe confirmar. Con `danoPotencial: 'fatal'` el
 * ítem es «vital» (`isVitalItem`): su «No cumple» detiene el equipo.
 *
 * Una sola sección, un solo cierre: no tiene acta de cierre con firmas, porque
 * debe poder hacerse de pie junto al equipo. Cierra al declararse ejecutado
 * (`closesOnCompletion`); si levanta una falla vital, igual queda esperando
 * revisión porque la regla del hallazgo grave exige acción correctiva.
 *
 * Se programa con el mecanismo común (Programación, frecuencia diaria) sobre
 * cada equipo; no hay un programador propio.
 */
const ITEMS: ChecklistItem[] = [
  { id: 'frenos',            label: 'Frenos de servicio y de estacionamiento.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'direccion',         label: 'Dirección, sin holguras ni ruidos.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'neumaticos',        label: 'Neumáticos: presión, cortes y pernos de rueda.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'cinturon',          label: 'Cinturón de seguridad.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'fugas_hidraulicas', label: 'Fugas de aceite, combustible o sistema hidráulico.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'alarma_retroceso',  label: 'Alarma de retroceso.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'fatal' },
  { id: 'luces',             label: 'Luces y baliza.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'grave' },
  { id: 'extintor',          label: 'Extintor presente, con carga y sello.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'grave' },
  { id: 'espejos_camara',    label: 'Espejos y cámara de retroceso.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'grave' },
  { id: 'cabina',            label: 'Estado de la cabina: vidrios, puertas y acceso.', kind: 'cumple_nocumple_obs', required: true, danoPotencial: 'grave' },
]

export const CHEQUEO_RAPIDO_PREUSO: ChecklistDefinition = {
  code: 'chequeo_rapido_preuso',
  version: '01',
  revisionDate: '2026-12-09',
  tipo: 'seguimiento',
  title: 'Chequeo rápido preuso',
  subtitle: 'Diez puntos vitales del equipo, antes de operar.',
  legalFramework: [
    'DS 44',
    'Ley 16.744',
  ],
  applicableTo:
    'Quien opera el equipo o el supervisor de la faena. Aplicable a cada camión y maquinaria, al comenzar el turno y antes de operar.',
  objective:
    'Verificar en un minuto los puntos vitales del equipo y dejarlo en «No operar» si alguno falla, hasta que Mantención lo corrija y Prevención lo libere con firma.',
  frequencySuggested: 'Diaria, antes de operar.',
  evaluationCriteria:
    'Cada punto se evalúa como Cumple o No cumple. Una falla en frenos, dirección, neumáticos, cinturón, fugas o alarma de retroceso deja el equipo en «No operar» y abre la orden de trabajo correctiva.',
  closesOnCompletion: true,
  scheduleSkipsSundays: true,
  scoringPolicy: NORMALIZED_ONLY_SCORING,
  sections: [
    {
      id: 'chequeo_rapido',
      title: 'Puntos vitales',
      description: 'Revisa cada punto junto al equipo. Ante la duda, marca No cumple.',
      countsForCompliance: true,
      items: ITEMS,
    },
  ],
}
