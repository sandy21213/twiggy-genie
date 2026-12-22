import type { PrismaClient } from '@prisma/client'
import restaurants from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

export async function seed(db: PrismaClient) {
  await db.$transaction([
    db.restaurant.createMany({ data: restaurants, skipDuplicates: true }),
    db.dish.createMany({ data: dishes, skipDuplicates: true })
  ])
}
