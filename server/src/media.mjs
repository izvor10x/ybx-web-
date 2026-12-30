import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import Busboy from 'busboy'
import { fileURLToPath } from 'node:url'

const dataDir = fileURLToPath(new URL('../data/media/', import.meta.url))
const metaPath = path.join(dataDir, 'metadata.json')
const maxFileSize = 100 * 1024 * 1024
const allowed = new Map([
  ['image/jpeg', 'image'], ['image/png', 'image'], ['image/webp', 'image'], ['image/gif', 'image'],
  ['video/mp4', 'video'], ['video/webm', 'video'], ['video/quicktime', 'video'],
  ['audio/mpeg', 'audio'], ['audio/mp3', 'audio'], ['audio/wav', 'audio'], ['audio/ogg', 'audio'], ['audio/webm', 'audio'],
  ['application/zip', 'archive'], ['application/x-7z-compressed', 'archive'], ['application/gzip', 'archive'],
  ['text/plain', 'log'], ['application/json', 'log'],
])

function ensure() {
  fs.mkdirSync(dataDir, { recursive: true })
  if (!fs.existsSync(metaPath)) fs.writeFileSync(metaPath, '[]', 'utf8')
}
function read() {
  ensure()
  try { const value = JSON.parse(fs.readFileSync(metaPath, 'utf8')); return Array.isArray(value) ? value : [] } catch { return [] }
}
function write(items) {
  ensure()
  const tmp = `${metaPath}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8')
  fs.renameSync(tmp, metaPath)
}
function cleanName(name) { return String(name || 'dosya').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) }
function publicItem(item) {
  const { ownerId, storageName, ...safe } = item
  return safe
}
function accessRoleIds() {
  return String(process.env.FIVEM_ACCESS_ROLE_IDS || '1509592606689067090,1509592605036515420,1509592760066506833')
    .split(',').map(x => x.trim()).filter(Boolean)
}
export function hasServerAccess(auth) {
  if (!auth?.memberInfo?.inGuild) return false
  if (auth.memberInfo.roleIds?.includes(process.env.GOD_ROLE_ID || '1509578239402836018')) return true
  return auth.memberInfo.roleIds?.some(id => accessRoleIds().includes(id)) === true
}
export function mediaCanRead(item, auth) {
  return item.visibility === 'public' || item.ownerId === auth?.user?.id || auth?.permissions?.includes('media')
}
export function listMedia(auth, { category = '', mine = false } = {}) {
  return read().filter(item => mediaCanRead(item, auth) && (!category || item.category === category) && (!mine || item.ownerId === auth.user.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicItem)
}
export function getMedia(id) { return read().find(item => item.id === id) }
export function createShareLink(id, auth) {
  const items = read(); const item = items.find(x => x.id === id)
  if (!item || (item.ownerId !== auth?.user?.id && !auth?.permissions?.includes('media'))) return null
  if (!item.shareToken) { item.shareToken = randomUUID(); write(items) }
  return item.shareToken
}
export function getMediaByShareToken(token) { return read().find(item => item.shareToken === token) }
export function removeMedia(id, auth) {
  const items = read(); const item = items.find(x => x.id === id)
  if (!item || (item.ownerId !== auth.user.id && !auth.permissions?.includes('media'))) return false
  try { fs.rmSync(path.join(dataDir, item.storageName), { force: true }) } catch {}
  write(items.filter(x => x.id !== id)); return true
}
export function parseUpload(req, auth) {
  return new Promise((resolve, reject) => {
    const bb = Busboy({ headers: req.headers, limits: { files: 1, fileSize: maxFileSize, fields: 5, parts: 7 } })
    let meta = { title: '', description: '', visibility: 'private', category: 'arsiv' }
    let file, output, size = 0, hash = createHash('sha256'), failed = false
    bb.on('field', (name, value) => { if (['title', 'description', 'visibility', 'category'].includes(name)) meta[name] = String(value).slice(0, name === 'description' ? 1000 : 120) })
    bb.on('file', (_name, stream, info) => {
      const contentType = String(info.mimeType || '').toLowerCase().split(';')[0]
      const mediaType = allowed.get(contentType)
      if (!mediaType || file) { stream.resume(); failed = true; return reject(new Error('Bu dosya türü desteklenmiyor.')) }
      const id = randomUUID(); const storageName = `${id}.bin`; const target = path.join(dataDir, storageName)
      ensure(); output = fs.createWriteStream(target); file = { id, storageName, originalName: cleanName(info.filename), contentType, mediaType, target }
      stream.on('data', chunk => { size += chunk.length; hash.update(chunk) })
      stream.on('limit', () => { failed = true; output.destroy(); fs.rmSync(target, { force: true }); reject(new Error('Dosya 100 MB sınırını aşıyor.')) })
      stream.pipe(output)
    })
    bb.on('finish', () => {
      if (failed) return
      if (!file || !output) return reject(new Error('Dosya seçilmedi.'))
      output.on('close', () => {
        if (failed) return
        const item = { id: file.id, ownerId: auth.user.id, ownerName: auth.user.global_name || auth.user.username, originalName: file.originalName, contentType: file.contentType, mediaType: file.mediaType, size, sha256: hash.digest('hex'), storageName: file.storageName, title: meta.title || file.originalName, description: meta.description, visibility: meta.visibility === 'public' ? 'public' : 'private', category: ['arsiv', 'crash', 'forum'].includes(meta.category) ? meta.category : 'arsiv', createdAt: new Date().toISOString() }
        const items = read(); items.push(item); write(items); resolve(publicItem(item))
      })
    })
    bb.on('error', reject)
    req.pipe(bb)
  })
}
export { dataDir, maxFileSize }
