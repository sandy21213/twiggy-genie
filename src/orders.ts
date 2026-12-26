import {Prisma,PrismaClient,User} from '@prisma/client'
import { compatible } from './catalogue.js'
import { runTransaction } from './transaction.js'
import { check } from 'zod'


const CONFIRMATION_TTL_MS = 5*60*100
const EXTRA_CONFIRMATION_THRESHOLD = 2000

const expiresAt = new Date(
    Date.now() + CONFIRMATION_TTL_MS
  )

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