import type{Express} from 'express'
import type {PrismaClient} from '@prisma/client'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp'

import { authenticate } from '../auth.js'
import { createMcpServer } from './server.js'

export function registerMcpRoutes(
    app:Express,
    db:PrismaClient
){
    app.post('/mcp',async(req,res)=>{
        const user = await authenticate(db,req.headers.authorization)
        if(!user){
            res.set('WWW-Authenticate','Bearer')
            return res.status(401).json({
                error:'Invalid or expired token'
            })
        }
        const server = createMcpServer(db,user)
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator:undefined
        })
        res.on('close',()=>{
            void server.close().catch(console.error)
        })
        try{
            await server.connect(transport)
            await transport.handleRequest(
                req,
                res,
                req.body
            )
        }catch(error){
            console.error('MCP request failed',error)
            if(!res.headersSent){
                res.status(500).json({
                    jsonrpc:'2.0',
                    error:{
                        code:-32603,
                        message:'Internal MCP error'
                    },
                    id:null
                })
            }
        }

    })
    app.get('/mcp',(_req,res)=>{
        res.set('Allow','POST')
        res.sendStatus(405)
    })
    app.delete('/mcp',(_req,res)=>{
        res.set('Allow','POST')
        res.sendStatus(405)
    })
}