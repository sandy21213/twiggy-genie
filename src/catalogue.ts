import type { PrismaClient, User, Dish, Restaurant } from '@prisma/client'
import { z } from 'zod'

export const filters = z.object({
  cuisine: z.string().trim().min(1).optional(),
  veg: z.stringbool().optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxEta: z.coerce.number().int().positive().optional(),
  minSpice: z.coerce.number().int().min(1).max(5).optional()
}).strict()

export function compatible(user: User, dish: Dish) {
  if (dish.allergens.some(a => user.allergens.includes(a))) return false
  switch (user.diet) {
    case 'veg': return dish.veg_type === 'veg'
    case 'jain': return dish.veg_type === 'veg' && dish.jain_friendly
    case 'eggetarian': return ['veg', 'egg'].includes(dish.veg_type)
    case 'nonveg': return true
  }
}

type Point = { lat: number, lng: number }

function travelMinutes(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h = Math.sin((a.lat - b.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lng - b.lng) * rad / 2) ** 2
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
  return Math.ceil(km * 60 / 25)
}

function deliveryPoint(user: User, city: Restaurant[]) {
  if (user.lat != null && user.lng != null) return { lat: user.lat, lng: user.lng }
  // Evaluation profiles only supply the city.
  return {
    lat: city.reduce((s, r) => s + r.lat, 0) / city.length,
    lng: city.reduce((s, r) => s + r.lng, 0) / city.length
  }
}

export async function catalogue(db: PrismaClient, user: User, query: z.infer<typeof filters>, id?: string) {
  const city = await db.restaurant.findMany({
    where: { city: user.city }, orderBy: { id: 'asc' }
  })
  if (!city.length) return []
  const point = deliveryPoint(user, city)
  const matches = city.filter(r => r.is_open && (!id || r.id === id) &&
    (!query.cuisine || r.cuisine.toLowerCase() === query.cuisine.toLowerCase()) &&
    r.rating >= (query.minRating ?? 0))

  const dishes = await db.dish.findMany({
    where: {
      restaurant_id: { in: matches.map(r => r.id) },
      price: { lte: Math.min(query.maxPrice ?? user.budget, user.budget) },
      spice_level: { gte: query.minSpice },
      veg_type: query.veg ? 'veg' : undefined
    },
    orderBy: { id: 'asc' }
  })

  return matches.flatMap(r => {
    const travel = travelMinutes(point, r)
    const items = dishes.filter(d => d.restaurant_id === r.id && compatible(user, d))
      .map(d => ({ ...d, eta: d.prep_minutes + travel }))
      .filter(d => !query.maxEta || d.eta <= query.maxEta)
    if (!items.length && !id) return []
    // Keep free-text descriptions out of tool results.
    const { id: restaurantId, name, cuisine, rating, price_band } = r
    return [{ id: restaurantId, name, cuisine, rating, price_band, items }]
  })
}
