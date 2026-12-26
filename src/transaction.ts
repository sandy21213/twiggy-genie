import { Prisma, type PrismaClient } from '@prisma/client'

function isRetryableTransactionError(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2034' || error.code === 'P2028')
  ) {
    return true
  }

  // Fallback in case ESM/CJS bundling yields a different class reference
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return code === 'P2034' || code === 'P2028'
  }

  return false
}

export async function runTransaction<T>(
  db: PrismaClient,
  operation: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const maxAttempts = 5

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await db.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 10_000
      })
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === maxAttempts) {
        throw error
      }

      const delay = 25 * attempt + Math.floor(Math.random() * 25)
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }

  throw new Error('Transaction retry limit reached')
}