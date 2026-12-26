import { McpServer } from "@modelcontextprotocol/sdk/server/mcp";
import type { PrismaClient,User } from "@prisma/client";
import { z } from "zod";
import { viewCart } from "../cart.js";

const cartOutputSchema ={
    restaurantId: z.string().nullable(),
    restaurantName: z.string().nullable(),
    items:z.array(
        z.object({
            dishId:z.string(),
            name:z.string(),
            price:z.number(),
            quantity:z.number().int(),
            subtotal:z.number()

        })
    ),
    totalItems:z.number().int(),
    total:z.number(),
    remainingBudget:z.number(),
    version:z.number().int()

}

export function createMcpServer(
    db:PrismaClient,
    user:User
){
    const server = new McpServer({
        name:'twiggy-genie',
        version:'1.0.0'
    })
    server.registerTool(
        'view_cart',
        {
            title:"view cart",
            description:'Get the authenticated user current cart, quantities, total and remaining budget.',
            inputSchema:{},
            outputSchema:cartOutputSchema
        },
        async () =>{
            const cart = await viewCart(db,user)
            return{
                content:[
                    {
                        type:'text' as const,
                        text:JSON.stringify(cart)

                    }
                ],
                structuredContent:{
                    ...cart
                }
            }
        }
    )
    return server
}