import { computed, ref } from 'vue'

export interface DiscordUser {
  id: string
  username: string
  global_name: string | null
  avatar: string | null
}

interface StoredSession {
  accessToken: string
  expiresAt: number
  user: DiscordUser
}

export interface AuthActionResult {
  ok: boolean
  message: string
  loggedInNow?: boolean
}

const STORAGE_KEY = 'hive_york_discord_session'
const STATE_KEY = 'hive_york_discord_oauth_state'

function createOAuthState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function getRedirectUri(): string {
  const configured = import.meta.env.VITE_DISCORD_REDIRECT_URI?.trim()
  if (configured) return configured
  return `${window.location.origin}${window.location.pathname}`
}

function loadStoredSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredSession
    if (!parsed?.accessToken || !parsed?.user?.id || Date.now() >= parsed.expiresAt) {
      localStorage.removeItem(STORAGE_KEY)
      return null
    }
    return parsed
  } catch {
    localStorage.removeItem(STORAGE_KEY)
    return null
  }
}

export function useDiscordAuth() {
  const discordUser = ref<DiscordUser | null>(null)
  const isLoggedIn = computed(() => discordUser.value !== null)
  const displayName = computed(() =>
    discordUser.value ? (discordUser.value.global_name || discordUser.value.username) : ''
  )
  const avatarUrl = computed(() => {
    const user = discordUser.value
    if (!user?.avatar) return null
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
  })

  function restoreSession() {
    const session = loadStoredSession()
    discordUser.value = session ? session.user : null
  }

  function loginWithDiscord(): AuthActionResult | null {
    const clientId = import.meta.env.VITE_DISCORD_CLIENT_ID?.trim() || '1458896147505741824'
    if (!clientId) {
      return {
        ok: false,
        message: 'Discord Client ID (.env içinde VITE_DISCORD_CLIENT_ID) tanımlı değil',
      }
    }

    const state = createOAuthState()
    sessionStorage.setItem(STATE_KEY, state)

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri(),
      response_type: 'token',
      scope: 'identify',
      state,
    })

    window.location.assign(`https://discord.com/oauth2/authorize?${params.toString()}`)
    return null
  }

  async function handleOAuthCallback(): Promise<AuthActionResult | null> {
    restoreSession()

    const hash = window.location.hash
    if (!hash || (!hash.includes('access_token=') && !hash.includes('error='))) {
      return null
    }

    const params = new URLSearchParams(hash.slice(1))
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)

    const error = params.get('error')
    if (error) {
      sessionStorage.removeItem(STATE_KEY)
      return { ok: false, message: 'Discord girişi iptal edildi' }
    }

    const accessToken = params.get('access_token')
    const state = params.get('state')
    const expectedState = sessionStorage.getItem(STATE_KEY)
    sessionStorage.removeItem(STATE_KEY)

    if (!accessToken || !expectedState || state !== expectedState) {
      return { ok: false, message: 'Discord oturum doğrulaması başarısız oldu' }
    }

    const expiresInSec = Number(params.get('expires_in') || '604800')
    try {
      const response = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) {
        return { ok: false, message: 'Discord kullanıcı bilgisi alınamadı' }
      }
      const user = (await response.json()) as DiscordUser
      const session: StoredSession = {
        accessToken,
        expiresAt: Date.now() + expiresInSec * 1000,
        user,
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
      discordUser.value = user
      return {
        ok: true,
        message: `Hoş geldin, ${user.global_name || user.username}`,
        loggedInNow: true,
      }
    } catch {
      return { ok: false, message: 'Discord sunucusuna bağlanılamadı' }
    }
  }

  function logoutFromDiscord(): AuthActionResult {
    localStorage.removeItem(STORAGE_KEY)
    discordUser.value = null
    return { ok: true, message: 'Discord oturumu kapatıldı' }
  }

  return {
    discordUser,
    isLoggedIn,
    displayName,
    avatarUrl,
    loginWithDiscord,
    handleOAuthCallback,
    logoutFromDiscord,
  }
}
