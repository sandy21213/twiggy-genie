import type { Response } from 'express'

export function beginStream(res: Response) {
  res.setHeader(
    'Content-Type',
    'text/event-stream; charset=utf-8'
  )

  res.setHeader(
    'Cache-Control',
    'no-cache, no-transform'
  )

  res.setHeader('X-Accel-Buffering', 'no')

  res.flushHeaders()
}
export function sendEvent(
    res: Response,
    event: string,
    data: unknown
  ) {
    if (res.writableEnded || res.destroyed) {
      return
    }
  
    res.write(
      `event: ${event}\n` +
      `data: ${JSON.stringify(data)}\n\n`
    )
}