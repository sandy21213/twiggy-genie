import { generateText, stepCountIs,type ModelMessage,streamText } from 'ai'
import { genieModel } from './model.js'
import { createTwiggyClient } from './client.js'
import { buildGenieSystemPrompt, type GenieProfile } from './prompt.js'

type EmitEvent = (
  event: string,
  data: unknown
) => void
export async function runGenie(
  authorization: string,
  messages: ModelMessage[],
  user?: GenieProfile
) {
  const model = genieModel()

  const client = await createTwiggyClient(
    authorization
  )

  try {
    const tools = await client.tools()

    const allowedTools = {
      search_restaurants: tools.search_restaurants,
      get_menu: tools.get_menu,
      view_cart: tools.view_cart,
      add_to_cart:tools.add_to_cart,
      track_order:tools.track_order
    }

    const result = await generateText({
      model,
      maxRetries: 0, // model.ts owns the retry budget and fallback.

      system: buildGenieSystemPrompt(user),

      prompt: messages,

      tools: allowedTools,

      stopWhen: stepCountIs(8)
    })

    const toolCalls = result.steps.flatMap(step =>
      step.toolCalls.map(call => ({
        tool: call.toolName,
        input: call.input
      }))
    )

    let message = result.text
    let inputTokens = result.totalUsage.inputTokens ?? 0
    let outputTokens = result.totalUsage.outputTokens ?? 0
    let totalTokens = result.totalUsage.totalTokens ?? 0

    // Reserve a tool-free summarization call if the agent ran out of steps
    // right after executing tools (e.g. Case #22 in eval-results.json).
    if (!message.trim() && toolCalls.length > 0) {
      const toolSummary = toolCalls
        .map(call => `- ${call.tool}(${JSON.stringify(call.input)})`)
        .join('\n')

      const summary = await generateText({
        model,
        maxRetries: 0,
        system: buildGenieSystemPrompt(user),
        prompt: [
          ...messages,
          {
            role: 'user',
            content:
              `Tools already executed for this turn:\n${toolSummary}\n\n` +
              'Summarize what was done clearly and concisely, and remind the user to review their cart before ordering. Do not claim an order was placed.'
          }
        ]
      })
      message = summary.text
      inputTokens += summary.totalUsage.inputTokens ?? 0
      outputTokens += summary.totalUsage.outputTokens ?? 0
      totalTokens += summary.totalUsage.totalTokens ?? 0
    }

    return {
      message,
      toolCalls,

      usage: {
        inputTokens,
        outputTokens,
        totalTokens
      }
    }
  } finally {
    await client.close()
  }
}
export async function streamGenie(
  authorization: string,
  messages: ModelMessage[],
  emit: EmitEvent,
  signal?: AbortSignal,
  user?: GenieProfile
) {
  const model = genieModel()

  const client = await createTwiggyClient(
    authorization
  )

  try {
    const tools = await client.tools()

    const allowedTools = {
      search_restaurants: tools.search_restaurants,
      get_menu: tools.get_menu,
      view_cart: tools.view_cart,
      add_to_cart: tools.add_to_cart,
      track_order: tools.track_order
    }

    const result = streamText({
      model,
      maxRetries: 0,
      // The route handles errors without logging prompts or provider headers.
      onError: () => {},

      system: buildGenieSystemPrompt(user),

      messages,

      tools: allowedTools,

      stopWhen: stepCountIs(8),

      abortSignal: signal
    })

    let fullText = ''

    const toolCalls: string[] = []

    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        fullText += part.text

        emit('text', {
          text: part.text
        })
      }

      if (part.type === 'tool-call') {
        toolCalls.push(part.toolName)

        emit('tool-start', {
          id: part.toolCallId,
          tool: part.toolName
        })
      }

      if (part.type === 'tool-result') {
        emit('tool-finish', {
          id: part.toolCallId,
          tool: part.toolName
        })

        if (part.toolName === 'add_to_cart') {
          emit('cart-refresh', {})
        }
      }

      if (part.type === 'tool-error') {
        emit('tool-finish', {
          id: part.toolCallId,
          tool: part.toolName,
          failed: true
        })
      }

      if (part.type === 'error') {
        throw part.error
      }
    }

    const usage = await result.totalUsage

    return {
      message: fullText,
      toolCalls,

      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens
      }
    }
  } finally {
    await client.close()
  }
}
