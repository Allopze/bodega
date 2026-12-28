/**
 * El traslado en palabras: qué pasó y qué hacer. Lo usan la pantalla, el Excel y los avisos. Sin dependencias de servidor.
 */
import type { TransferEntity, TransferOutcome, TransferReason } from "./hr-snapshot"

export type TransferBlock =
  | "lista_incompleta" | "sin_contratos_activos" | "caida_de_personas" | "caida_de_vacaciones" | "caida_de_ausencias" | "caida_de_saldos"

/** `canAccept`: puede ser cierto, y entonces lo acepta una persona después de mirarlo en Talana. */
export const BLOCK_MESSAGES: Record<TransferBlock, { title: string; help: string; canAccept: boolean }> = {
  lista_incompleta: {
    title: "Talana respondió a medias: una de sus listas vino vacía, cortada o no se pudo leer.",
    help: "Vuelve a intentarlo en una hora. Si se repite, avisa a TI.", canAccept: false,
  },
  sin_contratos_activos: {
    title: "Talana no trajo ningún contrato activo.",
    help: "Entra a Talana y revisa que los contratos estén. Si están, avisa a TI.", canAccept: false,
  },
  caida_de_personas: {
    title: "Más de la cuarta parte de las personas dejó de tener contrato activo en Talana sin finiquito ni fecha de término.",
    help: "Revisa en Talana si de verdad salieron. Si es así, acéptalo y vuelve a intentarlo.", canAccept: true,
  },
  caida_de_vacaciones: {
    title: "Talana ya no trae más de la décima parte de las vacaciones que estaban en Chome.",
    help: "Seguir las anularía en Chome. Revisa en Talana si de verdad se borraron. Si es así, acéptalo y vuelve a intentarlo.", canAccept: true,
  },
  caida_de_ausencias: {
    title: "Talana ya no trae más de la décima parte de los permisos y licencias que estaban en Chome.",
    help: "Seguir los anularía en Chome. Revisa en Talana si de verdad se borraron. Si es así, acéptalo y vuelve a intentarlo.", canAccept: true,
  },
  caida_de_saldos: {
    title: "Talana dejó de entregar el saldo de vacaciones de más de la cuarta parte de las personas.",
    help: "Revisa los saldos en Talana. Si es correcto, acéptalo y vuelve a intentarlo.", canAccept: true,
  },
}

/** «Faltan 30 de 103.» */
export const missingText = ({ missing, before }: { missing: number; before: number }) => `Faltan ${missing} de ${before}.`

/** `passing`: no hay nada que arreglar, basta con intentarlo otra vez. */
interface TransferError { title: string; help: string; passing?: true }

const STRANGE_ANSWER: TransferError = { title: "Talana respondió algo que Chome no entiende.", help: "Avisa a TI." }

const ERRORS: Record<string, TransferError> = {
  TALANA_NOT_CONFIGURED: { title: "Falta la clave de Talana.", help: "La guarda TI en Administración › Sincronización Talana." },
  TALANA_AUTH_FAILED: { title: "Talana rechazó la clave.", help: "La cambia TI en Administración › Sincronización Talana." },
  TALANA_RATE_LIMITED: { title: "Talana limitó las consultas.", help: "Espera 10 minutos y vuelve a intentarlo.", passing: true },
  TALANA_TIMEOUT: { title: "Talana no respondió a tiempo.", help: "Vuelve a intentarlo más tarde.", passing: true },
  TALANA_HTTP_ERROR: { title: "Talana no respondió bien.", help: "Vuelve a intentarlo más tarde.", passing: true },
  TALANA_BAD_RESPONSE: STRANGE_ANSWER,
  TALANA_FOREIGN_NEXT_URL: STRANGE_ANSWER,
  HR_VACATIONS_CHANGING: { title: "Alguien estaba aprobando vacaciones en Talana mientras se leían.", help: "Vuelve a intentarlo.", passing: true },
  HR_RUN_ABANDONED: { title: "Se cortó antes de terminar.", help: "Vuelve a intentarlo.", passing: true },
  HR_NO_SIGNER: {
    title: "Nadie en Recursos Humanos tiene una cuenta a cuyo nombre guardar los comprobantes.", help: "La crea TI en Administración › Usuarios.",
  },
}

export function transferError(code: string | null): TransferError {
  return (code && ERRORS[code]) || { title: "Algo falló en Chome.", help: "Vuelve a intentarlo; si se repite, avisa a TI.", passing: true }
}

export function transferErrorMessage(code: string | null): string {
  const { title, help } = transferError(code)
  return `${title} ${help}`
}

export const ENTITY_LABELS: Record<TransferEntity, string> = {
  persona: "Persona", contrato: "Contrato", saldo: "Saldo de vacaciones", vacaciones: "Vacaciones", ausencia: "Permiso o licencia",
  comprobante: "Comprobante",
}

/** Nombre corto del motivo y qué hacer con él. */
export const REASON_MESSAGES: Record<TransferReason, { label: string; help: string }> = {
  sin_trabajador: {
    label: "No está en Chome",
    help: "Tiene contrato en Talana, pero no hay un trabajador con su RUT. Créalo en Trabajadores.",
  },
  rut_invalido: { label: "RUT inválido", help: "Corrige su RUT en Talana." },
  rut_repetido: { label: "RUT repetido", help: "Dos fichas llevan ese RUT, en Talana o en Trabajadores. Corrige el que esté mal, o deja una sola." },
  rut_cambiado: {
    label: "Su RUT cambió en Talana",
    help: "En Chome sigue con el anterior. Corrígelo en Trabajadores y, si quedó dos veces, deja una sola.",
  },
  persona_desconocida: { label: "No vino en la lista de personas", help: "Talana trae sus contratos o ausencias, pero no su ficha. Revísala allá." },
  dato_ilegible: { label: "No se pudo leer", help: "Le falta un dato, no dice de quién es o Talana la entrega con error. Ábrela en Talana y complétala." },
  tipo_desconocido: { label: "Tipo que Chome no conoce", help: "Talana usa un tipo que no estaba. Avisa a TI para agregarlo." },
  estado_desconocido: { label: "Sin resolver en Talana", help: "No está aprobada ni rechazada. Resuélvela en Talana." },
  saldo_repetido: { label: "Saldo repetido", help: "Talana entrega dos saldos de la misma persona. Revísalo allá." },
  error_al_guardar: { label: "No se pudo guardar", help: "Aplica el traslado otra vez, o espera al de mañana. Si se repite, avisa a TI." },
  cambio_manual_en_chome: { label: "Cambió en los dos lados", help: "Quedó lo de Chome. Si lo correcto es lo de Talana, corrige su ficha." },
  dias_distintos: { label: "Días contados distinto", help: "Quedaron los de Talana, que son los que descontó. Si están mal, corrígelos allá." },
  saldo_distinto: {
    label: "Saldo distinto",
    help: "El tiempo trabajado y las vacaciones tomadas no explican el saldo de Talana. Suele ser un ajuste hecho en un solo lado.",
  },
  saldo_ausente: {
    label: "Talana no trajo su saldo",
    help: "Revísalo allá. Mientras tanto vale el último que se leyó. Si nunca hubo uno y lo explicas, parte en cero desde su contratación.",
  },
  solo_en_talana: { label: "Está sólo en Talana", help: "Tráela a Chome si corresponde, o anúlala en Talana." },
  solo_en_chome: { label: "Está sólo en Chome", help: "En Talana la borraron. Anótala allá otra vez, o anúlala en Chome si ya no va." },
  distinta_en_talana: { label: "No es igual en Talana", help: "Corrige la que esté mal: en Talana, o en Chome desde la ausencia." },
  sin_jefatura: { label: "Sin jefatura", help: "Elígela en su ficha. Sin ella, sus solicitudes las resuelve la faena." },
  jefatura_sin_contrato: {
    label: "Jefatura no reconocida", help: "La que figura en Talana no tiene contrato vigente o no está en Chome. Elige otra en su ficha.",
  },
  correo_empresa: { label: "Correo de la empresa", help: "Para invitarla hace falta un correo personal. Cámbialo en su ficha." },
  sin_correo: { label: "Sin correo personal", help: "Escríbelo en su ficha para poder invitarla." },
  saldo_sin_contrato: { label: "Saldo sin contrato", help: "Talana le guarda días a alguien que ya no trabaja. Revisa si falta su finiquito." },
  indefinido_con_termino: { label: "Indefinido con término", help: "Un contrato indefinido no lleva fecha de término. Corrígelo en Talana." },
  progresivos_sin_anios_acreditados: {
    label: "Faltan años acreditados",
    help: "Tiene días progresivos y su antigüedad no los explica. Escribe en su ficha los años con otros empleadores.",
  },
  progresivos_en_contra: {
    label: "Progresivos en contra",
    help: "Usó más días progresivos de los que tiene. Corrige en Talana el tipo de esas vacaciones o sus años acreditados.",
  },
  pasa_a_chome: { label: "Pasó a Chome", help: "Trabaja en una faena abierta: desde ahora pide sus ausencias en Chome." },
  vuelve_a_entrar: { label: "Volvió a entrar", help: "Su saldo de vacaciones es el del contrato nuevo. Lo del anterior quedó en la auditoría." },
  comprobante_no_disponible: {
    label: "Talana no lo entregó", help: "Se vuelve a pedir cada noche, hasta diez veces. Si sigue faltando, bájalo de Talana y súbelo en su ficha.",
  },
  comprobante_invalido: { label: "No es un PDF válido", help: "Ábrelo en Talana. Si está bien, bájalo y súbelo en su ficha." },
}

/** Qué pasó con lo que cambió sin problema. */
export const CHANGE_LABELS: Partial<Record<TransferOutcome, string>> = { creado: "Nuevo", actualizado: "Cambió", anulado: "Ya no está en Talana" }

/** Campos de la ficha y partes de una ausencia, como los nombra el detalle de un ítem. */
export const FIELD_LABELS: Record<string, string> = {
  personalEmail: "correo", mobile: "celular", phone: "teléfono", address: "dirección", commune: "comuna", birthDate: "nacimiento",
  nationality: "nacionalidad", seniorityOn: "antigüedad", priorYears: "años acreditados", manager: "jefatura",
  fechas: "fechas", tipo: "tipo", dias: "días", estado: "estado",
}
