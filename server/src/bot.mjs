import { Client, GatewayIntentBits, PermissionFlagsBits } from 'discord.js'
import { readStore, writeStore } from './store.mjs'

let client = null
let activeGuild = null
let membersIntentEnabled = false
let messageContentEnabled = false
let lastError = null
let onUpdateCallback = null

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
  const rawText = cleanDiscordText(msg.content) || cleanDiscordText(embed?.description)
  const embedTitle = cleanDiscordText(embed?.title)

  if (!rawText && !embedTitle) return null

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let title = embedTitle || lines[0] || 'Yeni Güncelleme'
  let body = embedTitle ? rawText : lines.slice(1).join('\n')

  if (!body) {
    body = title
    if (title.length > 52) {
      title = `${title.slice(0, 49)}...`
    } else {
      title = 'Şehir Güncellemesi'
    }
  } else if (title.length > 72) {
    title = `${title.slice(0, 69)}...`
  }

  return {
    sourceMessageId: msg.id,
    tag: 'GÜNCELLEME',
    date: formatDiscordDate(msg.createdAt),
    title,
    body,
    createdTimestamp: msg.createdTimestamp || Date.now(),
  }
}

export function getConfiguredUpdatesChannelId() {
  const fromEnv = process.env.DISCORD_UPDATES_CHANNEL_ID?.trim()
  if (fromEnv) return fromEnv
  return readStore().updatesChannelId?.trim() || ''
}

export async function syncUpdatesChannelHistory(channelId = getConfiguredUpdatesChannelId()) {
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
    const existingIds = new Set(store.updates.map((u) => u.sourceMessageId).filter(Boolean))
    const newItems = []

    for (const msg of fetched) {
      if (existingIds.has(msg.id)) continue
      const item = messageToUpdateItem(msg)
      if (item) {
        newItems.push(item)
        existingIds.add(msg.id)
      }
    }

    if (newItems.length > 0) {
      newItems.sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0))
      store.updates = [...newItems, ...store.updates]
      writeStore(store)
    }

    console.log(`[Bot] Kanal geçmişi senkronize edildi (${channelId}): ${newItems.length} yeni güncelleme eklendi.`)
    return { ok: true, added: newItems.length, total: store.updates.length, updates: store.updates }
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
  await c.guilds.fetch()
  return c.guilds.cache.first() || null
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

    c.once('ready', async () => {
      client = c
      membersIntentEnabled = withMembersIntent
      messageContentEnabled = withMessageContent
      lastError = null
      console.log(`[Bot] Giriş yapıldı: ${c.user.tag} (${c.user.id})`)
      try {
        activeGuild = await resolveGuild(c)
        if (activeGuild) {
          await syncGuildCache()
          console.log(`[Bot] Bağlı sunucu: ${activeGuild.name} (${activeGuild.id}) | Üye sayısı: ${activeGuild.memberCount}`)
          const channelId = getConfiguredUpdatesChannelId()
          if (channelId) {
            await syncUpdatesChannelHistory(channelId)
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
      if (!activeGuild) {
        activeGuild = guild
        await syncGuildCache()
      }
    })

    await c.login(token)
  }

  try {
    await boot(true, true)
  } catch (err) {
    const msg = String(err?.message || err)
    if (msg.includes('disallowed intents') || msg.includes('Disallowed intent')) {
      console.warn('[Bot] Bazı Privileged Intent izinleri Discord Portalda kapalı; temel mesaj/sunucu modu deneniyor...')
      try {
        await boot(false, true)
      } catch (err2) {
        const msg2 = String(err2?.message || err2)
        if (msg2.includes('disallowed intents') || msg2.includes('Disallowed intent')) {
          console.warn('[Bot] Message Content Intent de kapalı; temel modda başlatılıyor...')
          await boot(false, false)
        } else {
          lastError = msg2
          console.error('[Bot] Başlatma hatası:', msg2)
        }
      }
    } else {
      lastError = msg
      console.error('[Bot] Başlatma hatası:', msg)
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
    const member = await activeGuild.members.fetch(userId)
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
