import{getAuthContext,REQUIRE,ADMIN_LOG}from"./admin.js";
const MAX_BODY=65536,MAX_MSG=5000,MAX_NAME=80,MAX_BIO=500,MAX_SEARCH=100,PRESENCE_TTL=90;
const J=(d,s=200,e={})=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store,no-cache,must-revalidate","pragma":"no-cache","x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"no-referrer","access-control-allow-origin":"*","access-control-allow-headers":"Content-Type,Authorization","access-control-allow-methods":"GET,POST,PUT,PATCH,DELETE,OPTIONS",...e}});
const TXT=(v,f="")=>v===undefined||v===null?f:String(v).trim();
const NUM=(v,f=0)=>{const n=Number(v);return Number.isFinite(n)?n:f};
const BOOL=v=>v===true||v===1||v==="1"||v==="true";
const NOW=()=>Date.now();
const ID=v=>Number.isInteger(Number(v))&&Number(v)>0;
const CLEAN=(v,n)=>TXT(v).replace(/\u0000/g,"").slice(0,n);
const BEARER=r=>{const h=TXT(r.headers.get("authorization"));return/^Bearer\s+/i.test(h)?h.replace(/^Bearer\s+/i,"").trim():""};
const ALL=async(e,s,...a)=>(await e.DB.prepare(s).bind(...a).all())?.results||[];
const ONE=async(e,s,...a)=>await e.DB.prepare(s).bind(...a).first();
async function BODY(r){const l=Number(r.headers.get("content-length")||0);if(l>MAX_BODY)throw Error("payload_too_large");const t=await r.text();if(t.length>MAX_BODY)throw Error("payload_too_large");if(!t)return{};try{return JSON.parse(t)}catch{throw Error("invalid_json")}}
async function COLS(e,t){return new Set((await ALL(e,`PRAGMA table_info(${t})`)).map(x=>String(x.name)))}
async function COL(e,t,c,d){if(!(await COLS(e,t)).has(c))await e.DB.prepare(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`).run()}
async function INIT(e){
 if(!e.DB)throw Error("database_not_configured");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_user_profiles(id INTEGER PRIMARY KEY AUTOINCREMENT,telegram_id TEXT NOT NULL UNIQUE,player_id INTEGER,username TEXT DEFAULT '',display_name TEXT DEFAULT '',avatar TEXT DEFAULT '',bio TEXT DEFAULT '',status_text TEXT DEFAULT '',online INTEGER DEFAULT 0,last_seen INTEGER DEFAULT 0,verified INTEGER DEFAULT 0,premium INTEGER DEFAULT 0,premium_until INTEGER DEFAULT 0,role_badge TEXT DEFAULT '',country_id INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`).run();
 await COL(e,"tw_user_profiles","status_text","TEXT DEFAULT ''");await COL(e,"tw_user_profiles","verified","INTEGER DEFAULT 0");await COL(e,"tw_user_profiles","premium","INTEGER DEFAULT 0");await COL(e,"tw_user_profiles","premium_until","INTEGER DEFAULT 0");await COL(e,"tw_user_profiles","role_badge","TEXT DEFAULT ''");await COL(e,"tw_user_profiles","country_id","INTEGER");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_conversations(id INTEGER PRIMARY KEY AUTOINCREMENT,type TEXT NOT NULL DEFAULT 'group',name TEXT DEFAULT '',description TEXT DEFAULT '',owner_telegram_id TEXT DEFAULT '',avatar TEXT DEFAULT '',is_public INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,context_type TEXT DEFAULT '',context_id INTEGER DEFAULT 0,discoverable INTEGER DEFAULT 1,slow_mode_seconds INTEGER DEFAULT 0,locked INTEGER DEFAULT 0,read_only INTEGER DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`).run();
 await COL(e,"tw_conversations","context_type","TEXT DEFAULT ''");await COL(e,"tw_conversations","context_id","INTEGER DEFAULT 0");await COL(e,"tw_conversations","discoverable","INTEGER DEFAULT 1");await COL(e,"tw_conversations","slow_mode_seconds","INTEGER DEFAULT 0");await COL(e,"tw_conversations","locked","INTEGER DEFAULT 0");await COL(e,"tw_conversations","read_only","INTEGER DEFAULT 0");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_conversation_members(conversation_id INTEGER NOT NULL,telegram_id TEXT NOT NULL,role TEXT DEFAULT 'member',joined_at INTEGER NOT NULL,last_read_id INTEGER DEFAULT 0,muted_until INTEGER DEFAULT 0,banned_until INTEGER DEFAULT 0,can_post INTEGER DEFAULT 1,PRIMARY KEY(conversation_id,telegram_id))`).run();
 await COL(e,"tw_conversation_members","muted_until","INTEGER DEFAULT 0");await COL(e,"tw_conversation_members","banned_until","INTEGER DEFAULT 0");await COL(e,"tw_conversation_members","can_post","INTEGER DEFAULT 1");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,conversation_id INTEGER NOT NULL,sender_telegram_id TEXT NOT NULL,sender_username TEXT DEFAULT '',sender_display_name TEXT DEFAULT '',content TEXT DEFAULT '',message_type TEXT DEFAULT 'text',reply_to_id INTEGER,forwarded_from_message_id INTEGER,forwarded_from_conversation_id INTEGER,metadata_json TEXT DEFAULT '',client_nonce TEXT,edited INTEGER DEFAULT 0,edited_at INTEGER,deleted INTEGER DEFAULT 0,deleted_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`).run();
 await COL(e,"tw_messages","forwarded_from_message_id","INTEGER");await COL(e,"tw_messages","forwarded_from_conversation_id","INTEGER");await COL(e,"tw_messages","metadata_json","TEXT DEFAULT ''");await COL(e,"tw_messages","client_nonce","TEXT");await COL(e,"tw_messages","edited_at","INTEGER");await COL(e,"tw_messages","deleted_at","INTEGER");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_user_badges(id INTEGER PRIMARY KEY AUTOINCREMENT,telegram_id TEXT NOT NULL,badge_code TEXT NOT NULL,label_fa TEXT DEFAULT '',active INTEGER DEFAULT 1,granted_by TEXT DEFAULT '',created_at INTEGER NOT NULL,UNIQUE(telegram_id,badge_code))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_message_reactions(message_id INTEGER NOT NULL,telegram_id TEXT NOT NULL,reaction TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(message_id,telegram_id,reaction))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_message_pins(id INTEGER PRIMARY KEY AUTOINCREMENT,conversation_id INTEGER NOT NULL,message_id INTEGER NOT NULL,pinned_by TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(conversation_id,message_id))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_user_blocks(blocker_telegram_id TEXT NOT NULL,blocked_telegram_id TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(blocker_telegram_id,blocked_telegram_id))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_user_mutes(muter_telegram_id TEXT NOT NULL,muted_telegram_id TEXT NOT NULL,until INTEGER DEFAULT 0,created_at INTEGER NOT NULL,PRIMARY KEY(muter_telegram_id,muted_telegram_id))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_conversation_invites(id INTEGER PRIMARY KEY AUTOINCREMENT,conversation_id INTEGER NOT NULL,inviter_telegram_id TEXT NOT NULL,invitee_telegram_id TEXT DEFAULT '',token TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL,used INTEGER DEFAULT 0,created_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_message_reports(id INTEGER PRIMARY KEY AUTOINCREMENT,message_id INTEGER NOT NULL,reporter_telegram_id TEXT NOT NULL,reason TEXT DEFAULT '',status TEXT DEFAULT 'OPEN',reviewed_by TEXT DEFAULT '',reviewed_at INTEGER DEFAULT 0,created_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_messenger_user_restrictions(telegram_id TEXT PRIMARY KEY,banned_until INTEGER DEFAULT 0,muted_until INTEGER DEFAULT 0,reason TEXT DEFAULT '',created_by TEXT DEFAULT '',updated_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_messenger_idempotency(telegram_id TEXT NOT NULL,client_nonce TEXT NOT NULL,message_id INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(telegram_id,client_nonce))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_messenger_emoji_packs(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name_fa TEXT NOT NULL,premium INTEGER DEFAULT 0,active INTEGER DEFAULT 1,created_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_messenger_emoji_assets(id INTEGER PRIMARY KEY AUTOINCREMENT,pack_id INTEGER NOT NULL,code TEXT NOT NULL,label_fa TEXT DEFAULT '',emoji TEXT DEFAULT '',asset_url TEXT DEFAULT '',active INTEGER DEFAULT 1,sort_order INTEGER DEFAULT 0,UNIQUE(pack_id,code))`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_msg_conv ON tw_messages(conversation_id,id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_msg_sender ON tw_messages(sender_telegram_id,id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_member_user ON tw_conversation_members(telegram_id,conversation_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_reaction_msg ON tw_message_reactions(message_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_pin_conv ON tw_message_pins(conversation_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_report_status ON tw_message_reports(status,created_at)`).run();
 const t=NOW();
 await e.DB.prepare(`INSERT OR IGNORE INTO tw_messenger_emoji_packs(code,name_fa,premium,active,created_at)VALUES('DELTA_CORE','DELTA Core',0,1,?),('DELTA_PREMIUM','DELTA Premium',1,1,?)`).bind(t,t).run();
 const core=await ONE(e,`SELECT id FROM tw_messenger_emoji_packs WHERE code='DELTA_CORE'`),pre=await ONE(e,`SELECT id FROM tw_messenger_emoji_packs WHERE code='DELTA_PREMIUM'`);
 const a=[["like","پسندیدن","👍"],["heart","قلب","❤️"],["fire","آتش","🔥"],["laugh","خنده","😂"],["wow","تعجب","😮"],["angry","عصبانی","😡"]];
 const b=[["crown","تاج","👑"],["diamond","الماس","💎"],["shield","سپر","🛡️"],["medal","مدال","🎖️"],["satellite","ماهواره","🛰️"],["bolt","انرژی","⚡"]];
 if(core)for(let i=0;i<a.length;i++)await e.DB.prepare(`INSERT OR IGNORE INTO tw_messenger_emoji_assets(pack_id,code,label_fa,emoji,sort_order)VALUES(?,?,?,?,?)`).bind(core.id,a[i][0],a[i][1],a[i][2],i).run();
 if(pre)for(let i=0;i<b.length;i++)await e.DB.prepare(`INSERT OR IGNORE INTO tw_messenger_emoji_assets(pack_id,code,label_fa,emoji,sort_order)VALUES(?,?,?,?,?)`).bind(pre.id,b[i][0],b[i][1],b[i][2],i).run();
 await e.DB.prepare(`INSERT INTO tw_conversations(type,name,description,is_public,is_active,discoverable,created_at,updated_at)SELECT'global','DELTA COMMS','شبکه ارتباطی فرماندهان',1,1,1,?,? WHERE NOT EXISTS(SELECT 1 FROM tw_conversations WHERE type='global')`).bind(t,t).run();
}
async function USER(r,e){
 const token=BEARER(r);if(!token||!e.AUTH_KV)return null;
 try{
  const raw=await e.AUTH_KV.get(`session:${token}`);if(!raw)return null;
  const s=JSON.parse(raw),pid=NUM(s.player_id),tg=TXT(s.telegram_id);if(!pid||!tg)return null;
  const p=await ONE(e,`SELECT*FROM players WHERE id=? AND telegram_id=? LIMIT 1`,pid,tg);if(!p)return null;
  if(s.expires_at&&Number(s.expires_at)<NOW()){await e.AUTH_KV.delete(`session:${token}`).catch(()=>{});return null}
  return{token,session:s,player:p,player_id:pid,telegram_id:tg};
 }catch{return null}
}
async function RU(r,e){const u=await USER(r,e);return u?{user:u}:{error:J({success:false,error:"authentication_required"},401)}}
async function PROFILE(e,tg){return ONE(e,`SELECT*FROM tw_user_profiles WHERE telegram_id=? LIMIT 1`,tg)}
async function BADGES(e,tg){return ALL(e,`SELECT badge_code,label_fa FROM tw_user_badges WHERE telegram_id=? AND active=1 ORDER BY id`,tg)}
async function ENSURE_PROFILE(e,u){
 let p=await PROFILE(e,u.telegram_id);if(p)return p;const t=NOW(),name=CLEAN(u.player?.username||"",MAX_NAME)||"فرمانده";
 await e.DB.prepare(`INSERT OR IGNORE INTO tw_user_profiles(telegram_id,player_id,username,display_name,country_id,created_at,updated_at)VALUES(?,?,?,?,?,?,?)`).bind(u.telegram_id,u.player_id,name,name,u.player?.country_id||null,t,t).run();
 return await PROFILE(e,u.telegram_id);
}
async function PRESENT(e,tg){return e.AUTH_KV?!!await e.AUTH_KV.get(`messenger_presence:${tg}`):false}
async function TOUCH(e,tg){if(e.AUTH_KV)await e.AUTH_KV.put(`messenger_presence:${tg}`,String(NOW()),{expirationTtl:PRESENCE_TTL}).catch(()=>{})}
async function PUBLIC_PROFILE(e,tg){
 const p=await PROFILE(e,tg);if(!p)return null;
 return{telegram_id:p.telegram_id,username:p.username||"",display_name:p.display_name||"فرمانده",avatar:p.avatar||"",bio:p.bio||"",status_text:p.status_text||"",verified:Number(p.verified||0)===1,premium:Number(p.premium||0)===1,role_badge:p.role_badge||"",online:await PRESENT(e,tg),last_seen:Number(p.last_seen||0),badges:await BADGES(e,tg)};
}
async function BLOCKED(e,a,b){return!!await ONE(e,`SELECT 1 FROM tw_user_blocks WHERE(blocker_telegram_id=? AND blocked_telegram_id=?)OR(blocker_telegram_id=? AND blocked_telegram_id=?) LIMIT 1`,a,b,b,a)}
async function LIMIT(e,key,max,sec){if(!e.AUTH_KV)return true;const k=`messenger_rl:${key}:${Math.floor(NOW()/(sec*1000))}`;try{const n=Number(await e.AUTH_KV.get(k)||0);if(n>=max)return false;await e.AUTH_KV.put(k,String(n+1),{expirationTtl:sec*2});return true}catch{return true}}
async function MEMBER(e,id,tg){return ONE(e,`SELECT*FROM tw_conversation_members WHERE conversation_id=? AND telegram_id=? LIMIT 1`,id,tg)}
async function CONV(e,id){return ONE(e,`SELECT*FROM tw_conversations WHERE id=? AND is_active=1 LIMIT 1`,id)}
const MANAGE=m=>m&&["owner","admin"].includes(m.role);
async function REACTS(e,id,tg){return(await ALL(e,`SELECT reaction,COUNT(*)count,MAX(CASE WHEN telegram_id=? THEN 1 ELSE 0 END)mine FROM tw_message_reactions WHERE message_id=? GROUP BY reaction ORDER BY count DESC`,tg,id)).map(x=>({reaction:x.reaction,count:Number(x.count),mine:Number(x.mine)===1}))}
async function MSG(e,m,tg){
 if(!m)return null;let meta={};try{meta=m.metadata_json?JSON.parse(m.metadata_json):{}}catch{}
 return{id:Number(m.id),conversation_id:Number(m.conversation_id),sender_telegram_id:m.sender_telegram_id,sender_username:m.sender_username||"",sender_display_name:m.sender_display_name||"فرمانده",sender:await PUBLIC_PROFILE(e,m.sender_telegram_id),content:Number(m.deleted||0)?"پیام حذف شده":m.content||"",message_type:m.message_type||"text",reply_to_id:m.reply_to_id?Number(m.reply_to_id):null,forwarded_from_message_id:m.forwarded_from_message_id?Number(m.forwarded_from_message_id):null,forwarded_from_conversation_id:m.forwarded_from_conversation_id?Number(m.forwarded_from_conversation_id):null,metadata:meta,edited:Number(m.edited||0)===1,deleted:Number(m.deleted||0)===1,created_at:Number(m.created_at||0),updated_at:Number(m.updated_at||0),reactions:await REACTS(e,m.id,tg)};
}
async function PROFILE_GET(r,e){const x=RU(r,e);if(x.error)return x.error;await ENSURE_PROFILE(e,x.user);await TOUCH(e,x.user.telegram_id);return J({success:true,profile:{...(await PUBLIC_PROFILE(e,x.user.telegram_id)),player_id:x.user.player_id}})}
async function PROFILE_UPDATE(r,e){
 const x=RU(r,e);if(x.error)return x.error;const p=await ENSURE_PROFILE(e,x.user),b=await BODY(r);
 const n=CLEAN(b.display_name===undefined?p.display_name:b.display_name,MAX_NAME),bio=CLEAN(b.bio===undefined?p.bio:b.bio,MAX_BIO),st=CLEAN(b.status_text===undefined?p.status_text:b.status_text,120),av=CLEAN(b.avatar===undefined?p.avatar:b.avatar,500);
 if(av&&!/^https:\/\//i.test(av))return J({success:false,error:"invalid_avatar_url"},400);
 await e.DB.prepare(`UPDATE tw_user_profiles SET display_name=?,bio=?,status_text=?,avatar=?,updated_at=? WHERE telegram_id=?`).bind(n||"فرمانده",bio,st,av,NOW(),x.user.telegram_id).run();
 return J({success:true,profile:await PUBLIC_PROFILE(e,x.user.telegram_id)});
}
async function PROFILE_STATUS(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),on=BOOL(b.online);await ENSURE_PROFILE(e,x.user);if(on)await TOUCH(e,x.user.telegram_id);await e.DB.prepare(`UPDATE tw_user_profiles SET online=?,last_seen=?,updated_at=? WHERE telegram_id=?`).bind(on?1:0,NOW(),NOW(),x.user.telegram_id).run();return J({success:true,online:on})}
async function CHATS(r,e){
 const x=RU(r,e);
 if(x.error)return x.error;
 await ENSURE_PROFILE(e,x.user);
 await TOUCH(e,x.user.telegram_id);
 const rows=await ALL(e,`
 SELECT
  c.id,
  c.type,
  c.name,
  c.description,
  c.owner_telegram_id,
  c.avatar,
  c.is_public,
  c.is_active,
  c.context_type,
  c.context_id,
  c.discoverable,
  c.slow_mode_seconds,
  c.locked,
  c.read_only,
  c.created_at,
  c.updated_at,
  m.role,
  m.last_read_id,
  m.muted_until,
  m.banned_until,
  m.can_post,
  (
   SELECT COUNT(*)
   FROM tw_messages z
   WHERE z.conversation_id=c.id
   AND z.id>COALESCE(m.last_read_id,0)
   AND COALESCE(z.deleted,0)=0
  ) AS unread_count,
  (
   SELECT z.id
   FROM tw_messages z
   WHERE z.conversation_id=c.id
   ORDER BY z.id DESC
   LIMIT 1
  ) AS last_message_id,
  (
   SELECT z.content
   FROM tw_messages z
   WHERE z.conversation_id=c.id
   ORDER BY z.id DESC
   LIMIT 1
  ) AS last_message,
  (
   SELECT z.created_at
   FROM tw_messages z
   WHERE z.conversation_id=c.id
   ORDER BY z.id DESC
   LIMIT 1
  ) AS last_message_at,
  (
   SELECT z.sender_display_name
   FROM tw_messages z
   WHERE z.conversation_id=c.id
   ORDER BY z.id DESC
   LIMIT 1
  ) AS last_sender
 FROM tw_conversation_members m
 JOIN tw_conversations c
 ON c.id=m.conversation_id
 WHERE m.telegram_id=?
 AND c.is_active=1
 AND COALESCE(m.banned_until,0)<=?
 ORDER BY c.updated_at DESC,c.id DESC
 `,x.user.telegram_id,NOW());
 const out=[];
 for(const z of rows){
  let title=z.name||"گفتگو",av="",un="";
  if(z.type==="private"){
   const p=await ONE(e,`
    SELECT telegram_id
    FROM tw_conversation_members
    WHERE conversation_id=?
    AND telegram_id<>?
    LIMIT 1
   `,z.id,x.user.telegram_id);
   if(p){
    const q=await PUBLIC_PROFILE(e,p.telegram_id);
    if(q){
     title=q.display_name||q.username||"فرمانده";
     av=q.avatar||"";
     un=q.username||"";
    }
   }
  }
  out.push({
   id:Number(z.id),
   conversation_id:Number(z.id),
   type:z.type||"group",
   title,
   name:title,
   username:un,
   avatar:av,
   description:z.description||"",
   role:z.role||"member",
   unread_count:Number(z.unread_count||0),
   last_message:z.last_message||"",
   last_message_at:Number(z.last_message_at||0),
   last_message_id:Number(z.last_message_id||0),
   last_sender:z.last_sender||"",
   public:Number(z.is_public||0)===1,
   locked:Number(z.locked||0)===1,
   read_only:Number(z.read_only||0)===1,
   slow_mode_seconds:Number(z.slow_mode_seconds||0),
   can_post:Number(z.can_post||0)===1
  });
 }
 return J({
  success:true,
  conversations:out,
  chats:out
 });
}
async function CREATE(r,e){
 const x=RU(r,e);if(x.error)return x.error;if(!await LIMIT(e,`create:${x.user.telegram_id}`,8,3600))return J({success:false,error:"rate_limited"},429);
 const b=await BODY(r),type=TXT(b.type,"group").toLowerCase();if(!["private","group","channel"].includes(type))return J({success:false,error:"invalid_conversation_type"},400);const t=NOW();
 if(type==="private"){
  const target=TXT(b.target_telegram_id);if(!target||target===x.user.telegram_id)return J({success:false,error:"invalid_target"},400);
  if(await BLOCKED(e,x.user.telegram_id,target))return J({success:false,error:"user_blocked"},403);
  if(!await ONE(e,`SELECT telegram_id FROM players WHERE telegram_id=? LIMIT 1`,target))return J({success:false,error:"user_not_found"},404);
  const old=await ONE(e,`SELECT c.id FROM tw_conversations c JOIN tw_conversation_members a ON a.conversation_id=c.id JOIN tw_conversation_members b ON b.conversation_id=c.id WHERE c.type='private' AND a.telegram_id=? AND b.telegram_id=? LIMIT 1`,x.user.telegram_id,target);
  if(old)return J({success:true,existing:true,conversation_id:Number(old.id)});
  const q=await e.DB.prepare(`INSERT INTO tw_conversations(type,name,is_public,is_active,discoverable,created_at,updated_at)VALUES('private','',0,1,0,?,?)`).bind(t,t).run(),id=Number(q.meta?.last_row_id||0);
  await e.DB.prepare(`INSERT INTO tw_conversation_members(conversation_id,telegram_id,role,joined_at)VALUES(?,?,?,?),(?,?,?,?)`).bind(id,x.user.telegram_id,"owner",t,id,target,"member",t).run();
  return J({success:true,conversation_id:id});
 }
 const name=CLEAN(b.name,MAX_NAME);if(!name)return J({success:false,error:"name_required"},400);
 const q=await e.DB.prepare(`INSERT INTO tw_conversations(type,name,description,owner_telegram_id,is_public,is_active,discoverable,read_only,created_at,updated_at)VALUES(?,?,?,?,1,1,?,?,?,?)`).bind(type,name,CLEAN(b.description,500),x.user.telegram_id,BOOL(b.is_public)?1:0,type==="channel"?1:BOOL(b.read_only)?1:0,t,t).run(),id=Number(q.meta?.last_row_id||0);
 await e.DB.prepare(`INSERT INTO tw_conversation_members(conversation_id,telegram_id,role,joined_at)VALUES(?,?,?,?)`).bind(id,x.user.telegram_id,"owner",t).run();
 return J({success:true,conversation_id:id});
}
 async function JOIN(r,e){
 const x=RU(r,e);if(x.error)return x.error;const u=new URL(r.url),id=NUM(u.searchParams.get("conversation_id"));const c=await CONV(e,id);if(!c)return J({success:false,error:"conversation_not_found"},404);if(!Number(c.is_public)&&c.type!=="global")return J({success:false,error:"private_conversation"},403);
 await e.DB.prepare(`INSERT OR IGNORE INTO tw_conversation_members(conversation_id,telegram_id,role,joined_at)VALUES(?,?,?,?)`).bind(id,x.user.telegram_id,"member",NOW()).run();return J({success:true,conversation_id:id});
}
async function LEAVE(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.conversation_id),m=await MEMBER(e,id,x.user.telegram_id),c=await CONV(e,id);if(!m||!c)return J({success:false,error:"not_a_member"},403);if(c.type==="global")return J({success:false,error:"cannot_leave_global"},400);if(m.role==="owner")return J({success:false,error:"owner_cannot_leave"},400);await e.DB.prepare(`DELETE FROM tw_conversation_members WHERE conversation_id=? AND telegram_id=?`).bind(id,x.user.telegram_id).run();return J({success:true})}
async function ADD_MEMBER(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.conversation_id),target=TXT(b.telegram_id),m=await MEMBER(e,id,x.user.telegram_id);if(!MANAGE(m))return J({success:false,error:"permission_denied"},403);if(!target||await BLOCKED(e,x.user.telegram_id,target))return J({success:false,error:"invalid_target"},400);if(!await ONE(e,`SELECT telegram_id FROM players WHERE telegram_id=? LIMIT 1`,target))return J({success:false,error:"user_not_found"},404);await e.DB.prepare(`INSERT OR IGNORE INTO tw_conversation_members(conversation_id,telegram_id,role,joined_at)VALUES(?,?,?,?)`).bind(id,target,"member",NOW()).run();return J({success:true})}
async function REMOVE_MEMBER(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.conversation_id),target=TXT(b.telegram_id),m=await MEMBER(e,id,x.user.telegram_id),tm=await MEMBER(e,id,target);if(!MANAGE(m)||!tm)return J({success:false,error:"permission_denied"},403);if(tm.role==="owner")return J({success:false,error:"cannot_remove_owner"},403);await e.DB.prepare(`DELETE FROM tw_conversation_members WHERE conversation_id=? AND telegram_id=?`).bind(id,target).run();return J({success:true})}
async function MESSAGES(r,e){
 const x=RU(r,e);if(x.error)return x.error;const u=new URL(r.url),id=NUM(u.searchParams.get("conversation_id")),before=NUM(u.searchParams.get("before")),limit=Math.min(Math.max(NUM(u.searchParams.get("limit"),50),1),100),m=await MEMBER(e,id,x.user.telegram_id);if(!m)return J({success:false,error:"not_a_member"},403);
 const rows=before?await ALL(e,`SELECT*FROM tw_messages WHERE conversation_id=? AND id<? ORDER BY id DESC LIMIT ?`,id,before,limit):await ALL(e,`SELECT*FROM tw_messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?`,id,limit);rows.reverse();
 return J({success:true,messages:await Promise.all(rows.map(z=>MSG(e,z,x.user.telegram_id))),has_more:rows.length>=limit});
}
async function SEND(r,e){
 const x=RU(r,e);if(x.error)return x.error;if(!await LIMIT(e,`send:${x.user.telegram_id}`,60,60))return J({success:false,error:"rate_limited"},429);
 const b=await BODY(r),id=NUM(b.conversation_id),c=await CONV(e,id),m=await MEMBER(e,id,x.user.telegram_id);if(!c)return J({success:false,error:"conversation_not_found"},404);if(!m)return J({success:false,error:"not_a_member"},403);
 if(Number(m.banned_until||0)>NOW())return J({success:false,error:"conversation_banned"},403);if(!Number(m.can_post??1)&&!MANAGE(m))return J({success:false,error:"posting_disabled"},403);if((Number(c.locked)||Number(c.read_only))&&!MANAGE(m))return J({success:false,error:"conversation_locked"},403);if(c.type==="channel"&&!MANAGE(m))return J({success:false,error:"channel_read_only"},403);
 const slow=Number(c.slow_mode_seconds||0);if(slow&&!MANAGE(m)){const q=await ONE(e,`SELECT created_at FROM tw_messages WHERE conversation_id=? AND sender_telegram_id=? AND deleted=0 ORDER BY id DESC LIMIT 1`,id,x.user.telegram_id);if(q&&NOW()-Number(q.created_at)<slow*1000)return J({success:false,error:"slow_mode"},429)}
 const nonce=CLEAN(b.client_nonce,100);if(nonce){const old=await ONE(e,`SELECT message_id FROM tw_messenger_idempotency WHERE telegram_id=? AND client_nonce=? LIMIT 1`,x.user.telegram_id,nonce);if(old){const q=await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,old.message_id);return J({success:true,duplicate:true,message:await MSG(e,q,x.user.telegram_id)})}}
 const type=TXT(b.message_type||b.type,"text");if(!["text","emoji","sticker"].includes(type))return J({success:false,error:"invalid_message_type"},400);
 let content=CLEAN(b.content,MAX_MSG),meta={};if(type==="text"&&!content)return J({success:false,error:"message_empty"},400);
 if(b.metadata&&typeof b.metadata==="object"){try{const z=JSON.stringify(b.metadata);if(z.length<=4000)meta=b.metadata}catch{}}
 const reply=NUM(b.reply_to_id);if(reply&&!await ONE(e,`SELECT id FROM tw_messages WHERE id=? AND conversation_id=? AND deleted=0`,reply,id))return J({success:false,error:"invalid_reply"},400);
 if(type==="emoji"||type==="sticker"){const code=CLEAN(b.asset_code||content,80),a=await ONE(e,`SELECT a.*,p.premium pack_premium FROM tw_messenger_emoji_assets a JOIN tw_messenger_emoji_packs p ON p.id=a.pack_id WHERE a.code=? AND a.active=1 AND p.active=1 LIMIT 1`,code);if(!a)return J({success:false,error:"asset_not_found"},400);const p=await ENSURE_PROFILE(e,x.user);if(Number(a.pack_premium)&&!Number(p.premium))return J({success:false,error:"premium_required"},403);content=a.emoji||code;meta.asset_code=a.code;meta.asset_url=a.asset_url||""}
 const p=await ENSURE_PROFILE(e,x.user),t=NOW(),q=await e.DB.prepare(`INSERT INTO tw_messages(conversation_id,sender_telegram_id,sender_username,sender_display_name,content,message_type,reply_to_id,metadata_json,client_nonce,created_at,updated_at)VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(id,x.user.telegram_id,p.username||"",p.display_name||"فرمانده",content,type,reply||null,JSON.stringify(meta),nonce||null,t,t).run(),mid=Number(q.meta?.last_row_id||0);
 if(nonce)await e.DB.prepare(`INSERT OR IGNORE INTO tw_messenger_idempotency(telegram_id,client_nonce,message_id,created_at)VALUES(?,?,?,?)`).bind(x.user.telegram_id,nonce,mid,t).run();
 await e.DB.prepare(`UPDATE tw_conversations SET updated_at=? WHERE id=?`).bind(t,id).run();await TOUCH(e,x.user.telegram_id);
 return J({success:true,message:await MSG(e,await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,mid),x.user.telegram_id)});
}
async function EDIT(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.message_id),content=CLEAN(b.content,MAX_MSG),m=await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,id);if(!m||m.deleted)return J({success:false,error:"message_not_found"},404);if(m.sender_telegram_id!==x.user.telegram_id)return J({success:false,error:"not_message_owner"},403);if(NOW()-Number(m.created_at)>900000)return J({success:false,error:"edit_window_expired"},403);if(!content)return J({success:false,error:"message_empty"},400);await e.DB.prepare(`UPDATE tw_messages SET content=?,edited=1,edited_at=?,updated_at=? WHERE id=?`).bind(content,NOW(),NOW(),id).run();return J({success:true,message:await MSG(e,await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,id),x.user.telegram_id)})}
async function DELETE(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.message_id),m=await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,id);if(!m)return J({success:false,error:"message_not_found"},404);const cm=await MEMBER(e,m.conversation_id,x.user.telegram_id);if(m.sender_telegram_id!==x.user.telegram_id&&!MANAGE(cm))return J({success:false,error:"permission_denied"},403);await e.DB.prepare(`UPDATE tw_messages SET deleted=1,deleted_at=?,content='',updated_at=? WHERE id=?`).bind(NOW(),NOW(),id).run();return J({success:true,message_id:id})}
async function REACTION(r,e,remove=false){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.message_id),reaction=CLEAN(b.reaction,40),m=await ONE(e,`SELECT conversation_id,deleted FROM tw_messages WHERE id=?`,id);if(!m||m.deleted)return J({success:false,error:"message_not_found"},404);if(!await MEMBER(e,m.conversation_id,x.user.telegram_id))return J({success:false,error:"not_a_member"},403);if(remove){await e.DB.prepare(`DELETE FROM tw_message_reactions WHERE message_id=? AND telegram_id=? AND reaction=?`).bind(id,x.user.telegram_id,reaction).run()}else{const a=await ONE(e,`SELECT a.code,p.premium FROM tw_messenger_emoji_assets a JOIN tw_messenger_emoji_packs p ON p.id=a.pack_id WHERE a.code=? AND a.active=1 AND p.active=1`,reaction);if(!a)return J({success:false,error:"reaction_not_allowed"},400);if(Number(a.premium)){const p=await ENSURE_PROFILE(e,x.user);if(!Number(p.premium))return J({success:false,error:"premium_required"},403)}await e.DB.prepare(`INSERT OR IGNORE INTO tw_message_reactions(message_id,telegram_id,reaction,created_at)VALUES(?,?,?,?)`).bind(id,x.user.telegram_id,reaction,NOW()).run()}return J({success:true,reactions:await REACTS(e,id,x.user.telegram_id)})}
async function READ(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),cid=NUM(b.conversation_id),mid=NUM(b.message_id),m=await MEMBER(e,cid,x.user.telegram_id);if(!m)return J({success:false,error:"not_a_member"},403);if(!await ONE(e,`SELECT id FROM tw_messages WHERE id=? AND conversation_id=?`,mid,cid))return J({success:false,error:"message_not_found"},404);await e.DB.prepare(`UPDATE tw_conversation_members SET last_read_id=MAX(COALESCE(last_read_id,0),?) WHERE conversation_id=? AND telegram_id=?`).bind(mid,cid,x.user.telegram_id).run();await TOUCH(e,x.user.telegram_id);return J({success:true,last_read_id:mid})}
async function PINS(r,e){const x=RU(r,e);if(x.error)return x.error;const u=new URL(r.url),cid=NUM(u.searchParams.get("conversation_id"));if(!await MEMBER(e,cid,x.user.telegram_id))return J({success:false,error:"not_a_member"},403);const rows=await ALL(e,`SELECT p.*,m.content,m.sender_display_name,m.created_at FROM tw_message_pins p JOIN tw_messages m ON m.id=p.message_id WHERE p.conversation_id=? ORDER BY p.id DESC`,cid);return J({success:true,pins:rows})}
async function PIN(r,e,remove=false){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),id=NUM(b.message_id),m=await ONE(e,`SELECT conversation_id FROM tw_messages WHERE id=?`,id),cm=m&&await MEMBER(e,m.conversation_id,x.user.telegram_id);if(!m||!MANAGE(cm))return J({success:false,error:"permission_denied"},403);if(remove)await e.DB.prepare(`DELETE FROM tw_message_pins WHERE conversation_id=? AND message_id=?`).bind(m.conversation_id,id).run();else await e.DB.prepare(`INSERT OR IGNORE INTO tw_message_pins(conversation_id,message_id,pinned_by,created_at)VALUES(?,?,?,?)`).bind(m.conversation_id,id,x.user.telegram_id,NOW()).run();return J({success:true})}
async function FORWARD(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),source=NUM(b.message_id),target=NUM(b.conversation_id),m=await ONE(e,`SELECT*FROM tw_messages WHERE id=? AND deleted=0`,source);if(!m)return J({success:false,error:"message_not_found"},404);if(!await MEMBER(e,m.conversation_id,x.user.telegram_id)||!await MEMBER(e,target,x.user.telegram_id))return J({success:false,error:"access_denied"},403);const p=await ENSURE_PROFILE(e,x.user),t=NOW(),q=await e.DB.prepare(`INSERT INTO tw_messages(conversation_id,sender_telegram_id,sender_username,sender_display_name,content,message_type,forwarded_from_message_id,forwarded_from_conversation_id,metadata_json,created_at,updated_at)VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(target,x.user.telegram_id,p.username||"",p.display_name||"فرمانده",m.content,m.message_type,m.id,m.conversation_id,JSON.stringify({forwarded:true}),t,t).run();return J({success:true,message:await MSG(e,await ONE(e,`SELECT*FROM tw_messages WHERE id=?`,q.meta?.last_row_id),x.user.telegram_id)})}
async function SEARCH_MESSAGES(r,e){const x=RU(r,e);if(x.error)return x.error;const u=new URL(r.url),cid=NUM(u.searchParams.get("conversation_id")),q=CLEAN(u.searchParams.get("q"),MAX_SEARCH);if(!q)return J({success:true,messages:[]});if(!await MEMBER(e,cid,x.user.telegram_id))return J({success:false,error:"not_a_member"},403);const rows=await ALL(e,`SELECT*FROM tw_messages WHERE conversation_id=? AND deleted=0 AND content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 50`,cid,"%"+LIKE(q)+"%");return J({success:true,messages:await Promise.all(rows.map(z=>MSG(e,z,x.user.telegram_id)))})}
async function SEARCH_USERS(r,e){const x=RU(r,e);if(x.error)return x.error;const u=new URL(r.url),q=CLEAN(u.searchParams.get("q"),MAX_SEARCH);if(q.length<2)return J({success:true,users:[]});const rows=await ALL(e,`SELECT telegram_id FROM tw_user_profiles WHERE telegram_id<>? AND(username LIKE ? OR display_name LIKE ?) AND telegram_id NOT IN(SELECT blocked_telegram_id FROM tw_user_blocks WHERE blocker_telegram_id=?) LIMIT 30`,x.user.telegram_id,"%"+LIKE(q)+"%","%"+LIKE(q)+"%",x.user.telegram_id);const users=[];for(const z of rows){const p=await PUBLIC_PROFILE(e,z.telegram_id);if(p)users.push(p)}return J({success:true,users})}
async function BLOCK(r,e,remove=false){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),target=TXT(b.telegram_id);if(!target||target===x.user.telegram_id)return J({success:false,error:"invalid_target"},400);if(remove)await e.DB.prepare(`DELETE FROM tw_user_blocks WHERE blocker_telegram_id=? AND blocked_telegram_id=?`).bind(x.user.telegram_id,target).run();else await e.DB.prepare(`INSERT OR IGNORE INTO tw_user_blocks(blocker_telegram_id,blocked_telegram_id,created_at)VALUES(?,?,?)`).bind(x.user.telegram_id,target,NOW()).run();return J({success:true})}
async function REPORT(r,e){const x=RU(r,e);if(x.error)return x.error;if(!await LIMIT(e,`report:${x.user.telegram_id}`,20,3600))return J({success:false,error:"rate_limited"},429);const b=await BODY(r),id=NUM(b.message_id),m=await ONE(e,`SELECT conversation_id FROM tw_messages WHERE id=?`,id);if(!m||!await MEMBER(e,m.conversation_id,x.user.telegram_id))return J({success:false,error:"access_denied"},403);await e.DB.prepare(`INSERT INTO tw_message_reports(message_id,reporter_telegram_id,reason,created_at)VALUES(?,?,?,?)`).bind(id,x.user.telegram_id,CLEAN(b.reason,300),NOW()).run();return J({success:true})}
async function SETTINGS(r,e){const x=RU(r,e);if(x.error)return x.error;const b=await BODY(r),cid=NUM(b.conversation_id),m=await MEMBER(e,cid,x.user.telegram_id);if(!m)return J({success:false,error:"not_a_member"},403);if(b.muted_until!==undefined)await e.DB.prepare(`UPDATE tw_conversation_members SET muted_until=? WHERE conversation_id=? AND telegram_id=?`).bind(Math.max(NUM(b.muted_until),0),cid,x.user.telegram_id).run();if(MANAGE(m)){const c=await CONV(e,cid);const locked=b.locked===undefined?c.locked:BOOL(b.locked)?1:0,slow=b.slow_mode_seconds===undefined?c.slow_mode_seconds:Math.min(Math.max(NUM(b.slow_mode_seconds),0),86400);await e.DB.prepare(`UPDATE tw_conversations SET locked=?,slow_mode_seconds=?,updated_at=? WHERE id=?`).bind(locked,slow,NOW(),cid).run()}return J({success:true})}
async function EMOJI(r,e){const x=RU(r,e);if(x.error)return x.error;const p=await ENSURE_PROFILE(e,x.user),rows=await ALL(e,`SELECT p.code pack_code,p.name_fa,p.premium,a.code,a.label_fa,a.emoji,a.asset_url FROM tw_messenger_emoji_packs p JOIN tw_messenger_emoji_assets a ON a.pack_id=p.id WHERE p.active=1 AND a.active=1 ORDER BY p.id,a.sort_order`);return J({success:true,packs:rows.filter(z=>!Number(z.premium)||Number(p.premium))})}
async function ADMIN(r,e,action){
 const c=await getAuthContext(r,e),err=REQUIRE(c,"MANAGE_MESSENGER");if(err)return err;
 try{
  if(action==="stats"){return J({success:true,stats:{users:Number((await ONE(e,`SELECT COUNT(*)count FROM tw_user_profiles`))?.count||0),conversations:Number((await ONE(e,`SELECT COUNT(*)count FROM tw_conversations WHERE is_active=1`))?.count||0),messages:Number((await ONE(e,`SELECT COUNT(*)count FROM tw_messages`))?.count||0),reports:Number((await ONE(e,`SELECT COUNT(*)count FROM tw_message_reports WHERE status='OPEN'`))?.count||0)}})}
  if(action==="delete"){const b=await BODY(r),id=NUM(b.message_id);await e.DB.prepare(`UPDATE tw_messages SET deleted=1,deleted_at=?,content='',updated_at=? WHERE id=?`).bind(NOW(),NOW(),id).run();await ADMIN_LOG(e,c,"MESSENGER_DELETE_MESSAGE",String(id),"message deleted");return J({success:true})}
  if(action==="restriction"){const b=await BODY(r),tg=TXT(b.telegram_id),type=TXT(b.type),minutes=Math.min(Math.max(NUM(b.minutes,60),1),525600),until=NOW()+minutes*60000;if(!tg||!["ban","mute","unban","unmute"].includes(type))return J({success:false,error:"invalid_request"},400);const ban=type==="ban",mute=type==="mute";await e.DB.prepare(`INSERT INTO tw_messenger_user_restrictions(telegram_id,banned_until,muted_until,reason,created_by,updated_at)VALUES(?,?,?,?,?,?) ON CONFLICT(telegram_id)DO UPDATE SET banned_until=?,muted_until=?,reason=?,created_by=?,updated_at=?`).bind(tg,ban?until:0,mute?until:0,CLEAN(b.reason,300),String(c.telegram_id),NOW(),type==="unban"?0:ban?until:0,type==="unmute"?0:mute?until:0,CLEAN(b.reason,300),String(c.telegram_id),NOW()).run();await ADMIN_LOG(e,c,"MESSENGER_RESTRICTION",tg,type);return J({success:true})}
  if(action==="badge"){const b=await BODY(r),tg=TXT(b.telegram_id),code=CLEAN(b.badge_code,50),remove=BOOL(b.remove);if(remove)await e.DB.prepare(`UPDATE tw_user_badges SET active=0 WHERE telegram_id=? AND badge_code=?`).bind(tg,code).run();else await e.DB.prepare(`INSERT INTO tw_user_badges(telegram_id,badge_code,label_fa,granted_by,active,created_at)VALUES(?,?,?,?,1,?) ON CONFLICT(telegram_id,badge_code)DO UPDATE SET active=1,label_fa=?,granted_by=?`).bind(tg,code,CLEAN(b.label_fa,80),String(c.telegram_id),NOW(),CLEAN(b.label_fa,80),String(c.telegram_id)).run();await ADMIN_LOG(e,c,"MESSENGER_BADGE",tg,remove?"remove":"grant");return J({success:true})}
  if(action==="verify"){const b=await BODY(r),tg=TXT(b.telegram_id),verified=BOOL(b.verified);await e.DB.prepare(`UPDATE tw_user_profiles SET verified=?,updated_at=? WHERE telegram_id=?`).bind(verified?1:0,NOW(),tg).run();await ADMIN_LOG(e,c,"MESSENGER_VERIFY",tg,String(verified));return J({success:true})}
  if(action==="premium"){const b=await BODY(r),tg=TXT(b.telegram_id),premium=BOOL(b.premium),until=NUM(b.premium_until,0);await e.DB.prepare(`UPDATE tw_user_profiles SET premium=?,premium_until=?,updated_at=? WHERE telegram_id=?`).bind(premium?1:0,until,NOW(),tg).run();await ADMIN_LOG(e,c,"MESSENGER_PREMIUM",tg,String(premium));return J({success:true})}
  if(action==="reports"){const rows=await ALL(e,`SELECT*FROM tw_message_reports ORDER BY CASE status WHEN'OPEN'THEN 0 ELSE 1 END,created_at DESC LIMIT 100`);return J({success:true,reports:rows})}
  if(action==="review"){const b=await BODY(r),id=NUM(b.report_id),status=TXT(b.status,"REVIEWED");await e.DB.prepare(`UPDATE tw_message_reports SET status=?,reviewed_by=?,reviewed_at=? WHERE id=?`).bind(status,String(c.telegram_id),NOW(),id).run();return J({success:true})}
  if(action==="broadcast"){const b=await BODY(r),cid=NUM(b.conversation_id),content=CLEAN(b.content,MAX_MSG);if(!cid||!content)return J({success:false,error:"invalid_request"},400);if(!await CONV(e,cid))return J({success:false,error:"conversation_not_found"},404);const t=NOW(),q=await e.DB.prepare(`INSERT INTO tw_messages(conversation_id,sender_telegram_id,sender_username,sender_display_name,content,message_type,metadata_json,created_at,updated_at)VALUES(?,?,?,?,?,'system',?,?,?)`).bind(cid,"DELTA_SYSTEM","SYSTEM","DELTA SYSTEM",content,JSON.stringify({admin_broadcast:true}),t,t).run();return J({success:true,message_id:Number(q.meta?.last_row_id||0)})}
  return J({success:false,error:"admin_action_not_found"},404);
 }catch(err){console.log("MESSENGER_ADMIN:",String(err));return J({success:false,error:"admin_action_failed"},500)}
}
async function ROUTE(r,e){
 await INIT(e);
 if(r.method==="OPTIONS")return J({success:true});
 const p=new URL(r.url).pathname,m=r.method;
 if(p==="/api/messenger/profile"&&m==="GET")return PROFILE_GET(r,e);
 if(p==="/api/messenger/profile"&&m==="POST")return PROFILE_UPDATE(r,e);
 if(p==="/api/messenger/profile/status"&&m==="POST")return PROFILE_STATUS(r,e);
 if((p==="/api/messenger/chats"||p==="/api/messenger/conversations")&&m==="GET")return CHATS(r,e);
 if(p==="/api/messenger/conversations/create"&&m==="POST")return CREATE(r,e);
 if(p==="/api/messenger/conversations/join"&&m==="POST")return JOIN(r,e);
 if(p==="/api/messenger/conversations/leave"&&m==="POST")return LEAVE(r,e);
 if(p==="/api/messenger/conversations/member/add"&&m==="POST")return ADD_MEMBER(r,e);
 if(p==="/api/messenger/conversations/member/remove"&&m==="POST")return REMOVE_MEMBER(r,e);
 if(p==="/api/messenger/messages"&&m==="GET")return MESSAGES(r,e);
 if(p==="/api/messenger/messages/send"&&m==="POST")return SEND(r,e);
 if(p==="/api/messenger/messages/edit"&&m==="POST")return EDIT(r,e);
 if(p==="/api/messenger/messages/delete"&&m==="POST")return DELETE(r,e);
 if(p==="/api/messenger/messages/forward"&&m==="POST")return FORWARD(r,e);
 if(p==="/api/messenger/messages/react"&&m==="POST")return REACTION(r,e,false);
 if(p==="/api/messenger/messages/react/remove"&&m==="POST")return REACTION(r,e,true);
 if(p==="/api/messenger/messages/read"&&m==="POST")return READ(r,e);
 if(p==="/api/messenger/messages/pin"&&m==="POST")return PIN(r,e,false);
 if(p==="/api/messenger/messages/unpin"&&m==="POST")return PIN(r,e,true);
 if(p==="/api/messenger/messages/pins"&&m==="GET")return PINS(r,e);
 if(p==="/api/messenger/messages/search"&&m==="GET")return SEARCH_MESSAGES(r,e);
 if(p==="/api/messenger/users/search"&&m==="GET")return SEARCH_USERS(r,e);
 if(p==="/api/messenger/users/block"&&m==="POST")return BLOCK(r,e,false);
 if(p==="/api/messenger/users/unblock"&&m==="POST")return BLOCK(r,e,true);
 if(p==="/api/messenger/messages/report"&&m==="POST")return REPORT(r,e);
 if(p==="/api/messenger/settings"&&m==="POST")return SETTINGS(r,e);
 if(p==="/api/messenger/emoji-packs"&&m==="GET")return EMOJI(r,e);
 if(p==="/api/messenger/admin/stats")return ADMIN(r,e,"stats");
 if(p==="/api/messenger/admin/delete"&&m==="POST")return ADMIN(r,e,"delete");
 if(p==="/api/messenger/admin/restriction"&&m==="POST")return ADMIN(r,e,"restriction");
 if(p==="/api/messenger/admin/badge"&&m==="POST")return ADMIN(r,e,"badge");
 if(p==="/api/messenger/admin/verify"&&m==="POST")return ADMIN(r,e,"verify");
 if(p==="/api/messenger/admin/premium"&&m==="POST")return ADMIN(r,e,"premium");
 if(p==="/api/messenger/admin/reports"&&m==="GET")return ADMIN(r,e,"reports");
 if(p==="/api/messenger/admin/review"&&m==="POST")return ADMIN(r,e,"review");
 if(p==="/api/messenger/admin/broadcast"&&m==="POST")return ADMIN(r,e,"broadcast");
 return J({success:false,error:"messenger_route_not_found"},404);
}
export async function handleMessenger(request,env){
try{return await ROUTE(request,env)}catch(err){console.log("MESSENGER:",String(err));const code=String(err?.message||"");return J({success:false,error:code==="payload_too_large"?"payload_too_large":code==="invalid_json"?"invalid_json":"messenger_server_error"},code==="payload_too_large"?413:400)}
                                                                                                                                                                                                                                                                                                       }
