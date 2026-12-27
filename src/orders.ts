import {Prisma,PrismaClient,User} from '@prisma/client'
import { compatible } from './catalogue.js'
import { runTransaction } from './transaction.js'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'


const CONFIRMATION_TTL_MS = 5 * 60 * 1000
const EXTRA_CONFIRMATION_THRESHOLD = 2000

async function prepareCheckout(
    tx:Prisma.TransactionClient,
    userId:string
){
    const user = await tx.user.findFirstOrThrow({
        where:{
            id:userId
        }
    })
    const cart = await tx.cart.findUnique({
        where:{
            userId:user.id
        },
        include:{
            restaurant:{
                select:{
                    id:true,
                    name:true,
                    city:true,
                    is_open:true
                }
            },
            items:{
                include:{
                    dish:true
                },
                orderBy:{
                    dishId:'asc'
                }
            }
        }
    })
    if(!cart||cart.items.length===0){
        return{
            ok:false,
            error:'Your cart is Empty'
        }as const
    }
    if(!cart.restaurant||!cart.restaurant.is_open){
        return{
            ok:false,
            error:'Restaurant is closed'
        }as const
    }
    if(cart.restaurant.city!==user.city){
        return{
            ok:false,
            error:"Restaurant is outside your city"
        }as const
    }
    for(const item of cart.items){
        if(item.dish.restaurant_id!== cart.restaurantId){
            return{
                ok:false,
                error:'Cart contains inconsistent restaurant items'
            }as const
        }
        if(!compatible(user,item.dish)){
            return{
                ok:false,
                error:'A cart item conflicts with your dietary restrictions'
            }as const
        }
        if(item.quantity<1||item.quantity>50){
            return{
                ok:false,
                error:'cart contains an invalid quantity'
            }as const
        }
    }
    const items = cart.items.map(item => {
        return {
          dishId: item.dishId,
          dishName: item.dish.name,
          unitPrice: item.dish.price,
          quantity: item.quantity,
          subtotal: item.dish.price * item.quantity
        }
    })
    const total = items.reduce(
        (sum, item) => sum + item.subtotal,
        0
    )
    if (total > user.budget) {
        return {
          ok: false,
          error: 'Order exceeds your budget'
        } as const
    }
    const snapshot = {
        restaurantId: cart.restaurant.id,
        restaurantName: cart.restaurant.name,
      
        city: user.city,
        address: user.address,
        lat: user.lat,
        lng: user.lng,
      
        items,
        total
    }
    return {
        ok: true,
        cartId: cart.id,
        cartVersion: cart.version,
        snapshot,
        total
    } as const
}

export async function previewOrder(
    db:PrismaClient,
    user:User
){
    return runTransaction(db,async tx=>{
        const checkout = await prepareCheckout(tx,user.id)
        if(!checkout.ok){
            return checkout
        }
        const expiresAt = new Date(
            Date.now()+ CONFIRMATION_TTL_MS
        )
        const requiresExtraConfirmation = checkout.total >EXTRA_CONFIRMATION_THRESHOLD
        const confirmation = await tx.orderConfirmation.create({
            data:{
                userId:user.id,
                cartId:checkout.cartId,
                cartVersion:checkout.cartVersion,
                total:checkout.total,
                snapshot:checkout.snapshot,
                requiresExtraConfirmation,
                expiresAt
            }
        })
        return{
            ok:true,
            confirmationId:confirmation.id,
            restaurantName:checkout.snapshot.restaurantName,
            items:checkout.snapshot.items,
            total:checkout.total,
            requiresExtraConfirmation,
            expiresAt:confirmation.expiresAt

        }as const

    })
}
export async function listOrders(
    db:PrismaClient,
    user:User
){
    const orders = await db.order.findMany({
        where:{
            userId:user.id
        },
        orderBy:{
            placedAt:'desc'
        },
        take:25,
        include:{
            items:true,
            restaurant:{
                select:{
                    id:true,
                    name:true
                }
            }
        }
    })
    return {
        ok:true,
        orders
    }as const
}
export async function trackOrder(
    db:PrismaClient,
    user:User,
    orderId:string
){
    const order  = await db.order.findFirst({
        where:{
            id:orderId,
            userId:user.id
        },
        include:{
            items:true,
            restaurant:{
                select:{
                    id:true,
                    name:true
                }
            }
        }
    })
    if(!order){
        return{
            ok:false,
            error:'Order not found'
        }as const
    }
    return {
        ok:true,
        order
    }as const
}
export async function placeOrder(
    db:PrismaClient,
    user:User,
    input:PlaceOrderInput
){
    return runTransaction(db,async tx =>{
        const confirmation = await tx.orderConfirmation.findFirst({
            where:{
                id:input.confirmationId,
                userId:user.id
            }
        })

        if(!confirmation){
            return{
                ok:false,
                error:'Invalid confirmation ID'
            } as const
        }
        if (confirmation.consumedAt) {
            return {
              ok: false,
              error: 'Confirmation has already been used'
            } as const
        }
        if (confirmation.expiresAt <= new Date()) {
            return {
              ok: false,
              error: 'Confirmation expired. Preview your order again.'
            } as const
        }
        if (
            confirmation.requiresExtraConfirmation &&
            !confirmation.extraConfirmedAt
          ) {
            return {
              ok: false,
              error: 'Additional confirmation required above ₹2,000',
              requiresExtraConfirmation: true
            } as const
        }
        const checkout = await prepareCheckout(tx,user.id)
        if(!checkout.ok){
            return checkout
        }
        if (
            confirmation.cartId !== checkout.cartId ||
            confirmation.cartVersion !== checkout.cartVersion
          ) {
            return {
              ok: false,
              error: 'Cart changed. Preview your order again.'
            } as const
        }
        if (
            confirmation.total !== checkout.total ||
            !isDeepStrictEqual(
              confirmation.snapshot,
              checkout.snapshot
            )
          ) {
            return {
              ok: false,
              error: 'Order details changed. Please review again.'
            } as const
        }
        const claimed = await tx.orderConfirmation.updateMany({
            where:{
                id:confirmation.id,
                userId:user.id,
                consumedAt:null,
                expiresAt:{
                    gt:new Date()
                }
            },
            data:{
                consumedAt:new Date()
            }
        })
        if(claimed.count!==1){
            return{
                ok:false,
                error:'Confirmation is no longer available'
            }as const
        }
        const snapshot = checkout.snapshot
        const order = await tx.order.create({
            data:{
                userId:user.id,
                restaurantId:snapshot.restaurantId,
                total:checkout.total,
                address:snapshot.address??snapshot.city,
                city:snapshot.city,
                items:{
                    create:snapshot.items.map(item=>({
                        dishId:item.dishId,
                        dishName:item.dishName,
                        unitPrice:item.unitPrice,
                        quantity:item.quantity
                    }))
                }
            },
            include:{
                items:true
            }
        })

        await tx.cartItem.deleteMany({
            where:{
                cartId:checkout.cartId
            }
        })
        await tx.cart.update({
            where:{
                id:checkout.cartId
            },
            data:{
                restaurantId:null,
                version:{
                    increment:1
                }
            }
        })
        return{
            ok:true,
            orderId:order.id,
            status:order.status,
            total:order.total,
            items:order.items,
            placedAt:order.placedAt
        }as const
    })
}

export const placeOrderSchema = z.object({
    confirmationId:z.string().uuid()
}).strict()
type PlaceOrderInput = z.Infer<typeof placeOrderSchema>

export async function approveHighValueOrder(
    db: PrismaClient,
    user: User,
    confirmationId: string
  ) {
    const result = await db.orderConfirmation.updateMany({
      where: {
        id: confirmationId,
        userId: user.id,
        consumedAt: null,
        expiresAt: {
          gt: new Date()
        },
        requiresExtraConfirmation: true,
        extraConfirmedAt: null
      },
      data: {
        extraConfirmedAt: new Date()
      }
    })
  
    if (result.count !== 1) {
      return {
        ok: false,
        error: 'Invalid or expired high-value confirmation'
      } as const
    }
  
    return {
      ok: true,
      message: 'Additional confirmation recorded'
    } as const
}

export async function cancelOrder(
    db:PrismaClient,
    user:User,
    orderId:string
){
    const result = await db.order.updateMany({
        where:{
            id:orderId,
            userId:user.id,
            status:{
                in:['PLACED','ACCEPTED']
            }
        },
        data:{
            status:'CANCELLED'
        }
    })
    if(result.count!==1){
        return{
            ok:false,
            error:'Order unavailable or cannot be cancelled'
        }as const
    }
    return{
        ok:true,
        orderId,
        status:'CANCELLED'
    }as const
}