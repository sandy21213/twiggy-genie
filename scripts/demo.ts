import { createApp } from '../src/app.js'
import { temporaryDatabase } from './temporaryDatabase.js'
import { startSimulator } from '../src/simulator.js'
import 'dotenv/config'
const { db, pg } = await temporaryDatabase(55433)
const simulator = startSimulator(db)
const server = createApp(db).listen(3000, '127.0.0.1', () => {
  console.log('Temporary Twiggy API running at http://127.0.0.1:3000')
})

process.once('SIGINT', async () => {
  server.close()
  await db.$disconnect()
  await pg.stop()
  clearInterval(simulator)
})
