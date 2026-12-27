import { api } from './api'
import type {AuthResponse,Credentials,SignupRequest,DeliveryProfile,Profile,Cart} from '../types'

const TOKEN_KEY = 'twiggy_token'

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function saveToken(token: string) {
  sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY)
}

export async function login(
  credentials: Credentials
) {
  const response = await api<AuthResponse>(
    '/login',
    {
      method: 'POST',
      body: JSON.stringify(credentials)
    }
  )

  saveToken(response.token)
}

export async function signup(
  data: SignupRequest
) {
  const response = await api<AuthResponse>(
    '/signup',
    {
      method: 'POST',
      body: JSON.stringify(data)
    }
  )

  saveToken(response.token)
}

export async function loadAccount() {
  const [profile, cart] = await Promise.all([
    api<Profile>('/profile'),
    api<Cart>('/cart')
  ])

  return {
    profile,
    cart
  }
}

export async function updateProfile(
  profile: DeliveryProfile
) {
  await api<void>('/profile', {
    method: 'PUT',
    body: JSON.stringify(profile)
  })
}

export async function logout() {
  await api<void>('/logout', {
    method: 'POST'
  })

  clearToken()
}