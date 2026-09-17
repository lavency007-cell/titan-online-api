const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const P=r=>(r.headers.get("authorization")||r.headers.get("x-admin-token")||"").replace(/^Bearer\s+/i,"").trim();
const N=x=>Number(x||0);
const S=x=>String(x??"");
const U=x=>S(x).toUpperCase();
const NOW=()=>new Date().toISOString();
const DB=e=>e?.DB;
const KV=e=>e?.AUTH_KV;
const clamp=(x,a=0,b=100)=>Math.max(a,Math.min(b,N(x)));
const arr=x=>Array.isArray(x)?x:[];
async function session(r,e){
 const t=P(r);
 if(!t)return null;
 try{
  if(KV(e)){
   const x=await KV(e).get(`session:${t}`);
   if(x){const s=JSON.parse(x);if(s?.player_id)return s}
  }
 }catch{}
 try{
  const x=await DB(e).prepare(`SELECT * FROM player_sessions WHERE token=? LIMIT 1`).bind(t).first();
  if(x)return x;
 }catch{}
 return null;
}
async function player(r,e){
 const s=await session(r,e);
 if(!s)return null;
 try{return await DB(e).prepare(`SELECT * FROM players WHERE id=? LIMIT 1`).bind(N(s.player_id)).first()}catch{return null}
}
async function schema(e){
 const d=DB(e);
 if(!d)return;
 const q=async x=>{try{await d.prepare(x).run()}catch(err){console.log("DIPLOMACY_SCHEMA",err?.message||err)}};
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomacy(id INTEGER PRIMARY KEY AUTOINCREMENT,country_a_id INTEGER NOT NULL,country_b_id INTEGER NOT NULL,status TEXT DEFAULT 'NEUTRAL',trust INTEGER DEFAULT 50,tension INTEGER DEFAULT 0,influence_a INTEGER DEFAULT 0,influence_b INTEGER DEFAULT 0,trade INTEGER DEFAULT 0,military_cooperation INTEGER DEFAULT 0,economic_dependency INTEGER DEFAULT 0,shared_interests INTEGER DEFAULT 0,public_opinion_a INTEGER DEFAULT 50,public_opinion_b INTEGER DEFAULT 50,history INTEGER DEFAULT 0,last_action TEXT DEFAULT '',created_at TEXT,updated_at TEXT,UNIQUE(country_a_id,country_b_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_plays(id INTEGER PRIMARY KEY AUTOINCREMENT,crisis_id INTEGER,initiator_country_id INTEGER NOT NULL,target_country_id INTEGER NOT NULL,status TEXT DEFAULT 'ACTIVE',phase TEXT DEFAULT 'ESCALATION',tension INTEGER DEFAULT 0,war_support INTEGER DEFAULT 0,peace_support INTEGER DEFAULT 50,international_interest INTEGER DEFAULT 0,deadline_at TEXT,war_authorized INTEGER DEFAULT 0,resolution TEXT,created_at TEXT,updated_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_support(id INTEGER PRIMARY KEY AUTOINCREMENT,play_id INTEGER NOT NULL,country_id INTEGER NOT NULL,side TEXT DEFAULT 'NEUTRAL',support INTEGER DEFAULT 0,interest INTEGER DEFAULT 0,reason TEXT DEFAULT '',status TEXT DEFAULT 'ACTIVE',created_at TEXT,updated_at TEXT,UNIQUE(play_id,country_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_actions(id INTEGER PRIMARY KEY AUTOINCREMENT,play_id INTEGER NOT NULL,country_id INTEGER NOT NULL,action TEXT NOT NULL,target_country_id INTEGER,side TEXT DEFAULT '',value INTEGER DEFAULT 0,message TEXT DEFAULT '',created_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_demands(id INTEGER PRIMARY KEY AUTOINCREMENT,play_id INTEGER NOT NULL,country_id INTEGER NOT NULL,type TEXT DEFAULT 'POLITICAL',title TEXT NOT NULL,description TEXT DEFAULT '',value INTEGER DEFAULT 0,status TEXT DEFAULT 'OPEN',created_at TEXT,updated_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_offers(id INTEGER PRIMARY KEY AUTOINCREMENT,play_id INTEGER NOT NULL,from_country_id INTEGER NOT NULL,to_country_id INTEGER NOT NULL,offer_type TEXT DEFAULT 'CONCESSION',title TEXT NOT NULL,description TEXT DEFAULT '',value INTEGER DEFAULT 0,status TEXT DEFAULT 'PENDING',parent_offer_id INTEGER,created_at TEXT,updated_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_diplomatic_events(id INTEGER PRIMARY KEY AUTOINCREMENT,play_id INTEGER,crisis_id INTEGER,country_id INTEGER,type TEXT NOT NULL,data TEXT DEFAULT '{}',created_at TEXT)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_dp_status ON tw_diplomatic_plays(status)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_dp_support ON tw_diplomatic_support(play_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_dp_actions ON tw_diplomatic_actions(play_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_dp_events ON tw_diplomatic_events(play_id)`);
}
async function country(e,id){
 try{return await DB(e).prepare(`SELECT id,name,code,flag FROM countries WHERE id=? LIMIT 1`).bind(N(id)).first()}catch{return null}
}
function pair(a,b){a=N(a);b=N(b);return a<b?[a,b]:[b,a]}
async function relation(e,a,b){
 const [x,y]=pair(a,b),d=DB(e);
 let r=await d.prepare(`SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1`).bind(x,y).first();
 if(!r){
  const now=NOW();
  try{await d.prepare(`INSERT OR IGNORE INTO tw_diplomacy(country_a_id,country_b_id,status,trust,tension,influence_a,influence_b,trade,military_cooperation,economic_dependency,shared_interests,public_opinion_a,public_opinion_b,history,last_action,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(x,y,"NEUTRAL",50,0,0,0,0,0,0,0,50,50,0,"",now,now).run()}catch{}
  r=await d.prepare(`SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1`).bind(x,y).first();
 }
 return r
}
function relationView(r,a,b){
 if(!r)return null;
 const direct=N(a)===N(r.country_a_id);
 return{...r,country_a:direct?N(r.country_a_id):N(r.country_b_id),country_b:direct?N(r.country_b_id):N(r.country_a_id),my_influence:direct?N(r.influence_a):N(r.influence_b),their_influence:direct?N(r.influence_b):N(r.influence_a),my_public_opinion:direct?N(r.public_opinion_a):N(r.public_opinion_b),their_public_opinion:direct?N(r.public_opinion_b):N(r.public_opinion_a)}
}
function calcStatus(r){
 const t=N(r.tension),trust=N(r.trust),trade=N(r.trade),mil=N(r.military_cooperation);
 if(t>=80)return"HOSTILE";
 if(trust>=75&&mil>=60)return"ALLIANCE";
 if(trust>=65&&t<35)return"FRIENDLY";
 if(trust>=45&&t<60)return"NEUTRAL";
 if(t>=55)return"STRAINED";
 return"NEUTRAL";
}
function relationFactors(r){
 return{trust:N(r.trust),tension:N(r.tension),trade:N(r.trade),military_cooperation:N(r.military_cooperation),economic_dependency:N(r.economic_dependency),shared_interests:N(r.shared_interests),influence_a:N(r.influence_a),influence_b:N(r.influence_b),history:N(r.history)}
}
async function relationList(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const u=new URL(r.url),q=u.searchParams,target=N(q.get("country_id"));
 const d=DB(e);
 if(target){
  const a=N(p.country_id);
  if(!a)return J({success:false,error:"country_not_selected"},400);
  const x=await relation(e,a,target);
  return J({success:true,relation:relationView(x,a,target),factors:relationFactors(x),calculated_status:calcStatus(x),country:await country(e,target)});
 }
 const x=await d.prepare(`SELECT d.*,a.name country_a_name,a.code country_a_code,a.flag country_a_flag,b.name country_b_name,b.code country_b_code,b.flag country_b_flag FROM tw_diplomacy d LEFT JOIN countries a ON a.id=d.country_a_id LEFT JOIN countries b ON b.id=d.country_b_id WHERE d.country_a_id=? OR d.country_b_id=? ORDER BY d.tension DESC,d.updated_at DESC LIMIT 100`).bind(N(p.country_id),N(p.country_id)).all();
 return J({success:true,relations:(x.results||[]).map(v=>({...v,calculated_status:calcStatus(v)}))});
}
async function relationAction(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const a=N(p.country_id),bdy=await B(r),b=N(bdy.target_country_id||bdy.country_id);
if(!a||!b||a===b)return J({success:false,error:"invalid_countries"},400);
if(!await country(e,b))return J({success:false,error:"country_not_found"},404);
const action=U(bdy.action);
const valid=["TRADE","DIPLOMATIC_GESTURE","MEDIATION","MILITARY_COOPERATION","ECONOMIC_PARTNERSHIP","PUBLIC_SUPPORT","PRESSURE","THREAT","DEESCALATE","BUILD_INFLUENCE"];
if(!valid.includes(action))return J({success:false,error:"invalid_action"},400);
const d=DB(e),rel=await relation(e,a,b),direct=N(rel.country_a_id)===a;
let trust=0,tension=0,trade=0,mil=0,dep=0,shared=0,influence=0;
if(action==="TRADE"){trust=4;tension=-3;trade=8;dep=4}
if(action==="DIPLOMATIC_GESTURE"){trust=6;tension=-5}
if(action==="MEDIATION"){trust=3;tension=-7;influence=3}
if(action==="MILITARY_COOPERATION"){trust=5;tension=-2;mil=8}
if(action==="ECONOMIC_PARTNERSHIP"){trust=5;tension=-4;trade=5;dep=8}
if(action==="PUBLIC_SUPPORT"){trust=2;tension=-2}
if(action==="PRESSURE"){trust=-4;tension=8;influence=5}
if(action==="THREAT"){trust=-8;tension=15;influence=3}
if(action==="DEESCALATE"){trust=3;tension=-12}
if(action==="BUILD_INFLUENCE"){influence=10}
const nv={trust:clamp(N(rel.trust)+trust),tension:clamp(N(rel.tension)+tension),trade:clamp(N(rel.trade)+trade),military_cooperation:clamp(N(rel.military_cooperation)+mil),economic_dependency:clamp(N(rel.economic_dependency)+dep),shared_interests:clamp(N(rel.shared_interests)+shared),influence:clamp((direct?N(rel.influence_a):N(rel.influence_b))+influence)};
const now=NOW();
const sets=direct?`trust=?,tension=?,trade=?,military_cooperation=?,economic_dependency=?,shared_interests=?,influence_a=?,last_action=?,updated_at=?`:`trust=?,tension=?,trade=?,military_cooperation=?,economic_dependency=?,shared_interests=?,influence_b=?,last_action=?,updated_at=?`;
const vals=[nv.trust,nv.tension,nv.trade,nv.military_cooperation,nv.economic_dependency,nv.shared_interests,nv.influence,action,now,N(rel.id)];
await d.prepare(`UPDATE tw_diplomacy SET ${sets} WHERE id=?`).bind(...vals).run();
const nr=await relation(e,a,b);
return J({success:true,action,relation:relationView(nr,a,b),calculated_status:calcStatus(nr)});
}
async function createPlay(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const b=await B(r),a=N(p.country_id),target=N(b.target_country_id);
 if(!a||!target||a===target)return J({success:false,error:"invalid_target"},400);
 const c=await country(e,target);
 if(!c)return J({success:false,error:"target_country_not_found"},404);
 const d=DB(e),rel=await relation(e,a,target);
 const existing=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE status='ACTIVE' AND ((initiator_country_id=? AND target_country_id=?) OR (initiator_country_id=? AND target_country_id=?)) LIMIT 1`).bind(a,target,target,a).first();
 if(existing)return J({success:false,error:"existing_diplomatic_play",play_id:N(existing.id)},409);
 const crisisId=N(b.crisis_id)||null;
 if(crisisId){
  const cr=await d.prepare(`SELECT * FROM tw_crises WHERE id=? LIMIT 1`).bind(crisisId).first();
  if(!cr)return J({success:false,error:"crisis_not_found"},404);
  if(N(cr.initiator_country_id)!==a)return J({success:false,error:"crisis_owner_required"},403);
 }
 const tension=clamp(N(rel.tension)+N(b.tension_delta),0,100);
 const interest=clamp(Math.round((N(rel.trade)+N(rel.economic_dependency)+N(rel.shared_interests)+N(rel.influence_a)+N(rel.influence_b))/5),0,100);
 const warSupport=clamp(Math.round(tension*.45+(100-N(rel.trust))*.25));
 const peaceSupport=clamp(100-warSupport);
 const days=Math.max(1,Math.min(14,N(b.deadline_days)||5));
 const now=NOW(),dl=new Date(Date.now()+days*86400000).toISOString();
 const x=await d.prepare(`INSERT INTO tw_diplomatic_plays(crisis_id,initiator_country_id,target_country_id,status,phase,tension,war_support,peace_support,international_interest,deadline_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crisisId,a,target,"ACTIVE","OPENING",tension,warSupport,peaceSupport,interest,dl,now,now).run();
 const id=N(x.meta?.last_row_id||x.lastRowId);
 await d.prepare(`INSERT OR IGNORE INTO tw_diplomatic_support(play_id,country_id,side,support,interest,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id,a,"INITIATOR",100,100,"initiating_country","ACTIVE",now,now).run();
 await d.prepare(`INSERT OR IGNORE INTO tw_diplomatic_support(play_id,country_id,side,support,interest,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id,target,"TARGET",0,100,"target_country","ACTIVE",now,now).run();
 if(crisisId)try{await d.prepare(`UPDATE tw_crises SET status='DIPLOMATIC_PLAY',updated_at=? WHERE id=?`).bind(now,crisisId).run()}catch{}
 await dpEvent(e,id,crisisId,a,"PLAY_CREATED",{target_country_id:target,tension,war_support:warSupport,peace_support:peaceSupport});
 return J({success:true,play:await getPlay(e,id)});
}
async function getPlay(e,id){
 const d=DB(e);
 const x=await d.prepare(`SELECT p.*,a.name initiator_name,a.code initiator_code,a.flag initiator_flag,t.name target_name,t.code target_code,t.flag target_flag FROM tw_diplomatic_plays p LEFT JOIN countries a ON a.id=p.initiator_country_id LEFT JOIN countries t ON t.id=p.target_country_id WHERE p.id=? LIMIT 1`).bind(N(id)).first();
 if(!x)return null;
 const [s,dmd,o,ac,ev]=await Promise.all([
  d.prepare(`SELECT s.*,c.name country_name,c.code country_code,c.flag country_flag FROM tw_diplomatic_support s LEFT JOIN countries c ON c.id=s.country_id WHERE s.play_id=? ORDER BY s.support DESC`).bind(N(id)).all(),
  d.prepare(`SELECT * FROM tw_diplomatic_demands WHERE play_id=? ORDER BY id`).bind(N(id)).all(),
  d.prepare(`SELECT o.*,a.name from_country_name,t.name to_country_name FROM tw_diplomatic_offers o LEFT JOIN countries a ON a.id=o.from_country_id LEFT JOIN countries t ON t.id=o.to_country_id WHERE o.play_id=? ORDER BY o.id DESC`).bind(N(id)).all(),
  d.prepare(`SELECT * FROM tw_diplomatic_actions WHERE play_id=? ORDER BY id DESC LIMIT 50`).bind(N(id)).all(),
  d.prepare(`SELECT * FROM tw_diplomatic_events WHERE play_id=? ORDER BY id DESC LIMIT 50`).bind(N(id)).all()
 ]);
 return{...x,support:(s.results||[]),demands:(dmd.results||[]),offers:(o.results||[]),actions:(ac.results||[]),events:(ev.results||[])};
}
async function support(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const pl=await getPlay(e,id);
 if(!pl)return J({success:false,error:"play_not_found"},404);
 if(U(pl.status)!=="ACTIVE")return J({success:false,error:"play_not_active"},400);
 const b=await B(r),side=["INITIATOR","TARGET","NEUTRAL"].includes(U(b.side))?U(b.side):"NEUTRAL";
 const value=clamp(b.support,0,100),interest=clamp(b.interest||50,0,100),reason=S(b.reason||"").slice(0,500),now=NOW(),d=DB(e);
 await d.prepare(`INSERT INTO tw_diplomatic_support(play_id,country_id,side,support,interest,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(play_id,country_id) DO UPDATE SET side=excluded.side,support=excluded.support,interest=excluded.interest,reason=excluded.reason,updated_at=excluded.updated_at`).bind(N(id),N(p.country_id),side,value,interest,reason,"ACTIVE",now,now).run();
 await d.prepare(`INSERT INTO tw_diplomatic_actions(play_id,country_id,action,target_country_id,side,value,message,created_at) VALUES(?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),"SUPPORT",null,side,value,reason,now).run();
 await recalcPlay(e,id);
 await dpEvent(e,id,pl.crisis_id,N(p.country_id),"SUPPORT_CHANGED",{side,support:value,interest});
 return J({success:true,play:await getPlay(e,id)});
}
async function addDemand(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const pl=await getPlay(e,id);
 if(!pl)return J({success:false,error:"play_not_found"},404);
 if(N(p.country_id)!==N(pl.initiator_country_id))return J({success:false,error:"initiator_required"},403);
 const b=await B(r),title=S(b.title||b.demand).slice(0,200);
 if(!title)return J({success:false,error:"missing_demand"},400);
 const now=NOW(),d=DB(e);
 const x=await d.prepare(`INSERT INTO tw_diplomatic_demands(play_id,country_id,type,title,description,value,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),U(b.type||"POLITICAL"),title,S(b.description||"").slice(0,2000),N(b.value),"OPEN",now,now).run();
 await dpEvent(e,id,pl.crisis_id,N(p.country_id),"DEMAND_ADDED",{demand_id:N(x.meta?.last_row_id||x.lastRowId),title});
 return J({success:true,play:await getPlay(e,id)});
}
async function offer(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const pl=await getPlay(e,id);
 if(!pl)return J({success:false,error:"play_not_found"},404);
 if(U(pl.status)!=="ACTIVE")return J({success:false,error:"play_not_active"},400);
 const b=await B(r),to=N(b.to_country_id||b.target_country_id);
 if(!to)return J({success:false,error:"missing_recipient"},400);
 const title=S(b.title||"پیشنهاد دیپلماتیک").slice(0,200),type=U(b.offer_type||"CONCESSION");
 const now=NOW(),d=DB(e);
 const x=await d.prepare(`INSERT INTO tw_diplomatic_offers(play_id,from_country_id,to_country_id,offer_type,title,description,value,status,parent_offer_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),to,type,title,S(b.description||"").slice(0,3000),N(b.value),"PENDING",N(b.parent_offer_id)||null,now,now).run();
 await dpEvent(e,id,pl.crisis_id,N(p.country_id),"OFFER_SENT",{offer_id:N(x.meta?.last_row_id||x.lastRowId),to_country_id:to,title,type});
 return J({success:true,play:await getPlay(e,id)});
}
async function offerResponse(r,e,id,offerId){
 const p=await player(r,e),b=await B(r);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const response=U(b.response);
 if(!["ACCEPT","REJECT","COUNTER"].includes(response))return J({success:false,error:"invalid_offer_response"},400);
 const d=DB(e),o=await d.prepare(`SELECT * FROM tw_diplomatic_offers WHERE id=? AND play_id=? LIMIT 1`).bind(N(offerId),N(id)).first();
 if(!o)return J({success:false,error:"offer_not_found"},404);
 if(N(o.to_country_id)!==N(p.country_id))return J({success:false,error:"recipient_required"},403);
 const now=NOW();
 await d.prepare(`UPDATE tw_diplomatic_offers SET status=?,updated_at=? WHERE id=?`).bind(response,now,N(offerId)).run();
 const pl=await getPlay(e,id);
 if(response==="ACCEPT"){
  await d.prepare(`UPDATE tw_diplomatic_plays SET tension=MAX(0,tension-15),peace_support=MIN(100,peace_support+15),war_support=MAX(0,war_support-15),updated_at=? WHERE id=?`).bind(now,N(id)).run();
  if(N((await getPlay(e,id))?.tension)<20)await resolvePlay(e,id,"AGREEMENT");
 }
 if(response==="REJECT")await d.prepare(`UPDATE tw_diplomatic_plays SET tension=MIN(100,tension+8),war_support=MIN(100,war_support+5),updated_at=? WHERE id=?`).bind(now,N(id)).run();
 await dpEvent(e,id,pl.crisis_id,N(p.country_id),"OFFER_RESPONSE",{offer_id:N(offerId),response});
 return J({success:true,play:await getPlay(e,id)});
}
async function action(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"unauthorized"},401);
 const pl=await getPlay(e,id);
 if(!pl)return J({success:false,error:"play_not_found"},404);
 if(U(pl.status)!=="ACTIVE")return J({success:false,error:"play_not_active"},400);
 const b=await B(r),a=U(b.action);
 const valid=["NEGOTIATE","CONCEDE","PRESSURE","MEDIATE","ESCALATE","DEESCALATE","PUBLIC_CAMPAIGN","SECURITY_GUARANTEE","ECONOMIC_PRESSURE"];
 if(!valid.includes(a))return J({success:false,error:"invalid_action"},400);
 const d=DB(e),now=NOW();
 let tension=0,war=0,peace=0;
 if(a==="NEGOTIATE"){tension=-8;peace=10}
 if(a==="CONCEDE"){tension=-15;war=-10;peace=15}
 if(a==="PRESSURE"){tension=8;war=4}
 if(a==="MEDIATE"){tension=-10;peace=12}
 if(a==="ESCALATE"){tension=15;war=12;peace=-8}
 if(a==="DEESCALATE"){tension=-12;war=-8;peace=10}
 if(a==="PUBLIC_CAMPAIGN"){war=8;peace=-4}
 if(a==="SECURITY_GUARANTEE"){tension=-5;peace=7}
 if(a==="ECONOMIC_PRESSURE"){tension=10;war=5}
 const nt=clamp(N(pl.tension)+tension),nw=clamp(N(pl.war_support)+war),np=clamp(N(pl.peace_support)+peace);
 await d.prepare(`UPDATE tw_diplomatic_plays SET tension=?,war_support=?,peace_support=?,updated_at=? WHERE id=?`).bind(nt,nw,np,now,N(id)).run();
 await d.prepare(`INSERT INTO tw_diplomatic_actions(play_id,country_id,action,target_country_id,side,value,message,created_at)).bind(N(id),N(p.country_id),a,null,S(b.side||""),Math.abs(tension),S(b.message||"").slice(0,1000),now).run();
await dpEvent(e,id,pl.crisis_id,N(p.country_id),a,{tension_delta:tension,war_delta:war,peace_delta:peace});
if(nt<=10&&np>=75)return resolvePlay(e,id,"AGREEMENT");
if(nt>=90&&nw>=75)return authorizeWar(e,id);
return J({success:true,play:await getPlay(e,id)});
}
async function recalcPlay(e,id){
const d=DB(e);
const pl=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE id=?`).bind(N(id)).first();
if(!pl)return;
const x=await d.prepare(`SELECT * FROM tw_diplomatic_support WHERE play_id=?`).bind(N(id)).all();
let ai=0,at=0,interest=0;
for(const s of x.results||[]){
interest+=N(s.interest);
if(U(s.side)==="INITIATOR")ai+=N(s.support);
if(U(s.side)==="TARGET")at+=N(s.support);
}
const balance=clamp(50+(ai-at)*.25);
const international=clamp(Math.round(interest/Math.max(1,(x.results||[]).length)));
const warSupport=clamp(N(pl.war_support)+(balance-50)*.15);
const peaceSupport=clamp(N(pl.peace_support)+(50-balance)*.15);
await d.prepare(`UPDATE tw_diplomatic_plays SET war_support=?,peace_support=?,international_interest=?,updated_at=? WHERE id=?`).bind(warSupport,peaceSupport,international,NOW(),N(id)).run();
}
async function resolvePlay(e,id,resolution){
const d=DB(e),pl=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE id=?`).bind(N(id)).first();
if(!pl)return null;
const now=NOW();
await d.prepare(`UPDATE tw_diplomatic_plays SET status='RESOLVED',phase='RESOLUTION',resolution=?,updated_at=? WHERE id=?`).bind(resolution,now,N(id)).run();
if(N(pl.crisis_id))try{await d.prepare(`UPDATE tw_crises SET status='RESOLVED',resolution=?,resolved_at=?,updated_at=? WHERE id=?`).bind(resolution,now,now,N(pl.crisis_id)).run()}catch{}
await dpEvent(e,id,pl.crisis_id,N(pl.initiator_country_id),"RESOLVED",{resolution});
return getPlay(e,id);
}
async function authorizeWar(e,id){
const d=DB(e),pl=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE id=?`).bind(N(id)).first();
if(!pl)return null;
if(U(pl.status)!=="ACTIVE")return getPlay(e,id);
const now=NOW();
await d.prepare(`UPDATE tw_diplomatic_plays SET phase='WAR_AUTHORIZED',war_authorized=1,war_support=100,status='WAR_AUTHORIZED',updated_at=? WHERE id=?`).bind(now,N(id)).run();
if(N(pl.crisis_id))try{await d.prepare(`UPDATE tw_crises SET status='WAR_AUTHORIZED',updated_at=? WHERE id=?`).bind(now,N(pl.crisis_id)).run()}catch{}
await dpEvent(e,id,pl.crisis_id,N(pl.initiator_country_id),"WAR_AUTHORIZED",{target_country_id:N(pl.target_country_id)});
return getPlay(e,id);
}
async function mediate(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const pl=await getPlay(e,id);
if(!pl)return J({success:false,error:"play_not_found"},404);
if(U(pl.status)!=="ACTIVE")return J({success:false,error:"play_not_active"},400);
if(N(p.country_id)===N(pl.initiator_country_id)||N(p.country_id)===N(pl.target_country_id))return J({success:false,error:"third_country_required"},403);
const d=DB(e),now=NOW();
await d.prepare(`INSERT OR REPLACE INTO tw_diplomatic_support(play_id,country_id,side,support,interest,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),"MEDIATOR",50,80,"mediation","ACTIVE",now,now).run();
await d.prepare(`UPDATE tw_diplomatic_plays SET tension=MAX(0,tension-12),peace_support=MIN(100,peace_support+12),updated_at=? WHERE id=?`).bind(now,N(id)).run();
await d.prepare(`INSERT INTO tw_diplomatic_actions(play_id,country_id,action,target_country_id,side,value,message,created_at) VALUES(?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),"MEDIATE",null,"MEDIATOR",12,"پیشنهاد میانجی‌گری",now).run();
await dpEvent(e,id,pl.crisis_id,N(p.country_id),"MEDIATION",{});
return J({success:true,play:await getPlay(e,id)});
}
async function dpEvent(e,id,crisisId,countryId,type,data={}){
try{await DB(e).prepare(`INSERT INTO tw_diplomatic_events(play_id,crisis_id,country_id,type,data,created_at) VALUES(?,?,?,?,?,?)`).bind(N(id),N(crisisId)||null,N(countryId)||null,S(type),JSON.stringify(data),NOW()).run()}catch{}
try{
const m=await import("./news.js");
if(typeof m.newsFromEvent==="function")await m.newsFromEvent(e,{type:`DIPLOMACY_${U(type)}`,play_id:N(id),crisis_id:N(crisisId),country_id:N(countryId),data});
}catch(err){console.log("DIPLOMACY_NEWS",err?.message||err)}
}
async function getOne(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const x=await getPlay(e,id);
return x?J({success:true,play:x}):J({success:false,error:"play_not_found"},404);
}
async function listPlays(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const u=new URL(r.url),q=u.searchParams,c=N(q.get("country_id")),status=U(q.get("status")||"");
let sql=`SELECT p.*,a.name initiator_name,a.code initiator_code,a.flag initiator_flag,t.name target_name,t.code target_code,t.flag target_flag FROM tw_diplomatic_plays p LEFT JOIN countries a ON a.id=p.initiator_country_id LEFT JOIN countries t ON t.id=p.target_country_id WHERE 1=1`,args=[];
if(c){sql+=` AND (p.initiator_country_id=? OR p.target_country_id=?)`;args.push(c,c)}else{sql+=` AND (p.initiator_country_id=? OR p.target_country_id=?)`;args.push(N(p.country_id),N(p.country_id))}
if(status){sql+=` AND p.status=?`;args.push(status)}
sql+=` ORDER BY p.id DESC LIMIT 100`;
const x=await DB(e).prepare(sql).bind(...args).all();
return J({success:true,plays:x.results||[]});
}
async function countries(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const x=await DB(e).prepare(`SELECT id,name,code,flag FROM countries ORDER BY name`).all();
return J({success:true,countries:x.results||[]});
}
async function tick(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const d=DB(e),now=Date.now(),x=await d.prepare(`SELECT * FROM tw_diplomatic_plays WHERE status IN ('ACTIVE','WAR_AUTHORIZED') AND deadline_at IS NOT NULL`).all();
let changed=0;
for(const pl of x.results||[]){
if(new Date(pl.deadline_at).getTime()>now)continue;
if(U(pl.status)==="WAR_AUTHORIZED")continue;
if(N(pl.tension)>=70&&N(pl.war_support)>=60){
await authorizeWar(e,N(pl.id));
}else if(N(pl.peace_support)>=65||N(pl.tension)<=20){
await resolvePlay(e,N(pl.id),"AGREEMENT");
}else{
await d.prepare(`UPDATE tw_diplomatic_plays SET phase='FINAL_WARNING',tension=MIN(100,tension+5),war_support=MIN(100,war_support+5),deadline_at=?,updated_at=? WHERE id=?`).bind(new Date(Date.now()+86400000).toISOString(),NOW(),N(pl.id)).run();
await dpEvent(e,N(pl.id),pl.crisis_id,N(pl.initiator_country_id),"FINAL_WARNING",{});
}
changed++;
}
return J({success:true,changed});
}
async function diplomacy(r,e){
try{
await schema(e);
const u=new URL(r.url),p=u.pathname,m=r.method.toUpperCase();
if(p==="/api/diplomacy"||p==="/api/diplomacy/relations"){
if(m==="GET")return relationList(r,e);
if(m==="POST")return relationAction(r,e);
}
if(p==="/api/diplomacy/countries"&&m==="GET")return countries(r,e);
if(p==="/api/diplomacy/plays"){
if(m==="GET")return listPlays(r,e);
if(m==="POST")return createPlay(r,e);
}
let x=p.match(/^\/api\/diplomacy\/plays\/(\d+)$/);
if(x&&m==="GET")return getOne(r,e,N(x[1]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/support$/);
if(x&&m==="POST")return support(r,e,N(x[1]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/demand$/);
if(x&&m==="POST")return addDemand(r,e,N(x[1]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/offer$/);
if(x&&m==="POST")return offer(r,e,N(x[1]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/offer\/(\d+)\/response$/);
if(x&&m==="POST")return offerResponse(r,e,N(x[1]),N(x[2]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/action$/);
if(x&&m==="POST")return action(r,e,N(x[1]));
x=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/mediate$/);
if(x&&m==="POST")return mediate(r,e,N(x[1]));
if(p==="/api/diplomacy/tick"&&m==="POST")return tick(r,e);
return J({success:false,error:"diplomacy_route_not_found"},404);
}catch(err){
console.log("DIPLOMACY",err?.stack||err?.message||err);
return J({success:false,error:err?.message||"diplomacy_error"},500);
}
}
export{diplomacy};
