import{newsFromEvent}from"./news.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-headers":"Content-Type,Authorization","access-control-allow-methods":"GET,POST,OPTIONS"}});
const T=v=>v===undefined||v===null?"":String(v).trim();
const N=(v,f=0)=>{const n=Number(v);return Number.isFinite(n)?n:f};
const NOW=()=>Date.now();
const BEARER=r=>{const h=T(r.headers.get("authorization"));return/^Bearer\s+/i.test(h)?h.replace(/^Bearer\s+/i,"").trim():""};
const ALL=async(e,s,...a)=>(await e.DB.prepare(s).bind(...a).all())?.results||[];
const ONE=async(e,s,...a)=>await e.DB.prepare(s).bind(...a).first();
const BODY=async r=>{const t=await r.text();if(!t)return{};try{return JSON.parse(t)}catch{throw Error("invalid_json")}};
const BOOL=v=>v===true||v===1||v==="1"||v==="true";

async function USER(r,e){
 const token=BEARER(r);
 if(!token||!e.AUTH_KV)return null;
 try{
  const raw=await e.AUTH_KV.get(`session:${token}`);
  if(!raw)return null;
  const s=JSON.parse(raw);
  const pid=N(s.player_id);
  const tg=T(s.telegram_id);
  if(!pid||!tg)return null;
  const p=await ONE(e,`SELECT * FROM players WHERE id=? AND telegram_id=? LIMIT 1`,pid,tg);
  if(!p)return null;
  if(s.expires_at&&N(s.expires_at)<NOW())return null;
  return{token,session:s,player:p,player_id:pid,telegram_id:tg};
 }catch{return null}
}

async function INIT(e){
 if(!e.DB)throw Error("database_not_configured");
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_members(id INTEGER PRIMARY KEY AUTOINCREMENT,country_id INTEGER NOT NULL UNIQUE,telegram_id TEXT DEFAULT '',role TEXT DEFAULT 'MEMBER',status TEXT DEFAULT 'ACTIVE',joined_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,type TEXT DEFAULT 'REGULAR',status TEXT DEFAULT 'OPEN',started_at INTEGER NOT NULL,ends_at INTEGER DEFAULT 0,created_at INTEGER NOT NULL)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_resolutions(id INTEGER PRIMARY KEY AUTOINCREMENT,session_id INTEGER DEFAULT 0,title TEXT NOT NULL,description TEXT DEFAULT '',type TEXT DEFAULT 'GENERAL',status TEXT DEFAULT 'VOTING',proposer_country_id INTEGER NOT NULL,target_country_id INTEGER DEFAULT 0,effect_json TEXT DEFAULT '{}',votes_for INTEGER DEFAULT 0,votes_against INTEGER DEFAULT 0,votes_abstain INTEGER DEFAULT 0,vetoed INTEGER DEFAULT 0,created_at INTEGER NOT NULL,voting_ends_at INTEGER DEFAULT 0,resolved_at INTEGER DEFAULT 0)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_votes(id INTEGER PRIMARY KEY AUTOINCREMENT,resolution_id INTEGER NOT NULL,country_id INTEGER NOT NULL,vote TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(resolution_id,country_id))`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_security_council(id INTEGER PRIMARY KEY AUTOINCREMENT,country_id INTEGER NOT NULL UNIQUE,seat_type TEXT DEFAULT 'ELECTED',veto_power INTEGER DEFAULT 0,started_at INTEGER NOT NULL,ends_at INTEGER DEFAULT 0)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_sanctions(id INTEGER PRIMARY KEY AUTOINCREMENT,target_country_id INTEGER NOT NULL,sanction_type TEXT NOT NULL,severity INTEGER DEFAULT 1,status TEXT DEFAULT 'ACTIVE',reason TEXT DEFAULT '',resolution_id INTEGER DEFAULT 0,started_at INTEGER NOT NULL,ends_at INTEGER DEFAULT 0)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_crisis(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,description TEXT DEFAULT '',type TEXT DEFAULT 'GLOBAL',target_country_id INTEGER DEFAULT 0,status TEXT DEFAULT 'OPEN',severity INTEGER DEFAULT 1,created_at INTEGER NOT NULL,ends_at INTEGER DEFAULT 0)`).run();
 await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_un_crisis_responses(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER NOT NULL,country_id INTEGER NOT NULL,response TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(crisis_id,country_id))`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_members_country ON tw_un_members(country_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_resolution_status ON tw_un_resolutions(status,voting_ends_at)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_votes_resolution ON tw_un_votes(resolution_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_sanctions_country ON tw_un_sanctions(target_country_id,status)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_crisis_status ON tw_un_crisis(status,ends_at)`).run();
 const t=NOW();
 const countries=await ALL(e,`SELECT id FROM countries ORDER BY id`);
 for(const c of countries){
  await e.DB.prepare(`INSERT OR IGNORE INTO tw_un_members(country_id,role,status,joined_at,updated_at)VALUES(?,'MEMBER','ACTIVE',?,?)`).bind(N(c.id),t,t).run();
 }
 await SEED_COUNCIL(e);
}

async function SEED_COUNCIL(e){
 const count=await ONE(e,`SELECT COUNT(*) count FROM tw_un_security_council`);
 if(N(count?.count)>0)return;
 const t=NOW();
 const permanent=[3,2,4,10,11];
 const elected=[1,5,6,7,9];
 for(const id of permanent){
  if(await MEMBER(e,id))await e.DB.prepare(`INSERT OR IGNORE INTO tw_un_security_council(country_id,seat_type,veto_power,started_at,ends_at)VALUES(?,'PERMANENT',1,?,0)`).bind(id,t).run();
 }
 for(const id of elected){
  if(await MEMBER(e,id))await e.DB.prepare(`INSERT OR IGNORE INTO tw_un_security_council(country_id,seat_type,veto_power,started_at,ends_at)VALUES(?,'ELECTED',0,?,?)`).bind(id,t,t+2592000000).run();
 }
}

async function MEMBER(e,countryId){
 return await ONE(e,`SELECT * FROM tw_un_members WHERE country_id=? AND status='ACTIVE' LIMIT 1`,countryId);
}

async function COUNTRY_OF_USER(e,u){
 const countryId=N(u?.player?.country_id);
 if(!countryId)return 0;
 return await MEMBER(e,countryId)?countryId:0;
}

async function NEWS(e,event){
 try{
  return await newsFromEvent(e,event);
 }catch(error){
  console.log("UN_NEWS_ERROR:",String(error));
  return{success:false,error:String(error)};
 }
}

async function CLOSE_EXPIRED(e){
 const t=NOW();
 const resolutions=await ALL(e,`SELECT id FROM tw_un_resolutions WHERE status='VOTING' AND voting_ends_at>0 AND voting_ends_at<=? LIMIT 100`,t);
 for(const r of resolutions)await RESOLVE_INTERNAL(e,N(r.id));
 await e.DB.prepare(`UPDATE tw_un_crisis SET status='CLOSED' WHERE status='OPEN' AND ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
 await e.DB.prepare(`UPDATE tw_un_sanctions SET status='EXPIRED' WHERE status='ACTIVE' AND ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
 await e.DB.prepare(`DELETE FROM tw_un_security_council WHERE seat_type='ELECTED' AND ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
}

async function HOME(r,e){
 const members=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_members WHERE status='ACTIVE'`))?.count);
 const voting=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_resolutions WHERE status='VOTING'`))?.count);
 const passed=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_resolutions WHERE status='PASSED'`))?.count);
 const crises=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_crisis WHERE status='OPEN'`))?.count);
 const sanctions=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_sanctions WHERE status='ACTIVE'`))?.count);
 const council=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_security_council s LEFT JOIN countries c ON c.id=s.country_id ORDER BY CASE WHEN s.seat_type='PERMANENT' THEN 0 ELSE 1 END,s.id`);
 const latest=await ALL(e,`SELECT r.*,c.name proposer_name,t.name target_name FROM tw_un_resolutions r LEFT JOIN countries c ON c.id=r.proposer_country_id LEFT JOIN countries t ON t.id=r.target_country_id ORDER BY r.id DESC LIMIT 10`);
 return J({success:true,organization:{name:"شورای جهانی DELTA",members,voting_resolutions:voting,passed_resolutions:passed,open_crises:crises,active_sanctions:sanctions},security_council:council,resolutions:latest});
}

async function MEMBERS(r,e){
 const rows=await ALL(e,`SELECT m.country_id,m.role,m.status,m.joined_at,m.updated_at,c.name,c.code,c.flag,c.population,c.treasury FROM tw_un_members m LEFT JOIN countries c ON c.id=m.country_id WHERE m.status='ACTIVE' ORDER BY c.name`);
 return J({success:true,members:rows});
}

async function SESSION_CREATE(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=T(b.title)||"جلسه شورای جهانی";
 const type=(T(b.type)||"REGULAR").toUpperCase();
 if(!["REGULAR","EMERGENCY"].includes(type))return J({success:false,error:"invalid_session_type"},400);
 const duration=Math.max(300000,Math.min(604800000,N(b.duration_ms,3600000)));
 const t=NOW(),end=t+duration;
 const q=await e.DB.prepare(`INSERT INTO tw_un_sessions(title,type,status,started_at,ends_at,created_at)VALUES(?,?, 'OPEN',?,?,?)`).bind(title,type,t,end,t).run();
 const id=N(q.meta?.last_row_id);
 await NEWS(e,{event_type:"UN_SESSION_STARTED",country_id:country,message:`شورای جهانی یک جلسه ${type==="EMERGENCY"?"اضطراری":"عادی"} با عنوان «${title}» تشکیل داد.`,importance:type==="EMERGENCY"?5:3});
 return J({success:true,session_id:id,title,type,status:"OPEN",started_at:t,ends_at:end});
}

async function SESSIONS(r,e){
 const rows=await ALL(e,`SELECT * FROM tw_un_sessions ORDER BY id DESC LIMIT 50`);
 return J({success:true,sessions:rows});
}

async function RESOLUTIONS(r,e){
 const rows=await ALL(e,`SELECT r.*,c.name proposer_name,c.code proposer_code,c.flag proposer_flag,t.name target_name,t.code target_code,t.flag target_flag FROM tw_un_resolutions r LEFT JOIN countries c ON c.id=r.proposer_country_id LEFT JOIN countries t ON t.id=r.target_country_id ORDER BY r.id DESC LIMIT 100`);
 return J({success:true,resolutions:rows});
}

async function RESOLUTION_GET(r,e,id){
 const row=await ONE(e,`SELECT r.*,c.name proposer_name,c.code proposer_code,c.flag proposer_flag,t.name target_name,t.code target_code,t.flag target_flag FROM tw_un_resolutions r LEFT JOIN countries c ON c.id=r.proposer_country_id LEFT JOIN countries t ON t.id=r.target_country_id WHERE r.id=? LIMIT 1`,id);
 if(!row)return J({success:false,error:"resolution_not_found"},404);
 const votes=await ALL(e,`SELECT v.id,v.resolution_id,v.country_id,v.vote,v.created_at,c.name,c.code,c.flag FROM tw_un_votes v LEFT JOIN countries c ON c.id=v.country_id WHERE v.resolution_id=? ORDER BY v.id`,id);
 return J({success:true,resolution:row,votes});
}

async function CREATE_RESOLUTION(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=T(b.title);
 const description=T(b.description);
 const type=(T(b.type)||"GENERAL").toUpperCase();
 const target=N(b.target_country_id);
 const sessionId=N(b.session_id);
 const duration=Math.max(60000,Math.min(172800000,N(b.voting_duration_ms,3600000)));
 const severity=Math.max(1,Math.min(5,N(b.severity,1)));
 if(!title)return J({success:false,error:"title_required"},400);
 if(title.length>160)return J({success:false,error:"title_too_long"},400);
 if(description.length>3000)return J({success:false,error:"description_too_long"},400);
 if(!["GENERAL","CEASEFIRE","SANCTION","AID","DIPLOMACY","EMERGENCY"].includes(type))return J({success:false,error:"invalid_resolution_type"},400);
 if(target&&!await MEMBER(e,target))return J({success:false,error:"target_country_not_member"},400);
 if(type==="SANCTION"&&!target)return J({success:false,error:"target_country_required"},400);
 if(sessionId){
  const session=await ONE(e,`SELECT id FROM tw_un_sessions WHERE id=? AND status='OPEN' LIMIT 1`,sessionId);
  if(!session)return J({success:false,error:"session_not_found"},400);
 }
 const effect={type};
 if(type==="CEASEFIRE")effect.diplomacy="ceasefire";
 if(type==="SANCTION"){effect.sanction=true;effect.severity=severity}
 if(type==="AID")effect.aid=true;
 if(type==="DIPLOMACY")effect.diplomacy=T(b.diplomacy_state)||"FRIENDLY";
 if(type==="EMERGENCY")effect.emergency=true;
 const t=NOW(),end=t+duration;
 const q=await e.DB.prepare(`INSERT INTO tw_un_resolutions(session_id,title,description,type,status,proposer_country_id,target_country_id,effect_json,created_at,voting_ends_at)VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(sessionId,title,description,type,"VOTING",country,target,JSON.stringify(effect),t,end).run();
 const id=N(q.meta?.last_row_id);
 await NEWS(e,{event_type:"UN_RESOLUTION_PROPOSED",country_id:country,message:`کشور ${country} یک قطعنامه با عنوان «${title}» در شورای جهانی پیشنهاد کرد. نوع قطعنامه: ${type}.`,importance:type==="EMERGENCY"?5:3});
 return J({success:true,resolution_id:id,status:"VOTING",voting_ends_at:end});
}

async function VOTE(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return J({success:false,error:"resolution_not_found"},404);
 if(res.status!=="VOTING")return J({success:false,error:"voting_closed"},400);
 if(N(res.voting_ends_at)>0&&N(res.voting_ends_at)<=NOW()){
  await RESOLVE_INTERNAL(e,id);
  return J({success:false,error:"voting_expired"},400);
 }
 const b=await BODY(r);
 const vote=T(b.vote).toUpperCase();
 if(!["FOR","AGAINST","ABSTAIN"].includes(vote))return J({success:false,error:"invalid_vote"},400);
 const old=await ONE(e,`SELECT id FROM tw_un_votes WHERE resolution_id=? AND country_id=? LIMIT 1`,id,country);
 if(old)return J({success:false,error:"already_voted"},409);
 await e.DB.prepare(`INSERT INTO tw_un_votes(resolution_id,country_id,vote,created_at)VALUES(?,?,?,?)`).bind(id,country,vote,NOW()).run();
 await UPDATE_COUNTS(e,id);
 return J({success:true,resolution_id:id,country_id:country,vote});
}

async function UPDATE_COUNTS(e,id){
 const c=await ONE(e,`SELECT SUM(CASE WHEN vote='FOR' THEN 1 ELSE 0 END) votes_for,SUM(CASE WHEN vote='AGAINST' THEN 1 ELSE 0 END) votes_against,SUM(CASE WHEN vote='ABSTAIN' THEN 1 ELSE 0 END) votes_abstain FROM tw_un_votes WHERE resolution_id=?`,id);
 await e.DB.prepare(`UPDATE tw_un_resolutions SET votes_for=?,votes_against=?,votes_abstain=? WHERE id=?`).bind(N(c?.votes_for),N(c?.votes_against),N(c?.votes_abstain),id).run();
 return c;
}

async function VETO(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const seat=await ONE(e,`SELECT * FROM tw_un_security_council WHERE country_id=? AND veto_power=1 AND (ends_at=0 OR ends_at>?) LIMIT 1`,country,NOW());
 if(!seat)return J({success:false,error:"veto_not_available"},403);
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return J({success:false,error:"resolution_not_found"},404);
 if(res.status!=="VOTING")return J({success:false,error:"voting_closed"},400);
 await e.DB.prepare(`UPDATE tw_un_resolutions SET status='REJECTED',vetoed=1,resolved_at=? WHERE id=?`).bind(NOW(),id).run();
 await NEWS(e,{event_type:"UN_RESOLUTION_VETOED",country_id:country,message:`قطعنامه «${res.title}» در شورای جهانی توسط یک کشور دارای حق وتو رد شد.`,importance:5});
 return J({success:true,resolution_id:id,status:"REJECTED",vetoed:true});
}

async function RESOLVE_INTERNAL(e,id){
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return null;
 if(res.status!=="VOTING")return res.status;
 if(N(res.voting_ends_at)>NOW())return "VOTING";
 await UPDATE_COUNTS(e,id);
 const fresh=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 const total=N(fresh?.votes_for)+N(fresh?.votes_against)+N(fresh?.votes_abstain);
 const members=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_members WHERE status='ACTIVE'`))?.count);
 const quorum=Math.max(1,Math.ceil(members*0.5));
 const participated=N(fresh?.votes_for)+N(fresh?.votes_against)+N(fresh?.votes_abstain);
 const passed=participated>=quorum&&N(fresh?.votes_for)>N(fresh?.votes_against)&&N(fresh?.vetoed)===0;
 const status=passed?"PASSED":"REJECTED";
 await e.DB.prepare(`UPDATE tw_un_resolutions SET status=?,resolved_at=? WHERE id=?`).bind(status,NOW(),id).run();
 if(passed)await APPLY(e,fresh);
 await NEWS(e,{event_type:passed?"UN_RESOLUTION_PASSED":"UN_RESOLUTION_REJECTED",country_id:N(fresh?.target_country_id)||N(fresh?.proposer_country_id)||null,message:`نتیجه رأی‌گیری قطعنامه «${fresh.title}»: ${passed?"تصویب شد":"رد شد"}. موافق: ${N(fresh.votes_for)}، مخالف: ${N(fresh.votes_against)}، ممتنع: ${N(fresh.votes_abstain)}، مجموع آرا: ${total}، حد نصاب: ${quorum}.`,importance:5});
 return status;
}

async function RESOLVE(r,e,id){
 const result=await RESOLVE_INTERNAL(e,id);
 if(result===null)return J({success:false,error:"resolution_not_found"},404);
 if(result==="VOTING")return J({success:false,error:"voting_still_open"},400);
 const row=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 return J({success:true,resolution_id:id,status:result,votes:{for:N(row?.votes_for),against:N(row?.votes_against),abstain:N(row?.votes_abstain)}});
}

async function APPLY(e,res){
 let effect={};
 try{effect=JSON.parse(res.effect_json||"{}")}catch{}
 if(effect.sanction&&N(res.target_country_id)){
  const severity=Math.max(1,Math.min(5,N(effect.severity,1)));
  await e.DB.prepare(`INSERT INTO tw_un_sanctions(target_country_id,sanction_type,severity,status,reason,resolution_id,started_at,ends_at)VALUES(?,?,?,?,?,?,?,0)`).bind(N(res.target_country_id),"ECONOMIC",severity,"ACTIVE",res.title,N(res.id),NOW()).run();
  await NEWS(e,{event_type:"UN_SANCTION_APPLIED",country_id:N(res.target_country_id),message:`شورای جهانی بر اساس قطعنامه «${res.title}» یک تحریم اقتصادی داخل بازی علیه کشور هدف اعمال کرد. شدت تحریم: ${severity} از 5.`,importance:4});
 }
 if(effect.aid&&N(res.target_country_id)){
  const amount=Math.max(0,N(effect.amount,10000));
  try{
   await e.DB.prepare(`UPDATE player_wallets SET money=money+? WHERE player_id IN(SELECT id FROM players WHERE country_id=?)`).bind(amount,N(res.target_country_id)).run();
  }catch{}
  await NEWS(e,{event_type:"UN_AID_APPROVED",country_id:N(res.target_country_id),message:`شورای جهانی یک بسته کمک اضطراری به ارزش ${amount} DELTA برای کشور هدف تصویب کرد.`,importance:4});
 }
 if(effect.diplomacy==="ceasefire"){
  await NEWS(e,{event_type:"UN_CEASEFIRE_APPROVED",country_id:N(res.target_country_id)||N(res.proposer_country_id),message:`شورای جهانی قطعنامه آتش‌بس «${res.title}» را تصویب کرد.`,importance:5});
 }
 if(effect.diplomacy&&effect.diplomacy!=="ceasefire"){
  await NEWS(e,{event_type:"UN_DIPLOMATIC_RESOLUTION",country_id:N(res.target_country_id)||N(res.proposer_country_id),message:`شورای جهانی یک تصمیم دیپلماتیک با وضعیت ${effect.diplomacy} را در قطعنامه «${res.title}» تصویب کرد.`,importance:4});
 }
}

async function SANCTIONS(r,e){
 const rows=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_sanctions s LEFT JOIN countries c ON c.id=s.target_country_id WHERE s.status='ACTIVE' ORDER BY s.severity DESC,s.id DESC`);
 return J({success:true,sanctions:rows});
}

async function CRISES(r,e){
 const rows=await ALL(e,`SELECT x.*,c.name target_name,c.code target_code,c.flag target_flag FROM tw_un_crisis x LEFT JOIN countries c ON c.id=x.target_country_id WHERE x.status='OPEN' ORDER BY x.severity DESC,x.id DESC`);
 return J({success:true,crises:rows});
}

async function CRISIS_GET(r,e,id){
 const crisis=await ONE(e,`SELECT x.*,c.name target_name,c.code target_code,c.flag target_flag FROM tw_un_crisis x LEFT JOIN countries c ON c.id=x.target_country_id WHERE x.id=? LIMIT 1`,id);
 if(!crisis)return J({success:false,error:"crisis_not_found"},404);
 const responses=await ALL(e,`SELECT r.*,c.name,c.code,c.flag FROM tw_un_crisis_responses r LEFT JOIN countries c ON c.id=r.country_id WHERE r.crisis_id=? ORDER BY r.id`,id);
 return J({success:true,crisis,responses});
}

async function CREATE_CRISIS(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=T(b.title);
 if(!title)return J({success:false,error:"title_required"},400);
 if(title.length>160)return J({success:false,error:"title_too_long"},400);
 const description=T(b.description);
 const type=(T(b.type)||"GLOBAL").toUpperCase();
 const target=N(b.target_country_id);
 const severity=Math.max(1,Math.min(5,N(b.severity,1)));
 const duration=Math.max(60000,Math.min(604800000,N(b.duration_ms,86400000)));
 if(target&&!await MEMBER(e,target))return J({success:false,error:"target_country_not_member"},400);
 const t=NOW();
 const q=await e.DB.prepare(`INSERT INTO tw_un_crisis(title,description,type,target_country_id,status,severity,created_at,ends_at)VALUES(?,?,?,?,?,?,?,?)`).bind(title,description,type,target,"OPEN",severity,t,t+duration).run();
 const id=N(q.meta?.last_row_id);
 await NEWS(e,{event_type:"UN_GLOBAL_CRISIS",country_id:target||country,message:`یک بحران جدید در شورای جهانی اعلام شد: «${title}». نوع بحران: ${type}. شدت: ${severity} از 5.`,importance:5});
 return J({success:true,crisis_id:id,status:"OPEN",ends_at:t+duration});
}

async function CRISIS_RESPOND(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const crisis=await ONE(e,`SELECT * FROM tw_un_crisis WHERE id=? LIMIT 1`,id);
 if(!crisis)return J({success:false,error:"crisis_not_found"},404);
 if(crisis.status!=="OPEN")return J({success:false,error:"crisis_closed"},400);
 const b=await BODY(r);
 const response=T(b.response).toUpperCase();
 if(!["SUPPORT","NEUTRAL","OPPOSE"].includes(response))return J({success:false,error:"invalid_response"},400);
 await e.DB.prepare(`INSERT OR REPLACE INTO tw_un_crisis_responses(crisis_id,country_id,response,created_at)VALUES(?,?,?,?)`).bind(id,country,response,NOW()).run();
 return J({success:true,crisis_id:id,country_id:country,response});
}

async function COUNCIL(r,e){
 const rows=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_security_council s LEFT JOIN countries c ON c.id=s.country_id ORDER BY CASE WHEN s.seat_type='PERMANENT' THEN 0 ELSE 1 END,s.id`);
 return J({success:true,council:rows});
}

async function ADD_SEAT(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const target=N(b.country_id,country);
 if(!target||!await MEMBER(e,target))return J({success:false,error:"invalid_country"},400);
 const type=(T(b.seat_type)||"ELECTED").toUpperCase();
 if(!["PERMANENT","ELECTED"].includes(type))return J({success:false,error:"invalid_seat_type"},400);
 const veto=BOOL(b.veto_power)?1:0;
 if(type==="PERMANENT"&&!veto)return J({success:false,error:"permanent_seat_requires_veto"},400);
 const duration=type==="PERMANENT"?0:Math.max(86400000,Math.min(7776000000,N(b.duration_ms,2592000000)));
 const t=NOW();
 await e.DB.prepare(`INSERT OR REPLACE INTO tw_un_security_council(country_id,seat_type,veto_power,started_at,ends_at)VALUES(?,?,?,?,?)`).bind(target,type,veto,t,duration?t+duration:0).run();
 return J({success:true,country_id:target,seat_type:type,veto_power:veto,ends_at:duration?t+duration:0});
}

async function RESIGN_SEAT(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const seat=await ONE(e,`SELECT * FROM tw_un_security_council WHERE country_id=? LIMIT 1`,country);
 if(!seat)return J({success:false,error:"seat_not_found"},404);
 if(seat.seat_type==="PERMANENT")return J({success:false,error:"permanent_seat_cannot_resign"},400);
 await e.DB.prepare(`DELETE FROM tw_un_security_council WHERE country_id=?`).bind(country).run();
 return J({success:true,country_id:country});
}

async function MY_VOTES(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const rows=await ALL(e,`SELECT v.*,r.title,r.status,r.type FROM tw_un_votes v LEFT JOIN tw_un_resolutions r ON r.id=v.resolution_id WHERE v.country_id=? ORDER BY v.id DESC LIMIT 100`,country);
 return J({success:true,votes:rows});
}

async function MY_STATUS(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await COUNTRY_OF_USER(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const c=await ONE(e,`SELECT id,name,code,flag FROM countries WHERE id=? LIMIT 1`,country);
 const member=await ONE(e,`SELECT * FROM tw_un_members WHERE country_id=? LIMIT 1`,country);
 const seat=await ONE(e,`SELECT * FROM tw_un_security_council WHERE country_id=? LIMIT 1`,country);
 const votes=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_votes WHERE country_id=?`,country))?.count);
 const proposed=N((await ONE(e,`SELECT COUNT(*) count FROM tw_un_resolutions WHERE proposer_country_id=?`,country))?.count);
 return J({success:true,country:c,member,security_council:seat,votes_cast:votes,resolutions_proposed:proposed});
}

export async function un(request,env){
 try{
  if(request.method==="OPTIONS")return J({success:true});
  await INIT(env);
  await CLOSE_EXPIRED(env);
  const url=new URL(request.url);
  const p=url.pathname.replace(/\/+$/,"");
  const method=request.method.toUpperCase();
  if(p==="/api/un"&&method==="GET")return HOME(request,env);
  if(p==="/api/un/members"&&method==="GET")return MEMBERS(request,env);
  if(p==="/api/un/sessions"&&method==="GET")return SESSIONS(request,env);
  if(p==="/api/un/sessions/create"&&method==="POST")return SESSION_CREATE(request,env);
  if(p==="/api/un/resolutions"&&method==="GET")return RESOLUTIONS(request,env);
  if(p==="/api/un/resolutions/create"&&method==="POST")return CREATE_RESOLUTION(request,env);
  if(p==="/api/un/security-council"&&method==="GET")return COUNCIL(request,env);
  if(p==="/api/un/security-council/seat"&&method==="POST")return ADD_SEAT(request,env);
  if(p==="/api/un/security-council/resign"&&method==="POST")return RESIGN_SEAT(request,env);
  if(p==="/api/un/sanctions"&&method==="GET")return SANCTIONS(request,env);
  if(p==="/api/un/crises"&&method==="GET")return CRISES(request,env);
  if(p==="/api/un/crises/create"&&method==="POST")return CREATE_CRISIS(request,env);
  if(p==="/api/un/my-votes"&&method==="GET")return MY_VOTES(request,env);
  if(p==="/api/un/my-status"&&method==="GET")return MY_STATUS(request,env);
  const r1=p.match(/^\/api\/un\/resolutions\/(\d+)$/);
  if(r1&&method==="GET")return RESOLUTION_GET(request,env,N(r1[1]));
  const r2=p.match(/^\/api\/un\/resolutions\/(\d+)\/vote$/);
  if(r2&&method==="POST")return VOTE(request,env,N(r2[1]));
  const r3=p.match(/^\/api\/un\/resolutions\/(\d+)\/veto$/);
  if(r3&&method==="POST")return VETO(request,env,N(r3[1]));
  const r4=p.match(/^\/api\/un\/resolutions\/(\d+)\/resolve$/);
  if(r4&&method==="POST")return RESOLVE(request,env,N(r4[1]));
  const r5=p.match(/^\/api\/un\/crises\/(\d+)$/);
  if(r5&&method==="GET")return CRISIS_GET(request,env,N(r5[1]));
  const r6=p.match(/^\/api\/un\/crises\/(\d+)\/respond$/);
  if(r6&&method==="POST")return CRISIS_RESPOND(request,env,N(r6[1]));
  return J({success:false,error:"un_route_not_found"},404);
 }catch(error){
  console.log("UN_ERROR:",String(error));
  return J({success:false,error:"un_server_error",message:String(error)},500);
 }
}

export default un;
