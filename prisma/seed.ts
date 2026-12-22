import { PrismaClient } from '@prisma/client'
import { seed } from '../src/seed.js'

const db = new PrismaClient()
try {
  await seed(db)
  console.log(await db.restaurant.count(), 'restaurants,', await db.dish.count(), 'dishes')
} finally {
  await db.$disconnect()
}
