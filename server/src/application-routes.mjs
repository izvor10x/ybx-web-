import { AppError, applicationStore, validateForm } from './applications.mjs'
import { getBotStatus, validateApplicationDestinations } from './bot.mjs'

// Bounded, server-side windows: unauthenticated requests are throttled before Discord API calls.
export function rateLimit({limit,windowMs,key,maxEntries=10000}) {
  const buckets = new Map()
  let lastSweep=0
  return (req,res,next)=>{
    const now=Date.now(), id=String(key(req)||'unknown')
    if(now-lastSweep>windowMs){for(const [k,v] of buckets)if(v.reset<=now)buckets.delete(k);lastSweep=now}
    let b=buckets.get(id)
    if(!b||b.reset<=now){if(!b&&buckets.size>=maxEntries){res.set('Retry-After','60');return res.status(429).json({error:'Sunucu yoğun, daha sonra tekrar dene.'})};b={count:0,reset:now+windowMs};buckets.set(id,b)}
    if(++b.count>limit){const seconds=Math.max(1,Math.ceil((b.reset-now)/1000));res.set('Retry-After',String(seconds));return res.status(429).json({error:'Çok fazla istek. Biraz bekle.',retryAfter:seconds})}
    next()
  }
}
const noCache=(_req,res,next)=>{res.set('Cache-Control','no-store');next()}
const handle=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(err=>{if(err instanceof AppError)return res.status(err.status).json({error:err.message,...err.extra});next(err)})
const actor=auth=>({id:auth.user.id,username:auth.user.username})
export function registerApplicationRoutes(app,{requireDiscordAuth,requirePermission,store=applicationStore(),validateDestinations=validateApplicationDestinations,botStatus=getBotStatus}={}) {
  const pre=rateLimit({limit:60,windowMs:60000,key:r=>r.ip}),user=rateLimit({limit:45,windowMs:60000,key:r=>r.auth.user.id}), submit=rateLimit({limit:5,windowMs:60000,key:r=>r.auth.user.id})
  const auth=[noCache,pre,requireDiscordAuth,user]
  const review=[...auth,requirePermission('applications')]
  const settings=[...auth,requirePermission('applicationForms')]
  app.get('/api/applications',...auth,handle((req,res)=>res.json(store.listForUser(req.auth))))
  app.post('/api/applications',...auth,submit,handle((req,res)=>{if(!botStatus().connected)throw new AppError(503,'Discord botu şu anda çevrimdışı. Daha sonra tekrar dene.');const result=store.submit(req.auth,req.body);res.status(201).json({application:result,nextAllowedAt:store.nextAllowed(req.auth.user.id)})}))
  app.get('/api/applications/:id',...auth,handle((req,res)=>{const a=store.lookup(req.params.id.toUpperCase(),req.auth.user.id);if(!a)throw new AppError(404,'Başvuru bulunamadı.');res.json(a)}))
  app.get('/api/admin/applications',...review,handle((req,res)=>res.json(store.list(req.query))))
  app.post('/api/admin/applications/purge-user',...review,handle((req,res)=>res.json(store.purgeUser(req.body?.userId,{retryAfterHours:req.body?.retryAfterHours,reason:req.body?.reason}))))
  app.post('/api/admin/applications/clear-cooldown',...review,handle((req,res)=>res.json(store.clearCooldown(req.body?.userId))))
  app.get('/api/admin/applications/:id',...review,handle((req,res)=>{const a=store.get(req.params.id);if(!a)throw new AppError(404,'Başvuru bulunamadı.');res.json(store.detail(req.params.id,actor(req.auth))) }))
  app.delete('/api/admin/applications/:id',...review,handle((req,res)=>res.json(store.remove(req.params.id,{retryAfterHours:req.body?.retryAfterHours,reason:req.body?.reason}))))
  app.post('/api/admin/applications/:id/decision',...review,handle((req,res)=>{const a=store.decide(req.params.id,req.body?.decision,req.body?.reason,actor(req.auth));res.json({application:a,delivery:'queued'})}))
  app.post('/api/admin/applications/:id/retry',...review,handle((req,res)=>res.json({queued:store.retry(req.params.id)})))
  app.get('/api/admin/application-forms',...settings,handle((_req,res)=>res.json({forms:store.forms()})))
  const save=async(req,res)=>{const old=req.params.id?store.getForm(req.params.id):null;if(req.params.id&&!old)throw new AppError(404,'Form bulunamadı.');const f=validateForm(req.body,old);await validateDestinations(f); const saved=store.saveForm(req.body,req.params.id);res.json({form:saved})}
  app.post('/api/admin/application-forms',...settings,handle(save))
  app.put('/api/admin/application-forms/:id',...settings,handle(save))
}
