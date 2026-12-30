import fs from 'node:fs'
import path from 'node:path'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const snapshotPath = fileURLToPath(new URL('../data/fivem-snapshot.json', import.meta.url))
const usedNonces = new Map()
function secret() { return String(process.env.FIVEM_BRIDGE_SECRET || '') }
export function verifyBridgeRequest(req) {
  const key = secret(); const timestamp = String(req.headers['x-ybx-timestamp'] || ''); const nonce = String(req.headers['x-ybx-nonce'] || '')
  const signature = String(req.headers['x-ybx-signature'] || '')
  const token = String(req.headers['x-ybx-token'] || '')
  if (!key || !/^\d{10,13}$/.test(timestamp) || !/^[a-zA-Z0-9_-]{12,80}$/.test(nonce)) return false
  const now = Date.now(); const sent = Number(timestamp); const ms = timestamp.length === 10 ? sent * 1000 : sent
  if (Math.abs(now - ms) > 5 * 60 * 1000 || usedNonces.has(nonce)) return false
  const body = req.rawBody || Buffer.from(JSON.stringify(req.body || {}))
  const expected = createHmac('sha256', key).update(`${timestamp}.${nonce}.`).update(body).digest('hex')
  const validHmac = /^[a-f0-9]{64}$/.test(signature) && timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  const validToken = token.length === key.length && timingSafeEqual(Buffer.from(token), Buffer.from(key))
  const ok = validHmac || validToken
  if (ok) { usedNonces.set(nonce, now + 5 * 60 * 1000); for (const [k, expiry] of usedNonces) if (expiry < now) usedNonces.delete(k) }
  return ok
}
export function saveSnapshot(payload) {
  const normalizePlayer = player => ({
    citizenid: String(player.citizenid || '').slice(0, 32),
    userId: Number.isFinite(Number(player.userId)) ? Number(player.userId) : null,
    discordId: String(player.discordId || '').replace(/^discord:/, '').slice(0, 20),
    source: Number.isInteger(player.source) ? player.source : null,
    online: player.online === true || Number.isInteger(player.source),
    ping: Math.max(0, Number(player.ping) || 0),
    name: String(player.name || '').slice(0, 120),
    playtimeMinutes: Math.max(0, Number(player.playtimeMinutes) || 0),
    money: player.money && typeof player.money === 'object' ? { cash: Math.max(0, Number(player.money.cash) || 0), bank: Math.max(0, Number(player.money.bank) || 0), crypto: Math.max(0, Number(player.money.crypto) || 0) } : { cash: 0, bank: 0, crypto: 0 },
    job: player.job && typeof player.job === 'object' ? { name: String(player.job.name || '').slice(0, 60), label: String(player.job.label || '').slice(0, 80), grade: Number(player.job.grade) || 0, onduty: player.job.onduty === true, type: String(player.job.type || '').slice(0, 40) } : null,
    gang: player.gang && typeof player.gang === 'object' ? { name: String(player.gang.name || '').slice(0, 60), label: String(player.gang.label || '').slice(0, 80), grade: Number(player.gang.grade) || 0 } : null,
    character: player.character && typeof player.character === 'object' ? { firstName: String(player.character.firstName || '').slice(0, 60), lastName: String(player.character.lastName || '').slice(0, 60), birthdate: String(player.character.birthdate || '').slice(0, 30), nationality: String(player.character.nationality || '').slice(0, 60), phone: String(player.character.phone || '').slice(0, 30), story: String(player.character.story || '').slice(0, 3000), avatarUrl: /^https:\/\//i.test(String(player.character.avatarUrl || '')) ? String(player.character.avatarUrl) : '', approved: player.character.approved === true } : null,
    metadata: player.metadata && typeof player.metadata === 'object' ? player.metadata : {},
    inventory: player.inventory && typeof player.inventory === 'object' ? player.inventory : {},
    phoneNumber: String(player.phoneNumber || '').slice(0, 30),
    vehicles: Array.isArray(player.vehicles) ? player.vehicles.slice(0, 100) : [],
    houses: Array.isArray(player.houses) ? player.houses.slice(0, 100) : [],
    position: player.position && typeof player.position === 'object' ? player.position : null,
    lastUpdated: String(player.lastUpdated || ''),
    lastLoggedOut: String(player.lastLoggedOut || ''),
  })
  const rawPlayers = Array.isArray(payload?.players) ? payload.players : []
  const rawCharacters = Array.isArray(payload?.characters) ? payload.characters : rawPlayers
  const clean = {
    updatedAt: new Date().toISOString(), online: Number.isInteger(payload?.online) ? Math.max(0, payload.online) : 0,
    players: rawPlayers.slice(0, 1000).map(normalizePlayer),
    characters: rawCharacters.slice(0, 2000).map(normalizePlayer),
  }
  fs.mkdirSync(path.dirname(snapshotPath), { recursive: true }); fs.writeFileSync(snapshotPath, JSON.stringify(clean, null, 2), 'utf8'); return clean
}
export function readSnapshot() {
  try { return JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) } catch { return { updatedAt: null, online: 0, players: [] } }
}
