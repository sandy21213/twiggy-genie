import express, { type ErrorRequestHandler } from 'express'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { authenticate, credentials, deliveryProfile, encode, issue, profile, verify,revokeSession } from './auth.js'
import { catalogue, filters } from './catalogue.js'
import { addItemSchema,addToCart, updateQuantity, updateQuantitySchema, viewCart,removeCartItem,clearCart } from './cart.js'
import { previewOrder,placeOrder,placeOrderSchema,approveHighValueOrder,listOrders,trackOrder,cancelOrder } from './orders.js'
import { registerMcpRoutes } from './mcp/transport.js'
import { runGenie, streamGenie } from './agent/genie.js'
import { getConversation,getHistory,saveMessage } from './agent/memory.js'
import { checkoutActions,startCheckout,confirmCheckout,declineCheckout,CheckoutError } from './agent/checkout.js'
import { beginStream,sendEvent } from './agent/stream.js'
import { ModelBusyError } from './agent/model.js'


const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().uuid().optional(),
  approvalChallengeId: z.string().uuid().optional()

}).strict()
const yesReplies = [
  'yes',
  'confirm',
  'yes confirm',
  'place it',
  'haan'
]

const noReplies = [
  'no',
  'cancel checkout',
  'do not order',
  'nahi'
]

const checkoutTriggers = [
  'checkout',
  'review my order',
  'place my order'
]
const checkoutSchema = z.object({
  conversationId: z.string().uuid(),
  action: z.enum(checkoutActions),
  approvalChallengeId: z.string().uuid().optional()
}).strict()
export function createApp(db: PrismaClient) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '16kb' }))
  registerMcpRoutes(app, db)

  async function resolveCity(input: string) {
    const row = await db.restaurant.findFirst({
      where: { city: { equals: input, mode: 'insensitive' } }, select: { city: true }
    })
    return row?.city
  }

  app.post('/api/eval/token', async (req, res) => {
    const data = profile.parse(req.body)
    const city = await resolveCity(data.city)
    if (!city) return res.status(400).json({ error: 'Unsupported city' })
    res.json(await issue(db, { create: { ...data, city } }))
  })

  app.post('/api/signup', async (req, res) => {
    const { email, password, profile: data } = credentials.extend({ profile: deliveryProfile }).parse(req.body)
    const city = await resolveCity(data.city)
    if (!city) return res.status(400).json({ error: 'Unsupported city' })
    const passwordHash = await encode(password)
    res.status(201).json(await issue(db, { create: { ...data, city, email, passwordHash } }))
  })

  app.post('/api/login', async (req, res) => {
    const { email, password } = credentials.parse(req.body)
    const user = await db.user.findUnique({ where: { email } })
    if (!user?.passwordHash || !await verify(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid credentials' })
    }
    res.json(await issue(db, { connect: { id: user.id } }))
  })
  

  app.use('/api', async (req, res, next) => {
    const user = await authenticate(db, req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'Invalid or expired token' })
    res.locals.user = user
    next()
  })

  app.post('/api/chat', async (req, res) => {
    const input = chatSchema.parse(req.body)
  
    const authorization = req.headers.authorization
  
    if (!authorization) {
      return res.status(401).json({
        error: 'Authentication required'
      })
    }
  
    const user = res.locals.user
  
    const conversation = await getConversation(
      db,
      user.id,
      input.conversationId
    )
  
    if (!conversation) {
      return res.status(404).json({
        error: 'Conversation not found'
      })
    } 
  
    await saveMessage(
      db,
      conversation.id,
      'USER',
      input.message
    )
    const normalized = input.message
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, '')

    const waitingForApproval =
      conversation.confirmationStage === 'AWAITING_CONFIRMATION' ||
      conversation.confirmationStage === 'AWAITING_EXTRA_CONFIRMATION'

    if (waitingForApproval && yesReplies.includes(normalized)) {
      const result = await confirmCheckout(
        db,
        conversation,
        authorization,
        input.approvalChallengeId
      )

      await saveMessage(
        db,
        conversation.id,
        'ASSISTANT',
        result.message
      )

      return res.json({
        conversationId: conversation.id,
        ...result
      })
    }

    if (waitingForApproval && noReplies.includes(normalized)) {
      const result = await declineCheckout(
        db,
        conversation
      )

      await saveMessage(
        db,
        conversation.id,
        'ASSISTANT',
        result.message
      )

      return res.json({
        conversationId: conversation.id,
        ...result
      })
    }

    if (waitingForApproval) {
      await db.conversation.updateMany({
        where: {
          id: conversation.id,
          userId: user.id,
          pendingConfirmationId: conversation.pendingConfirmationId,
          confirmationStage: conversation.confirmationStage
        },
        data: {
          pendingConfirmationId: null,
          confirmationStage: 'NONE',
          approvalChallengeId: null
        }
      })
    }

    if (checkoutTriggers.includes(normalized)) {
      const result = await startCheckout(
        db,
        conversation,
        authorization
      )

      await saveMessage(
        db,
        conversation.id,
        'ASSISTANT',
        result.message
      )

      return res.json({
        conversationId: conversation.id,
        ...result
      })
    }
  
    const history = await getHistory(
      db,
      conversation.id
    )
    
    const wantsStream = req.headers.accept?.includes('text/event-stream')
    
    if (wantsStream) {
      beginStream(res)
    
      const controller = new AbortController()
    
      res.on('close', () => {
        controller.abort()
      })
    
      sendEvent(res, 'conversation', {
        conversationId: conversation.id
      })
    
      try {
        const result = await streamGenie(
          authorization,
          history,
        
          (event, data) => {
            sendEvent(res, event, data)
          },
        
          controller.signal,
          user
        )
      
        if (controller.signal.aborted) {
          return
        }
      
        if (!result.message.trim()) {
          throw new Error('Empty assistant response')
        }
      
        await saveMessage(
          db,
          conversation.id,
          'ASSISTANT',
          result.message
        )
      
        sendEvent(res, 'done', {
          conversationId: conversation.id,
          usage: result.usage,
          toolCalls: result.toolCalls
        })
      } catch (error) {
        if (controller.signal.aborted) return
        const busy = error instanceof ModelBusyError
        if (!busy) console.error('Genie stream failed', error instanceof Error ? error.name : 'Unknown')
        sendEvent(res, 'error', {
          code: busy ? (error.rateLimited ? 'MODEL_RATE_LIMITED' : 'MODEL_BUSY') : 'STREAM_FAILED',
          message: busy ? error.message : 'Genie could not complete this request. Check your cart before retrying.'
        })
      } finally {
        res.end()
      }
    
      return
    }
  
    let result
    try {
      result = await runGenie(authorization, history, user)
    } catch (error) {
      if (!(error instanceof ModelBusyError)) throw error
      return res.status(error.rateLimited ? 429 : 503).json({
        code: error.rateLimited ? 'MODEL_RATE_LIMITED' : 'MODEL_BUSY',
        error: error.message, conversationId: conversation.id
      })
    }
  
    if (!result.message.trim()) {
      return res.status(502).json({
        error: 'Genie could not complete the request',
        conversationId: conversation.id
      })
    }
  
    await saveMessage(
      db,
      conversation.id,
      'ASSISTANT',
      result.message
    )
  
    res.json({
      conversationId: conversation.id,
      ...result
    })
  })
  app.post('/api/chat/checkout', async (req, res) => {
    const input = checkoutSchema.parse(req.body)
  
    const authorization = req.headers.authorization
  
    if (!authorization) {
      return res.status(401).json({
        error: 'Authentication required'
      })
    }
  
    const conversation = await getConversation(
      db,
      res.locals.user.id,
      input.conversationId
    )
  
    if (!conversation) {
      return res.status(404).json({
        error: 'Conversation not found'
      })
    }
  
    const result =
      input.action === 'preview'
        ? await startCheckout(
            db,
            conversation,
            authorization
          )
        : input.action === 'confirm'
          ? await confirmCheckout(
              db,
              conversation,
              authorization,
              input.approvalChallengeId
            )
          : await declineCheckout(
              db,
              conversation
            )
  
    await saveMessage(
      db,
      conversation.id,
      'ASSISTANT',
      result.message
    )
  
    res.json({
      conversationId: conversation.id,
      ...result
    })
  })

  app.post('/api/cart/items', async(req,res)=>{
    const input = addItemSchema.parse(req.body)
    const result = await addToCart(
      db,
      res.locals.user,
      input
    )
    if (!result.ok){
      return res.status(400).json({
        error:result.error
      })
    }
    res.status(200).json(result)
  })
  app.patch('/api/cart/items/:dishId',async(req,res)=>{
    const input = updateQuantitySchema.parse(req.body)
    const result = await updateQuantity(
      db,
      res.locals.user,
      req.params.dishId,
      input.quantity
    )
    if(!result.ok){
      return res.status(400).json({
        error:result.error
      })
    }
    res.status(200).json(result)
  })
  app.delete('/api/cart/items/:dishId',async(req,res)=>{
    const result = await removeCartItem(
      db,
      res.locals.user,
      req.params.dishId
    )
    if(!result.ok){
      return res.status(400).json({
        error:result.error
      })
    }
    res.status(200).json(result)
  })
  
  app.get('/api/cart',async(_req,res)=>{
    const cart = await viewCart(
      db,
      res.locals.user
    )
    res.status(200).json(cart)
  })
  app.delete('/api/cart', async (_req, res) => {
    const result = await clearCart(
      db,
      res.locals.user
    )
  
    res.status(200).json(result)
  })
  app.post('/api/orders/preview',async(_req,res)=>{
    const result = await previewOrder(
      db,
      res.locals.user
    )
    if(!result.ok){
      return res.status(400).json({
        error:result.error
      })
    }
    res.status(200).json(result)
  })
  app.post('/api/orders', async (req, res) => {
    const input = placeOrderSchema.parse(req.body)
  
    const result = await placeOrder(
      db,
      res.locals.user,
      input
    )
  
    if (!result.ok) {
      return res.status(400).json(result)
    }
  
    res.status(201).json(result)
  })
  app.post(
    '/api/orders/confirm-high-value',
    async (req, res) => {
      const input = placeOrderSchema.parse(req.body)
  
      const result = await approveHighValueOrder(
        db,
        res.locals.user,
        input.confirmationId
      )
  
      if (!result.ok) {
        return res.status(400).json(result)
      }
  
      res.status(200).json(result)
    }
  )
  app.get('/api/orders', async (_req, res) => {
    const result = await listOrders(
      db,
      res.locals.user
    )

    res.json(result)
  })
  app.get('/api/orders/:orderId', async (req, res) => {
    const result = await trackOrder(
      db,
      res.locals.user,
      req.params.orderId
    )
  
    if (!result.ok) {
      return res.status(404).json(result)
    }
  
    res.json(result)
  })
  app.post(
    '/api/orders/:orderId/cancel',
    async (req, res) => {
      const result = await cancelOrder(
        db,
        res.locals.user,
        req.params.orderId
      )
  
      if (!result.ok) {
        return res.status(400).json(result)
      }
  
      res.json(result)
    }
  )

  app.post('/api/logout',async(req,res)=>{
    await revokeSession(db,req.headers.authorization)

    res.sendStatus(204)
  })

  app.get('/api/profile', (_req, res) => {
    const { passwordHash, ...user } = res.locals.user
    res.json(user)
  })

  app.put('/api/profile', async (req, res) => {
    const data = deliveryProfile.parse(req.body)
    const city = await resolveCity(data.city)
    if (!city) return res.status(400).json({ error: 'Unsupported city' })
    await db.user.update({
      where: { id: res.locals.user.id },
      data: { ...data, city, lat: data.lat ?? null, lng: data.lng ?? null }
    })
    res.sendStatus(204)
  })

  app.get('/api/restaurants', async (req, res) => {
    const rows = await catalogue(db, res.locals.user, filters.parse(req.query))
    res.json(rows.map(({ items, ...r }) => ({
      ...r, fromPrice: Math.min(...items.map(d => d.price)), minEta: Math.min(...items.map(d => d.eta))
    })))
  })

  app.get('/api/restaurants/:id/menu', async (req, res) => {
    const [menu] = await catalogue(db, res.locals.user, filters.parse(req.query), req.params.id)
    if (!menu) return res.status(404).json({ error: 'Restaurant unavailable' })
    res.json(menu)
  })

  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues })
    if (err instanceof CheckoutError) {
      return res.status(400).json({
        error: err.message
      })
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return res.status(409).json({ error: 'Email already registered' })
    }
    if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Invalid body' })
    console.error(err.name, err.code)
    res.status(500).json({ error: 'Internal error' })
  }
  app.use(handleError)
  return app
}

