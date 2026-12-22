import { PrismaClient } from '@prisma/client'
import { createApp } from './app.js'

const port = Number(process.env.PORT ?? 3000)
createApp(new PrismaClient()).listen(port, () => console.log('Twiggy API on port', port))
