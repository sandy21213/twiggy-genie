import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { PrismaClient, Prisma } from '@prisma/client'
import { z } from 'zod'

const derive = promisify(scrypt)
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export const profile = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.string().trim().toLowerCase().pipe(
    z.enum(['peanut', 'tree_nut', 'soy', 'gluten', 'egg', 'shellfish', 'dairy'])
  )),
  city: z.string().trim().min(1).max(80),
  budget: z.number().int().positive().max(2147483647)
}).strict()

export const deliveryProfile = profile.extend({
  address: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional()
}).refine(p => (p.lat == null) === (p.lng == null), 'Provide both coordinates')

export const credentials = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(128)
}).strict()

export async function encode(password: string) {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt, 64) as Buffer
  return salt + '.' + key.toString('hex')
}

export async function verify(password: string, stored: string) {
  const [salt, hex] = stored.split('.')
  const key = await derive(password, salt, 64) as Buffer
  return timingSafeEqual(key, Buffer.from(hex, 'hex'))
}

export async function issue(db: PrismaClient, user: Prisma.UserCreateNestedOneWithoutSessionsInput) {
  const token = randomBytes(32).toString('base64url')
  await db.session.create({ data: {
    user, tokenHash: hash(token), expiresAt: new Date(Date.now() + 86400000)
  } })
  return { token }
}

export async function authenticate(db: PrismaClient, header?: string) {
  const token = header?.match(/^Bearer ([\w-]+)$/i)?.[1]
  if (!token) return null
  const session = await db.session.findUnique({
    where: { tokenHash: hash(token) }, include: { user: true }
  })
  return session && session.expiresAt > new Date() ? session.user : null
}

export async function revokeSession(db:PrismaClient,header?:string){
  const token  = header?.match(/^Bearer ([\w-]+)$/i)?.[1]
  if (!token)return null
  const session  = await db.session.deleteMany({
    where:{tokenHash:hash(token)}
  })
  return session.count > 0 ? true : false
}