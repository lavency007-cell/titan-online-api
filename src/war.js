import{newsFromEvent}from"./news.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const REQ=x=>x?.request||x;
const ENV=x=>x?.DB?x:x?.env||{};
const DB=x=>(x?.DB||x?.env?.DB);
const KV=x=>(x?.AUTH_KV||x?.env?.AUTH_KV);
const B=async x=>{const r=REQ(x);if(!r?.headers)return{};const c=r.headers.get("content-type")||"";return c.includes("json")?await r.json().catch(()=>({})):{}};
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
 if(!db)return;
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
 await col("tw_store_items","asset_type","TEXT DEFAULT 'GENERAL'");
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
   if(x){
    pid=x.player_id||x.playerId||pid;
    tg=x.telegram_id||x.telegramId||tg;
   }
  }catch{}
 }

 let p=null;

 if(tok){
  p=await db.prepare(`SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.token=? LIMIT 1`).bind(tok).first().catch(()=>null);
 }

 if(!p&&tg){
  p=await db.prepare(`SELECT * FROM players WHERE telegram_id=? LIMIT 1`).bind(String(tg)).first().catch(()=>null);
 }

 if(!p&&pid){
  p=await db.prepare(`SELECT * FROM players WHERE id=? LIMIT 1`).bind(N(pid)).first().catch(()=>null);
 }

 return p||null;
}

async function WALLET(db,pid){
 let w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=?`).bind(N(pid)).first();
 if(!w){
  await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run();
  w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=?`).bind(N(pid)).first();
 }
 return w||{player_id:N(pid),money:0,gold:0,diamonds:0};
}

async function MONEY(db,pid,amount){
 const n=Math.max(0,N(amount));
 if(n<=0)return true;
 const w=await WALLET(db,pid);
 if(N(w.money)<n)return false;
 const r=await db.prepare(`UPDATE player_wallets SET money=money-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND money>=?`).bind(n,N(pid),n).run();
 return !!r?.success;
}

async function CREDIT(db,pid,amount){
 const n=N(amount);
 if(!n)return;
 await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run();
 await db.prepare(`UPDATE player_wallets SET money=money+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=?`).bind(n,N(pid)).run();
}

async function W(db,id){
 return await db.prepare(`SELECT * FROM tw_wars WHERE id=?`).bind(N(id)).first();
}

async function REGION(db,id){
 if(!id)return null;
 return await db.prepare(`SELECT * FROM tw_war_regions WHERE id=?`).bind(N(id)).first();
}

async function SEEDREGIONS(db,country){
 if(!country?.id)return[];

 let rows=(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(country.id)).all()).results||[];

 if(rows.length)return rows;

 const names=["پایتخت","منطقه مرکزی","منطقه شرقی","منطقه غربی","منطقه شمالی","منطقه جنوبی"];

 for(let i=0;i<names.length;i++){
  await db.prepare(`INSERT INTO tw_war_regions(country_id,name,code,importance) VALUES(?,?,?,?)`).bind(
   N(country.id),
   names[i],
   `${country.code||"REG"}_${i+1}`,
   i===0?5:3
  ).run();
 }

 return(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(country.id)).all()).results||[];
}

async function EVENT(e,warId,type,actor,target,data={}){
 const db=DB(e);
 if(!db)return null;
 const content=JSON.stringify(data||{});
 let r=null;

 try{
  r=await db.prepare(`INSERT INTO tw_war_events(war_id,type,actor_country_id,target_country_id,data,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(
   N(warId),
   T(type),
   actor==null?null:N(actor),
   target==null?null:N(target),
   content
  ).run();
 }catch{
  try{
   r=await db.prepare(`INSERT INTO tw_war_events(war_id,event_type,actor_country_id,target_country_id,payload,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(
    N(warId),
    T(type),
    actor==null?null:N(actor),
    target==null?null:N(target),
    content
   ).run();
  }catch{}
 }

 try{
  await newsFromEvent(e,{
   war_id:N(warId),
   event:T(type),
   actor_country_id:actor,
   target_country_id:target,
   data:data||{}
  });
 }catch(err){
  console.log("NEWS_EVENT",err?.message||err);
 }

 return r;
}

async function TARGETS(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);

 const rows=(await db.prepare(`SELECT id,name,code,flag FROM countries WHERE id!=? ORDER BY name`).bind(N(p.country_id)).all()).results||[];

 for(const c of rows){
  c.regions=await SEEDREGIONS(db,c);
  c.region_count=c.regions.length;
 }

 return J({
  success:true,
  player_country_id:N(p.country_id),
  countries:rows
 });
}

async function ESTIMATE(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);

 const b=await B(e);
 const cid=N(b.target_country_id||b.country_id);
 const intensity=Math.max(1,Math.min(5,N(b.intensity)||1));

 if(!cid||cid===N(p.country_id)){
  return J({success:false,error:"کشور هدف نامعتبر است"},400);
 }

 const c=await db.prepare(`SELECT * FROM countries WHERE id=?`).bind(cid).first();

 if(!c)return J({success:false,error:"کشور هدف پیدا نشد"},404);

 const rs=await SEEDREGIONS(db,c);

 if(!rs.length){
  return J({success:false,error:"هیچ منطقه‌ای برای کشور هدف ایجاد نشد"},500);
 }

 const requestedRegion=N(b.region_id||b.target_region_id);
 const selected=requestedRegion?rs.find(x=>N(x.id)===requestedRegion):null;
 const region=selected||rs[0];

 const active=await db.prepare(`SELECT id FROM tw_wars WHERE status IN ('ACTIVE','PENDING') AND ((attacker_country_id=? AND defender_country_id=?) OR (attacker_country_id=? AND defender_country_id=?)) ORDER BY id DESC LIMIT 1`).bind(
  N(p.country_id),
  cid,
  cid,
  N(p.country_id)
 ).first();

 return J({
  success:true,
  target_country:c,
  regions:rs,
  target_region_id:N(region.id),
  selected_region:region,
  already_at_war:!!active,
  existing_war_id:active?N(active.id):null,
  intensity,
  cost:{
   start:WCOST(intensity),
   maintenance:MAINT(intensity),
   total:WCOST(intensity)+MAINT(intensity)
  },
  predicted:{
   pressure:Math.round(10*MULTI(intensity)),
   duration_seconds:90+Math.round(30*MULTI(intensity))
  }
 });
}

async function CREATE(e){
 const db=DB(e),p=await PLAYER(e);

 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);

 const b=await B(e);

 const dc=N(b.target_country_id||b.country_id);
 const intensity=Math.max(1,Math.min(5,N(b.intensity)||1));

 if(!dc||dc===N(p.country_id)){
  return J({success:false,error:"کشور هدف نامعتبر است"},400);
 }

 const target=await db.prepare(`SELECT * FROM countries WHERE id=?`).bind(dc).first();

 if(!target){
  return J({success:false,error:"کشور هدف پیدا نشد"},404);
 }

 const regs=await SEEDREGIONS(db,target);

 if(!regs.length){
  return J({
   success:false,
   error:"برای کشور هدف منطقه‌ای وجود ندارد",
   code:"NO_TARGET_REGIONS"
  },500);
 }

 const requestedRegion=N(b.region_id||b.target_region_id);

 let reg=null;

 if(requestedRegion){
  reg=regs.find(x=>N(x.id)===requestedRegion)||null;

  if(!reg){
   return J({
    success:false,
    error:"منطقه انتخاب‌شده برای کشور هدف معتبر نیست",
    code:"INVALID_REGION",
    region_id:requestedRegion,
    regions:regs
   },400);
  }
 }else{
  reg=regs[0];
 }

 const rid=N(reg.id);

 const active=await db.prepare(`SELECT id,attacker_country_id,defender_country_id,status FROM tw_wars WHERE status IN ('ACTIVE','PENDING') AND ((attacker_country_id=? AND defender_country_id=?) OR (attacker_country_id=? AND defender_country_id=?)) ORDER BY id DESC LIMIT 1`).bind(
  N(p.country_id),
  dc,
  dc,
  N(p.country_id)
 ).first();

 if(active){
  return J({
   success:false,
   error:"این دو کشور در حال حاضر درگیر جنگ هستند",
   code:"WAR_ALREADY_EXISTS",
   war_id:N(active.id),
   status:active.status
  },409);
 }

 const requestedEquipment=Array.isArray(b.equipment)?b.equipment:[];
 const validatedEquipment=[];

 for(const x of requestedEquipment){
  const itemId=N(x.item_id||x.id);
  const quantity=Math.max(0,Math.floor(N(x.quantity)||0));

  if(!itemId||quantity<=0)continue;

  const item=await db.prepare(`SELECT id,name,active FROM tw_store_items WHERE id=? AND active=1`).bind(itemId).first();

  if(!item){
   return J({
    success:false,
    error:"تجهیزات انتخاب‌شده نامعتبر است",
    item_id:itemId
   },400);
  }

  const inv=await db.prepare(`SELECT amount FROM tw_inventory WHERE player_id=? AND item_id=?`).bind(N(p.id),itemId).first();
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

 const start=WCOST(intensity);
 const maintenance=MAINT(intensity);
 const total=start+maintenance;
 const wallet=await WALLET(db,p.id);

 if(N(wallet.money)<total){
  return J({
   success:false,
   error:"موجودی کافی نیست",
   required:total,
   balance:N(wallet.money)
  },400);
 }

 let moneyDeducted=false;
 let warId=0;
 let savedEquipment=[];

 try{
  const moneyOk=await MONEY(db,p.id,total);

  if(!moneyOk){
   return J({
    success:false,
    error:"پرداخت هزینه آغاز جنگ انجام نشد",
    code:"WAR_PAYMENT_FAILED"
   },409);
  }

  moneyDeducted=true;

  const r=await db.prepare(`INSERT INTO tw_wars(attacker_country_id,defender_country_id,status,intensity,base_cost,intensity_cost,maintenance_cost,total_start_cost,operation_budget,target_region_id,war_type,started_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(
   N(p.country_id),
   dc,
   "ACTIVE",
   intensity,
   25000,
   start,
   maintenance,
   total,
   Math.round(start*2),
   rid,
   String(b.war_type||"STANDARD"),
   new Date().toISOString()
  ).run();

  warId=N(r?.meta?.last_row_id);

  if(!warId){
   throw new Error("WAR_ID_NOT_CREATED");
  }

  const createdWar=await W(db,warId);

  if(!createdWar){
   throw new Error("WAR_NOT_FOUND_AFTER_CREATE");
  }

  await db.prepare(`INSERT OR IGNORE INTO tw_war_region_progress(war_id,region_id,pressure,advance,conflict,occupation,stability,attacker_control,defender_control,status) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(
   warId,
   rid,
   0,
   0,
   0,
   0,
   0,
   0,
   100,
   "CONTROLLED"
  ).run();

  await db.prepare(`INSERT OR IGNORE INTO tw_war_scores(war_id,country_id,score,momentum,supply,stability) VALUES(?,?,0,0,100,100),(?,?,0,0,100,100)`).bind(
   warId,
   N(p.country_id),
   warId,
   dc
  ).run();

  await db.prepare(`INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role,created_at) VALUES(?,?,?,'COMMANDER',CURRENT_TIMESTAMP)`).bind(
   warId,
   N(p.id),
   N(p.country_id)
  ).run();

  for(const x of validatedEquipment){
   const result=await db.prepare(`UPDATE tw_inventory SET amount=amount-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=? AND amount>=?`).bind(
    x.quantity,
    N(p.id),
    x.item_id,
    x.quantity
   ).run();

   if(!result?.success){
    throw new Error(`WAR_EQUIPMENT_DEDUCT_FAILED_${x.item_id}`);
   }

   await db.prepare(`INSERT INTO tw_war_equipment(war_id,player_id,item_id,quantity,created_at) VALUES(?,?,?,?,?)`).bind(
    warId,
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
  }

  try{
   await db.prepare(`INSERT INTO tw_economy_transactions(player_id,type,amount,balance_after,description,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(
    N(p.id),
    "WAR_START",
    -total,
    N(wallet.money)-total,
    `هزینه آغاز جنگ ${warId}`
   ).run();
  }catch(err){
   console.log("WAR_TRANSACTION",err?.message||err);
  }

  await EVENT(
   e,
   warId,
   "WAR_DECLARED",
   p.country_id,
   dc,
   {
    intensity,
    region_id:rid,
    region_name:reg.name,
    cost:total,
    equipment:savedEquipment
   }
  );

  return J({
   success:true,
   war_id:warId,
   attacker_country_id:N(p.country_id),
   defender_country_id:dc,
   intensity,
   target_region:reg,
   target_region_id:rid,
   cost:{
    start,
    maintenance,
    total
   },
   equipment:savedEquipment
  });

 }catch(err){
  console.log("WAR_CREATE_FAILED",err?.stack||err?.message||String(err));

  if(warId){
   try{await db.prepare(`DELETE FROM tw_war_operation_units WHERE operation_id IN(SELECT id FROM tw_war_operations WHERE war_id=?)`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_operations WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_equipment WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_region_progress WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_scores WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_commanders WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_wars WHERE id=?`).bind(warId).run()}catch{}
  }

  if(savedEquipment.length){
   for(const x of savedEquipment){
    try{
     await db.prepare(`UPDATE tw_inventory SET amount=amount+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=?`).bind(
      x.quantity,
      N(p.id),
      x.item_id
     ).run();
    }catch{}
   }
  }

  if(moneyDeducted){
   try{await CREDIT(db,p.id,total)}catch{}
  }

  return J({
   success:false,
   error:"ساخت جنگ انجام نشد",
   code:"WAR_CREATE_FAILED",
   message:err?.message||String(err)
  },500);
 }
}

function ASSETTYPE(item){
 const raw=T(item?.asset_type||item?.equipment_type||item?.category||item?.type||item?.class||"");

 if(["AIR","AIRCRAFT","AIR_FORCE","AVIATION"].includes(raw))return"AIR";
 if(["GROUND","ARMY","LAND","GROUND_FORCE"].includes(raw))return"GROUND";
 if(["NAVAL","SEA","NAVY","SHIP"].includes(raw))return"NAVAL";
 if(["RECON","RECONNAISSANCE","SCOUT","INTELLIGENCE"].includes(raw))return"RECON";
 if(["DEFENSE","DEFENSIVE","AA","AIR_DEFENSE"].includes(raw))return"DEFENSE";
 if(["SUPPORT","LOGISTICS"].includes(raw))return"SUPPORT";

 const n=T(item?.name||"");

 if(/F-35|F35|F-22|F22|F-16|F16|FIGHTER|JET|AIRCRAFT|BOMBER|HELICOPTER|هواپیما|جنگنده|بمب.?افکن/.test(n))return"AIR";
 if(/TANK|APC|IFV|ARTILLERY|GROUND|INFANTRY|تانک|زرهی|توپخانه|نیروی زمینی/.test(n))return"GROUND";
 if(/SUBMARINE|CARRIER|DESTROYER|FRIGATE|SHIP|NAVAL|زیردریایی|ناو|کشتی/.test(n))return"NAVAL";
 if(/RECON|DRONE|UAV|SCOUT|شناسایی|پهپاد/.test(n))return"RECON";
 if(/DEFENSE|SAM|SHIELD|AIR DEFENSE|دفاع/.test(n))return"DEFENSE";

 return"GENERAL";
}

function OPTYPE_ASSET(type){
 const t=T(type);

 if(["AIR","MISSILE"].includes(t))return"AIR";
 if(["NAVAL","SUBMARINE"].includes(t))return"NAVAL";
 if(["GROUND","OFFENSIVE","COUNTER"].includes(t))return"GROUND";
 if(["RECON","INTELLIGENCE"].includes(t))return"RECON";
 if(["DEFENSIVE"].includes(t))return"DEFENSE";
 if(["SUPPORT","LOGISTICS"].includes(t))return"SUPPORT";

 return"GENERAL";
}

async function ASSETS(e,id,type="GENERAL"){
 const db=DB(e),p=await PLAYER(e);

 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 const w=await W(db,id);

 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);

if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id)){
 return J({success:false,error:"شما عضو این جنگ نیستید"},403);
}

const requested=T(type||"GENERAL");
const required=OPTYPE_ASSET(requested);

const rows=(await db.prepare(`
 SELECT i.item_id,i.amount,s.*
 FROM tw_inventory i
 JOIN tw_store_items s ON s.id=i.item_id
 WHERE i.player_id=? AND i.amount>0 AND s.active=1
 ORDER BY s.name
`).bind(N(p.id)).all()).results||[];

const assets=[];

for(const item of rows){
 const assetType=ASSETTYPE(item);

 if(required!=="GENERAL"&&assetType!==required)continue;

 const power=Math.max(
 1,
 Math.round(
  (
   N(item.damage)+
   N(item.defense)+
   N(item.accuracy)+
   N(item.range_value)
  )/4
 )
 );

 assets.push({
  item_id:N(item.item_id),
  name:item.name||"تجهیز",
  amount:N(item.amount),
  asset_type:assetType,
  power,
  damage:N(item.damage),
  defense:N(item.defense),
  accuracy:N(item.accuracy),
  range:N(item.range_value)
 });
}

return J({
 success:true,
 war_id:N(id),
 operation_type:requested,
 asset_type:required,
 assets
});
}

async function LOADOUT(e,pid,loadout,type="GENERAL"){
 const db=DB(e);
 const arr=Array.isArray(loadout)?loadout:[];

 if(!arr.length)return{power:0,units:[],total:0};

 const grouped=new Map();

 for(const x of arr){
  const itemId=N(x.item_id||x.id);
  const amount=Math.max(0,Math.floor(N(x.amount||x.quantity)||0));

  if(!itemId||amount<=0)continue;

  grouped.set(
   itemId,
   (grouped.get(itemId)||0)+amount
  );
 }

 const units=[];

 for(const [itemId,amount] of grouped){
  const item=await db.prepare(`
   SELECT *
   FROM tw_store_items
   WHERE id=? AND active=1
  `).bind(itemId).first();

  if(!item){
   return{
    error:"تجهیزات انتخاب‌شده نامعتبر است",
    item_id:itemId
   };
  }

  const assetType=ASSETTYPE(item);
  const requiredType=OPTYPE_ASSET(type);

  if(requiredType!=="GENERAL"&&assetType!==requiredType){
   return{
    error:"این تجهیز برای این نوع عملیات قابل استفاده نیست",
    item_id:itemId,
    asset_type:assetType,
    required_type:requiredType
   };
  }

  const inv=await db.prepare(`
   SELECT amount
   FROM tw_inventory
   WHERE player_id=? AND item_id=?
  `).bind(
   N(pid),
   itemId
  ).first();

  const available=N(inv?.amount);

  if(available<amount){
   return{
    error:`تعداد کافی از ${item.name} موجود نیست`,
    item_id:itemId,
    requested:amount,
    available
   };
  }

  const power=Math.max(
   1,
   Math.round(
    (
     N(item.damage)+
     N(item.defense)+
     N(item.accuracy)+
     N(item.range_value)
    )/4
   )
  );

  units.push({
   item,
   amount,
   power,
   asset_type:assetType,
   available
  });
 }

 return{
  power:units.reduce(
   (a,x)=>a+x.power*x.amount,
   0
  ),
  units,
  total:units.reduce(
   (a,x)=>a+x.amount,
   0
  )
 };
}

async function RESOLVE(e,op){
 const db=DB(e);
 const w=await W(db,op.war_id);

 if(!w)return;

 const m=JSONSAFE(op.meta,{});
 const now=NOW();

 if(now<N(m.resolve_at))return;

 const side=
  N(op.country_id)===N(w.attacker_country_id)
  ?"A"
  :"D";

 const regionId=
  N(op.region_id||w.target_region_id);

 const prog=await db.prepare(`
  SELECT *
  FROM tw_war_region_progress
  WHERE war_id=? AND region_id=?
 `).bind(
  N(w.id),
  regionId
 ).first();

 if(!prog)return;

 const intensity=MULTI(w.intensity);
 const equipmentPower=N(m.equipment_power);

 const delta=Math.max(
  2,
  Math.round(
   (N(op.power)+equipmentPower/3)*
   0.12*
   intensity
  )
 );

 let attackerControl=N(prog.attacker_control);
 let defenderControl=N(prog.defender_control);
 let pressure=N(prog.pressure);
 let advance=N(prog.advance);
 let conflict=N(prog.conflict);
 let occupation=N(prog.occupation);
 let stability=N(prog.stability);

 if(side==="A"){
  attackerControl=Math.min(
   100,
   attackerControl+delta
  );

  defenderControl=Math.max(
   0,
   100-attackerControl
  );

  pressure=Math.min(
   100,
   pressure+delta
  );

  advance=Math.min(
   100,
   advance+Math.round(delta*.7)
  );

  conflict=Math.min(
   100,
   conflict+Math.round(delta*.5)
  );

  if(attackerControl>=40){
   occupation=Math.min(
    100,
    occupation+Math.round(delta*.5)
   );
  }

  if(attackerControl>=75){
   stability=Math.min(
    100,
    stability+Math.round(delta*.35)
   );
  }
 }else{
  attackerControl=Math.max(
   0,
   attackerControl-Math.round(delta*.65)
  );

  defenderControl=Math.min(
   100,
   100-attackerControl
  );

  pressure=Math.max(
   0,
   pressure-Math.round(delta*.5)
  );

  stability=Math.max(
   0,
   stability-Math.round(delta*.2)
  );
 }

 const status=
  attackerControl>=100
  ?"CAPTURED"
  :attackerControl>=75
  ?"OCCUPIED"
  :attackerControl>=40
  ?"CONTESTED"
  :attackerControl>0
  ?"ADVANCING"
  :"CONTROLLED";

 await db.prepare(`
  UPDATE tw_war_region_progress
  SET
   pressure=?,
   advance=?,
   conflict=?,
   occupation=?,
   stability=?,
   attacker_control=?,
   defender_control=?,
   status=?,
   updated_at=CURRENT_TIMESTAMP
  WHERE id=?
 `).bind(
  pressure,
  advance,
  conflict,
  occupation,
  stability,
  attackerControl,
  defenderControl,
  status,
  N(prog.id)
 ).run();

 if(status!==prog.status){
  await EVENT(
   e,
   w.id,
   status==="CAPTURED"
    ?"REGION_CAPTURED"
    :status==="OCCUPIED"
    ?"REGION_OCCUPIED"
    :"FRONT_ADVANCED",
   op.country_id,
   w.defender_country_id,
   {
    region_id:regionId,
    control:attackerControl,
    status
   }
  );
 }

 await db.prepare(`
  UPDATE tw_war_operations
  SET status='COMPLETED',
      completed_at=CURRENT_TIMESTAMP
  WHERE id=?
 `).bind(
  N(op.id)
 ).run();

 await EVENT(
  e,
  w.id,
  "OPERATION_COMPLETED",
  op.country_id,
  side==="A"
   ?w.defender_country_id
   :w.attacker_country_id,
  {
   operation_id:N(op.id),
   type:op.type,
   region_id:regionId,
   control:attackerControl,
   status
  }
 );
}

async function RESOLVE_PENDING(e,id){
 const db=DB(e);

 const rows=(await db.prepare(`
  SELECT *
  FROM tw_war_operations
  WHERE war_id=? AND status='PENDING'
  ORDER BY id ASC
 `).bind(
  N(id)
 ).all()).results||[];

 for(const op of rows){
  await RESOLVE(e,op);
 }
}

async function OP(e,id,body=null){
 const db=DB(e);
 const p=await PLAYER(e);

 if(!p){
  return J({
   success:false,
   error:"احراز هویت ناموفق است"
  },401);
 }

 const w=await W(db,id);

 if(!w){
  return J({
   success:false,
   error:"جنگ پیدا نشد"
  },404);
 }

 await RESOLVE_PENDING(e,id);

 if(!["ACTIVE","PENDING"].includes(T(w.status))){
  return J({
   success:false,
   error:"جنگ فعال نیست"
  },400);
 }

 if(
  N(p.country_id)!==N(w.attacker_country_id)&&
  N(p.country_id)!==N(w.defender_country_id)
 ){
  return J({
   success:false,
   error:"شما عضو این جنگ نیستید"
  },403);
 }

 const b=body||await B(e);

 const type=T(
  b.type||"OFFENSIVE"
 );

 const rid=N(
  b.region_id||
  b.target_region_id
 )||N(w.target_region_id);

 const intensity=Math.max(
  1,
  Math.min(
   5,
   N(b.intensity)||N(w.intensity)||1
  )
 );

 if(!DUR[type]){
  return J({
   success:false,
   error:"نوع عملیات نامعتبر است"
  },400);
 }

 const reg=await REGION(
  db,
  rid
 );

 if(!reg){
  return J({
   success:false,
   error:"منطقه پیدا نشد"
  },404);
 }

 if(N(reg.country_id)!==N(w.defender_country_id)){
  return J({
   success:false,
   error:"منطقه متعلق به کشور هدف این جنگ نیست"
  },400);
 }

 const load=await LOADOUT(
  e,
  p.id,
  b.loadout||b.equipment||[],
  type
 );

 if(load.error){
  return J({
   success:false,
   error:load.error,
   item_id:load.item_id||null,
   requested:load.requested||null,
   available:load.available||null
  },400);
 }

 if(!load.units.length){
  return J({
   success:false,
   error:"حداقل یک دارایی برای عملیات انتخاب کنید"
  },400);
 }

 const cost=Math.round(
  (3000+OPP(type)*200)*
  MULTI(intensity)
 );

 const wallet=await WALLET(
  db,
  p.id
 );

 if(N(wallet.money)<cost){
  return J({
   success:false,
   error:"موجودی کافی نیست",
   required:cost,
   balance:N(wallet.money)
  },400);
 }

 const started=NOW();
 const resolve=started+
  OPD(type)*1000;

 let operationId=0;
 const deducted=[];

 try{
  const r=await db.prepare(`
   INSERT INTO tw_war_operations(
    war_id,
    country_id,
    region_id,
    type,
    status,
    power,
    intensity,
    started_at,
    resolve_at,
    meta
   )
   VALUES(?,?,?,?,?,?,?,?,?,?)
  `).bind(
   N(id),
   N(p.country_id),
   rid,
   type,
   "PENDING",
   OPP(type),
   intensity,
   new Date(started).toISOString(),
   new Date(resolve).toISOString(),
   JSON.stringify({
    resolve_at:resolve,
    equipment_power:load.power,
    status:STATUS[type],
    cost,
    asset_count:load.total
   })
  ).run();

  operationId=N(
   r?.meta?.last_row_id
  );

  if(!operationId){
   throw new Error(
    "OPERATION_ID_NOT_CREATED"
   );
  }

  for(const u of load.units){
   const result=await db.prepare(`
    UPDATE tw_inventory
    SET
     amount=amount-?,
     updated_at=CURRENT_TIMESTAMP
    WHERE
     player_id=? AND
     item_id=? AND
     amount>=?
   `).bind(
    u.amount,
    N(p.id),
    N(u.item.id),
    u.amount
   ).run();

   if(!result?.success){
    throw new Error(
     `EQUIPMENT_DEDUCT_FAILED_${u.item.id}`
    );
   }

   deducted.push({
    item_id:N(u.item.id),
    amount:u.amount
   });

   await db.prepare(`
    INSERT INTO tw_war_operation_units(
     operation_id,
     item_id,
     amount,
     power
    )
    VALUES(?,?,?,?)
   `).bind(
    operationId,
    N(u.item.id),
    u.amount,
    u.power
   ).run();
  }

  const moneyOk=await MONEY(
   db,
   p.id,
   cost
  );

  if(!moneyOk){
   throw new Error(
    "OPERATION_PAYMENT_FAILED"
   );
  }

  try{
   await db.prepare(`
    INSERT INTO tw_economy_transactions(
     player_id,
     type,
     amount,
     balance_after,
     description,
     created_at
    )
    VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
   `).bind(
    N(p.id),
    "WAR_OPERATION",
    -cost,
    N(wallet.money)-cost,
    `عملیات ${type}`
   ).run();
  }catch(err){
   console.log(
    "WAR_OPERATION_TRANSACTION",
    err?.message||err
   );
  }

  const enemy=
   N(p.country_id)===
   N(w.attacker_country_id)
   ?N(w.defender_country_id)
   :N(w.attacker_country_id);

  await EVENT(
   e,
   id,
   "OPERATION_STARTED",
   p.country_id,
   enemy,
   {
    operation_id:operationId,
    type,
    region_id:rid,
    intensity,
    resolve_at:resolve,
    equipment:load.units.map(x=>({
     item_id:N(x.item.id),
     name:x.item.name,
     amount:x.amount,
     power:x.power,
     asset_type:x.asset_type
    }))
   }
  );

  return J({
   success:true,
   operation_id:operationId,
   type,
   status:"PENDING",
   status_label:STATUS[type],
   remaining_seconds:OPD(type),
   cost,
   region:reg,
   equipment_power:load.power,
   equipment:load.units.map(x=>({
    item_id:N(x.item.id),
    name:x.item.name,
    amount:x.amount,
    power:x.power,
    asset_type:x.asset_type
   }))
  });

 }catch(err){
  console.log(
   "WAR_OPERATION_FAILED",
   err?.stack||
   err?.message||
   String(err)
  );

  for(const x of deducted){
   try{
    await db.prepare(`
     UPDATE tw_inventory
     SET
      amount=amount+?,
      updated_at=CURRENT_TIMESTAMP
     WHERE player_id=? AND item_id=?
    `).bind(
     x.amount,
     N(p.id),
     x.item_id
    ).run();
   }catch{}
  }

  if(operationId){
   try{
    await db.prepare(`
     DELETE FROM tw_war_operation_units
     WHERE operation_id=?
    `).bind(
     operationId
    ).run();
   }catch{}

   try{
    await db.prepare(`
     DELETE FROM tw_war_operations
     WHERE id=?
    `).bind(
     operationId
    ).run();
   }catch{}
  }

  if(err?.message==="OPERATION_PAYMENT_FAILED"){
   try{
    await CREDIT(
     db,
     p.id,
     cost
    );
   }catch{}
  }

  return J({
   success:false,
   error:"عملیات ثبت نشد",
   code:"WAR_OPERATION_FAILED",
   message:err?.message||String(err)
  },500);
 }
}

async function OPS(e,id){
 const db=DB(e);
 const p=await PLAYER(e);

 if(!p){
  return J({
   success:false,
   error:"احراز هویت ناموفق است"
  },401);
 }

 await RESOLVE_PENDING(e,id);

 const rows=(await db.prepare(`
  SELECT
   o.*,
   r.name region_name,
   r.code region_code
  FROM tw_war_operations o
  LEFT JOIN tw_war_regions r
   ON r.id=o.region_id
  WHERE o.war_id=?
  ORDER BY o.id DESC
  LIMIT 100
 `).bind(
  N(id)
 ).all()).results||[];

 const now=NOW();

 for(const x of rows){
  const meta=JSONSAFE(
   x.meta,
   {}
  );

  x.remaining_seconds=
   x.status==="PENDING"
    ?Math.max(
      0,
      Math.ceil(
       (N(meta.resolve_at)-now)/1000
      )
     )
    :0;

  x.status_label=
   x.status==="PENDING"
    ?(STATUS[T(x.type)]||"در حال اجرا")
    :x.status==="COMPLETED"
    ?"تکمیل شد"
    :"لغو شد";

  x.equipment_power=
   N(meta.equipment_power);

  x.cost=N(meta.cost);

  const units=(await db.prepare(`
   SELECT
    u.*,
    s.name,
    s.asset_type
   FROM tw_war_operation_units u
   LEFT JOIN tw_store_items s
    ON s.id=u.item_id
   WHERE u.operation_id=?
   ORDER BY u.id
  `).bind(
   N(x.id)
  ).all()).results||[];

  x.equipment=units;
 }

 return J({
  success:true,
  operations:rows
 });
}

async function VIEW(e,id){
 const db=DB(e);
 const w=await W(db,id);

 if(!w){
  return J({
   success:false,
   error:"جنگ پیدا نشد"
  },404);
 }

 await RESOLVE_PENDING(
  e,
  id
 );

 const regions=(await db.prepare(`
  SELECT
   rp.*,
   r.name region_name,
   r.code region_code,
   r.country_id
  FROM tw_war_region_progress rp
  LEFT JOIN tw_war_regions r
   ON r.id=rp.region_id
  WHERE rp.war_id=?
  ORDER BY r.importance DESC,r.id ASC
 `).bind(
  N(id)
 ).all()).results||[];

 return J({
  success:true,
  war:await W(db,id),
  regions
 });
}

async function LIST(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

 await SCHEMA(e);

 const rows=(await db.prepare(`
  SELECT *
  FROM tw_wars
  ORDER BY
   CASE status
    WHEN 'ACTIVE' THEN 1
    WHEN 'PENDING' THEN 2
    ELSE 3
   END,
   id DESC
  LIMIT 100
 `).all()).results||[];

 for(const w of rows){
  const attacker=await db.prepare(`
   SELECT id,name,code,flag
   FROM countries
   WHERE id=?
  `).bind(N(w.attacker_country_id)).first();

  const defender=await db.prepare(`
   SELECT id,name,code,flag
   FROM countries
   WHERE id=?
  `).bind(N(w.defender_country_id)).first();

  const region=await REGION(
   db,
   N(w.target_region_id)
  );

  const progress=region?await db.prepare(`
   SELECT *
   FROM tw_war_region_progress
   WHERE war_id=? AND region_id=?
   LIMIT 1
  `).bind(
   N(w.id),
   N(region.id)
  ).first():null;

  w.attacker=attacker||null;
  w.defender=defender||null;
  w.target_region=region||null;
  w.region_progress=progress||null;
 }

 return J({
  success:true,
  wars:rows
 });
}

async function SUMMARY(e,id){
 const db=DB(e);
 const w=await W(db,id);

 if(!w){
  return J({
   success:false,
   error:"جنگ پیدا نشد"
  },404);
 }

 await RESOLVE_PENDING(
  e,
  id
 );

 const regions=(await db.prepare(`
  SELECT
   rp.*,
   r.name region_name,
   r.code region_code,
   r.country_id
  FROM tw_war_region_progress rp
  LEFT JOIN tw_war_regions r
   ON r.id=rp.region_id
  WHERE rp.war_id=?
  ORDER BY r.importance DESC,r.id ASC
 `).bind(
  N(id)
 ).all()).results||[];

 const operations=(await db.prepare(`
  SELECT *
  FROM tw_war_operations
  WHERE war_id=?
  ORDER BY id DESC
  LIMIT 100
 `).bind(
  N(id)
 ).all()).results||[];

 const events=(await db.prepare(`
  SELECT *
  FROM tw_war_events
  WHERE war_id=?
  ORDER BY id DESC
  LIMIT 100
 `).bind(
  N(id)
 ).all()).results||[];

 const sanctions=(await db.prepare(`
  SELECT *
  FROM tw_war_sanctions
  WHERE status='ACTIVE'
   AND (
    issuer_country_id=?
    OR target_country_id=?
   )
 `).bind(
  N(w.attacker_country_id),
  N(w.defender_country_id)
 ).all()).results||[];

 return J({
  success:true,
  war:await W(db,id),
  regions,
  operations,
  events,
  sanctions
 });
}
