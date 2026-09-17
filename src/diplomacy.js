import{createWarFromDiplomaticPlay}from"./warcore.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const P=r=>(r.headers.get("authorization")||r.headers.get("x-admin-token")||"").replace(/^Bearer\s+/i,"").trim();
const N=v=>Number(v||0);
const U=v=>String(v||"").trim().toUpperCase();
const NOW=()=>new Date().toISOString();
const clamp=(v,min=0,max=100)=>Math.max(min,Math.min(max,N(v)));
const DB=e=>e.DB;
async function player(r,e){
const t=P(r);
if(!t)return null;
try{
const s=await e.AUTH_KV.get(`session:${t}`);
if(s){
const x=JSON.parse(s);
if(x&&x.player_id){
const p=await DB(e).prepare("SELECT * FROM players WHERE id=?").bind(N(x.player_id)).first();
if(p)return p;
}
}
}catch{}
try{
const q=await DB(e).prepare("SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.token=? LIMIT 1").bind(t).first();
return q||null;
}catch{return null}
}
async function country(e,id){
if(!N(id))return null;
return await DB(e).prepare("SELECT * FROM countries WHERE id=?").bind(N(id)).first();
}
async function schema(e){
const d=DB(e);
await d.batch([
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomacy(
id INTEGER PRIMARY KEY AUTOINCREMENT,
country_a_id INTEGER NOT NULL,
country_b_id INTEGER NOT NULL,
trust REAL DEFAULT 50,
tension REAL DEFAULT 0,
influence_a REAL DEFAULT 0,
influence_b REAL DEFAULT 0,
trade REAL DEFAULT 0,
military_cooperation REAL DEFAULT 0,
economic_dependency REAL DEFAULT 0,
shared_interests REAL DEFAULT 0,
public_opinion REAL DEFAULT 50,
history REAL DEFAULT 50,
last_action TEXT DEFAULT '',
updated_at TEXT
)`),
d.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tw_diplomacy_pair ON tw_diplomacy(country_a_id,country_b_id)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_plays(
id INTEGER PRIMARY KEY AUTOINCREMENT,
crisis_id INTEGER,
initiator_country_id INTEGER NOT NULL,
target_country_id INTEGER NOT NULL,
status TEXT DEFAULT 'OPEN',
demands TEXT DEFAULT '',
concessions TEXT DEFAULT '',
war_support REAL DEFAULT 0,
peace_support REAL DEFAULT 50,
international_interest REAL DEFAULT 0,
escalation REAL DEFAULT 0,
deadline TEXT,
outcome TEXT DEFAULT '',
war_authorized INTEGER DEFAULT 0,
created_at TEXT,
updated_at TEXT
)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_support(
id INTEGER PRIMARY KEY AUTOINCREMENT,
play_id INTEGER NOT NULL,
country_id INTEGER NOT NULL,
side TEXT DEFAULT 'NEUTRAL',
support REAL DEFAULT 0,
interest REAL DEFAULT 0,
created_at TEXT,
updated_at TEXT
)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_actions(
id INTEGER PRIMARY KEY AUTOINCREMENT,
play_id INTEGER NOT NULL,
country_id INTEGER NOT NULL,
action TEXT NOT NULL,
value REAL DEFAULT 0,
created_at TEXT
)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_demands(
id INTEGER PRIMARY KEY AUTOINCREMENT,
play_id INTEGER NOT NULL,
country_id INTEGER NOT NULL,
target_country_id INTEGER,
demand_type TEXT DEFAULT 'GENERAL',
title TEXT DEFAULT '',
description TEXT DEFAULT '',
value REAL DEFAULT 0,
status TEXT DEFAULT 'OPEN',
created_at TEXT
)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_offers(
id INTEGER PRIMARY KEY AUTOINCREMENT,
play_id INTEGER NOT NULL,
country_id INTEGER NOT NULL,
target_country_id INTEGER,
offer_type TEXT DEFAULT 'GENERAL',
title TEXT DEFAULT '',
description TEXT DEFAULT '',
value REAL DEFAULT 0,
status TEXT DEFAULT 'OPEN',
created_at TEXT,
responded_at TEXT
)`),
d.prepare(`CREATE TABLE IF NOT EXISTS tw_diplomatic_events(
id INTEGER PRIMARY KEY AUTOINCREMENT,
play_id INTEGER,
country_id INTEGER,
type TEXT DEFAULT 'EVENT',
title TEXT DEFAULT '',
content TEXT DEFAULT '',
created_at TEXT
)`)
]);
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN concessions TEXT DEFAULT ''").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN escalation REAL DEFAULT 0").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN deadline TEXT").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN outcome TEXT DEFAULT ''").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN war_authorized INTEGER DEFAULT 0").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN created_at TEXT").run()}catch{}
try{await d.prepare("ALTER TABLE tw_diplomatic_plays ADD COLUMN updated_at TEXT").run()}catch{}
}
async function pair(e,a,b){
a=N(a);b=N(b);
if(a>b){const x=a;a=b;b=x}
return[a,b]
}
async function relation(e,a,b){
[a,b]=await pair(e,a,b);
let x=await DB(e).prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1").bind(a,b).first();
if(x)return x;
const t=NOW();
await DB(e).prepare("INSERT INTO tw_diplomacy(country_a_id,country_b_id,trust,tension,influence_a,influence_b,trade,military_cooperation,economic_dependency,shared_interests,public_opinion,history,last_action,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(a,b,50,0,0,0,0,0,0,0,50,50,"",t).run();
return await DB(e).prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1").bind(a,b).first()
}
function calcStatus(r){
const t=N(r.tension);
if(t>=85)return"WAR_THRESHOLD";
if(t>=70)return"CONFRONTATION";
if(t>=55)return"SEVERE_TENSION";
if(t>=40)return"CRISIS";
if(t>=25)return"CONCERN";
return"CALM"
}
function relationView(r,a){
const direct=N(r.country_a_id)===N(a);
return{
id:N(r.id),
country_a_id:N(r.country_a_id),
country_b_id:N(r.country_b_id),
trust:Math.round(N(r.trust)),
tension:Math.round(N(r.tension)),
influence:Math.round(direct?N(r.influence_a):N(r.influence_b)),
trade:Math.round(N(r.trade)),
military_cooperation:Math.round(N(r.military_cooperation)),
economic_dependency:Math.round(N(r.economic_dependency)),
shared_interests:Math.round(N(r.shared_interests)),
public_opinion:Math.round(N(r.public_opinion)),
history:Math.round(N(r.history)),
last_action:r.last_action||"",
updated_at:r.updated_at||"",
status:calcStatus(r)
}
}
function relationFactors(r){
return{
trust:clamp(N(r.trust)),
tension:clamp(N(r.tension)),
influence_a:clamp(N(r.influence_a)),
influence_b:clamp(N(r.influence_b)),
trade:clamp(N(r.trade)),
military_cooperation:clamp(N(r.military_cooperation)),
economic_dependency:clamp(N(r.economic_dependency)),
shared_interests:clamp(N(r.shared_interests)),
public_opinion:clamp(N(r.public_opinion)),
history:clamp(N(r.history))
}
}
async function relationList(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const rows=await DB(e).prepare(`SELECT d.*,a.name country_a_name,b.name country_b_name FROM tw_diplomacy d LEFT JOIN countries a ON a.id=d.country_a_id LEFT JOIN countries b ON b.id=d.country_b_id WHERE d.country_a_id=? OR d.country_b_id=? ORDER BY d.tension DESC,d.updated_at DESC`).bind(N(p.country_id),N(p.country_id)).all();
return J({success:true,relations:(rows.results||[]).map(x=>({...relationView(x,p.country_id),country_a_name:x.country_a_name||"",country_b_name:x.country_b_name||""}))})
}
async function relationAction(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const body=await B(r);
const a=N(p.country_id),b=N(body.target_country_id||body.country_id);
if(!a||!b||a===b)return J({success:false,error:"invalid_countries"},400);
if(!await country(e,b))return J({success:false,error:"country_not_found"},404);
const action=U(body.action);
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
const nv={
trust:clamp(N(rel.trust)+trust),
tension:clamp(N(rel.tension)+tension),
trade:clamp(N(rel.trade)+trade),
military_cooperation:clamp(N(rel.military_cooperation)+mil),
economic_dependency:clamp(N(rel.economic_dependency)+dep),
shared_interests:clamp(N(rel.shared_interests)+shared),
influence:clamp((direct?N(rel.influence_a):N(rel.influence_b))+influence)
};
const now=NOW();
const sets=direct?"trust=?,tension=?,trade=?,military_cooperation=?,economic_dependency=?,shared_interests=?,influence_a=?,last_action=?,updated_at=?":"trust=?,tension=?,trade=?,military_cooperation=?,economic_dependency=?,shared_interests=?,influence_b=?,last_action=?,updated_at=?";
const vals=[nv.trust,nv.tension,nv.trade,nv.military_cooperation,nv.economic_dependency,nv.shared_interests,nv.influence,action,now,N(rel.id)];
await d.prepare(`UPDATE tw_diplomacy SET ${sets} WHERE id=?`).bind(...vals).run();
const nr=await relation(e,a,b);
return J({success:true,action,relation:relationView(nr,a),calculated_status:calcStatus(nr)})
}
async function createPlay(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const b=await B(r),a=N(p.country_id),target=N(b.target_country_id||b.country_id);
if(!a||!target||a===target)return J({success:false,error:"invalid_countries"},400);
if(!await country(e,target))return J({success:false,error:"country_not_found"},404);
const rel=await relation(e,a,target);
if(N(rel.tension)<25&&U(b.force)!=="TRUE")return J({success:false,error:"tension_too_low",tension:N(rel.tension),required:25},400);
const deadline=new Date(Date.now()+Number(b.duration_hours||72)*3600000).toISOString();
const now=NOW();
const crisisId=N(b.crisis_id)||null;
const demands=typeof b.demands==="string"?b.demands:JSON.stringify(b.demands||[]);
const concessions=typeof b.concessions==="string"?b.concessions:JSON.stringify(b.concessions||[]);
const x=await DB(e).prepare(`INSERT INTO tw_diplomatic_plays(crisis_id,initiator_country_id,target_country_id,status,demands,concessions,war_support,peace_support,international_interest,escalation,deadline,outcome,war_authorized,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crisisId,a,target,"OPEN",demands,concessions,Math.max(10,N(b.war_support)||10),50,0,N(rel.tension),deadline,"",0,now,now).run();
const id=x.meta?.last_row_id||x.last_row_id||0;
await DB(e).prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),a,"PLAY_CREATED","بازی دیپلماتیک آغاز شد",`کشور ${a} یک بازی دیپلماتیک علیه کشور ${target} آغاز کرد.`,now).run();
await recalcPlay(e,id);
return J({success:true,play:await getPlayObject(e,id)})
}
async function getPlayObject(e,id){
const d=DB(e);
const pl=await d.prepare(`SELECT p.*,a.name initiator_name,b.name target_name FROM tw_diplomatic_plays p LEFT JOIN countries a ON a.id=p.initiator_country_id LEFT JOIN countries b ON b.id=p.target_country_id WHERE p.id=?`).bind(N(id)).first();
if(!pl)return null;
const [support,demands,offers,actions,events]=await Promise.all([
d.prepare("SELECT s.*,c.name country_name FROM tw_diplomatic_support s LEFT JOIN countries c ON c.id=s.country_id WHERE s.play_id=? ORDER BY s.support DESC").bind(N(id)).all(),
d.prepare("SELECT * FROM tw_diplomatic_demands WHERE play_id=? ORDER BY id DESC").bind(N(id)).all(),
d.prepare("SELECT * FROM tw_diplomatic_offers WHERE play_id=? ORDER BY id DESC").bind(N(id)).all(),
d.prepare("SELECT * FROM tw_diplomatic_actions WHERE play_id=? ORDER BY id DESC").bind(N(id)).all(),
d.prepare("SELECT * FROM tw_diplomatic_events WHERE play_id=? ORDER BY id DESC LIMIT 50").bind(N(id)).all()
]);
return{...pl,id:N(pl.id),crisis_id:N(pl.crisis_id),initiator_country_id:N(pl.initiator_country_id),target_country_id:N(pl.target_country_id),war_support:N(pl.war_support),peace_support:N(pl.peace_support),international_interest:N(pl.international_interest),escalation:N(pl.escalation),war_authorized:N(pl.war_authorized),support:support.results||[],demands:demands.results||[],offers:offers.results||[],actions:actions.results||[],events:events.results||[]}
}
async function getPlay(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const x=await getPlayObject(e,id);
if(!x)return J({success:false,error:"play_not_found"},404);
return J({success:true,play:x})
}
async function support(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const b=await B(r),d=DB(e),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
if(U(pl.status)!=="OPEN")return J({success:false,error:"play_closed"},400);
const side=U(b.side||"NEUTRAL");
if(!["INITIATOR","TARGET","NEUTRAL"].includes(side))return J({success:false,error:"invalid_side"},400);
const val=clamp(b.support??b.value??50);
const interest=clamp(b.interest??50);
const old=await d.prepare("SELECT id FROM tw_diplomatic_support WHERE play_id=? AND country_id=?").bind(N(id),N(p.country_id)).first();
if(old)await d.prepare("UPDATE tw_diplomatic_support SET side=?,support=?,interest=?,updated_at=? WHERE id=?").bind(side,val,interest,NOW(),N(old.id)).run();
else await d.prepare("INSERT INTO tw_diplomatic_support(play_id,country_id,side,support,interest,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(N(id),N(p.country_id),side,val,interest,NOW(),NOW()).run();
await recalcPlay(e,id);
return J({success:true,play:await getPlayObject(e,id)})
}
async function addDemand(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),b=await B(r),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
if(N(p.country_id)!==N(pl.initiator_country_id))return J({success:false,error:"not_initiator"},403);
const type=U(b.demand_type||b.type||"GENERAL");
const title=String(b.title||b.name||"درخواست دیپلماتیک");
const description=String(b.description||b.content||"");
const value=N(b.value);
const x=await d.prepare("INSERT INTO tw_diplomatic_demands(play_id,country_id,target_country_id,demand_type,title,description,value,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(N(id),N(p.country_id),N(pl.target_country_id),type,title,description,value,"OPEN",NOW()).run();
return J({success:true,demand_id:x.meta?.last_row_id||x.last_row_id||0})
}
async function offer(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),b=await B(r),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
const allowed=N(p.country_id)===N(pl.initiator_country_id)||N(p.country_id)===N(pl.target_country_id);
if(!allowed)return J({success:false,error:"not_participant"},403);
const x=await d.prepare("INSERT INTO tw_diplomatic_offers(play_id,country_id,target_country_id,offer_type,title,description,value,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(N(id),N(p.country_id),N(p.country_id)===N(pl.initiator_country_id)?N(pl.target_country_id):N(pl.initiator_country_id),U(b.offer_type||b.type||"GENERAL"),String(b.title||"پیشنهاد مذاکره"),String(b.description||b.content||""),N(b.value),"OPEN",NOW()).run();
return J({success:true,offer_id:x.meta?.last_row_id||x.last_row_id||0})
                             }
async function offerResponse(r,e,id,oid){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),b=await B(r);
const pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
const o=await d.prepare("SELECT * FROM tw_diplomatic_offers WHERE id=? AND play_id=?").bind(N(oid),N(id)).first();
if(!o)return J({success:false,error:"offer_not_found"},404);
if(N(p.country_id)!==N(o.target_country_id))return J({success:false,error:"not_offer_target"},403);
const response=U(b.response||b.status);
if(!["ACCEPT","REJECT","PARTIAL","COUNTER"].includes(response))return J({success:false,error:"invalid_response"},400);
const now=NOW();
await d.prepare("UPDATE tw_diplomatic_offers SET status=?,responded_at=? WHERE id=?").bind(response,now,N(oid)).run();
await d.prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),N(p.country_id),"OFFER_RESPONSE","پاسخ به پیشنهاد",`پیشنهاد #${oid} با وضعیت ${response} پاسخ داده شد.`,now).run();
if(response==="ACCEPT"){
await d.prepare("UPDATE tw_diplomatic_plays SET peace_support=?,escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.peace_support)+10),clamp(N(pl.escalation)-10),now,N(id)).run();
}else if(response==="REJECT"){
await d.prepare("UPDATE tw_diplomatic_plays SET war_support=?,escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.war_support)+5),clamp(N(pl.escalation)+5),now,N(id)).run();
}else if(response==="PARTIAL"){
await d.prepare("UPDATE tw_diplomatic_plays SET peace_support=?,war_support=?,escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.peace_support)+5),clamp(N(pl.war_support)-2),clamp(N(pl.escalation)-3),now,N(id)).run();
}else{
await d.prepare("UPDATE tw_diplomatic_plays SET escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.escalation)+3),now,N(id)).run();
}
return J({success:true,response,offer:await d.prepare("SELECT * FROM tw_diplomatic_offers WHERE id=?").bind(N(oid)).first(),play:await getPlayObject(e,id)})
}
async function action(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),b=await B(r),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
const actionType=U(b.action||b.type);
const valid=["NEGOTIATE","CONCEDE","PRESSURE","MEDIATE","ESCALATE","DEESCALATE","PUBLIC_CAMPAIGN","SECURITY_GUARANTEE","ECONOMIC_PRESSURE"];
if(!valid.includes(actionType))return J({success:false,error:"invalid_action"},400);
const part=N(p.country_id)===N(pl.initiator_country_id)||N(p.country_id)===N(pl.target_country_id);
if(!part)return J({success:false,error:"not_participant"},403);
let war=0,peace=0,esc=0;
if(actionType==="NEGOTIATE"){peace=5;esc=-4}
if(actionType==="CONCEDE"){peace=8;war=-3;esc=-7}
if(actionType==="PRESSURE"){war=5;esc=6}
if(actionType==="MEDIATE"){peace=7;esc=-8}
if(actionType==="ESCALATE"){war=8;esc=10}
if(actionType==="DEESCALATE"){peace=6;esc=-10}
if(actionType==="PUBLIC_CAMPAIGN"){war=4;esc=4}
if(actionType==="SECURITY_GUARANTEE"){peace=3;esc=-2}
if(actionType==="ECONOMIC_PRESSURE"){war=5;esc=7}
const now=NOW();
await d.prepare("INSERT INTO tw_diplomatic_actions(play_id,country_id,action,value,created_at) VALUES(?,?,?,?,?)").bind(N(id),N(p.country_id),actionType,N(b.value)||1,now).run();
await d.prepare("UPDATE tw_diplomatic_plays SET war_support=?,peace_support=?,escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.war_support)+war),clamp(N(pl.peace_support)+peace),clamp(N(pl.escalation)+esc),now,N(id)).run();
await d.prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),N(p.country_id),"ACTION","اقدام دیپلماتیک",`اقدام ${actionType} در بازی دیپلماتیک انجام شد.`,now).run();
await recalcPlay(e,id);
return J({success:true,action:actionType,play:await getPlayObject(e,id)})
}
async function mediate(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),b=await B(r),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
if(N(p.country_id)===N(pl.initiator_country_id)||N(p.country_id)===N(pl.target_country_id))return J({success:false,error:"participant_cannot_mediate"},403);
const now=NOW();
await d.prepare("INSERT INTO tw_diplomatic_support(play_id,country_id,side,support,interest,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(N(id),N(p.country_id),"NEUTRAL",0,70,now,now).run();
await d.prepare("INSERT INTO tw_diplomatic_actions(play_id,country_id,action,value,created_at) VALUES(?,?,?,?,?)").bind(N(id),N(p.country_id),"MEDIATE",10,now).run();
await d.prepare("UPDATE tw_diplomatic_plays SET peace_support=?,escalation=?,updated_at=? WHERE id=?").bind(clamp(N(pl.peace_support)+8),clamp(N(pl.escalation)-8),now,N(id)).run();
await d.prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),N(p.country_id),"MEDIATION","میانجی‌گری بین‌المللی","یک کشور ثالث برای کاهش تنش وارد روند میانجی‌گری شد.",now).run();
await recalcPlay(e,id);
return J({success:true,play:await getPlayObject(e,id)})
}
async function recalcPlay(e,id){
const d=DB(e);
const pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return null;
const rows=await d.prepare("SELECT * FROM tw_diplomatic_support WHERE play_id=?").bind(N(id)).all();
let ai=0,at=0,interest=0,count=0;
for(const s of rows.results||[]){
const side=U(s.side);
if(side==="INITIATOR")ai+=N(s.support);
if(side==="TARGET")at+=N(s.support);
interest+=N(s.interest);
count++;
}
const balance=clamp(50+(ai-at)*.25);
const international=clamp(count?Math.round(interest/count):0);
const warSupport=clamp(N(pl.war_support)+(balance-50)*.05);
const peaceSupport=clamp(N(pl.peace_support)+(50-balance)*.05);
await d.prepare("UPDATE tw_diplomatic_plays SET war_support=?,peace_support=?,international_interest=?,updated_at=? WHERE id=?").bind(warSupport,peaceSupport,international,NOW(),N(id)).run();
return{balance,international,war_support:warSupport,peace_support:peaceSupport}
}
async function resolvePlay(r,e,id){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),pl=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
if(!pl)return J({success:false,error:"play_not_found"},404);
const allowed=N(p.country_id)===N(pl.initiator_country_id)||N(p.country_id)===N(pl.target_country_id);
if(!allowed)return J({success:false,error:"not_participant"},403);
if(U(pl.status)!=="OPEN")return J({success:false,error:"play_closed"},400);
let outcome="FROZEN_CRISIS";
if(N(pl.peace_support)>=65&&N(pl.peace_support)>N(pl.war_support))outcome="AGREEMENT";
else if(N(pl.war_support)>=70&&N(pl.war_support)>N(pl.peace_support))outcome="WAR";
const status=outcome==="WAR"?"WAR_AUTHORIZED":"RESOLVED";
const authorized=outcome==="WAR"?1:0;
const now=NOW();
await d.prepare("UPDATE tw_diplomatic_plays SET status=?,outcome=?,war_authorized=?,updated_at=? WHERE id=?").bind(status,outcome,authorized,now,N(id)).run();
await d.prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),N(p.country_id),"RESOLVED","نتیجه بازی دیپلماتیک",`نتیجه نهایی: ${outcome}`,now).run();
return J({success:true,outcome,war_authorized:authorized,play:await getPlayObject(e,id)})
}
async function authorizeWar(e,id){
 const db=DB(e),p=await player(e);
 if(!db)return J({success:false,error:"اتصال دیتابیس برقرار نیست"},500);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const pid=N(id);
 if(!pid)return J({success:false,error:"شناسه بازی دیپلماتیک نامعتبر است"},400);
 const pl=await getPlayObject(db,pid);
 if(!pl)return J({success:false,error:"بازی دیپلماتیک پیدا نشد"},404);
 const initiator=N(pl.initiator_country_id||pl.attacker_country_id||pl.country_a_id||pl.country_id);
 const target=N(pl.target_country_id||pl.defender_country_id||pl.country_b_id||pl.target_id);
 if(!initiator||!target)return J({success:false,error:"طرف‌های بازی دیپلماتیک مشخص نیستند"},400);
 if(N(p.country_id)!==initiator)return J({success:false,error:"فقط کشور آغازکننده می‌تواند جنگ را مجاز کند"},403);
 const status=T(pl.status);
 if(["WAR_AUTHORIZED","WAR"].includes(status)){
  const existing=await db.prepare(`SELECT * FROM tw_wars WHERE diplomatic_play_id=? ORDER BY id DESC LIMIT 1`).bind(pid).first().catch(()=>null);
  if(existing)return J({success:true,already_authorized:true,war_id:N(existing.id),status:existing.status,diplomatic_play_id:pid,war:existing});
 }
 const ws=N(pl.war_support);
 const esc=N(pl.escalation);
 if(ws<60)return J({success:false,error:"حمایت جنگی هنوز برای آغاز جنگ کافی نیست",code:"WAR_SUPPORT_TOO_LOW",war_support:ws,required:60},400);
 if(esc<50)return J({success:false,error:"تنش هنوز برای آغاز جنگ کافی نیست",code:"ESCALATION_TOO_LOW",escalation:esc,required:50},400);
 const relation=await db.prepare(`SELECT * FROM tw_diplomacy WHERE ((country_a_id=? AND country_b_id=?) OR (country_a_id=? AND country_b_id=?)) LIMIT 1`).bind(initiator,target,target,initiator).first().catch(()=>null);
 const tension=N(relation?.tension);
 if(tension<40)return J({success:false,error:"تنش میان دو کشور هنوز به سطح لازم نرسیده است",code:"TENSION_TOO_LOW",tension,required:40},400);
 await db.prepare(`UPDATE tw_diplomatic_plays SET status='WAR_AUTHORIZED',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(pid).run();
 await db.prepare(`INSERT INTO tw_diplomatic_events(play_id,actor_country_id,type,data,created_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)`).bind(pid,N(p.country_id),"WAR_AUTHORIZED",JSON.stringify({war_support:ws,escalation:esc,tension})).run().catch(()=>{});
 const core=await createWarFromDiplomaticPlay(e,pid,{player_id:N(p.id),crisis_id:N(pl.crisis_id||pl.origin_crisis_id||0)||null});
 if(!core?.success){
  await db.prepare(`UPDATE tw_diplomatic_plays SET status='WAR_AUTHORIZATION_FAILED',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(pid).run().catch(()=>{});
  return J({success:false,error:core?.error||"War Core نتوانست جنگ را ایجاد کند",code:core?.code||"WAR_CORE_FAILED",war_core:core},500);
 }
 await db.prepare(`UPDATE tw_diplomatic_plays SET status='WAR_ACTIVE',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(pid).run().catch(()=>{});
 return J({
  success:true,
  authorized:true,
  war_created:true,
  war_id:N(core.war_id),
  diplomatic_play_id:pid,
  crisis_id:core.crisis_id||null,
  status:"WAR_ACTIVE",
  attacker_country_id:N(core.attacker_country_id),
  defender_country_id:N(core.defender_country_id),
  target_region_id:N(core.region_id),
  war:core.war||null
 });
}
async function dpEvent(e,id,type,countryId,title,content){
await schema(e);
await DB(e).prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,created_at) VALUES(?,?,?,?,?,?)").bind(N(id),N(countryId)||null,U(type||"EVENT"),title||"رویداد دیپلماتیک",content||"",NOW()).run();
}
async function listPlays(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),rows=await d.prepare(`SELECT p.*,a.name initiator_name,b.name target_name FROM tw_diplomatic_plays p LEFT JOIN countries a ON a.id=p.initiator_country_id LEFT JOIN countries b ON b.id=p.target_country_id ORDER BY CASE WHEN p.status='OPEN' THEN 0 ELSE 1 END,p.updated_at DESC LIMIT 100`).all();
return J({success:true,plays:(rows.results||[]).map(x=>({...x,id:N(x.id),crisis_id:N(x.crisis_id),initiator_country_id:N(x.initiator_country_id),target_country_id:N(x.target_country_id),war_support:N(x.war_support),peace_support:N(x.peace_support),international_interest:N(x.international_interest),escalation:N(x.escalation),war_authorized:N(x.war_authorized)}))})
}
async function countries(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
const rows=await DB(e).prepare("SELECT id,name,code,flag FROM countries ORDER BY name").all();
return J({success:true,countries:rows.results||[]})
}
async function tick(r,e){
const p=await player(r,e);
if(!p)return J({success:false,error:"unauthorized"},401);
await schema(e);
const d=DB(e),rows=await d.prepare("SELECT * FROM tw_diplomatic_plays WHERE status='OPEN' ORDER BY id ASC LIMIT 100").all();
const changed=[];
for(const pl of rows.results||[]){
const rel=await relation(e,N(pl.initiator_country_id),N(pl.target_country_id));
let tension=N(rel.tension);
let esc=N(pl.escalation);
let war=N(pl.war_support);
let peace=N(pl.peace_support);
if(tension>=40)esc=clamp(esc+1);
if(tension>=55)war=clamp(war+1);
if(tension<25)peace=clamp(peace+1);
if(tension>=70)war=clamp(war+2);
const expired=pl.deadline&&new Date(pl.deadline).getTime()<=Date.now();
let status=pl.status,outcome=pl.outcome||"",authorized=N(pl.war_authorized);
if(expired){
if(war>=70&&esc>=50){
status="WAR_AUTHORIZED";
outcome="WAR";
authorized=1;
}else if(peace>=65){
status="RESOLVED";
outcome="AGREEMENT";
}else{
status="FROZEN";
outcome="FROZEN_CRISIS";
}
}
await d.prepare("UPDATE tw_diplomatic_plays SET war_support=?,peace_support=?,escalation=?,status=?,outcome=?,war_authorized=?,updated_at=? WHERE id=?").bind(war,peace,esc,status,outcome,authorized,NOW(),N(pl.id)).run();
if(status!=="OPEN")await dpEvent(e,N(pl.id),"TICK",N(p.country_id),"تغییر وضعیت دیپلماتیک",`بازی دیپلماتیک به وضعیت ${status} رسید.`);
changed.push({id:N(pl.id),status,outcome,war_authorized:authorized});
}
return J({success:true,changed})
}
async function diplomacy(r,e){
const url=new URL(r.url);
const p=url.pathname.replace(/\/+$/,"");
const method=U(r.method);
await schema(e);
if(p==="/api/diplomacy"&&method==="GET")return relationList(r,e);
if(p==="/api/diplomacy"&&method==="POST")return relationAction(r,e);
if(p==="/api/diplomacy/countries"&&method==="GET")return countries(r,e);
if(p==="/api/diplomacy/plays"&&method==="GET")return listPlays(r,e);
if(p==="/api/diplomacy/plays"&&method==="POST")return createPlay(r,e);
let m=p.match(/^\/api\/diplomacy\/plays\/(\d+)$/);
if(m&&method==="GET")return getPlay(r,e,N(m[1]));
if(m&&method==="POST")return resolvePlay(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/support$/);
if(m&&method==="POST")return support(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/demand$/);
if(m&&method==="POST")return addDemand(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/offer$/);
if(m&&method==="POST")return offer(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/offer\/(\d+)\/response$/);
if(m&&method==="POST")return offerResponse(r,e,N(m[1]),N(m[2]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/action$/);
if(m&&method==="POST")return action(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/mediate$/);
if(m&&method==="POST")return mediate(r,e,N(m[1]));
m=p.match(/^\/api\/diplomacy\/plays\/(\d+)\/authorize-war$/);
if(m&&method==="POST")return authorizeWar(r,e,N(m[1]));
if(p==="/api/diplomacy/tick"&&method==="POST")return tick(r,e);
return J({success:false,error:"not_found"},404)
}
export{diplomacy,relation,relationView,calcStatus}
