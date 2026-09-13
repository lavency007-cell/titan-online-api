const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const TXT=(v,f="")=>v===undefined||v===null?f:String(v).trim();
const NUM=(v,f=0)=>{const n=Number(v);return Number.isFinite(n)?n:f};
const BOOL=v=>v===true||v===1||v==="1"||v==="true";
const NOW=()=>Date.now();
const BEARER=r=>{const h=TXT(r.headers.get("authorization"));return/^Bearer\s+/i.test(h)?h.replace(/^Bearer\s+/i,"").trim():""};
const ALL=async(e,s,...a)=>(await e.DB.prepare(s).bind(...a).all())?.results||[];
const ONE=async(e,s,...a)=>await e.DB.prepare(s).bind(...a).first();
const BODY=async r=>{const t=await r.text();if(!t)return{};try{return JSON.parse(t)}catch{throw Error("invalid_json")}};
async function USER(r,e){
 const t=BEARER(r);
 if(!t||!e.AUTH_KV)return null;
 try{
  const raw=await e.AUTH_KV.get(`session:${t}`);
  if(!raw)return null;
  const s=JSON.parse(raw);
  const pid=NUM(s.player_id);
  const tg=TXT(s.telegram_id);
  if(!pid||!tg)return null;
  const p=await ONE(e,`SELECT * FROM players WHERE id=? AND telegram_id=? LIMIT 1`,pid,tg);
  if(!p)return null;
  if(s.expires_at&&Number(s.expires_at)<NOW())return null;
  return{player_id:pid,telegram_id:tg,player:p};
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
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_resolution_status ON tw_un_resolutions(status,voting_ends_at)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_votes_resolution ON tw_un_votes(resolution_id)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_sanctions_country ON tw_un_sanctions(target_country_id,status)`).run();
 await e.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_un_crisis_status ON tw_un_crisis(status,ends_at)`).run();
 const t=NOW();
 const countries=await ALL(e,`SELECT id FROM countries ORDER BY id`);
 for(const c of countries){
  await e.DB.prepare(`INSERT OR IGNORE INTO tw_un_members(country_id,role,status,joined_at,updated_at)VALUES(?,'MEMBER','ACTIVE',?,?)`).bind(Number(c.id),t,t).run();
 }
}
async function MEMBER(e,countryId){
 return await ONE(e,`SELECT * FROM tw_un_members WHERE country_id=? AND status='ACTIVE' LIMIT 1`,countryId);
}
async function PLAYER_COUNTRY(e,u){
 const id=NUM(u?.player?.country_id);
 if(!id)return 0;
 const m=await MEMBER(e,id);
 return m? id:0;
}
async function NEWS(e,title,body,type="UN"){
 try{
  const t=NOW();
  const tables=await ALL(e,`SELECT name FROM sqlite_master WHERE type='table' AND name IN('tw_news','news')`);
  const names=tables.map(x=>x.name);
  if(names.includes("tw_news")){
   const cols=await ALL(e,`PRAGMA table_info(tw_news)`);
   const set=new Set(cols.map(x=>String(x.name)));
   if(set.has("title")&&set.has("content")){
    if(set.has("type")&&set.has("created_at"))await e.DB.prepare(`INSERT INTO tw_news(title,content,type,created_at)VALUES(?,?,?,?)`).bind(title,body,type,t).run();
    else await e.DB.prepare(`INSERT INTO tw_news(title,content)VALUES(?,?)`).bind(title,body).run();
   }
  }
 }catch{}
}
async function MEMBERS(r,e){
 const rows=await ALL(e,`SELECT m.*,c.name,c.code,c.flag FROM tw_un_members m LEFT JOIN countries c ON c.id=m.country_id WHERE m.status='ACTIVE' ORDER BY c.name`);
 return J({success:true,members:rows});
}
async function HOME(r,e){
 const sessions=await ALL(e,`SELECT * FROM tw_un_sessions ORDER BY id DESC LIMIT 10`);
 const resolutions=await ALL(e,`SELECT * FROM tw_un_resolutions ORDER BY id DESC LIMIT 20`);
 const crises=await ALL(e,`SELECT * FROM tw_un_crisis WHERE status='OPEN' ORDER BY severity DESC,id DESC LIMIT 10`);
 const sanctions=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_sanctions s LEFT JOIN countries c ON c.id=s.target_country_id WHERE s.status='ACTIVE' ORDER BY s.severity DESC,s.id DESC LIMIT 20`);
 const council=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_security_council s LEFT JOIN countries c ON c.id=s.country_id ORDER BY s.seat_type DESC,s.id`);
 return J({success:true,world_council:{members:await ALL(e,`SELECT COUNT(*) count FROM tw_un_members WHERE status='ACTIVE'`).then(x=>Number(x[0]?.count||0)),sessions,resolutions,crises,sanctions,council}});
}
async function SESSION_CREATE(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=TXT(b.title,"جلسه شورای جهانی");
 const type=TXT(b.type,"REGULAR").toUpperCase();
 const duration=Math.max(300000,Math.min(604800000,NUM(b.duration_ms,3600000)));
 const t=NOW(),end=t+duration;
 const q=await e.DB.prepare(`INSERT INTO tw_un_sessions(title,type,status,started_at,ends_at,created_at)VALUES(?,?, 'OPEN',?,?,?)`).bind(title,type,t,end,t).run();
 return J({success:true,session_id:Number(q.meta?.last_row_id||0),title,type,started_at:t,ends_at:end});
}
async function RESOLUTIONS(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const rows=await ALL(e,`SELECT r.*,c.name proposer_name,t.name target_name FROM tw_un_resolutions r LEFT JOIN countries c ON c.id=r.proposer_country_id LEFT JOIN countries t ON t.id=r.target_country_id ORDER BY r.id DESC LIMIT 100`);
 return J({success:true,resolutions:rows});
}
async function RESOLUTION_GET(r,e,id){
 const row=await ONE(e,`SELECT r.*,c.name proposer_name,t.name target_name FROM tw_un_resolutions r LEFT JOIN countries c ON c.id=r.proposer_country_id LEFT JOIN countries t ON t.id=r.target_country_id WHERE r.id=? LIMIT 1`,id);
 if(!row)return J({success:false,error:"resolution_not_found"},404);
 const votes=await ALL(e,`SELECT v.*,c.name,c.code,c.flag FROM tw_un_votes v LEFT JOIN countries c ON c.id=v.country_id WHERE v.resolution_id=? ORDER BY v.id`,id);
 return J({success:true,resolution:row,votes});
}
async function CREATE_RESOLUTION(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=TXT(b.title);
 const description=TXT(b.description);
 const type=TXT(b.type,"GENERAL").toUpperCase();
 const target=NUM(b.target_country_id);
 const sessionId=NUM(b.session_id);
 const duration=Math.max(60000,Math.min(172800000,NUM(b.voting_duration_ms,3600000)));
 if(!title)return J({success:false,error:"title_required"},400);
 if(!["GENERAL","CEASEFIRE","SANCTION","AID","DIPLOMACY","EMERGENCY"].includes(type))return J({success:false,error:"invalid_resolution_type"},400);
 if(type==="SANCTION"&&!target)return J({success:false,error:"target_country_required"},400);
 if(target&&!(await MEMBER(e,target)))return J({success:false,error:"target_country_not_member"},400);
 const t=NOW(),end=t+duration;
 let effect={};
 if(type==="CEASEFIRE")effect={diplomacy:"ceasefire"};
 if(type==="SANCTION")effect={sanction:true,severity:NUM(b.severity,1)};
 if(type==="AID")effect={aid:true,amount:Math.max(0,NUM(b.amount,0))};
 if(type==="DIPLOMACY")effect={diplomacy:TXT(b.diplomacy_state,"FRIENDLY")};
 if(type==="EMERGENCY")effect={emergency:true};
 const q=await e.DB.prepare(`INSERT INTO tw_un_resolutions(session_id,title,description,type,status,proposer_country_id,target_country_id,effect_json,voting_ends_at,created_at)VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(sessionId,title,description,type,"VOTING",country,target,JSON.stringify(effect),end,t).run();
 const id=Number(q.meta?.last_row_id||0);
 await NEWS(e,"قطعنامه جدید در شورای جهانی",`کشور ${country} یک قطعنامه جدید با عنوان «${title}» پیشنهاد کرد.`,"UN");
 return J({success:true,resolution_id:id,status:"VOTING",voting_ends_at:end});
}
async function VOTE(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return J({success:false,error:"resolution_not_found"},404);
 if(res.status!=="VOTING")return J({success:false,error:"voting_closed"},400);
 if(Number(res.voting_ends_at||0)>0&&Number(res.voting_ends_at)<=NOW())return J({success:false,error:"voting_expired"},400);
 if(await ONE(e,`SELECT id FROM tw_un_votes WHERE resolution_id=? AND country_id=? LIMIT 1`,id,country))return J({success:false,error:"already_voted"},409);
 const b=await BODY(r);
 const vote=TXT(b.vote).toUpperCase();
 if(!["FOR","AGAINST","ABSTAIN"].includes(vote))return J({success:false,error:"invalid_vote"},400);
 await e.DB.prepare(`INSERT INTO tw_un_votes(resolution_id,country_id,vote,created_at)VALUES(?,?,?,?)`).bind(id,country,vote,NOW()).run();
 const counts=await ONE(e,`SELECT SUM(CASE WHEN vote='FOR' THEN 1 ELSE 0 END) votes_for,SUM(CASE WHEN vote='AGAINST' THEN 1 ELSE 0 END) votes_against,SUM(CASE WHEN vote='ABSTAIN' THEN 1 ELSE 0 END) votes_abstain FROM tw_un_votes WHERE resolution_id=?`,id);
 await e.DB.prepare(`UPDATE tw_un_resolutions SET votes_for=?,votes_against=?,votes_abstain=? WHERE id=?`).bind(Number(counts?.votes_for||0),Number(counts?.votes_against||0),Number(counts?.votes_abstain||0),id).run();
 return J({success:true,resolution_id:id,vote,totals:{for:Number(counts?.votes_for||0),against:Number(counts?.votes_against||0),abstain:Number(counts?.votes_abstain||0)}});
}
async function VETO(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const seat=await ONE(e,`SELECT * FROM tw_un_security_council WHERE country_id=? AND veto_power=1 AND ends_at>? LIMIT 1`,country,NOW());
 if(!seat)return J({success:false,error:"veto_not_available"},403);
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return J({success:false,error:"resolution_not_found"},404);
 if(res.status!=="VOTING")return J({success:false,error:"voting_closed"},400);
 await e.DB.prepare(`UPDATE tw_un_resolutions SET status='REJECTED',vetoed=1,resolved_at=? WHERE id=?`).bind(NOW(),id).run();
 await NEWS(e,"قطعنامه وتو شد",`یک قطعنامه در شورای جهانی توسط یکی از اعضای دارای حق وتو رد شد.`,"UN");
 return J({success:true,status:"REJECTED",vetoed:true});
}
async function RESOLVE(r,e,id){
 const res=await ONE(e,`SELECT * FROM tw_un_resolutions WHERE id=? LIMIT 1`,id);
 if(!res)return J({success:false,error:"resolution_not_found"},404);
 if(res.status!=="VOTING")return J({success:true,status:res.status});
 if(Number(res.voting_ends_at||0)>NOW())return J({success:false,error:"voting_still_open"},400);
 const total=Number(res.votes_for||0)+Number(res.votes_against||0)+Number(res.votes_abstain||0);
 const pass=Number(res.votes_for||0)>Number(res.votes_against||0)&&Number(res.votes_for||0)>0;
 const status=pass?"PASSED":"REJECTED";
 await e.DB.prepare(`UPDATE tw_un_resolutions SET status=?,resolved_at=? WHERE id=?`).bind(status,NOW(),id).run();
 if(pass)await APPLY(e,res);
 await NEWS(e,pass?"قطعنامه تصویب شد":"قطعنامه رد شد",`نتیجه رأی‌گیری قطعنامه «${res.title}»: ${pass?"تصویب":"رد"} شد. مجموع آرا: ${total}.`,"UN");
 return J({success:true,status,votes:{for:Number(res.votes_for||0),against:Number(res.votes_against||0),abstain:Number(res.votes_abstain||0)}});
}
async function APPLY(e,res){
 let effect={};
 try{effect=JSON.parse(res.effect_json||"{}")}catch{}
 if(effect.sanction&&res.target_country_id){
  const severity=Math.max(1,Math.min(5,NUM(effect.severity,1)));
  await e.DB.prepare(`INSERT INTO tw_un_sanctions(target_country_id,sanction_type,severity,status,reason,resolution_id,started_at)VALUES(?,?,?,?,?,?,?)`).bind(res.target_country_id,"ECONOMIC",severity,"ACTIVE",res.title,res.id,NOW()).run();
  await NEWS(e,"تحریم جدید اعمال شد",`شورای جهانی یک تحریم اقتصادی داخل بازی علیه کشور هدف اعمال کرد.`,"UN");
 }
 if(effect.aid&&res.target_country_id&&effect.amount>0){
  try{
   await e.DB.prepare(`UPDATE player_wallets SET money=money+? WHERE player_id IN(SELECT id FROM players WHERE country_id=?)`).bind(Number(effect.amount),res.target_country_id).run();
  }catch{}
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
async function CREATE_CRISIS(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const title=TXT(b.title);
 if(!title)return J({success:false,error:"title_required"},400);
 const description=TXT(b.description);
 const type=TXT(b.type,"GLOBAL").toUpperCase();
 const target=NUM(b.target_country_id);
 const severity=Math.max(1,Math.min(5,NUM(b.severity,1)));
 const duration=Math.max(60000,Math.min(604800000,NUM(b.duration_ms,86400000)));
 const t=NOW();
 const q=await e.DB.prepare(`INSERT INTO tw_un_crisis(title,description,type,target_country_id,status,severity,created_at,ends_at)VALUES(?,?,?,?,?,?,?,?)`).bind(title,description,type,target,"OPEN",severity,t,t+duration).run();
 const id=Number(q.meta?.last_row_id||0);
 await NEWS(e,"بحران جهانی اعلام شد",`یک بحران جدید در شورای جهانی اعلام شد: «${title}».`,"UN");
 return J({success:true,crisis_id:id,status:"OPEN"});
}
async function CRISIS_RESPOND(r,e,id){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const crisis=await ONE(e,`SELECT * FROM tw_un_crisis WHERE id=? LIMIT 1`,id);
 if(!crisis)return J({success:false,error:"crisis_not_found"},404);
 if(crisis.status!=="OPEN")return J({success:false,error:"crisis_closed"},400);
 const b=await BODY(r);
 const response=TXT(b.response);
 if(!["SUPPORT","NEUTRAL","OPPOSE"].includes(response.toUpperCase()))return J({success:false,error:"invalid_response"},400);
 await e.DB.prepare(`INSERT OR REPLACE INTO tw_un_crisis_responses(crisis_id,country_id,response,created_at)VALUES(?,?,?,?)`).bind(id,country,response.toUpperCase(),NOW()).run();
 return J({success:true,crisis_id:id,response:response.toUpperCase()});
}
async function COUNCIL(r,e){
 const rows=await ALL(e,`SELECT s.*,c.name,c.code,c.flag FROM tw_un_security_council s LEFT JOIN countries c ON c.id=s.country_id ORDER BY s.seat_type DESC,s.id`);
 return J({success:true,council:rows});
}
async function ADD_SEAT(r,e){
 const u=await USER(r,e);
 if(!u)return J({success:false,error:"authentication_required"},401);
 const country=await PLAYER_COUNTRY(e,u);
 if(!country)return J({success:false,error:"country_required"},400);
 const b=await BODY(r);
 const target=NUM(b.country_id,country);
 const type=TXT(b.seat_type,"ELECTED").toUpperCase();
 const veto=BOOL(b.veto_power)?1:0;
 const duration=Math.max(86400000,Math.min(7776000000,NUM(b.duration_ms,2592000000)));
 const t=NOW();
 await e.DB.prepare(`INSERT OR REPLACE INTO tw_un_security_council(country_id,seat_type,veto_power,started_at,ends_at)VALUES(?,?,?,?,?)`).bind(target,type,veto,t,t+duration).run();
 return J({success:true,country_id:target,seat_type:type,veto_power:veto,ends_at:t+duration});
}
async function TICK(e){
 const t=NOW();
 await e.DB.prepare(`UPDATE tw_un_resolutions SET status='VOTING' WHERE status='VOTING' AND voting_ends_at>0 AND voting_ends_at<=?`).bind(t).run().catch(()=>{});
 const expired=await ALL(e,`SELECT id FROM tw_un_resolutions WHERE status='VOTING' AND voting_ends_at>0 AND voting_ends_at<=? LIMIT 50`,t);
 for(const x of expired)await RESOLVE(new Request("https://un/internal",{method:"POST",body:"{}"}),e,Number(x.id)).catch(()=>{});
 await e.DB.prepare(`UPDATE tw_un_crisis SET status='CLOSED' WHERE status='OPEN' AND ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
 await e.DB.prepare(`UPDATE tw_un_sanctions SET status='EXPIRED' WHERE status='ACTIVE' AND ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
 await e.DB.prepare(`DELETE FROM tw_un_security_council WHERE ends_at>0 AND ends_at<=?`).bind(t).run().catch(()=>{});
}
export async function un(request,env){
 try{
  await INIT(env);
  await TICK(env);
  const u=new URL(request.url);
  const p=u.pathname.replace(/\/+$/,"");
  const method=request.method.toUpperCase();
  if(method==="OPTIONS")return J({success:true});
  if(p==="/api/un"&&method==="GET")return HOME(request,env);
  if(p==="/api/un/members"&&method==="GET")return MEMBERS(request,env);
  if(p==="/api/un/sessions/create"&&method==="POST")return SESSION_CREATE(request,env);
  if(p==="/api/un/resolutions"&&method==="GET")return RESOLUTIONS(request,env);
  if(p==="/api/un/resolutions/create"&&method==="POST")return CREATE_RESOLUTION(request,env);
  const rm=p.match(/^\/api\/un\/resolutions\/(\d+)$/);
  if(rm&&method==="GET")return RESOLUTION_GET(request,env,Number(rm[1]));
  const rv=p.match(/^\/api\/un\/resolutions\/(\d+)\/vote$/);
  if(rv&&method==="POST")return VOTE(request,env,Number(rv[1]));
  const vx=p.match(/^\/api\/un\/resolutions\/(\d+)\/veto$/);
  if(vx&&method==="POST")return VETO(request,env,Number(vx[1]));
  const rr=p.match(/^\/api\/un\/resolutions\/(\d+)\/resolve$/);
  if(rr&&method==="POST")return RESOLVE(request,env,Number(rr[1]));
  if(p==="/api/un/sanctions"&&method==="GET")return SANCTIONS(request,env);
  if(p==="/api/un/crises"&&method==="GET")return CRISES(request,env);
  if(p==="/api/un/crises/create"&&method==="POST")return CREATE_CRISIS(request,env);
  const cr=p.match(/^\/api\/un\/crises\/(\d+)\/respond$/);
  if(cr&&method==="POST")return CRISIS_RESPOND(request,env,Number(cr[1]));
  if(p==="/api/un/security-council"&&method==="GET")return COUNCIL(request,env);
  if(p==="/api/un/security-council/seat"&&method==="POST")return ADD_SEAT(request,env);
  return J({success:false,error:"un_route_not_found"},404);
 }catch(err){
  console.log("UN_ERROR:",String(err));
  return J({success:false,error:"un_server_error",message:String(err)},500);
 }
}
export default un;
