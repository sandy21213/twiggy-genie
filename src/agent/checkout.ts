import type {PrismaClient,Conversation} from '@prisma/client'
import { z } from 'zod'
import { createTwiggyClient } from './client.js'

export class CheckoutError extends Error {}
export const checkoutActions = [
    'preview',
    'confirm',
    'decline'
] as const
  
export type CheckoutAction = typeof checkoutActions[number]
const mcpResponseSchema = z.object({
    isError: z.boolean().optional(),
  
    structuredContent: z.record(
      z.string(),
      z.unknown()
    ).optional(),
  
    content: z.array(
      z.object({
        type: z.string(),
        text: z.string().optional()
      })
    ).optional()
})
function readMcpResult(result: unknown) {
    const parsed = mcpResponseSchema.parse(result)
  
    if (parsed.isError) {
      throw new Error(
        parsed.content?.[0]?.text ??
        'MCP operation failed'
      )
    }
  
    if (!parsed.structuredContent) {
      throw new CheckoutError('Missing MCP response data')
    }
  
    return parsed.structuredContent
}
const previewSchema = z.object({
    confirmationId: z.string().uuid(),
  
    restaurantName: z.string(),
  
    total: z.number(),
  
    requiresExtraConfirmation: z.boolean(),
  
    expiresAt: z.string(),
  
    items: z.array(
      z.object({
        dishId: z.string(),
        dishName: z.string(),
        unitPrice: z.number(),
        quantity: z.number(),
        subtotal: z.number()
      })
    )
})
export async function startCheckout(
    db: PrismaClient,
    conversation: Conversation,
    authorization: string
  ) {
    const client = await createTwiggyClient(
      authorization
    )
  
    try {
      const tools = await client.tools()
  
      const result =
        await tools.preview_order.execute({})
  
      const preview = previewSchema.parse(
        readMcpResult(result)
      )
  
      const updated = await db.conversation.updateMany({
        where: {
          id: conversation.id,
          userId: conversation.userId,
          confirmationStage: 'NONE'
        },
  
        data: {
          pendingConfirmationId:
            preview.confirmationId,
  
          confirmationStage:
            'AWAITING_CONFIRMATION'
        }
      })
  
      if (updated.count !== 1) {
        throw new CheckoutError(
          'A checkout is already pending'
        )
      }
  
      const itemSummary = preview.items
        .map(item =>
          `${item.quantity} × ${item.dishName} — ₹${item.subtotal}`
        )
        .join('\n')
  
      return {
        message:
          `Order from ${preview.restaurantName}\n\n` +
          `${itemSummary}\n\n` +
          `Total: ₹${preview.total}\n\n` +
          'Would you like to confirm this order?',
  
        stage: 'AWAITING_CONFIRMATION' as const,
  
        preview,
  
        toolCalls: [
          {
            tool: 'preview_order',
            input: {}
          }
        ]
      }
    } finally {
      await client.close()
    }
}
export async function declineCheckout(
    db: PrismaClient,
    conversation: Conversation
  ) {
    const updated = await db.conversation.updateMany({
      where: {
        id: conversation.id,
        userId: conversation.userId,
  
        confirmationStage: {
          in: [
            'AWAITING_CONFIRMATION',
            'AWAITING_EXTRA_CONFIRMATION'
          ]
        },
  
        pendingConfirmationId:
          conversation.pendingConfirmationId
      },
  
      data: {
        pendingConfirmationId: null,
        confirmationStage: 'NONE'
      }
    })
  
    if (updated.count !== 1) {
      throw new CheckoutError('No checkout is awaiting approval')
    }
  
    return {
      message:
        'Checkout cancelled. Your cart is unchanged.',
  
      stage: 'NONE' as const,
  
      toolCalls: []
    }
}
const placedOrderSchema = z.object({
    action: z.literal('placed'),
    orderId: z.string().uuid(),
    status: z.string(),
    total: z.number(),
    placedAt: z.string()
})
export async function confirmCheckout(
    db: PrismaClient,
    conversation: Conversation,
    authorization: string
  ) {
    const confirmationId =
      conversation.pendingConfirmationId
  
    const stage = conversation.confirmationStage
  
    if (
      !confirmationId ||
      (
        stage !== 'AWAITING_CONFIRMATION' &&
        stage !== 'AWAITING_EXTRA_CONFIRMATION'
      )
    ) {
      throw new CheckoutError(
        'There is no order awaiting confirmation'
      )
    }
  
    const confirmation =
      await db.orderConfirmation.findFirst({
        where: {
          id: confirmationId,
          userId: conversation.userId,
          consumedAt: null,
          expiresAt: {
            gt: new Date()
          }
        }
    })
    if (!confirmation) {
        await db.conversation.updateMany({
          where: {
            id: conversation.id,
            userId: conversation.userId,
            pendingConfirmationId: confirmationId,
            confirmationStage: stage
          },
      
          data: {
            pendingConfirmationId: null,
            confirmationStage: 'NONE'
          }
        })
      
        return {
          message:
            'That preview is no longer valid. Please review your cart again.',
      
          stage: 'NONE' as const,
      
          toolCalls: []
        }
    }
    if (
        confirmation.requiresExtraConfirmation &&
        stage === 'AWAITING_CONFIRMATION'
      ) {
        const updated = await db.conversation.updateMany({
          where: {
            id: conversation.id,
            userId: conversation.userId,
            confirmationStage: 'AWAITING_CONFIRMATION',
            pendingConfirmationId: confirmationId
          },
      
          data: {
            confirmationStage:
              'AWAITING_EXTRA_CONFIRMATION'
          }
        })
      
        if (updated.count !== 1) {
          throw new CheckoutError('Checkout state changed')
        }
      
        return {
          message:
            `Your order totals ₹${confirmation.total}. ` +
            'This exceeds ₹2,000. Please confirm again to proceed.',
      
          stage: 'AWAITING_EXTRA_CONFIRMATION' as const,
      
          toolCalls: []
        }
    }
    const claimed = await db.conversation.updateMany({
        where: {
          id: conversation.id,
          userId: conversation.userId,
          pendingConfirmationId: confirmationId,
          confirmationStage: stage
        },
      
        data: {
          confirmationStage: 'PROCESSING'
        }
      })
      
      if (claimed.count !== 1) {
        throw new CheckoutError('Checkout is already being processed')
    }
    try {
        const client = await createTwiggyClient(
          authorization
        )
      
        try {
          const tools = await client.tools()
      
          const toolCalls = []
      
          if (stage === 'AWAITING_EXTRA_CONFIRMATION') {
            const approval =
              await tools.place_order.execute({
                confirmationId,
                action: 'approve_high_value'
              })
      
            readMcpResult(approval)
      
            toolCalls.push({
              tool: 'place_order',
              action: 'approve_high_value'
            })
          }
      
          const result = await tools.place_order.execute({
            confirmationId,
            action: 'place'
          })
      
          const order = placedOrderSchema.parse(
            readMcpResult(result)
          )
      
          toolCalls.push({
            tool: 'place_order',
            action: 'place'
          })
      
          return {
            message:
              `Your order has been placed successfully. ` +
              `Total: ₹${order.total}. ` +
              `Order ID: ${order.orderId}`,
      
            stage: 'NONE' as const,
      
            order,
      
            toolCalls
          }
        } finally {
          await client.close()
        }
      } finally {
        await db.conversation.updateMany({
          where: {
            id: conversation.id,
            pendingConfirmationId: confirmationId,
            confirmationStage: 'PROCESSING'
          },
      
          data: {
            pendingConfirmationId: null,
            confirmationStage: 'NONE'
          }
        })
    }
    
}
