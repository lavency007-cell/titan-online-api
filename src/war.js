import{newsFromEvent}from"./news.js";
const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-headers":"Content-Type, Authorization, X-Auth-Token, X-Token, X-Telegram-Id, X-Player-Id","access-control-allow-methods":"GET,POST,OPTIONS"}});
const REQ=x=>x?.request||x;
const DB=x=>x?.DB||x?.env?.DB;
const KV=x=>x?.AUTH_KV||x?.env?.AUTH_KV;
const B=async x=>{const r=REQ(x);try{return(r.headers.get("content-type")||"").includes("json")?await r.json():{}}catch{return{}}};
const N=x=>Number(x||0);
const T=x=>String(x||"").toUpperCase();
const NOW=()=>Date.now();
const JSONSAFE=(x,d={})=>{try{return typeof x==="string"?JSON.parse(x):x||d}catch{return d}};
const DUR={MISSILE:60,SUBMARINE:120,AIR:45,GROUND:90,OFFENSIVE:90,DEFENSIVE:60,RECON:30,SUPPORT:60,LOGISTICS:90,INTELLIGENCE:30,ECONOMIC:60,COUNTER:75};
const BASE={MISSILE:30,SUBMARINE:28,AIR:25,GROUND:27,OFFENSIVE:25,DEFENSIVE:20,RECON:12,SUPPORT:16,LOGISTICS:90,INTELLIGENCE:15,ECONOMIC:13,COUNTER:22};
const STATUS={MISSILE:"در مسیر",SUBMARINE:"در حال نزدیک شدن",AIR:"در مسیر هوایی",GROUND:"در حال پیشروی",OFFENSIVE:"در حال عملیات",DEFENSIVE:"در حال دفاع",RECON:"در حال شناسایی",SUPPORT:"در حال پشتیبانی",LOGISTICS:"در حال انتقال تدارکات",INTELLIGENCE:"در حال جمع‌آوری اطلاعات",ECONOMIC:"در حال فشار اقتصادی",COUNTER:"در حال ضدعملیات"};
const MULT=[1,1.5,2,3,4];
const MULTI=i=>MULT[Math.max(0,Math.min(4,N(i)-1))]||1;
const WCOST=i=>Math.round(25000*MULTI(i));
const MAINT=i=>Math.round(5000*MULTI(i));
const OPD=t=>DUR[T(t)]||60;
const OPP=t=>BASE[T(t)]||15;

async function SCHEMA(e){
 const db=DB(e);if(!db)return;
 const q=async s=>{try{await db.prepare(s).run()}catch(err){console.log("WAR_SCHEMA",err?.message||err)}};
 const col=async(t,c,d)=>{try{const r=await db.prepare(`PRAGMA table_info(${t})`).all();if(!(r.results||[]).some(x=>x.name===c))await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`)}catch{}};
 await q(`CREATE TABLE IF NOT EXISTS tw_wars(id INTEGER PRIMARY KEY AUTOINCREMENT,attacker_country_id INTEGER NOT NULL,defender_country_id INTEGER NOT NULL,status TEXT DEFAULT 'ACTIVE',intensity INTEGER DEFAULT 1,base_cost INTEGER DEFAULT 25000,intensity_cost INTEGER DEFAULT 25000,maintenance_cost INTEGER DEFAULT 5000,total_start_cost INTEGER DEFAULT 30000,operation_budget INTEGER DEFAULT 0,target_region_id INTEGER,war_type TEXT DEFAULT 'STANDARD',started_at TEXT,updated_at TEXT,end_reason TEXT,ended_at TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_regions(id INTEGER PRIMARY KEY AUTOINCREMENT,country_id INTEGER NOT NULL,name TEXT NOT NULL,code TEXT NOT NULL,importance INTEGER DEFAULT 1,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_region_progress(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,region_id INTEGER NOT NULL,pressure INTEGER DEFAULT 0,advance INTEGER DEFAULT 0,conflict INTEGER DEFAULT 0,occupation INTEGER DEFAULT 0,stability INTEGER DEFAULT 0,attacker_control INTEGER DEFAULT 0,defender_control INTEGER DEFAULT 100,status TEXT DEFAULT 'CONTROLLED',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,UNIQUE(war_id,region_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_operations(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,country_id INTEGER NOT NULL,region_id INTEGER NOT NULL,type TEXT NOT NULL,status TEXT DEFAULT 'PENDING',power INTEGER DEFAULT 0,intensity INTEGER DEFAULT 1,started_at TEXT,resolve_at TEXT,completed_at TEXT,meta TEXT DEFAULT '{}')`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_operation_units(id INTEGER PRIMARY KEY AUTOINCREMENT,operation_id INTEGER NOT NULL,item_id INTEGER NOT NULL,amount INTEGER DEFAULT 1,power INTEGER DEFAULT 0,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_events(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,type TEXT,actor_country_id INTEGER,target_country_id INTEGER,data TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_scores(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,country_id INTEGER NOT NULL,score INTEGER DEFAULT 0,momentum INTEGER DEFAULT 0,supply INTEGER DEFAULT 100,stability INTEGER DEFAULT 100,UNIQUE(war_id,country_id))`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_commanders(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,player_id INTEGER NOT NULL,country_id INTEGER NOT NULL,role TEXT DEFAULT 'COMMANDER',created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_equipment(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,player_id INTEGER NOT NULL,item_id INTEGER NOT NULL,quantity INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_sanctions(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER,issuer_country_id INTEGER NOT NULL,target_country_id INTEGER NOT NULL,type TEXT DEFAULT 'ECONOMIC',strength INTEGER DEFAULT 1,cost INTEGER DEFAULT 0,attacker_profit INTEGER DEFAULT 0,target_loss INTEGER DEFAULT 0,duration INTEGER DEFAULT 86400,expires_at TEXT,status TEXT DEFAULT 'ACTIVE',created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_war_eq_war ON tw_war_equipment(war_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_war_eq_player ON tw_war_equipment(player_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_war_op_war ON tw_war_operations(war_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_war_event_war ON tw_war_events(war_id)`);
 await col("tw_store_items","asset_type","TEXT DEFAULT 'GENERAL'");
 for(const x of [["tw_wars","intensity","INTEGER DEFAULT 1"],["tw_wars","base_cost","INTEGER DEFAULT 25000"],["tw_wars","intensity_cost","INTEGER DEFAULT 25000"],["tw_wars","maintenance_cost","INTEGER DEFAULT 5000"],["tw_wars","total_start_cost","INTEGER DEFAULT 30000"],["tw_wars","operation_budget","INTEGER DEFAULT 0"],["tw_wars","target_region_id","INTEGER"],["tw_wars","war_type","TEXT DEFAULT 'STANDARD'"],["tw_wars","started_at","TEXT"],["tw_wars","updated_at","TEXT"],["tw_wars","end_reason","TEXT"],["tw_wars","ended_at","TEXT"]])await col(x[0],x[1],x[2]);
}

async function PLAYER(e){
 const db=DB(e),kv=KV(e),r=REQ(e);if(!db||!r?.headers)return null;
 const h=r.headers;
 let tok=(h.get("authorization")||h.get("x-auth-token")||h.get("x-token")||"").replace(/^Bearer\s+/i,"").trim();
 let pid=h.get("x-player-id")||"",tg=h.get("x-telegram-id")||"";
 if(tok&&kv){
  try{
   let x=await kv.get(`session:${tok}`,"json");
   if(!x)x=await kv.get(tok,"json");
   if(x){pid=x.player_id||x.playerId||pid;tg=x.telegram_id||x.telegramId||tg}
  }catch{}
 }
 let p=null;
 if(tok)p=await db.prepare(`SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.token=? LIMIT 1`).bind(tok).first().catch(()=>null);
 if(!p&&pid)p=await db.prepare(`SELECT * FROM players WHERE id=? LIMIT 1`).bind(N(pid)).first().catch(()=>null);
 if(!p&&tg)p=await db.prepare(`SELECT * FROM players WHERE telegram_id=? LIMIT 1`).bind(String(tg)).first().catch(()=>null);
 return p||null;
}

async function WALLET(db,pid){
 let w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=? LIMIT 1`).bind(N(pid)).first().catch(()=>null);
 if(!w){
  try{await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run()}catch{}
  w=await db.prepare(`SELECT * FROM player_wallets WHERE player_id=? LIMIT 1`).bind(N(pid)).first().catch(()=>null);
 }
 return w||null;
}

async function MONEY(db,pid,amount){
 const n=Math.max(0,Math.floor(N(amount)));if(!n)return true;
 const r=await db.prepare(`UPDATE player_wallets SET money=money-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND money>=?`).bind(n,N(pid),n).run().catch(()=>null);
 return !!r?.success;
}

async function CREDIT(db,pid,amount){
 const n=Math.max(0,Math.floor(N(amount)));if(!n)return true;
 try{
  await db.prepare(`INSERT OR IGNORE INTO player_wallets(player_id,money,gold,diamonds) VALUES(?,0,0,0)`).bind(N(pid)).run();
  const r=await db.prepare(`UPDATE player_wallets SET money=money+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=?`).bind(n,N(pid)).run();
  return !!r?.success;
 }catch{return false}
}

async function TRANSACTION(db,pid,type,amount,balance,description,itemId=null){
 try{
  await db.prepare(`INSERT INTO tw_economy_transactions(player_id,type,amount,balance_after,item_id,description,created_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(pid),String(type),N(amount),N(balance),itemId?N(itemId):null,String(description||"")).run();
  return true;
 }catch(err){
  console.log("WAR_TRANSACTION",err?.message||err);
  return false;
 }
}

async function W(db,id){return db.prepare(`SELECT * FROM tw_wars WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null)}
async function REGION(db,id){return id?db.prepare(`SELECT * FROM tw_war_regions WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null):null}

async function SEEDREGIONS(db,c){
 if(!c?.id)return[];
 let r=(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(c.id)).all()).results||[];
 if(r.length)return r;
 const names=["پایتخت","منطقه مرکزی","منطقه شرقی","منطقه غربی","منطقه شمالی","منطقه جنوبی"];
 for(let i=0;i<names.length;i++){
  try{await db.prepare(`INSERT INTO tw_war_regions(country_id,name,code,importance) VALUES(?,?,?,?)`).bind(N(c.id),names[i],`${c.code||"REG"}_${i+1}`,i===0?5:3).run()}catch{}
 }
 return(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(c.id)).all()).results||[];
}

async function EVENT(e,wid,type,actor,target,data={}){
 const db=DB(e);if(!db)return;
 const d=JSON.stringify(data||{});
 try{await db.prepare(`INSERT INTO tw_war_events(war_id,type,actor_country_id,target_country_id,data,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(N(wid),T(type),actor==null?null:N(actor),target==null?null:N(target),d).run()}catch(err){console.log("WAR_EVENT",err?.message||err)}
 try{if(typeof newsFromEvent==="function")await newsFromEvent(e,{war_id:N(wid),event:T(type),actor_country_id:actor,target_country_id:target,data:data||{}})}catch(err){console.log("WAR_NEWS",err?.message||err)}
}

function ASSETTYPE(x){
 const r=T(x?.asset_type||x?.equipment_type||x?.category||x?.type||x?.class||"");
 if(["AIR","AIRCRAFT","AIR_FORCE","AVIATION"].includes(r))return"AIR";
 if(["GROUND","ARMY","LAND","GROUND_FORCE"].includes(r))return"GROUND";
 if(["NAVAL","SEA","NAVY","SHIP"].includes(r))return"NAVAL";
 if(["RECON","RECONNAISSANCE","SCOUT","INTELLIGENCE"].includes(r))return"RECON";
 if(["DEFENSE","DEFENSIVE","AA","AIR_DEFENSE"].includes(r))return"DEFENSE";
 if(["SUPPORT","LOGISTICS"].includes(r))return"SUPPORT";
 const n=T(x?.name||"");
 if(/F-35|F35|F-22|F22|F-16|F16|FIGHTER|JET|AIRCRAFT|BOMBER|HELICOPTER|هواپیما|جنگنده|بمب.?افکن/.test(n))return"AIR";
 if(/TANK|APC|IFV|ARTILLERY|GROUND|INFANTRY|تانک|زرهی|توپخانه|نیروی زمینی/.test(n))return"GROUND";
 if(/SUBMARINE|CARRIER|DESTROYER|FRIGATE|SHIP|NAVAL|زیردریایی|ناو|کشتی/.test(n))return"NAVAL";
 if(/RECON|DRONE|UAV|SCOUT|شناسایی|پهپاد/.test(n))return"RECON";
 if(/DEFENSE|SAM|SHIELD|AIR DEFENSE|دفاع/.test(n))return"DEFENSE";
 return"GENERAL";
}

function OPTYPE_ASSET(t){
 t=T(t);
 if(["AIR","MISSILE"].includes(t))return"AIR";
 if(["NAVAL","SUBMARINE"].includes(t))return"NAVAL";
 if(["GROUND","OFFENSIVE","COUNTER"].includes(t))return"GROUND";
 if(["RECON","INTELLIGENCE"].includes(t))return"RECON";
 if(t==="DEFENSIVE")return"DEFENSE";
 if(["SUPPORT","LOGISTICS"].includes(t))return"SUPPORT";
 return"GENERAL";
}

async function TARGETS(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);
 const rows=(await db.prepare(`SELECT id,name,code,flag FROM countries WHERE id!=? ORDER BY name`).bind(N(p.country_id)).all()).results||[];
 for(const c of rows){c.regions=await SEEDREGIONS(db,c);c.region_count=c.regions.length}
 return J({success:true,player_country_id:N(p.country_id),countries:rows});
}

async function ESTIMATE(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);
 const b=await B(e),cid=N(b.target_country_id||b.country_id),intensity=Math.max(1,Math.min(5,N(b.intensity)||1));
 if(!cid||cid===N(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);
 const c=await db.prepare(`SELECT * FROM countries WHERE id=?`).bind(cid).first();
 if(!c)return J({success:false,error:"کشور هدف پیدا نشد"},404);
 const rs=await SEEDREGIONS(db,c),rid=N(b.region_id||b.target_region_id),region=rs.find(x=>N(x.id)===rid)||rs[0];
 if(!region)return J({success:false,error:"برای کشور هدف منطقه‌ای وجود ندارد"},500);
 const active=await db.prepare(`SELECT id,status FROM tw_wars WHERE status IN('ACTIVE','PENDING') AND((attacker_country_id=? AND defender_country_id=?)OR(attacker_country_id=? AND defender_country_id=?)) ORDER BY id DESC LIMIT 1`).bind(N(p.country_id),cid,cid,N(p.country_id)).first().catch(()=>null);
 const start=WCOST(intensity),maintenance=MAINT(intensity);
 return J({success:true,target_country:c,regions:rs,target_region_id:N(region.id),selected_region:region,already_at_war:!!active,existing_war_id:active?N(active.id):null,intensity,cost:{start,maintenance,total:start+maintenance},predicted:{pressure:Math.round(10*MULTI(intensity)),duration_seconds:90+Math.round(30*MULTI(intensity))}});
}

function NORMALIZE_EQUIPMENT(input){
 const arr=Array.isArray(input)?input:[];
 const map=new Map();
 for(const x of arr){
  if(!x||typeof x!=="object")continue;
  const id=N(x.item_id||x.id);
  const q=Math.floor(N(x.quantity||x.amount||x.count));
  if(id>0&&q>0)map.set(id,(map.get(id)||0)+q);
 }
 return Array.from(map.entries()).map(([item_id,quantity])=>({item_id,quantity}));
}

async function VALIDATE_EQUIPMENT(db,pid,input){
 const requested=NORMALIZE_EQUIPMENT(input);
 const valid=[];
 for(const x of requested){
  const item=await db.prepare(`SELECT id,name,description,category_id,damage,defense,accuracy,range_value,recon,mobility,tech_level,price,active,asset_type FROM tw_store_items WHERE id=? AND active=1 LIMIT 1`).bind(x.item_id).first().catch(()=>null);
  if(!item)return{error:"تجهیزات انتخاب‌شده پیدا نشد",item_id:x.item_id};
  const inv=await db.prepare(`SELECT amount FROM tw_inventory WHERE player_id=? AND item_id=? LIMIT 1`).bind(N(pid),x.item_id).first().catch(()=>null);
  const available=N(inv?.amount);
  if(available<x.quantity)return{error:`تعداد کافی از ${item.name} موجود نیست`,item_id:x.item_id,requested:x.quantity,available};
  valid.push({item,amount:x.quantity,available});
 }
 return{valid,total:valid.reduce((a,x)=>a+x.amount,0)};
}

async function CREATE(e){
 const db=DB(e),p=await PLAYER(e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);
 const b=await B(e);
 const dc=N(b.target_country_id||b.country_id);
 const intensity=Math.max(1,Math.min(5,N(b.intensity)||1));
 if(!dc||dc===N(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);
 const target=await db.prepare(`SELECT * FROM countries WHERE id=? LIMIT 1`).bind(dc).first().catch(()=>null);
 if(!target)return J({success:false,error:"کشور هدف پیدا نشد"},404);
 const regs=await SEEDREGIONS(db,target);
 const rid=N(b.region_id||b.target_region_id);
 const reg=regs.find(x=>N(x.id)===rid)||regs[0];
 if(!reg)return J({success:false,error:"برای کشور هدف منطقه‌ای وجود ندارد"},500);
 if(N(reg.country_id)!==dc)return J({success:false,error:"منطقه انتخاب‌شده متعلق به کشور هدف نیست"},400);
 const active=await db.prepare(`SELECT id,status FROM tw_wars WHERE status IN('ACTIVE','PENDING') AND((attacker_country_id=? AND defender_country_id=?)OR(attacker_country_id=? AND defender_country_id=?)) LIMIT 1`).bind(N(p.country_id),dc,dc,N(p.country_id)).first().catch(()=>null);
 if(active)return J({success:false,error:"این دو کشور در حال حاضر درگیر جنگ هستند",code:"WAR_ALREADY_EXISTS",war_id:N(active.id),status:active.status},409);
 const eq=await VALIDATE_EQUIPMENT(db,p.id,b.equipment||b.loadout||[]);
 if(eq.error)return J({success:false,error:eq.error,item_id:eq.item_id||null,requested:eq.requested||null,available:eq.available||null},400);
 const start=WCOST(intensity),maintenance=MAINT(intensity),total=start+maintenance;
 let wallet=await WALLET(db,p.id);
 if(!wallet)return J({success:false,error:"اتصال به خزانه بازیکن برقرار نشد",code:"TREASURY_UNAVAILABLE"},500);
 const balance=N(wallet.money);
 if(balance<total)return J({success:false,error:"موجودی خزانه کافی نیست",code:"INSUFFICIENT_TREASURY",required:total,balance},400);
 let warId=0,money=false;
 const deducted=[];
 const saved=[];
 try{
  if(!await MONEY(db,p.id,total))throw new Error("WAR_PAYMENT_FAILED");
  money=true;
  wallet=await WALLET(db,p.id);
  const afterMoney=N(wallet?.money);
  const r=await db.prepare(`INSERT INTO tw_wars(attacker_country_id,defender_country_id,status,intensity,base_cost,intensity_cost,maintenance_cost,total_start_cost,operation_budget,target_region_id,war_type,started_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(N(p.country_id),dc,"ACTIVE",intensity,25000,start,maintenance,total,Math.round(start*2),N(reg.id),String(b.war_type||"STANDARD"),new Date().toISOString(),new Date().toISOString()).run();
  warId=N(r?.meta?.last_row_id);
  if(!warId)throw new Error("WAR_ID_NOT_CREATED");
  await db.prepare(`INSERT OR IGNORE INTO tw_war_region_progress(war_id,region_id,status,defender_control) VALUES(?,?,?,100)`).bind(warId,N(reg.id),"CONTROLLED").run();
  await db.prepare(`INSERT OR IGNORE INTO tw_war_scores(war_id,country_id,score,momentum,supply,stability) VALUES(?,?,0,0,100,100)`).bind(warId,N(p.country_id)).run();
  await db.prepare(`INSERT OR IGNORE INTO tw_war_scores(war_id,country_id,score,momentum,supply,stability) VALUES(?,?,0,0,100,100)`).bind(warId,dc).run();
  await db.prepare(`INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,'COMMANDER')`).bind(warId,N(p.id),N(p.country_id)).run();
  for(const x of eq.valid){
   const z=await db.prepare(`UPDATE tw_inventory SET amount=amount-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=? AND amount>=?`).bind(x.amount,N(p.id),N(x.item.id),x.amount).run();
   if(!z?.success)throw new Error("WAR_EQUIPMENT_DEDUCT_FAILED");
   deducted.push({item_id:N(x.item.id),amount:x.amount});
   await db.prepare(`INSERT INTO tw_war_equipment(war_id,player_id,item_id,quantity,created_at) VALUES(?,?,?,?,?)`).bind(warId,N(p.id),N(x.item.id),x.amount,NOW()).run();
   saved.push({item_id:N(x.item.id),name:x.item.name,quantity:x.amount});
  }
  await TRANSACTION(db,p.id,"WAR_START",-total,afterMoney,`هزینه آغاز جنگ ${warId}`);
  await EVENT(e,warId,"WAR_DECLARED",p.country_id,dc,{intensity,region_id:N(reg.id),region_name:reg.name,cost:total,equipment:saved});
  return J({success:true,war_id:warId,attacker_country_id:N(p.country_id),defender_country_id:dc,intensity,target_region:reg,target_region_id:N(reg.id),cost:{start,maintenance,total},equipment:saved,treasury:{before:balance,after:afterMoney}});
 }catch(err){
  for(const x of deducted)try{await db.prepare(`UPDATE tw_inventory SET amount=amount+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=?`).bind(x.amount,N(p.id),x.item_id).run()}catch{}
  if(warId){
   try{await db.prepare(`DELETE FROM tw_war_equipment WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_region_progress WHERE war_id=?`).bind(warId).run()}catch{}
   try{await db.prepare(`DELETE FROM tw_war_scores WHERE war_id=?`).bind(warId).run()}catch{}
   try{      await db.prepare(`DELETE FROM tw_war_commanders WHERE war_id=?`).bind(warId).run()}catch{}
      try{await db.prepare(`DELETE FROM tw_wars WHERE id=?`).bind(warId).run()}catch{}
    }
    if(money)await CREDIT(db,p.id,total);
    return J({success:false,error:"ساخت جنگ انجام نشد",code:"WAR_CREATE_FAILED",message:err?.message||String(err)},500);
  }
}

async function ASSETS(e,id,type="GENERAL"){
  const db=DB(e),p=await PLAYER(e);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  const w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  const requested=T(type||"GENERAL"),required=OPTYPE_ASSET(requested);
  const rows=(await db.prepare(`SELECT i.item_id,i.amount,s.* FROM tw_inventory i JOIN tw_store_items s ON s.id=i.item_id WHERE i.player_id=? AND i.amount>0 AND s.active=1 ORDER BY s.name`).bind(N(p.id)).all()).results||[];
  const assets=[];
  for(const x of rows){
    const at=ASSETTYPE(x);
    if(required!=="GENERAL"&&at!==required)continue;
    const power=Math.max(1,Math.round((N(x.damage)+N(x.defense)+N(x.accuracy)+N(x.range_value))/4));
    assets.push({item_id:N(x.item_id),name:x.name||"تجهیز",amount:N(x.amount),asset_type:at,power,damage:N(x.damage),defense:N(x.defense),accuracy:N(x.accuracy),range:N(x.range_value)});
  }
  return J({success:true,war_id:N(id),operation_type:requested,asset_type:required,assets});
}

async function LOADOUT(e,pid,loadout,type){
  const db=DB(e),arr=Array.isArray(loadout)?loadout:[];
  if(!arr.length)return{power:0,units:[],total:0};
  const g=new Map();
  for(const x of arr){
    const id=N(x.item_id||x.id),a=Math.max(0,Math.floor(N(x.amount||x.quantity)||0));
    if(id&&a)g.set(id,(g.get(id)||0)+a);
  }
  const units=[];
  for(const [id,a]of g){
    const item=await db.prepare(`SELECT * FROM tw_store_items WHERE id=? AND active=1`).bind(id).first();
    if(!item)return{error:"تجهیزات انتخاب‌شده نامعتبر است",item_id:id};
    const at=ASSETTYPE(item),rt=OPTYPE_ASSET(type);
    if(rt!=="GENERAL"&&at!==rt)return{error:"این تجهیز برای این نوع عملیات قابل استفاده نیست",item_id:id,asset_type:at,required_type:rt};
    const inv=await db.prepare(`SELECT amount FROM tw_inventory WHERE player_id=? AND item_id=?`).bind(N(pid),id).first().catch(()=>null);
    const available=N(inv?.amount);
    if(available<a)return{error:`تعداد کافی از ${item.name} موجود نیست`,item_id:id,requested:a,available};
    const power=Math.max(1,Math.round((N(item.damage)+N(item.defense)+N(item.accuracy)+N(item.range_value))/4));
    units.push({item,amount:a,power,asset_type:at});
  }
  return{power:units.reduce((a,x)=>a+x.power*x.amount,0),units,total:units.reduce((a,x)=>a+x.amount,0)};
}

async function RESOLVE(e,op){
  const db=DB(e),w=await W(db,op.war_id);
  if(!w)return;
  const m=JSONSAFE(op.meta,{});
  if(NOW()<N(m.resolve_at))return;
  const side=N(op.country_id)===N(w.attacker_country_id)?"A":"D";
  const rid=N(op.region_id||w.target_region_id);
  const prog=await db.prepare(`SELECT * FROM tw_war_region_progress WHERE war_id=? AND region_id=?`).bind(N(w.id),rid).first().catch(()=>null);
  if(!prog)return;
  const delta=Math.max(2,Math.round((N(op.power)+N(m.equipment_power)/3)*.12*MULTI(w.intensity)));
  let ac=N(prog.attacker_control),dc=N(prog.defender_control),pressure=N(prog.pressure),advance=N(prog.advance),conflict=N(prog.conflict),occupation=N(prog.occupation),stability=N(prog.stability);
  if(side==="A"){
    ac=Math.min(100,ac+delta);
    dc=Math.max(0,100-ac);
    pressure=Math.min(100,pressure+delta);
    advance=Math.min(100,advance+Math.round(delta*.7));
    conflict=Math.min(100,conflict+Math.round(delta*.5));
    if(ac>=40)occupation=Math.min(100,occupation+Math.round(delta*.5));
    if(ac>=75)stability=Math.min(100,stability+Math.round(delta*.35));
  }else{
    ac=Math.max(0,ac-Math.round(delta*.65));
    dc=Math.min(100,100-ac);
    pressure=Math.max(0,pressure-Math.round(delta*.5));
    stability=Math.max(0,stability-Math.round(delta*.2));
  }
  const status=ac>=100?"CAPTURED":ac>=75?"OCCUPIED":ac>=40?"CONTESTED":ac>0?"ADVANCING":"CONTROLLED";
  await db.prepare(`UPDATE tw_war_region_progress SET pressure=?,advance=?,conflict=?,occupation=?,stability=?,attacker_control=?,defender_control=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(pressure,advance,conflict,occupation,stability,ac,dc,status,N(prog.id)).run();
  await db.prepare(`UPDATE tw_war_operations SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE id=?`).bind(N(op.id)).run();
  if(status!==prog.status)await EVENT(e,w.id,status==="CAPTURED"?"REGION_CAPTURED":status==="OCCUPIED"?"REGION_OCCUPIED":"FRONT_ADVANCED",op.country_id,w.defender_country_id,{region_id:rid,control:ac,status});
  await EVENT(e,w.id,"OPERATION_COMPLETED",op.country_id,side==="A"?w.defender_country_id:w.attacker_country_id,{operation_id:N(op.id),type:op.type,region_id:rid,control:ac,status});
}

async function RESOLVE_PENDING(e,id){
  const db=DB(e);
  const rows=(await db.prepare(`SELECT * FROM tw_war_operations WHERE war_id=? AND status='PENDING' ORDER BY id ASC`).bind(N(id)).all()).results||[];
  for(const op of rows)await RESOLVE(e,op);
}

async function OP(e,id,body){
  const db=DB(e),p=await PLAYER(e);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  const w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  await RESOLVE_PENDING(e,id);
  if(!["ACTIVE","PENDING"].includes(T(w.status)))return J({success:false,error:"جنگ فعال نیست"},400);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  const b=body||await B(e),type=T(b.type||"OFFENSIVE"),rid=N(b.region_id||b.target_region_id)||N(w.target_region_id),intensity=Math.max(1,Math.min(5,N(b.intensity)||N(w.intensity)||1));
  if(!DUR[type])return J({success:false,error:"نوع عملیات نامعتبر است"},400);
  const reg=await REGION(db,rid);
  if(!reg)return J({success:false,error:"منطقه پیدا نشد"},404);
  if(N(reg.country_id)!==N(w.defender_country_id))return J({success:false,error:"منطقه متعلق به کشور هدف این جنگ نیست"},400);
  const load=await LOADOUT(e,p.id,b.loadout||b.equipment||[],type);
  if(load.error)return J({success:false,error:load.error,item_id:load.item_id||null,requested:load.requested||null,available:load.available||null},400);
  if(!load.units.length)return J({success:false,error:"حداقل یک دارایی برای عملیات انتخاب کنید"},400);
  const cost=Math.round((3000+OPP(type)*200)*MULTI(intensity)),wallet=await WALLET(db,p.id);
  if(N(wallet.money)<cost)return J({success:false,error:"موجودی کافی نیست",required:cost,balance:N(wallet.money)},400);
  const started=NOW(),resolve=started+OPD(type)*1000;
  let operationId=0,money=false;
  const deducted=[];
  try{
    const r=await db.prepare(`INSERT INTO tw_war_operations(war_id,country_id,region_id,type,status,power,intensity,started_at,resolve_at,meta) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(N(id),N(p.country_id),rid,type,"PENDING",OPP(type),intensity,new Date(started).toISOString(),new Date(resolve).toISOString(),JSON.stringify({resolve_at:resolve,equipment_power:load.power,status:STATUS[type],cost,asset_count:load.total})).run();
    operationId=N(r?.meta?.last_row_id);
    if(!operationId)throw new Error("OPERATION_ID_NOT_CREATED");
    for(const u of load.units){
      const z=await db.prepare(`UPDATE tw_inventory SET amount=amount-?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=? AND amount>=?`).bind(u.amount,N(p.id),N(u.item.id),u.amount).run();
      if(!z?.success)throw new Error("EQUIPMENT_DEDUCT_FAILED");
      deducted.push({item_id:N(u.item.id),amount:u.amount});
      await db.prepare(`INSERT INTO tw_war_operation_units(operation_id,item_id,amount,power) VALUES(?,?,?,?)`).bind(operationId,N(u.item.id),u.amount,u.power).run();
    }
    if(!await MONEY(db,p.id,cost))throw new Error("OPERATION_PAYMENT_FAILED");
    money=true;
    const afterMoney=N(wallet.money)-cost;
    try{await TRANSACTION(db,p.id,"WAR_OPERATION",-cost,afterMoney,`هزینه عملیات ${type}`)}catch{}
    const enemy=N(p.country_id)===N(w.attacker_country_id)?N(w.defender_country_id):N(w.attacker_country_id);
    await EVENT(e,id,"OPERATION_STARTED",p.country_id,enemy,{operation_id:operationId,type,region_id:rid,intensity,resolve_at:resolve,equipment:load.units.map(x=>({item_id:N(x.item.id),name:x.item.name,amount:x.amount,power:x.power,asset_type:x.asset_type}))});
    return J({success:true,operation_id:operationId,type,status:"PENDING",status_label:STATUS[type],remaining_seconds:OPD(type),cost,region:reg,equipment_power:load.power,equipment:load.units.map(x=>({item_id:N(x.item.id),name:x.item.name,amount:x.amount,power:x.power,asset_type:x.asset_type}))});
  }catch(err){
    for(const x of deducted)try{await db.prepare(`UPDATE tw_inventory SET amount=amount+?,updated_at=CURRENT_TIMESTAMP WHERE player_id=? AND item_id=?`).bind(x.amount,N(p.id),x.item_id).run()}catch{}
    if(operationId){
      try{await db.prepare(`DELETE FROM tw_war_operation_units WHERE operation_id=?`).bind(operationId).run()}catch{}
      try{await db.prepare(`DELETE FROM tw_war_operations WHERE id=?`).bind(operationId).run()}catch{}
    }
    if(money)await CREDIT(db,p.id,cost);
    return J({success:false,error:"عملیات ثبت نشد",code:"WAR_OPERATION_FAILED",message:err?.message||String(err)},500);
  }
}

async function OPS(e,id){
  const db=DB(e),p=await PLAYER(e);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  const w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  await RESOLVE_PENDING(e,id);
  const rows=(await db.prepare(`SELECT o.*,r.name region_name,r.code region_code FROM tw_war_operations o LEFT JOIN tw_war_regions r ON r.id=o.region_id WHERE o.war_id=? ORDER BY o.id DESC LIMIT 100`).bind(N(id)).all()).results||[];
  const now=NOW();
  for(const x of rows){
    const m=JSONSAFE(x.meta,{});
    x.remaining_seconds=x.status==="PENDING"?Math.max(0,Math.ceil((N(m.resolve_at)-now)/1000)):0;
    x.status_label=x.status==="PENDING"?(STATUS[T(x.type)]||"در حال اجرا"):x.status==="COMPLETED"?"تکمیل شد":"لغو شد";
    x.equipment_power=N(m.equipment_power);
    x.cost=N(m.cost);
    x.equipment=(await db.prepare(`SELECT u.*,s.name,s.asset_type FROM tw_war_operation_units u LEFT JOIN tw_store_items s ON s.id=u.item_id WHERE u.operation_id=? ORDER BY u.id`).bind(N(x.id)).all()).results||[];
  }
  return J({success:true,operations:rows});
}

async function VIEW(e,id){
  const db=DB(e),w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  await RESOLVE_PENDING(e,id);
  const regions=(await db.prepare(`SELECT rp.*,r.name region_name,r.code region_code,r.country_id FROM tw_war_region_progress rp LEFT JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=? ORDER BY r.importance DESC,r.id ASC`).bind(N(id)).all()).results||[];
  return J({success:true,war:await W(db,id),regions});
}

async function SUMMARY(e,id){
  const db=DB(e),w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  await RESOLVE_PENDING(e,id);
  const regions=(await db.prepare(`SELECT rp.*,r.name region_name,r.code region_code,r.country_id FROM tw_war_region_progress rp LEFT JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=? ORDER BY r.importance DESC,r.id ASC`).bind(N(id)).all()).results||[];
  const operations=(await db.prepare(`SELECT * FROM tw_war_operations WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
  const events=(await db.prepare(`SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
  return J({success:true,war:await W(db,id),regions,operations,events});
}

async function LIST(e){
  const db=DB(e);
  if(!db)return J({success:false,error:"اتصال دیتابیس برقرار نیست"},500);
  const rows=(await db.prepare(`SELECT * FROM tw_wars ORDER BY CASE status WHEN 'ACTIVE' THEN 1 WHEN 'PENDING' THEN 2 ELSE 3 END,id DESC LIMIT 100`).all()).results||[];
  for(const w of rows){
    w.attacker=await db.prepare(`SELECT id,name,code,flag FROM countries WHERE id=?`).bind(N(w.attacker_country_id)).first().catch(()=>null);
    w.defender=await db.prepare(`SELECT id,name,code,flag FROM countries WHERE id=?`).bind(N(w.defender_country_id)).first().catch(()=>null);
    w.target_region=await REGION(db,N(w.target_region_id));
    w.region_progress=w.target_region?await db.prepare(`SELECT * FROM tw_war_region_progress WHERE war_id=? AND region_id=?`).bind(N(w.id),N(w.target_region.id)).first().catch(()=>null):null;
  }
  return J({success:true,wars:rows,count:rows.length});
}

async function FRONT(e,id){
  const db=DB(e),w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  await RESOLVE_PENDING(e,id);
  const rows=(await db.prepare(`SELECT rp.*,r.name region_name,r.code region_code,r.country_id,r.importance FROM tw_war_region_progress rp JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=? ORDER BY r.importance DESC,r.id`).bind(N(id)).all()).results||[];
  return J({success:true,war_id:N(id),front:rows,regions:rows});
}

async function OBJECTIVES(e,id){
  const db=DB(e),w=await W(db,id);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  const rows=(await db.prepare(`SELECT rp.*,r.name region_name,r.importance FROM tw_war_region_progress rp JOIN tw_war_regions r ON r.id=rp.region_id WHERE rp.war_id=? ORDER BY r.importance DESC`).bind(N(id)).all()).results||[];
  return J({success:true,war_id:N(id),objectives:rows.map(x=>({region_id:N(x.region_id),name:x.region_name,importance:N(x.importance),status:x.status,control:N(x.attacker_control)}))});
}

async function COMMANDERS(e,id){
  const db=DB(e);
  const rows=(await db.prepare(`SELECT c.*,p.username FROM tw_war_commanders c LEFT JOIN players p ON p.id=c.player_id WHERE c.war_id=? ORDER BY c.id`).bind(N(id)).all()).results||[];
  return J({success:true,commanders:rows});
}

async function SCORE(e,id){
  const db=DB(e);
  const rows=(await db.prepare(`SELECT s.*,c.name country_name,c.code country_code,c.flag FROM tw_war_scores s LEFT JOIN countries c ON c.id=s.country_id WHERE s.war_id=? ORDER BY s.score DESC`).bind(N(id)).all()).results||[];
  return J({success:true,scores:rows});
}

async function TIMELINE(e,id){
  const db=DB(e);
  const rows=(await db.prepare(`SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
  return J({success:true,timeline:rows,events:rows});
}

async function WARNEWS(e,id){
  const db=DB(e);
  try{
    const rows=(await db.prepare(`SELECT * FROM news WHERE content LIKE ? OR title LIKE ? ORDER BY id DESC LIMIT 100`).bind(`%${id}%`,`%${id}%`).all()).results||[];
    return J({success:true,news:rows});
  }catch{
    return J({success:true,news:[]});
  }
}

async function JOIN(e,id){
  const db=DB(e),p=await PLAYER(e),w=await W(db,id);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  await db.prepare(`INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,'COMMANDER')`).bind(N(id),N(p.id),N(p.country_id)).run();
  return J({success:true,war_id:N(id),joined:true});
}

async function LEAVE(e,id){
  const db=DB(e),p=await PLAYER(e);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  await db.prepare(`DELETE FROM tw_war_commanders WHERE war_id=? AND player_id=?`).bind(N(id),N(p.id)).run();
  return J({success:true,left:true});
}

async function PEACE(e,id){
  const db=DB(e),p=await PLAYER(e),w=await W(db,id);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  await db.prepare(`UPDATE tw_wars SET status='CEASEFIRE',end_reason='CEASEFIRE_PROPOSED',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(N(id)).run();
  const enemy=N(p.country_id)===N(w.attacker_country_id)?w.defender_country_id:w.attacker_country_id;
  await EVENT(e,id,"CEASEFIRE_PROPOSED",p.country_id,enemy,{});
  return J({success:true,status:"CEASEFIRE"});
}

async function PEACELIST(e){
  const db=DB(e);
  const rows=(await db.prepare(`SELECT * FROM tw_wars WHERE status='CEASEFIRE' ORDER BY id DESC LIMIT 100`).all()).results||[];
  return J({success:true,wars:rows});
}

async function PEACERESPONSE(e,id){
  const db=DB(e),p=await PLAYER(e),w=await W(db,id);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  if(T(w.status)!=="CEASEFIRE")return J({success:false,error:"پیشنهاد آتش‌بس فعال نیست"},400);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  await db.prepare(`UPDATE tw_wars SET status='ENDED',end_reason='PEACE',ended_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(N(id)).run();
  await EVENT(e,id,"WAR_ENDED",p.country_id,null,{reason:"PEACE"});
  return J({success:true,status:"ENDED"});
}

async function SANCTION(e,id){
  const db=DB(e),p=await PLAYER(e),w=await W(db,id);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
  if(N(p.country_id)!==N(w.attacker_country_id)&&N(p.country_id)!==N(w.defender_country_id))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
  const target=N(p.country_id)===N(w.attacker_country_id)?N(w.defender_country_id):N(w.attacker_country_id);
  const expires=new Date(Date.now()+86400000).toISOString();
  await db.prepare(`INSERT INTO tw_war_sanctions(war_id,issuer_country_id,target_country_id,type,strength,duration,expires_at,status) VALUES(?,?,?,'ECONOMIC',1,86400,?,'ACTIVE')`).bind(N(id),N(p.country_id),target,expires).run();
  await EVENT(e,id,"SANCTION",p.country_id,target,{duration:86400});
  return J({success:true,target_country_id:target,expires_at:expires});
}

async function UNSANCTION(e,id){
  const db=DB(e),p=await PLAYER(e);
  if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
  await db.prepare(`UPDATE tw_war_sanctions SET status='REMOVED' WHERE id=? AND issuer_country_id=?`).bind(N(id),N(p.country_id)).run();
  return J({success:true});
}

async function WARREQ(e){
  const r=REQ(e),u=new URL(r.url),m=r.method.toUpperCase(),p=u.pathname;
  await SCHEMA(e);
  if(m==="GET"&&p==="/api/wars")return LIST(e);
  if(m==="GET"&&p==="/api/wars/targets")return TARGETS(e);
  if(m==="POST"&&p==="/api/wars/estimate")return ESTIMATE(e);
  if(m==="POST"&&p==="/api/wars/create")return CREATE(e);
  const z=p.match(/^\/api\/wars\/(\d+)(?:\/(.*))?$/);
  if(!z)return J({success:false,error:"مسیر جنگ پیدا نشد"},404);
  const id=N(z[1]),sub=z[2]||"";
  if(m==="GET"&&!sub)return VIEW(e,id);
  if(m==="GET"&&sub==="summary")return SUMMARY(e,id);
  if(m==="GET"&&sub==="front")return FRONT(e,id);
  if(m==="GET"&&sub==="objectives")return OBJECTIVES(e,id);
  if(m==="GET"&&sub==="commanders")return COMMANDERS(e,id);
  if(m==="GET"&&sub==="score")return SCORE(e,id);
  if(m==="GET"&&sub==="timeline")return TIMELINE(e,id);
  if(m==="GET"&&sub==="news")return WARNEWS(e,id);
  if(m==="GET"&&sub==="operations")return OPS(e,id);
  if(m==="GET"&&sub==="assets")return ASSETS(e,id,u.searchParams.get("type")||"GENERAL");
  if(m==="POST"&&sub==="operations")return OP(e,id);
  if(m==="POST"&&sub==="operation")return OP(e,id);
  if(m==="POST"&&sub==="join")return JOIN(e,id);
  if(m==="POST"&&sub==="leave")return LEAVE(e,id);
  if(m==="POST"&&sub==="peace")return PEACE(e,id);
  if(m==="GET"&&sub==="peace")return PEACELIST(e);
  if(m==="POST"&&sub==="peace-response")return PEACERESPONSE(e,id);
  if(m==="POST"&&sub==="sanction")return SANCTION(e,id);
  if(m==="POST"&&sub==="unsanction")return UNSANCTION(e,id);
  return J({success:false,error:"مسیر جنگ پیدا نشد"},404);
}

async function war(request,env){
  try{return await WARREQ({request,env})}
  catch(err){
    console.log("WAR_FATAL",err?.stack||err?.message||err);
    return J({success:false,error:err?.message||String(err)},500);
  }
}

export{war};
