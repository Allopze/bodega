/**
 * Invitar personas a la plataforma.
 *
 * `createUserInvitation` es el núcleo que comparten Administración › Usuarios y la invitación por faena de RR. HH.
 * La segunda fija el rol en `trabajador` en el servidor: quien la usa no elige permisos.
 */
import { and, eq, isNull, or, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { hrPeople, hrWorksites, roles, userInvitations, users, workerPositions, workers, worksites } from "@/db/schema"
import { safeActionMessage } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { generateInvitationToken, hashInvitationToken } from "@/lib/auth/bootstrap"
import { clientPortalAccountSql } from "@/lib/auth/client-portal"
import { isInvitationUsable, parseInvitationJson } from "@/lib/auth/invitations"
import { SELF_SERVICE_ROLE } from "@/lib/auth/self-service-accounts"
import { getAppBaseUrl, sendClientInvitationEmail, sendInvitationEmail } from "@/lib/email/smtp"
import { mayBeSamePerson, nameTokens } from "@/lib/hr/names"
import type { HrActor } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { HrError, hrCan } from "@/lib/services/hr/actor"

/* ── Núcleo compartido ───────────────────────────────────────────────────── */

export interface CreateUserInvitationInput {
  email: string
  name: string | null
  workerId: string | null
  roleIds: string[]
  worksiteAssignments: { worksiteId: string; isPrimary: boolean }[]
  expiresInDays: number
  invitedBy: { id: string; email?: string | null; name?: string | null }
  /** Persona de un mandante: el correo le habla del portal y no de la plataforma. Va el nombre del mandante. */
  portalOf?: string
}

export interface CreatedUserInvitation {
  invitationId: string
  inviteUrl: string
  expiresAt: string
  sent: boolean
  /** Por qué falló el envío; nulo si salió o si el correo no está configurado. */
  failure: string | null
}

/** Sin control de acceso: cada llamador valida antes permisos, alcance y techo de concesión. */
export async function createUserInvitation(input: CreateUserInvitationInput): Promise<CreatedUserInvitation> {
  const token = generateInvitationToken()
  const inviteUrl = `${getAppBaseUrl()}/registro?token=${encodeURIComponent(token)}`
  const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
  const invitationId = nanoid()
  const now = new Date().toISOString()

  await db.transaction(async (tx) => {
    // Una persona, una invitación viva: si antes se la invitó a otro correo, ese enlace deja de servir.
    const replaced = await tx.update(userInvitations)
      .set({ replacedAt: now, replacedByInvitationId: invitationId })
      .where(and(
        input.workerId
          ? or(eq(userInvitations.email, input.email), eq(userInvitations.workerId, input.workerId))
          : eq(userInvitations.email, input.email),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.cancelledAt),
        isNull(userInvitations.replacedAt),
      ))
      .returning({ sendCount: userInvitations.sendCount })

    await tx.insert(userInvitations).values({
      id: invitationId,
      email: input.email,
      name: input.name,
      workerId: input.workerId,
      tokenHash: hashInvitationToken(token),
      roleIdsJson: JSON.stringify(input.roleIds),
      worksiteAssignmentsJson: JSON.stringify(input.worksiteAssignments),
      invitedByUserId: input.invitedBy.id,
      expiresAt,
      lastSentAt: now,
      sendCount: Math.max(0, ...replaced.map((invitation) => invitation.sendCount ?? 0)) + 1,
    })
  })

  let sent = false
  let failure: string | null = null
  try {
    const mail = { to: input.email, inviteUrl, invitedByName: input.invitedBy.name }
    sent = (await (input.portalOf ? sendClientInvitationEmail({ ...mail, clientName: input.portalOf }) : sendInvitationEmail(mail))).sent
  } catch (error) {
    failure = safeActionMessage(error, "error desconocido")
  }

  await recordAudit({
    userId: input.invitedBy.id, userEmail: input.invitedBy.email ?? undefined,
    action: "create", entityType: "user_invitation", entityId: invitationId,
    newState: { email: input.email, workerId: input.workerId, roles: input.roleIds, expiresAt, smtpSent: sent },
  })

  return { invitationId, inviteUrl, expiresAt, sent, failure }
}

/**
 * Al corregir el correo de una persona, la invitación que salió al anterior deja de servir: pudo llegarle a otro.
 * Sólo toca la que fue a ese correo: una que Administración mandó a otra casilla sigue viva.
 */
export async function cancelInvitationsTo(
  tx: Tx, input: { workerId: string; email: string; userId: string | null; reason: string },
): Promise<void> {
  const cancelled = await tx.update(userInvitations)
    .set({ cancelledAt: new Date().toISOString(), cancelledByUserId: input.userId, cancelReason: input.reason })
    .where(and(
      eq(userInvitations.workerId, input.workerId),
      sql`lower(${userInvitations.email}) = ${input.email.trim().toLowerCase()}`,
      isNull(userInvitations.acceptedAt),
      isNull(userInvitations.cancelledAt),
      isNull(userInvitations.replacedAt),
    ))
    .returning({ id: userInvitations.id })
  for (const { id } of cancelled) {
    await recordAudit({ userId: input.userId, action: "cancel", entityType: "user_invitation", entityId: id, reason: input.reason }, tx)
  }
}

/**
 * El correo no salió: esa invitación no la tiene nadie, y la que había reemplazado vuelve a valer. Si aquélla fue a otro
 * correo, no: pudo llegarle a otra persona.
 */
async function undoInvitation(invitationId: string, email: string, userId: string): Promise<void> {
  const reason = "El correo no salió"
  await db.transaction(async (tx) => {
    await tx.update(userInvitations)
      .set({ cancelledAt: new Date().toISOString(), cancelledByUserId: userId, cancelReason: reason })
      .where(eq(userInvitations.id, invitationId))
    await tx.update(userInvitations).set({ replacedAt: null, replacedByInvitationId: null })
      .where(and(eq(userInvitations.replacedByInvitationId, invitationId), eq(userInvitations.email, email)))
    await recordAudit({ userId, action: "cancel", entityType: "user_invitation", entityId: invitationId, reason }, tx)
  })
}

/* ── Invitación por faena (RR. HH.) ──────────────────────────────────────── */

const PUBLIC_MAIL_DOMAINS = new Set([
  "gmail.com", "hotmail.com", "hotmail.es", "hotmail.cl", "outlook.com", "outlook.es", "outlook.cl", "live.com", "live.cl",
  "yahoo.com", "yahoo.es", "icloud.com", "proton.me",
])
const EXPIRES_IN_DAYS = 30

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase()

/**
 * El dominio de la empresa no está definido en el repo: se toma del correo de la cuenta que mira. Si esa cuenta usa un
 * correo público (gmail, hotmail…), no hay dominio y no se marca a nadie.
 */
export async function companyEmailDomain(userId: string): Promise<string | null> {
  const [account] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1)
  const domain = account?.email.includes("@") ? domainOf(account.email) : null
  return domain && !PUBLIC_MAIL_DOMAINS.has(domain) ? domain : null
}

export function isCompanyEmail(email: string, domain: string | null): boolean {
  return !!domain && domainOf(email) === domain
}

export type InvitableState =
  | "lista"
  /** Se puede volver a invitar: la anterior deja de servir. */
  | "ya_invitada"
  /** Hay una cuenta sin ficha con su nombre: invitarla podría darle una segunda cuenta. */
  | "posible_cuenta"
  | "invitada_por_admin"
  | "sin_correo"
  | "correo_empresa"
  | "correo_repetido"
  | "cuenta_sin_vincular"
  | "cuenta_desactivada"
  | "ya_tiene_cuenta"

export interface InvitableWorker {
  workerId: string
  name: string
  positionName: string | null
  email: string | null
  state: InvitableState
  /** Con `ya_invitada`: cuándo salió la última. */
  invitedAt: string | null
  /** Con `posible_cuenta`: nombre y correo de la cuenta parecida. */
  similarAccount: string | null
}

export interface InviteWorksite {
  id: string
  name: string
  /** Sus ausencias ya se piden en Chome. */
  open: boolean
}

const SKIP_REASONS: Record<Exclude<InvitableState, "lista">, string> = {
  ya_invitada: "Ya tiene una invitación vigente.",
  posible_cuenta: "Puede que ya tenga una cuenta.",
  invitada_por_admin: "La invitó Administración: el reenvío se pide ahí.",
  sin_correo: "No tiene un correo personal válido en su ficha.",
  correo_empresa: "Tiene un correo de la empresa. Anota su correo personal en la ficha.",
  correo_repetido: "Otra persona tiene el mismo correo.",
  cuenta_sin_vincular: "Su correo ya tiene una cuenta sin ficha. Pide a TI que la vincule.",
  cuenta_desactivada: "Su cuenta está desactivada. Pide a TI que la active.",
  ya_tiene_cuenta: "Ya tiene cuenta.",
}
/** Se invita sólo si quien invita vio el aviso y la marcó igual. */
const CONFIRMABLE: ReadonlySet<InvitableState> = new Set(["ya_invitada", "posible_cuenta"])

function requireInviter(actor: HrActor) {
  if (!hrCan(actor, "rrhh:people:manage")) throw new HrError("No tienes permiso para invitar personas.", "forbidden")
}

export async function listInviteWorksites(actor: HrActor): Promise<InviteWorksite[]> {
  requireInviter(actor)
  const rows = await db.select({ id: worksites.id, name: worksites.name, source: hrWorksites.absencesSource }).from(worksites)
    .leftJoin(hrWorksites, eq(hrWorksites.worksiteId, worksites.id))
    .where(eq(worksites.isActive, true))
    .orderBy(worksites.name)
  return rows.map((row) => ({ id: row.id, name: row.name, open: row.source === "chome" }))
}

/** Un correo enmascarado por el traslado (`a•••@…`) no llega a nadie. */
const usableEmail = (value: string | null) => {
  const email = value?.trim().toLowerCase()
  return email && /^[^\s@•]+@[^\s@•]+\.[^\s@•]+$/.test(email) ? email : null
}

async function workerRoleId(): Promise<string> {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, SELF_SERVICE_ROLE)).limit(1)
  if (!role) throw new HrError("Falta el rol de trabajador en el sistema. Avisa a TI.", "conflict")
  return role.id
}

export async function listInvitableWorkers(actor: HrActor, worksiteId: string): Promise<InvitableWorker[]> {
  requireInviter(actor)
  const rows = await db.select({
    workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName,
    positionText: workers.position, positionName: workerPositions.name, email: hrPeople.personalEmail,
  }).from(hrPeople)
    .innerJoin(workers, eq(workers.id, hrPeople.workerId))
    .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true)))
    .orderBy(workers.lastName, workers.firstName)
  if (rows.length === 0) return []

  const [roleId, domain, everyEmail, accounts, pending] = await Promise.all([
    workerRoleId(),
    companyEmailDomain(actor.userId),
    // El repetido puede estar en otra faena.
    db.select({ email: hrPeople.personalEmail }).from(hrPeople)
      .innerJoin(workers, eq(workers.id, hrPeople.workerId))
      .where(eq(workers.isActive, true)),
    db.select({
      workerId: users.workerId, email: users.email, name: users.name, isActive: users.isActive,
      // La persona de un mandante es de otra empresa: su cuenta no es la de un trabajador ni se le puede vincular.
      external: sql<boolean>`${clientPortalAccountSql()}`,
    }).from(users),
    db.select().from(userInvitations).where(and(
      isNull(userInvitations.acceptedAt), isNull(userInvitations.cancelledAt), isNull(userInvitations.replacedAt),
    )),
  ])
  const emailCount = new Map<string, number>()
  for (const person of everyEmail) {
    const email = usableEmail(person.email)
    if (email) emailCount.set(email, (emailCount.get(email) ?? 0) + 1)
  }
  const accountByWorker = new Map(accounts.map((account) => [account.workerId, account]))
  const accountByEmail = new Map(accounts.map((account) => [account.email.toLowerCase(), account]))
  const unlinked = accounts.filter((account) => account.isActive && !account.workerId && !account.external)
    .map((account) => ({ ...account, tokens: nameTokens(account.name) }))
  const usable = pending.filter((invitation) => isInvitationUsable(invitation))

  return rows.map((row) => {
    const name = `${row.firstName} ${row.lastName}`
    const email = usableEmail(row.email)
    const emailProblem: InvitableState | null = !email ? "sin_correo"
      : isCompanyEmail(email, domain) ? "correo_empresa"
      : emailCount.get(email)! > 1 ? "correo_repetido"
      : null
    const own = accountByWorker.get(row.workerId)
    const account = email ? accountByEmail.get(email) : undefined
    const invitation = usable.find((item) => item.workerId === row.workerId) ?? usable.find((item) => item.email.toLowerCase() === email)
    const invitedHere = invitation?.workerId === row.workerId
      && parseInvitationJson<string[]>(invitation.roleIdsJson, []).every((id) => id === roleId)
    const tokens = nameTokens(name)
    const similar = unlinked.find((item) => mayBeSamePerson(tokens, item.tokens))
    const state: InvitableState = own ? (own.isActive ? "ya_tiene_cuenta" : "cuenta_desactivada")
      : account ? (account.workerId || account.external ? "correo_repetido" : "cuenta_sin_vincular")
      : invitation && !invitedHere ? "invitada_por_admin"
      : emailProblem ?? (invitation ? "ya_invitada" : similar ? "posible_cuenta" : "lista")
    return {
      workerId: row.workerId,
      name,
      positionName: row.positionName ?? row.positionText,
      email,
      state,
      invitedAt: state === "ya_invitada" ? invitation!.lastSentAt ?? invitation!.createdAt : null,
      similarAccount: state === "posible_cuenta" ? `${similar!.name} (${similar!.email})` : null,
    }
  })
}

/** `confirmedIds`: a quiénes se marcó sabiendo que ya tenían invitación o que hay una cuenta con su nombre. */
export async function inviteWorkers(
  actor: HrActor, input: { worksiteId: string; workerIds: string[]; confirmedIds?: string[] },
): Promise<{ invited: number; skipped: Array<{ workerId: string; name: string; reason: string }> }> {
  requireInviter(actor)
  const worksite = (await listInviteWorksites(actor)).find((item) => item.id === input.worksiteId)
  if (!worksite) throw new HrError("Esa faena no está disponible. Elige otra.", "not_found")
  const roleId = await workerRoleId()
  const confirmed = new Set(input.confirmedIds ?? [])
  const [inviter] = await db.select({ email: users.email }).from(users).where(eq(users.id, actor.userId)).limit(1)

  const people = new Map((await listInvitableWorkers(actor, worksite.id)).map((person) => [person.workerId, person]))
  const skipped: Array<{ workerId: string; name: string; reason: string }> = []
  let invited = 0
  for (const workerId of new Set(input.workerIds)) {
    const person = people.get(workerId)
    if (!person) {
      skipped.push({ workerId, name: "Persona desconocida", reason: "No está en esta faena." })
      continue
    }
    if (person.state !== "lista" && !(CONFIRMABLE.has(person.state) && confirmed.has(workerId))) {
      skipped.push({ workerId, name: person.name, reason: SKIP_REASONS[person.state] })
      continue
    }
    try {
      const invitation = await createUserInvitation({
        email: person.email!,
        name: person.name,
        workerId,
        roleIds: [roleId],
        worksiteAssignments: [{ worksiteId: worksite.id, isPrimary: true }],
        expiresInDays: EXPIRES_IN_DAYS,
        invitedBy: { id: actor.userId, email: inviter?.email, name: actor.name },
      })
      if (invitation.sent) {
        invited += 1
        continue
      }
      await undoInvitation(invitation.invitationId, person.email!, actor.userId)
      skipped.push({ workerId, name: person.name, reason: "El correo no salió. Inténtalo más tarde o avisa a TI." })
    } catch (error) {
      // Sin el mensaje del error: los de la base traen el correo entre sus valores.
      logger.error("[rrhh:invite] no se pudo invitar", { code: (error as { code?: string }).code ?? null })
      skipped.push({ workerId, name: person.name, reason: "No se pudo crear la invitación. Inténtalo de nuevo." })
    }
  }
  return { invited, skipped }
}
