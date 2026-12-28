import { createHash } from 'node:crypto'
import { PermissionFlagsBits, ApplicationCommandOptionType, MessageFlags } from 'discord.js'
import { AppError, applicationStore, STATUS, ROLES } from './applications.mjs'
import { GOD_ROLE_ID, readStore } from './store.mjs'

const date = ms => new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Istanbul'}).format(ms)
const forbidden = Object.entries(PermissionFlagsBits).filter(([name])=>/^Manage/.test(name)||['Administrator','KickMembers','BanMembers','ModerateMembers','ViewAuditLog','MentionEveryone','MoveMembers','MuteMembers','DeafenMembers'].includes(name)).map(([,flag])=>flag)
const nonce = id=>createHash('sha256').update(id).digest('hex').slice(0,24)
const permanent = (message)=>Object.assign(new Error(message),{permanent:true})
async function channelFor(guild,id) {
  const c=await guild.channels.fetch(id)
  if(!c||c.guildId!==guild.id||!c.isTextBased()||typeof c.send!=='function')throw new AppError(400,'Kanal bu Discord sunucusunda bulunamadı veya mesaj gönderilemiyor.')
  return c
}
async function roleFor(guild,id) {
  const role=await guild.roles.fetch(id), me=await guild.members.fetchMe()
  if(!role||role.id===guild.id||role.managed||!me.permissions.has(PermissionFlagsBits.ManageRoles)||role.position>=me.roles.highest.position)throw new AppError(400,'Onay rolü bot tarafından güvenli şekilde atanamıyor. Rol sıralaması ve Manage Roles iznini kontrol et.')
  if([GOD_ROLE_ID,ROLES.whitelist,ROLES.idCard].includes(role.id)||forbidden.some(p=>role.permissions.has(p))||readStore().roleRanks[role.id]?.permissions?.length)throw new AppError(400,'Yönetici, whitelist ve ID Card rolleri otomatik başvuru rolü olarak kullanılamaz.')
  return role
}
export async function validateDestinations(guild,form,updatesChannel) {
  if(!guild)throw new AppError(503,'Discord botu bağlı değil.')
  // Deactivation does not depend on the continued existence of a deleted Discord channel.
  if(!form.active)return
  for(const id of Object.values(form.channels).filter(Boolean)) {
    if(id===updatesChannel)throw new AppError(400,'Başvuru log kanalı, web duyuru senkronizasyon kanalı olamaz.')
    const channel=await channelFor(guild,id);const perms=channel.permissionsFor(guild.members.me||await guild.members.fetchMe())
    if(!perms?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages]))throw new AppError(400,`Botun ${id} kanalında mesaj gönderme izni yok.`)
  }
  if(form.approvalRole)await roleFor(guild,form.approvalRole)
  for(const id of [form.requiredRole,...form.blockedRoles].filter(Boolean))if(!await guild.roles.fetch(id))throw new AppError(400,`Discord rolü bulunamadı: ${id}`)
}
export function applicationChannels() {
  const store=applicationStore()
  const ids=new Set(store.forms().flatMap(f=>Object.values(f.channels)).filter(Boolean))
  // Include historic snapshot destinations so a changed form cannot expose queued logs via the public feed.
  for(const row of store.db.prepare("SELECT DISTINCT json_extract(payload, '$.config.channels') AS channels FROM applications").all())for(const id of Object.values(JSON.parse(row.channels)).filter(Boolean))ids.add(id)
  return ids
}
function resultText(a) {
  const msg=a.status==='approved'?a.config.approvalMessage:a.config.rejectionMessage
  return `Başvuru: ${a.id}\nForm: ${a.formTitle}\nSonuç: ${STATUS[a.status]}\n${msg||''}\nGerekçe: ${a.reason||'Yazılı başvuru onaylandı.'}\nKarar zamanı: ${date(a.decidedAt)}`.slice(0,1850)
}
export async function deliverApplicationJob(client,guild,job,a) {
  if(!a)throw permanent('Başvuru bulunamadı.')
  if(job.kind==='role') {
    const role=await roleFor(guild,a.config.approvalRole).catch(e=>{if(e instanceof AppError)throw permanent(e.message);throw e})
    const member=await guild.members.fetch({user:a.userId,force:true});await member.roles.add(role,`Hive York başvuru ${a.id}`);return
  }
  const base={allowedMentions:{parse:[]},nonce:nonce(job.id),enforceNonce:true}
  if(job.kind==='dm') {const user=await client.users.fetch(a.userId);await user.send({...base,content:resultText(a)});return}
  const id=a.config.channels[job.kind];if(!id) return
  const channel=await channelFor(guild,id).catch(e=>{if(e instanceof AppError)throw permanent(e.message);throw e})
  if(job.kind==='submitted') {
    const content=`**Yeni başvuru**\nID: \`${a.id}\`\nForm: ${a.formTitle}\nOyuncu: <@${a.userId}> (${a.userId})\nGönderim: ${date(a.createdAt)}\nİnceleme hedefi: ${date(a.dueAt)}\nDetayları web admin panelinden görüntüleyin.`
    // Never copy personal text into a public Discord channel. Detailed answers are only in the web panel.
    await channel.send({...base,content});return
  }
  if(job.kind==='result'){await channel.send({...base,allowedMentions:{parse:[],users:[a.userId]},content:`<@${a.userId}>\n${resultText(a)}`});return}
  await channel.send({...base,content:`**Başvuru ${STATUS[a.status]}**\nOyuncu: <@${a.userId}> (${a.userId})\n${resultText(a)}\nYetkili: <@${a.reviewer.id}> (${a.reviewer.id})`.slice(0,1990)})
}
export function attachApplicationBot(client,getGuild) {
  const store=applicationStore();let working=false;let timer
  async function pump(){const guild=getGuild();if(working||!client.isReady()||!guild)return;working=true;try{store.recover();for(const job of store.jobs()){if(!store.claim(job.id))continue;try{await deliverApplicationJob(client,guild,job,store.get(job.app_id));store.finish(job.id)}catch(e){const permanentFailure=e.permanent||[50007,50013,10003,10007,10011].includes(Number(e.code));store.finish(job.id,e.message||'Discord işlemi başarısız',permanentFailure)}}}catch(err){console.error('[Applications] Discord gönderim kuyruğu:',err.message)}finally{working=false}}
  const start=async()=>{const guild=getGuild();if(!guild)return;try{await guild.commands.create({name:'başvurusorgu',description:'Hive York başvurunun durumunu sorgula',options:[{name:'id',description:'Sitede verilen HY-... başvuru kimliği',type:ApplicationCommandOptionType.String,required:true,minLength:27,maxLength:27}]})}catch(e){console.error('[Applications] Slash command:',e.message)}if(!timer){timer=setInterval(pump,5000);timer.unref();void pump()}}
  client.on('interactionCreate',async interaction=>{if(!interaction.isChatInputCommand()||interaction.commandName!=='başvurusorgu'||interaction.guildId!==getGuild()?.id)return;try{const id=interaction.options.getString('id',true).trim().toUpperCase();const roleIds=Array.isArray(interaction.member?.roles)?interaction.member.roles:[...(interaction.member?.roles?.cache?.keys()||[])];const ranks=readStore().roleRanks;const staff=roleIds.includes(GOD_ROLE_ID)||roleIds.some(r=>ranks[r]?.permissions?.includes('applications'));const a=store.lookup(id,interaction.user.id,staff);const content=a?`**${a.formTitle}**\nID: \`${a.id}\`\nDurum: **${STATUS[a.status]}**\nGönderim: ${date(a.createdAt)}\nİnceleme süresi: 48 saat (hedef: ${date(a.dueAt)})${a.firstReadAt?'\nİlk okunma: '+date(a.firstReadAt):''}${a.decidedAt?'\nKarar: '+date(a.decidedAt)+'\nGerekçe: '+(a.reason||'Yazılı başvuru onaylandı.')+'\n'+a.resultMessage:Date.now()>a.dueAt?'\n48 saatlik hedef aşıldı; başvuru hâlâ incelemede.':''}`:'Bu ID’ye ait erişebildiğin bir başvuru bulunamadı.';await interaction.reply({content:content.slice(0,1990),flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}})}catch(e){console.error('[Applications] Sorgu:',e.message);if(!interaction.replied)await interaction.reply({content:'Sorgu şu an yapılamıyor.',flags:MessageFlags.Ephemeral}).catch(()=>{})}})
  return start
}
