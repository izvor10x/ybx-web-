import { Client, GatewayIntentBits, PermissionFlagsBits } from 'discord.js'

let client = null
let activeGuild = null
let membersIntentEnabled = false
let lastError = null

function createClient(withMembersIntent) {
  const intents = [GatewayIntentBits.Guilds]
  if (withMembersIntent) {
    intents.push(GatewayIntentBits.GuildMembers)
  }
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

export async function startDiscordBot() {
  const token = process.env.DISCORD_BOT_TOKEN?.trim()
  if (!token) {
    lastError = 'DISCORD_BOT_TOKEN tanımlı değil.'
    console.warn('[Bot] DISCORD_BOT_TOKEN eksik, bot başlatılmadı.')
    return
  }

  const boot = async (withMembersIntent) => {
    const c = createClient(withMembersIntent)

    c.once('ready', async () => {
      client = c
      membersIntentEnabled = withMembersIntent
      lastError = null
      console.log(`[Bot] Giriş yapıldı: ${c.user.tag} (${c.user.id})`)
      try {
        activeGuild = await resolveGuild(c)
        if (activeGuild) {
          await syncGuildCache()
          console.log(`[Bot] Bağlı sunucu: ${activeGuild.name} (${activeGuild.id}) | Üye sayısı: ${activeGuild.memberCount}`)
        } else {
          console.warn('[Bot] Bot henüz hiçbir Discord sunucusunda bulunmuyor.')
        }
      } catch (err) {
        lastError = err?.message || String(err)
        console.error('[Bot] Sunucu bilgisi alınamadı:', lastError)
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
    await boot(true)
  } catch (err) {
    const msg = String(err?.message || err)
    if (msg.includes('disallowed intents') || msg.includes('Disallowed intent')) {
      console.warn('[Bot] Server Members Intent Discord Portal üzerinden aktif değil; temel modda başlatılıyor...')
      await boot(false)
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
