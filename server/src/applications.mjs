import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const ROLES = { unregistered: '1509592760779542559', whitelist: '1509592606689067090', idCard: '1509592605036515420', interview: '1509592760066506833' }
export const CHANNELS = { submitted: '1586865684342775959', approved: '1586865730039844964', rejected: '1586865751900295332', result: '1586866393364832316' }
export const COOLDOWN = 24 * 60 * 60 * 1000
export const REVIEW_WINDOW = 48 * 60 * 60 * 1000
export const ADMIN_RESET_COOLDOWN = 48 * 60 * 60 * 1000
export const STATUS = { pending: 'İnceleme bekliyor', reviewing: 'Okundu / incelemede', approved: 'Onaylandı', rejected: 'Reddedildi' }
const q = (id, label, type = 'text', required = true, max = 300, options = []) => ({ id, label, type, required, max, options })
export const DEFAULT_FORM = {
  id: 'whitelist', title: 'Whitelist Başvurusu', description: 'Hive York yazılı başvuru aşaması. Onaylanırsan sesli mülakata davet edilirsin.', active: true, version: 1,
  questions: [
    q('name', 'İsmin nedir?', 'text', true, 80), q('age', 'Kaç yaşındasın?', 'number', true, 3),
    q('microphone', 'Mikrofonunun kalitesi nasıl?', 'select', true, 100, ['İyi, net ve sorunsuz', 'Orta, ara sıra sorun yaşıyorum', 'Mikrofonumu değiştirmem gerekiyor']),
    q('internet', 'İnternet bağlantın ne durumda?', 'select', true, 100, ['Stabil', 'Ara sıra bağlantı sorunu yaşıyorum', 'Sık sık kopuyor']),
    q('nyc', 'Daha önce New York / Liberty City temalı bir FiveM sunucusunda oynadın mı?'),
    q('servers', 'Daha önce hangi roleplay sunucularında oynadın?', 'textarea', true, 500),
    q('hours', 'FiveM üzerinde yaklaşık kaç saat deneyimin var?', 'number', true, 7),
    q('character', 'Canlandırmayı düşündüğün karakteri ve kısa hikâyesini anlat.', 'textarea', true, 1200),
    q('scenario', 'Karakterin ile bir tartışma sırasında haksızlığa uğradığını düşünüyorsun. Rolü bozmadan nasıl davranırsın?', 'textarea', true, 900),
    q('motivation', 'Hive York’ta neden oynamak istiyorsun?', 'textarea', true, 600),
    q('reference', 'Seni referans gösterebilecek bir oyuncu var mı? Varsa Discord adını yaz.', 'text', false, 150),
  ],
  channels: { ...CHANNELS }, approvalRole: ROLES.interview, requiredRole: ROLES.unregistered, blockedRoles: [ROLES.whitelist, ROLES.idCard, ROLES.interview],
  dm: true, approvalMessage: 'Yazılı başvurun onaylandı. Sesli mülakata katılman gerekiyor. Bu onay tek başına whitelist veya oyun giriş izni değildir.', rejectionMessage: 'Başvurun reddedildi. Başvuru nedenini inceleyip tekrar başvurabilirsin.',
}
export class AppError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra } }
const fail = (status, message, extra) => { throw new AppError(status, message, extra) }
const str = (value, max, label, optional = false) => {
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())) fail(400, `${label} geçersiz veya çok uzun.`)
  return value.trim()
}
const snowflake = (value, label, optional = true) => {
  const v = str(value ?? '', 20, label, optional)
  if (v && !/^\d{17,20}$/.test(v)) fail(400, `${label} geçerli bir Discord ID olmalı.`)
  return v
}
const json = v => JSON.stringify(v)
const parse = v => JSON.parse(v)
export function validateForm(input, previous) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Form geçersiz.')
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 25) fail(400, '1–25 soru gerekli.')
  const ids = new Set()
  const questions = input.questions.map((x) => {
    if (!x || typeof x !== 'object') fail(400, 'Soru geçersiz.')
    const id = String(x.id || randomUUID())
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id) || ['__proto__','constructor','prototype'].includes(id)) fail(400, 'Soru kimliği geçersiz veya tekrar ediyor.')
    ids.add(id)
    if (!['text','textarea','number','select'].includes(x.type)) fail(400, 'Soru türü geçersiz.')
    const max = Number(x.max)
    if (!Number.isInteger(max) || max < 1 || max > 2000) fail(400, 'Soru uzunluğu 1–2000 olmalı.')
    const options = x.type === 'select' ? x.options : []
    if (!Array.isArray(options) || (x.type === 'select' && (options.length < 2 || options.length > 15))) fail(400, 'Seçmeli soruya 2–15 seçenek ekle.')
    const cleanedOptions = options.map(y => str(y, Math.min(max, 150), 'Seçenek'))
    if (new Set(cleanedOptions).size !== cleanedOptions.length) fail(400, 'Seçenekler tekrarlanamaz.')
    return { id, label: str(x.label, 240, 'Soru'), type: x.type, required: x.required === true, max, options: cleanedOptions }
  })
  if (!Array.isArray(input.blockedRoles) || input.blockedRoles.length > 20) fail(400, 'Engellenen rol listesi geçersiz.')
  const channels = Object.fromEntries(Object.keys(CHANNELS).map(key => [key, snowflake(input.channels?.[key], `${key} kanal ID`)]))
  return { id: previous?.id || randomUUID(), version: (previous?.version || 0)+1, title: str(input.title, 100, 'Başlık'), description: str(input.description ?? '', 500, 'Açıklama', true), active: input.active === true, questions, channels,
    approvalRole: snowflake(input.approvalRole, 'Onay rolü'), requiredRole: snowflake(input.requiredRole, 'Gerekli rol'), blockedRoles: [...new Set(input.blockedRoles.map(x=>snowflake(x,'Engellenen rol',false)))],
    dm: input.dm === true, approvalMessage: str(input.approvalMessage ?? '', 500, 'Onay mesajı', true), rejectionMessage: str(input.rejectionMessage ?? '', 500, 'Red mesajı', true) }
}
export function validateAnswers(form, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers) || Object.keys(answers).some(k => !form.questions.some(q=>q.id===k))) fail(400, 'Yanıt alanları geçersiz.')
  return form.questions.map(q => {
    const value = str(answers[q.id] ?? '', q.max, q.label, !q.required)
    if (value && q.type === 'number' && !/^\d{1,12}$/.test(value)) fail(400, `${q.label} için pozitif bir tam sayı yaz.`)
    if (value && q.id === 'age' && (Number(value)<1 || Number(value)>120)) fail(400,'Yaş geçersiz.')
    if (value && q.type === 'select' && !q.options.includes(value)) fail(400, `${q.label} için geçerli bir seçim yap.`)
    return { questionId: q.id, question: q.label, answer: value }
  })
}
export function eligibility(form, roleIds, inGuild) {
  if (!form.active) return 'Bu başvuru şu anda kapalı.'
  if (!inGuild) return 'Hive York Discord sunucusuna üye olmalısın. Bot bağlantısı yoksa daha sonra tekrar dene.'
  if (form.blockedRoles.some(id=>roleIds.includes(id))) return 'Mevcut Discord rolün nedeniyle bu başvuruya tekrar katılamazsın.'
  if (form.requiredRole && !roleIds.includes(form.requiredRole)) return 'Bu başvuru için gerekli Discord rolüne sahip değilsin.'
  return ''
}
const publicForm = f => ({ id:f.id, title:f.title, description:f.description, active:f.active, version:f.version, questions:f.questions, publishesResult:Boolean(f.channels.result), sendsDm:f.dm })
const rowApp = row => row ? { id:row.id, formId:row.form_id, userId:row.user_id, username:row.username, createdAt:row.created_at, dueAt:row.created_at+REVIEW_WINDOW, status:row.status, firstReadAt:row.first_read_at, firstReader:row.first_reader, decidedAt:row.decided_at, reviewer:row.reviewer ? parse(row.reviewer):null, reason:row.reason, ...parse(row.payload) } : null
export const userView = a => ({ id:a.id, formId:a.formId, formTitle:a.formTitle, status:a.status, createdAt:a.createdAt, dueAt:a.dueAt, firstReadAt:a.firstReadAt, decidedAt:a.decidedAt, reason:a.reason, resultMessage:a.status==='approved'?a.config.approvalMessage:a.status==='rejected'?a.config.rejectionMessage:'' })

export function createApplicationStore(filename) {
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS forms(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS applications(id TEXT PRIMARY KEY, form_id TEXT NOT NULL, user_id TEXT NOT NULL, username TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL, first_read_at INTEGER, first_reader TEXT, decided_at INTEGER, reviewer TEXT, reason TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS applications_user ON applications(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS applications_status ON applications(status,created_at DESC);
    CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY, app_id TEXT NOT NULL REFERENCES applications(id), kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS application_resets(user_id TEXT PRIMARY KEY, username TEXT NOT NULL DEFAULT '', deleted_at INTEGER NOT NULL, retry_at INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS application_resets_retry ON application_resets(retry_at);`)
  db.prepare('INSERT OR IGNORE INTO forms VALUES (?,?)').run(DEFAULT_FORM.id,json(DEFAULT_FORM))
  const transaction = fn => { db.exec('BEGIN IMMEDIATE'); try { const r=fn(); db.exec('COMMIT'); return r } catch(e) { db.exec('ROLLBACK'); throw e } }
  const getForm = id => {const r=db.prepare('SELECT data FROM forms WHERE id=?').get(id); return r?parse(r.data):null}
  const forms = () => db.prepare('SELECT data FROM forms ORDER BY rowid').all().map(r=>parse(r.data))
  const normalizeId = id => String(id ?? '').trim().toUpperCase()
  const get = id => rowApp(db.prepare('SELECT * FROM applications WHERE id=?').get(normalizeId(id)))
  const addJob = (id,kind,now) => db.prepare('INSERT OR IGNORE INTO deliveries(id,app_id,kind,next_at) VALUES(?,?,?,?)').run(`${id}:${kind}`,id,kind,now)
  const nextAllowed = userId => {const r=db.prepare('SELECT MAX(created_at) AS value FROM applications WHERE user_id=?').get(userId);const reset=db.prepare('SELECT retry_at FROM application_resets WHERE user_id=?').get(userId);return Math.max(r.value == null ? 0 : r.value+COOLDOWN,reset?.retry_at||0)}
  const resetInfo = userId => db.prepare('SELECT deleted_at AS deletedAt,retry_at AS retryAt,reason FROM application_resets WHERE user_id=?').get(userId)||null
  const history = userId=> db.prepare('SELECT * FROM applications WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(userId).map(rowApp).map(userView)
  return { db, forms, getForm, get, nextAllowed, history,
    approvedCharacterStories() { const stories = new Map(); for (const row of db.prepare("SELECT user_id,payload FROM applications WHERE status='approved'").all()) { try { const payload = parse(row.payload); const answer = payload.answers?.find(item => item.questionId === 'character')?.answer; if (typeof answer === 'string' && answer.trim()) stories.set(String(row.user_id), answer.trim().slice(0, 3000)) } catch {} } return stories },
    listForUser(auth) {const reset=resetInfo(auth.user.id);return { forms:forms().map(f=>({...publicForm(f), reason:eligibility(f,auth.memberInfo.roleIds,auth.memberInfo.inGuild)})), applications:history(auth.user.id), nextAllowedAt:nextAllowed(auth.user.id), retryAvailableAt:reset?.retryAt||0, retryMessage:reset?.reason||'' }},
    saveForm(input,id) {return transaction(()=>{const old=id?getForm(id):null; if(id&&!old)fail(404,'Form bulunamadı.'); if(old&&input.version!==old.version)fail(409,'Form başka bir yönetici tarafından güncellendi. Yenile.'); if(!old&&forms().length>=50)fail(400,'En fazla 50 form oluşturulabilir.'); const f=validateForm(input,old); db.prepare('INSERT INTO forms VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(f.id,json(f)); return f})},
    submit(auth, input, now=Date.now()) {return transaction(()=>{
      const form=getForm(typeof input?.formId==='string'?input.formId:''); if(!form)fail(404,'Form bulunamadı.');
      const reason=eligibility(form,auth.memberInfo.roleIds,auth.memberInfo.inGuild); if(reason)fail(403,reason)
      if(input.version!==form.version)fail(409,'Form değişti, lütfen sayfayı yenile.')
      const allowed=nextAllowed(auth.user.id); if(now<allowed)fail(429,allowed===resetInfo(auth.user.id)?.retryAt?'Admin tarafından belirlenen tekrar başvuru zamanı henüz gelmedi.':'24 saat içinde yalnızca bir başvuru yapabilirsin.',{ nextAllowedAt:allowed })
      if(db.prepare("SELECT 1 FROM applications WHERE user_id=? AND form_id=? AND status IN ('pending','reviewing')").get(auth.user.id,form.id))fail(409,'Bu form için mevcut başvurun henüz sonuçlanmadı.')
      const answers=validateAnswers(form,input.answers); if(input.acknowledged!==true)fail(400,'Başvuru ve bildirim koşullarını onaylamalısın.')
      const id='HY-'+randomBytes(12).toString('hex').toUpperCase()
      const payload={formTitle:form.title,formVersion:form.version,answers,config:{channels:form.channels,approvalRole:form.approvalRole,dm:form.dm,approvalMessage:form.approvalMessage,rejectionMessage:form.rejectionMessage}}
      db.prepare('INSERT INTO applications(id,form_id,user_id,username,created_at,status,payload) VALUES(?,?,?,?,?,?,?)').run(id,form.id,auth.user.id,auth.user.username,now,'pending',json(payload))
      db.prepare('DELETE FROM application_resets WHERE user_id=?').run(auth.user.id)
      if(form.channels.submitted)addJob(id,'submitted',now)
      return userView(get(id))
    })},
    list({status='',search='',limit=40,offset=0}={}) {
      const clauses=[],args=[]; if(Object.hasOwn(STATUS,status)){clauses.push('status=?');args.push(status)}
      if(search){clauses.push('(id LIKE ? OR user_id LIKE ? OR username LIKE ?)');const s=`%${String(search).slice(0,100).replace(/[%_]/g,'')}%`;args.push(s,s,s)}
      const where=clauses.length?' WHERE '+clauses.join(' AND '):''; const size=Math.min(100,Math.max(1,Number(limit)||40));const skip=Math.max(0,Math.min(100000,Number(offset)||0));
      const records=db.prepare('SELECT * FROM applications'+where+' ORDER BY created_at DESC LIMIT ? OFFSET ?').all(...args,Math.floor(size),Math.floor(skip)).map(rowApp).map(a=>({...userView(a),userId:a.userId,username:a.username,reviewer:a.reviewer}))
      const total=db.prepare('SELECT COUNT(*) AS count FROM applications'+where).get(...args).count;return { records,total }
    },
    detail(id,reviewer,now=Date.now()) {return transaction(()=>{id=normalizeId(id);const a=get(id); if(!a)fail(404,'Başvuru bulunamadı.'); if(a.status==='pending'&&a.userId!==reviewer.id)db.prepare("UPDATE applications SET status='reviewing',first_read_at=?,first_reader=? WHERE id=? AND status='pending'").run(now,reviewer.id,id); return {...get(id),deliveries:db.prepare('SELECT kind,status,attempts,error FROM deliveries WHERE app_id=?').all(id)} })},
    decide(id,decision,reason,reviewer,now=Date.now()) {return transaction(()=>{id=normalizeId(id);const a=get(id);if(!a)fail(404,'Başvuru bulunamadı.');if(!['approved','rejected'].includes(decision))fail(400,'Karar geçersiz.');if(!['pending','reviewing'].includes(a.status))fail(409,'Bu başvuru zaten sonuçlandırıldı.');if(a.userId===reviewer.id)fail(403,'Kendi başvurunu değerlendiremezsin.');const why=str(reason??'',700,'Karar nedeni',decision==='approved');
      db.prepare('UPDATE applications SET status=?,decided_at=?,reviewer=?,reason=?,first_read_at=COALESCE(first_read_at,?),first_reader=COALESCE(first_reader,?) WHERE id=?').run(decision,now,json(reviewer),why,now,reviewer.id,id)
      if(decision==='approved' && a.config.approvalRole)addJob(id,'role',now)
      if(a.config.channels[decision])addJob(id,decision,now)
      if(a.config.channels.result)addJob(id,'result',now)
      if(a.config.dm)addJob(id,'dm',now)
      return get(id)
    })},
    lookup(id,userId,staff=false) {const a=get(id);return a&&(staff||a.userId===userId)?userView(a):null},
    jobs(now=Date.now()) {return db.prepare("SELECT * FROM deliveries WHERE status='queued' AND next_at<=? ORDER BY CASE kind WHEN 'role' THEN 0 WHEN 'submitted' THEN 1 ELSE 2 END,next_at LIMIT 20").all(now)},
    claim(id,now=Date.now()) {return db.prepare("UPDATE deliveries SET status='sending',attempts=attempts+1,next_at=? WHERE id=? AND status='queued'").run(now+300000,id).changes===1},
    recover(now=Date.now()) {db.prepare("UPDATE deliveries SET status='queued',next_at=? WHERE status='sending' AND next_at<=?").run(now,now)},
    finish(id,err='',permanent=false,now=Date.now()) {const job=db.prepare('SELECT attempts FROM deliveries WHERE id=?').get(id);if(!job)return;db.prepare('UPDATE deliveries SET status=?,error=?,next_at=? WHERE id=?').run(!err?'sent':permanent||job.attempts>=5?'failed':'queued',String(err).slice(0,300),now+Math.min(3600000,30000*2**job.attempts),id)},
    retry(id) {id=normalizeId(id);if(!get(id))fail(404,'Başvuru bulunamadı.');return db.prepare("UPDATE deliveries SET status='queued',attempts=0,next_at=?,error='' WHERE app_id=? AND status='failed'").run(Date.now(),id).changes},
    remove(id,{retryAfterHours=48,reason='Başvuru admin tarafından silindi.',now=Date.now()}={}) {return transaction(()=>{id=normalizeId(id);const a=get(id);if(!a)fail(404,'Başvuru bulunamadı.');const hours=Math.min(720,Math.max(0,Number(retryAfterHours)||0));const retryAt=now+hours*60*60*1000;db.prepare('DELETE FROM deliveries WHERE app_id=?').run(id);db.prepare('DELETE FROM applications WHERE id=?').run(id);db.prepare('INSERT INTO application_resets(user_id,username,deleted_at,retry_at,reason) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username,deleted_at=excluded.deleted_at,retry_at=excluded.retry_at,reason=excluded.reason').run(a.userId,a.username,now,retryAt,String(reason).slice(0,300));return {id,userId:a.userId,username:a.username,retryAt,deleted:true}})},
    purgeUser(userId,{retryAfterHours=48,reason='Başvurular admin tarafından temizlendi.',now=Date.now()}={}) {return transaction(()=>{const id=String(userId||'').trim();if(!/^\d{17,20}$/.test(id))fail(400,'Geçerli bir Discord kullanıcı ID gerekli.');const existing=db.prepare('SELECT user_id,username FROM applications WHERE user_id=? LIMIT 1').get(id);const reset=db.prepare('SELECT username FROM application_resets WHERE user_id=?').get(id);if(!existing&&!reset)fail(404,'Bu kullanıcıya ait başvuru bulunamadı.');const hours=Math.min(720,Math.max(0,Number(retryAfterHours)||0));const retryAt=now+hours*60*60*1000;db.prepare('DELETE FROM deliveries WHERE app_id IN (SELECT id FROM applications WHERE user_id=?)').run(id);const deleted=db.prepare('DELETE FROM applications WHERE user_id=?').run(id).changes;db.prepare('INSERT INTO application_resets(user_id,username,deleted_at,retry_at,reason) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username,deleted_at=excluded.deleted_at,retry_at=excluded.retry_at,reason=excluded.reason').run(id,existing?.username||reset?.username||id,now,retryAt,String(reason).slice(0,300));return {userId:id,deleted,retryAt}})},
    clearCooldown(userId,now=Date.now()) {return transaction(()=>{const id=String(userId||'').trim();if(!/^\d{17,20}$/.test(id))fail(400,'Geçerli bir Discord kullanıcı ID gerekli.');const reset=db.prepare('SELECT username FROM application_resets WHERE user_id=?').get(id);if(!reset)fail(404,'Bu kullanıcı için aktif bir başvuru cooldownu bulunamadı.');db.prepare('UPDATE application_resets SET retry_at=0,deleted_at=?,reason=? WHERE user_id=?').run(now,'Cooldown admin tarafından kaldırıldı.',id);return {userId:id,cleared:true}})},
  }
}
let singleton
export function applicationStore() {if(!singleton){const dir=fileURLToPath(new URL('../data/',import.meta.url));mkdirSync(dir,{recursive:true});singleton=createApplicationStore(fileURLToPath(new URL('../data/applications.sqlite',import.meta.url)))}return singleton}
