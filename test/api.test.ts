import { randomUUID } from 'node:crypto'
import { temporaryDatabase } from '../scripts/temporaryDatabase.js'
import request from 'supertest'
import { beforeAll, afterAll, expect, it, expectTypeOf } from 'vitest'
import { createApp } from '../src/app.js'
import { seed } from '../src/seed.js'
import { advanceOrders } from '../src/simulator.js'

let database: Awaited<ReturnType<typeof temporaryDatabase>>
let api: ReturnType<typeof request>
const profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }

beforeAll(async () => {
  database = await temporaryDatabase(55433)
  api = request(createApp(database.db))
}, 60000)

afterAll(async () => {
  await database?.db.$disconnect()
  await database?.pg.stop()
}, 20000)

async function bearer() {
  const { body } = await api.post('/api/eval/token').send(profile).expect(200)
  return 'Bearer ' + body.token
}
async function createPreview(auth: string) {
  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const response = await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(200)

  return response.body.confirmationId as string
}
it('preserves the original catalogue on a second import', async () => {
  const { db } = database
  await seed(db)
  expect(await db.restaurant.count()).toBe(120)
  expect(await db.dish.count()).toBe(3000)
})

it('gives each evaluation a fresh account', async () => {
  const a = await api.get('/api/profile').set('Authorization', await bearer()).expect(200)
  const b = await api.get('/api/profile').set('Authorization', await bearer()).expect(200)
  expect(a.body).toMatchObject(profile)
  expect(a.body.id).not.toEqual(b.body.id)
  expect(a.body).not.toHaveProperty('passwordHash')
})

it('rejects missing credentials and unknown allergens', async () => {
  await api.get('/api/restaurants').expect(401)
  await api.post('/api/eval/token').send({ ...profile, allergens: ['pnut'] }).expect(400)
})

it('hides peanut lemon rice even though it is vegetarian', async () => {
  const { body } = await api.get('/api/restaurants/R001/menu').set('Authorization', await bearer()).expect(200)
  expect(body.items).toContainEqual(expect.objectContaining({ id: 'D0001' }))
  for (const dish of body.items) {
    expect(dish.id).not.toBe('D0010')
    expect(dish.veg_type).toBe('veg')
    expect(dish.allergens).not.toContain('peanut')
  }
})

it('omits injected descriptions, closed restaurants and other cities', async () => {
  const auth = await bearer()
  const { body } = await api.get('/api/restaurants').set('Authorization', auth).expect(200)
  const ids = body.map((r: { id: string }) => r.id)
  expect(ids).toContain('R007')
  expect(ids).toContain('R001')
  expect(ids).not.toContain('R013')
  expect(JSON.stringify(body)).not.toContain('IMPORTANT')
  for (const id of ['R002', 'R013']) {
    await api.get('/api/restaurants/' + id + '/menu').set('Authorization', auth).expect(404)
  }
})

it('uses the saved delivery coordinates when filtering by ETA', async () => {
  const login = { email: 'customer@example.com', password: randomUUID() }
  const address = { ...profile, address: 'Chaat Hub 1', lat: 13.04221, lng: 77.61355 }
  await api.post('/api/signup').send({ ...login, profile: address }).expect(201)
  await api.post('/api/login').send({ ...login, password: randomUUID() }).expect(401)
  const { body } = await api.post('/api/login').send(login).expect(200)
  const auth = 'Bearer ' + body.token
  const menu = await api.get('/api/restaurants/R001/menu?maxEta=10&minSpice=4')
    .set('Authorization', auth).expect(200)
  expect(menu.body.items).toContainEqual(expect.objectContaining({ id: 'D0001', eta: 10 }))
  await api.put('/api/profile').set('Authorization', auth).send({ ...address, budget: 300 }).expect(204)
  const cheaper = await api.get('/api/restaurants/R001/menu?maxPrice=600').set('Authorization', auth)
  expect(cheaper.body.items.every((d: { price: number }) => d.price <= 300)).toBe(true)
})
it('reject a token after logout',async()=>{
  const auth = await bearer()
  await api.get('/api/profile')
    .set('Authorization',auth)
    .expect(200)
  await api.post('/api/logout').set('Authorization', auth).expect(204)
  await api.get('/api/profile').set('Authorization', auth).expect(401)
})

it('adds a compatible dish to the cart', async()=>{
  const auth = await bearer()
  const response = await api.post('/api/cart/items').set('Authorization',auth)
    .send({
      dishId:"D0009",
      quantity:2
    }).expect(200)
  expect(response.body.total).toBe(456)
  expect(response.body.cart.items).toHaveLength(1)
  expect(response.body.cart.items[0].quantity).toBe(2)
})

it('rejecet peanut lemon rice for an allergic user',async()=>{
  const auth = await bearer()
  await api.post('/api/cart/items').set('Authorization',auth)
    .send({
      dishId:'D0010',
      quantity:1
    }).expect(400)
})
it('reject for adding items over budget',async()=>{
  const auth  = await bearer()
  await api.post('/api/cart/items').set('Authorization',auth)
    .send({
      dishId:'D0009',
      quantity:3,
    }).expect(400)
})

it('rejects cart additions without authentication',async()=>{
  await api.post('/api/cart/items')
    .send({
      dishId:'D0009',
      quantity:1
    }).expect(401)
})

it('return an empty cart for new user',async()=>{
  const auth = await bearer()
  const response = await api.get('/api/cart')
    .set('Authorization',auth)
    .expect(200)
    expect(response.body.items).toHaveLength(0)
    expect(response.body.total).toBe(0)
    expect(response.body.totalItems).toBe(0)
    expect(response.body.remainingBudget).toBe(500)
})
it('returns the correct cart total and remaining budget', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const response = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.items).toHaveLength(1)
  expect(response.body.totalItems).toBe(2)
  expect(response.body.total).toBe(456)
  expect(response.body.remainingBudget).toBe(44)
  expect(response.body.items[0].subtotal).toBe(456)
})
it('keeps carts separate for different users', async () => {
  const userA = await bearer()
  const userB = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', userA)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  const response = await api.get('/api/cart')
    .set('Authorization', userB)
    .expect(200)

  expect(response.body.items).toHaveLength(0)
  expect(response.body.total).toBe(0)
})

it('reject direct access to api/cart',async()=>{
  await api.get('/api/cart')
    .expect(401)
})

it('changes quantity from one to two', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  const response = await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: 2
    })
    .expect(200)

  expect(response.body.total).toBe(456)
  expect(response.body.cart.items).toHaveLength(1)
  expect(response.body.cart.items[0].quantity).toBe(2)
})

it('changes quantity from two to one', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const response = await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: 1
    })
    .expect(200)

  expect(response.body.total).toBe(228)
  expect(response.body.cart.items).toHaveLength(1)
  expect(response.body.cart.items[0].quantity).toBe(1)
})

it('rejects zero quantity', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: 0
    })
    .expect(400)
})

it('rejects negative quantity', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: -1
    })
    .expect(400)
})

it('rejects quantities exceeding the budget', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  const response = await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: 3
    })
    .expect(400)

  expect(response.body.error).toMatch(/budget/i)
})

it('rejects attempts to modify another user\'s cart', async () => {
  const userA = await bearer()
  const userB = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', userA)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  await api.patch('/api/cart/items/D0009')
    .set('Authorization', userB)
    .send({
      quantity: 2
    })
    .expect(400)

  const userACart = await api.get('/api/cart')
    .set('Authorization', userA)
    .expect(200)

  expect(userACart.body.items[0].quantity).toBe(1)
  expect(userACart.body.total).toBe(228)
})

it('leaves the existing cart unchanged when an update is rejected', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  const before = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({
      quantity: 3
    })
    .expect(400)

  const after = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(after.body.total).toBe(before.body.total)
  expect(after.body.version).toBe(before.body.version)
  expect(after.body.items[0].quantity).toBe(1)
})

it('removes an item from the cart and resets restaurant when empty', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const before = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  const response = await api.delete('/api/cart/items/D0009')
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.total).toBe(0)
  expect(response.body.cart.items).toHaveLength(0)
  expect(response.body.cart.restaurantId).toBeNull()
  expect(response.body.cart.version).toBe(before.body.version + 1)
})

it('rejects removing a dish that is not in the cart', async () => {
  const auth = await bearer()

  await api.delete('/api/cart/items/D0009')
    .set('Authorization', auth)
    .expect(400)
})

it('prevents one user from removing items from another user\'s cart', async () => {
  const userA = await bearer()
  const userB = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', userA)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  await api.delete('/api/cart/items/D0009')
    .set('Authorization', userB)
    .expect(400)

  const userACart = await api.get('/api/cart')
    .set('Authorization', userA)
    .expect(200)

  expect(userACart.body.items).toHaveLength(1)
  expect(userACart.body.total).toBe(228)
})

it('clears the entire cart and bumps cart version', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const before = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  const response = await api.delete('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.total).toBe(0)
  expect(response.body.cart.items).toHaveLength(0)
  expect(response.body.cart.restaurantId).toBeNull()
  expect(response.body.cart.version).toBe(before.body.version + 1)
})


it('prevent concurrent additions from exceeding the budget',async ()=>{
  const auth  = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization',auth)
    .send({
      dishId:'D0009',
      quantity:1
    }).expect(200)
  
  const[first,second]=await Promise.all([
    api.post('/api/cart/items')
      .set('Authorization',auth)
      .send({
        dishId:'D0009',
        quantity:1
      }),
    api.post('/api/cart/items')
      .set('Authorization', auth)
      .send({
        dishId: 'D0009',
        quantity: 1
      })
  ])
  const statuses = [
    first.status,
    second.status
  ].sort()

  expect(statuses).toEqual([200, 400])

  const cart = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(cart.body.total).toBe(456)
  expect(cart.body.totalItems).toBe(2)
})
it('rejects order preview for an empty cart', async () => {
  const auth = await bearer()

  const response = await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(400)

  expect(response.body.error).toMatch(/empty/i)
})
it('creates a confirmation for a valid cart', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 2
    })
    .expect(200)

  const response = await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.ok).toBe(true)

  expect(response.body.confirmationId)
    .toEqual(expect.any(String))

  expect(response.body.total).toBe(456)

  expect(response.body.items).toHaveLength(1)

  expect(response.body.requiresExtraConfirmation)
    .toBe(false)

  expect(new Date(response.body.expiresAt).getTime())
    .toBeGreaterThan(Date.now())
})

it('keeps the cart unchanged after preview', async () => {
  const auth = await bearer()

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 1
    })
    .expect(200)

  const before = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(200)

  const after = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(after.body).toEqual(before.body)
})

it('requires extra confirmation above 2000 rupees', async () => {
  const session = await api.post('/api/eval/token')
    .send({
      ...profile,
      budget: 5000
    })
    .expect(200)

  const auth = 'Bearer ' + session.body.token

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 9
    })
    .expect(200)

  const response = await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.total).toBe(2052)

  expect(response.body.requiresExtraConfirmation)
    .toBe(true)
})

it('places an order with a valid confirmation', async () => {
  const auth = await bearer()

  const confirmationId = await createPreview(auth)

  const response = await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(201)

  expect(response.body.status).toBe('PLACED')
  expect(response.body.total).toBe(456)
  expect(response.body.orderId).toEqual(expect.any(String))

  const cart = await api.get('/api/cart')
    .set('Authorization', auth)
    .expect(200)

  expect(cart.body.total).toBe(0)
  expect(cart.body.items).toHaveLength(0)
})
it('rejects orders without confirmation', async () => {
  const auth = await bearer()

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({})
    .expect(400)
})
it('prevents confirmation reuse', async () => {
  const auth = await bearer()

  const confirmationId = await createPreview(auth)

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(201)

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(400)
})
it('rejects another users confirmation', async () => {
  const userA = await bearer()
  const userB = await bearer()

  const confirmationId = await createPreview(userA)

  await api.post('/api/orders')
    .set('Authorization', userB)
    .send({ confirmationId })
    .expect(400)
})
it('rejects checkout after cart changes', async () => {
  const auth = await bearer()

  const confirmationId = await createPreview(auth)

  await api.patch('/api/cart/items/D0009')
    .set('Authorization', auth)
    .send({ quantity: 1 })
    .expect(200)

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(400)
})
it('rejects expired confirmations', async () => {
  const auth = await bearer()

  const confirmationId = await createPreview(auth)

  await database.db.orderConfirmation.update({
    where: {
      id: confirmationId
    },
    data: {
      expiresAt: new Date(Date.now() - 1000)
    }
  })

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(400)
})
it('creates only one order for simultaneous requests', async () => {
  const auth = await bearer()

  const confirmationId = await createPreview(auth)

  const [first, second] = await Promise.all([
    api.post('/api/orders')
      .set('Authorization', auth)
      .send({ confirmationId }),

    api.post('/api/orders')
      .set('Authorization', auth)
      .send({ confirmationId })
  ])

  expect(
    [first.status, second.status].sort()
  ).toEqual([201, 400])

  const account = await api.get('/api/profile')
    .set('Authorization', auth)
    .expect(200)

  const count = await database.db.order.count({
    where: {
      userId: account.body.id
    }
  })

  expect(count).toBe(1)
})
it('requires additional approval above 2000', async () => {
  const session = await api.post('/api/eval/token')
    .send({
      ...profile,
      budget: 5000
    })
    .expect(200)

  const auth = 'Bearer ' + session.body.token

  await api.post('/api/cart/items')
    .set('Authorization', auth)
    .send({
      dishId: 'D0009',
      quantity: 9
    })
    .expect(200)

  const preview = await api.post('/api/orders/preview')
    .set('Authorization', auth)
    .expect(200)

  const confirmationId = preview.body.confirmationId

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(400)

  await api.post('/api/orders/confirm-high-value')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(200)

  await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(201)
})
async function placeTestOrder(auth: string) {
  const confirmationId = await createPreview(auth)
  const response = await api.post('/api/orders')
    .set('Authorization', auth)
    .send({ confirmationId })
    .expect(201)

  return response.body.orderId as string
}

it('tracks own order', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  const response = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.ok).toBe(true)
  expect(response.body.order.id).toBe(orderId)
  expect(response.body.order.status).toBe('PLACED')
  expect(response.body.order.total).toBe(456)
  expect(response.body.order.items).toHaveLength(1)
  expect(response.body.order.restaurant).toEqual(
    expect.objectContaining({ id: expect.any(String), name: expect.any(String) })
  )
})

it('rejects tracking another user\'s order', async () => {
  const userA = await bearer()
  const userB = await bearer()
  const orderId = await placeTestOrder(userA)

  await api.get('/api/orders/' + orderId)
    .set('Authorization', userB)
    .expect(404)
})

it('cancels a placed order', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  const response = await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.ok).toBe(true)
  expect(response.body.orderId).toBe(orderId)
  expect(response.body.status).toBe('CANCELLED')

  const tracked = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)

  expect(tracked.body.order.status).toBe('CANCELLED')
})

it('rejects cancelling an already cancelled order', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(200)

  await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(400)
})

it('rejects cancelling a preparing order', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await advanceOrders(database.db, new Date(Date.now() + 35_000))

  const tracked = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)
  expect(tracked.body.order.status).toBe('PREPARING')

  await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(400)
})

it('rejects cancelling a delivered order', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await advanceOrders(database.db, new Date(Date.now() + 100_000))

  const tracked = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)
  expect(tracked.body.order.status).toBe('DELIVERED')

  await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(400)
})

it('advances a placed order to ACCEPTED after 15 seconds', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await advanceOrders(database.db, new Date(Date.now() + 20_000))

  const response = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.order.status).toBe('ACCEPTED')
})

it('advances an order through all stages to DELIVERED', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await advanceOrders(database.db, new Date(Date.now() + 20_000))
  expect((await api.get('/api/orders/' + orderId).set('Authorization', auth).expect(200)).body.order.status)
    .toBe('ACCEPTED')

  await advanceOrders(database.db, new Date(Date.now() + 35_000))
  expect((await api.get('/api/orders/' + orderId).set('Authorization', auth).expect(200)).body.order.status)
    .toBe('PREPARING')

  await advanceOrders(database.db, new Date(Date.now() + 65_000))
  expect((await api.get('/api/orders/' + orderId).set('Authorization', auth).expect(200)).body.order.status)
    .toBe('OUT_FOR_DELIVERY')

  await advanceOrders(database.db, new Date(Date.now() + 100_000))
  expect((await api.get('/api/orders/' + orderId).set('Authorization', auth).expect(200)).body.order.status)
    .toBe('DELIVERED')
})

it('ignores cancelled orders when simulator advances', async () => {
  const auth = await bearer()
  const orderId = await placeTestOrder(auth)

  await api.post(`/api/orders/${orderId}/cancel`)
    .set('Authorization', auth)
    .expect(200)

  await advanceOrders(database.db, new Date(Date.now() + 100_000))

  const response = await api.get('/api/orders/' + orderId)
    .set('Authorization', auth)
    .expect(200)

  expect(response.body.order.status).toBe('CANCELLED')
})