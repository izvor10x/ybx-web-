<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useDiscordAuth } from './composables/useDiscordAuth'

type Page = 'home' | 'updates' | 'rules' | 'promos' | 'profile' | 'admin'
type UpdatesMode = 'announcements' | 'scripts'

const page = ref<Page>('home')
const menuOpen = ref(false)
const showCopy = ref(false)
const showToast = ref(false)
const toastMessage = ref('')
const snowEnabled = ref(true)
const isLight = ref(false)
const updatesMode = ref<UpdatesMode>('announcements')
const serverIp = 'connect.hiveyork.com'

const {
  discordUser,
  isLoggedIn,
  displayName,
  avatarUrl,
  loginWithDiscord,
  handleOAuthCallback,
  logoutFromDiscord,
} = useDiscordAuth()

let toastTimer: number | undefined
function triggerToast(message: string) {
  toastMessage.value = message
  showToast.value = true
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { showToast.value = false }, 2600)
}

const pageTitle = computed(() => ({
  home: 'Hikayen burada başlar.',
  updates: 'Şehirde neler oluyor?',
  rules: 'Sokağın bir kuralı var.',
  promos: 'Şehri daha yakından tanı.',
  profile: 'Kendi izini takip et.',
  admin: 'Şehrin kontrol odası.',
}[page.value]))

function navigate(next: Page) { page.value = next; menuOpen.value = false; window.scrollTo({ top: 0, behavior: 'smooth' }) }
function toggleTheme() { isLight.value = !isLight.value }
async function copyIp() { try { await navigator.clipboard.writeText(serverIp) } catch { /* unavailable */ }; showCopy.value = true; window.setTimeout(() => showCopy.value = false, 1800) }
function handleDiscordLogin() {
  const result = loginWithDiscord()
  if (result) triggerToast(result.message)
}
function handleDiscordLogout() {
  const result = logoutFromDiscord()
  triggerToast(result.message)
}
onMounted(async () => {
  const result = await handleOAuthCallback()
  if (!result) return
  triggerToast(result.message)
  if (result.loggedInNow) page.value = 'profile'
})

const updates = [
  { tag: 'SEZON 01', date: '12.08.24', title: 'Şehir yeniden açılıyor.', body: 'Yeni sezonla birlikte New York sokakları sıfırdan nefes alıyor. Karakterini seç, ilk izini bırak.' },
  { tag: 'DUYURU', date: '08.08.24', title: 'Whitelist başvuruları başladı.', body: 'Hive York evreninin bir parçası olmak için başvuru formunu doldur. Detaylar Discord’da.' },
  { tag: 'GÜNCELLEME', date: '02.08.24', title: 'Yeni meslekler, yeni rotalar.', body: 'Şehrin görünmeyen ekonomisi büyüyor. Her kararının bir bedeli, her rotanın bir hikâyesi var.' },
]
const scriptUpdates = [
  { tag: 'SCRIPT 1.4.0', date: '14.08.24', title: 'Şehir ekonomisi yenilendi.', body: 'Meslek gelirleri, işletme giderleri ve şehir içi para akışı daha dengeli bir sisteme taşındı.' },
  { tag: 'SCRIPT 1.3.2', date: '10.08.24', title: 'Yeni envanter sistemi.', body: 'Eşyalarını daha hızlı yönet, ağırlık limitlerini takip et ve sahnede daha akıcı hareket et.' },
  { tag: 'SCRIPT 1.3.0', date: '04.08.24', title: 'Acil servis çağrıları.', body: 'Polis, EMS ve itfaiye ekipleri için yeni çağrı akışı ile şehirdeki olaylar artık daha canlı.' },
]
const rules = [
  { no: '01', category: 'TEMEL İLKELER', title: 'Karakterini yaşa.', body: 'Oyun dışı bilgiyi karakterinin bilgisi gibi kullanma. Şehrin dengesi, hikâyenin inandırıcılığıyla başlar.', points: ['Karakterinin bilmediği bilgiyi kullanma.', 'Her sahnede karakterinin motivasyonunu koru.', 'Oyuncu ile karakteri birbirinden ayır.'] },
  { no: '02', category: 'ETKİLEŞİM', title: 'Saygıyı koru.', body: 'Karakterler çatışabilir. Oyuncular çatışmaz. Herkesin iyi bir oyun deneyimi yaşaması için sınırları gözet.', points: ['Taciz, nefret söylemi ve kişisel saldırı yok.', 'Karşı oyuncunun sınırlarına ve oyun tercihine saygı duy.', 'Sorunları yetkili ekibe sakin biçimde aktar.'] },
  { no: '03', category: 'ROLEPLAY', title: 'Sahneyi paylaş.', body: 'Güçlü roleplay tek kişilik değildir. Karşındaki oyuncuya alan bırak, hikâyeyi birlikte büyüt.', points: ['Sahneyi tek başına domine etme.', 'Karşı aksiyona tepki verecek zaman bırak.', 'Hikâyeyi kazanmak için değil, yaşatmak için oyna.'] },
  { no: '04', category: 'SONUÇLAR', title: 'Sonuçları kabul et.', body: 'Risk aldığında sonuçlarıyla oyna. Kaçış değil, devam eden hikâye Hive York’u özel kılar.', points: ['Karakterinin aldığı hasarı ve kaybı sahiplen.', 'Fail RP ve powergaming yapma.', 'Kazanmak kadar kaybetmenin de hikâyenin parçası olduğunu unutma.'] },
  { no: '05', category: 'ŞEHİR DÜZENİ', title: 'Şehri canlı tut.', body: 'New York, herkesin ortak sahnesi. Küçük detaylar ve tutarlı davranışlar şehrin atmosferini ayakta tutar.', points: ['Gerçekçi ve tutarlı bir dil kullan.', 'Gereksiz kaosla diğer oyuncuların oyununu bölme.', 'Şehirdeki olayların sürekliliğine katkı sağla.'] },
]
const promoCards = [
  { no: '01', label: 'EVREN', title: 'New York senin sahnen.', body: 'Şehrin ışıkları altında kendi karakterini kur, kendi rotanı seç ve her karşılaşmayı hikâyenin bir parçasına dönüştür.', pos: 'center' },
  { no: '02', label: 'ROLEPLAY', title: 'Seçimlerin iz bırakır.', body: 'Meslekler, ekipler, sokaklar ve ilişkiler. Hive York’ta attığın her adım şehrin ritmini değiştirir.', pos: 'left' },
  { no: '03', label: 'TOPLULUK', title: 'Hikâyeyi birlikte büyüt.', body: 'İyi roleplay tek kişilik değildir. Şehrin en iyi sahneleri, oyuncuların birbirine alan açtığı anlarda doğar.', pos: 'right' },
]
const snowflakes = Array.from({ length: 52 }, (_, index) => ({ left: `${(index * 37) % 101}%`, delay: `${(index * 0.43) % 8}s`, duration: `${7 + ((index * 11) % 8)}s`, size: `${2 + ((index * 3) % 5)}px`, opacity: `${0.35 + ((index * 13) % 55) / 100}`, drift: `${-35 + ((index * 19) % 70)}px` }))
const activeRule = ref(0)
</script>

<template>
  <div class="app-shell relative min-h-screen overflow-hidden bg-ink text-paper" :class="{ 'theme-light': isLight }">
    <div class="grain" />
    <header class="relative z-20 border-b border-white/15 bg-ink/90 backdrop-blur-md">
      <div class="mx-auto flex h-[76px] max-w-[1440px] items-center justify-between px-5 md:px-10">
        <div class="mobile-left-cluster"><button class="mobile-menu-trigger md:hidden" @click="menuOpen = !menuOpen" aria-label="Menüyü aç">☰</button><button class="group flex items-center gap-3" @click="navigate('home')" aria-label="Hive York ana sayfa"><img src="/hive-york-logo.png" alt="Hive York Logo" class="h-10 w-10 object-contain transition-transform group-hover:-rotate-6" /><span class="display text-3xl leading-none tracking-tight">HIVE <i class="font-sans text-xs font-semibold not-italic tracking-[.28em] text-acid">YORK</i></span></button><button class="mobile-store md:hidden" @click="navigate('promos')"><span>▣</span> Mağaza</button></div>
        <nav class="hidden items-center gap-7 text-[10px] font-bold uppercase tracking-[.18em] md:flex"><button :class="page === 'home' ? 'text-acid' : 'text-paper/70 hover:text-paper'" @click="navigate('home')">Ana Sayfa</button><button :class="page === 'updates' ? 'text-acid' : 'text-paper/70 hover:text-paper'" @click="navigate('updates')">Güncellemeler</button><button :class="page === 'promos' ? 'text-acid' : 'text-paper/70 hover:text-paper'" @click="navigate('promos')">Tanıtım</button><button :class="page === 'rules' ? 'text-acid' : 'text-paper/70 hover:text-paper'" @click="navigate('rules')">Kurallar</button><button v-if="isLoggedIn" :class="page === 'admin' ? 'text-acid' : 'text-paper/70 hover:text-paper'" @click="navigate('admin')">Admin</button></nav>
        <div class="flex items-center gap-2"><button class="grid h-10 w-10 place-items-center border border-white/20 text-sm hover:border-acid hover:text-acid" :title="isLight ? 'Koyu moda geç' : 'Açık moda geç'" @click="toggleTheme">{{ isLight ? '☾' : '☼' }}</button><button class="grid h-10 w-10 place-items-center border text-base hover:border-acid hover:text-acid" :class="snowEnabled ? 'border-acid text-acid' : 'border-white/20 text-paper/40'" :aria-label="snowEnabled ? 'Kar yağışını kapat' : 'Kar yağışını aç'" @click="snowEnabled = !snowEnabled">✦</button><button class="hidden border border-acid/70 px-4 py-3 text-[10px] font-bold uppercase tracking-[.16em] text-acid transition hover:bg-acid hover:text-ink sm:block" @click="isLoggedIn ? navigate('profile') : handleDiscordLogin()">{{ isLoggedIn ? 'Profil ↗' : 'Discord ile giriş' }}</button></div>
      </div>
      <Transition name="mobile-menu"><div v-if="menuOpen" class="mobile-menu-backdrop md:hidden"><div class="mobile-menu-panel"><div class="mobile-menu-head"><div><p class="mobile-menu-kicker">HIVE YORK / NAVIGATION</p><p class="mobile-menu-title">Şehri keşfet.</p></div><button class="mobile-menu-close" aria-label="Menüyü kapat" @click="menuOpen = false">×</button></div><div class="mobile-menu-grid"><button class="mobile-nav-card" :class="{ active: page === 'home' }" @click="navigate('home')"><span>01</span><strong>Ana Sayfa</strong><em>↗</em></button><button class="mobile-nav-card" :class="{ active: page === 'updates' }" @click="navigate('updates')"><span>02</span><strong>Güncellemeler</strong><em>↗</em></button><button class="mobile-nav-card" :class="{ active: page === 'promos' }" @click="navigate('promos')"><span>03</span><strong>Tanıtım</strong><em>↗</em></button><button class="mobile-nav-card" :class="{ active: page === 'rules' }" @click="navigate('rules')"><span>04</span><strong>Kurallar</strong><em>↗</em></button><button v-if="isLoggedIn" class="mobile-nav-card" :class="{ active: page === 'profile' }" @click="navigate('profile')"><span>05</span><strong>Profil</strong><em>↗</em></button><button v-if="isLoggedIn" class="mobile-nav-card" :class="{ active: page === 'admin' }" @click="navigate('admin')"><span>06</span><strong>Admin</strong><em>↗</em></button></div><div class="mobile-menu-footer"><span>{{ isLoggedIn ? 'DISCORD BAĞLI' : 'HENÜZ GİRİŞ YAPILMADI' }}</span><button @click="isLoggedIn ? navigate('profile') : handleDiscordLogin()">{{ isLoggedIn ? 'Profilime git' : 'Discord ile giriş yap' }} <b>↗</b></button></div></div></div></Transition>
    </header>

    <main><Transition name="page" mode="out-in">
      <section v-if="page === 'home'" key="home" class="relative min-h-[calc(100vh-76px)] overflow-hidden grid-lines"><div class="absolute inset-0 bg-[radial-gradient(circle_at_63%_30%,rgba(255,190,11,.2),transparent_30%),linear-gradient(90deg,#101010_0%,rgba(16,16,16,.5)_48%,rgba(16,16,16,.08)_100%)]" /><img src="/ybx.png" alt="Hive York — Özgürlük Heykeli ve şehir silueti" class="absolute right-[-12%] top-0 h-full w-[82%] object-cover object-center opacity-60 mix-blend-screen md:right-[-4%] md:w-[69%] md:opacity-80 hero-image" /><div class="relative mx-auto flex min-h-[calc(100vh-76px)] w-full max-w-[1440px] items-center px-5 py-24 md:px-10 hero-shell"><div class="relative z-10 max-w-3xl hero-copy"><div class="mb-8 flex items-center gap-4 text-[10px] font-bold uppercase tracking-[.36em] text-acid"><span class="h-px w-10 bg-acid" /> FIVE M ROLEPLAY / NEW YORK CITY</div><h1 class="display max-w-4xl text-[clamp(5.25rem,13vw,12rem)] leading-[.78]">Kendi<br /><span class="text-acid">hikâyeni</span><br />yaz.</h1><p class="mt-9 max-w-md border-l-2 border-acid pl-5 text-sm leading-7 text-paper/70 md:text-base">New York hiç uyumaz. Senin hikâyen de burada durmaz. Kendi yolunu seçtiğin, kararlarının şehri değiştirdiği yeni nesil roleplay deneyimi.</p><div class="mt-10 flex flex-wrap items-center gap-4"><button class="bg-acid px-7 py-4 text-xs font-black uppercase tracking-[.2em] text-ink hover:bg-paper" @click="copyIp">Şehre giriş yap <span class="ml-5">↗</span></button><button class="px-4 py-4 text-xs font-bold uppercase tracking-[.2em] text-paper/70 hover:text-acid" @click="navigate('promos')">Evreni keşfet <span class="ml-2">↓</span></button></div></div><div class="absolute bottom-10 right-10 hidden max-w-[220px] text-right text-[10px] font-bold uppercase leading-5 tracking-[.18em] text-paper/50 lg:block">The city is yours<br /><span class="text-acid">— make it count.</span></div></div><div class="absolute bottom-0 left-0 right-0 flex h-12 items-center justify-between border-t border-white/15 px-5 text-[9px] font-bold uppercase tracking-[.25em] text-paper/50 md:px-10"><span>HIVE YORK / 001</span><span class="hidden sm:block">EST. IN THE CITY / NO. 01</span><span>SCROLL TO EXPLORE ↓</span></div></section>

      <section v-else key="subpage" class="subpage-dark relative min-h-screen bg-ink text-paper"><div class="absolute inset-x-0 top-0 h-2 bg-acid" /><div class="mx-auto max-w-[1440px] px-5 pb-24 pt-24 md:px-10 md:pt-32 page-shell"><div class="mb-14 flex items-end justify-between border-b-2 border-ink pb-8"><div><p class="mb-4 text-[10px] font-bold uppercase tracking-[.3em] text-black/50">HIVE YORK / NEW YORK / 2024</p><h1 class="display text-[clamp(3.4rem,8vw,7rem)] leading-[.82]">{{ pageTitle }}</h1></div><span class="hidden text-7xl font-black text-ink/10 md:block">0{{ page === 'updates' ? 2 : page === 'rules' ? 3 : page === 'promos' ? 4 : page === 'profile' ? 5 : 6 }}</span></div>

        <div v-if="page === 'updates'"><div class="mb-8 flex flex-wrap items-center gap-2 border-y border-ink/20 py-3"><span class="mr-4 text-[10px] font-black uppercase tracking-[.2em] text-ink/45">GÜNCEL AKIŞ</span><button class="px-4 py-2 text-[10px] font-black uppercase tracking-[.16em]" :class="updatesMode === 'announcements' ? 'bg-acid text-ink' : 'text-ink/45 hover:text-ink'" @click="updatesMode = 'announcements'">Duyurular</button><button class="px-4 py-2 text-[10px] font-black uppercase tracking-[.16em]" :class="updatesMode === 'scripts' ? 'bg-acid text-ink' : 'text-ink/45 hover:text-ink'" @click="updatesMode = 'scripts'">Script güncellemeleri</button></div><TransitionGroup name="cards" tag="div" class="grid gap-4 lg:grid-cols-3"><article v-for="(item, i) in (updatesMode === 'announcements' ? updates : scriptUpdates)" :key="`${updatesMode}-${item.title}`" class="group flex min-h-[330px] flex-col justify-between border border-ink/20 p-6 transition duration-300 hover:-translate-y-2 hover:bg-ink hover:text-paper"><div class="flex justify-between text-[10px] font-bold uppercase tracking-[.2em] text-black/50 group-hover:text-acid"><span>{{ item.tag }}</span><span>{{ item.date }}</span></div><div><div class="mb-5 text-4xl font-black text-acid/80">0{{ i + 1 }}</div><h2 class="display text-4xl leading-[.9]">{{ item.title }}</h2><p class="mt-5 text-sm leading-6 text-black/60 group-hover:text-paper/60">{{ item.body }}</p></div></article></TransitionGroup></div>

        <div v-else-if="page === 'rules'" class="grid gap-12 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-24"><aside class="lg:sticky lg:top-10 lg:self-start"><p class="mb-6 max-w-[220px] text-sm leading-6 text-ink/60">Hive York’ta herkes aynı şehrin hikâyesini yazıyor. Aşağıdaki ilkeler bu hikâyeyi birlikte iyi tutmak için var.</p><div class="mb-8 h-px w-16 bg-acid" /><p class="text-[10px] font-black uppercase tracking-[.2em] text-ink/45">İÇERİK</p><nav class="mt-5 grid gap-3"><button v-for="(rule, index) in rules" :key="rule.no" class="flex items-center gap-3 text-left text-[11px] font-bold uppercase tracking-[.12em]" :class="activeRule === index ? 'text-ink' : 'text-ink/35 hover:text-ink/70'" @click="activeRule = index"><span class="font-mono text-acid">{{ rule.no }}</span>{{ rule.category }}</button></nav></aside><div class="border-t-2 border-ink"><article v-for="(rule, index) in rules" :key="rule.no" class="border-b border-ink/20" :class="activeRule === index ? 'pb-8' : ''"><button class="flex w-full items-center justify-between gap-6 py-6 text-left" @click="activeRule = activeRule === index ? -1 : index"><div class="flex items-center gap-5 md:gap-10"><span class="font-mono text-xs font-bold text-acid">{{ rule.no }}</span><div><p class="mb-2 text-[9px] font-black uppercase tracking-[.25em] text-ink/40">{{ rule.category }}</p><h2 class="display text-[clamp(1.9rem,4vw,3.5rem)] leading-[.85]">{{ rule.title }}</h2></div></div><span class="grid h-9 w-9 shrink-0 place-items-center border border-ink/20 text-xl transition duration-300" :class="activeRule === index ? 'rotate-45 bg-acid border-acid' : ''">+</span></button><div class="accordion-content" :class="{ 'is-open': activeRule === index }"><div class="overflow-hidden"><div class="grid gap-8 pl-10 md:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] md:pl-[76px]"><p class="max-w-xl text-sm leading-7 text-ink/65">{{ rule.body }}</p><ul class="grid gap-3 text-xs font-medium leading-5 text-ink/70"><li v-for="point in rule.points" :key="point" class="flex gap-3"><span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-acid" />{{ point }}</li></ul></div></div></div></article></div></div>

        <div v-else-if="page === 'promos'" class="grid gap-5 md:grid-cols-3"><article v-for="card in promoCards" :key="card.no" class="promo-card group relative min-h-[470px] overflow-hidden border border-white/15 p-6"><img src="/ybx.png" :alt="card.title" class="absolute inset-0 h-full w-full object-cover opacity-30 grayscale transition duration-700 group-hover:scale-110 group-hover:opacity-55" :style="{ objectPosition: card.pos }" /><div class="absolute inset-0 bg-gradient-to-t from-ink via-ink/50 to-transparent" /><div class="relative flex h-full flex-col justify-between"><div class="flex items-start justify-between"><span class="display text-6xl text-acid">{{ card.no }}</span><span class="border border-white/25 px-3 py-2 text-[9px] font-black uppercase tracking-[.2em]">{{ card.label }}</span></div><div><h2 class="display text-5xl leading-[.88]">{{ card.title }}</h2><p class="mt-5 text-sm leading-6 text-paper/65">{{ card.body }}</p></div></div></article></div>

        <div v-else-if="page === 'profile'" class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"><div class="profile-panel border border-ink/20 p-7 md:p-10"><div class="flex flex-col gap-8 sm:flex-row sm:items-center"><img v-if="avatarUrl" :src="avatarUrl" :alt="displayName" class="h-24 w-24 shrink-0 border border-acid object-cover" /><div v-else class="grid h-24 w-24 shrink-0 place-items-center bg-acid display text-6xl text-ink">{{ isLoggedIn ? displayName.charAt(0).toUpperCase() : '?' }}</div><div><p class="mb-2 text-[10px] font-black uppercase tracking-[.2em] text-ink/45">DISCORD PROFİLİ</p><h2 class="display text-5xl">{{ isLoggedIn ? displayName : 'Henüz giriş yapılmadı.' }}</h2><p class="mt-3 text-sm text-ink/60">{{ discordUser ? `@${discordUser.username} · ID: ${discordUser.id}` : 'Profilini görmek için Discord hesabınla giriş yap.' }}</p></div></div><div class="mt-12 grid gap-3 border-t border-ink/20 pt-8 sm:grid-cols-3"><div><p class="text-[9px] font-black uppercase tracking-[.2em] text-ink/45">KARAKTER</p><p class="mt-2 font-bold">{{ isLoggedIn ? displayName : '—' }}</p></div><div><p class="text-[9px] font-black uppercase tracking-[.2em] text-ink/45">DURUM</p><p class="mt-2 font-bold text-acid">{{ isLoggedIn ? 'DISCORD BAĞLI' : 'BEKLEMEDE' }}</p></div><div><p class="text-[9px] font-black uppercase tracking-[.2em] text-ink/45">KATILIM</p><p class="mt-2 font-bold">{{ isLoggedIn ? 'AKTİF OTURUM' : '—' }}</p></div></div></div><aside class="border border-ink/20 p-7"><p class="text-[10px] font-black uppercase tracking-[.2em] text-ink/45">HIZLI İŞLEMLER</p><div class="mt-6 grid gap-3"><button class="w-full bg-acid px-5 py-4 text-xs font-black uppercase tracking-[.16em] text-ink hover:bg-paper" @click="isLoggedIn ? handleDiscordLogout() : handleDiscordLogin()">{{ isLoggedIn ? 'Çıkış yap' : 'Discord ile giriş yap' }}</button><button class="w-full border border-ink/20 px-5 py-4 text-xs font-black uppercase tracking-[.16em] text-ink/65 hover:border-acid hover:text-ink" @click="navigate('updates')">Güncellemeleri gör</button></div><p class="mt-6 text-xs leading-5 text-ink/50">{{ isLoggedIn ? 'Discord hesabın aktif oturumla bağlı.' : 'Discord OAuth2 ile giriş yaptığında gerçek kullanıcı bilgilerin burada görünecek.' }}</p></aside></div>

        <div v-else class="admin-layout grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]"><aside class="border border-ink/20 p-5"><p class="display text-2xl">HIVE YORK / OPS</p><p class="mt-2 text-[10px] uppercase tracking-[.2em] text-ink/45">ADMIN CONSOLE</p><nav class="mt-8 grid gap-2"><button class="admin-nav active">Genel bakış <span>01</span></button><button class="admin-nav">Duyurular <span>02</span></button><button class="admin-nav">Script güncellemeleri <span>03</span></button><button class="admin-nav">Kurallar <span>04</span></button><button class="admin-nav">Kullanıcılar <span>05</span></button></nav></aside><div class="grid gap-5"><div class="grid gap-5 md:grid-cols-3"><div class="admin-stat"><span>AKTİF OYUNCU</span><strong>—</strong><small>Discord entegrasyonu bekleniyor</small></div><div class="admin-stat"><span>YAYINDAKİ DUYURU</span><strong>03</strong><small>Son 30 gün</small></div><div class="admin-stat"><span>SCRIPT SÜRÜMÜ</span><strong>1.4.0</strong><small>Son güncelleme 14.08.24</small></div></div><div class="border border-ink/20 p-6 md:p-8"><div class="flex items-center justify-between"><div><p class="text-[10px] font-black uppercase tracking-[.2em] text-ink/45">YÖNETİM ALANI</p><h2 class="display mt-2 text-4xl">İçerik akışı</h2></div><span class="border border-acid px-3 py-2 text-[9px] font-black uppercase tracking-[.16em] text-acid">UI READY</span></div><div class="mt-8 grid gap-3"><div class="admin-row"><span><b>Yeni duyuru oluştur</b><small>Topluluğa haber ver</small></span><button>+</button></div><div class="admin-row"><span><b>Script sürümünü yayınla</b><small>Değişiklik notlarını ekle</small></span><button>+</button></div><div class="admin-row"><span><b>Kuralları düzenle</b><small>Rulebook içeriğini güncelle</small></span><button>+</button></div></div></div></div></div>
        </div>
      </section>
    </Transition></main>

    <footer class="relative border-t border-white/15 bg-ink px-5 py-8 md:px-10"><div class="mx-auto flex max-w-[1440px] flex-col justify-between gap-5 text-[10px] font-bold uppercase tracking-[.2em] text-paper/45 sm:flex-row"><span>© 2024 HIVE YORK</span><span>Built for stories that matter.</span><span>Discord / Instagram ↗</span></div></footer>
    <div v-if="snowEnabled" class="snow-layer" aria-hidden="true"><span v-for="(flake, index) in snowflakes" :key="index" class="snowflake" :style="{ left: flake.left, animationDelay: flake.delay, animationDuration: flake.duration, width: flake.size, height: flake.size, opacity: flake.opacity, '--drift': flake.drift }" /></div><div v-if="showCopy" class="fixed bottom-7 left-1/2 z-40 -translate-x-1/2 bg-acid px-5 py-3 text-xs font-bold uppercase tracking-widest text-ink shadow-2xl">Sunucu adresi kopyalandı</div><div v-if="showToast" class="fixed bottom-7 left-1/2 z-40 -translate-x-1/2 border border-acid bg-ink px-5 py-3 text-xs font-bold uppercase tracking-widest text-acid shadow-2xl">{{ toastMessage }}</div>
  </div>
</template>
