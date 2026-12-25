import {Prisma,type PrismaClient} from '@prisma/client'
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library'
import { resolve } from 'path'

export async function runTransaction<T>(
    db:PrismaClient,
    operation:(tx:Prisma.TransactionClient)=>Promise<T>
):Promise<T>{

    const maxAttempts = 3
    for (let attempt =1;attempt<=maxAttempts;attempt++){
        try{
            return await db.$transaction(operation,{
                isolationLevel:
                    Prisma.TransactionIsolationLevel.Serializable
            })
        } catch(error){
            const isConflict = error instanceof PrismaClientKnownRequestError && error.code ==='P2034'
            if(!isConflict || attempt===maxAttempts){
                throw error
            }
            await new Promise(resolve=>
                setTimeout(resolve,25*attempt)
            )
        }
    }
    throw new Error('Transaction retry limit reached')

}