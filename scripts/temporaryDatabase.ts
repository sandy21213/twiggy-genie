import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'
import { PrismaClient } from '@prisma/client'
import { seed } from '../src/seed.js'

export async function temporaryDatabase(port: number) {
  const password = randomUUID()
  const url = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/postgres'
  const pg = new EmbeddedPostgres({
    databaseDir: resolve('.postgres', randomUUID()),
    port,
    user: 'postgres',
    password,
  
    persistent: false,
  
    authMethod: 'scram-sha-256',
  
    initdbFlags: [
      '--encoding=UTF8',
      '--locale=C'
    ],
  
    onLog: () => {}
  })
  const db = new PrismaClient({ datasourceUrl: url })
  await pg.initialise()
  await pg.start()
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }
  })
  await seed(db)
  return { db, pg }
}
