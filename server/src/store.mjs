import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '../data')
const STORE_PATH = path.join(DATA_DIR, 'store.json')

export const ALL_PERMISSIONS = ['overview', 'announcements', 'scripts', 'rules', 'users', 'applications', 'applicationForms', 'media', 'gameAdmin']
export const GOD_ROLE_ID = '1509578239402836018'

const DEFAULT_ROLE_RANKS = {
  [GOD_ROLE_ID]: {
    rankName: 'GOD',
    permissions: [...ALL_PERMISSIONS],
  },
}

const DEFAULT_STORE = {
  updates: [
    { tag: 'SEZON 01', date: '12.08.24', title: 'Şehir yeniden açılıyor.', body: 'Yeni sezonla birlikte New York sokakları sıfırdan nefes alıyor. Karakterini seç, ilk izini bırak.' },
    { tag: 'DUYURU', date: '08.08.24', title: 'Whitelist başvuruları başladı.', body: 'Hive York evreninin bir parçası olmak için başvuru formunu doldur. Detaylar Discord’da.' },
    { tag: 'GÜNCELLEME', date: '02.08.24', title: 'Yeni meslekler, yeni rotalar.', body: 'Şehrin görünmeyen ekonomisi büyüyor. Her kararının bir bedeli, her rotanın bir hikâyesi var.' },
  ],
  scriptUpdates: [
    { tag: 'SCRIPT 1.4.0', date: '14.08.24', title: 'Şehir ekonomisi yenilendi.', body: 'Meslek gelirleri, işletme giderleri ve şehir içi para akışı daha dengeli bir sisteme taşındı.' },
    { tag: 'SCRIPT 1.3.2', date: '10.08.24', title: 'Yeni envanter sistemi.', body: 'Eşyalarını daha hızlı yönet, ağırlık limitlerini takip et ve sahnede daha akıcı hareket et.' },
    { tag: 'SCRIPT 1.3.0', date: '04.08.24', title: 'Acil servis çağrıları.', body: 'Polis, EMS ve itfaiye ekipleri için yeni çağrı akışı ile şehirdeki olaylar artık daha canlı.' },
  ],
  rules: [
    { no: '01', category: 'TEMEL İLKELER', title: 'Karakterini yaşa.', body: 'Oyun dışı bilgiyi karakterinin bilgisi gibi kullanma. Şehrin dengesi, hikâyenin inandırıcılığıyla başlar.', points: ['Karakterinin bilmediği bilgiyi kullanma.', 'Her sahnede karakterinin motivasyonunu koru.', 'Oyuncu ile karakteri birbirinden ayır.'] },
    { no: '02', category: 'ETKİLEŞİM', title: 'Saygıyı koru.', body: 'Karakterler çatışabilir. Oyuncular çatışmaz. Herkesin iyi bir oyun deneyimi yaşaması için sınırları gözet.', points: ['Taciz, nefret söylemi ve kişisel saldırı yok.', 'Karşı oyuncunun sınırlarına ve oyun tercihine saygı duy.', 'Sorunları yetkili ekibe sakin biçimde aktar.'] },
    { no: '03', category: 'ROLEPLAY', title: 'Sahneyi paylaş.', body: 'Güçlü roleplay tek kişilik değildir. Karşındaki oyuncuya alan bırak, hikâyeyi birlikte büyüt.', points: ['Sahneyi tek başına domine etme.', 'Karşı aksiyona tepki verecek zaman bırak.', 'Hikâyeyi kazanmak için değil, yaşatmak için oyna.'] },
    { no: '04', category: 'SONUÇLAR', title: 'Sonuçları kabul et.', body: 'Risk aldığında sonuçlarıyla oyna. Kaçış değil, devam eden hikâye Hive York’u özel kılar.', points: ['Karakterinin aldığı hasarı ve kaybı sahiplen.', 'Fail RP ve powergaming yapma.', 'Kazanmak kadar kaybetmenin de hikâyenin parçası olduğunu unutma.'] },
    { no: '05', category: 'ŞEHİR DÜZENİ', title: 'Şehri canlı tut.', body: 'New York, herkesin ortak sahnesi. Küçük detaylar ve tutarlı davranışlar şehrin atmosferini ayakta tutar.', points: ['Gerçekçi ve tutarlı bir dil kullan.', 'Gereksiz kaosla diğer oyuncuların oyununu bölme.', 'Şehirdeki olayların sürekliliğine katkı sağla.'] },
  ],
  // { [discordRoleId]: { rankName: string, permissions: string[] } }
  roleRanks: structuredClone(DEFAULT_ROLE_RANKS),
  updatesChannelId: '',
}

export function readStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true })
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8')
    return structuredClone(DEFAULT_STORE)
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8')
    const parsed = JSON.parse(raw)
    const roleRanks = parsed.roleRanks && typeof parsed.roleRanks === 'object' ? parsed.roleRanks : {}
    roleRanks[GOD_ROLE_ID] = {
      rankName: 'GOD',
      permissions: [...ALL_PERMISSIONS],
    }
    return {
      updates: Array.isArray(parsed.updates) ? parsed.updates : structuredClone(DEFAULT_STORE.updates),
      scriptUpdates: Array.isArray(parsed.scriptUpdates) ? parsed.scriptUpdates : structuredClone(DEFAULT_STORE.scriptUpdates),
      rules: Array.isArray(parsed.rules) ? parsed.rules : structuredClone(DEFAULT_STORE.rules),
      roleRanks,
      updatesChannelId: typeof parsed.updatesChannelId === 'string' ? parsed.updatesChannelId : '',
    }
  } catch {
    return structuredClone(DEFAULT_STORE)
  }
}

export function writeStore(nextStore) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true })
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(nextStore, null, 2), 'utf8')
}
