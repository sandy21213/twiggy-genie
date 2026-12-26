import type { PrismaClient,MessageRole } from "@prisma/client";

export async function getConversation(
    db:PrismaClient,
    userId:string,
    conversationId?:string
){
    if(conversationId){
        return db.conversation.findFirst({
            where:{
                id:conversationId,
                userId
            }
        })
    }
    return db.conversation.create({
        data:{
            userId
        }
    })
}
export async function saveMessage(
    db: PrismaClient,
    conversationId: string,
    role: MessageRole,
    content: string
  ) {
    return db.message.create({
      data: {
        conversationId,
        role,
        content
      }
    })
}
export async function getHistory(
    db: PrismaClient,
    conversationId: string
  ) {
    const messages = await db.message.findMany({
      where: {
        conversationId
      },
  
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ],
  
      take: 20
    })
  
    return messages.reverse().map(message => ({
      role: message.role === 'USER'
        ? 'user' as const
        : 'assistant' as const,
  
      content: message.content
    }))
}