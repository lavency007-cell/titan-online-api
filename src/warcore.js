import{newsFromEvent}from"./news.js";
const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-headers":"Content-Type, Authorization, X-Auth-Token, X-Token, X-Telegram-Id, X-Player-Id","access-control-allow-methods":"GET,POST,OPTIONS"}});
const N=x=>Number(x||0);
const T=x=>String(x||"").toUpperCase();
const NOW=()=>new Date().toISOString();
const DB=e=>e?.DB||e?.env?.DB;
const REQ=e=>e?.request||e;
const B=async e=>{const r=REQ(e);try{return(r.headers.get("content-type")||"").includes("json")?await r.json():{}}catch{return{}}};

async function schema(e){
 const db=DB(e);if(!db)return;
 const q=async s=>{try{await db.prepare(s).run()}catch(err){console.log("WARCORE_SCHEMA",err?.message||err)}};
 const col=async(t,c,d)=>{try{const r=await db.prepare(`PRAGMA table_info(${t})`).all();if(!(r.results||[]).some(x=>x.name===c))await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`)}catch{}};
 await q(`CREATE TABLE IF NOT EXISTS tw_wars(id INTEGER PRIMARY KEY AUTOINCREMENT,attacker_country_id INTEGER NOT NULL,defender_country_id INTEGER NOT NULL,status TEXT DEFAULT 'ACTIVE',intensity INTEGER DEFAULT 1,base_cost INTEGER DEFAULT 25000,intensity_cost INTEGER DEFAULT 25000,maintenance_cost INTEGER DEFAULT 5000,total_start_cost INTEGER DEFAULT 30000,operation_budget INTEGER DEFAULT 0,target_region_id INTEGER,war_type TEXT DEFAULT 'STANDARD',started_at TEXT,updated_at TEXT,end_reason TEXT,ended_at TEXT)`);
 await col("tw_wars","diplomatic_play_id","INTEGER");
 await col("tw_wars","crisis_id","INTEGER");
 await col("tw_wars","authorization_status","TEXT DEFAULT 'AUTHORIZED'");
 await col("tw_wars","authorized_at","TEXT");
 await col("tw_wars","authorized_by_player_id","INTEGER");
 await col("tw_wars","warcore_version","TEXT DEFAULT '1'");
 await col("tw_wars","origin_type","TEXT DEFAULT 'DIPLOMATIC_PLAY'");
 await q(`CREATE INDEX IF NOT EXISTS idx_warcore_play ON tw_wars(diplomatic_play_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_warcore_crisis ON tw_wars(crisis_id)`);
 await q(`CREATE TABLE IF NOT EXISTS tw_war_core_events(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,diplomatic_play_id INTEGER,crisis_id INTEGER,event_type TEXT NOT NULL,data TEXT DEFAULT '{}',created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_warcore_event_war ON tw_war_core_events(war_id)`);
 await q(`CREATE INDEX IF NOT EXISTS idx_warcore_event_play ON tw_war_core_events(diplomatic_play_id)`);
}

async function country(db,id){
 return db.prepare(`SELECT id,name,code,flag FROM countries WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null);
}

async function play(db,id){
 if(!id)return null;
 return db.prepare(`SELECT * FROM tw_diplomatic_plays WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null);
}

async function crisis(db,id){
 if(!id)return null;
 return db.prepare(`SELECT * FROM tw_crises WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null);
}

async function region(db,id){
 if(!id)return null;
 return db.prepare(`SELECT * FROM tw_war_regions WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null);
}

async function seedRegions(db,c){
 if(!c?.id)return[];
 let rows=(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(c.id)).all()).results||[];
 if(rows.length)return rows;
 const names=["پایتخت","منطقه مرکزی","منطقه شرقی","منطقه غربی","منطقه شمالی","منطقه جنوبی"];
 for(let i=0;i<names.length;i++){
  try{
   await db.prepare(`INSERT INTO tw_war_regions(country_id,name,code,importance) VALUES(?,?,?,?)`).bind(N(c.id),names[i],`${c.code||"REG"}_${i+1}`,i===0?5:3).run();
  }catch{}
 }
 return(await db.prepare(`SELECT * FROM tw_war_regions WHERE country_id=? ORDER BY importance DESC,id ASC`).bind(N(c.id)).all()).results||[];
}

async function coreEvent(e,warId,playId,crisisId,type,data={}){
 const db=DB(e);if(!db)return;
 try{
  await db.prepare(`INSERT INTO tw_war_core_events(war_id,diplomatic_play_id,crisis_id,event_type,data) VALUES(?,?,?,?,?)`).bind(N(warId),playId?N(playId):null,crisisId?N(crisisId):null,T(type),JSON.stringify(data||{})).run();
 }catch(err){console.log("WARCORE_EVENT",err?.message||err)}
 try{
  await newsFromEvent(e,{war_id:N(warId),event:T(type),diplomatic_play_id:playId?N(playId):null,crisis_id:crisisId?N(crisisId):null,actor_country_id:data?.attacker_country_id||null,target_country_id:data?.defender_country_id||null,data:data||{}});
 }catch(err){console.log("WARCORE_NEWS",err?.message||err)}
}

async function activeWar(db,a,b){
 return db.prepare(`SELECT * FROM tw_wars WHERE status IN('ACTIVE','PENDING','CEASEFIRE') AND((attacker_country_id=? AND defender_country_id=?)OR(attacker_country_id=? AND defender_country_id=?)) ORDER BY id DESC LIMIT 1`).bind(N(a),N(b),N(b),N(a)).first().catch(()=>null);
}

async function existingPlayWar(db,pid){
 if(!pid)return null;
 return db.prepare(`SELECT * FROM tw_wars WHERE diplomatic_play_id=? ORDER BY id DESC LIMIT 1`).bind(N(pid)).first().catch(()=>null);
}

async function ensureWarTables(e){
 await schema(e);
 const db=DB(e);
 if(!db)return false;
 try{
  await db.prepare(`CREATE TABLE IF NOT EXISTS tw_war_region_progress(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,region_id INTEGER NOT NULL,pressure INTEGER DEFAULT 0,advance INTEGER DEFAULT 0,conflict INTEGER DEFAULT 0,occupation INTEGER DEFAULT 0,stability INTEGER DEFAULT 0,attacker_control INTEGER DEFAULT 0,defender_control INTEGER DEFAULT 100,status TEXT DEFAULT 'CONTROLLED',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,UNIQUE(war_id,region_id))`).run();
 }catch{}
 try{
  await db.prepare(`CREATE TABLE IF NOT EXISTS tw_war_scores(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,country_id INTEGER NOT NULL,score INTEGER DEFAULT 0,momentum INTEGER DEFAULT 0,supply INTEGER DEFAULT 100,stability INTEGER DEFAULT 100,UNIQUE(war_id,country_id))`).run();
 }catch{}
 try{
  await db.prepare(`CREATE TABLE IF NOT EXISTS tw_war_commanders(id INTEGER PRIMARY KEY AUTOINCREMENT,war_id INTEGER NOT NULL,player_id INTEGER NOT NULL,country_id INTEGER NOT NULL,role TEXT DEFAULT 'COMMANDER',created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`).run();
 }catch{}
 return true;
}

async function createWarFromDiplomaticPlay(e,playId,opts={}){
 const db=DB(e);
 if(!db)return{success:false,error:"اتصال دیتابیس برقرار نیست",code:"DB_UNAVAILABLE"};
 await ensureWarTables(e);
 const pid=N(playId);
 if(!pid)return{success:false,error:"شناسه بازی دیپلماتیک نامعتبر است",code:"INVALID_PLAY"};
 const pl=await play(db,pid);
 if(!pl)return{success:false,error:"بازی دیپلماتیک پیدا نشد",code:"PLAY_NOT_FOUND"};
 const status=T(pl.status);
 if(!["WAR_AUTHORIZED","WAR","AUTHORIZED"].includes(status)){
  return{success:false,error:"این بازی دیپلماتیک هنوز مجوز جنگ ندارد",code:"WAR_NOT_AUTHORIZED",status:pl.status};
 }
 const attacker=N(pl.initiator_country_id||pl.attacker_country_id||pl.country_a_id||pl.country_id);
 const defender=N(pl.target_country_id||pl.defender_country_id||pl.country_b_id||pl.target_id);
 if(!attacker||!defender||attacker===defender)return{success:false,error:"طرف‌های جنگ در بازی دیپلماتیک معتبر نیستند",code:"INVALID_WAR_PARTIES"};
 const duplicate=await existingPlayWar(db,pid);
 if(duplicate)return{success:true,already_created:true,war_id:N(duplicate.id),war:duplicate};
 const active=await activeWar(db,attacker,defender);
 if(active)return{success:false,error:"این دو کشور در حال حاضر درگیر جنگ هستند",code:"WAR_ALREADY_EXISTS",war_id:N(active.id)};
 const ac=await country(db,attacker),dc=await country(db,defender);
 if(!ac||!dc)return{success:false,error:"کشورهای جنگ پیدا نشدند",code:"COUNTRY_NOT_FOUND"};
 const crid=N(pl.crisis_id||pl.origin_crisis_id||opts.crisis_id);
 const cr=crid?await crisis(db,crid):null;
 const requestedRegion=N(pl.target_region_id||pl.region_id||pl.disputed_region_id||opts.region_id);
 const regions=await seedRegions(db,dc);
 const reg=regions.find(x=>N(x.id)===requestedRegion)||regions[0];
 if(!reg)return{success:false,error:"منطقه هدف جنگ مشخص نیست",code:"REGION_NOT_FOUND"};
 if(N(reg.country_id)!==defender)return{success:false,error:"منطقه هدف متعلق به کشور مدافع نیست",code:"INVALID_REGION"};
 const intensity=Math.max(1,Math.min(5,N(pl.intensity)||N(pl.escalation_level)||N(opts.intensity)||1));
 const started=NOW();
 const warType=String(pl.war_type||opts.war_type||"DIPLOMATIC");
 let r;
 try{
  r=await db.prepare(`INSERT INTO tw_wars(attacker_country_id,defender_country_id,status,intensity,base_cost,intensity_cost,maintenance_cost,total_start_cost,operation_budget,target_region_id,war_type,started_at,updated_at,diplomatic_play_id,crisis_id,authorization_status,authorized_at,authorized_by_player_id,warcore_version,origin_type) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(attacker,defender,"ACTIVE",intensity,25000,0,0,0,0,N(reg.id),warType,started,started,pid,crid||null,"AUTHORIZED",started,opts.player_id?N(opts.player_id):null,"1","DIPLOMATIC_PLAY").run();
 }catch(err){
  return{success:false,error:"ثبت جنگ در War Core انجام نشد",code:"WARCORE_CREATE_FAILED",message:err?.message||String(err)};
 }
 const warId=N(r?.meta?.last_row_id);
 if(!warId)return{success:false,error:"شناسه جنگ ساخته نشد",code:"WAR_ID_NOT_CREATED"};
 try{
  await db.prepare(`INSERT OR IGNORE INTO tw_war_region_progress(war_id,region_id,status,defender_control) VALUES(?,?,?,100)`).bind(warId,N(reg.id),"CONTROLLED").run();
  await db.prepare(`INSERT OR IGNORE INTO tw_war_scores(war_id,country_id,score,momentum,supply,stability) VALUES(?,?,0,0,100,100)`).bind(warId,attacker).run();
  await db.prepare(`INSERT OR IGNORE INTO tw_war_scores(war_id,country_id,score,momentum,supply,stability) VALUES(?,?,0,0,100,100)`).bind(warId,defender).run();
  if(opts.player_id){
   await db.prepare(`INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,'COMMANDER')`).bind(warId,N(opts.player_id),attacker).run();
  }
 }catch(err){
  try{await db.prepare(`DELETE FROM tw_wars WHERE id=?`).bind(warId).run()}catch{}
  return{success:false,error:"راه‌اندازی ساختار جنگ انجام نشد",code:"WARCORE_INIT_FAILED",message:err?.message||String(err)};
 }
 const payload={
  war_id:warId,
  diplomatic_play_id:pid,
  crisis_id:crid||null,
  attacker_country_id:attacker,
  defender_country_id:defender,
  attacker_country:ac,
  defender_country:dc,
  region_id:N(reg.id),
  region_name:reg.name,
  intensity,
  war_type:warType,
  status:"ACTIVE"
 };
 await coreEvent(e,warId,pid,crid,"WAR_CORE_ACTIVATED",payload);
 await coreEvent(e,warId,pid,crid,"WAR_DECLARED",payload);
 return{success:true,created:true,war_id:warId,war:await db.prepare(`SELECT * FROM tw_wars WHERE id=? LIMIT 1`).bind(warId).first(),attacker_country:ac,defender_country:dc,target_region:reg,diplomatic_play_id:pid,crisis_id:crid||null};
}

async function getWarCore(e,id){
 const db=DB(e);
 if(!db)return J({success:false,error:"اتصال دیتابیس برقرار نیست"},500);
 await schema(e);
 const w=await db.prepare(`SELECT * FROM tw_wars WHERE id=? LIMIT 1`).bind(N(id)).first().catch(()=>null);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 const pl=w.diplomatic_play_id?await play(db,w.diplomatic_play_id):null;
 const cr=w.crisis_id?await crisis(db,w.crisis_id):null;
 const ac=await country(db,w.attacker_country_id),dc=await country(db,w.defender_country_id);
 const reg=w.target_region_id?await region(db,w.target_region_id):null;
 const events=(await db.prepare(`SELECT * FROM tw_war_core_events WHERE war_id=? ORDER BY id DESC LIMIT 100`).bind(N(id)).all()).results||[];
 return J({success:true,war:w,diplomatic_play:pl,crisis:cr,attacker:ac,defender:dc,target_region:reg,events});
}

async function coreList(e){
 const db=DB(e);
 if(!db)return J({success:false,error:"اتصال دیتابیس برقرار نیست"},500);
 await schema(e);
 const rows=(await db.prepare(`SELECT * FROM tw_wars WHERE origin_type='DIPLOMATIC_PLAY' ORDER BY id DESC LIMIT 100`).all()).results||[];
 return J({success:true,wars:rows,count:rows.length});
}

async function warCore(request,env){
 try{
  const r=REQ({request,env}),u=new URL(r.url),m=r.method.toUpperCase(),p=u.pathname;
  await schema({request:r,env});
  if(m==="GET"&&p==="/api/war-core")return coreList({request:r,env});
  const z=p.match(/^\/api\/war-core\/(\d+)$/);
  if(m==="GET"&&z)return getWarCore({request:r,env},N(z[1]));
  return J({success:false,error:"مسیر War Core پیدا نشد"},404);
 }catch(err){
  console.log("WARCORE_FATAL",err?.stack||err?.message||err);
  return J({success:false,error:err?.message||String(err)},500);
 }
}

export{warCore,createWarFromDiplomaticPlay};
