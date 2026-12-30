<script lang="ts">
export type Page = 'home' | 'updates' | 'rules' | 'promos' | 'profile' | 'admin' | 'applications' | 'media' | 'characters' | 'team'
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

const props = defineProps<{
  page: Page
  isLoggedIn: boolean
  canAccessAdmin: boolean
  canAccessMedia: boolean
  isLight: boolean
  snowEnabled: boolean
}>()
const emit = defineEmits<{
  navigate: [page: Page]
  login: []
  toggleTheme: []
  toggleSnow: []
}>()

const links: { page: Page; label: string }[] = [
  { page: 'home', label: 'Ana Sayfa' },
  { page: 'updates', label: 'Güncellemeler' },
  { page: 'promos', label: 'Tanıtım' },
  { page: 'rules', label: 'Kurallar' },
  { page: 'applications', label: 'Başvuru' },
  { page: 'characters', label: 'Karakterler' },
  { page: 'team', label: 'Ekibimiz' },
]
const navigation = computed(() => props.canAccessAdmin
  ? [...links, ...(props.canAccessMedia ? [{ page: 'media' as const, label: 'Arşiv' }] : []), { page: 'admin' as const, label: 'Admin' }]
  : (props.canAccessMedia ? [...links, { page: 'media' as const, label: 'Arşiv' }] : links))
const drawer = ref<HTMLDialogElement | null>(null)
const expanded = ref(false)
const desktop = window.matchMedia('(min-width: 64rem)')
function closeMenu() { drawer.value?.close() }
function closeOnDesktop() { if (desktop.matches) closeMenu() }
function openMenu() {
  drawer.value?.showModal()
  expanded.value = true
}
function navigate(page: Page) {
  closeMenu()
  emit('navigate', page)
}
function openAccount() {
  closeMenu()
  if (props.isLoggedIn) emit('navigate', 'profile')
  else emit('login')
}
onMounted(() => desktop.addEventListener('change', closeOnDesktop))
onUnmounted(() => desktop.removeEventListener('change', closeOnDesktop))
</script>

<template>
  <header class="site-header">
    <div class="header-inner">
      <button class="site-brand" aria-label="Hive York ana sayfa" @click="navigate('home')">
        <img src="/hive-york-logo.png" alt="Hive York" width="44" height="44">
      </button>
      <nav class="desktop-nav" aria-label="Ana menü">
        <button v-for="item in navigation" :key="item.page" :aria-current="page === item.page ? 'page' : undefined" @click="navigate(item.page)">{{ item.label }}</button>
      </nav>
      <div class="header-actions">
        <button class="store-link" @click="navigate('promos')">Mağaza</button>
        <button class="menu-toggle" aria-label="Menüyü aç" aria-controls="mobile-site-menu" :aria-expanded="expanded" @click="openMenu">
          <i class="hamburger" aria-hidden="true"></i>
        </button>
        <div class="desktop-actions">
          <button :aria-pressed="isLight" @click="emit('toggleTheme')">Açık tema</button>
          <button :aria-pressed="snowEnabled" @click="emit('toggleSnow')">Kar efekti</button>
          <button class="account-link" @click="openAccount">{{ isLoggedIn ? 'Profil' : 'Discord ile giriş' }}</button>
        </div>
      </div>
    </div>
    <dialog id="mobile-site-menu" ref="drawer" class="site-drawer" aria-labelledby="drawer-title" @close="expanded = false" @click.self="closeMenu">
      <div class="drawer-sheet">
        <div class="drawer-head">
          <h2 id="drawer-title">Menü</h2>
          <button autofocus class="drawer-close" aria-label="Menüyü kapat" @click="closeMenu"><i aria-hidden="true"></i></button>
        </div>
        <nav class="drawer-nav" aria-label="Mobil menü">
          <button v-for="item in navigation" :key="item.page" :aria-current="page === item.page ? 'page' : undefined" @click="navigate(item.page)">
            {{ item.label }}<i aria-hidden="true"></i>
          </button>
        </nav>
        <footer class="drawer-footer">
          <button class="drawer-account" @click="openAccount">{{ isLoggedIn ? 'Profilime git' : 'Discord ile giriş yap' }}</button>
          <div class="drawer-prefs">
            <button :aria-pressed="isLight" @click="emit('toggleTheme')"><i aria-hidden="true"></i>Açık tema</button>
            <button :aria-pressed="snowEnabled" @click="emit('toggleSnow')"><i aria-hidden="true"></i>Kar efekti</button>
          </div>
        </footer>
      </div>
    </dialog>
  </header>
</template>
