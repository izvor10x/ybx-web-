import { Client, GatewayIntentBits, PermissionFlagsBits } from 'discord.js'
import { readStore, writeStore } from './store.mjs'
import { attachApplicationBot, applicationChannels, validateDestinations } from './application-discord.mjs'
import { CHANNELS } from './applications.mjs'

let client = null
let activeGuild = null
let membersIntentEnabled = false
let messageContentEnabled = false
let lastError = null
let onUpdateCallback = null
let retryTimer = null

function formatDiscordDate(date) {
  return new Date(date).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  })
}

function cleanDiscordText(text) {
  return String(text || '')
    .replace(/<@!?\d+>/g, '@üye')
    .replace(/<@&\d+>/g, '@rol')
    .replace(/<#\d+>/g, '#kanal')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/:[a-zA-Z0-9_]{2,}:/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function messageToUpdateItem(msg) {
  const embed = msg.embeds?.[0]
  const attachment = msg.attachments?.find((item) => item.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(item.url || ''))
  const imageUrl = attachment?.url || embed?.image?.url || embed?.thumbnail?.url || ''
  const rawText = cleanDiscordText(msg.content) || cleanDiscordText(embed?.description)
  const embedTitle = cleanDiscordText(embed?.title)

  if (!rawText && !embedTitle) return null

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let title = embedTitle || lines[0] || 'Yeni Güncelleme'
  let body = embedTitle ? rawText : lines.slice(1).join('\n')

  if (!body) {
    body = title
    if (title.length <= 52) {
      title = 'Şehir Güncellemesi'
    }
  }

  return {
    sourceMessageId: msg.id,
    tag: 'GÜNCELLEME',
    date: formatDiscordDate(msg.createdAt),
    title,
    body,
    ...(imageUrl ? { imageUrl } : {}),
    createdTimestamp: msg.createdTimestamp || Date.now(),
  }
}

export function getConfiguredUpdatesChannelId() {
  const fromEnv = process.env.DISCORD_UPDATES_CHANNEL_ID?.trim()
  if (fromEnv) return fromEnv
  return readStore().updatesChannelId?.trim() || ''
}

export async function syncUpdatesChannelHistory(channelId = getConfiguredUpdatesChannelId()) {
  if (applicationChannels().has(channelId)) return { ok: false, added: 0, total: 0, reason: 'Başvuru kanalı kamuya açık duyuru akışına bağlanamaz.' }
  if (!client?.isReady() || !channelId) {
    return { ok: false, added: 0, total: 0, reason: 'Bot hazır değil veya kanal ID tanımlı değil.' }
  }
  try {
    const channel = await client.channels.fetch(channelId)
    if (!channel || !channel.isTextBased()) {
      return { ok: false, added: 0, total: 0, reason: 'Metin kanalı bulunamadı.' }
    }

    const fetched = []
    let beforeId = undefined
    for (let i = 0; i < 5; i++) {
      const batch = await channel.messages.fetch({ limit: 100, ...(beforeId ? { before: beforeId } : {}) })
      if (!batch.size) break
      fetched.push(...batch.values())
      beforeId = batch.last().id
      if (batch.size < 100) break
    }

    const store = readStore()
    const existingItems = new Map(store.updates.filter((u) => u.sourceMessageId).map((u) => [u.sourceMessageId, u]))
    const newItems = []
    let restoredTitles = 0

    for (const msg of fetched) {
      if (msg.author?.id === client.user?.id && /\bHY-[A-F0-9]{24}\b/.test(msg.content || '')) continue
      const item = messageToUpdateItem(msg)
      if (item) {
        const existing = existingItems.get(msg.id)
        if (existing) {
          // Recover only titles previously shortened by the importer, never replace the stored body.
          const prefix = existing.title?.endsWith('...') ? existing.title.slice(0, -3) : ''
          if (prefix && item.title.startsWith(prefix) && item.title.length > existing.title.length) {
            existing.title = item.title
            restoredTitles++
          }
          if (item.imageUrl && !existing.imageUrl) {
            existing.imageUrl = item.imageUrl
            restoredTitles++
          }
          continue
        }
        newItems.push(item)
        existingItems.set(msg.id, item)
      }
    }

    if (newItems.length > 0) {
      newItems.sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0))
      store.updates = [...newItems, ...store.updates]
    }
    if (newItems.length || restoredTitles) writeStore(store)

    console.log(`[Bot] Kanal geçmişi senkronize edildi (${channelId}): ${newItems.length} yeni güncelleme eklendi.`)
    return { ok: true, added: newItems.length, restoredTitles, total: store.updates.length, updates: store.updates }
  } catch (err) {
    console.error('[Bot] Kanal geçmişi çekilemedi:', err?.message || err)
    return { ok: false, added: 0, total: 0, reason: err?.message || 'Kanal mesajları okunamadı.' }
  }
}

function createClient(withMembersIntent, withMessageContent) {
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages]
  if (withMembersIntent) intents.push(GatewayIntentBits.GuildMembers)
  if (withMessageContent) intents.push(GatewayIntentBits.MessageContent)
  return new Client({ intents })
}

async function resolveGuild(c) {
  const configuredGuildId = process.env.DISCORD_GUILD_ID?.trim()
  if (configuredGuildId) {
    return await c.guilds.fetch(configuredGuildId)
  }
  // Prefer the explicitly supplied Hive York application channel over an arbitrary guild.
  for (const channelId of [CHANNELS.submitted, getConfiguredUpdatesChannelId()].filter(Boolean)) {
    try {
      const channel = await c.channels.fetch(channelId)
      if (channel?.guildId) return await c.guilds.fetch(channel.guildId)
    } catch { /* fall back only when the bot is in a single guild */ }
  }
  await c.guilds.fetch()
  if (c.guilds.cache.size === 1) return c.guilds.cache.first()
  if (c.guilds.cache.size > 1) throw new Error('Birden fazla Discord sunucusu bulundu. DISCORD_GUILD_ID tanımlanmalı.')
  return null
}

async function syncGuildCache() {
  if (!activeGuild) return
  try {
    await activeGuild.roles.fetch()
  } catch (err) {
    console.warn('[Bot] Roller alınamadı:', err?.message || err)
  }
  if (membersIntentEnabled) {
    try {
      await activeGuild.members.fetch()
    } catch (err) {
      console.warn('[Bot] Üyeler önbelleğe alınamadı:', err?.message || err)
    }
  }
}

export async function startDiscordBot({ onUpdate } = {}) {
  onUpdateCallback = onUpdate || null
  const token = process.env.DISCORD_BOT_TOKEN?.trim()
  if (!token) {
    lastError = 'DISCORD_BOT_TOKEN tanımlı değil.'
    console.warn('[Bot] DISCORD_BOT_TOKEN eksik, bot başlatılmadı.')
    return
  }

  const boot = async (withMembersIntent, withMessageContent) => {
    const c = createClient(withMembersIntent, withMessageContent)
    const startApplications = attachApplicationBot(c, () => activeGuild)

    c.once('ready', async () => {
      client = c
      membersIntentEnabled = withMembersIntent
      messageContentEnabled = withMessageContent
      lastError = null
      console.log(`[Bot] Giriş yapıldı: ${c.user.tag} (${c.user.id})`)
      try {
        activeGuild = await resolveGuild(c)
        if (activeGuild) {
          void startApplications()
          await syncGuildCache()
          console.log(`[Bot] Bağlı sunucu: ${activeGuild.name} (${activeGuild.id}) | Üye sayısı: ${activeGuild.memberCount}`)
          const channelId = getConfiguredUpdatesChannelId()
          if (channelId) {
            const result = await syncUpdatesChannelHistory(channelId)
            if (result.ok && (result.added || result.restoredTitles)) {
              onUpdateCallback?.({ type: 'updates_synced', updates: result.updates })
            }
          }
        } else {
          console.warn('[Bot] Bot henüz hiçbir Discord sunucusunda bulunmuyor.')
        }
      } catch (err) {
        lastError = err?.message || String(err)
        console.error('[Bot] Sunucu bilgisi alınamadı:', lastError)
      }
    })

    c.on('messageCreate', (msg) => {
      const targetChannelId = getConfiguredUpdatesChannelId()
      if (!targetChannelId || msg.channelId !== targetChannelId) return
      if (applicationChannels().has(targetChannelId) || (msg.author?.id === c.user?.id && /\bHY-[A-F0-9]{24}\b/.test(msg.content || ''))) return
      const item = messageToUpdateItem(msg)
      if (!item) return

      const store = readStore()
      if (store.updates.some((u) => u.sourceMessageId === item.sourceMessageId)) return
      store.updates.unshift(item)
      writeStore(store)
      console.log(`[Bot] Yeni kanal güncellemesi eklendi: ${item.title}`)
      if (onUpdateCallback) {
        onUpdateCallback({ type: 'update_added', item, updates: store.updates })
      }
    })

    c.on('guildCreate', async (guild) => {
      if (!activeGuild && (!process.env.DISCORD_GUILD_ID || process.env.DISCORD_GUILD_ID === guild.id) && c.guilds.cache.size === 1) {
        activeGuild = guild
        await syncGuildCache()
        void startApplications()
      }
    })

    await c.login(token)
  }

  for (const [members, messages] of [[true, true], [false, true], [false, false]]) {
    try {
      await boot(members, messages)
      if (retryTimer) clearTimeout(retryTimer)
      retryTimer = null
      return
    } catch (err) {
      const msg = String(err?.message || err)
      if (/disallowed intent/i.test(msg) && (members || messages)) {
        console.warn('[Bot] Discord intent izni eksik; daha sınırlı mod deneniyor.')
        continue
      }
      lastError = msg
      console.error('[Bot] Başlatma hatası:', msg)
      if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|network|fetch failed/i.test(msg) && !retryTimer) {
        console.log('[Bot] Bağlantı 30 saniye sonra yeniden denenecek.')
        retryTimer = setTimeout(() => { retryTimer = null; void startDiscordBot({ onUpdate }) }, 30000)
        retryTimer.unref()
      }
      return
    }
  }

}

export function getBotStatus() {
  return {
    connected: Boolean(client?.isReady()),
    botTag: client?.user?.tag || null,
    botId: client?.user?.id || process.env.DISCORD_BOT_CLIENT_ID || null,
    guildId: activeGuild?.id || null,
    guildName: activeGuild?.name || null,
    memberCount: activeGuild?.memberCount || 0,
    roleCount: activeGuild ? activeGuild.roles.cache.filter((r) => r.id !== activeGuild.id).size : 0,
    membersIntentEnabled,
    messageContentEnabled,
    updatesChannelId: getConfiguredUpdatesChannelId(),
    lastError,
  }
}

export function getGuildRoles() {
  if (!activeGuild) return []
  return activeGuild.roles.cache
    .filter((role) => role.id !== activeGuild.id)
    .sort((a, b) => b.position - a.position)
    .map((role) => ({
      id: role.id,
      name: role.name,
      color: role.hexColor === '#000000' ? '#a6a49d' : role.hexColor,
      position: role.position,
      managed: role.managed,
      isAdmin: role.permissions.has(PermissionFlagsBits.Administrator),
      memberCount: role.members.size,
    }))
}

export function getGuildMembers() {
  if (!activeGuild) return []
  return activeGuild.members.cache
    .filter((m) => !m.user.bot)
    .sort((a, b) => b.roles.highest.position - a.roles.highest.position)
    .map((member) => ({
      id: member.id,
      username: member.user.username,
      displayName: member.displayName || member.user.globalName || member.user.username,
      avatarUrl: member.user.displayAvatarURL({ size: 128 }),
      isOwner: activeGuild.ownerId === member.id,
      isDiscordAdmin: member.permissions.has(PermissionFlagsBits.Administrator),
      highestRole: member.roles.highest.id !== activeGuild.id
        ? {
            id: member.roles.highest.id,
            name: member.roles.highest.name,
            color: member.roles.highest.hexColor === '#000000' ? '#a6a49d' : member.roles.highest.hexColor,
          }
        : null,
      roles: member.roles.cache
        .filter((r) => r.id !== activeGuild.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.hexColor === '#000000' ? '#a6a49d' : r.hexColor,
        })),
    }))
}

export async function getDiscordProfiles(userIds = []) {
  const profiles = []
  for (const id of userIds) {
    try {
      const user = await client?.users.fetch(String(id), { force: true })
      if (!user) continue
      profiles.push({
        id: user.id,
        username: user.username,
        displayName: user.globalName || user.username,
        avatarUrl: user.displayAvatarURL({ size: 256 }),
      })
    } catch {
      profiles.push({ id: String(id), username: String(id), displayName: 'Discord kullanıcısı', avatarUrl: '' })
    }
  }
  return profiles
}

export async function getMemberRolesAndStatus(userId) {
  if (!activeGuild || !userId) {
    return {
      inGuild: false,
      isOwner: false,
      isDiscordAdmin: false,
      roleIds: [],
      roles: [],
    }
  }
  try {
    const member = await activeGuild.members.fetch({ user: userId, force: true })
    const roles = member.roles.cache
      .filter((r) => r.id !== activeGuild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor === '#000000' ? '#a6a49d' : r.hexColor,
      }))
    return {
      inGuild: true,
      isOwner: activeGuild.ownerId === member.id,
      isDiscordAdmin: member.permissions.has(PermissionFlagsBits.Administrator),
      roleIds: roles.map((r) => r.id),
      roles,
    }
  } catch {
    return {
      inGuild: false,
      isOwner: false,
      isDiscordAdmin: false,
      roleIds: [],
      roles: [],
    }
  }
}

export async function validateApplicationDestinations(form) {
  return validateDestinations(activeGuild, form, getConfiguredUpdatesChannelId())
}
