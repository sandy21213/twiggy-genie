export interface ChatRequest {
    message: string
    conversationId?: string
    approvalChallengeId?: string
}
export interface ChatResponse {
    conversationId: string
    message: string
    stage?: string
    approvalChallengeId?: string
  
    order?: {
      orderId: string
      status: string
      total: number
    }
}
interface StreamCallbacks {
    onConversation: (id: string) => void
  
    onText: (text: string) => void
  
    onTool: (
      id: string,
      name: string,
      status: 'running' | 'finished' | 'failed'
    ) => void
  
    onCartChange: () => void
  
    onResponse: (response: ChatResponse) => void
}

export async function sendChatMessage(
    input: ChatRequest,
    callbacks: StreamCallbacks,
    signal?: AbortSignal
  ) {
    const token = sessionStorage.getItem(
      'twiggy_token'
    )
  
    if (!token) {
      throw new Error('Please sign in again')
    }
  
    const response = await fetch('/api/chat', {
      method: 'POST',
  
      headers: {
        'Content-Type': 'application/json',
  
        Authorization: `Bearer ${token}`,
  
        Accept: 'text/event-stream'
      },
  
      body: JSON.stringify(input),
  
      signal
    })
  
    if (!response.ok) {
      const data = await response.json()
        .catch(() => null)
  
      throw new Error(
        typeof data?.error === 'string'
          ? data.error
          : 'Unable to send your message'
      )
    }
  
    const contentType =
      response.headers.get('content-type') ?? ''
  
    if (contentType.includes('application/json')) {
      const data: ChatResponse =
        await response.json()
  
      callbacks.onConversation(
        data.conversationId
      )
  
      callbacks.onResponse(data)
  
      callbacks.onCartChange()
  
      return
    }
  
    if (!response.body) {
      throw new Error('Streaming is unavailable')
    }
  
    const reader = response.body.getReader()
  
    const decoder = new TextDecoder()
  
    let buffer = ''
    let completed = false
  
    try {
      while (true) {
        const { value, done } = await reader.read()
  
        buffer += decoder.decode(value, {
          stream: !done
        })
  
        buffer = buffer.replace(/\r\n/g, '\n')
  
        const events = buffer.split('\n\n')
  
        buffer = events.pop() ?? ''
  
        for (const event of events) {
          const lines = event.split('\n')
  
          const eventName = lines
            .find(line => line.startsWith('event:'))
            ?.slice(6)
            .trim()
  
          const rawData = lines
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trim())
            .join('\n')
  
          if (!eventName || !rawData) {
            continue
          }
  
          const data = JSON.parse(rawData)
  
          switch (eventName) {
            case 'conversation':
              callbacks.onConversation(
                data.conversationId
              )
              break
  
            case 'text':
              callbacks.onText(data.text)
              break
  
            case 'tool-start':
              callbacks.onTool(
                data.id,
                data.tool,
                'running'
              )
              break
  
            case 'tool-finish':
              callbacks.onTool(
                data.id,
                data.tool,
                data.failed ? 'failed' : 'finished'
              )
              break
  
            case 'cart-refresh':
              callbacks.onCartChange()
              break
  
            case 'error':
              throw new Error(data.message)
  
            case 'done':
              completed = true
              break
          }
        }
  
        if (done) break
      }
  
      if (!completed) {
        throw new Error(
          'The response was interrupted. Check your cart before retrying.'
        )
      }
    } finally {
      reader.releaseLock()
    }
}