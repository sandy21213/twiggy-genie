import type { PrismaClient } from "@prisma/client";

export async function advanceOrders(
    db:PrismaClient,
    now=new Date()
){
    const timestamp = now.getTime()
    await db.order.updateMany({
        where:{
            status:'PLACED',
            placedAt:{
                lte:new Date(timestamp-15000)
            }
        },
        data:{
            status:'ACCEPTED'
        }
    })
    await db.order.updateMany({
        where:{
            status:'ACCEPTED',
            placedAt:{
                lte: new Date(timestamp-30000)
            }
        },
        data:{
            status:'PREPARING'
        }
    })
    await db.order.updateMany({
        where: {
          status: 'PREPARING',
          placedAt: {
            lte: new Date(timestamp - 60000)
          }
        },
        data: {
          status: 'OUT_FOR_DELIVERY'
        }
      })
    
    await db.order.updateMany({
        where: {
          status: 'OUT_FOR_DELIVERY',
          placedAt: {
            lte: new Date(timestamp - 90000)
          }
        },
        data: {
          status: 'DELIVERED'
        }
    })
}

export function startSimulator(db:PrismaClient){
    let running  = false
    const timer = setInterval(async()=>{
        if(running)return
        running = true

        try{
            await advanceOrders(db)
        }catch(error){
            console.error('Order simulator failed',error)
        }finally{
            running=false
        }
    },5000)

    return timer
}