<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getApiBase } from '../composables/useDiscordAuth'
type Character = { name: string; story: string; avatarUrl: string }
const characters = ref<Character[]>([]); const loading = ref(true)
onMounted(async () => { try { const res = await fetch(`${getApiBase()}/api/characters`); if (res.ok) characters.value = (await res.json()).characters || [] } finally { loading.value = false } })
</script>

<template>
  <section class="characters-page"><div v-if="loading" class="character-empty">Karakter arşivi yükleniyor...</div><div v-else-if="!characters.length" class="character-empty"><p class="text-[10px] font-black uppercase tracking-[.25em] text-acid">HIVE YORK / KARAKTERLER</p><h2 class="display mt-4 text-5xl">Henüz onaylı karakter yok.</h2><p class="mx-auto mt-4 max-w-md text-sm leading-6 text-ink/55">Onaylanan karakterlerin isimleri ve hikâyeleri burada görünecek.</p></div><div v-else class="grid gap-5 md:grid-cols-2 lg:grid-cols-3"><article v-for="character in characters" :key="character.name" class="character-card"><img v-if="character.avatarUrl" :src="character.avatarUrl" :alt="character.name" class="character-avatar" /><div v-else class="character-avatar character-placeholder">{{ character.name.charAt(0) }}</div><p class="mt-5 text-[10px] font-black uppercase tracking-[.2em] text-acid">ONAYLI KARAKTER</p><h2 class="display mt-2 text-4xl leading-none">{{ character.name }}</h2><p class="mt-4 text-sm leading-6 text-ink/65">{{ character.story || 'Karakter hikâyesi henüz eklenmedi.' }}</p></article></div></section>
</template>
