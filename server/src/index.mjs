import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { ALL_PERMISSIONS, GOD_ROLE_ID, readStore, writeStore } from './store.mjs'
import { applicationStore } from './applications.mjs'
import { registerApplicationRoutes, rateLimit } from './application-routes.mjs'
import { applicationChannels } from './application-discord.mjs'
import { createReadStream } from 'node:fs'
import { createShareLink, getMedia, getMediaByShareToken, hasServerAccess, listMedia, mediaCanRead, parseUpload, removeMedia } from './media.mjs'
import { readSnapshot, saveSnapshot, verifyBridgeRequest } from './fivem-bridge.mjs'
import {
  getBotStatus,
  getGuildMembers,
  getGuildRoles,
  getMemberRolesAndStatus,
  getDiscordProfiles,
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

app.disable('x-powered-by')
// Set only when deployed behind a known, trusted reverse proxy (never accept arbitrary forwarded IPs).
if (process.env.TRUST_PROXY === 'loopback') app.set('trust proxy', 'loopback')
const allowedOrigins = new Set(['http://localhost:5174','http://localhost:5173','http://127.0.0.1:5174','http://127.0.0.1:5173', ...(process.env.ALLOWED_ORIGINS || '').split(',').map(x=>x.trim()).filter(Boolean)])
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin)), credentials: false }))
app.use((_req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');next()})
app.use('/api', rateLimit({limit:240,windowMs:60000,key:r=>r.ip}))
app.use(express.json({ limit: '96kb', strict: true, verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer) } }))

// Discord token doğrulama önbelleği (60 sn) — Discord API rate limit koruması
const tokenCache = new Map()

async function resolveDiscordUser(accessToken) {
  const cacheKey = createHash('sha256').update(accessToken).digest('hex')
  const cached = tokenCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user
  }
  const response = await fetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return null
  const user = await response.json()
  if (tokenCache.size >= 2000) tokenCache.delete(tokenCache.keys().next().value)
  tokenCache.set(cacheKey, { user, expiresAt: Date.now() + 60_000 })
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

const authRate = rateLimit({ limit: 100, windowMs: 60000, key: r => r.ip })
function requireDiscordAuth(req, res, next) {
  return authRate(req, res, () => authenticateDiscord(req, res, next))
}
async function authenticateDiscord(req, res, next) {
  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  if (!token || token.length > 512 || !/^[A-Za-z0-9._~-]+$/.test(token)) {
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

function requireServerAccess(req, res, next) {
  if (!hasServerAccess(req.auth)) return res.status(403).json({ error: 'Bu alan yalnızca sunucuya giriş hakkı olan üyeler içindir.' })
  next()
}

// --- Public routes ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, bot: getBotStatus() })
})

app.get('/api/server/snapshot', (_req, res) => {
  const snapshot = readSnapshot()
  res.json({ updatedAt: snapshot.updatedAt, online: snapshot.online })
})
app.get('/api/characters', async (_req, res) => {
  const snapshot = readSnapshot()
  const approvedStories = applicationStore().approvedCharacterStories()
  const source = Array.isArray(snapshot.characters) ? snapshot.characters : (snapshot.players || [])
  const characters = source.filter(player => player.character && (player.character.firstName || player.character.lastName)).map(player => ({
    citizenid: player.citizenid || '',
    discordId: player.discordId || '',
    name: [player.character.firstName, player.character.lastName].filter(Boolean).join(' ') || 'İsimsiz karakter',
    story: approvedStories.get(String(player.discordId || '')) || player.character.story || '',
    avatarUrl: player.character.avatarUrl || '',
    approved: player.character.approved === true,
    money: player.money || { cash: 0, bank: 0 },
    job: player.job || null,
    gang: player.gang || null,
  }))
  res.json({ characters })
})
app.get('/api/team', async (_req, res) => {
  const members = await getDiscordProfiles([
    '1059767976380866621',
    '938754386547576862',
    '870764278997733396',
    '1253716085262520351',
  ])
  const roles = {
    '1059767976380866621': 'Project Leader / Lead Developer',
    '938754386547576862': 'Project Leader',
    '870764278997733396': 'Project Leader',
    '1253716085262520351': 'Admin',
  }
  res.json({ members: members.map(member => ({ ...member, role: roles[member.id] || 'Hive York Ekibi' })) })
})
app.post('/api/integrations/fivem/snapshot', (req, res) => {
  if (!verifyBridgeRequest(req)) return res.status(401).json({ error: 'Geçersiz FiveM köprü imzası.' })
  res.json({ ok: true, snapshot: saveSnapshot(req.body) })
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
    serverAccessGranted: hasServerAccess(req.auth),
  })
})

// --- Private media vault ---
app.get('/api/media/public', (req, res) => {
  res.json({ items: listMedia(null, { category: String(req.query.category || '') }).filter(item => item.visibility === 'public') })
})
app.get('/api/media/public/:id/content', (req, res) => {
  const item = getMedia(req.params.id)
  if (!item || item.visibility !== 'public') return res.status(404).end()
  res.setHeader('Content-Type', item.contentType)
  res.setHeader('Content-Disposition', `${item.contentType.startsWith('image/') ? 'inline' : 'attachment'}; filename="${item.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  createReadStream(new URL(`../data/media/${item.storageName}`, import.meta.url)).on('error', () => res.status(404).end()).pipe(res)
})
app.get('/api/media/share/:token/content', (req, res) => {
  const item = getMediaByShareToken(String(req.params.token || ''))
  if (!item) return res.status(404).end()
  res.setHeader('Content-Type', item.contentType)
  res.setHeader('Content-Disposition', `${item.contentType.startsWith('image/') ? 'inline' : 'attachment'}; filename="${item.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  createReadStream(new URL(`../data/media/${item.storageName}`, import.meta.url)).on('error', () => res.status(404).end()).pipe(res)
})
app.get('/api/media', requireDiscordAuth, requireServerAccess, (req, res) => {
  res.json({ items: listMedia(req.auth, { category: String(req.query.category || ''), mine: req.query.mine === '1' }) })
})
app.post('/api/media', requireDiscordAuth, requireServerAccess, async (req, res) => {
  try { res.status(201).json({ item: await parseUpload(req, req.auth) }) }
  catch (err) { res.status(400).json({ error: err.message || 'Dosya yüklenemedi.' }) }
})
app.get('/api/media/:id/content', requireDiscordAuth, requireServerAccess, (req, res) => {
  const item = getMedia(req.params.id)
  if (!item || !mediaCanRead(item, req.auth)) return res.status(404).end()
  res.setHeader('Content-Type', item.contentType)
  res.setHeader('Content-Disposition', `${item.contentType.startsWith('image/') ? 'inline' : 'attachment'}; filename="${item.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  createReadStream(new URL(`../data/media/${item.storageName}`, import.meta.url)).on('error', () => res.status(404).end()).pipe(res)
})
app.post('/api/media/:id/share', requireDiscordAuth, requireServerAccess, (req, res) => {
  const token = createShareLink(req.params.id, req.auth)
  if (!token) return res.status(404).json({ error: 'Dosya bulunamadı veya paylaşma yetkin yok.' })
  res.json({ url: `${req.protocol}://${req.get('host')}/api/media/share/${token}/content` })
})
app.delete('/api/media/:id', requireDiscordAuth, requireServerAccess, (req, res) => {
  if (!removeMedia(req.params.id, req.auth)) return res.status(404).json({ error: 'Dosya bulunamadı veya silme yetkin yok.' })
  res.json({ ok: true })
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

app.get('/api/admin/game/overview', requireDiscordAuth, requirePermission('gameAdmin'), (_req, res) => {
  const snapshot = readSnapshot()
  const players = Array.isArray(snapshot.players) ? snapshot.players.filter(player => player.online === true || player.source !== null) : []
  const characters = Array.isArray(snapshot.characters) ? snapshot.characters : players
  res.json({
    updatedAt: snapshot.updatedAt,
    online: Number(snapshot.online) || players.length,
    players,
    characters,
    economy: characters.reduce((summary, player) => ({
      cash: summary.cash + (Number(player.money?.cash) || 0),
      bank: summary.bank + (Number(player.money?.bank) || 0),
    }), { cash: 0, bank: 0 }),
  })
})

app.post('/api/admin/announcements', requireDiscordAuth, requirePermission('announcements'), (req, res) => {
  const { tag, date, title, body, imageUrl } = req.body || {}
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
    ...(typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl.trim()) ? { imageUrl: imageUrl.trim() } : {}),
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
  if (applicationChannels().has(channelId)) return res.status(400).json({error:'Başvuru kanalı duyuru akışına bağlanamaz.'})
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
  if (roleId === GOD_ROLE_ID) return res.status(403).json({error:'GOD rolünün yetkileri değiştirilemez.'})
  const god = req.auth.memberInfo.roleIds.includes(GOD_ROLE_ID)
  const previousPermissions = store.roleRanks[roleId]?.permissions || []
  if (!god && [...previousPermissions,...validPermissions].some(p=>['applications','applicationForms','users'].includes(p) || !req.auth.permissions.includes(p))) {
    return res.status(403).json({error:'Bu hassas yetkileri yalnızca GOD rolü yönetebilir.'})
  }
  if (!getGuildRoles().some(role=>role.id===roleId)) return res.status(400).json({error:'Discord rolü bulunamadı.'})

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

registerApplicationRoutes(app, { requireDiscordAuth, requirePermission })

// Deployment mode: serve the compiled Vue site and API from the same HTTPS origin.
if (process.env.SERVE_STATIC === '1') {
  const staticRoot = fileURLToPath(new URL('../../dist/', import.meta.url))
  app.use(express.static(staticRoot, { index: 'index.html' }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile('index.html', { root: staticRoot })
  })
}

app.use((err,_req,res,_next)=>{
  if (err.type === 'entity.too.large') return res.status(413).json({error:'İstek boyutu çok büyük.'})
  if (err.type === 'entity.parse.failed') return res.status(400).json({error:'Geçersiz JSON.'})
  console.error('[API]',err.message)
  res.status(500).json({error:'Sunucu işlemi tamamlayamadı.'})
})

app.listen(PORT, process.env.API_HOST || '127.0.0.1', () => {
  console.log(`[Server] Hive York API çalışıyor: http://localhost:${PORT}`)
  startDiscordBot({ onUpdate: broadcastEvent })
})
