import {newsFromEvent} from "./news.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const REQ=x=>x?.request||x;
const ENV=x=>x?.DB?x:x?.env||{};
const DB=x=>(x?.DB||x?.env?.DB);
const KV=x=>(x?.AUTH_KV||x?.env?.AUTH_KV);
const B=async x=>{const r=REQ(x);if(!r||!r.headers)return{};const c=r.headers.get("content-type")||"";return c.includes("json")?await r.json().catch(()=>({})):{}};
const N=x=>Number(x||0);
const NOW=()=>Date.now();
const T=x=>String(x||"").toUpperCase();
const JSONSAFE=(x,d={})=>{try{return typeof x==="string"?JSON.parse(x):x||d}catch{return d}};
const DUR={MISSILE:60,SUBMARINE:120,AIR:45,GROUND:90,OFFENSIVE:90,DEFENSIVE:60,RECON:30,SUPPORT:60,LOGISTICS:90,INTELLIGENCE:30,ECONOMIC:60,COUNTER:75};
const BASE={MISSILE:30,SUBMARINE:28,AIR:25,GROUND:27,OFFENSIVE:25,DEFENSIVE:20,RECON:12,SUPPORT:16,LOGISTICS:14,INTELLIGENCE:15,ECONOMIC:13,COUNTER:22};
const STATUS={MISSILE:"در مسیر",SUBMARINE:"در حال نزدیک شدن",AIR:"در مسیر هوایی",GROUND:"در حال پیشروی",OFFENSIVE:"در حال عملیات",DEFENSIVE:"در حال دفاع",RECON:"در حال شناسایی",SUPPORT:"در حال پشتیبانی",LOGISTICS:"در حال انتقال تدارکات",INTELLIGENCE:"در حال جمع‌آوری اطلاعات",ECONOMIC:"در حال فشار اقتصادی",COUNTER:"در حال ضدعملیات"};
const MULT=[1,1.5,2,3,4];

async function SCHEMA(e){
 const db=DB(e);
 const q=async s=>{try{await db.prepare(s).run()}catch(err){console.log("SCHEMA",err?.message||err)}};
 const col=async(t,c,d)=>{try{const r=await db.prepare(`PRAGMA table_info(${t})`).all();if(!(r.results||[]).some(x=>x.name===c))await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`)}catch{}};
 await col("tw_wars","intensity","INTEGER DEFAULT 1");
 await col("tw_wars","base_cost","INTEGER DEFAULT 25000");
 await col("tw_wars","intensity_cost","INTEGER DEFAULT 25000");
 await col("tw_wars","maintenance_cost","INTEGER DEFAULT 5000");
 await col("tw_wars","total_start_cost","INTEGER DEFAULT 30000");
 await col("tw_wars","operation_budget","INTEGER DEFAULT 0");
 await col("tw_wars","target_region_id","INTEGER");
 await col("tw_wars","war_type","TEXT DEFAULT 'STANDARD'");
 await col("tw_wars","started_at","TEXT");
 await col("tw_wars","updated_at","TEXT");
 await col("tw_wars","end_reason","TEXT");
 await col("tw_wars","ended_at","TEXT");
 await q(`CREATE TABLE IF NOT EXISTS tw_war_regions(id INTEGER PRIMARY KEY AUTOINCREMENT,country_id INTEGER NOT NULL,name TEXT NOT NULL,code TEXT NOT NULL,importance INTEGER DEFAULT 1,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_region_progress(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,region_id INTEGER NOT NULL,pressure INTEGER DEFAULT 0,advance INTEGER DEFAULT 0,conflict INTEGER DEFAULT 0,occupation INTEGER DEFAULT 0,stability INTEGER DEFAULT 0,attacker_control INTEGER DEFAULT 0,defender_control INTEGER DEFAULT 100,status TEXT DEFAULT 'CONTROLLED',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,UNIQUE(war_id,region_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_operation_units(id INTEGER PRIMARY KEY AUTOINCREMENT,operation_id INTEGER NOT NULL,item_id INTEGER NOT NULL,amount INTEGER DEFAULT 1,power INTEGER DEFAULT 0,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_sanctions(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER,issuer_country_id INTEGER NOT NULL,target_country_id INTEGER NOT NULL,type TEXT DEFAULT 'ECONOMIC',strength INTEGER DEFAULT 1,cost INTEGER DEFAULT 0,attacker_profit INTEGER DEFAULT 0,target_loss INTEGER DEFAULT 0,duration INTEGER DEFAULT 86400,expires_at TEXT,status TEXT DEFAULT 'ACTIVE',created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_equipment(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,player_id INTEGER NOT NULL,item_id INTEGER NOT NULL,quantity INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_tw_war_equipment_war ON tw_war_equipment(war_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_tw_war_equipment_player ON tw_war_equipment(player_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_tw_war_equipment_item ON tw_war_equipment(item_id)`);
}

function MULTI(i){return MULT[Math.max(0,Math.min(4,N(i)-1))]||1}
function WCOST(i){return Math.round(25000*MULTI(i))}
function MAINT(i){return Math.round(5000*MULTI(i))}
function OPD(t){return DUR[T(t)]||60}
function OPP(t){return BASE[T(t)]||15}

async function PLAYER(e){
 const db=DB(e),kv=KV(e),r=REQ(e);
 if(!r?.headers||!db)return null;
 const h=r.headers;
 let tok=(h.get("authorization")||h.get("x-auth-token")||h.get("x-token")||"").replace(/^Bearer\s+/i,"").trim();
 let pid=h.get("x-player-id")||"";
 let tg=h.get("x-telegram-id")||"";
 if(tok&&kv){
  try{
   const x=await kv.get(tok,"json");
   if(x){pid=x.player_id||x.playerId||pid;tg=x.telegram_id||x.telegramId||tg}
  }catch{}
 }
 let p=null;
 if(tok)p=await db.prepare(`SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.token=? LIMIT 1`).bind(tok).first().catch(()=>null);
 if(!p&&tg)p=await db.prepare(`SELECT * FROM players WHERE telegram_id=? LIMIT 1`).bind(String(tg)).first().catch(()=>null);
 if(!p&&pid)p=await db.prepare(`SELECT * FROM players WHERE id=? LIMIT 1`).bind(N(pid)).first().catch(()=>null);
 return p||null;
}

async function WALLET(db,pid){
 let w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=?`).bind(N(pid)).first();
 if(!w){await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run();w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=?`).bind(N(pid)).first()}
 return w||{player_id:N(pid),money:0,gold:0,diamonds:0};
}

async function MONEY(db,pid,amount){
 const w=await WALLET(db,pid),n=N(amount);
 if(N(w.money)<n)return false;
 await db.prepare(`UPDATE player_wallets SET money=money-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND money>=?`).bind(n,N(pid),n).run();
 const x=await db.prepare(`SELECT money FROM player_wallets WHERE player_id=?`).bind(N(pid)).first();
 return N(x?.money)>=0;
}

async function CREDIT(db,pid,amount){
 await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run();
 await db.prepare(`UPDATE player_wallets SET money=money+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=?`).bind(N(amount),N(pid)).run();
}

async function W(db,id){return await db.prepare(`SELECT * FROM tw_wars WHERE id=?`).bind(N(id)).first()}
async function REGION(db,id){return await db.prepare(`SELECT * FROM tw_war_regions WHERE id=?`).bind(N(id)).first()}
async function SEEDREGIONS(db,country){
 const a=(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY id`).bind(N(country.id)).all()).results||[];
 if(a.length)return a;
 const names=["پایتخت","منطقه مرکزی","منطقه شرقی","منطقه غربی","منطقه شمالی","منطقه جنوبی"];
 for(let i=0;i<names.length;i++)await db.prepare(`INSERT INTO tw_war_regions(country_id,name,code,importance) VALUES(?,?,?,?)`).bind(N(country.id),names[i],`${country.code||"REG"}_${i+1}`,i===0?5:3).run();
 return (await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY id`).bind(N(country.id)).all()).results||[];
}

async function EVENT(e,warId,type,actor,target,data={}){
 const db=DB(e);
 const content=JSON.stringify(data);
 let r;
 try{
  r=await db.prepare(`INSERT INTO tw_war_events(war_id,type,actor_country_id,target_country_id,data,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(warId),T(type),actor==null?null:N(actor),target==null?null:N(target),content).run();
 }catch{
  try{r=await db.prepare(`INSERT INTO tw_war_events(war_id,event_type,actor_country_id,target_country_id,payload,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(warId),T(type),actor==null?null:N(actor),target==null?null:N(target),content).run()}catch{}
 }
 try{await newsFromEvent(e,{war_id:N(warId),event:T(type),actor_country_id:actor,target_country_id:target,data:data})}catch(err){console.log("NEWS_EVENT",err?.message||err)}
 return r;
}

async function TARGETS(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const rows=(await db.prepare(`SELECT id,name,code,flag FROM countries WHERE id!=? ORDER BY name`).bind(N(p.country_id)).all()).results||[];
 for(const c of rows)c.regions=await SEEDREGIONS(db,c);
 return J({success:true,countries:rows});
}

async function ESTIMATE(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const b=await B(e),cid=N(b.target_country_id||b.country_id),i=Math.max(1,Math.min(5,N(b.intensity)||1));
 const c=await db.prepare(`SELECT * FROM countries WHERE id=?`).bind(cid).first();
 if(!c)return J({success:false,error:"کشور هدف پیدا نشد"},404);
 const rs=await SEEDREGIONS(db,c),rid=N(b.region_id||b.target_region_id)||N(rs[0]?.id);
 return J({success:true,target_country:c,regions:rs,target_region_id:rid,intensity:i,cost:{start:WCOST(i),maintenance:MAINT(i),total:WCOST(i)+MAINT(i)},predicted:{pressure:Math.round(10*MULTI(i)),duration_seconds:90+Math.round(30*MULTI(i))}});
}


async function CREATE(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);

 const b=await B(e);
 const dc=N(b.target_country_id||b.country_id);
 const i=Math.max(1,Math.min(5,N(b.intensity)||1));

 if(!dc||dc===N(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);

 const target=await db.prepare(`SELECT * FROM countries WHERE id=?`).bind(dc).first();
 if(!target)return J({success:false,error:"کشور هدف پیدا نشد"},404);

 const regs=await SEEDREGIONS(db,target);
 const rid=N(b.region_id||b.target_region_id)||N(regs[0]?.id);
 const reg=await REGION(db,rid);

 if(!reg||N(reg.country_id)!==dc)return J({success:false,error:"منطقه هدف نامعتبر است"},400);

 const requestedEquipment=Array.isArray(b.equipment)?b.equipment:[];
 const validatedEquipment=[];

 for(const x of requestedEquipment){
  const itemId=N(x.item_id||x.id);
  const quantity=Math.max(0,Math.floor(N(x.quantity)||0));

  if(!itemId||quantity<=0)continue;

  const item=await db.prepare(
   `SELECT id,name,active FROM tw_store_items WHERE id=? AND active=1`
  ).bind(itemId).first();

  if(!item){
   return J({
    success:false,
    error:"تجهیزات انتخاب‌شده نامعتبر است",
    item_id:itemId
   },400);
  }

  const inv=await db.prepare(
   `SELECT amount FROM tw_inventory WHERE player_id=? AND item_id=?`
  ).bind(N(p.id),itemId).first();

  const available=N(inv?.amount);

  if(available<quantity){
   return J({
    success:false,
    error:`تعداد کافی از ${item.name} موجود نیست`,
    item_id:itemId,
    requested:quantity,
    available
   },400);
  }

  validatedEquipment.push({
   item_id:itemId,
   quantity,
   available,
   name:item.name
  });
 }

 const active=await db.prepare(
  `SELECT id FROM tw_wars
   WHERE status IN ('ACTIVE','PENDING')
   AND (
    (attacker_country_id=? AND defender_country_id=?)
    OR
    (attacker_country_id=? AND defender_country_id=?)
   )
   LIMIT 1`
 ).bind(
  N(p.country_id),
  dc,
  dc,
  N(p.country_id)
 ).first();

 if(active){
  return J({
   success:false,
   error:"این دو کشور در حال حاضر درگیر جنگ هستند",
   war_id:N(active.id)
  },409);
 }

 const start=WCOST(i);
 const maint=MAINT(i);
 const total=start+maint;

 const wlt=await WALLET(db,p.id);

 if(N(wlt.money)<total){
  return J({
   success:false,
   error:"موجودی کافی نیست",
   required:total,
   balance:N(wlt.money)
  },400);
 }

 await MONEY(db,p.id,total);

 let r;

 try{
  r=await db.prepare(
   `INSERT INTO tw_wars(
    attacker_country_id,
    defender_country_id,
    status,
    intensity,
    base_cost,
    intensity_cost,
    maintenance_cost,
    total_start_cost,
    operation_budget,
    target_region_id,
    war_type,
    started_at,
    updated_at
   )
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`
  ).bind(
   N(p.country_id),
   dc,
   "ACTIVE",
   i,
   25000,
   start,
   maint,
   total,
   Math.round(start*2),
   rid,
   String(b.war_type||"STANDARD"),
   new Date().toISOString()
  ).run();
 }catch(err){
  await CREDIT(db,p.id,total);

  return J({
   success:false,
   error:"WAR_CREATE_FAILED",
   message:err?.message||String(err)
  },500);
 }

 const id=N(r?.meta?.last_row_id);

 if(!id){
  await CREDIT(db,p.id,total);

  return J({
   success:false,
   error:"WAR_ID_NOT_CREATED"
  },500);
 }

 try{
  await db.prepare(
   `INSERT OR IGNORE INTO tw_war_region_progress(
    war_id,
    region_id,
    pressure,
    advance,
    conflict,
    occupation,
    stability,
    attacker_control,
    defender_control,
    status
   )
   VALUES(?,?,0,0,0,0,0,0,0,100,'CONTROLLED')`
  ).bind(id,rid).run();
 }catch(err){
  console.log("WAR_REGION_PROGRESS",err?.message||err);
 }

 try{
  await db.prepare(
   `INSERT OR IGNORE INTO tw_war_scores(
    war_id,
    country_id,
    score,
    momentum,
    supply,
    stability
   )
   VALUES(?,?,0,0,100,100),(?,?,0,0,100,100)`
  ).bind(
   id,
   N(p.country_id),
   id,
   dc
  ).run();
 }catch(err){
  console.log("WAR_SCORE",err?.message||err);
 }

 try{
  await db.prepare(
   `INSERT OR IGNORE INTO tw_war_commanders(
    war_id,
    player_id,
    country_id,
    role,
    created_at
   )
   VALUES(?,?,?,'COMMANDER',CURRENT_TIMESTAMP)`
  ).bind(
   id,
   N(p.id),
   N(p.country_id)
  ).run();
 }catch(err){
  console.log("WAR_COMMANDER",err?.message||err);
 }

 try{
  await db.prepare(
   `INSERT INTO player_wallets(player_id,money)
    VALUES(?,?)
    ON CONFLICT(player_id)
    DO UPDATE SET money=money`
  ).bind(
   N(p.id),
   N(wlt.money)-total
  ).run();
 }catch(err){
  console.log("WAR_WALLET_SYNC",err?.message||err);
 }

 try{
  await db.prepare(
   `INSERT INTO tw_economy_transactions(
    player_id,
    type,
    amount,
    balance_after,
    description,
    created_at
   )
   VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`
  ).bind(
   N(p.id),
   "WAR_START",
   -total,
   N(wlt.money)-total,
   `هزینه آغاز جنگ ${id}`
  ).run();
 }catch(err){
  console.log("WAR_TRANSACTION",err?.message||err);
 }

 const savedEquipment=[];

 for(const x of validatedEquipment){
  const result=await db.prepare(
   `UPDATE tw_inventory
    SET amount=amount-?,
        updated_at=CURRENT_TIMESTAMP
    WHERE player_id=?
    AND item_id=?
    AND amount>=?`
  ).bind(
   x.quantity,
   N(p.id),
   x.item_id,
   x.quantity
  ).run();

  if(!result?.success){
   console.log(
    "WAR_EQUIPMENT_DEDUCT_FAILED",
    x.item_id,
    x.quantity
   );
   continue;
  }

  try{
   await db.prepare(
    `INSERT INTO tw_war_equipment(
     war_id,
     player_id,
     item_id,
     quantity,
     created_at
    )
    VALUES(?,?,?,?,?)`
   ).bind(
    id,
    N(p.id),
    x.item_id,
    x.quantity,
    NOW()
   ).run();

   savedEquipment.push({
    item_id:x.item_id,
    name:x.name,
    quantity:x.quantity
   });
  }catch(err){
   console.log(
    "WAR_EQUIPMENT_SAVE",
    err?.message||err
   );
  }
 }

 await EVENT(
  e,
  id,
  "WAR_DECLARED",
  p.country_id,
  dc,
  {
   intensity:i,
   region_id:rid,
   cost:total,
   equipment:savedEquipment
  }
 );

 return J({
  success:true,
  war_id:id,
  intensity:i,
  target_region:reg,
  cost:{
   start,
   maintenance:maint,
   total
  },
  equipment:savedEquipment
 });
}
  
async function LOADOUT(e,pid,loadout){
 const db=DB(e),arr=Array.isArray(loadout)?loadout:[];
 if(!arr.length)return{power:0,units:[]};
 const units=[],updates=[];
 for(const x of arr){
  const item=await db.prepare(`SELECT * FROM tw_store_items WHERE id=? AND active=1`).bind(N(x.item_id||x.id)).first();
  const amount=Math.max(1,N(x.amount)||1);
  if(!item)return{error:"تجهیزات نامعتبر است"};
  const inv=await db.prepare(`SELECT amount FROM tw_inventory WHERE player_id=? AND item_id=?`).bind(N(pid),N(item.id)).first();
  if(N(inv?.amount)<amount)return{error:`تعداد کافی از ${item.name} موجود نیست`};
  const power=Math.round((N(item.damage)+N(item.defense)+N(item.accuracy)+N(item.range_value))/4);
  units.push({item,amount,power});
  updates.push({id:N(item.id),amount});
 }
 for(const x of updates)await db.prepare(`UPDATE tw_inventory SET amount=amount-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=? AND amount>=?`).bind(x.amount,N(pid),x.id,x.amount).run();
 return{power:units.reduce((a,x)=>a+x.power*x.amount,0),units};
}

async function RESOLVE(e,op){
 const db=DB(e);
 const w=await W(db,op.war_id);
 if(!w)return;
 const m=JSONSAFE(op.meta,{});
 const now=NOW();
 if(now<N(m.resolve_at))return;
 const side=N(op.country_id)===N(w.attacker_country_id)?"A":"D";
 const prog=await db.prepare(`SELECT * FROM tw_war_region_progress WHERE war_id=? AND region_id=?`).bind(N(w.id),N(op.region_id||w.target_region_id)).first();
 if(!prog)return;
 const intensity=MULTI(w.intensity);
 const equipmentPower=N(m.equipment_power);
 const delta=Math.max(2,Math.round((N(op.power)+equipmentPower/3)*0.12*intensity));
 let a=N(prog.attacker_control),d=N(prog.defender_control),pressure=N(prog.pressure),advance=N(prog.advance),conflict=N(prog.conflict),occupation=N(prog.occupation),stability=N(prog.stability);
 if(side==="A"){a=Math.min(100,a+delta);d=Math.max(0,100-a);pressure=Math.min(100,pressure+delta);advance=Math.min(100,advance+Math.round(delta*.7));conflict=Math.min(100,conflict+Math.round(delta*.5));if(a>=40)occupation=Math.min(100,occupation+Math.round(delta*.5));if(a>=75)stability=Math.min(100,stability+Math.round(delta*.35))}
 else{a=Math.max(0,a-Math.round(delta*.65));d=Math.min(100,100-a);pressure=Math.max(0,pressure-Math.round(delta*.5));stability=Math.max(0,stability-Math.round(delta*.2))}
 let status=a>=100?"CAPTURED":a>=75?"OCCUPIED":a>=40?"CONTESTED":a>0?"ADVANCING":"CONTROLLED";
 await db.prepare(`UPDATE tw_war_region_progress SET pressure=?,advance=?,conflict=?,occupation=?,stability=?,attacker_control=?,defender_control=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(pressure,advance,conflict,occupation,stability,a,d,status,N(prog.id)).run();
 if(status!==prog.status)await EVENT(e,w.id,status==="CAPTURED"?"REGION_CAPTURED":status==="OCCUPIED"?"REGION_OCCUPIED":"FRONT_ADVANCED",op.country_id,w.defender_country_id,{region_id:N(op.region_id||w.target_region_id),control:a,status});
 await db.prepare(`UPDATE tw_war_operations SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE id=?`).bind(N(op.id)).run();
 await EVENT(e,w.id,"OPERATION_COMPLETED",op.country_id,side==="A"?w.defender_country_id:w.attacker_country_id,{operation_id:N(op.id),type:op.type,region_id:N(op.region_id||w.target_region_id),control:a,status});
}

async function RESOLVE_PENDING(e,id){
 const db=DB(e);
 const rows=(await db.prepare(`SELECT * FROM tw_war_operations WHERE war_id=? AND status='PENDING' ORDER BY id ASC`).bind(N(id)).all()).results||[];
 for(const op of rows)await RESOLVE(e,op);
}

async function OP(e,id,body=null){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await RESOLVE_PENDING(e,id);
 if(!["ACTIVE","PENDING"].includes(T(w.status)))return J({success:false,error:"جنگ فعال نیست"},400);
 if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
 const b=body||await B(e),type=T(b.type||"OFFENSIVE"),rid=N(b.region_id||b.target_region_id)||N(w.target_region_id),i=Math.max(1,Math.min(5,N(b.intensity)||N(w.intensity)||1));
 if(!DUR[type])return J({success:false,error:"نوع عملیات نامعتبر است"},400);
 const reg=await REGION(db,rid);
 if(!reg)return J({success:false,error:"منطقه پیدا نشد"},404);
 const load=await LOADOUT(e,p.id,b.loadout||[]);
 if(load.error)return J({success:false,error:load.error},400);
 const cost=Math.round((3000+OPP(type)*200)*MULTI(i));
 const wallet=await WALLET(db,p.id);
 if(N(wallet.money)<cost)return J({success:false,error:"موجودی کافی نیست",required:cost,balance:N(wallet.money)},400);
 await MONEY(db,p.id,cost);
 const started=NOW(),resolve=started+OPD(type)*1000;
 let r;
 try{
  r=await db.prepare(`INSERT INTO tw_war_operations(war_id,country_id,region_id,type,status,power,intensity,started_at,resolve_at,meta) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),rid,type,"PENDING",OPP(type),i,new Date(started).toISOString(),new Date(resolve).toISOString(),JSON.stringify({resolve_at:resolve,equipment_power:load.power,status:STATUS[type],cost})).run();
 }catch(err){
  await CREDIT(db,p.id,cost);
  return J({success:false,error:"OPERATION_CREATE_FAILED",message:err?.message||String(err)},500);
 }
 const oid=N(r?.meta?.last_row_id);
 for(const u of load.units)try{await db.prepare(`INSERT INTO tw_war_operation_units(operation_id,item_id,amount,power) VALUES(?,?,?,?)`).bind(oid,N(u.item.id),u.amount,u.power).run()}catch{}
 try{await db.prepare(`INSERT INTO tw_economy_transactions(player_id,type,amount,balance_after,description,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(p.id),"WAR_OPERATION",-cost,N(wallet.money)-cost,`عملیات ${type}`).run()}catch{}
 await EVENT(e,id,"OPERATION_STARTED",p.country_id,N(p.country_id)===N(w.attacker_country_id)?w.defender_country_id:w.attacker_country_id,{operation_id:oid,type,region_id:rid,intensity:i,resolve_at:resolve});
 return J({success:true,operation_id:oid,type,status:"PENDING",status_label:STATUS[type],remaining_seconds:OPD(type),cost,region:reg,equipment_power:load.power});
}

async function OPS(e,id){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 await RESOLVE_PENDING(e,id);
 const rows=(await db.prepare(`SELECT o.*,r.name region_name FROM tw_war_operations o LEFT JOIN tw_war_regions r ON r.id=o.region_id WHERE o.war_id=? ORDER BY o.id DESC LIMIT 100`).bind(N(id)).all()).results||[];
 const now=NOW();
 for(const x of rows){
  const m=JSONSAFE(x.meta,{});
  x.remaining_seconds=x.status==="PENDING"?Math.max(0,Math.ceil((N(m.resolve_at)-now)/1000)):0;
  x.status_label=x.status==="PENDING"?(STATUS[T(x.type)]||"در حال اجرا"):x.status==="COMPLETED"?"تکمیل شد":"لغو شد";
 }
 return J({success:true,operations:rows});
}

async function VIEW(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await RESOLVE_PENDING(e,id);
 const regions=(await db.prepare(`SELECT rp.*,r.name region_name,r.code region_code FROM tw_war_region_progress rp LEFT JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=?`).bind(N(id)).all()).results||[];
 return J({success:true,war:await W(db,id),regions});
}

async function SUMMARY(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await RESOLVE_PENDING(e,id);
 const regions=(await db.prepare(`SELECT rp.*,r.name region_name,r.code region_code FROM tw_war_region_progress rp LEFT JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=?`).bind(N(id)).all()).results||[];
 const operations=(await db.prepare(`SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
 const events=(await db.prepare(`SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
const sanctions=(await db.prepare(`SELECT * FROM tw_war_sanctions WHERE status='ACTIVE' AND (issuer_country_id=? OR target_country_id=?)`).bind(N(w.attacker_country_id),N(w.defender_country_id)).all()).results||[];
return J({success:true,war:await W(db,id),regions,operations,events,sanctions});
}

async function LIST(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const rows=(await db.prepare(`SELECT w.*,ac.name attacker_name,ac.code attacker_code,ac.flag attacker_flag,dc.name defender_name,dc.code defender_code,dc.flag defender_flag FROM tw_wars w LEFT JOIN countries ac ON ac.id=w.attacker_country_id LEFT JOIN countries dc ON dc.id=w.defender_country_id WHERE w.status IN ('ACTIVE','PENDING') AND (w.attacker_country_id=? OR w.defender_country_id=?) ORDER BY w.id DESC`).bind(N(p.country_id),N(p.country_id)).all()).results||[];
 return J({success:true,wars:rows});
}

async function FRONT(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT f.*,r.name region_name,r.code region_code FROM tw_war_fronts f LEFT JOIN tw_war_regions r ON r.id=f.region_id WHERE f.war_id=? ORDER BY f.id`).bind(N(id)).all()).results||[];
 return J({success:true,fronts:rows});
}

async function OBJECTIVES(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id`).bind(N(id)).all()).results||[];
 return J({success:true,objectives:rows});
}

async function COMMANDERS(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT wc.*,p.username,c.name country_name,c.flag country_flag FROM tw_war_commanders wc LEFT JOIN players p ON p.id=wc.player_id LEFT JOIN countries c ON c.id=wc.country_id WHERE wc.war_id=? ORDER BY wc.id`).bind(N(id)).all()).results||[];
 return J({success:true,commanders:rows});
}

async function SCORE(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT ws.*,c.name country_name,c.code country_code,c.flag country_flag FROM tw_war_scores ws LEFT JOIN countries c ON c.id=ws.country_id WHERE ws.war_id=? ORDER BY ws.score DESC`).bind(N(id)).all()).results||[];
 return J({success:true,scores:rows});
}

async function TIMELINE(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await RESOLVE_PENDING(e,id);
 const rows=(await db.prepare(`SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 200`).bind(N(id)).all()).results||[];
 return J({success:true,events:rows});
}

async function NEWS(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT * FROM news WHERE type='war' AND (country_id=? OR country_id=? OR content LIKE ?) ORDER BY id DESC LIMIT 100`).bind(N(w.attacker_country_id),N(w.defender_country_id),`%${id}%`).all()).results||[];
 return J({success:true,news:rows});
}

async function JOIN(e,id){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"کشور شما در این جنگ حضور ندارد"},403);
 await db.prepare(`INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role,created_at) VALUES(?,?,?,'COMMANDER',CURRENT_TIMESTAMP)`).bind(N(id),N(p.id),N(p.country_id)).run();
 return J({success:true,joined:true,war_id:N(id)});
}

async function LEAVE(e,id){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 await db.prepare(`DELETE FROM tw_war_commanders WHERE war_id=? AND player_id=?`).bind(N(id),N(p.id)).run();
 return J({success:true});
}

async function PEACE(e,id){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const w=await W(db,id),b=await B(e);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"عضو جنگ نیستید"},403);
 const receiver=N(p.country_id)===N(w.attacker_country_id)?N(w.defender_country_id):N(w.attacker_country_id);
 const r=await db.prepare(`INSERT INTO tw_war_peace(war_id,proposer_country_id,receiver_country_id,status,terms,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(id),N(p.country_id),receiver,"PROPOSED",JSON.stringify(b.terms||{})).run();
 await EVENT(e,id,"PEACE_PROPOSED",p.country_id,receiver,{peace_id:N(r?.meta?.last_row_id)});
 return J({success:true,peace_id:N(r?.meta?.last_row_id)});
}

async function PEACELIST(e,id){
 const db=DB(e),w=await W(db,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const rows=(await db.prepare(`SELECT wp.*,pc.name proposer_name,rc.name receiver_name FROM tw_war_peace wp LEFT JOIN countries pc ON pc.id=wp.proposer_country_id LEFT JOIN countries rc ON rc.id=wp.receiver_country_id WHERE wp.war_id=? ORDER BY wp.id DESC`).bind(N(id)).all()).results||[];
 return J({success:true,peace:rows});
}

async function PEACERESPONSE(e,id,pid){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const x=await db.prepare(`SELECT * FROM tw_war_peace WHERE id=? AND war_id=?`).bind(N(pid),N(id)).first();
 if(!x)return J({success:false,error:"درخواست صلح پیدا نشد"},404);
 if(N(x.receiver_country_id)!==N(p.country_id))return J({success:false,error:"این درخواست برای کشور شما نیست"},403);
 const b=await B(e),s=T(b.status||"REJECTED");
 await db.prepare(`UPDATE tw_war_peace SET status=?,responded_at=CURRENT_TIMESTAMP WHERE id=?`).bind(s,N(pid)).run();
 if(s==="ACCEPTED"){
  await db.prepare(`UPDATE tw_wars SET status='ENDED',end_reason='PEACE',ended_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(N(id)).run();
  await EVENT(e,id,"PEACE_ACCEPTED",p.country_id,x.proposer_country_id,{peace_id:N(pid)});
 }else{
  await EVENT(e,id,"PEACE_REJECTED",p.country_id,x.proposer_country_id,{peace_id:N(pid)});
 }
 return J({success:true,status:s});
}

async function SANCTION(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const b=await B(e),target=N(b.target_country_id),strength=Math.max(1,Math.min(5,N(b.strength)||1)),type=T(b.type||"ECONOMIC");
 if(!target||target===N(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);
 const c=await db.prepare(`SELECT id FROM countries WHERE id=?`).bind(target).first();
 if(!c)return J({success:false,error:"کشور هدف پیدا نشد"},404);
 const cost=10000*strength,profit=Math.round(cost*.35),loss=Math.round(cost*.5),duration=Math.max(3600,N(b.duration)||86400),expires=new Date(NOW()+duration*1000).toISOString();
 const w=await WALLET(db,p.id);
 if(N(w.money)<cost)return J({success:false,error:"موجودی کافی نیست",required:cost},400);
 await MONEY(db,p.id,cost);
 const r=await db.prepare(`INSERT INTO tw_war_sanctions(war_id,issuer_country_id,target_country_id,type,strength,cost,attacker_profit,target_loss,duration,expires_at,status) VALUES(?,?,?,?,?,?,?,?,?,?, 'ACTIVE')`).bind(N(b.war_id)||null,N(p.country_id),target,type,strength,cost,profit,loss,duration,expires).run();
 await CREDIT(db,p.id,profit);
 await EVENT(e,N(b.war_id)||0,"SANCTION_STARTED",p.country_id,target,{type,strength,cost,profit,loss});
 return J({success:true,sanction_id:N(r?.meta?.last_row_id),cost,profit,target_loss:loss,duration,expires_at:expires});
}

async function UNSANCTION(e,id,sid){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const s=await db.prepare(`SELECT * FROM tw_war_sanctions WHERE id=? AND (war_id=? OR war_id IS NULL)`).bind(N(sid),N(id)).first();
 if(!s)return J({success:false,error:"تحریم پیدا نشد"},404);
 if(N(s.issuer_country_id)!==N(p.country_id))return J({success:false,error:"شما صادرکننده این تحریم نیستید"},403);
 await db.prepare(`UPDATE tw_war_sanctions SET status='LIFTED' WHERE id=?`).bind(N(sid)).run();
 await EVENT(e,id,"SANCTION_LIFTED",p.country_id,s.target_country_id,{sanction_id:N(sid)});
 return J({success:true});
}

export async function war(request,env){
 const e={request,env,DB:env?.DB,AUTH_KV:env?.AUTH_KV};
 try{await SCHEMA(e)}catch(err){console.log("WAR_SCHEMA_ERROR",err?.message||err)}
 const u=new URL(request.url),p=u.pathname,m=request.method.toUpperCase();
 try{
  if(m==="GET"&&p==="/api/wars")return await LIST(e);
  if(m==="GET"&&p==="/api/wars/targets")return await TARGETS(e);
  if(m==="POST"&&p==="/api/wars/estimate")return await ESTIMATE(e);
  if(m==="POST"&&p==="/api/wars/create")return await CREATE(e);
  if(m==="GET"&&/^\/api\/wars\/\d+$/.test(p))return await VIEW(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/summary$/.test(p))return await SUMMARY(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/status$/.test(p))return await VIEW(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/operations$/.test(p))return await OPS(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/operations$/.test(p))return await OP(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/battle$/.test(p))return await OP(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/timeline$/.test(p))return await TIMELINE(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/news$/.test(p))return await NEWS(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/fronts$/.test(p))return await FRONT(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/objectives$/.test(p))return await OBJECTIVES(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/commanders$/.test(p))return await COMMANDERS(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/score$/.test(p))return await SCORE(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/join$/.test(p))return await JOIN(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/leave$/.test(p))return await LEAVE(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/peace$/.test(p))return await PEACE(e,p.split("/")[3]);
  if(m==="GET"&&/^\/api\/wars\/\d+\/peace$/.test(p))return await PEACELIST(e,p.split("/")[3]);
  if(m==="POST"&&/^\/api\/wars\/\d+\/peace\/\d+\/respond$/.test(p)){
   const a=p.split("/");
   return await PEACERESPONSE(e,a[3],a[5]);
  }
  if(m==="POST"&&p==="/api/wars/sanctions")return await SANCTION(e);
  if(m==="DELETE"&&/^\/api\/wars\/\d+\/sanctions\/\d+$/.test(p)){
   const a=p.split("/");
   return await UNSANCTION(e,a[3],a[5]);
  }
  return J({success:false,error:"WAR_ROUTE_NOT_FOUND",path:p},404);
 }catch(err){
  console.log("WAR_ERROR",err?.stack||err?.message||String(err));
  return J({success:false,error:"WAR_INTERNAL_ERROR",message:err?.message||String(err)},500);
 }
}
