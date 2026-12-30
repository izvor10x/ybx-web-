<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getApiBase } from '../composables/useDiscordAuth'

const props = defineProps<{ token: string }>()
type MediaItem = { id: string; title: string; description: string; originalName: string; mediaType: string; contentType: string; size: number; visibility: string; category: string; createdAt: string }
const items = ref<MediaItem[]>([]); const previews = ref<Record<string, string>>({}); const selected = ref(''); const title = ref(''); const description = ref(''); const visibility = ref('private'); const category = ref('arsiv'); const file = ref<File | null>(null); const busy = ref(false); const error = ref(''); const notice = ref('')
const api = getApiBase()
const headers = () => ({ Authorization: `Bearer ${props.token}` })
function choose(event: Event) { file.value = (event.target as HTMLInputElement).files?.[0] || null }
async function load() { const res = await fetch(`${api}/api/media?mine=1`, { headers: headers() }); if (!res.ok) return; items.value = (await res.json()).items || []; await Promise.all(items.value.filter(item => ['image', 'video', 'audio'].includes(item.mediaType)).map(async item => { const fileRes = await fetch(`${api}/api/media/${item.id}/content`, { headers: headers() }); if (fileRes.ok) previews.value[item.id] = URL.createObjectURL(await fileRes.blob()) })) }
async function upload() {
  if (!file.value || busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { const form = new FormData(); form.append('file', file.value); form.append('title', title.value); form.append('description', description.value); form.append('visibility', visibility.value); form.append('category', category.value); const res = await fetch(`${api}/api/media`, { method: 'POST', headers: headers(), body: form }); const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Yükleme başarısız.'); notice.value = 'Dosya güvenli arşive eklendi.'; file.value = null; title.value = ''; description.value = ''; await load() } catch (e: any) { error.value = e.message } finally { busy.value = false }
}
async function openItem(item: MediaItem) { const res = await fetch(`${api}/api/media/${item.id}/content`, { headers: headers() }); if (!res.ok) return; const blob = await res.blob(); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); setTimeout(() => URL.revokeObjectURL(url), 60000) }
async function copyLink(item: MediaItem) {
  let link = `${api || window.location.origin}/api/media/public/${item.id}/content`
  if (item.visibility !== 'public') {
    const share = await fetch(`${api}/api/media/${item.id}/share`, { method: 'POST', headers: headers() })
    const data = await share.json()
    if (!share.ok || !data.url) { notice.value = data.error || 'Paylaşım linki oluşturulamadı.'; return }
    link = data.url
  }
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    const input = document.createElement('input'); input.value = link; input.setAttribute('readonly', ''); input.style.position = 'fixed'; input.style.opacity = '0'; document.body.appendChild(input); input.select(); document.execCommand('copy'); input.remove()
  }
  notice.value = 'Direkt görsel/dosya linki kopyalandı.'
}
async function remove(item: MediaItem) { if (!confirm(`${item.title} silinsin mi?`)) return; await fetch(`${api}/api/media/${item.id}`, { method: 'DELETE', headers: headers() }); await load() }
function size(bytes: number) { return `${(bytes / 1024 / 1024).toFixed(1)} MB` }
onMounted(load)
</script>

<template>
  <div class="media-vault grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
    <section class="border border-ink/20 p-6 md:p-8"><div class="flex items-end justify-between gap-4 border-b border-ink/15 pb-5"><div><p class="text-[10px] font-black uppercase tracking-[.2em] text-acid">HIVE YORK MEDYA</p><h2 class="display mt-2 text-5xl">Kendi arşivin.</h2></div><span class="text-xs text-ink/45">{{ items.length }} dosya</span></div><div v-if="!items.length" class="py-20 text-center text-sm text-ink/50">Henüz arşivinde dosya yok.</div><div v-else class="mt-6 grid gap-3 sm:grid-cols-2"><article v-for="item in items" :key="item.id" class="media-card group"><button class="media-preview-button w-full text-left" @click="openItem(item)"><div class="media-icon"><img v-if="item.mediaType === 'image' && previews[item.id]" :src="previews[item.id]" :alt="item.title" /><video v-else-if="item.mediaType === 'video' && previews[item.id]" :src="previews[item.id]" muted /><audio v-else-if="item.mediaType === 'audio' && previews[item.id]" :src="previews[item.id]" controls /><span v-else>{{ item.mediaType === 'video' ? '▶' : item.mediaType === 'audio' ? '♫' : item.mediaType === 'image' ? '◈' : '↗' }}</span></div><div class="mt-4 flex items-start justify-between gap-3"><div><h3 class="font-bold">{{ item.title }}</h3><p class="mt-1 text-xs text-ink/50">{{ item.originalName }} · {{ size(item.size) }}</p></div><span class="media-badge">{{ item.visibility === 'public' ? 'PUBLIC' : 'ÖZEL' }}</span></div></button><div class="mt-4 flex flex-wrap gap-4"><button class="text-[10px] font-black uppercase tracking-[.15em] text-acid hover:text-ink" @click="copyLink(item)">Direkt linki kopyala</button><button class="text-[10px] font-black uppercase tracking-[.15em] text-red-400 hover:text-red-600" @click="remove(item)">Arşivden sil</button></div></article></div></section>
    <aside class="border border-acid/50 bg-acid/5 p-6"><p class="text-[10px] font-black uppercase tracking-[.2em]">DOSYA YÜKLE</p><p class="mt-3 text-xs leading-5 text-ink/60">Giriş hakkı olan oyuncular için. Görseller, GIF, video, ses, MP3 ve crash arşivleri desteklenir.</p><form class="mt-6 grid gap-3" @submit.prevent="upload"><input v-model="title" placeholder="Başlık (opsiyonel)" maxlength="120" /><textarea v-model="description" placeholder="Kısa açıklama" maxlength="1000" rows="3" /><select v-model="category"><option value="arsiv">Kişisel arşiv</option><option value="crash">Crash / hata kaydı</option><option value="forum">Forum eki</option></select><select v-model="visibility"><option value="private">Sadece ben göreyim</option><option value="public">Topluluğa açık</option></select><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/mp3,audio/wav,audio/ogg,.zip,.7z,.log" @change="choose" /><button class="bg-acid px-4 py-3 text-xs font-black uppercase tracking-[.16em] text-ink disabled:opacity-40" :disabled="!file || busy">{{ busy ? 'Yükleniyor…' : 'Güvenli yükle' }}</button></form><p v-if="notice" class="mt-4 text-xs text-green-600">{{ notice }}</p><p v-if="error" class="mt-4 text-xs text-red-500">{{ error }}</p><p class="mt-5 border-t border-ink/15 pt-4 text-[10px] leading-5 text-ink/45">Maksimum dosya boyutu 100 MB. Dosyalar özel tutulur; public seçeneği olmadan başkalarına açılmaz.</p></aside>
  </div>
</template>
