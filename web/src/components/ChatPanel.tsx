import {useEffect,useRef,useState} from 'react'
import type { FormEvent } from 'react'  
import {ArrowUp,Check,LoaderCircle,Sparkles} from 'lucide-react'  
import ReactMarkdown from 'react-markdown'
import {sendChatMessage} from '../lib/stream'
import type {ChatMessage, Diet} from '../types'

interface ChatPanelProps {
  diet: Diet
  onCartChange: () => void
  onBusyChange: (busy: boolean) => void
  onOrderPlaced: (orderId: string) => void
}
interface ToolActivity {
    id: string
    name: string
    status: 'running' | 'finished' | 'failed'
}

const breakfastSuggestionByDiet: Record<Diet, string> = {
  veg: 'Vegetarian breakfast',
  jain: 'Jain breakfast',
  eggetarian: 'Egg breakfast',
  nonveg: 'Non-veg breakfast'
}

export default function ChatPanel({
    diet,
    onCartChange,
    onBusyChange,
    onOrderPlaced
  }: ChatPanelProps) {
    const [messages, setMessages] =
      useState<ChatMessage[]>([])
  
    const [input, setInput] =
      useState('')
  
    const [loading, setLoading] =
      useState(false)
  
    const [conversationId, setConversationId] =
      useState<string>()
  
    const [approvalChallengeId, setApprovalChallengeId] =
      useState<string>()
  
    const [tools, setTools] =
      useState<ToolActivity[]>([])
  
    const [error, setError] =
      useState('')
  
    const bottomRef =
      useRef<HTMLDivElement>(null)
    
    useEffect(() => {
        bottomRef.current?.scrollIntoView({
          block: 'end'
        })
    }, [messages, tools])

    useEffect(() => {
        onBusyChange(
          loading || Boolean(approvalChallengeId)
        )
      }, [
        loading,
        approvalChallengeId,
        onBusyChange
    ])
    async function sendMessage(text: string) {
        const content = text.trim()
      
        if (!content || loading) {
          return
        }
      
        const userMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          content
        }
      
        const assistantId = crypto.randomUUID()
      
        const assistantMessage: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          content: ''
        }
      
        setMessages(previous => [
          ...previous,
          userMessage,
          assistantMessage
        ])
      
        setInput('')
        setLoading(true)
        setError('')
        setTools([])
      
        const challenge = approvalChallengeId
        setApprovalChallengeId(undefined)
      
        try {
          await sendChatMessage(
            {
              message: content,
              conversationId,
              approvalChallengeId: challenge
            },
      
            {
              onConversation: id => {
                setConversationId(id)
              },
      
              onText: chunk => {
                setMessages(previous =>
                  previous.map(message =>
                    message.id === assistantId
                      ? {
                          ...message,
                          content: message.content + chunk
                        }
                      : message
                  )
                )
              },
      
              onTool: (id, name, status) => {
                setTools(previous => {
                  const existing = previous.find(
                    tool => tool.id === id
                  )
      
                  if (existing) {
                    return previous.map(tool =>
                      tool.id === id
                        ? { ...tool, status }
                        : tool
                    )
                  }
      
                  return [
                    ...previous,
                    { id, name, status }
                  ]
                })
              },
      
              onCartChange,
      
              onResponse: response => {
                setApprovalChallengeId(
                  response.approvalChallengeId
                )
                if(response.order){
                    onOrderPlaced(response.order.orderId)
                }      
                setMessages(previous =>
                  previous.map(message =>
                    message.id === assistantId
                      ? {
                          ...message,
                          content: response.message
                        }
                      : message
                  )
                )
              }
            }
          )
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Something went wrong'
          )
      
          onCartChange()
      
          setMessages(previous =>
            previous.filter(message =>
              message.id !== assistantId ||
              message.content.length > 0
            )
          )
        } finally {
          setLoading(false)
        }
    }
    function handleSubmit(event: FormEvent) {
        event.preventDefault()
      
        void sendMessage(input)
    }
    return (
        <section className="flex h-[calc(100dvh-84px)] min-w-0 flex-col">
      
          <div className="flex-1 overflow-y-auto px-5 py-8">
      
            <div className="mx-auto max-w-3xl">
      
              {messages.length === 0 && (
                <div className="py-16 text-center">
      
                  <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-100 text-brand">
                    <Sparkles size={28} />
                  </div>
      
                  <h2 className="text-4xl font-bold tracking-tight">
                    What are you craving?
                  </h2>
      
                  <p className="mt-3 text-muted">
                    Tell me your taste, budget and delivery preferences.
                  </p>
      
                  <div className="mt-7 flex flex-wrap justify-center gap-3">
      
                    {[
                      'Spicy food under ₹300',
                      breakfastSuggestionByDiet[diet],
                      'Food within 30 minutes',
                      'Show my cart'
                    ].map(suggestion => (
                      <button
                        key={suggestion}
                        disabled={loading}
                        onClick={() => void sendMessage(suggestion)}
                        className="rounded-full border border-border bg-white px-4 py-2 text-sm transition hover:border-brand hover:text-brand"
                      >
                        {suggestion}
                      </button>
                    ))}
      
                  </div>
                </div>
              )}
      
              <div className="space-y-6">
      
                {messages.map(message => (
                  <div
                    key={message.id}
                    className={
                      message.role === 'user'
                        ? 'flex justify-end'
                        : 'flex justify-start'
                    }
                  >
      
                    <div
                      className={
                        message.role === 'user'
                          ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-5 py-3 text-white'
                          : 'max-w-[90%] rounded-2xl border border-border bg-white px-5 py-4 leading-7'
                      }
                    >
      
                      {message.role === 'assistant' && (
                        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand">
                          <Sparkles size={16} />
                          Genie
                        </div>
                      )}
      
                      {message.role === 'assistant' ? (
                        <ReactMarkdown>
                          {message.content}
                        </ReactMarkdown>
                      ) : (
                        <p>{message.content}</p>
                      )}
      
                    </div>
      
                  </div>
                ))}
      
              </div>
      
              {tools.length > 0 && (
                <div className="mt-5 space-y-2">
      
                  {tools.map(tool => (
                    <div
                      key={tool.id}
                      className="flex items-center gap-2 text-sm text-muted"
                    >
      
                      {tool.status === 'running' ? (
                        <LoaderCircle
                          size={15}
                          className="animate-spin"
                        />
                      ) : tool.status === 'finished' ? (
                        <Check
                          size={15}
                          className="text-green-600"
                        />
                      ) : (
                        <span className="text-red-600">!</span>
                      )}
      
                      {tool.name.replaceAll('_', ' ')}
      
                    </div>
                  ))}
      
                </div>
              )}
      
              {approvalChallengeId && !loading && (
                <div className="mt-5 flex gap-3">
      
                  <button
                    onClick={() => void sendMessage('yes')}
                    className="rounded-xl bg-brand px-5 py-3 font-semibold text-white"
                  >
                    Yes, confirm
                  </button>
      
                  <button
                    onClick={() => void sendMessage('no')}
                    className="rounded-xl border border-border bg-white px-5 py-3"
                  >
                    No, cancel
                  </button>
      
                </div>
              )}
      
              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700"
                >
                  {error}
                </div>
              )}
      
              <div ref={bottomRef} />
      
            </div>
      
          </div>
      
          <div className="px-5 pb-6">
      
            <form
              onSubmit={handleSubmit}
              className="mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-border bg-white p-3 shadow-sm"
            >
      
              <input
                value={input}
                onChange={event => setInput(event.target.value)}
                placeholder="Ask Genie about food..."
                aria-label="Message Genie"
                maxLength={2000}
                className="min-w-0 flex-1 bg-transparent px-2 py-2 outline-none"
              />
      
              <button
                type="submit"
                aria-label="Send message"
                disabled={loading || !input.trim()}
                className="rounded-xl bg-brand p-3 text-white hover:bg-brand-dark"
              >
      
                {loading ? (
                  <LoaderCircle
                    size={22}
                    className="animate-spin"
                  />
                ) : (
                  <ArrowUp size={22} />
                )}
      
              </button>
      
            </form>
      
          </div>
      
        </section>
    )
}
