import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { clientPortalUsers, clients, userInvitations, users } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { getInvitationStatus, isInvitationUsable } from "@/lib/auth/invitations"
import { createPendingPasswordMarker, isPasswordSetupPending } from "@/lib/auth/password-setup"
import { clearUserRbacCache } from "@/lib/auth/rbac"
import { nanoid } from "@/lib/id"
import { createUserInvitation, type CreatedUserInvitation } from "@/lib/services/user-invitations"
import { invitePortalPersonSchema } from "@/lib/validation/client-portal"
import { ClientPortalError, invalidFields, issuesByField, type MandantesActor } from "./actor"
import { CLOSED_PORTAL_MESSAGE, listClientContracts, openClientName } from "./scope"
import { lastVisitByUser } from "./visits"

/**
 * Quién de cada mandante entra al portal.
 *
 * La cuenta nace junto con su vínculo al mandante, en la misma transacción y sin contraseña: nunca existe un momento en
 * que sea una cuenta interna. La invitación sólo sirve para que la persona defina su clave.
 *
 * Este servicio no revisa permisos (`mandantes:manage_access`, en las acciones), pero sí exige alcance global: quien
 * entra ve todos los contratos del mandante, también los de faenas que quien invita no alcanza.
 */

const INVITATION_DAYS = 14
const ENTITY = "client_portal_access"

export type PortalPersonStatus = "activa" | "invitada" | "vencida" | "sin_acceso"

export interface PortalPerson {
  userId: string
  name: string
  email: string
  jobTitle: string | null
  /** `vencida` = la invitación venció (o se anuló) antes de que creara su clave. */
  status: PortalPersonStatus
  lastVisitAt: string | null
}

export type InvitationOutcome = Pick<CreatedUserInvitation, "sent" | "inviteUrl">

function requireGlobal(actor: MandantesActor) {
  if (actor.worksites !== "all") {
    throw new ClientPortalError("Sólo quien ve todas las faenas puede dar acceso: la persona ve todos los contratos del mandante.")
  }
}

export async function listPortalPeople(clientId: string): Promise<PortalPerson[]> {
  return (await listPortalPeopleByClient([clientId])).get(clientId) ?? []
}

/** Las personas de cada mandante, por nombre. El que no tiene ninguna no está en el mapa. */
export async function listPortalPeopleByClient(clientIds: string[]): Promise<Map<string, PortalPerson[]>> {
  const rows = await db.select({
    clientId: clientPortalUsers.clientId, userId: users.id, name: users.name, email: users.email, isActive: users.isActive,
    hashedPassword: users.hashedPassword, jobTitle: clientPortalUsers.jobTitle,
  })
    .from(clientPortalUsers)
    .innerJoin(users, eq(users.id, clientPortalUsers.userId))
    .where(inArray(clientPortalUsers.clientId, clientIds))
    .orderBy(asc(users.name))
  const [visits, invitations] = await Promise.all([
    lastVisitByUser(rows.map((row) => row.userId)),
    db.selectDistinctOn([userInvitations.email]).from(userInvitations)
      .innerJoin(users, eq(users.email, userInvitations.email))
      .innerJoin(clientPortalUsers, and(eq(clientPortalUsers.userId, users.id), inArray(clientPortalUsers.clientId, clientIds)))
      .orderBy(userInvitations.email, desc(userInvitations.createdAt)),
  ])
  const invitationByEmail = new Map(invitations.map((row) => [row.user_invitations.email, row.user_invitations]))
  const byClient = new Map<string, PortalPerson[]>()
  for (const { clientId, isActive, hashedPassword, ...person } of rows) {
    const invitation = invitationByEmail.get(person.email)
    const status: PortalPersonStatus = !isActive ? "sin_acceso"
      : !isPasswordSetupPending(hashedPassword) ? "activa"
      : invitation && getInvitationStatus(invitation) === "pending" ? "invitada" : "vencida"
    byClient.set(clientId, [...(byClient.get(clientId) ?? []), { ...person, status, lastVisitAt: visits.get(person.userId) ?? null }])
  }
  return byClient
}

function sendInvitation(actor: MandantesActor, person: { email: string; name: string }, portalOf: string): Promise<CreatedUserInvitation> {
  return createUserInvitation({
    email: person.email, name: person.name, workerId: null, roleIds: [], worksiteAssignments: [],
    expiresInDays: INVITATION_DAYS, invitedBy: { id: actor.userId, email: actor.email, name: actor.name }, portalOf,
  })
}

export async function invitePortalPerson(actor: MandantesActor, input: unknown): Promise<InvitationOutcome> {
  requireGlobal(actor)
  const parsed = invitePortalPersonSchema.safeParse(input)
  if (!parsed.success) throw invalidFields(issuesByField(parsed.error))
  const person = parsed.data
  const portalOf = await openClientName(person.clientId)
  if ((await listClientContracts({ clientIds: [person.clientId], worksites: "all" }, { currentOnly: true })).length === 0) {
    throw new ClientPortalError("Este mandante no tiene contratos vigentes: no vería ningún equipo. Crea el contrato primero.")
  }

  const link = { clientId: person.clientId, jobTitle: person.jobTitle, invitedByUserId: actor.userId }
  const account = { name: person.name, hashedPassword: createPendingPasswordMarker(), isActive: true }
  const userId = await db.transaction(async (tx) => {
    // El correo es único: una segunda invitación simultánea al mismo no inserta y sigue por la cuenta que ya existe.
    const [created] = await tx.insert(users).values({ ...account, id: nanoid(), email: person.email })
      .onConflictDoNothing({ target: users.email }).returning({ id: users.id })
    const moved = created ? null : await accountToMove(tx, person)
    const id = created?.id ?? moved!.userId
    if (created) {
      await rejectIfInvitedToChome(tx, person.email)
      await tx.insert(clientPortalUsers).values({ ...link, userId: id })
    } else {
      const now = new Date().toISOString()
      await tx.update(users).set({ ...account, sessionsValidFrom: now, updatedAt: now }).where(eq(users.id, id))
      await tx.update(clientPortalUsers).set(link).where(eq(clientPortalUsers.userId, id))
    }
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: created ? "create" : "update", entityType: ENTITY, entityId: id,
      oldState: moved ? { clientId: moved.clientId, client: moved.clientName, access: false } : undefined,
      newState: { name: person.name, email: person.email, jobTitle: person.jobTitle, clientId: person.clientId, client: portalOf },
    }, tx)
    return id
  })
  clearUserRbacCache(userId)
  return sendInvitation(actor, person, portalOf)
}

/**
 * La cuenta de ese correo, si es de alguien a quien ya le quitaron el acceso en OTRO mandante: pasa a éste, sin clave.
 * Es la salida de haberla invitado al mandante equivocado. Las demás cuentas se rechazan diciendo por qué.
 */
async function accountToMove(tx: Tx, { email, clientId }: { email: string; clientId: string }) {
  const [account] = await tx.select({
    userId: users.id, isActive: users.isActive, clientId: clientPortalUsers.clientId, clientName: clients.name,
  })
    .from(users)
    .leftJoin(clientPortalUsers, eq(clientPortalUsers.userId, users.id))
    .leftJoin(clients, eq(clients.id, clientPortalUsers.clientId))
    .where(eq(users.email, email)).limit(1).for("update", { of: users })
  if (!account?.clientId) throw invalidFields({ email: "Ese correo ya tiene una cuenta en la plataforma" })
  if (account.clientId === clientId) {
    throw invalidFields({ email: account.isActive ? "Esa persona ya está en la lista" : "Esa persona ya está en la lista, sin acceso. Devuélveselo ahí" })
  }
  if (account.isActive) throw invalidFields({ email: `Ese correo ya es de alguien de ${account.clientName}: quítale el acceso allá primero` })
  return account
}

/** La invitación del portal reemplazaría a la otra sin que nadie lo note, y la cuenta ya no podría ser de Chome. */
async function rejectIfInvitedToChome(tx: Tx, email: string): Promise<void> {
  const invitations = await tx.select().from(userInvitations).where(sql`lower(${userInvitations.email}) = ${email}`)
  if (invitations.some((invitation) => isInvitationUsable(invitation))) {
    throw invalidFields({ email: "Ese correo tiene pendiente una invitación para trabajar en la plataforma. Un administrador tiene que cancelarla antes" })
  }
}

/** La persona, si es del portal. Nunca devuelve una cuenta de Chome. */
async function portalPerson(userId: string) {
  const [person] = await db.select({
    userId: users.id, name: users.name, email: users.email, isActive: users.isActive, hashedPassword: users.hashedPassword,
    clientId: clientPortalUsers.clientId, clientName: clients.name, portalIsOpen: clients.isActive,
  })
    .from(clientPortalUsers)
    .innerJoin(users, eq(users.id, clientPortalUsers.userId))
    .innerJoin(clients, eq(clients.id, clientPortalUsers.clientId))
    .where(eq(clientPortalUsers.userId, userId)).limit(1)
  if (!person) throw new ClientPortalError("Esa persona ya no está en la lista. Recarga la página.")
  return person
}

export async function resendPortalInvitation(actor: MandantesActor, userId: string): Promise<InvitationOutcome & { email: string }> {
  requireGlobal(actor)
  const person = await portalPerson(userId)
  if (!person.portalIsOpen) throw new ClientPortalError(CLOSED_PORTAL_MESSAGE)
  if (!person.isActive) throw new ClientPortalError("Esa persona no tiene acceso. Devuélveselo primero.")
  if (!isPasswordSetupPending(person.hashedPassword)) throw new ClientPortalError("Esa persona ya creó su contraseña. Si la olvidó, puede recuperarla desde el inicio de sesión.")
  return { ...(await sendInvitation(actor, person, person.clientName)), email: person.email }
}

/** Corta el acceso en la siguiente petición. La cuenta y su vínculo quedan (ver `db/schema/client-portal.ts`). */
export async function revokePortalAccess(actor: MandantesActor, userId: string): Promise<{ name: string }> {
  requireGlobal(actor)
  const person = await portalPerson(userId)
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    await tx.update(users).set({ isActive: false, sessionsValidFrom: now, updatedAt: now }).where(eq(users.id, userId))
    await tx.update(userInvitations)
      .set({ cancelledAt: now, cancelledByUserId: actor.userId, cancelReason: "Se le quitó el acceso al portal" })
      .where(and(
        sql`lower(${userInvitations.email}) = ${person.email.toLowerCase()}`,
        isNull(userInvitations.acceptedAt), isNull(userInvitations.cancelledAt), isNull(userInvitations.replacedAt),
      ))
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "cancel", entityType: ENTITY, entityId: userId,
      oldState: { name: person.name, email: person.email, client: person.clientName, access: person.isActive }, newState: { access: false },
    }, tx)
  })
  clearUserRbacCache(userId)
  return { name: person.name }
}

/** Le devuelve el acceso. Si nunca creó su clave, sale una invitación nueva: la anterior se anuló al quitárselo. */
export async function restorePortalAccess(actor: MandantesActor, userId: string): Promise<{ name: string; invitation: InvitationOutcome | null }> {
  requireGlobal(actor)
  const person = await portalPerson(userId)
  if (!person.portalIsOpen) throw new ClientPortalError(CLOSED_PORTAL_MESSAGE)
  await db.transaction(async (tx) => {
    await tx.update(users).set({ isActive: true, updatedAt: new Date().toISOString() }).where(eq(users.id, userId))
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "update", entityType: ENTITY, entityId: userId,
      oldState: { access: person.isActive }, newState: { name: person.name, email: person.email, client: person.clientName, access: true },
    }, tx)
  })
  clearUserRbacCache(userId)
  return { name: person.name, invitation: isPasswordSetupPending(person.hashedPassword) ? await sendInvitation(actor, person, person.clientName) : null }
}

/**
 * ¿Es la cuenta de un mandante a la que le quitaron el acceso? Lo pregunta el registro antes de guardar la clave: ningún
 * enlace devuelve el acceso, tampoco uno que se reenvió mientras se lo quitaban. Bloquea la cuenta para que usar el
 * enlace y quitar el acceso no se crucen.
 */
export async function isPortalAccessRevoked(tx: Tx, userId: string): Promise<boolean> {
  const [account] = await tx.select({ isActive: users.isActive }).from(users)
    .innerJoin(clientPortalUsers, eq(clientPortalUsers.userId, users.id))
    .where(eq(users.id, userId)).for("update", { of: users })
  return account?.isActive === false
}
