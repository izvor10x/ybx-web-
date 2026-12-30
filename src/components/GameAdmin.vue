<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { getApiBase } from '../composables/useDiscordAuth'

const props = defineProps<{ token: string }>()
const data = ref<any>({ players: [], online: 0, economy: { cash: 0, bank: 0 }, updatedAt: null }); const loading = ref(true); const error = ref(''); let timer: number | undefined
const api = getApiBase(); const headers = () => ({ Authorization: `Bearer ${props.token}` })
async function load() { try { const res = await fetch(`${api}/api/admin/game/overview`, { headers: headers(), cache: 'no-store' }); const body = await res.json(); if (!res.ok) throw new Error(body.error || 'Oyun yönetim verisi alınamadı.'); data.value = body; error.value = '' } catch (e: any) { error.value = e.message } finally { loading.value = false } }
function money(value: number) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value || 0) }
onMounted(() => { load(); timer = window.setInterval(load, 10000) })
onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <div class="game-admin grid gap-5">
    <p v-if="error" class="app-alert error">{{ error }}</p>
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><div class="admin-stat"><span>AKTİF OYUNCU</span><strong>{{ data.online }}</strong><small>FiveM bridge üzerinden</small></div><div class="admin-stat"><span>NAKİT EKONOMİ</span><strong>{{ money(data.economy.cash) }}</strong><small>Aktif oyuncular</small></div><div class="admin-stat"><span>BANKA EKONOMİSİ</span><strong>{{ money(data.economy.bank) }}</strong><small>Aktif oyuncular</small></div><div class="admin-stat"><span>SON SENKRON</span><strong class="text-2xl">{{ data.updatedAt ? new Date(data.updatedAt).toLocaleTimeString('tr-TR') : '—' }}</strong><small>10 saniyede bir yenilenir</small></div></div>
    <section class="border border-ink/20 p-5 md:p-7"><div class="mb-5 flex items-center justify-between gap-4 border-b border-ink/15 pb-4"><div><p class="text-[10px] font-black uppercase tracking-[.2em] text-acid">FIVEM / LIVE CONTROL</p><h2 class="display mt-2 text-4xl">Aktif oyuncular</h2></div><button class="app-secondary" :disabled="loading" @click="load">Yenile</button></div><div v-if="loading" class="py-12 text-center text-sm text-ink/50">Oyuncular yükleniyor...</div><div v-else-if="!data.players.length" class="py-12 text-center text-sm text-ink/50">Aktif oyuncu verisi bekleniyor. FiveM bridge bağlantısını kontrol et.</div><div v-else class="grid gap-3"><article v-for="player in data.players" :key="player.source || player.citizenid" class="game-player-row"><div><strong>{{ player.name || 'Bilinmeyen oyuncu' }}</strong><small>{{ player.character?.firstName || '' }} {{ player.character?.lastName || '' }} · CID: {{ player.citizenid || '—' }}</small></div><div><span>{{ player.job?.label || player.job?.name || 'İşsiz' }}</span><small>{{ player.gang?.label || player.gang?.name || 'Çete yok' }}</small></div><div><span>{{ money(player.money?.cash) }}</span><small>Banka {{ money(player.money?.bank) }}</small></div><div><span>ID {{ player.source ?? '—' }}</span><small>{{ player.ping ?? '—' }} ms</small></div><button class="app-secondary" type="button" disabled>Yönet</button></article></div></section>
    <p class="text-xs leading-6 text-ink/50">Bu ilk katman salt-okuma canlı kontrol panelidir. Para, envanter, araç, teleport, spectate ve diğer aksiyonlar sunucu tarafı yetki ve audit onayıyla ayrı ayrı açılacak.</p>
  </div>
</template>
