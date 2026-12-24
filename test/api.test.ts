import { randomUUID } from 'node:crypto'
import { temporaryDatabase } from '../scripts/temporaryDatabase.js'
import request from 'supertest'
import { beforeAll, afterAll, expect, it, expectTypeOf } from 'vitest'
import { createApp } from '../src/app.js'
import { seed } from '../src/seed.js'

let database: Awaited<ReturnType<typeof temporaryDatabase>>
let api: ReturnType<typeof request>
const profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }

beforeAll(async () => {
  database = await temporaryDatabase(55432)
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