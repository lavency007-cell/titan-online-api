import {newsFromEvent} from "./news.js";

function J(d,s=200){
return new Response(JSON.stringify(d),{
status:s,
headers:{
"content-type":"application/json;charset=UTF-8",
"cache-control":"no-store",
"access-control-allow-origin":"*",
"access-control-allow-methods":"GET,POST,OPTIONS",
"access-control-allow-headers":"Content-Type,Authorization,X-Auth-Token,X-Token,X-Player-ID"
}
});
}

async function B(r){
try{return await r.json()}catch{return{}}
}

function T(r){
const a=
r.headers.get("Authorization")||
r.headers.get("X-Auth-Token")||
r.headers.get("X-Token")||
r.headers.get("X-Player-ID")||
"";
return a.replace(/^Bearer\s+/i,"").trim()||null;
}

function N(v,d=0){
const x=Number(v);
return Number.isFinite(x)?x:d;
}

function C(v,a,b){
return Math.max(a,Math.min(b,v));
}

function A(w){
return w&&[
"ACTIVE",
"PREPARATION",
"CEASEFIRE",
"NEGOTIATION"
].includes(String(w.status||"").toUpperCase());
}

function JSONSAFE(v,d={}){
try{
return typeof v==="string"?JSON.parse(v):v||d;
}catch{
return d;
}
}

function NOW(){
return Date.now();
}

function OPDURATION(type){
return{
MISSILE:60,
SUBMARINE:120,
AIR:45,
GROUND:90,
OFFENSIVE:90,
DEFENSIVE:60,
RECON:30,
SUPPORT:60,
LOGISTICS:90,
INTELLIGENCE:30,
ECONOMIC:60,
COUNTER:75
}[String(type||"").toUpperCase()]||60;
}

function OPBASE(type){
return{
MISSILE:30,
SUBMARINE:28,
AIR:25,
GROUND:27,
OFFENSIVE:25,
DEFENSIVE:20,
RECON:12,
SUPPORT:16,
LOGISTICS:14,
INTELLIGENCE:15,
ECONOMIC:13,
COUNTER:22
}[String(type||"").toUpperCase()]||15;
}

function OPSTATUS(type){
return{
MISSILE:"در مسیر",
SUBMARINE:"در حال نزدیک شدن",
AIR:"در مسیر هوایی",
GROUND:"در حال پیشروی",
OFFENSIVE:"در حال عملیات",
DEFENSIVE:"در حال دفاع",
RECON:"در حال شناسایی",
SUPPORT:"در حال پشتیبانی",
LOGISTICS:"در حال انتقال تدارکات",
INTELLIGENCE:"در حال جمع‌آوری اطلاعات",
ECONOMIC:"در حال فشار اقتصادی",
COUNTER:"در حال ضدعملیات"
}[String(type||"").toUpperCase()]||"در حال عملیات";
}

async function P(r,e){
const t=T(r);

if(t){
try{
if(e.AUTH_KV){
const x=await e.AUTH_KV.get(`session:${t}`);
if(x){
const s=JSON.parse(x);
if(s?.player_id){
const p=await e.DB.prepare(
"SELECT * FROM players WHERE id=? LIMIT 1"
).bind(N(s.player_id)).first();
if(p)return p;
}
}
}
}catch{}

try{
const x=await e.DB.prepare(
"PRAGMA table_info(player_sessions)"
).all();

const c=(x.results||[]).map(v=>String(v.name));

for(const k of["token","session_token","access_token"]){
if(c.includes(k)){
const p=await e.DB.prepare(
`SELECT p.* FROM player_sessions s
JOIN players p ON p.id=s.player_id
WHERE s.${k}=?
LIMIT 1`
).bind(t).first();

if(p)return p;
}
}
}catch{}
}

const u=new URL(r.url);

const tid=
u.searchParams.get("telegram_id")||
u.searchParams.get("telegramId");

if(tid){
try{
const p=await e.DB.prepare(
"SELECT * FROM players WHERE telegram_id=? LIMIT 1"
).bind(tid).first();

if(p)return p;
}catch{}
}

const pid=
u.searchParams.get("player_id")||
u.searchParams.get("playerId");

if(pid){
try{
const p=await e.DB.prepare(
"SELECT * FROM players WHERE id=? LIMIT 1"
).bind(N(pid)).first();

if(p)return p;
}catch{}
}

return null;
}

async function W(e,id){
try{
return await e.DB.prepare(
"SELECT * FROM tw_wars WHERE id=? LIMIT 1"
).bind(N(id)).first();
}catch{
return null;
}
}

async function K(e,id){
try{
return await e.DB.prepare(
"SELECT * FROM countries WHERE id=? LIMIT 1"
).bind(N(id)).first();
}catch{
return null;
}
}

async function COL(e,t){
try{
const x=await e.DB.prepare(
`PRAGMA table_info(${t})`
).all();

return(x.results||[]).map(v=>String(v.name));
}catch{
return[];
}
}

function HC(c,x){
return c.includes(x);
}

async function EV(e,w,o={}){
try{

await e.DB.prepare(
"INSERT INTO tw_war_events(war_id,front_id,player_id,country_id,event_type,title,message,importance,data) VALUES(?,?,?,?,?,?,?,?,?)"
)
.bind(
N(w),
o.front_id??null,
o.player_id??null,
o.country_id??null,
o.event_type||"WAR_EVENT",
o.title||"رویداد جنگی",
o.message||"",
N(o.importance,1),
JSON.stringify(o.data||{})
)
.run();

try{

await newsFromEvent(e,{
war_id:N(w),
front_id:o.front_id??null,
player_id:o.player_id??null,
country_id:o.country_id??null,
event_type:o.event_type||"WAR_EVENT",
title:o.title||"رویداد جنگی",
message:o.message||"",
importance:N(o.importance,1),
data:o.data||{}
});

}catch(newsError){

console.log(
"WAR_NEWS",
String(newsError?.message||newsError)
);

}

}catch(err){

console.log(
"WAR_EVENT",
String(err?.message||err)
);

}
}

function PAIR(a,b){
return N(a)<N(b)
?[N(a),N(b)]
:[N(b),N(a)];
}

async function DR(e,a,b){
const [x,y]=PAIR(a,b);

try{
return await e.DB.prepare(
"SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1"
).bind(x,y).first();
}catch{
return null;
}
}

async function UD(e,a,b,relation="HOSTILE",tension=100){
const [x,y]=PAIR(a,b);

try{

const old=await DR(e,x,y);

if(old){

await e.DB.prepare(
"UPDATE tw_diplomacy SET relation=?,tension=?,updated_at=CURRENT_TIMESTAMP WHERE country_a_id=? AND country_b_id=?"
)
.bind(
relation,
C(tension,0,100),
x,
y
)
.run();

}else{

await e.DB.prepare(
"INSERT INTO tw_diplomacy(country_a_id,country_b_id,relation,tension) VALUES(?,?,?,?)"
)
.bind(
x,
y,
relation,
C(tension,0,100)
)
.run();

}

return await DR(e,x,y);

}catch(err){

console.log(
"WAR_DIPLOMACY",
String(err?.message||err)
);

return null;
}
}

async function COUNTRY_ALLIANCE(e,c){
try{
return await e.DB.prepare(
`SELECT
m.alliance_id,
a.name,
a.tag,
a.description,
a.leader_player_id,
a.max_members,
a.status
FROM tw_alliance_members m
JOIN tw_alliances a ON a.id=m.alliance_id
JOIN players p ON p.id=m.player_id
WHERE p.country_id=?
AND a.status='ACTIVE'
ORDER BY m.id
LIMIT 1`
).bind(N(c)).first();
}catch{
return null;
}
}

async function ALLIANCE_SIDE(e,playerCountry,w){
const own=await COUNTRY_ALLIANCE(e,playerCountry);

if(!own)return null;

const aa=await COUNTRY_ALLIANCE(
e,
w.attacker_country_id
);

const da=await COUNTRY_ALLIANCE(
e,
w.defender_country_id
);

if(
aa&&
N(aa.alliance_id)===N(own.alliance_id)
){
return{
side:"ATTACKER",
alliance:own,
mainCountry:N(w.attacker_country_id)
};
}

if(
da&&
N(da.alliance_id)===N(own.alliance_id)
){
return{
side:"DEFENDER",
alliance:own,
mainCountry:N(w.defender_country_id)
};
}

return null;
}

async function SI(e,w,c){
try{
await e.DB.prepare(
"INSERT OR IGNORE INTO tw_war_scores(war_id,country_id) VALUES(?,?)"
)
.bind(
N(w),
N(c)
)
.run();
}catch{}
}

async function GS(e,w,c){
await SI(e,w,c);

try{
return await e.DB.prepare(
"SELECT * FROM tw_war_scores WHERE war_id=? AND country_id=? LIMIT 1"
)
.bind(
N(w),
N(c)
)
.first();
}catch{
return null;
}
}

async function US(e,w,c,x={}){
await SI(e,w,c);

const q=[
"war_score",
"military_score",
"defensive_score",
"operation_score",
"objective_score",
"support_score",
"momentum",
"economy_power",
"logistics_power",
"technology_power",
"stability",
"supply"
];

const s=[];
const v=[];

for(const k of q){

if(x[k]!==undefined){

s.push(`${k}=?`);
v.push(N(x[k]));

}
}

if(!s.length)return;

s.push("updated_at=CURRENT_TIMESTAMP");

v.push(
N(w),
N(c)
);

try{

await e.DB.prepare(
`UPDATE tw_war_scores
SET ${s.join(",")}
WHERE war_id=? AND country_id=?`
)
.bind(...v)
.run();

}catch(err){

console.log(
"WAR_SCORE",
String(err?.message||err)
);

}
}

async function FI(e,w){
try{

const x=await e.DB.prepare(
"SELECT COUNT(*) c FROM tw_war_fronts WHERE war_id=?"
)
.bind(N(w))
.first();

if(N(x?.c)>0)return;

await e.DB.prepare(
"INSERT INTO tw_war_fronts(war_id,name,code,attacker_control,defender_control,momentum,pressure,stability,supply,activity,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)"
)
.bind(
N(w),
"جبهه اصلی",
"MAIN",
50,
50,
50,
50,
100,
100,
0,
"ACTIVE"
)
.run();

}catch(err){

console.log(
"WAR_FRONT",
String(err?.message||err)
);

}
}

async function OI(e,w){
try{

const x=await e.DB.prepare(
"SELECT COUNT(*) c FROM tw_war_objectives WHERE war_id=?"
)
.bind(N(w))
.first();

if(N(x?.c)>0)return;

await e.DB.prepare(
"INSERT INTO tw_war_objectives(war_id,title,description,type,target_value,current_value,reward_score,status) VALUES(?,?,?,?,?,?,?,?)"
)
.bind(
N(w),
"برتری استراتژیک",
"کسب امتیاز جنگی و حفظ فشار استراتژیک",
"PRIMARY",
100,
0,
100,
"ACTIVE"
)
.run();

}catch(err){

console.log(
"WAR_OBJECTIVE",
String(err?.message||err)
);

}
}

async function CI(e,w,p,role="COMMANDER"){
try{

await e.DB.prepare(
"INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,?)"
)
.bind(
N(w),
N(p.id),
N(p.country_id),
role
)
.run();

await e.DB.prepare(
"UPDATE tw_war_commanders SET status='ACTIVE',last_active_at=CURRENT_TIMESTAMP WHERE war_id=? AND player_id=?"
)
.bind(
N(w),
N(p.id)
)
.run();

}catch(err){

console.log(
"WAR_COMMANDER",
String(err?.message||err)
);

}
}

async function EI(e,w){
if(!w)return;

await FI(e,w.id);
await OI(e,w.id);

await SI(
e,
w.id,
w.attacker_country_id
);

await SI(
e,
w.id,
w.defender_country_id
);
}

async function LW(e){
try{

const x=await e.DB.prepare(
"SELECT * FROM tw_wars ORDER BY id DESC LIMIT 50"
).all();

const wars=x.results||[];

for(const w of wars){

w.attacker_alliance=
await COUNTRY_ALLIANCE(
e,
w.attacker_country_id
);

w.defender_alliance=
await COUNTRY_ALLIANCE(
e,
w.defender_country_id
);

w.attacker=
await K(e,w.attacker_country_id);

w.defender=
await K(e,w.defender_country_id);

}

return J({
success:true,
wars
});

}catch(err){

return J({
success:false,
error:String(err?.message||err)
},500);

}
}

async function RESOLVE_OPERATION(e,op,w){
if(!op||String(op.status||"").toUpperCase()!=="PENDING"){
return{
resolved:false,
operation:op
};
}

const meta=JSONSAFE(op.metadata,{});
const resolveAt=N(meta.resolve_at,0);

if(!resolveAt||NOW()<resolveAt){
return{
resolved:false,
operation:op
};
}

const playerId=N(op.player_id);
const countryId=N(op.country_id);
const frontId=N(op.front_id);
const type=String(op.type||"OFFENSIVE").toUpperCase();
const side=meta.side||"ATTACKER";

const my=await GS(
e,
w.id,
countryId
);

const enemyCountry=
side==="ATTACKER"
?N(w.defender_country_id)
:N(w.attacker_country_id);

const enemy=await GS(
e,
w.id,
enemyCountry
);

const f=await e.DB.prepare(
"SELECT * FROM tw_war_fronts WHERE id=? LIMIT 1"
)
.bind(frontId)
.first();

if(!f){

await e.DB.prepare(
"UPDATE tw_war_operations SET status='FAILED',completed_at=CURRENT_TIMESTAMP,result=?,metadata=? WHERE id=?"
)
.bind(
"NO_FRONT",
JSON.stringify({
...meta,
resolved_at:NOW()
}),
N(op.id)
)
.run();

return{
resolved:true,
result:"NO_FRONT"
};
}

const power=N(op.power,15);
const sc=Math.max(
2,
N(op.score_change,Math.max(2,Math.round(power/4)))
);

const mc=Math.max(
1,
N(op.momentum_change,1)
);

const supplyCost=N(op.supply_cost,0);
const currentSupply=N(my?.supply,100);
const currentStability=N(my?.stability,100);
const currentMomentum=N(my?.momentum,50);

const enemyMomentum=N(
enemy?.momentum,
50
);

const delta=side==="ATTACKER"?mc:-mc;

const ac=C(
N(f.attacker_control,50)+delta,
0,
100
);

const dc=100-ac;

await US(
e,
w.id,
countryId,
{
war_score:N(my?.war_score)+sc,
military_score:
N(my?.military_score)+
(
type==="OFFENSIVE"||
type==="COUNTER"||
type==="MISSILE"||
type==="AIR"||
type==="GROUND"||
type==="SUBMARINE"
?sc
:0
),
defensive_score:
N(my?.defensive_score)+
(type==="DEFENSIVE"?sc:0),
operation_score:
N(my?.operation_score)+sc,
support_score:
N(my?.support_score)+
(type==="SUPPORT"?sc:0),
momentum:C(
currentMomentum+mc,
0,
100
),
supply:C(
currentSupply-supplyCost,
0,
100
),
stability:C(
currentStability-
(type==="ECONOMIC"?2:0),
0,
100
)
}
);

await US(
e,
w.id,
enemyCountry,
{
momentum:C(
enemyMomentum-
Math.max(
1,
Math.round(mc*.5)
),
0,
100
)
}
);

await e.DB.prepare(
"UPDATE tw_war_fronts SET attacker_control=?,defender_control=?,momentum=?,pressure=?,activity=activity+1,updated_at=CURRENT_TIMESTAMP WHERE id=?"
)
.bind(
ac,
dc,
C(
50+(ac-50),
0,
100
),
C(
50+Math.abs(ac-50),
0,
100
),
frontId
)
.run();

await e.DB.prepare(
"UPDATE tw_war_commanders SET contribution=contribution+?,war_score=war_score+?,operations_count=operations_count+1,successful_operations=successful_operations+1,last_active_at=CURRENT_TIMESTAMP WHERE war_id=? AND player_id=?"
)
.bind(
sc,
sc,
N(w.id),
playerId
)
.run();

await e.DB.prepare(
"UPDATE tw_war_objectives SET current_value=MIN(target_value,current_value+?),status=CASE WHEN current_value+?>=target_value THEN 'COMPLETED' ELSE status END,completed_at=CASE WHEN current_value+?>=target_value THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE war_id=? AND status='ACTIVE'"
)
.bind(
sc,
sc,
sc,
N(w.id)
)
.run();

const resultText=
type==="MISSILE"
?"اصابت موفقیت‌آمیز عملیات موشکی"
:type==="SUBMARINE"
?"عملیات زیردریایی با موفقیت به مرحله نهایی رسید"
:type==="AIR"
?"عملیات هوایی با موفقیت تکمیل شد"
:type==="GROUND"
?"پیشروی زمینی با موفقیت تکمیل شد"
:"عملیات با موفقیت تکمیل شد";

await e.DB.prepare(
"UPDATE tw_war_operations SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP,result=?,metadata=? WHERE id=?"
)
.bind(
"SUCCESS",
JSON.stringify({
...meta,
resolved_at:NOW(),
result:"SUCCESS"
}),
N(op.id)
)
.run();

await EV(
e,
w.id,
{
front_id:frontId,
player_id:playerId,
country_id:countryId,
event_type:"OPERATION_COMPLETED",
title:"عملیات به مقصد رسید",
message:resultText,
importance:3,
data:{
operation_id:N(op.id),
type,
power,
score_change:sc,
momentum_change:mc,
supply_cost:supplyCost,
side,
role:meta.role||"COMMANDER",
alliance_id:meta.alliance_id||null
}
}
);

const updated=await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE id=? LIMIT 1"
)
.bind(N(op.id))
.first();

return{
resolved:true,
operation:updated
};
}

async function RESOLVE_PENDING(e,wid){
const w=await W(e,wid);

if(!w)return[];

const x=await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE war_id=? AND status='PENDING' ORDER BY id ASC"
)
.bind(N(wid))
.all();

const rows=x.results||[];
const resolved=[];

for(const op of rows){

try{

const r=await RESOLVE_OPERATION(
e,
op,
w
);

if(r.resolved){
resolved.push(r.operation||op);
}

}catch(err){

console.log(
"WAR_RESOLVE",
String(err?.message||err)
);

}

}

return resolved;
}

function OPVIEW(op){
const meta=JSONSAFE(op.metadata,{});

const startedAt=N(
meta.started_at,
0
);

const resolveAt=N(
meta.resolve_at,
0
);

let remaining=0;
let progress=100;

if(
String(op.status||"").toUpperCase()==="PENDING"&&
resolveAt
){

remaining=Math.max(
0,
Math.ceil(
(resolveAt-NOW())/1000
)
);

const duration=Math.max(
1,
N(op.duration_seconds,60)
);

const elapsed=Math.max(
0,
Math.floor(
(NOW()-startedAt)/1000
)
);

progress=C(
Math.round(
(elapsed/duration)*100
),
0,
99
);

if(remaining<=0){
progress=99;
}

}

return{
...op,
status_label:
String(op.status||"")==="PENDING"
?OPSTATUS(op.type)
:"تکمیل شده",
remaining_seconds:remaining,
progress,
started_at:startedAt||null,
resolve_at:resolveAt||null
};
}

async function CW(r,e){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

if(!p.country_id)
return J({
success:false,
error:"ابتدا کشور خود را انتخاب کنید"
},400);

const b=await B(r);

const dc=N(
b.defender_country_id||
b.country_id
);

if(!dc||dc===N(p.country_id))
return J({
success:false,
error:"کشور هدف نامعتبر است"
},400);

const target=await K(e,dc);

if(!target)
return J({
success:false,
error:"کشور هدف پیدا نشد"
},404);

try{

const old=await e.DB.prepare(
"SELECT id FROM tw_wars WHERE status='ACTIVE' AND ((attacker_country_id=? AND defender_country_id=?) OR (attacker_country_id=? AND defender_country_id=?)) LIMIT 1"
)
.bind(
N(p.country_id),
dc,
dc,
N(p.country_id)
)
.first();

if(old)
return J({
success:false,
error:"بین این دو کشور جنگ فعال وجود دارد"
},409);

}catch{}

const diplomacy=
await DR(
e,
p.country_id,
dc
);

const attackerAlliance=
await COUNTRY_ALLIANCE(
e,
p.country_id
);

const defenderAlliance=
await COUNTRY_ALLIANCE(
e,
dc
);

const c=await COL(
e,
"tw_wars"
);

const names=[];
const vals=[];

const put=(k,v)=>{
if(HC(c,k)){
names.push(k);
vals.push(v);
}
};

put(
"attacker_country_id",
N(p.country_id)
);

put(
"defender_country_id",
dc
);

put(
"initiator_player_id",
N(p.id)
);

put(
"status",
"ACTIVE"
);

put(
"phase",
"ACTIVE"
);

put(
"war_score",
0
);

put(
"reason",
String(b.reason||"STRATEGIC")
);

put(
"objective",
String(
b.objective||
"STRATEGIC_SUPERIORITY"
)
);

put(
"name",
String(
b.name||
"جنگ جدید"
)
);

if(!names.length)
return J({
success:false,
error:"ساختار جدول tw_wars قابل استفاده نیست"
},500);

let id=null;

try{

const x=await e.DB.prepare(
`INSERT INTO tw_wars(${names.join(",")})
VALUES(${names.map(()=>"?").join(",")})`
)
.bind(...vals)
.run();

id=x.meta?.last_row_id;

}catch(err){

return J({
success:false,
error:String(err?.message||err)
},500);

}

if(!id)
return J({
success:false,
error:"جنگ ساخته نشد"
},500);

const w=await W(e,id);

await EI(e,w);

await CI(
e,
id,
p,
"COMMANDER"
);

const dip=
await UD(
e,
p.country_id,
dc,
"HOSTILE",
100
);

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"WAR_DECLARED",
title:"جنگ آغاز شد",
message:`جنگ میان کشور ${p.country_id} و کشور ${dc} آغاز شد`,
importance:5,
data:{
reason:b.reason||"STRATEGIC",
objective:b.objective||"STRATEGIC_SUPERIORITY",
diplomacy:diplomacy?.relation||"NEUTRAL",
new_relation:dip?.relation||"HOSTILE",
attacker_alliance_id:
attackerAlliance?.alliance_id||null,
defender_alliance_id:
defenderAlliance?.alliance_id||null
}
}
);

return J({
success:true,
war:w,
diplomacy:dip,
alliances:{
attacker:attackerAlliance,
defender:defenderAlliance
}
});
}

async function WD(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await EI(e,w);

await RESOLVE_PENDING(
e,
id
);

const fresh=await W(e,id);

const f=await e.DB.prepare(
"SELECT * FROM tw_war_fronts WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

const o=await e.DB.prepare(
"SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

const c=await e.DB.prepare(
"SELECT * FROM tw_war_commanders WHERE war_id=? ORDER BY contribution DESC"
)
.bind(N(id))
.all();

const s=await e.DB.prepare(
"SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC"
)
.bind(N(id))
.all();

const v=await e.DB.prepare(
"SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 30"
)
.bind(N(id))
.all();

const ops=await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC LIMIT 50"
)
.bind(N(id))
.all();

const attacker=
await K(e,fresh.attacker_country_id);

const defender=
await K(e,fresh.defender_country_id);

const attackerAlliance=
await COUNTRY_ALLIANCE(
e,
fresh.attacker_country_id
);

const defenderAlliance=
await COUNTRY_ALLIANCE(
e,
fresh.defender_country_id
);

const diplomacy=
await DR(
e,
fresh.attacker_country_id,
fresh.defender_country_id
);

return J({
success:true,
war:fresh,
countries:{
attacker,
defender
},
alliances:{
attacker:attackerAlliance,
defender:defenderAlliance
},
diplomacy,
fronts:f.results||[],
objectives:o.results||[],
commanders:c.results||[],
scores:s.results||[],
operations:(ops.results||[]).map(OPVIEW),
events:v.results||[]
});
}

async function JOIN(r,e,id){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

if(!p.country_id)
return J({
success:false,
error:"کشور شما انتخاب نشده است"
},400);

const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

if(!A(w))
return J({
success:false,
error:"جنگ فعال نیست"
},400);

let side=null;
let role="COMMANDER";
let alliance=null;

if(
N(p.country_id)===
N(w.attacker_country_id)
){

side="ATTACKER";

}else if(
N(p.country_id)===
N(w.defender_country_id)
){

side="DEFENDER";

}else{

const as=
await ALLIANCE_SIDE(
e,
p.country_id,
w
);

if(!as)
return J({
success:false,
error:"کشور شما در این جنگ یا اتحاد پشتیبان آن حضور ندارد"
},403);

side=as.side;
role="ALLY_COMMANDER";
alliance=as.alliance;
}

await CI(
e,
id,
p,
role
);

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"COMMANDER_JOINED",
title:
role==="ALLY_COMMANDER"
?"متحد وارد جنگ شد"
:"فرمانده وارد جنگ شد",
message:
role==="ALLY_COMMANDER"
?`کشور ${p.country_id} به عنوان متحد وارد جبهه شد`
:`فرمانده ${p.username||"ناشناس"} به جبهه ${side==="ATTACKER"?"مهاجم":"مدافع"} پیوست`,
importance:2,
data:{
side,
role,
alliance_id:
alliance?.alliance_id||null
}
}
);

return J({
success:true,
side,
role,
alliance
});
}

async function LEAVE(r,e,id){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

try{

await e.DB.prepare(
"UPDATE tw_war_commanders SET status='LEFT' WHERE war_id=? AND player_id=?"
)
.bind(
N(id),
N(p.id)
)
.run();

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"COMMANDER_LEFT",
title:"فرمانده خارج شد",
message:"یک فرمانده از جنگ خارج شد",
importance:1
}
);

return J({
success:true
});

}catch(err){

return J({
success:false,
error:String(err?.message||err)
},500);

}
}

async function OP(r,e,id){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

if(!p.country_id)
return J({
success:false,
error:"کشور شما انتخاب نشده است"
},400);

const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

if(!A(w))
return J({
success:false,
error:"جنگ فعال نیست"
},400);

await RESOLVE_PENDING(
e,
id
);

let side=null;
let role="COMMANDER";
let alliance=null;

if(
N(p.country_id)===
N(w.attacker_country_id)
){

side="ATTACKER";

}else if(
N(p.country_id)===
N(w.defender_country_id)
){

side="DEFENDER";

}else{

const as=
await ALLIANCE_SIDE(
e,
p.country_id,
w
);

if(!as)
return J({
success:false,
error:"کشور شما عضو این جنگ نیست"
},403);

side=as.side;
role="ALLY_COMMANDER";
alliance=as.alliance;
}

await CI(
e,
id,
p,
role
);

const b=await B(r);

const type=
String(
b.type||
"OFFENSIVE"
).toUpperCase();

const allowed=[
"MISSILE",
"SUBMARINE",
"AIR",
"GROUND",
"OFFENSIVE",
"DEFENSIVE",
"RECON",
"SUPPORT",
"LOGISTICS",
"INTELLIGENCE",
"ECONOMIC",
"COUNTER"
];

if(!allowed.includes(type))
return J({
success:false,
error:"نوع عملیات نامعتبر است"
},400);

const f=await e.DB.prepare(
"SELECT * FROM tw_war_fronts WHERE war_id=? AND status='ACTIVE' ORDER BY id LIMIT 1"
)
.bind(N(id))
.first();

if(!f)
return J({
success:false,
error:"جبهه فعال وجود ندارد"
},400);

const my=
await GS(
e,
id,
p.country_id
);

const enemyCountry=
side==="ATTACKER"
?N(w.defender_country_id)
:N(w.attacker_country_id);

const enemy=
await GS(
e,
id,
enemyCountry
);

const supply=
N(my?.supply,100);

const stability=
N(my?.stability,100);

const momentum=
N(my?.momentum,50);

const logistics=
N(my?.logistics_power,50);

const tech=
N(my?.technology_power,50);

const es=
N(enemy?.supply,100);

const et=
N(enemy?.technology_power,50);

const el=
N(enemy?.logistics_power,50);

const em=
N(enemy?.momentum,50);

const enemyStability=
N(enemy?.stability,100);

const condition=
(
(momentum*.35)+
(supply*.20)+
(stability*.15)+
(logistics*.15)+
(tech*.15)
)-
(
(em*.35)+
(es*.20)+
(enemyStability*.15)+
(el*.15)+
(et*.15)
);

let power=Math.round(
OPBASE(type)+(condition/4)
);

power=C(
power,
5,
60
);

let sc=Math.max(
2,
Math.round(power/4)
);

let mc=Math.max(
1,
Math.round(
sc*
(type==="DEFENSIVE"?.7:1)
)
);

if(
type==="MISSILE"||
type==="SUBMARINE"||
type==="AIR"
){

mc=Math.max(
1,
Math.round(mc*1.1)
);

}

const supplyCost=
type==="LOGISTICS"
?4
:type==="RECON"||
type==="INTELLIGENCE"
?3
:type==="SUPPORT"
?5
:type==="MISSILE"
?10
:type==="SUBMARINE"
?9
:type==="AIR"
?8
:type==="GROUND"
?9
:8;

const ecoCost=
type==="ECONOMIC"
?10
:type==="LOGISTICS"
?6
:type==="MISSILE"
?7
:type==="SUBMARINE"
?8
:type==="AIR"
?6
:4;

if(
supply<supplyCost
)
return J({
success:false,
error:"ذخیره تدارکات کافی نیست"
},400);

const duration=
OPDURATION(type);

const startedAt=
NOW();

const resolveAt=
startedAt+
(duration*1000);

const metadata={
condition:Math.round(condition),
side,
role,
alliance_id:
alliance?.alliance_id||null,
started_at:startedAt,
resolve_at:resolveAt,
operation_type:type,
target_country_id:enemyCountry,
status:"IN_TRANSIT"
};

let operationId=null;

try{

const x=await e.DB.prepare(
`INSERT INTO tw_war_operations(
war_id,
front_id,
player_id,
country_id,
type,
status,
power,
score_change,
momentum_change,
supply_cost,
economy_cost,
duration_seconds,
completed_at,
result,
metadata
)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
)
.bind(
N(id),
N(f.id),
N(p.id),
N(p.country_id),
type,
"PENDING",
power,
sc,
mc,
supplyCost,
ecoCost,
duration,
null,
"IN_PROGRESS",
JSON.stringify(metadata)
)
.run();

operationId=
x.meta?.last_row_id||
null;

}catch(err){

return J({
success:false,
error:String(err?.message||err)
},500);

}

if(!operationId)
return J({
success:false,
error:"عملیات ثبت نشد"
},500);

await US(
e,
id,
p.country_id,
{
supply:C(
supply-supplyCost,
0,
100
),
economy_power:C(
N(my?.economy_power,50)-ecoCost,
0,
100
)
}
);

await EV(
e,
id,
{
front_id:f.id,
player_id:p.id,
country_id:p.country_id,
event_type:"OPERATION_STARTED",
title:"عملیات آغاز شد",
message:`${OPSTATUS(type)}؛ عملیات ${type} به سمت هدف ارسال شد`,
importance:2,
data:{
operation_id:operationId,
type,
duration_seconds:duration,
target_country_id:enemyCountry,
power,
score_change:sc,
momentum_change:mc,
supply_cost:supplyCost,
side,
role,
alliance_id:
alliance?.alliance_id||null
}
}
);

const created=
await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE id=? LIMIT 1"
)
.bind(N(operationId))
.first();

return J({
success:true,
operation:OPVIEW(created),
operation_id:operationId,
status:"PENDING",
duration_seconds:duration,
remaining_seconds:duration,
progress:0
});
}

async function OPS(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC LIMIT 100"
)
.bind(N(id))
.all();

return J({
success:true,
operations:(x.results||[]).map(OPVIEW)
});
}

async function EVENTS(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 100"
)
.bind(N(id))
.all();

return J({
success:true,
events:x.results||[]
});
}

async function FRONTS(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_fronts WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

return J({
success:true,
fronts:x.results||[]
});
}

async function OBJECTIVES(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

return J({
success:true,
objectives:x.results||[]
});
}

async function COMMANDERS(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_commanders WHERE war_id=? ORDER BY contribution DESC"
)
.bind(N(id))
.all();

return J({
success:true,
commanders:x.results||[]
});
}

async function SCORE(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC"
)
.bind(N(id))
.all();

return J({
success:true,
scores:x.results||[]
});
}

async function SUMMARY(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

await RESOLVE_PENDING(
e,
id
);

const f=await e.DB.prepare(
"SELECT * FROM tw_war_fronts WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

const s=await e.DB.prepare(
"SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC"
)
.bind(N(id))
.all();

const o=await e.DB.prepare(
"SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id"
)
.bind(N(id))
.all();

const p=await e.DB.prepare(
"SELECT * FROM tw_war_operations WHERE war_id=? AND status='PENDING' ORDER BY id DESC"
)
.bind(N(id))
.all();

return J({
success:true,
summary:{
war:w,
fronts:f.results||[],
scores:s.results||[],
objectives:o.results||[],
pending_operations:(p.results||[]).map(OPVIEW)
}
});
}

async function PEACE(r,e,id){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

if(!A(w))
return J({
success:false,
error:"جنگ فعال نیست"
},400);

const b=await B(r);

const type=
String(
b.type||
"CEASEFIRE"
).toUpperCase();

const allowed=[
"CEASEFIRE",
"PEACE",
"SURRENDER"
];

if(!allowed.includes(type))
return J({
success:false,
error:"نوع پیشنهاد صلح نامعتبر است"
},400);

try{

const c=await COL(
e,
"tw_war_peace"
);

const names=[];
const vals=[];

const put=(k,v)=>{
if(HC(c,k)){
names.push(k);
vals.push(v);
}
};

put("war_id",N(id));
put("proposer_player_id",N(p.id));
put("proposer_country_id",N(p.country_id));
put("type",type);
put("status","PENDING");
put(
"message",
String(
b.message||
"پیشنهاد پایان درگیری"
)
);

if(!names.length)
return J({
success:false,
error:"ساختار جدول صلح قابل استفاده نیست"
},500);

const x=await e.DB.prepare(
`INSERT INTO tw_war_peace(${names.join(",")})
VALUES(${names.map(()=>"?").join(",")})`
)
.bind(...vals)
.run();

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"PEACE_PROPOSED",
title:"پیشنهاد پایان جنگ",
message:"یک پیشنهاد برای پایان درگیری ثبت شد",
importance:4,
data:{
type,
peace_id:
x.meta?.last_row_id||null
}
}
);

return J({
success:true,
peace_id:
x.meta?.last_row_id||null,
status:"PENDING"
});

}catch(err){

return J({
success:false,
error:String(err?.message||err)
},500);

}
}

async function PR(r,e,id,pid){
const p=await P(r,e);

if(!p)
return J({
success:false,
error:"احراز هویت انجام نشده است"
},401);

const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

const b=await B(r);

const response=
String(
b.response||
b.status||
"REJECTED"
).toUpperCase();

if(![
"ACCEPTED",
"REJECTED"
].includes(response))
return J({
success:false,
error:"پاسخ نامعتبر است"
},400);

const peace=await e.DB.prepare(
"SELECT * FROM tw_war_peace WHERE id=? AND war_id=? LIMIT 1"
)
.bind(
N(pid),
N(id)
)
.first();

if(!peace)
return J({
success:false,
error:"پیشنهاد پیدا نشد"
},404);

await e.DB.prepare(
"UPDATE tw_war_peace SET status=?,responded_at=CURRENT_TIMESTAMP,responder_player_id=? WHERE id=?"
)
.bind(
response,
N(p.id),
N(pid)
)
.run();

if(response==="ACCEPTED"){

await e.DB.prepare(
"UPDATE tw_wars SET status='ENDED',phase='PEACE' WHERE id=?"
)
.bind(N(id))
.run();

await UD(
e,
w.attacker_country_id,
w.defender_country_id,
"NEUTRAL",
0
);

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"WAR_ENDED",
title:"جنگ پایان یافت",
message:"جنگ با توافق طرفین پایان یافت",
importance:5,
data:{
peace_id:N(pid),
response
}
}
);

}else{

await EV(
e,
id,
{
player_id:p.id,
country_id:p.country_id,
event_type:"PEACE_REJECTED",
title:"پیشنهاد صلح رد شد",
message:"پیشنهاد پایان جنگ رد شد و درگیری ادامه دارد",
importance:3,
data:{
peace_id:N(pid),
response
}
}
);

}

return J({
success:true,
status:response
});
}

async function PEACELIST(r,e,id){
const w=await W(e,id);

if(!w)
return J({
success:false,
error:"جنگ پیدا نشد"
},404);

const x=await e.DB.prepare(
"SELECT * FROM tw_war_peace WHERE war_id=? ORDER BY id DESC"
)
.bind(N(id))
.all();

return J({
success:true,
peace:x.results||[]
});
}

export async function war(request,env){

if(request.method==="OPTIONS"){
return J({
success:true
});
}

const url=new URL(
request.url
);

const path=
url.pathname
.replace(
/^\/api\/wars\/?/,
""
)
.split("/")
.filter(Boolean);

if(
request.method==="GET"&&
path.length===0
){
return LW(env);
}

if(
request.method==="POST"&&
path[0]==="create"
){
return CW(request,env);
}

if(path.length===1){

const id=N(path[0]);

if(
request.method==="GET"
){
return WD(
request,
env,
id
);
}

}

if(path.length>=2){

const id=N(path[0]);
const action=path[1];

if(
request.method==="GET"&&
action==="operations"
){
return OPS(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="timeline"
){
return EVENTS(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="news"
){
return EVENTS(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="fronts"
){
return FRONTS(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="objectives"
){
return OBJECTIVES(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="commanders"
){
return COMMANDERS(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="score"
){
return SCORE(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="summary"
){
return SUMMARY(
request,
env,
id
);
}

if(
request.method==="GET"&&
action==="peace"
){
return PEACELIST(
request,
env,
id
);
}

if(
request.method==="POST"&&
action==="join"
){
return JOIN(
request,
env,
id
);
}

if(
request.method==="POST"&&
action==="leave"
){
return LEAVE(
request,
env,
id
);
}

if(
request.method==="POST"&&
action==="operations"
){
return OP(
request,
env,
id
);
}

if(
request.method==="POST"&&
action==="battle"
){
return OP(
request,
env,
id
);
}

if(
request.method==="POST"&&
action==="peace"&&
path.length>=4&&
path[3]==="respond"
){
return PR(
request,
env,
id,
N(path[2])
);
}

if(
request.method==="POST"&&
action==="peace"&&
path.length===2
){
return PEACE(
request,
env,
id
);
}

}

return J({
success:false,
error:"War route not found"
},404);
}

export default war;
