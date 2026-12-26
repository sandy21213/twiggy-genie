import { PrismaClient } from '@prisma/client'
import { createApp } from './app.js'
import { startSimulator } from './simulator.js'
import 'dotenv/config'
const db = new PrismaClient()
const port = Number(process.env.PORT ?? 3000)
const simulator = startSimulator(db)

const server = createApp(db).listen(port,()=>{
    console.log('Twiggy API running on port',port)
})

async function shutdown(){
    clearInterval(simulator)
    server.close(async()=>{
        await db.$disconnect
    })
}
process.once('SIGINT',shutdown)
process.once('SIGTERM',shutdown)