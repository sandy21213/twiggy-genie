export class ApiError extends Error {
    readonly status: number
  
    constructor(message: string, status: number) {
      super(message)
  
      this.name = 'ApiError'
      this.status = status
    }
}
export async function api<T>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const token = sessionStorage.getItem(
      'twiggy_token'
    )
  
    const headers = new Headers(options.headers)
  
    if (options.body) {
      headers.set(
        'Content-Type',
        'application/json'
      )
    }
  
    if (token) {
      headers.set(
        'Authorization',
        `Bearer ${token}`
      )
    }
  
    const response = await fetch(
      `/api${path}`,
      {
        ...options,
        headers
      }
    )
  
    if (!response.ok) {
      const data = await response.json()
        .catch(() => null)
  
      const message =
        typeof data?.error === 'string'
          ? data.error
          : 'Request failed'
  
        throw new ApiError(message, response.status)   
    }
  
    if (response.status === 204) {
      return undefined as T
    }
  
    return response.json() as Promise<T>
}