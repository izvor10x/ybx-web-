<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getApiBase } from '../composables/useDiscordAuth'

type TeamMember = { id: string; username: string; displayName: string; avatarUrl: string; role: string }
const members = ref<TeamMember[]>([])
const loading = ref(true)

onMounted(async () => {
  try {
    const response = await fetch(`${getApiBase()}/api/team`, { cache: 'no-store' })
    if (response.ok) members.value = (await response.json()).members || []
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="team-page">
    <div v-if="loading" class="character-empty">Ekip profilleri yükleniyor...</div>
    <div v-else class="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      <article v-for="member in members" :key="member.id" class="team-card group">
        <div class="team-card-glow" />
        <div class="relative flex items-start justify-between gap-4">
          <img v-if="member.avatarUrl" :src="member.avatarUrl" :alt="member.displayName" class="team-avatar" />
          <div v-else class="team-avatar team-avatar-fallback">{{ member.displayName.charAt(0) }}</div>
          <span class="team-index">{{ String(members.indexOf(member) + 1).padStart(2, '0') }}</span>
        </div>
        <div class="relative mt-8">
          <p class="text-[10px] font-black uppercase tracking-[.22em] text-acid">{{ member.role }}</p>
          <h2 class="display mt-3 text-4xl leading-none">{{ member.displayName }}</h2>
          <p class="mt-3 text-xs text-ink/50">@{{ member.username }}</p>
          <a class="mt-7 inline-flex items-center gap-3 text-[10px] font-black uppercase tracking-[.18em] text-ink/60 transition hover:text-acid" :href="`https://discord.com/users/${member.id}`" target="_blank" rel="noreferrer">Discord profilini aç <span aria-hidden="true">↗</span></a>
        </div>
      </article>
    </div>
  </section>
</template>
