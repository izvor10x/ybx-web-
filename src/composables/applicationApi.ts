import { getApiBase } from './useDiscordAuth'
export const applicationStatuses: Record<string,string> = { pending:'İnceleme bekliyor', reviewing:'Okundu / incelemede', approved:'Onaylandı', rejected:'Reddedildi' }
export function applicationDate(timestamp: number | null | undefined) { return timestamp ? new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Istanbul'}).format(timestamp) : '—' }
export async function applicationApi(token: string, path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${getApiBase()}${path}`, { method, headers: { Authorization:`Bearer ${token}`, ...(body!==undefined?{'Content-Type':'application/json'}:{}) }, ...(body!==undefined?{body:JSON.stringify(body)}:{}), cache:'no-store' })
  const data = await res.json().catch(()=>({}))
  if (!res.ok) throw new Error(data.error || `İşlem başarısız (${res.status}).`)
  return data
}
