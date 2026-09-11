import {newsFromEvent} from "./news.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{
"content-type":"application/json;charset=UTF-8",
"cache-control":"no-store",
"access-control-allow-origin":"*",
"access-control-allow-methods":"GET,POST,OPTIONS",
"access-control-allow-headers":"Content-Type,Authorization,X-Auth-Token,X-Token,X-Player-ID"
}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const N=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
const U=v=>String(v||"").toUpperCase();
const NOW=()=>Date.now();
const JSONSAFE=(v,d={})=>{try{return typeof v==="string"?JSON.parse(v):v||d}catch{return d}};
const T=r=>{let x=r.headers.get("Authorization")||r.headers.get("X-Auth-Token")||r.headers.get("X-Token")||r.headers.get("X-Player-ID")||"";return x.replace(/^Bearer\s+/i,"").trim()||null};

async function COL(e,t){
try{
const r=await e.DB.prepare(`PRAGMA table_info(${t})`).all();
return new Set((r.results||[]).map(x=>x.name));
}catch{return new Set()}
}

async function ADDCOL(e,t,n,d){
try{
const c=await COL(e,t);
if(!c.has(n))await e.DB.prepare(`ALTER TABLE ${t} ADD COLUMN ${n} ${d}`).run();
}catch(err){console.log("SCHEMA",t,n,String(err?.message||err))}
}

async function SCHEMA(e){
for(const x of[
["tw_wars","intensity","INTEGER DEFAULT 1"],
["tw_wars","base_cost","INTEGER DEFAULT 0"],
["tw_wars","intensity_cost","INTEGER DEFAULT 0"],
["tw_wars","maintenance_cost","INTEGER DEFAULT 0"],
["tw_wars","total_start_cost","INTEGER DEFAULT 0"],
["tw_wars","operation_budget","INTEGER DEFAULT 0"],
["tw_wars","target_region_id","INTEGER"],
["tw_wars","war_type","TEXT DEFAULT 'territorial'"],
["tw_wars","started_at","TEXT"],
["tw_wars","updated_at","TEXT"]
])await ADDCOL(e,...x);
await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_war_regions(
id INTEGER PRIMARY KEY AUTOINCREMENT,
country_id INTEGER NOT NULL,
name TEXT NOT NULL,
code TEXT,
importance INTEGER DEFAULT 50,
control INTEGER DEFAULT 100,
pressure INTEGER DEFAULT 0,
stability INTEGER DEFAULT 100,
status TEXT DEFAULT 'CONTROLLED',
occupied_by INTEGER,
updated_at TEXT DEFAULT CURRENT_TIMESTAMP
)`).run();
await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_war_region_progress(
war_id INTEGER,
region_id INTEGER,
attacker_control INTEGER DEFAULT 0,
defender_control INTEGER DEFAULT 100,
pressure INTEGER DEFAULT 0,
status TEXT DEFAULT 'CONTROLLED',
updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
PRIMARY KEY(war_id,region_id)
)`).run();
await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_war_operation_units(
id INTEGER PRIMARY KEY AUTOINCREMENT,
operation_id INTEGER NOT NULL,
player_id INTEGER NOT NULL,
item_id INTEGER NOT NULL,
quantity INTEGER NOT NULL,
unit_power INTEGER DEFAULT 0,
total_power INTEGER DEFAULT 0,
created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`).run();
await e.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_war_sanctions(
id INTEGER PRIMARY KEY AUTOINCREMENT,
war_id INTEGER,
issuer_country_id INTEGER NOT NULL,
target_country_id INTEGER NOT NULL,
type TEXT DEFAULT 'ECONOMIC',
strength INTEGER DEFAULT 1,
duration INTEGER DEFAULT 86400,
status TEXT DEFAULT 'ACTIVE',
attacker_profit INTEGER DEFAULT 0,
target_loss INTEGER DEFAULT 0,
created_at TEXT DEFAULT CURRENT_TIMESTAMP,
expires_at TEXT
)`).run();
}

async function PLAYER(e,r){
const q=T(r);
let p=null;
if(q){
try{
const k=await e.AUTH_KV?.get(`session:${q}`);
if(k)p=await e.DB.prepare("SELECT * FROM players WHERE id=?").bind(N(k)).first();
}catch{}
if(!p)try{p=await e.DB.prepare("SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.token=? LIMIT 1").bind(q).first()}catch{}
}
const u=new URL(r.url);
if(!p&&u.searchParams.get("telegram_id"))p=await e.DB.prepare("SELECT * FROM players WHERE telegram_id=?").bind(u.searchParams.get("telegram_id")).first();
if(!p&&(u.searchParams.get("player_id")||u.searchParams.get("playerId")))p=await e.DB.prepare("SELECT * FROM players WHERE id=?").bind(N(u.searchParams.get("player_id")||u.searchParams.get("playerId"))).first();
return p;
}

async function REGION(e,id,country){
if(id){
const r=await e.DB.prepare("SELECT * FROM tw_war_regions WHERE id=?").bind(N(id)).first();
if(r)return r;
}
if(country){
const r=await e.DB.prepare("SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC LIMIT 1").bind(N(country)).first();
if(r)return r;
}
return null;
}

async function SEEDREGIONS(e,country){
const c=await e.DB.prepare("SELECT COUNT(*) n FROM tw_war_regions WHERE country_id=?").bind(N(country)).first();
if(N(c?.n)>0)return;
const names=["پایتخت","منطقه مرکزی","منطقه شرقی","منطقه غربی","منطقه شمالی","منطقه جنوبی"];
for(let i=0;i<names.length;i++)await e.DB.prepare(
"INSERT INTO tw_war_regions(country_id,name,code,importance,control,stability) VALUES(?,?,?,?,100,100)"
).bind(N(country),names[i],`R${i+1}`,100-i*10).run();
}

function MULT(i){return [0,1,1.5,2,3,4][Math.max(1,Math.min(5,N(i,1)))]||1}
function COST(i){return Math.round(25000*MULT(i))}
function MAINT(i){return Math.round(5000*MULT(i))}
function OPD(t){return{MISSILE:60,SUBMARINE:120,AIR:45,GROUND:90,OFFENSIVE:90,DEFENSIVE:60,RECON:30,SUPPORT:60,LOGISTICS:90,INTELLIGENCE:30,ECONOMIC:60,COUNTER:75}[U(t)]||60}
function OPBASE(t){return{MISSILE:30,SUBMARINE:28,AIR:25,GROUND:27,OFFENSIVE:25,DEFENSIVE:20,RECON:12,SUPPORT:16,LOGISTICS:14,INTELLIGENCE:15,ECONOMIC:13,COUNTER:22}[U(t)]||15}
function OPSTATUS(t){return{MISSILE:"در مسیر",SUBMARINE:"در حال نزدیک شدن",AIR:"در مسیر هوایی",GROUND:"در حال پیشروی",OFFENSIVE:"در حال عملیات",DEFENSIVE:"در حال دفاع",RECON:"در حال شناسایی",SUPPORT:"در حال پشتیبانی",LOGISTICS:"در حال انتقال تدارکات",INTELLIGENCE:"در حال جمع‌آوری اطلاعات",ECONOMIC:"در حال فشار اقتصادی",COUNTER:"در حال ضدعملیات"}[U(t)]||"در حال عملیات"}

async function EVENT(e,wid,type,data={}){
try{
await e.DB.prepare("INSERT INTO tw_war_events(war_id,type,data,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)")
.bind(N(wid),type,JSON.stringify(data)).run();
try{await newsFromEvent(e,{war_id:wid,type,data})}catch{}
}catch(err){console.log("WAR_EVENT",String(err?.message||err))}
}

async function WALLET(e,pid){
return await e.DB.prepare("SELECT * FROM player_wallets WHERE player_id=?").bind(N(pid)).first()
}

async function MONEY(e,pid,cost){
const w=await WALLET(e,pid);
if(!w||N(w.money)<cost)return null;
const balance=N(w.money)-cost;
const r=await e.DB.prepare("UPDATE player_wallets SET money=?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND money>=?").bind(balance,N(pid),cost).run();
if(!r.meta?.changes)return null;
return balance;
}

async function LOADOUT(e,pid,units){
if(!Array.isArray(units)||!units.length)return{power:0,used:[]};
let power=0,used=[];
for(const x of units){
const id=N(x.equipment_id||x.item_id);
const q=Math.max(1,N(x.quantity,1));
if(!id)continue;
const inv=await e.DB.prepare("SELECT i.amount,s.damage,s.defense,s.accuracy,s.range_value,s.recon,s.mobility FROM tw_inventory i JOIN tw_store_items s ON s.id=i.item_id WHERE i.player_id=? AND i.item_id=?").bind(N(pid),id).first();
if(!inv||N(inv.amount)<q)throw new Error("INSUFFICIENT_EQUIPMENT");
const unit=Math.round((N(inv.damage)+N(inv.defense)+N(inv.accuracy)+N(inv.range_value)+N(inv.recon)+N(inv.mobility))/6);
power+=unit*q;
used.push({item_id:id,quantity:q,unit_power:unit,total_power:unit*q});
}
for(const x of used){
const r=await e.DB.prepare("UPDATE tw_inventory SET amount=amount-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=? AND amount>=?").bind(x.quantity,N(pid),x.item_id,x.quantity).run();
if(!r.meta?.changes)throw new Error("LOADOUT_CHANGED");
}
return{power,used};
}

async function CREATE(e,r){
await SCHEMA(e);
const p=await PLAYER(e,r);
if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const b=await B(r);
const attacker=N(p.country_id);
const defender=N(b.defender_country_id||b.country_id);
const intensity=Math.max(1,Math.min(5,N(b.intensity,1)));
const target=await e.DB.prepare("SELECT * FROM countries WHERE id=?").bind(defender).first();
if(!attacker||!target||attacker===defender)return J({success:false,error:"INVALID_TARGET"},400);
await SEEDREGIONS(e,defender);
const reg=await REGION(e,b.target_region_id,defender);
const base=COST(intensity),maint=MAINT(intensity),total=base+maint;
const active=await e.DB.prepare("SELECT id FROM tw_wars WHERE status IN('ACTIVE','PREPARATION','NEGOTIATION','CEASEFIRE') AND ((attacker_country_id=? AND defender_country_id=?) OR(attacker_country_id=? AND defender_country_id=?)) LIMIT 1").bind(attacker,defender,defender,attacker).first();
if(active)return J({success:false,error:"WAR_ALREADY_EXISTS",war_id:active.id},409);
const balance=await MONEY(e,p.id,total);
if(balance===null)return J({success:false,error:"INSUFFICIENT_TREASURY",required:total},400);
const wc=await COL(e,"tw_wars");
const fields=[],vals=[];
const put=(n,v)=>{if(wc.has(n)){fields.push(n);vals.push(v)}};
put("attacker_country_id",attacker);put("defender_country_id",defender);put("initiator_player_id",p.id);put("status","ACTIVE");put("phase","ACTIVE");put("war_score",0);put("reason",b.reason||"");put("objective",b.objective||"territorial");put("name",b.name||`جنگ ${p.id}-${defender}`);put("intensity",intensity);put("base_cost",base);put("intensity_cost",base-COST(1));put("maintenance_cost",maint);put("total_start_cost",total);put("operation_budget",Math.round(base*MULT(intensity)));put("target_region_id",reg?.id||null);put("war_type",b.war_type||"territorial");put("started_at",new Date().toISOString());put("updated_at",new Date().toISOString());
const ph=fields.map(x=>x).join(","),qm=fields.map(()=>"?").join(",");
const wr=await e.DB.prepare(`INSERT INTO tw_wars(${ph}) VALUES(${qm})`).bind(...vals).run();
const wid=wr.meta.last_row_id;
await e.DB.prepare("INSERT OR IGNORE INTO tw_war_region_progress(war_id,region_id) VALUES(?,?)").bind(wid,reg?.id||0).run();
try{await e.DB.prepare("INSERT OR IGNORE INTO tw_war_fronts(war_id,name,side,pressure,control,activity) VALUES(?,?,?,?,?,?)").bind(wid,"جبهه اصلی","ATTACKER",0,0,0).run()}catch{}
try{await e.DB.prepare("INSERT INTO tw_economy_transactions(player_id,type,amount,balance_after,description,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)").bind(p.id,"WAR_START",-total,balance,`هزینه آغاز جنگ ${wid}`).run()}catch{}
await EVENT(e,wid,"WAR_DECLARED",{attacker_country_id:attacker,defender_country_id:defender,target_region_id:reg?.id||null,intensity});
return J({success:true,war_id:wid,attacker_country_id:attacker,defender_country_id:defender,target_region:reg,cost:{base_cost:base,intensity_cost:base-COST(1),maintenance_cost:maint,total_start_cost:total},balance});
}

async function TARGETS(e,r){
await SCHEMA(e);
const p=await PLAYER(e,r);
if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const rows=(await e.DB.prepare("SELECT id,name,code,flag,treasury,population FROM countries WHERE id<>? ORDER BY name").bind(N(p.country_id)).all()).results||[];
for(const x of rows)await SEEDREGIONS(e,x.id);
for(const x of rows)x.regions=(await e.DB.prepare("SELECT id,name,importance,control,stability,status FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC").bind(x.id).all()).results||[];
return J({success:true,targets:rows});
}

async function ESTIMATE(e,r){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const b=await B(r),i=Math.max(1,Math.min(5,N(b.intensity,1))),d=N(b.defender_country_id||b.country_id);
const target=await e.DB.prepare("SELECT id,name,treasury,population FROM countries WHERE id=?").bind(d).first();
const reg=await REGION(e,b.target_region_id,d);
const wallet=await WALLET(e,p.id);
const base=COST(i),maint=MAINT(i);
return J({success:true,allowed:!!target&&d!==N(p.country_id)&&N(wallet?.money)>=base+maint,target,region:reg,treasury:N(wallet?.money),cost:{base_cost:base,intensity_cost:base-COST(1),maintenance_cost:maint,total_start_cost:base+maint},intensity:i,predicted:{pressure:Math.min(100,15*i),estimated_duration_minutes:10+i*5}});
}

async function RESOLVE(e,op,w){
const m=JSONSAFE(op.metadata,{});
if(U(op.status)!=="PENDING"||N(m.resolve_at)>NOW())return null;
const side=U(m.side||"ATTACKER"),delta=N(m.power,OPBASE(op.type));
const score=await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=?").bind(w.id).all();
const s=(score.results||[]).find(x=>U(x.side)===side);
if(s)await e.DB.prepare("UPDATE tw_war_scores SET score=score+?,momentum=MIN(100,momentum+?),supply=MAX(0,supply-?),stability=MAX(0,stability-?) WHERE id=?").bind(Math.round(delta),Math.round(delta/3),N(m.supply_cost),Math.round(delta/5),s.id).run();
if(m.region_id){
const rp=await e.DB.prepare("SELECT * FROM tw_war_region_progress WHERE war_id=? AND region_id=?").bind(w.id,N(m.region_id)).first();
if(rp){
let ac=N(rp.attacker_control),dc=N(rp.defender_control),pr=N(rp.pressure);
if(side==="ATTACKER"){ac=Math.min(100,ac+Math.max(1,Math.round(delta/4)));dc=Math.max(0,100-ac);pr=Math.min(100,pr+Math.round(delta/3))}
else{ac=Math.max(0,ac-Math.max(1,Math.round(delta/5)));dc=Math.min(100,100-ac);pr=Math.max(0,pr-Math.round(delta/4))}
let status=ac>=100?"CAPTURED":ac>=75?"OCCUPIED":ac>=40?"CONTESTED":ac>0?"ADVANCING":"CONTROLLED";
await e.DB.prepare("UPDATE tw_war_region_progress SET attacker_control=?,defender_control=?,pressure=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE war_id=? AND region_id=?").bind(ac,dc,pr,status,w.id,rp.region_id).run();
if(status==="CAPTURED")await EVENT(e,w.id,"REGION_CAPTURED",{region_id:rp.region_id,side});
else if(status==="OCCUPIED")await EVENT(e,w.id,"REGION_OCCUPIED",{region_id:rp.region_id,side});
else await EVENT(e,w.id,"FRONT_ADVANCED",{region_id:rp.region_id,side,attacker_control:ac});
}
}
const nm={...m,completed_at:NOW()};
await e.DB.prepare("UPDATE tw_war_operations SET status='COMPLETED',metadata=? WHERE id=?").bind(JSON.stringify(nm),op.id).run();
await EVENT(e,w.id,"OPERATION_COMPLETED",{operation_id:op.id,type:op.type,side,power:delta});
return true;
}

async function RESOLVE_PENDING(e,wid){
const w=await e.DB.prepare("SELECT * FROM tw_wars WHERE id=?").bind(N(wid)).first();
if(!w)return;
const rows=(await e.DB.prepare("SELECT * FROM tw_war_operations WHERE war_id=? AND status='PENDING'").bind(N(wid)).all()).results||[];
for(const op of rows)try{await RESOLVE(e,op,w)}catch(err){console.log("RESOLVE",String(err?.message||err))}
}

function VIEW(o){
const m=JSONSAFE(o.metadata,{});
const left=Math.max(0,Math.ceil((N(m.resolve_at)-NOW())/1000));
const dur=Math.max(1,N(m.duration_seconds,60));
return{...o,remaining_seconds:left,progress:Math.max(0,Math.min(100,Math.round((1-left/dur)*100))),status_label:left>0?(m.status_label||OPSTATUS(o.type)):"تکمیل شد"};
}

async function OPS(e,r,wid){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const w=await e.DB.prepare("SELECT * FROM tw_wars WHERE id=?").bind(N(wid)).first();
if(!w)return J({success:false,error:"WAR_NOT_FOUND"},404);
await RESOLVE_PENDING(e,wid);
const rows=(await e.DB.prepare("SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC").bind(N(wid)).all()).results||[];
return J({success:true,operations:rows.map(VIEW)});
}

async function OP(e,r,wid){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const w=await e.DB.prepare("SELECT * FROM tw_wars WHERE id=?").bind(N(wid)).first();
if(!w)return J({success:false,error:"WAR_NOT_FOUND"},404);
await RESOLVE_PENDING(e,wid);
const b=await B(r),type=U(b.operation_type||b.type);
const allowed=["MISSILE","SUBMARINE","AIR","GROUND","OFFENSIVE","DEFENSIVE","RECON","SUPPORT","LOGISTICS","INTELLIGENCE","ECONOMIC","COUNTER"];
if(!allowed.includes(type))return J({success:false,error:"INVALID_OPERATION"},400);
const own=N(p.country_id)===N(w.attacker_country_id)?"ATTACKER":"DEFENDER";
const d=OPD(type),base=OPBASE(type),units=await LOADOUT(e,p.id,b.units||[]);
const power=base+Math.round(units.power/10);
const supplyCost=Math.max(2,Math.round(power/8));
const ecoCost=Math.max(100,Math.round(power*20*MULT(w.intensity)));
const wallet=await WALLET(e,p.id);
if(N(wallet?.money)<ecoCost)return J({success:false,error:"INSUFFICIENT_FUNDS",required:ecoCost},400);
await e.DB.prepare("UPDATE player_wallets SET money=money-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND money>=?").bind(ecoCost,p.id,ecoCost).run();
const started=NOW(),resolve=started+d*1000;
const metadata={started_at:started,resolve_at:resolve,duration_seconds:d,status_label:OPSTATUS(type),side:own,power,supply_cost:supplyCost,economy_cost:ecoCost,region_id:N(b.region_id||w.target_region_id),equipment:units.used};
const rr=await e.DB.prepare("INSERT INTO tw_war_operations(war_id,player_id,type,status,power,metadata,created_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)").bind(wid,p.id,type,"PENDING",power,JSON.stringify(metadata)).run();
const oid=rr.meta.last_row_id;
for(const x of units.used)await e.DB.prepare("INSERT INTO tw_war_operation_units(operation_id,player_id,item_id,quantity,unit_power,total_power) VALUES(?,?,?,?,?,?)").bind(oid,p.id,x.item_id,x.quantity,x.unit_power,x.total_power).run();
await EVENT(e,wid,"OPERATION_STARTED",{operation_id:oid,type,side:own,region_id:metadata.region_id,power});
return J({success:true,operation:VIEW({id:oid,war_id:wid,player_id:p.id,type,status:"PENDING",power,metadata:JSON.stringify(metadata)})});
}

async function SANCTION(e,r){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const b=await B(r),target=N(b.target_country_id),strength=Math.max(1,Math.min(5,N(b.strength,1)));
if(!target||target===N(p.country_id))return J({success:false,error:"INVALID_TARGET"},400);
const cost=10000*strength,profit=Math.round(cost*.35),loss=Math.round(cost*.5);
const bal=await MONEY(e,p.id,cost);
if(bal===null)return J({success:false,error:"INSUFFICIENT_TREASURY",required:cost},400);
const dur=Math.max(3600,N(b.duration,86400)),exp=new Date(NOW()+dur*1000).toISOString();
const q=await e.DB.prepare("INSERT INTO tw_war_sanctions(issuer_country_id,target_country_id,strength,duration,attacker_profit,target_loss,expires_at) VALUES(?,?,?,?,?,?,?)").bind(N(p.country_id),target,strength,dur,profit,loss,exp).run();
try{await e.DB.prepare("INSERT INTO tw_economy_transactions(player_id,type,amount,balance_after,description,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)").bind(p.id,"SANCTION",-cost,bal,`هزینه تحریم کشور ${target}`).run()}catch{}
return J({success:true,sanction_id:q.meta.last_row_id,cost,attacker_profit:profit,target_loss:loss,strength,expires_at:exp,balance:bal});
}

async function UNSANCTION(e,r,id){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const x=await e.DB.prepare("SELECT * FROM tw_war_sanctions WHERE id=? AND issuer_country_id=? AND status='ACTIVE'").bind(N(id),N(p.country_id)).first();
if(!x)return J({success:false,error:"SANCTION_NOT_FOUND"},404);
await e.DB.prepare("UPDATE tw_war_sanctions SET status='CANCELLED' WHERE id=?").bind(N(id)).run();
return J({success:true,sanction_id:x.id,status:"CANCELLED"});
}

async function SUMMARY(e,r,wid){
const p=await PLAYER(e,r);if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
const w=await e.DB.prepare("SELECT * FROM tw_wars WHERE id=?").bind(N(wid)).first();
if(!w)return J({success:false,error:"WAR_NOT_FOUND"},404);
await RESOLVE_PENDING(e,wid);
const regions=(await e.DB.prepare("SELECT rp.*,r.name,r.importance FROM tw_war_region_progress rp JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=?").bind(N(wid)).all()).results||[];
const events=(await e.DB.prepare("SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 100").bind(N(wid)).all()).results||[];
const ops=(await e.DB.prepare("SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC LIMIT 100").bind(N(wid)).all()).results||[];
const sanctions=(await e.DB.prepare("SELECT * FROM tw_war_sanctions WHERE status='ACTIVE' AND (issuer_country_id=? OR target_country_id=?)").bind(N(w.attacker_country_id),N(w.defender_country_id)).all()).results||[];
return J({success:true,war:w,regions:regions,operations:operations,events:events,sanctions:sanctions});
}

async function LIST(e){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const rows=(await e.DB.prepare(`
  SELECT w.*,
  ac.name attacker_name,ac.code attacker_code,ac.flag attacker_flag,
  dc.name defender_name,dc.code defender_code,dc.flag defender_flag
  FROM tw_wars w
  LEFT JOIN countries ac ON ac.id=w.attacker_country_id
  LEFT JOIN countries dc ON dc.id=w.defender_country_id
  WHERE w.status IN ('ACTIVE','PENDING')
  AND (w.attacker_country_id=? OR w.defender_country_id=?)
  ORDER BY w.id DESC
 `).bind(N(p.country_id),N(p.country_id)).all()).results||[];
 return J({success:true,wars:rows});
}

async function BATTLE(e,id){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 await RESOLVE_PENDING(e,w.id);

 const type=String((await B(e))?.type||"OFFENSIVE").toUpperCase();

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

 if(!allowed.includes(type)){
  return J({success:false,error:"نوع عملیات نامعتبر است"},400);
 }

 return await OP(e,w.id,{
  type:type,
  region_id:(await B(e))?.region_id||w.target_region_id,
  intensity:(await B(e))?.intensity||w.intensity||1,
  loadout:(await B(e))?.loadout||[]
 });
}

async function FRONT(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 await RESOLVE_PENDING(e,id);

 const fronts=(await e.DB.prepare(`
  SELECT f.*,
  r.name region_name,
  r.code region_code
  FROM tw_war_fronts f
  LEFT JOIN tw_war_regions r ON r.id=f.region_id
  WHERE f.war_id=?
  ORDER BY f.id ASC
 `).bind(N(id)).all()).results||[];

 return J({success:true,fronts:fronts});
}

async function OBJECTIVES(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const rows=(await e.DB.prepare(`
  SELECT *
  FROM tw_war_objectives
  WHERE war_id=?
  ORDER BY id ASC
 `).bind(N(id)).all()).results||[];

 return J({success:true,objectives:rows});
}

async function COMMANDERS(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const rows=(await e.DB.prepare(`
  SELECT wc.*,
  p.username,
  c.name country_name,
  c.flag country_flag
  FROM tw_war_commanders wc
  LEFT JOIN players p ON p.id=wc.player_id
  LEFT JOIN countries c ON c.id=wc.country_id
  WHERE wc.war_id=?
  ORDER BY wc.id ASC
 `).bind(N(id)).all()).results||[];

 return J({success:true,commanders:rows});
}

async function SCORE(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const rows=(await e.DB.prepare(`
  SELECT ws.*,
  c.name country_name,
  c.code country_code,
  c.flag country_flag
  FROM tw_war_scores ws
  LEFT JOIN countries c ON c.id=ws.country_id
  WHERE ws.war_id=?
  ORDER BY ws.score DESC
 `).bind(N(id)).all()).results||[];

 return J({success:true,scores:rows});
}

async function TIMELINE(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 await RESOLVE_PENDING(e,id);

 const rows=(await e.DB.prepare(`
  SELECT *
  FROM tw_war_events
  WHERE war_id=?
  ORDER BY id DESC
  LIMIT 200
 `).bind(N(id)).all()).results||[];

 return J({success:true,events:rows});
}

async function NEWS(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const rows=(await e.DB.prepare(`
  SELECT *
  FROM news
  WHERE type='war'
  AND (
   country_id=? OR
   country_id=? OR
   content LIKE ?
  )
  ORDER BY id DESC
  LIMIT 100
 `).bind(
  N(w.attacker_country_id),
  N(w.defender_country_id),
  `%${String(id)}%`
 ).all()).results||[];

 return J({success:true,news:rows});
}

async function PEACE(e,id){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const b=await B(e);

 const proposer=N(p.country_id);
 const receiver=
  proposer===N(w.attacker_country_id)
   ?N(w.defender_country_id)
   :N(w.attacker_country_id);

 if(proposer!==N(w.attacker_country_id)&&proposer!==N(w.defender_country_id)){
  return J({success:false,error:"شما عضو این جنگ نیستید"},403);
 }

 const status=String(b.status||"PROPOSED").toUpperCase();

 const r=await e.DB.prepare(`
  INSERT INTO tw_war_peace
  (war_id,proposer_country_id,receiver_country_id,status,terms,created_at)
  VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
 `).bind(
  N(id),
  proposer,
  receiver,
  status,
  JSON.stringify(b.terms||{})
 ).run();

 await EVENT(
  e,
  id,
  "PEACE_PROPOSED",
  proposer,
  receiver,
  {
   status:status,
   terms:b.terms||{}
  }
 );

 return J({
  success:true,
  peace_id:r.meta?.last_row_id||null,
  status:status
 });
}

async function PEACELIST(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const rows=(await e.DB.prepare(`
  SELECT wp.*,
  pc.name proposer_name,
  rc.name receiver_name
  FROM tw_war_peace wp
  LEFT JOIN countries pc ON pc.id=wp.proposer_country_id
  LEFT JOIN countries rc ON rc.id=wp.receiver_country_id
  WHERE wp.war_id=?
  ORDER BY wp.id DESC
 `).bind(N(id)).all()).results||[];

 return J({success:true,peace:rows});
}

async function PEACERESPONSE(e,id,pid){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 const b=await B(e);

 const peace=await e.DB.prepare(`
  SELECT *
  FROM tw_war_peace
  WHERE id=? AND war_id=?
 `).bind(N(pid),N(id)).first();

 if(!peace)return J({success:false,error:"درخواست صلح پیدا نشد"},404);

 if(N(peace.receiver_country_id)!==N(p.country_id)){
  return J({success:false,error:"این درخواست برای کشور شما نیست"},403);
 }

 const status=String(b.status||"REJECTED").toUpperCase();

 await e.DB.prepare(`
  UPDATE tw_war_peace
  SET status=?,responded_at=CURRENT_TIMESTAMP
  WHERE id=?
 `).bind(status,N(pid)).run();

 if(status==="ACCEPTED"){
  await e.DB.prepare(`
   UPDATE tw_wars
   SET status='ENDED',
       end_reason='PEACE',
       ended_at=CURRENT_TIMESTAMP,
       updated_at=CURRENT_TIMESTAMP
   WHERE id=?
  `).bind(N(id)).run();

  await EVENT(
   e,
   id,
   "PEACE_ACCEPTED",
   N(p.country_id),
   N(peace.proposer_country_id),
   {
    peace_id:N(pid)
   }
  );
 }else{
  await EVENT(
   e,
   id,
   "PEACE_REJECTED",
   N(p.country_id),
   N(peace.proposer_country_id),
   {
    peace_id:N(pid)
   }
  );
 }

 return J({
  success:true,
  status:status,
  war_status:status==="ACCEPTED"?"ENDED":w.status
 });
}

async function LEAVE(e,id){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 if(
  N(p.country_id)!==N(w.attacker_country_id)&&
  N(p.country_id)!==N(w.defender_country_id)
 ){
  return J({success:false,error:"شما عضو این جنگ نیستید"},403);
 }

 await e.DB.prepare(`
  DELETE FROM tw_war_commanders
  WHERE war_id=? AND player_id=?
 `).bind(N(id),N(p.id)).run();

 await EVENT(
  e,
  id,
  "COMMANDER_LEFT",
  N(p.country_id),
  null,
  {
   player_id:N(p.id)
  }
 );

 return J({success:true});
}

async function JOIN(e,id){
 const p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 if(
  N(p.country_id)!==N(w.attacker_country_id)&&
  N(p.country_id)!==N(w.defender_country_id)
 ){
  return J({success:false,error:"کشور شما در این جنگ حضور ندارد"},403);
 }

 const exists=await e.DB.prepare(`
  SELECT id
  FROM tw_war_commanders
  WHERE war_id=? AND player_id=?
 `).bind(N(id),N(p.id)).first();

 if(!exists){
  await e.DB.prepare(`
   INSERT INTO tw_war_commanders
   (war_id,player_id,country_id,role,created_at)
   VALUES(?,?,?,?,CURRENT_TIMESTAMP)
  `).bind(
   N(id),
   N(p.id),
   N(p.country_id),
   "COMMANDER"
  ).run();
 }

 return J({
  success:true,
  joined:true,
  war_id:N(id)
 });
}

async function STATUS(e,id){
 const w=await W(e.DB,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

 await RESOLVE_PENDING(e,id);

 const war=await W(e.DB,id);

 const regions=(await e.DB.prepare(`
  SELECT rp.*,
  r.name region_name,
  r.code region_code
  FROM tw_war_region_progress rp
  LEFT JOIN tw_war_regions r ON r.id=rp.region_id
  WHERE rp.war_id=?
  ORDER BY rp.id ASC
 `).bind(N(id)).all()).results||[];

 const operations=(await e.DB.prepare(`
  SELECT *
  FROM tw_war_operations
  WHERE war_id=?
  ORDER BY id DESC
  LIMIT 50
 `).bind(N(id)).all()).results||[];

 const scores=(await e.DB.prepare(`
  SELECT *
  FROM tw_war_scores
  WHERE war_id=?
  ORDER BY score DESC
 `).bind(N(id)).all()).results||[];

 return J({
  success:true,
  war:war,
  regions:regions,
  operations:operations,
  scores:scores
 });
}

export async function war(request,env){
 const e={request,DB:env.DB,AUTH_KV:env.AUTH_KV};

 try{
  await SCHEMA(e);
 }catch(err){
  console.log("WAR_SCHEMA_ERROR",err?.message||err);
 }

 const u=new URL(request.url);
 const path=u.pathname;
 const method=request.method.toUpperCase();

 try{

  if(method==="GET"&&path==="/api/wars"){
   return await LIST(e);
  }

  if(method==="GET"&&path==="/api/wars/targets"){
   return await TARGETS(e);
  }

  if(method==="POST"&&path==="/api/wars/estimate"){
   return await ESTIMATE(e);
  }

  if(method==="POST"&&path==="/api/wars/create"){
   return await CREATE(e);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+$/.test(path)){
   const id=path.split("/")[3];
   return await VIEW(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/summary$/.test(path)){
   const id=path.split("/")[3];
   return await SUMMARY(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/status$/.test(path)){
   const id=path.split("/")[3];
   return await STATUS(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/operations$/.test(path)){
   const id=path.split("/")[3];
   return await OPS(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/operations$/.test(path)){
   const id=path.split("/")[3];
   return await OP(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/battle$/.test(path)){
   const id=path.split("/")[3];
   return await BATTLE(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/timeline$/.test(path)){
   const id=path.split("/")[3];
   return await TIMELINE(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/news$/.test(path)){
   const id=path.split("/")[3];
   return await NEWS(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/fronts$/.test(path)){
   const id=path.split("/")[3];
   return await FRONT(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/objectives$/.test(path)){
   const id=path.split("/")[3];
   return await OBJECTIVES(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/commanders$/.test(path)){
   const id=path.split("/")[3];
   return await COMMANDERS(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/score$/.test(path)){
   const id=path.split("/")[3];
   return await SCORE(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/join$/.test(path)){
   const id=path.split("/")[3];
   return await JOIN(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/leave$/.test(path)){
   const id=path.split("/")[3];
   return await LEAVE(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/peace$/.test(path)){
   const id=path.split("/")[3];
   return await PEACE(e,id);
  }

  if(method==="GET"&&/^\/api\/wars\/\d+\/peace$/.test(path)){
   const id=path.split("/")[3];
   return await PEACELIST(e,id);
  }

  if(method==="POST"&&/^\/api\/wars\/\d+\/peace\/\d+\/respond$/.test(path)){
   const parts=path.split("/");
   const id=parts[3];
   const pid=parts[5];
   return await PEACERESPONSE(e,id,pid);
  }

  if(method==="POST"&&path==="/api/wars/sanctions"){
   return await SANCTION(e);
  }

  if(method==="DELETE"&&/^\/api\/wars\/\d+\/sanctions\/\d+$/.test(path)){
   const parts=path.split("/");
   const id=parts[3];
   const sid=parts[5];
   return await UNSANCTION(e,id,sid);
  }

  return J({
   success:false,
   error:"WAR_ROUTE_NOT_FOUND",
   path:path
  },404);

 }catch(err){
  console.log(
   "WAR_ERROR",
   err?.stack||err?.message||String(err)
  );

  return J({
   success:false,
   error:"WAR_INTERNAL_ERROR",
   message:err?.message||String(err)
  },500);
 }
   }
