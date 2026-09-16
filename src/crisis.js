const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const P=r=>(r.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
const N=x=>Number(x||0);
const S=x=>String(x??"");
const U=x=>S(x).toUpperCase();
const NOW=()=>new Date().toISOString();
const ID=x=>N(x);
const DB=e=>e?.DB;
const KV=e=>e?.AUTH_KV;
async function session(r,e){
 const t=P(r);
 if(!t)return null;
 try{
  const k=KV(e);
  if(k){
   const x=await k.get(`session:${t}`);
   if(x){
    const s=JSON.parse(x);
    if(s?.player_id)return s;
   }
  }
 }catch{}
 try{
  const q=await DB(e).prepare(`SELECT * FROM player_sessions WHERE token=? LIMIT 1`).bind(t).first();
  if(q)return q;
 }catch{}
 return null;
}
async function player(r,e){
 const s=await session(r,e);
 if(!s)return null;
 try{
  const p=await DB(e).prepare(`SELECT * FROM players WHERE id=? LIMIT 1`).bind(N(s.player_id)).first();
  if(p)return p;
 }catch{}
 return null;
}
async function schema(e){
 const d=DB(e);
 if(!d)return;
 const q=async x=>{try{await d.prepare(x).run()}catch(err){console.log("CRISIS_SCHEMA",err?.message||err)}};
 await q(`CREATE TABLE IF NOT EXISTS tw_crises(id INTEGER PRIMARY KEY AUTOINCREMENT,initiator_country_id INTEGER NOT NULL,target_country_id INTEGER NOT NULL,type TEXT DEFAULT 'POLITICAL',title TEXT NOT NULL,description TEXT DEFAULT '',severity INTEGER DEFAULT 1,tension INTEGER DEFAULT 10,status TEXT DEFAULT 'ACTIVE',initiator_demand TEXT DEFAULT '',deadline_at TEXT,created_at TEXT,updated_at TEXT,resolved_at TEXT,resolution TEXT,origin_country_id INTEGER,target_region_id INTEGER)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_crisis_parties(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER NOT NULL,country_id INTEGER NOT NULL,side TEXT DEFAULT 'NEUTRAL',support INTEGER DEFAULT 0,status TEXT DEFAULT 'ACTIVE',created_at TEXT,updated_at TEXT,UNIQUE(crisis_id,country_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_crisis_demands(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER NOT NULL,country_id INTEGER NOT NULL,type TEXT DEFAULT 'POLITICAL',title TEXT NOT NULL,description TEXT DEFAULT '',value INTEGER DEFAULT 0,status TEXT DEFAULT 'OPEN',created_at TEXT,updated_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_crisis_responses(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER NOT NULL,country_id INTEGER NOT NULL,response TEXT NOT NULL,message TEXT DEFAULT '',created_at TEXT,updated_at TEXT,UNIQUE(crisis_id,country_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_crisis_events(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER NOT NULL,type TEXT NOT NULL,country_id INTEGER,data TEXT DEFAULT '{}',created_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_plays(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER,initiator_country_id INTEGER NOT NULL,target_country_id INTEGER NOT NULL,status TEXT DEFAULT 'ACTIVE',phase TEXT DEFAULT 'ESCALATION',tension INTEGER DEFAULT 0,deadline_at TEXT,created_at TEXT,updated_at TEXT)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_crisis_status ON tw_crises(status)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_crisis_country ON tw_crises(initiator_country_id,target_country_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_crisis_parties ON tw_crisis_parties(crisis_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_crisis_responses ON tw_crisis_responses(crisis_id)`);
}
async function event(e,c,type,country,data={}){
 try{await DB(e).prepare(`INSERT INTO tw_crisis_events(crisis_id,type,country_id,data,created_at) VALUES(?,?,?,?,?)`).bind(N(c),S(type),N(country),JSON.stringify(data),NOW()).run()}catch{}
 try{
  const m=await import("./news.js");
  if(typeof m.newsFromEvent==="function")await m.newsFromEvent(e,{type:`CRISIS_${U(type)}`,crisis_id:N(c),country_id:N(country),data});
 }catch(err){console.log("CRISIS_NEWS",err?.message||err)}
}
async function countryExists(e,id){
 try{return await DB(e).prepare(`SELECT id,name,code,flag FROM countries WHERE id=? LIMIT 1`).bind(N(id)).first()}catch{return null}
}
async function ownedCountry(e,p,c){
 if(!p||!N(p.country_id)||N(p.country_id)!==N(c))return false;
 return !!(await countryExists(e,c));
}
function level(v){return Math.max(1,Math.min(5,N(v)||1))}
function tensionFor(sev){return Math.max(5,Math.min(100,level(sev)*15))}
function deadline(days=3){return new Date(Date.now()+Math.max(1,N(days)||3)*86400000).toISOString()}
async function getCrisis(e,id){
 const d=DB(e);
 const c=await d.prepare(`SELECT * FROM tw_crises WHERE id=? LIMIT 1`).bind(N(id)).first();
 if(!c)return null;
 const parties=await d.prepare(`SELECT p.*,c.name country_name,c.code country_code,c.flag country_flag FROM tw_crisis_parties p LEFT JOIN countries c ON c.id=p.country_id WHERE p.crisis_id=? ORDER BY p.id`).bind(N(id)).all();
 const demands=await d.prepare(`SELECT * FROM tw_crisis_demands WHERE crisis_id=? ORDER BY id`).bind(N(id)).all();
 const responses=await d.prepare(`SELECT r.*,c.name country_name,c.code country_code,c.flag country_flag FROM tw_crisis_responses r LEFT JOIN countries c ON c.id=r.country_id WHERE r.crisis_id=? ORDER BY r.id`).bind(N(id)).all();
 const events=await d.prepare(`SELECT * FROM tw_crisis_events WHERE crisis_id=? ORDER BY id DESC LIMIT 30`).bind(N(id)).all();
 const play=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE crisis_id=? ORDER BY id DESC LIMIT 1`).bind(N(id)).first().catch(()=>null);
 return{...c,parties:parties.results||[],demands:demands.results||[],responses:responses.results||[],events:events.results||[],diplomatic_play:play||null};
}
async function create(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const b=await B(r);
 const dc=N(b.target_country_id||b.country_id);
 if(!N(p.country_id))return J({success:false,error:"country_not_selected"},400);
 if(!dc||dc===N(p.country_id))return J({success:false,error:"invalid_target_country"},400);
 const target=await countryExists(e,dc);
 if(!target)return J({success:false,error:"target_country_not_found"},404);
 const type=U(b.type||"POLITICAL");
 const title=S(b.title||"بحران سیاسی جدید").slice(0,180);
 const description=S(b.description||"").slice(0,3000);
 const sev=level(b.severity||1);
 const dem=S(b.demand||b.initiator_demand||"").slice(0,1000);
 const days=Math.max(1,Math.min(14,N(b.deadline_days)||3));
 const t=tensionFor(sev);
 const d=DB(e),now=NOW(),dl=deadline(days);
 const active=await d.prepare(`SELECT id FROM tw_crises WHERE status IN ('ACTIVE','ESCALATING') AND ((initiator_country_id=? AND target_country_id=?) OR (initiator_country_id=? AND target_country_id=?)) LIMIT 1`).bind(N(p.country_id),dc,dc,N(p.country_id)).first();
 if(active)return J({success:false,error:"existing_crisis",crisis_id:N(active.id)},409);
 let x;
 try{
  x=await d.prepare(`INSERT INTO tw_crises(initiator_country_id,target_country_id,type,title,description,severity,tension,status,initiator_demand,deadline_at,created_at,updated_at,origin_country_id,target_region_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(N(p.country_id),dc,type,title,description,sev,t,"ACTIVE",dem,dl,now,now,N(p.country_id),N(b.target_region_id||b.region_id)||null).run();
 }catch(err){return J({success:false,error:err?.message||"create_failed"},500)}
 const id=N(x.meta?.last_row_id||x.lastRowId);
 await d.prepare(`INSERT OR IGNORE INTO tw_crisis_parties(crisis_id,country_id,side,support,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`).bind(id,N(p.country_id),"INITIATOR",100,"ACTIVE",now,now).run();
 await d.prepare(`INSERT OR IGNORE INTO tw_crisis_parties(crisis_id,country_id,side,support,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`).bind(id,dc,"TARGET",0,"ACTIVE",now,now).run();
 if(dem)await d.prepare(`INSERT INTO tw_crisis_demands(crisis_id,country_id,type,title,description,value,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id,N(p.country_id),type,dem,description,0,"OPEN",now,now).run();
 await event(e,id,"CREATED",N(p.country_id),{target_country_id:dc,severity:sev,tension:t,title});
 return J({success:true,crisis:await getCrisis(e,id)});
}
async function respond(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const b=await B(r),response=U(b.response||b.action);
 const allowed=["SUPPORT","NEUTRAL","OPPOSE","ACCEPT","REJECT","NEGOTIATE","CONCEDE","ESCALATE"];
 if(!allowed.includes(response))return J({success:false,error:"invalid_response"},400);
 const c=await getCrisis(e,id);
 if(!c)return J({success:false,error:"crisis_not_found"},404);
 if(!["ACTIVE","ESCALATING"].includes(U(c.status)))return J({success:false,error:"crisis_not_active"},400);
 if(N(p.country_id)!==N(c.initiator_country_id)&&N(p.country_id)!==N(c.target_country_id))return J({success:false,error:"not_crisis_party"},403);
 const now=NOW(),d=DB(e);
 await d.prepare(`INSERT INTO tw_crisis_responses(crisis_id,country_id,response,message,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(crisis_id,country_id) DO UPDATE SET response=excluded.response,message=excluded.message,updated_at=excluded.updated_at`).bind(N(id),N(p.country_id),response,S(b.message||"").slice(0,1000),now,now).run();
 let delta=0;
 if(response==="ESCALATE")delta=15;
 if(response==="NEGOTIATE")delta=-10;
 if(response==="CONCEDE")delta=-20;
 if(response==="ACCEPT")delta=-30;
 if(response==="REJECT")delta=10;
 if(response==="OPPOSE")delta=5;
 if(response==="SUPPORT")delta=3;
 if(delta){
  await d.prepare(`UPDATE tw_crises SET tension=MAX(0,MIN(100,tension+?)),updated_at=? WHERE id=?`).bind(delta,now,N(id)).run();
 }
 if(response==="ACCEPT"||response==="CONCEDE"){
  await d.prepare(`UPDATE tw_crises SET status='RESOLVED',resolution=?,resolved_at=?,updated_at=? WHERE id=?`).bind(response,`ACCEPTED_BY_${N(p.country_id)}`,now,now,N(id)).run();
 }else if(response==="ESCALATE"){
  await d.prepare(`UPDATE tw_crises SET status='ESCALATING',updated_at=? WHERE id=?`).bind(now,N(id)).run();
 }
 await event(e,id,"RESPONSE",N(p.country_id),{response,tension_delta:delta,message:S(b.message||"").slice(0,500)});
 return J({success:true,crisis:await getCrisis(e,id)});
}
async function addDemand(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const c=await getCrisis(e,id);
 if(!c)return J({success:false,error:"crisis_not_found"},404);
 if(N(p.country_id)!==N(c.initiator_country_id))return J({success:false,error:"not_initiator"},403);
 if(!["ACTIVE","ESCALATING"].includes(U(c.status)))return J({success:false,error:"crisis_not_active"},400);
 const b=await B(r),title=S(b.title||b.demand).slice(0,180);
 if(!title)return J({success:false,error:"missing_demand"},400);
 const now=NOW();
 const x=await DB(e).prepare(`INSERT INTO tw_crisis_demands(crisis_id,country_id,type,title,description,value,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),U(b.type||"POLITICAL"),title,S(b.description||"").slice(0,2000),N(b.value), "OPEN",now,now).run();
 await event(e,id,"DEMAND_ADDED",N(p.country_id),{demand_id:N(x.meta?.last_row_id||x.lastRowId),title});
 return J({success:true,crisis:await getCrisis(e,id)});
}
async function join(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const c=await getCrisis(e,id);
 if(!c)return J({success:false,error:"crisis_not_found"},404);
 if(!["ACTIVE","ESCALATING"].includes(U(c.status)))return J({success:false,error:"crisis_not_active"},400);
 if(N(p.country_id)===N(c.initiator_country_id)||N(p.country_id)===N(c.target_country_id))return J({success:false,error:"already_party"},400);
 const b=await B(r),side=["INITIATOR","TARGET","NEUTRAL"].includes(U(b.side))?U(b.side):"NEUTRAL";
 const support=Math.max(-100,Math.min(100,N(b.support)));
 const now=NOW(),d=DB(e);
 await d.prepare(`INSERT INTO tw_crisis_parties(crisis_id,country_id,side,support,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(crisis_id,country_id) DO UPDATE SET side=excluded.side,support=excluded.support,updated_at=excluded.updated_at`).bind(N(id),N(p.country_id),side,support,"ACTIVE",now,now).run();
 await event(e,id,"COUNTRY_JOINED",N(p.country_id),{side,support});
 return J({success:true,crisis:await getCrisis(e,id)});
}
async function play(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const c=await getCrisis(e,id);
 if(!c)return J({success:false,error:"crisis_not_found"},404);
 if(N(p.country_id)!==N(c.initiator_country_id))return J({success:false,error:"not_initiator"},403);
 if(!["ACTIVE","ESCALATING"].includes(U(c.status)))return J({success:false,error:"crisis_not_convertible"},400);
 const d=DB(e),now=NOW(),x=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE crisis_id=? AND status='ACTIVE' LIMIT 1`).bind(N(id)).first();
 if(x)return J({success:true,diplomatic_play:x,crisis:c});
 const tension=Math.max(0,N(c.tension));
 const dl=deadline(Math.max(1,Math.min(7,Math.ceil((100-tension)/15))));
 const z=await d.prepare(`INSERT INTO tw_diplomatic_plays(crisis_id,initiator_country_id,target_country_id,status,phase,tension,deadline_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(N(id),N(c.initiator_country_id),N(c.target_country_id),"ACTIVE","ESCALATION",tension,dl,now,now).run();
 await d.prepare(`UPDATE tw_crises SET status='DIPLOMATIC_PLAY',updated_at=? WHERE id=?`).bind(now,N(id)).run();
 await event(e,id,"DIPLOMATIC_PLAY",N(p.country_id),{diplomatic_play_id:N(z.meta?.last_row_id||z.lastRowId),tension});
 const dp=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE id=?`).bind(N(z.meta?.last_row_id||z.lastRowId)).first();
 return J({success:true,diplomatic_play:dp,crisis:await getCrisis(e,id)});
}
async function list(r,e){
 const p=new URL(r.url).searchParams,id=N(p.get("id")),country=N(p.get("country_id"));
 const d=DB(e);
 if(id){
  const c=await getCrisis(e,id);
  return c?J({success:true,crisis:c}):J({success:false,error:"crisis_not_found"},404);
 }
 let sql=`SELECT c.*,a.name initiator_name,a.code initiator_code,a.flag initiator_flag,t.name target_name,t.code target_code,t.flag target_flag FROM tw_crises c LEFT JOIN countries a ON a.id=c.initiator_country_id LEFT JOIN countries t ON t.id=c.target_country_id WHERE 1=1`;
 const args=[];
 if(country){sql+=` AND (c.initiator_country_id=? OR c.target_country_id=?)`;args.push(country,country)}
 const st=U(p.get("status")||"");
 if(st){sql+=` AND c.status=?`;args.push(st)}
 sql+=` ORDER BY c.id DESC LIMIT 100`;
 const x=await d.prepare(sql).bind(...args).all();
 return J({success:true,crises:x.results||[]});
}
async function tick(r,e){
 const ad=await player(r,e);
 if(!ad)return J({success:false,error:"unauthorized"},401);
 const d=DB(e),now=Date.now();
 const x=await d.prepare(`SELECT * FROM tw_crises WHERE status IN ('ACTIVE','ESCALATING','DIPLOMATIC_PLAY') AND deadline_at IS NOT NULL`).all();
 let changed=0;
 for(const c of x.results||[]){
  if(new Date(c.deadline_at).getTime()>now)continue;
  let status="ESCALATED";
  if(U(c.status)==="DIPLOMATIC_PLAY")status="EXPIRED";
  await d.prepare(`UPDATE tw_crises SET status=?,updated_at=? WHERE id=?`).bind(status,NOW(),N(c.id)).run();
  await event(e,c.id,"DEADLINE",N(c.initiator_country_id),{previous_status:c.status,new_status:status});
  changed++;
 }
 return J({success:true,changed});
}
async function crisis(r,e){
 try{
  await schema(e);
  const u=new URL(r.url),p=u.pathname,m=r.method.toUpperCase();
  if(p==="/api/crisis"||p==="/api/crisis/list"){
   if(m==="GET")return list(r,e);
   if(m==="POST")return create(r,e);
  }
  let x=p.match(/^\/api\/crisis\/(\d+)$/);
  if(x&&m==="GET")return list(new Request(`${u.origin}/api/crisis?id=${x[1]}`,r),e);
  x=p.match(/^\/api\/crisis\/(\d+)\/response$/);
  if(x&&m==="POST")return respond(r,e,N(x[1]));
  x=p.match(/^\/api\/crisis\/(\d+)\/demand$/);
  if(x&&m==="POST")return addDemand(r,e,N(x[1]));
  x=p.match(/^\/api\/crisis\/(\d+)\/join$/);
  if(x&&m==="POST")return join(r,e,N(x[1]));
  x=p.match(/^\/api\/crisis\/(\d+)\/diplomatic-play$/);
  if(x&&m==="POST")return play(r,e,N(x[1]));
  if(p==="/api/crisis/tick"&&m==="POST")return tick(r,e);
  return J({success:false,error:"crisis_route_not_found"},404);
 }catch(err){
  console.log("CRISIS",err?.stack||err?.message||err);
  return J({success:false,error:err?.message||"crisis_error"},500);
 }
}
export{crisis};
