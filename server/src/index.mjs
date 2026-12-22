import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { ALL_PERMISSIONS, GOD_ROLE_ID, readStore, writeStore } from './store.mjs'
import {
  getBotStatus,
  getGuildMembers,
  getGuildRoles,
  getMemberRolesAndStatus,
  startDiscordBot,
  syncUpdatesChannelHistory,
} from './bot.mjs'

const app = express()
const PORT = Number(process.env.PORT || 3001)
const sseClients = new Set()

function broadcastEvent(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`
  for (const res of sseClients) {
    try {
      res.write(data)
    } catch {
      sseClients.delete(res)
    }
  }
}

app.use(cors({ origin: true, credentials: true }))
app.use(express.json())

// Discord token doğrulama önbelleği (60 sn) — Discord API rate limit koruması
const tokenCache = new Map()

async function resolveDiscordUser(accessToken) {
  const cached = tokenCache.get(accessToken)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user
  }
  const response = await fetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) return null
  const user = await response.json()
  tokenCache.set(accessToken, { user, expiresAt: Date.now() + 60_000 })
  return user
}

function computeUserAccess(memberInfo, roleRanks) {
  const permSet = new Set()
  let rankName = memberInfo.inGuild ? 'Üye' : 'Sunucu Dışı'

  if (memberInfo.roleIds.includes(GOD_ROLE_ID)) {
    rankName = 'GOD'
    ALL_PERMISSIONS.forEach((p) => permSet.add(p))
  }

  for (const role of memberInfo.roles) {
    if (role.id === GOD_ROLE_ID) continue
    const config = roleRanks[role.id]
    if (config) {
      if (rankName === 'Üye' && config.rankName) {
        rankName = config.rankName
      }
      if (Array.isArray(config.permissions)) {
        config.permissions.forEach((p) => {
          if (ALL_PERMISSIONS.includes(p)) permSet.add(p)
        })
      }
    }
  }

  const permissions = Array.from(permSet)
  return {
    rankName,
    permissions,
    canAccessAdmin: permissions.length > 0,
  }
}

async function requireDiscordAuth(req, res, next) {
  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  if (!token) {
    return res.status(401).json({ error: 'Discord oturumu gerekli.' })
  }
  try {
    const user = await resolveDiscordUser(token)
    if (!user?.id) {
      return res.status(401).json({ error: 'Geçersiz veya süresi dolmuş Discord oturumu.' })
    }
    const store = readStore()
    const memberInfo = await getMemberRolesAndStatus(user.id)
    const access = computeUserAccess(memberInfo, store.roleRanks)
    req.auth = { user, memberInfo, ...access }
    next()
  } catch (err) {
    console.error('[Auth] Doğrulama hatası:', err)
    return res.status(500).json({ error: 'Kimlik doğrulama sırasında sunucu hatası oluştu.' })
  }
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.auth?.permissions?.includes(permission)) {
      return res.status(403).json({ error: `Bu işlem için '${permission}' yetkisi gerekiyor.` })
    }
    next()
  }
}

// --- Public routes ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, bot: getBotStatus() })
})

app.get('/api/content', (_req, res) => {
  const store = readStore()
  res.json({
    updates: store.updates,
    scriptUpdates: store.scriptUpdates,
    rules: store.rules,
  })
})

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()
  res.write('data: {"type":"connected"}\n\n')
  sseClients.add(res)
  req.on('close', () => sseClients.delete(res))
})

// --- Authenticated user permissions ---
app.get('/api/me/permissions', requireDiscordAuth, (req, res) => {
  res.json({
    user: req.auth.user,
    member: req.auth.memberInfo,
    rankName: req.auth.rankName,
    permissions: req.auth.permissions,
    canAccessAdmin: req.auth.canAccessAdmin,
    bot: getBotStatus(),
  })
})

// --- Admin routes (role-gated) ---
app.get('/api/admin/overview', requireDiscordAuth, requirePermission('overview'), (_req, res) => {
  const store = readStore()
  res.json({
    bot: getBotStatus(),
    counts: {
      updates: store.updates.length,
      scriptUpdates: store.scriptUpdates.length,
      rules: store.rules.length,
      mappedRoles: Object.keys(store.roleRanks).length,
    },
    latestScriptTag: store.scriptUpdates[0]?.tag || '—',
    latestScriptDate: store.scriptUpdates[0]?.date || '—',
  })
})

app.post('/api/admin/announcements', requireDiscordAuth, requirePermission('announcements'), (req, res) => {
  const { tag, date, title, body } = req.body || {}
  if (!title?.trim() || !body?.trim()) {
    return res.status(400).json({ error: 'Başlık ve içerik zorunludur.' })
  }
  const store = readStore()
  const today = new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit' })
  const item = {
    tag: (tag || 'DUYURU').trim().toUpperCase(),
    date: (date || today).trim(),
    title: title.trim(),
    body: body.trim(),
  }
  store.updates.unshift(item)
  writeStore(store)
  broadcastEvent({ type: 'update_added', item, updates: store.updates })
  res.json({ ok: true, updates: store.updates })
})

app.post('/api/admin/sync-channel', requireDiscordAuth, requirePermission('announcements'), async (req, res) => {
  const channelId = String(req.body?.channelId || '').trim()
  if (!channelId) {
    return res.status(400).json({ error: 'Kanal ID zorunludur.' })
  }
  const store = readStore()
  store.updatesChannelId = channelId
  writeStore(store)
  const result = await syncUpdatesChannelHistory(channelId)
  if (!result.ok) {
    return res.status(400).json({ error: result.reason })
  }
  broadcastEvent({ type: 'updates_synced', updates: result.updates })
  res.json(result)
})

app.delete('/api/admin/announcements/:index', requireDiscordAuth, requirePermission('announcements'), (req, res) => {
  const index = Number(req.params.index)
  const store = readStore()
  if (Number.isNaN(index) || index < 0 || index >= store.updates.length) {
    return res.status(404).json({ error: 'Duyuru bulunamadı.' })
  }
  store.updates.splice(index, 1)
  writeStore(store)
  res.json({ ok: true, updates: store.updates })
})

app.post('/api/admin/scripts', requireDiscordAuth, requirePermission('scripts'), (req, res) => {
  const { tag, date, title, body } = req.body || {}
  if (!title?.trim() || !body?.trim()) {
    return res.status(400).json({ error: 'Başlık ve içerik zorunludur.' })
  }
  const store = readStore()
  const today = new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit' })
  store.scriptUpdates.unshift({
    tag: (tag || 'SCRIPT').trim().toUpperCase(),
    date: (date || today).trim(),
    title: title.trim(),
    body: body.trim(),
  })
  writeStore(store)
  res.json({ ok: true, scriptUpdates: store.scriptUpdates })
})

app.delete('/api/admin/scripts/:index', requireDiscordAuth, requirePermission('scripts'), (req, res) => {
  const index = Number(req.params.index)
  const store = readStore()
  if (Number.isNaN(index) || index < 0 || index >= store.scriptUpdates.length) {
    return res.status(404).json({ error: 'Script güncellemesi bulunamadı.' })
  }
  store.scriptUpdates.splice(index, 1)
  writeStore(store)
  res.json({ ok: true, scriptUpdates: store.scriptUpdates })
})

app.post('/api/admin/rules', requireDiscordAuth, requirePermission('rules'), (req, res) => {
  const { category, title, body, points } = req.body || {}
  if (!category?.trim() || !title?.trim() || !body?.trim()) {
    return res.status(400).json({ error: 'Kategori, başlık ve açıklama zorunludur.' })
  }
  const store = readStore()
  const no = String(store.rules.length + 1).padStart(2, '0')
  const cleanPoints = Array.isArray(points)
    ? points.map((p) => String(p).trim()).filter(Boolean)
    : String(points || '')
        .split('\n')
        .map((p) => p.trim())
        .filter(Boolean)
  store.rules.push({
    no,
    category: category.trim().toUpperCase(),
    title: title.trim(),
    body: body.trim(),
    points: cleanPoints,
  })
  writeStore(store)
  res.json({ ok: true, rules: store.rules })
})

app.delete('/api/admin/rules/:index', requireDiscordAuth, requirePermission('rules'), (req, res) => {
  const index = Number(req.params.index)
  const store = readStore()
  if (Number.isNaN(index) || index < 0 || index >= store.rules.length) {
    return res.status(404).json({ error: 'Kural bulunamadı.' })
  }
  store.rules.splice(index, 1)
  store.rules = store.rules.map((r, i) => ({ ...r, no: String(i + 1).padStart(2, '0') }))
  writeStore(store)
  res.json({ ok: true, rules: store.rules })
})

app.get('/api/admin/discord-data', requireDiscordAuth, requirePermission('users'), (_req, res) => {
  const store = readStore()
  res.json({
    bot: getBotStatus(),
    roles: getGuildRoles(),
    members: getGuildMembers(),
    roleRanks: store.roleRanks,
    allPermissions: ALL_PERMISSIONS,
  })
})

app.put('/api/admin/role-ranks', requireDiscordAuth, requirePermission('users'), (req, res) => {
  const { roleId, rankName, permissions } = req.body || {}
  if (!roleId) {
    return res.status(400).json({ error: 'roleId zorunludur.' })
  }
  const store = readStore()
  const validPermissions = Array.isArray(permissions)
    ? permissions.filter((p) => ALL_PERMISSIONS.includes(p))
    : []

  if (validPermissions.length === 0) {
    delete store.roleRanks[roleId]
  } else {
    store.roleRanks[roleId] = {
      rankName: (rankName || 'Yetkili').trim(),
      permissions: validPermissions,
    }
  }
  writeStore(store)
  res.json({ ok: true, roleRanks: store.roleRanks })
})

app.listen(PORT, () => {
  console.log(`[Server] Hive York API çalışıyor: http://localhost:${PORT}`)
  startDiscordBot({ onUpdate: broadcastEvent })
})
