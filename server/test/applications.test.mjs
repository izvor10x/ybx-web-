import test from 'node:test'
import assert from 'node:assert/strict'
import { createApplicationStore, DEFAULT_FORM, ROLES, CHANNELS, COOLDOWN, REVIEW_WINDOW, validateAnswers, AppError } from '../src/applications.mjs'
import { rateLimit } from '../src/application-routes.mjs'
const user=(id='111111111111111111',roleIds=[ROLES.unregistered],inGuild=true)=>({user:{id,username:'applicant'},memberInfo:{roleIds,inGuild}})
const actor={id:'222222222222222222',username:'reviewer'}
const now=1800000000000
const answers=Object.fromEntries(DEFAULT_FORM.questions.map(q=>[q.id,q.type==='select'?q.options[0]:q.type==='number'?'19':q.required?'Örnek cevap':'']))
const input={formId:'whitelist',version:1,answers,acknowledged:true}
const store=()=>createApplicationStore(':memory:')
function status(code){return e=>e instanceof AppError&&e.status===code}

test('default Discord IDs and 11 questions are correctly seeded',()=>{const s=store();const f=s.forms()[0];assert.equal(f.questions.length,11);assert.deepEqual(f.channels,CHANNELS);assert.equal(f.channels.approved,'1586865730039844964');assert.equal(f.approvalRole,ROLES.interview);assert.equal(f.requiredRole,ROLES.unregistered);s.db.close()})
test('submission snapshots answers and config, unique ID, 48h review target',()=>{const s=store();const a=s.submit(user(),input,now);assert.match(a.id,/^HY-[A-F0-9]{24}$/);assert.equal(a.dueAt,now+REVIEW_WINDOW);assert.equal(a.status,'pending');assert.equal(s.get(a.id).answers.length,11);assert.deepEqual(s.jobs(now).map(j=>j.kind),['submitted']);assert.equal(s.nextAllowed(user().user.id),now+COOLDOWN);assert.equal(s.lookup(a.id,'wrong'),null);assert.equal(s.lookup(a.id,user().user.id).id,a.id);assert.ok(!('answers' in a));s.db.close()})
test('server rejects missing roles and existing whitelist/ID card/interview roles',()=>{const s=store();for(const roles of [[],[ROLES.unregistered,ROLES.whitelist],[ROLES.unregistered,ROLES.idCard],[ROLES.unregistered,ROLES.interview]])assert.throws(()=>s.submit(user('1',roles),input,now),status(403));assert.throws(()=>s.submit(user('1',[ROLES.unregistered],false),input,now),status(403));s.db.close()})
test('same-account submissions cannot bypass 24h or pending form restriction',()=>{const s=store();const a=s.submit(user(),input,now);assert.throws(()=>s.submit(user(),input,now+1),status(429));assert.throws(()=>s.submit(user(),input,now+COOLDOWN),status(409));s.decide(a.id,'rejected','Yetersiz cevap',actor,now+500);assert.throws(()=>s.submit(user(),input,now+COOLDOWN-1),status(429));assert.notEqual(s.submit(user(),input,now+COOLDOWN).id,a.id);s.db.close()})
test('admin removal clears applications and keeps a visible 48h retry window',()=>{const s=store();const a=s.submit(user(),input,now);const removed=s.remove(a.id,{retryAfterHours:48,reason:'Kayıt temizlendi.',now:now+100});assert.equal(removed.deleted,true);assert.equal(s.listForUser(user()).applications.length,0);assert.equal(s.listForUser(user()).retryAvailableAt,now+100+48*60*60*1000);assert.throws(()=>s.submit(user(),input,now+100+48*60*60*1000-1),status(429));const again=s.submit(user(),input,now+100+48*60*60*1000);assert.equal(s.listForUser(user()).retryAvailableAt,0);assert.equal(again.status,'pending');s.db.close()})
test('admin purge removes every application for a Discord user',()=>{const s=store();const first=s.submit(user(),input,now);s.decide(first.id,'rejected','test',actor,now+1);const purged=s.purgeUser(user().user.id,{retryAfterHours:0,now:now+2});assert.equal(purged.deleted,1);assert.equal(s.list({search:user().user.id}).total,0);assert.equal(s.listForUser(user()).retryAvailableAt,now+2);s.db.close()})
test('view, decide, audit and delivery queue are atomic; self-approval and duplicate decisions blocked',()=>{const s=store();const a=s.submit(user(),input,now);const read=s.detail(a.id,actor,now+100);assert.equal(read.status,'reviewing');assert.equal(read.firstReadAt,now+100);assert.equal(read.firstReader,actor.id);assert.throws(()=>s.decide(a.id,'approved','',user().user,now+200),status(403));assert.throws(()=>s.decide(a.id,'rejected','',actor,now+200),status(400));const decided=s.decide(a.id,'approved','Uygun',actor,now+300);assert.equal(decided.reviewer.id,actor.id);assert.equal(decided.reason,'Uygun');assert.equal(decided.decidedAt,now+300);assert.throws(()=>s.decide(a.id,'rejected','x',actor,now+301),status(409));assert.deepEqual(new Set(s.jobs(now+300).map(j=>j.kind)),new Set(['submitted','role','approved','result','dm']));const role=s.jobs(now+300).find(j=>j.kind==='role');assert.equal(s.claim(role.id,now+300),true);assert.equal(s.claim(role.id,now+300),false);s.finish(role.id,'Missing permission',true,now+301);assert.equal(s.detail(a.id,actor).deliveries.find(j=>j.kind==='role').status,'failed');assert.equal(s.retry(a.id),1);assert.equal(s.detail(a.id,actor).deliveries.find(j=>j.kind==='role').status,'queued');s.db.close()})
test('reject includes reason, notification and no role grant',()=>{const s=store();const a=s.submit(user(),input,now);s.decide(a.id,'rejected','Rol bilgisi eksik',actor,now+100);assert.equal(s.lookup(a.id,user().user.id).reason,'Rol bilgisi eksik');assert.deepEqual(new Set(s.jobs(now+100).map(j=>j.kind)),new Set(['submitted','rejected','result','dm']));s.db.close()})
test('form edits preserve old submission, deactivate and validate stale versions',()=>{const s=store();const a=s.submit(user(),input,now);const changed=s.saveForm({...DEFAULT_FORM,active:false,title:'Yeni başlık'},'whitelist');assert.equal(changed.version,2);assert.equal(s.get(a.id).formTitle,DEFAULT_FORM.title);assert.throws(()=>s.submit(user('3'),input,now),status(403));assert.throws(()=>s.saveForm({...DEFAULT_FORM,active:true},'whitelist'),status(409));const custom=s.saveForm({...DEFAULT_FORM,title:'Yeni',active:true,requiredRole:'',blockedRoles:[],approvalRole:'',channels:{},dm:false});const second=s.submit(user('3',[]),{...input,formId:custom.id,version:custom.version},now);s.decide(second.id,'approved','',actor,now+100);assert.equal(s.detail(second.id,actor).deliveries.length,0);s.db.close()})
test('schema rejects unexpected, overlong, invalid select, age and absent consent',()=>{assert.throws(()=>validateAnswers(DEFAULT_FORM,{...answers,unknown:'x'}),status(400));assert.throws(()=>validateAnswers(DEFAULT_FORM,{...answers,name:'x'.repeat(81)}),status(400));assert.throws(()=>validateAnswers(DEFAULT_FORM,{...answers,age:'999'}),status(400));assert.throws(()=>validateAnswers(DEFAULT_FORM,{...answers,microphone:'wrong'}),status(400));const s=store();assert.throws(()=>s.submit(user(),{...input,acknowledged:false},now),status(400));s.db.close()})
test('application rate limiter returns 429 with Retry-After',()=>{const middleware=rateLimit({limit:2,windowMs:60000,key:r=>r.ip});let calls=0;const response={code:0,headers:{},set(k,v){this.headers[k]=v;return this},status(code){this.code=code;return this},json(){}};for(let n=0;n<3;n++)middleware({ip:'123'},response,()=>calls++);assert.equal(calls,2);assert.equal(response.code,429);assert.ok(response.headers['Retry-After'])})

import express from 'express'
import { registerApplicationRoutes } from '../src/application-routes.mjs'
import { deliverApplicationJob } from '../src/application-discord.mjs'
import { PermissionFlagsBits } from 'discord.js'

test('HTTP API enforces authentication, permissions, owner-only lookup and decisions',async()=>{
 const s=store(), app=express();app.use(express.json({limit:'96kb'}));
 const identities={player:{...user(),permissions:[]},other:{...user('333333333333333333'),permissions:[]},reviewer:{...user(actor.id,[]),user:actor,permissions:['applications']},god:{...user('444444444444444444',[]),permissions:['applications','applicationForms']}}
 const auth=(req,res,next)=>{const id=identities[(req.headers.authorization||'').replace(/^Bearer /,'')];if(!id)return res.status(401).json({error:'unauthorized'});req.auth=id;next()}
 const permission=p=>(req,res,next)=>req.auth.permissions.includes(p)?next():res.status(403).json({error:'forbidden'})
 registerApplicationRoutes(app,{requireDiscordAuth:auth,requirePermission:permission,store:s,validateDestinations:async()=>{},botStatus:()=>({connected:true})})
 const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)})
 const base=`http://127.0.0.1:${server.address().port}`
 const call=async(path,token,method='GET',body)=>{const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:res.status,data:await res.json(),cache:res.headers.get('cache-control')}}
 try{
   assert.equal((await call('/api/applications')).status,401)
   assert.equal((await call('/api/admin/applications','player')).status,403)
   assert.equal((await call('/api/admin/application-forms','reviewer')).status,403)
   const r=await call('/api/applications','player','POST',input);assert.equal(r.status,201);assert.equal(r.cache,'no-store');const id=r.data.application.id
   assert.equal((await call('/api/applications','player','POST',input)).status,429)
   assert.equal((await call('/api/applications/'+id,'other')).status,404)
   assert.equal((await call('/api/applications/'+id,'player')).data.status,'pending')
   assert.equal((await call('/api/admin/applications/'+id,'reviewer')).data.status,'reviewing')
   assert.equal((await call('/api/admin/applications/'+id+'/decision','player','POST',{decision:'approved'})).status,403)
   assert.equal((await call('/api/admin/applications/'+id+'/decision','reviewer','POST',{decision:'rejected',reason:''})).status,400)
   assert.equal((await call('/api/admin/applications/'+id+'/decision','reviewer','POST',{decision:'approved',reason:'Uygun'})).status,200)
   assert.equal((await call('/api/admin/applications/'+id+'/decision','reviewer','POST',{decision:'rejected',reason:'test'})).status,409)
   const result=await call('/api/applications/'+id,'player');assert.equal(result.data.status,'approved');assert.ok(!('answers' in result.data));assert.ok(!('config' in result.data))
   assert.equal((await call('/api/admin/application-forms/whitelist','god','PUT',{...DEFAULT_FORM,active:false})).status,200)
   assert.equal((await call('/api/applications','other','POST',input)).status,403)
 }finally{await new Promise(resolve=>server.close(resolve));s.db.close()}
})

test('Discord job dispatch uses configured destinations and mentions only the applicant',async()=>{
 const s=store();const a=s.submit(user(),input,now);s.decide(a.id,'approved','Test gerekçe',actor,now+1);const full=s.get(a.id)
 const sent=[],roles=[];const role={id:ROLES.interview,managed:false,position:1,permissions:{has:()=>false}}
 const guild={id:'guild',channels:{fetch:async id=>({guildId:'guild',isTextBased:()=>true,send:async p=>sent.push({id,...p})})},roles:{fetch:async id=>{assert.equal(id,ROLES.interview);return role}},members:{fetchMe:async()=>({permissions:{has:p=>p===PermissionFlagsBits.ManageRoles},roles:{highest:{position:2}}}),fetch:async opts=>({roles:{add:async r=>roles.push({id:opts.user,role:r.id})}})}}
 const client={users:{fetch:async id=>({send:async p=>sent.push({id,...p})})}}
 for(const j of s.jobs(now+1))await deliverApplicationJob(client,guild,j,full)
 assert.deepEqual(roles,[{id:a.userId||user().user.id,role:ROLES.interview}]);assert.equal(sent.length,4)
 assert.ok(sent.find(m=>m.id===CHANNELS.submitted).content.includes(a.id));assert.ok(!sent.find(m=>m.id===CHANNELS.submitted).content.includes(answers.name))
 assert.deepEqual(sent.find(m=>m.id===CHANNELS.result).allowedMentions.users,[user().user.id]);assert.ok(sent.find(m=>m.id===CHANNELS.approved).content.includes(actor.id));assert.ok(sent.find(m=>m.id===user().user.id).content.includes('Test gerekçe'));s.db.close()
})
