import { createMCPClient } from "@ai-sdk/mcp";

export async function createTwiggyClient(
    authorization:string
){
    const url = process.env.MCP_URL
    if(!url){
        throw new Error("MCP_URL is missing")
    }
    const client = await createMCPClient({
        transport:{
            type:'http',
            url,
            headers:{                      
                Authorization:authorization
            }
        }                              
    })
    return client
}