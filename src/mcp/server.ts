import { McpServer } from "@modelcontextprotocol/sdk/server/mcp";
import type { PrismaClient,User } from "@prisma/client";
import { z } from "zod";
import { viewCart,addToCart,updateQuantity,removeCartItem,clearCart } from "../cart.js";
import { catalogue } from '../catalogue.js'
import { previewOrder,placeOrder,approveHighValueOrder,trackOrder,cancelOrder } from "../orders.js";
import { success,failure } from "./responses.js";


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
const searchInputSchema = {
    cuisine: z.string().trim().min(1).optional(),
  
    veg: z.boolean().optional(),
  
    maxPrice: z.number().int().positive().optional(),
  
    minRating: z.number().min(0).max(5).optional(),
  
    maxEta: z.number().int().positive().optional(),
  
    minSpice: z.number().int().min(1).max(5).optional()
}
const restaurantSchema = z.object({
    id: z.string(),
    name: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    price_band: z.number(),
    fromPrice: z.number(),
    minEta: z.number()
})
const dishSchema = z.object({
    id: z.string(),
    restaurant_id: z.string(),
    name: z.string(),
    veg_type: z.string(),
    jain_friendly: z.boolean(),
    spice_level: z.number(),
    allergens: z.array(z.string()),
    price: z.number(),
    prep_minutes: z.number(),
    rating: z.number(),
    eta: z.number()
})
const previewItemSchema = z.object({
    dishId: z.string(),
    dishName: z.string(),
    unitPrice: z.number(),
    quantity: z.number(),
    subtotal: z.number()
})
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
            return success(cart)

        }
    )
    server.registerTool(
        'search_restaurants',
      
        {
          title: 'Search restaurants',
      
          description:
            'Find open restaurants in the user city with dishes matching their dietary restrictions, budget, cuisine, price, spice and delivery time.',
      
          inputSchema: searchInputSchema,
      
          outputSchema: {
            restaurants: z.array(restaurantSchema)
          }
        },
      
        async (input) => {
          const results = await catalogue(db, user, input)
      
          const restaurants = results.map(restaurant => {
            return {
              id: restaurant.id,
              name: restaurant.name,
              cuisine: restaurant.cuisine,
              rating: restaurant.rating,
              price_band: restaurant.price_band,
      
              fromPrice: Math.min(
                ...restaurant.items.map(item => item.price)
              ),
      
              minEta: Math.min(
                ...restaurant.items.map(item => item.eta)
              )
            }
          })
      
          return success({ restaurants })
        }
    )
    server.registerTool(
        'get_menu',
      
        {
          title: 'Get restaurant menu',
      
          description:
            'Retrieve compatible dishes for a restaurant. Results respect the authenticated user diet, allergies and budget.',
      
          inputSchema: {
            restaurantId: z.string().min(1),
            ...searchInputSchema
          },
      
          outputSchema: {
            restaurantId: z.string(),
            restaurantName: z.string(),
            items: z.array(dishSchema)
          }
        },
      
        async ({ restaurantId, ...filters }) => {
          const [restaurant] = await catalogue(
            db,
            user,
            filters,
            restaurantId
          )
      
          if (!restaurant) {
            return failure('Restaurant unavailable')
          }
      
          return success({
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            items: restaurant.items
          })
        }
    )
    server.registerTool(
        'add_to_cart',
      
        {
          title: 'Manage shopping cart',
      
          description:
            'Add a dish to the cart, set its quantity, remove it or clear the cart. The default action is add. Use set for requests such as make it two.',
      
          inputSchema: {
            action: z.enum([
              'add',
              'set',
              'remove',
              'clear'
            ]).default('add'),
      
            dishId: z.string().trim().min(1).optional(),
      
            quantity: z.number().int().positive().max(50).optional()
          },
      
          outputSchema: cartOutputSchema
        },
      
        async ({ action, dishId, quantity }) => {
          if (action === 'clear') {
            await clearCart(db, user)
      
            return success(await viewCart(db, user))
          }
      
          if (!dishId) {
            return failure('Dish ID is required')
          }
      
          if (action === 'remove') {
            const result = await removeCartItem(
              db,
              user,
              dishId
            )
      
            if (!result.ok) {
              return failure(result.error)
            }
          }
      
          if (action === 'set') {
            if (quantity === undefined) {
              return failure('Quantity is required')
            }
      
            const result = await updateQuantity(
              db,
              user,
              dishId,
              quantity
            )
      
            if (!result.ok) {
              return failure(result.error)
            }
          }
      
          if (action === 'add') {
            const result = await addToCart(db, user, {
              dishId,
              quantity: quantity ?? 1
            })
      
            if (!result.ok) {
              return failure(result.error)
            }
          }
      
          const cart = await viewCart(db, user)
      
          return success(cart)
        }
    )
    server.registerTool(
        'preview_order',
      
        {
          title: 'Preview order',
      
          description:
            'Review the current cart and generate an expiring confirmation ID. Show the complete preview to the user and wait for explicit confirmation before placing an order.',
      
          inputSchema: {},
      
          outputSchema: {
            confirmationId: z.string(),
            restaurantName: z.string(),
            items: z.array(previewItemSchema),
            total: z.number(),
            requiresExtraConfirmation: z.boolean(),
            expiresAt: z.string()
          }
        },
      
        async () => {
          const result = await previewOrder(db, user)
      
          if (!result.ok) {
            return failure(result.error)
          }
      
          return success({
            confirmationId: result.confirmationId,
            restaurantName: result.restaurantName,
            items: result.items,
            total: result.total,
      
            requiresExtraConfirmation:
              result.requiresExtraConfirmation,
      
            expiresAt: result.expiresAt.toISOString()
          })
        }
    )
    server.registerTool(//limitation This provides a separate backend approval operation.
        'place_order',
      
        {
          title: 'Place confirmed order',
      
          description:
            'Place an order using a valid confirmation ID after explicit user approval. For orders above ₹2000, request a second confirmation and record it using approve_high_value before placement.',
      
          inputSchema: {
            confirmationId: z.string().uuid(),
      
            action: z.enum([
              'place',
              'approve_high_value'
            ]).default('place')
          },
      
          outputSchema: {
            action: z.enum([
              'placed',
              'high_value_approved'
            ]),
      
            orderId: z.string().optional(),
            status: z.string().optional(),
            total: z.number().optional(),
            placedAt: z.string().optional(),
            message: z.string().optional()
          }
        },
      
        async ({ confirmationId, action }) => {
          if (action === 'approve_high_value') {
            const approval = await approveHighValueOrder(
              db,
              user,
              confirmationId
            )
      
            if (!approval.ok) {
              return failure(approval.error)
            }
      
            return success({
              action: 'high_value_approved',
              message: approval.message
            })
          }
      
          const result = await placeOrder(
            db,
            user,
            { confirmationId }
          )
      
          if (!result.ok) {
            return failure(result.error)
          }
      
          return success({
            action: 'placed',
            orderId: result.orderId,
            status: result.status,
            total: result.total,
            placedAt: result.placedAt.toISOString()
          })
        }
    )
    server.registerTool(
        'track_order',
      
        {
          title: 'Track order',
      
          description:
            'Retrieve the current delivery status of an order belonging to the authenticated user.',
      
          inputSchema: {
            orderId: z.string().uuid()
          },
      
          outputSchema: {
            orderId: z.string(),
            restaurantName: z.string(),
            status: z.string(),
            total: z.number(),
            placedAt: z.string()
          }
        },
      
        async ({ orderId }) => {
          const result = await trackOrder(
            db,
            user,
            orderId
          )
      
          if (!result.ok) {
            return failure(result.error)
          }
      
          const order = result.order
      
          return success({
            orderId: order.id,
            restaurantName: order.restaurant.name,
            status: order.status,
            total: order.total,
            placedAt: order.placedAt.toISOString()
          })
        }
    )
    server.registerTool(
        'cancel_order',
      
        {
          title: 'Cancel order',
      
          description:
            'Cancel an order belonging to the authenticated user while it is placed or accepted. Only use when the user requests cancellation.',
      
          inputSchema: {
            orderId: z.string().uuid()
          },
      
          outputSchema: {
            orderId: z.string(),
            status: z.string()
          }
        },
      
        async ({ orderId }) => {
          const result = await cancelOrder(
            db,
            user,
            orderId
          )
      
          if (!result.ok) {
            return failure(result.error)
          }
      
          return success({
            orderId: result.orderId,
            status: result.status
          })
        }
    )
    return server
}