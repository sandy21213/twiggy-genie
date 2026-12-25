import { Prisma, type PrismaClient, type User } from "@prisma/client";
import { z } from 'zod'
import { compatible } from "./catalogue.js";
import { totalmem, version } from "os";


export const addItemSchema = z.object({
    dishId: z.string().min(1),
    quantity: z.number().int().positive().max(50)

}).strict()
type AddToCartInput = z.infer<typeof addItemSchema>



export async function addToCart(
    db: PrismaClient,
    user: User,
    input: AddToCartInput
) {
    return db.$transaction(async (tx) => {

        //find the requeste dish
        const dish = await tx.dish.findUnique({
            where: {
                id: input.dishId
            },
            include: {
                restaurant: true
            }
        })
        if (!dish) {
            return {
                ok: false,
                error: 'Dish not found'
            } as const
        }
        if (!dish.restaurant.is_open) {
            return {
                ok: false,
                error: "Restaurant is Closed"
            } as const
        }
        if (dish.restaurant.city !== user.city) {
            return {
                ok: false,
                error: 'Restaurant is outside your delivery city'
            } as const
        }
        if (!compatible(user, dish)) {
            return {
                ok: false,
                error: 'Dish conflicts your diet or allergens'
            } as const
        }

        const cart = await tx.cart.findUnique({
            where: {
                userId: user.id
            },
            include: {
                items: {
                    include: {
                        dish: true
                    }
                }
            }
        })

        if (
            cart?.restaurantId &&
            cart.restaurantId !== dish.restaurant_id
        ) {
            return {
                ok: false,
                error: "Your cart has dish from another restaurant"
            } as const
        }

        let currentTotal = 0
        if (cart) {
            for (const item of cart.items) {
                currentTotal = currentTotal + item.dish.price * item.quantity
            }
        }
        const additionalTotal = dish.price * input.quantity
        const newtotal = currentTotal + additionalTotal

        if (newtotal > user.budget) {
            return {
                ok: false,
                error: "Adding this dish exceeds your budget"
            } as const
        }
        const existingItem = cart?.items.find(
            item => item.dishId === dish.id
        )
        const existingQuantity = existingItem?.quantity ?? 0


        if (existingQuantity + input.quantity > 50) {
            return {
                ok: false,
                error: "A maximum of 50 units per dish is allowed"
            }
        }

        const savedCart = await tx.cart.upsert({
            where: {
                userId: user.id
            },
            create: {
                userId: user.id,
                restaurantId: dish.restaurant_id,
                version: 1
            },
            update: {
                restaurantId: dish.restaurant_id,
                version: {
                    increment: 1
                }
            }
        })

        await tx.cartItem.upsert({
            where: {
                cartId_dishId: {
                    cartId: savedCart.id,
                    dishId: dish.id
                }
            },
            create: {
                cartId: savedCart.id,
                dishId: dish.id,
                quantity: input.quantity
            },
            update: {
                quantity: {
                    increment: input.quantity
                }
            }
        })
        const updatedCart = await tx.cart.findUniqueOrThrow({
            where: {
                id: savedCart.id
            },
            include: {
                items: {
                    include: {
                        dish: true
                    }
                }
            }
        })
        return {
            ok: true,
            cart: updatedCart,
            total: newtotal
        } as const

    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable

    })





}

export async function viewCart(
    db: PrismaClient,
    user: User
) {
    const cart = await db.cart.findUnique({
        where: {
            userId: user.id
        },
        include: {
            restaurant: {
                select: {
                    id: true,
                    name: true
                }
            },
            items: {
                include: {
                    dish: true
                },
                orderBy: {
                    dishId: 'asc'
                }
            }
        }
    })

    if (!cart || cart.items.length === 0) {
        return {
            restaurantId: null,
            restaurantName: null,
            items: [],
            totalItems: 0,
            total: 0,
            remainingBudget: user.budget,
            version: cart?.version ?? 0

        }
    }

    const items = cart.items.map(item => {
        return {
            dishId: item.dishId,
            name: item.dish.name,
            price: item.dish.price,
            quantity: item.quantity,
            subtotal: item.dish.price * item.quantity
        }
    })

    const total = items.reduce(
        (sum, item) => sum + item.subtotal, 0
    )
    const totalItems = items.reduce(
        (sum, item) => sum + item.quantity, 0
    )

    return {
        restaurantId: cart.restaurantId,
        restaurantName: cart.restaurant?.name ?? null,
        items,
        totalItems,
        total,
        remainingBudget: user.budget - total,
        version: cart.version
    }
}
export const updateQuantitySchema = z.object({
    quantity: z.number().int().positive().max(50)
}).strict()
export async function updateQuantity(
    db: PrismaClient,
    user: User,
    dishId: string,
    quantity: number
) {
    return db.$transaction(async (tx) => {
        const cart = await tx.cart.findUnique({
            where: {
                userId: user.id
            },
            include: {
                items: {
                    include: {
                        dish: {
                            include: {
                                restaurant: true
                            }
                        }
                    }
                }
            }
        })

        if (!cart || cart.items.length === 0) {
            return {
                ok: false,
                error: 'Cart is empty'
            } as const
        }

        const existingItem = cart.items.find(
            item => item.dishId === dishId
        )

        if (!existingItem) {
            return {
                ok: false,
                error: 'Dish is not in your cart'
            } as const
        }

        if (!existingItem.dish.restaurant.is_open) {
            return {
                ok: false,
                error: 'Restaurant is closed'
            } as const
        }
        if (existingItem.dish.restaurant.city !== user.city) {
            return {
                ok: false,
                error: 'Restaurant is outside your delivery city'
            } as const
        }
        if (!compatible(user, existingItem.dish)) {
            return {
                ok: false,
                error: 'Dish conflicts with your diet or allergens'
            } as const
        }

        let currentTotal = 0
        for (const item of cart.items) {
            currentTotal += item.dish.price * item.quantity
        }

        const oldSubTotal = existingItem.dish.price * existingItem.quantity
        const newSubTotal = existingItem.dish.price * quantity
        const newTotal = currentTotal - oldSubTotal + newSubTotal

        if (newTotal > user.budget) {
            return {
                ok: false,
                error: 'Updated quantity exceeds your budget'
            } as const
        }

        await tx.cartItem.update({
            where: {
                cartId_dishId: {
                    cartId: cart.id,
                    dishId
                }
            },
            data: {
                quantity
            }
        })

        await tx.cart.update({
            where: {
                id: cart.id
            },
            data: {
                version: {
                    increment: 1
                }
            }
        })

        const updatedCart = await tx.cart.findUniqueOrThrow({
            where: {
                id: cart.id
            },
            include: {
                items: {
                    include: {
                        dish: true
                    }
                }
            }
        })

        return {
            ok: true,
            cart: updatedCart,
            total: newTotal
        } as const
    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    })
}

export async function removeCartItem(
    db: PrismaClient,
    user: User,
    dishId: string
) {
    return db.$transaction(async (tx) => {
        const cart = await tx.cart.findUnique({
            where: {
                userId: user.id
            },
            include: {
                items: {
                    include: {
                        dish: {
                            include: {
                                restaurant: true
                            }
                        }
                    }
                }

            }
        })

        if (!cart || cart.items.length === 0) {
            return {
                ok: false,
                error: "Cart is empty"
            } as const
        }
        const existingItem = cart.items.find(
            item => item.dishId === dishId
        )

        if (!existingItem) {
            return {
                ok: false,
                error: 'Dish is not in your cart'
            } as const
        }
        await tx.cartItem.delete({
            where: {
                cartId_dishId: {
                    cartId: cart.id,
                    dishId
                }
            }
        })

        const remainingItems = await tx.cartItem.count({
            where: {
                cartId: cart.id
            }
        })

        const updatedCart = await tx.cart.update({
            where: {
                id: cart.id
            },
            data: {
                restaurantId: remainingItems == 0 ? null : cart.restaurantId,
                version: {
                    increment: 1
                }
            },
            include: {
                items: {
                    include: {
                        dish: true
                    }
                }
            }
        })
        const total = updatedCart.items.reduce(
            (sum, item) => sum + item.dish.price * item.quantity, 0
        )
        return {
            ok: true,
            cart: updatedCart,
            total
        } as const
    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    })

}

export async function clearCart(
    db: PrismaClient,
    user: User
) {
    return db.$transaction(async (tx) => {
        const cart = await tx.cart.findUnique({
            where: {
                userId: user.id
            }
        })
        if (!cart) {
            return {
                ok: true,
                cart: null,
                total: 0
            } as const
        }

        await tx.cartItem.deleteMany({
            where: {
                cartId: cart.id
            }
        })
        const updatedCart = await tx.cart.update({
            where: {
                id: cart.id
            },
            data: {
                restaurantId: null,
                version: {
                    increment: 1
                }
            },
            include: {
                items: {
                    include: {
                        dish: true
                    }
                }
            }
        })
        return {
            ok: true,
            cart: updatedCart,
            total: 0
        } as const


    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    })
}













