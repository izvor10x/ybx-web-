<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { applicationApi, applicationDate, applicationStatuses } from '../composables/applicationApi'
const props = defineProps<{ token: string | null }>()
const emit = defineEmits<{ login: [] }>()
const forms=ref<any[]>([]), history=ref<any[]>([]), chosen=ref(''), answers=ref<Record<string,string>>({}), acknowledged=ref(false)
const busy=ref(false), loading=ref(false), error=ref(''), notice=ref(''), nextAllowed=ref(0), retryAvailableAt=ref(0), retryMessage=ref(''), now=ref(Date.now()), lookupId=ref(''), lookedUp=ref<any>(null), lookupBusy=ref(false)
const selected=computed(()=>forms.value.find(f=>f.id===chosen.value))
const wait=computed(()=>Math.max(0,nextAllowed.value-now.value))
const openExisting=computed(()=>history.value.some(a=>a.formId===chosen.value&&['pending','reviewing'].includes(a.status)))
const blocked=computed(()=>selected.value?.reason || (openExisting.value?'Bu form için değerlendirmesi devam eden bir başvurun var.':wait.value?'24 saatlik yeni başvuru süren henüz dolmadı.':''))
const remaining=computed(()=>`${Math.floor(wait.value/3600000)} saat ${Math.ceil((wait.value%3600000)/60000)} dk`)
const timer=window.setInterval(()=>{now.value=Date.now()},30000)
onUnmounted(()=>window.clearInterval(timer))
function pick(id:string) {chosen.value=id;answers.value={};acknowledged.value=false;notice.value='';error.value=''}
async function load() {
  if(!props.token)return; loading.value=true;error.value=''
  try {const data=await applicationApi(props.token,'/api/applications');forms.value=data.forms;history.value=data.applications;nextAllowed.value=data.nextAllowedAt;retryAvailableAt.value=data.retryAvailableAt||0;retryMessage.value=data.retryMessage||'';now.value=Date.now();if(!forms.value.some(f=>f.id===chosen.value))pick(forms.value.find(f=>!f.reason)?.id||forms.value[0]?.id||'')}
  catch(e:any){error.value=e.message}finally{loading.value=false}
}
watch(()=>props.token,()=>{forms.value=[];history.value=[];chosen.value='';answers.value={};lookupId.value='';lookedUp.value=null;nextAllowed.value=0;notice.value='';if(props.token)void load()},{immediate:true})
async function send(){if(!props.token||!selected.value||blocked.value||busy.value)return;busy.value=true;error.value='';notice.value='';try{const result=await applicationApi(props.token,'/api/applications','POST',{formId:selected.value.id,version:selected.value.version,answers:answers.value,acknowledged:acknowledged.value});history.value.unshift(result.application);nextAllowed.value=result.nextAllowedAt;now.value=Date.now();answers.value={};acknowledged.value=false;notice.value=`Başvurun alındı! Başvuru ID: ${result.application.id}`;lookedUp.value=result.application}catch(e:any){error.value=e.message}finally{busy.value=false}}
async function lookup(){if(!props.token||lookupBusy.value||!lookupId.value.trim())return;lookupBusy.value=true;error.value='';lookedUp.value=null;try{lookedUp.value=await applicationApi(props.token,`/api/applications/${encodeURIComponent(lookupId.value.trim())}`)}catch(e:any){error.value=e.message}finally{lookupBusy.value=false}}
async function copy(id:string){try{await navigator.clipboard.writeText(id);notice.value='Başvuru ID kopyalandı.'}catch{notice.value=`Başvuru ID: ${id}`}}
</script>
<template>
  <div class="application-shell">
    <div class="app-intro"><div><h2 class="display">Şehre ilk adımını at.</h2><p>Yazılı başvurunu tamamla, başvuru ID’ni sakla ve sonucu buradan veya Discord üzerinden takip et.</p></div><div class="app-intro-detail"><b>48 SAAT</b><span>İnceleme hedefi</span></div><div class="app-intro-detail"><b>24 SAAT</b><span>Başvuru aralığı</span></div></div>
    <div v-if="!token" class="app-panel app-login"><h3 class="display">Discord hesabınla devam et.</h3><p>Başvuru oluşturmak ve sonuçlarını takip etmek için Hive York Discord hesabın ile giriş yap.</p><button type="button" class="app-primary" @click="emit('login')">Discord ile giriş yap ↗</button></div>
    <template v-else>
      <p v-if="error" class="app-alert error" role="alert">{{error}}</p><p v-if="notice" class="app-alert success" role="status">{{notice}}</p><p v-if="retryAvailableAt && wait" class="app-alert warn" role="status">{{retryMessage||'Başvurun admin tarafından temizlendi.'}} Tekrar başvuru hakkın {{applicationDate(retryAvailableAt)}} tarihinde açılacak.</p>
      <div class="app-bar"><span>{{loading?'Başvurular yükleniyor…':`${forms.length} başvuru formu`}}</span><button type="button" class="app-secondary" :disabled="loading||busy" @click="load">Yenile</button></div>
      <div class="app-layout">
        <aside class="app-panel app-form-list"><h3 class="app-section-label">Başvuru türleri</h3><button v-for="form in forms" :key="form.id" type="button" class="app-form-option" :class="{active:chosen===form.id}" @click="pick(form.id)"><strong>{{form.title}}</strong><span :class="form.active?'app-positive':'app-muted'">{{form.active?'Aktif':'Kapalı'}}</span></button><p v-if="!forms.length&&!loading" class="app-muted">Şu an başvuru formu bulunmuyor.</p><div v-if="wait" class="app-countdown"><span>Yeni başvuru hakkın</span><strong>{{remaining}}</strong><small>{{applicationDate(nextAllowed)}}</small></div></aside>
        <section v-if="selected" class="app-panel app-form-panel"><h3 class="display app-heading">{{selected.title}}</h3><p class="app-muted">{{selected.description}}</p><div v-if="blocked" class="app-alert warn">{{blocked}}</div>
          <form v-else class="app-question-list" @submit.prevent="send"><label v-for="(question,index) in selected.questions" :key="question.id" class="app-question"><span class="app-question-title"><span class="app-question-index">{{String(index+1).padStart(2,'0')}}</span><span>{{question.label}} <b v-if="question.required" class="app-required">*</b><small v-else class="app-muted"> (isteğe bağlı)</small></span></span>
            <textarea v-if="question.type==='textarea'" v-model="answers[question.id]" :required="question.required" :maxlength="question.max" rows="4" placeholder="Yanıtını yaz…" class="app-input" />
            <select v-else-if="question.type==='select'" v-model="answers[question.id]" :required="question.required" class="app-input"><option value="" disabled>Seçim yap</option><option v-for="option in question.options" :key="option" :value="option">{{option}}</option></select>
            <input v-else v-model="answers[question.id]" :required="question.required" :maxlength="question.max" :inputmode="question.type==='number'?'numeric':'text'" :pattern="question.type==='number'?'[0-9]+':undefined" class="app-input" placeholder="Yanıtını yaz…" />
            <small v-if="question.type==='textarea'" class="app-counter">{{(answers[question.id]||'').length}} / {{question.max}}</small>
          </label><label class="app-consent"><input type="checkbox" v-model="acknowledged" required/><span>Cevaplarımın yetkili ekip tarafından incelenmesini, {{selected.sendsDm?'sonucun Discord DM ile iletilmesini, ':''}}{{selected.publishesResult?'Discord hesabım etiketlenerek sonuç ve gerekçenin sonuç kanalında paylaşılmasını ve ':''}}başvurumun kaydedilmesini kabul ediyorum. Özel kişisel bilgilerini yanıtlara ekleme.</span></label><button class="app-primary" type="submit" :disabled="busy||!acknowledged">{{busy?'Gönderiliyor…':'Başvuruyu gönder ↗'}}</button></form>
        </section>
      </div>
      <section class="app-panel app-history"><div class="app-bar"><div><h3 class="display app-heading">Başvurularım</h3><p class="app-muted">ID ile Discord’da /başvurusorgu komutunu kullanabilirsin.</p></div></div><form class="app-lookup" @submit.prevent="lookup"><input v-model="lookupId" maxlength="27" class="app-input" placeholder="HY-… başvuru ID" aria-label="Başvuru ID"/><button class="app-secondary" type="submit" :disabled="lookupBusy">Sorgula</button></form>
        <div v-if="lookedUp" class="app-application-row app-lookup-result"><div><strong>{{lookedUp.formTitle}}</strong><code>{{lookedUp.id}}</code><small>Başvuru: {{applicationDate(lookedUp.createdAt)}} · İnceleme hedefi: {{applicationDate(lookedUp.dueAt)}}</small><small v-if="lookedUp.firstReadAt">Okundu: {{applicationDate(lookedUp.firstReadAt)}}</small><p v-if="lookedUp.resultMessage">{{lookedUp.resultMessage}}</p><p v-if="lookedUp.reason">Gerekçe: {{lookedUp.reason}}</p></div><span class="app-status" :data-status="lookedUp.status">{{applicationStatuses[lookedUp.status]}}</span></div>
        <div v-if="!history.length" class="app-empty">Henüz başvurun yok.</div><div v-for="item in history" :key="item.id" class="app-application-row"><div><strong>{{item.formTitle}}</strong><code>{{item.id}}</code><small>{{applicationDate(item.createdAt)}} · Hedef: {{applicationDate(item.dueAt)}}</small><small v-if="item.firstReadAt">Okundu: {{applicationDate(item.firstReadAt)}}</small><p v-if="item.resultMessage">{{item.resultMessage}}</p><p v-if="item.reason">Gerekçe: {{item.reason}}</p><small v-if="!item.decidedAt&&now>item.dueAt" class="app-warn">48 saatlik hedef aşıldı; değerlendirme sürüyor.</small></div><div class="app-row-actions"><span class="app-status" :data-status="item.status">{{applicationStatuses[item.status]}}</span><button type="button" class="app-secondary" @click="copy(item.id)">ID kopyala</button></div></div>
      </section>
    </template>
  </div>
</template>
