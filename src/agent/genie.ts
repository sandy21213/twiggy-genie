import { generateText, stepCountIs,type ModelMessage } from 'ai'
import { google } from '@ai-sdk/google'

import { createTwiggyClient } from './client.js'
import { GENIE_SYSTEM_PROMPT } from './prompt.js'

export async function runGenie(
  authorization: string,
  messages: ModelMessage[]
) {
  const modelId = process.env.GEMINI_MODEL

  if (!modelId) {
    throw new Error('GEMINI_MODEL is missing')
  }

  const client = await createTwiggyClient(
    authorization
  )

  try {
    const tools = await client.tools()

    const allowedTools = {//for instance giving only 4 tools here//added 2 more now
      search_restaurants: tools.search_restaurants,
      get_menu: tools.get_menu,
      view_cart: tools.view_cart,
      add_to_cart:tools.add_to_cart,
      track_order:tools.track_order
    }

    const result = await generateText({
      model: google(modelId),

      system: GENIE_SYSTEM_PROMPT,

      prompt: messages,

      tools: allowedTools,

      stopWhen: stepCountIs(6)
    })

    const toolCalls = result.steps.flatMap(step =>
      step.toolCalls.map(call => ({
        tool: call.toolName,
        input: call.input
      }))
    )

    return {
      message: result.text,
      toolCalls,

      usage: {
        inputTokens: result.totalUsage.inputTokens,
        outputTokens: result.totalUsage.outputTokens,
        totalTokens: result.totalUsage.totalTokens
      }
    }
  } finally {
    await client.close()
  }
}