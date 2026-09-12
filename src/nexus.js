import {newsFromEvent} from "./news.js";

const J=(data,status=200)=>new Response(JSON.stringify(data),{
 status,
 headers:{
  "content-type":"application/json;charset=UTF-8",
  "cache-control":"no-store"
 }
});

const N=x=>Number(x||0);
const NOW=()=>Date.now();
const S=x=>String(x??"").trim();

async function BODY(request){
 try{
  return await request.json();
 }catch{
  return {};
 }
}

function TOKEN(request){
 const h=request?.headers?.get("Authorization")||"";
 if(h.startsWith("Bearer "))return h.substring(7).trim();
 return "";
}

async function PLAYER(db,request){
 const telegram=S(request?.headers?.get("X-Telegram-Id"));
 const token=TOKEN(request);

 if(token){
  const r=await db.prepare(`
   SELECT p.*
   FROM player_sessions s
   JOIN players p ON p.id=s.player_id
   WHERE s.session_token=?
      OR s.access_token=?
      OR s.token=?
   LIMIT 1
  `).bind(token,token,token).first().catch(()=>null);

  if(r)return r;
 }

 if(telegram){
  const r=await db.prepare(`
   SELECT *
   FROM players
   WHERE telegram_id=?
   LIMIT 1
  `).bind(telegram).first().catch(()=>null);

  if(r)return r;
 }

 return null;
}

async function REQUIREPLAYER(db,request){
 const player=await PLAYER(db,request);

 if(!player){
  return {
   error:J({
    success:false,
    error:"AUTH_REQUIRED",
    message:"ورود به حساب الزامی است"
   },401)
  };
 }

 return {player};
}

async function TABLES(db){

 await db.batch([

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_real_countries(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id INTEGER NOT NULL UNIQUE,
    iso2 TEXT NOT NULL,
    iso3 TEXT NOT NULL,
    name_fa TEXT NOT NULL,
    name_en TEXT NOT NULL,
    capital_name_fa TEXT,
    capital_name_en TEXT,
    population INTEGER DEFAULT 0,
    population_year INTEGER DEFAULT 0,
    area_km2 REAL DEFAULT 0,
    gdp_usd REAL DEFAULT 0,
    gdp_year INTEGER DEFAULT 0,
    electricity_consumption_gwh REAL DEFAULT 0,
    electricity_consumption_year INTEGER DEFAULT 0,
    electricity_generation_gwh REAL DEFAULT 0,
    electricity_generation_year INTEGER DEFAULT 0,
    electricity_access_percent REAL DEFAULT 0,
    data_source TEXT,
    updated_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_real_cities(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    country_id INTEGER NOT NULL,
    name_fa TEXT NOT NULL,
    name_en TEXT NOT NULL,
    code TEXT,
    is_capital INTEGER NOT NULL DEFAULT 0,
    population INTEGER DEFAULT 0,
    population_year INTEGER DEFAULT 0,
    area_km2 REAL DEFAULT 0,
    electricity_consumption_gwh REAL DEFAULT 0,
    electricity_consumption_year INTEGER DEFAULT 0,
    electricity_generation_gwh REAL DEFAULT 0,
    electricity_generation_year INTEGER DEFAULT 0,
    data_source TEXT,
    updated_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_city_game_state(
    city_id INTEGER PRIMARY KEY,
    level INTEGER NOT NULL DEFAULT 1,
    infrastructure_level INTEGER NOT NULL DEFAULT 1,
    industry_level INTEGER NOT NULL DEFAULT 1,
    energy_level INTEGER NOT NULL DEFAULT 1,
    research_level INTEGER NOT NULL DEFAULT 1,
    stability INTEGER NOT NULL DEFAULT 80,
    updated_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_city_buildings(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL,
    building_type TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    construction_until INTEGER DEFAULT 0,
    updated_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE UNIQUE INDEX IF NOT EXISTS idx_city_building_unique
   ON tw_city_buildings(city_id,building_type)
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_city_construction_queue(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL,
    action_type TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_level INTEGER NOT NULL,
    cost INTEGER NOT NULL DEFAULT 0,
    finish_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE INDEX IF NOT EXISTS idx_city_queue_city
   ON tw_city_construction_queue(city_id)
  `),

  db.prepare(`
   CREATE INDEX IF NOT EXISTS idx_city_queue_active
   ON tw_city_construction_queue(status,finish_at)
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_nexus_research(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name_fa TEXT NOT NULL,
    name_en TEXT NOT NULL,
    description_fa TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'GENERAL',
    max_level INTEGER NOT NULL DEFAULT 10,
    base_cost INTEGER NOT NULL DEFAULT 1000,
    cost_growth REAL NOT NULL DEFAULT 1.55,
    base_time INTEGER NOT NULL DEFAULT 3600,
    time_growth REAL NOT NULL DEFAULT 1.25,
    effect_type TEXT NOT NULL DEFAULT 'GENERAL',
    effect_value REAL NOT NULL DEFAULT 1,
    prerequisites TEXT DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE TABLE IF NOT EXISTS tw_nexus_player_research(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    research_id INTEGER NOT NULL,
    level INTEGER NOT NULL DEFAULT 0,
    progress REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'IDLE',
    started_at INTEGER DEFAULT 0,
    finish_at INTEGER DEFAULT 0,
    updated_at INTEGER NOT NULL
   )
  `),

  db.prepare(`
   CREATE UNIQUE INDEX IF NOT EXISTS idx_player_research_unique
   ON tw_nexus_player_research(player_id,research_id)
  `),

  db.prepare(`
   CREATE INDEX IF NOT EXISTS idx_player_research_player
   ON tw_nexus_player_research(player_id)
  `),

  db.prepare(`
   CREATE INDEX IF NOT EXISTS idx_player_research_status
   ON tw_nexus_player_research(status,finish_at)
  `)

 ]);

 await SEEDRESEARCH(db);
}

async function SEEDRESEARCH(db){

 const items=[
  {
   code:"URBAN_SYSTEMS",
   fa:"سیستم‌های شهری",
   en:"Urban Systems",
   desc:"بهبود زیرساخت و ظرفیت توسعه شهرها",
   cat:"URBAN",
   max:10,
   cost:1500,
   cg:1.55,
   time:1800,
   tg:1.22,
   effect:"CITY_INFRA",
   value:3,
   pre:""
  },
  {
   code:"INDUSTRIAL_SYSTEMS",
   fa:"سیستم‌های صنعتی",
   en:"Industrial Systems",
   desc:"افزایش بهره‌وری بخش صنعتی شهرها",
   cat:"INDUSTRY",
   max:10,
   cost:2000,
   cg:1.58,
   time:2400,
   tg:1.24,
   effect:"CITY_INDUSTRY",
   value:3,
   pre:"URBAN_SYSTEMS"
  },
  {
   code:"ENERGY_SYSTEMS",
   fa:"سیستم‌های انرژی",
   en:"Energy Systems",
   desc:"افزایش بازده و ظرفیت انرژی",
   cat:"ENERGY",
   max:10,
   cost:2200,
   cg:1.58,
   time:2700,
   tg:1.24,
   effect:"CITY_ENERGY",
   value:3,
   pre:"URBAN_SYSTEMS"
  },
  {
   code:"SMART_GRID",
   fa:"شبکه هوشمند",
   en:"Smart Grid",
   desc:"بهبود مدیریت و پایداری شبکه انرژی",
   cat:"ENERGY",
   max:10,
   cost:3500,
   cg:1.62,
   time:3600,
   tg:1.26,
   effect:"ENERGY_STABILITY",
   value:4,
   pre:"ENERGY_SYSTEMS"
  },
  {
   code:"ADVANCED_PRODUCTION",
   fa:"تولید پیشرفته",
   en:"Advanced Production",
   desc:"افزایش راندمان تولید شهری",
   cat:"INDUSTRY",
   max:10,
   cost:4200,
   cg:1.65,
   time:4200,
   tg:1.27,
   effect:"PRODUCTION",
   value:5,
   pre:"INDUSTRIAL_SYSTEMS"
  },
  {
   code:"MEGACITY_NETWORK",
   fa:"شبکه کلان‌شهر",
   en:"Megacity Network",
   desc:"ارتقای هماهنگی زیرساخت‌های شهری",
   cat:"URBAN",
   max:10,
   cost:6500,
   cg:1.68,
   time:5400,
   tg:1.28,
   effect:"CITY_GLOBAL",
   value:5,
   pre:"SMART_GRID,ADVANCED_PRODUCTION"
  }
 ];

 for(const x of items){

  await db.prepare(`
   INSERT OR IGNORE INTO tw_nexus_research(
    code,
    name_fa,
    name_en,
    description_fa,
    category,
    max_level,
    base_cost,
    cost_growth,
    base_time,
    time_growth,
    effect_type,
    effect_value,
    prerequisites,
    active,
    created_at
   )
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).bind(
   x.code,
   x.fa,
   x.en,
   x.desc,
   x.cat,
   x.max,
   x.cost,
   x.cg,
   x.time,
   x.tg,
   x.effect,
   x.value,
   x.pre,
   1,
   NOW()
  ).run();
 }
}

function BUILDINGS(){

 return {
  INFRASTRUCTURE:{
   name:"زیرساخت",
   baseCost:5000,
   baseTime:1800,
   effect:"INFRA"
  },
  INDUSTRY:{
   name:"صنعت",
   baseCost:7000,
   baseTime:2400,
   effect:"INDUSTRY"
  },
  POWER:{
   name:"نیرو",
   baseCost:6500,
   baseTime:2200,
   effect:"ENERGY"
  },
  RESEARCH:{
   name:"مرکز تحقیقات",
   baseCost:8000,
   baseTime:3000,
   effect:"RESEARCH"
  },
  COMMERCE:{
   name:"بازرگانی",
   baseCost:5500,
   baseTime:2000,
   effect:"ECONOMY"
  },
  RESIDENTIAL:{
   name:"مسکونی",
   baseCost:4500,
   baseTime:1600,
   effect:"POPULATION"
  }
 };
}

function BUILDINGCOST(type,level){
 const b=BUILDINGS()[type];
 if(!b)return 0;
 return Math.round(
  b.baseCost*
  Math.pow(1.62,Math.max(0,level-1))
 );
}

function BUILDINGTIME(type,level){
 const b=BUILDINGS()[type];
 if(!b)return 0;
 return Math.round(
  b.baseTime*
  Math.pow(1.25,Math.max(0,level-1))
 );
}

async function COUNTRY(db,player){

 return await db.prepare(`
  SELECT
   c.*,
   rc.iso2,
   rc.iso3,
   rc.name_fa AS real_name_fa,
   rc.name_en AS real_name_en,
   rc.capital_name_fa,
   rc.capital_name_en,
   rc.population AS real_population,
   rc.population_year,
   rc.area_km2,
   rc.gdp_usd,
   rc.gdp_year,
   rc.electricity_consumption_gwh,
   rc.electricity_generation_gwh,
   rc.electricity_access_percent
  FROM countries c
  LEFT JOIN tw_real_countries rc
   ON rc.country_id=c.id
  WHERE c.id=?
  LIMIT 1
 `).bind(player.country_id).first();
}

async function CITY(db,player,cityId){

 return await db.prepare(`
  SELECT
   rc.*,
   c.name AS game_country_name,
   c.code AS game_country_code,
   c.flag AS game_country_flag,
   gs.level,
   gs.infrastructure_level,
   gs.industry_level,
   gs.energy_level,
   gs.research_level,
   gs.stability
  FROM tw_real_cities rc
  JOIN countries c
   ON c.id=rc.country_id
  LEFT JOIN tw_city_game_state gs
   ON gs.city_id=rc.id
  WHERE rc.id=?
    AND rc.country_id=?
  LIMIT 1
 `).bind(
  cityId,
  player.country_id
 ).first();
}

async function INITCITY(db,cityId){

 const existing=
  await db.prepare(`
   SELECT city_id
   FROM tw_city_game_state
   WHERE city_id=?
  `).bind(cityId).first();

 if(!existing){

  await db.prepare(`
   INSERT INTO tw_city_game_state(
    city_id,
    level,
    infrastructure_level,
    industry_level,
    energy_level,
    research_level,
    stability,
    updated_at
   )
   VALUES(?,1,1,1,1,1,80,?)
  `).bind(
   cityId,
   NOW()
  ).run();
 }

 const buildingTypes=[
  "INFRASTRUCTURE",
  "INDUSTRY",
  "POWER",
  "RESEARCH",
  "COMMERCE",
  "RESIDENTIAL"
 ];

 for(const type of buildingTypes){

  await db.prepare(`
   INSERT OR IGNORE INTO tw_city_buildings(
    city_id,
    building_type,
    level,
    active,
    construction_until,
    updated_at
   )
   VALUES(?,?,1,1,0,?)
  `).bind(
   cityId,
   type,
   NOW()
  ).run();
 }
}

async function COMPLETEQUEUE(db,cityId){

 const now=NOW();

 const rows=
  await db.prepare(`
   SELECT *
   FROM tw_city_construction_queue
   WHERE city_id=?
     AND status='ACTIVE'
     AND finish_at<=?
   ORDER BY id ASC
  `).bind(
   cityId,
   now
  ).all();

 for(const q of rows.results||[]){

  if(q.target_type==="CITY"){

   await db.prepare(`
    UPDATE tw_city_game_state
    SET level=?,
        updated_at=?
    WHERE city_id=?
   `).bind(
    q.target_level,
    now,
    cityId
   ).run();

  }else{

   await db.prepare(`
    UPDATE tw_city_buildings
    SET level=?,
        construction_until=0,
        updated_at=?
    WHERE city_id=?
      AND building_type=?
   `).bind(
    q.target_level,
    now,
    cityId,
    q.target_type
   ).run();
  }

  await db.prepare(`
   UPDATE tw_city_construction_queue
   SET status='COMPLETED'
   WHERE id=?
  `).bind(q.id).run();

  try{
   await newsFromEvent(db,{
    type:"CITY_CONSTRUCTION_COMPLETED",
    city_id:cityId,
    target_type:q.target_type,
    target_level:q.target_level
   });
  }catch{}
 }
}

async function WALLET(db,playerId){

 return await db.prepare(`
  SELECT *
  FROM player_wallets
  WHERE player_id=?
  LIMIT 1
 `).bind(playerId).first();
}

async function MONEY(db,playerId){

 const wallet=await WALLET(db,playerId);

 return Number(
  wallet?.money ??
  wallet?.balance ??
  wallet?.amount ??
  0
 );
}

async function TAKE(db,playerId,amount){

 amount=N(amount);

 if(amount<=0)return true;

 const money=await MONEY(
  db,
  playerId
 );

 if(money<amount)return false;

 const wallet=await WALLET(
  db,
  playerId
 );

 if(!wallet)return false;

 const column=
  wallet.money!==undefined
   ? "money"
   : wallet.balance!==undefined
    ? "balance"
    : "amount";

 await db.prepare(`
  UPDATE player_wallets
  SET ${column}=${column}-?
  WHERE player_id=?
  AND ${column}>=?
 `).bind(
  amount,
  playerId,
  amount
 ).run();

 return true;
}

async function CITYBUILDINGS(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return null;

 await INITCITY(
  db,
  cityId
 );

 await COMPLETEQUEUE(
  db,
  cityId
 );

 const rows=
  await db.prepare(`
   SELECT *
   FROM tw_city_buildings
   WHERE city_id=?
   ORDER BY id ASC
  `).bind(cityId).all();

 const list=(rows.results||[]).map(x=>{

  const type=String(
   x.building_type
  ).toUpperCase();

  const next=
   Number(x.level||1)+1;

  return {
   id:x.id,
   type,
   name:BUILDINGS()[type]?.name||type,
   level:Number(x.level||1),
   active:Number(x.active||0),
   construction_until:Number(
    x.construction_until||0
   ),
   next_level:next,
   upgrade_cost:BUILDINGCOST(
    type,
    next
   ),
   upgrade_time:BUILDINGTIME(
    type,
    next
   )
  };
 });

 return {
  city_id:cityId,
  buildings:list
 };
}

async function QUEUE(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return null;

 await COMPLETEQUEUE(
  db,
  cityId
 );

 const rows=
  await db.prepare(`
   SELECT *
   FROM tw_city_construction_queue
   WHERE city_id=?
     AND status='ACTIVE'
   ORDER BY finish_at ASC
  `).bind(cityId).all();

 return {
  city_id:cityId,
  queue:rows.results||[]
 };
}

async function LISTCITIES(db,player){

 const country=await COUNTRY(
  db,
  player
 );

 if(!country)return null;

 const rows=
  await db.prepare(`
   SELECT
    rc.*,
    gs.level,
    gs.infrastructure_level,
    gs.industry_level,
    gs.energy_level,
    gs.research_level,
    gs.stability
   FROM tw_real_cities rc
   LEFT JOIN tw_city_game_state gs
    ON gs.city_id=rc.id
   WHERE rc.country_id=?
   ORDER BY rc.is_capital DESC,
            rc.population DESC,
            rc.id ASC
  `).bind(
   player.country_id
  ).all();

 return {
  country:{
   id:country.id,
   name:country.name,
   code:country.code,
   flag:country.flag,
   iso2:country.iso2,
   iso3:country.iso3,
   name_fa:country.real_name_fa,
   name_en:country.real_name_en,
   capital_name_fa:country.capital_name_fa,
   capital_name_en:country.capital_name_en,
   population:country.real_population||0,
   population_year:country.population_year||0,
   area_km2:country.area_km2||0,
   gdp_usd:country.gdp_usd||0,
   gdp_year:country.gdp_year||0,
   electricity_consumption_gwh:
    country.electricity_consumption_gwh||0,
   electricity_generation_gwh:
    country.electricity_generation_gwh||0,
   electricity_access_percent:
    country.electricity_access_percent||0
  },
  cities:rows.results||[]
 };
}

async function CITYDETAIL(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return null;

 await INITCITY(
  db,
  cityId
 );

 await COMPLETEQUEUE(
  db,
  cityId
 );

 const buildings=
  await CITYBUILDINGS(
   db,
   player,
   cityId
  );

 const queue=
  await QUEUE(
   db,
   player,
   cityId
  );

 return {
  city:{
   id:city.id,
   country_id:city.country_id,
   name_fa:city.name_fa,
   name_en:city.name_en,
   code:city.code,
   is_capital:city.is_capital,
   population:city.population||0,
   population_year:city.population_year||0,
   area_km2:city.area_km2||0,
   electricity_consumption_gwh:
    city.electricity_consumption_gwh||0,
   electricity_generation_gwh:
    city.electricity_generation_gwh||0
  },
  game:{
   level:Number(city.level||1),
   infrastructure_level:
    Number(city.infrastructure_level||1),
   industry_level:
    Number(city.industry_level||1),
   energy_level:
    Number(city.energy_level||1),
   research_level:
    Number(city.research_level||1),
   stability:Number(city.stability||80)
  },
  country:{
   id:city.country_id,
   name:city.game_country_name,
   code:city.game_country_code,
   flag:city.game_country_flag
  },
  buildings,
  queue
 };
}

async function UPGRADECITY(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return {
  success:false,
  error:"CITY_NOT_FOUND"
 };

 await INITCITY(
  db,
  cityId
 );

 await COMPLETEQUEUE(
  db,
  cityId
 );

 const active=
  await db.prepare(`
   SELECT id
   FROM tw_city_construction_queue
   WHERE city_id=?
     AND status='ACTIVE'
   LIMIT 1
  `).bind(cityId).first();

 if(active){
  return {
   success:false,
   error:"CONSTRUCTION_ACTIVE",
   message:"ساخت‌وساز دیگری در حال انجام است"
  };
 }

 const current=
  Number(city.level||1);

 const next=
  current+1;

 const cost=
  Math.round(
   12000*
   Math.pow(
    1.65,
    current-1
   )
  );

 const time=
  Math.round(
   3600*
   Math.pow(
    1.28,
    current-1
   )
  );

 const money=
  await MONEY(
   db,
   player.id
  );

 if(money<cost){
  return {
   success:false,
   error:"INSUFFICIENT_FUNDS",
   required:cost,
   balance:money
  };
 }

 if(!(await TAKE(
  db,
  player.id,
  cost
 ))){
  return {
   success:false,
   error:"PAYMENT_FAILED"
  };
 }

 const finish=
  NOW()+
  time*1000;

 await db.prepare(`
  INSERT INTO tw_city_construction_queue(
   city_id,
   action_type,
   target_type,
   target_level,
   cost,
   finish_at,
   status,
   created_at
  )
  VALUES(?,'CITY_UPGRADE','CITY',?,?,?,'ACTIVE',?)
 `).bind(
  cityId,
  next,
  cost,
  finish,
  NOW()
 ).run();

 return {
  success:true,
  city_id:cityId,
  current_level:current,
  target_level:next,
  cost,
  time_seconds:time,
  finish_at:finish
 };
}

async function UPGRADEBUILDING(db,player,cityId,body){

 const type=
  S(body?.building_type||
     body?.type).toUpperCase();

 if(!BUILDINGS()[type]){
  return {
   success:false,
   error:"INVALID_BUILDING"
  };
 }

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return {
  success:false,
  error:"CITY_NOT_FOUND"
 };

 await INITCITY(
  db,
  cityId
 );

 await COMPLETEQUEUE(
  db,
  cityId
 );

 const active=
  await db.prepare(`
   SELECT id
   FROM tw_city_construction_queue
   WHERE city_id=?
     AND status='ACTIVE'
   LIMIT 1
  `).bind(cityId).first();

 if(active){
  return {
   success:false,
   error:"CONSTRUCTION_ACTIVE"
  };
 }

 const current=
  await db.prepare(`
   SELECT *
   FROM tw_city_buildings
   WHERE city_id=?
     AND building_type=?
   LIMIT 1
  `).bind(
   cityId,
   type
  ).first();

 const level=
  Number(current?.level||1);

 const next=
  level+1;

 const cost=
  BUILDINGCOST(
   type,
   next
  );

 const time=
  BUILDINGTIME(
   type,
   next
  );

 const money=
  await MONEY(
   db,
   player.id
  );

 if(money<cost){
  return {
   success:false,
   error:"INSUFFICIENT_FUNDS",
   required:cost,
   balance:money
  };
 }

 if(!(await TAKE(
   db,
   player.id,
   cost
 ))){
  return {
   success:false,
   error:"PAYMENT_FAILED"
  };
 }

 const finish=
  NOW()+
  time*1000;

 await db.prepare(`
  INSERT INTO tw_city_construction_queue(
   city_id,
   action_type,
   target_type,
   target_level,
   cost,
   finish_at,
   status,
   created_at
  )
  VALUES(?,'BUILDING_UPGRADE',?,?,?,?, 'ACTIVE',?)
 `).bind(
  cityId,
  type,
  next,
  cost,
  finish,
  NOW()
 ).run();

   await db.prepare(`
   UPDATE tw_city_buildings
   SET construction_until=?
   WHERE city_id=?
     AND building_type=?
  `).bind(
   finish,
   cityId,
   type
  ).run();

  return {
   success:true,
   city_id:cityId,
   building_type:type,
   current_level:level,
   target_level:next,
   cost,
   time_seconds:time,
   finish_at:finish
  };
}

async function CITYENERGY(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return null;

 const gameEnergy=
  Number(city.energy_level||1);

 const generation=
  Number(
   city.electricity_generation_gwh||0
  );

 const consumption=
  Number(
   city.electricity_consumption_gwh||0
  );

 const balance=
  generation-consumption;

 return {
  city_id:cityId,
  city_name_fa:city.name_fa,
  city_name_en:city.name_en,
  generation_gwh:generation,
  consumption_gwh:consumption,
  balance_gwh:balance,
  energy_level:gameEnergy,
  status:
   balance>=0
    ?"STABLE"
    :"UNDER_PRESSURE",
  real_data:true,
  data_source:city.data_source||""
 };
}

async function CITYECONOMY(db,player,cityId){

 const city=await CITY(
  db,
  player,
  cityId
 );

 if(!city)return null;

 const country=
  await COUNTRY(
   db,
   player
  );

 return {
  city_id:cityId,
  city_name_fa:city.name_fa,
  city_name_en:city.name_en,
  population:Number(
   city.population||0
  ),
  area_km2:Number(
   city.area_km2||0
  ),
  country_gdp_usd:Number(
   country?.gdp_usd||0
  ),
  country_gdp_year:Number(
   country?.gdp_year||0
  ),
  infrastructure_level:
   Number(city.infrastructure_level||1),
  industry_level:
   Number(city.industry_level||1),
  economy_model:"GAME_STATE",
  real_city_data:true
 };
}

async function RESEARCHLIST(db,player){

 await TABLES(db);

 const rows=
  await db.prepare(`
   SELECT
    r.*,
    COALESCE(pr.level,0) AS player_level,
    COALESCE(pr.progress,0) AS player_progress,
    COALESCE(pr.status,'IDLE') AS player_status,
    COALESCE(pr.started_at,0) AS started_at,
    COALESCE(pr.finish_at,0) AS finish_at
   FROM tw_nexus_research r
   LEFT JOIN tw_nexus_player_research pr
    ON pr.research_id=r.id
   AND pr.player_id=?
   WHERE r.active=1
   ORDER BY
    CASE r.category
     WHEN 'URBAN' THEN 1
     WHEN 'INDUSTRY' THEN 2
     WHEN 'ENERGY' THEN 3
     ELSE 4
    END,
    r.id
  `).bind(
   player.id
  ).all();

 const list=
  (rows.results||[]).map(r=>{

   const level=
    Number(r.player_level||0);

   const next=
    Math.min(
     Number(r.max_level||10),
     level+1
    );

   const cost=
    level>=Number(r.max_level||10)
     ?0
     :Math.round(
       Number(r.base_cost||1000)*
       Math.pow(
        Number(r.cost_growth||1.55),
        level
       )
      );

   const time=
    level>=Number(r.max_level||10)
     ?0
     :Math.round(
       Number(r.base_time||3600)*
       Math.pow(
        Number(r.time_growth||1.25),
        level
       )
      );

   return {
    id:r.id,
    code:r.code,
    name_fa:r.name_fa,
    name_en:r.name_en,
    description_fa:r.description_fa,
    category:r.category,
    max_level:Number(r.max_level||10),
    level,
    progress:Number(r.player_progress||0),
    status:r.player_status,
    started_at:Number(r.started_at||0),
    finish_at:Number(r.finish_at||0),
    next_level:next,
    upgrade_cost:cost,
    upgrade_time_seconds:time,
    effect_type:r.effect_type,
    effect_value:Number(r.effect_value||0),
    prerequisites:
     S(r.prerequisites)
      .split(",")
      .map(x=>x.trim())
      .filter(Boolean)
   };
  });

 return {
  success:true,
  research:list
 };
}

async function COMPLETE_RESEARCH(db,playerId){

 const now=NOW();

 const rows=
  await db.prepare(`
   SELECT
    pr.*,
    r.code,
    r.name_fa,
    r.effect_type,
    r.effect_value,
    r.max_level
   FROM tw_nexus_player_research pr
   JOIN tw_nexus_research r
    ON r.id=pr.research_id
   WHERE pr.player_id=?
     AND pr.status='RESEARCHING'
     AND pr.finish_at>0
     AND pr.finish_at<=?
  `).bind(
   playerId,
   now
  ).all();

 for(const r of rows.results||[]){

  const newLevel=
   Math.min(
    Number(r.max_level||10),
    Number(r.level||0)+1
   );

  await db.prepare(`
   UPDATE tw_nexus_player_research
   SET level=?,
       progress=100,
       status='COMPLETED',
       updated_at=?
   WHERE id=?
  `).bind(
   newLevel,
   now,
   r.id
  ).run();

  try{
   await newsFromEvent(db,{
    type:"RESEARCH_COMPLETED",
    player_id:playerId,
    research_id:r.research_id,
    research_code:r.code,
    level:newLevel,
    name:r.name_fa
   });
  }catch{}
 }
}

async function STARTRESEARCH(db,player,body){

 await COMPLETE_RESEARCH(
  db,
  player.id
 );

 const code=
  S(body?.code||
     body?.research_code);

 if(!code){
  return {
   success:false,
   error:"RESEARCH_CODE_REQUIRED"
  };
 }

 const research=
  await db.prepare(`
   SELECT *
   FROM tw_nexus_research
   WHERE code=?
     AND active=1
   LIMIT 1
  `).bind(
   code
  ).first();

 if(!research){
  return {
   success:false,
   error:"RESEARCH_NOT_FOUND"
  };
 }

 const existing=
  await db.prepare(`
   SELECT *
   FROM tw_nexus_player_research
   WHERE player_id=?
     AND research_id=?
   LIMIT 1
  `).bind(
   player.id,
   research.id
  ).first();

 const level=
  Number(existing?.level||0);

 if(level>=Number(research.max_level||10)){
  return {
   success:false,
   error:"MAX_LEVEL"
  };
 }

 if(existing?.status==="RESEARCHING"){
  return {
   success:false,
   error:"RESEARCH_ACTIVE",
   finish_at:Number(
    existing.finish_at||0
   )
  };
 }

 const prerequisites=
  S(research.prerequisites)
   .split(",")
   .map(x=>x.trim())
   .filter(Boolean);

 for(const pre of prerequisites){

  const row=
   await db.prepare(`
    SELECT
     pr.level
    FROM tw_nexus_player_research pr
    JOIN tw_nexus_research r
     ON r.id=pr.research_id
    WHERE pr.player_id=?
      AND r.code=?
    LIMIT 1
   `).bind(
    player.id,
    pre
   ).first();

  if(
   !row ||
   Number(row.level||0)<1
  ){

   return {
    success:false,
    error:"PREREQUISITE_REQUIRED",
    prerequisite:pre
   };
  }
 }

 const cost=
  Math.round(
   Number(research.base_cost||1000)*
   Math.pow(
    Number(research.cost_growth||1.55),
    level
   )
  );

 const time=
  Math.round(
   Number(research.base_time||3600)*
   Math.pow(
    Number(research.time_growth||1.25),
    level
   )
  );

 const money=
  await MONEY(
   db,
   player.id
  );

 if(money<cost){
  return {
   success:false,
   error:"INSUFFICIENT_FUNDS",
   required:cost,
   balance:money
  };
 }

 const active=
  await db.prepare(`
   SELECT id
   FROM tw_nexus_player_research
   WHERE player_id=?
     AND status='RESEARCHING'
   LIMIT 1
  `).bind(
   player.id
  ).first();

 if(active){
  return {
   success:false,
   error:"ANOTHER_RESEARCH_ACTIVE"
  };
 }

 if(!(await TAKE(
  db,
  player.id,
  cost
 ))){
  return {
   success:false,
   error:"PAYMENT_FAILED"
  };
 }

 const finish=
  NOW()+
  time*1000;

 if(existing){

  await db.prepare(`
   UPDATE tw_nexus_player_research
   SET progress=0,
       status='RESEARCHING',
       started_at=?,
       finish_at=?,
       updated_at=?
   WHERE id=?
  `).bind(
   NOW(),
   finish,
   NOW(),
   existing.id
  ).run();

 }else{

  await db.prepare(`
   INSERT INTO tw_nexus_player_research(
    player_id,
    research_id,
    level,
    progress,
    status,
    started_at,
    finish_at,
    updated_at
   )
   VALUES(?,?,0,0,'RESEARCHING',?,?,?)
  `).bind(
   player.id,
   research.id,
   NOW(),
   finish,
   NOW()
  ).run();
 }

 try{
  await newsFromEvent(db,{
   type:"RESEARCH_STARTED",
   player_id:player.id,
   research_id:research.id,
   research_code:research.code,
   level:level+1,
   name:research.name_fa
  });
 }catch{}

 return {
  success:true,
  research:{
   id:research.id,
   code:research.code,
   name_fa:research.name_fa,
   current_level:level,
   target_level:level+1
  },
  cost,
  time_seconds:time,
  started_at:NOW(),
  finish_at:finish
 };
}

async function RESEARCHDETAIL(db,player,code){

 await COMPLETE_RESEARCH(
  db,
  player.id
 );

 const r=
  await db.prepare(`
   SELECT
    r.*,
    COALESCE(pr.level,0) AS player_level,
    COALESCE(pr.progress,0) AS player_progress,
    COALESCE(pr.status,'IDLE') AS player_status,
    COALESCE(pr.started_at,0) AS started_at,
    COALESCE(pr.finish_at,0) AS finish_at
   FROM tw_nexus_research r
   LEFT JOIN tw_nexus_player_research pr
    ON pr.research_id=r.id
   AND pr.player_id=?
   WHERE r.code=?
   LIMIT 1
  `).bind(
   player.id,
   code
  ).first();

 if(!r)return null;

 const level=
  Number(r.player_level||0);

 return {
  id:r.id,
  code:r.code,
  name_fa:r.name_fa,
  name_en:r.name_en,
  description_fa:r.description_fa,
  category:r.category,
  max_level:Number(r.max_level||10),
  level,
  progress:Number(r.player_progress||0),
  status:r.player_status,
  started_at:Number(r.started_at||0),
  finish_at:Number(r.finish_at||0),
  next_level:
   Math.min(
    Number(r.max_level||10),
    level+1
   ),
  upgrade_cost:
   level>=Number(r.max_level||10)
    ?0
    :Math.round(
      Number(r.base_cost||1000)*
      Math.pow(
       Number(r.cost_growth||1.55),
       level
      )
     ),
  upgrade_time_seconds:
   level>=Number(r.max_level||10)
    ?0
    :Math.round(
      Number(r.base_time||3600)*
      Math.pow(
       Number(r.time_growth||1.25),
       level
      )
     ),
  effect_type:r.effect_type,
  effect_value:Number(
   r.effect_value||0
  ),
  prerequisites:
   S(r.prerequisites)
    .split(",")
    .map(x=>x.trim())
    .filter(Boolean)
 };
}

async function ROOT(db,player){

 const country=
  await COUNTRY(
   db,
   player
  );

 const cities=
  await db.prepare(`
   SELECT COUNT(*) AS count
   FROM tw_real_cities
   WHERE country_id=?
  `).bind(
   player.country_id
  ).first();

 await COMPLETE_RESEARCH(
  db,
  player.id
 );

 const activeResearch=
  await db.prepare(`
   SELECT COUNT(*) AS count
   FROM tw_nexus_player_research
   WHERE player_id=?
     AND status='RESEARCHING'
  `).bind(
   player.id
  ).first();

 return {
  success:true,
  country:country||null,
  cities:Number(
   cities?.count||0
  ),
  research:{
   active:Number(
    activeResearch?.count||0
   )
  }
 };
}

export async function nexus(request,env){

 const db=env?.DB;

 if(!db){
  return J({
   success:false,
   error:"DATABASE_NOT_CONFIGURED"
  },500);
 }

 try{

  await TABLES(db);

  const auth=
   await REQUIREPLAYER(
    db,
    request
   );

  if(auth.error){
   return auth.error;
  }

  const player=
   auth.player;

  const url=
   new URL(request.url);

  const path=
   url.pathname.replace(
    /\/+/g,
    "/"
   ).replace(
    /\/$/,
    ""
   );

  const method=
   request.method.toUpperCase();

  if(path==="/api/nexus"){

   return J(
    await ROOT(
     db,
     player
    )
   );
  }

  if(path==="/api/nexus/cities"){

   if(method!=="GET"){
    return J({
     success:false,
     error:"METHOD_NOT_ALLOWED"
    },405);
   }

   const data=
    await LISTCITIES(
     db,
     player
    );

   if(!data){
    return J({
     success:false,
     error:"COUNTRY_NOT_FOUND"
    },404);
   }

   return J({
    success:true,
    ...data
   });
  }

  const cityMatch=
   path.match(
    /^\/api\/nexus\/cities\/(\d+)(?:\/(.*))?$/
   );

  if(cityMatch){

   const cityId=
    Number(cityMatch[1]);

   const sub=
    S(cityMatch[2]);

   if(!sub){

    if(method!=="GET"){
     return J({
      success:false,
      error:"METHOD_NOT_ALLOWED"
     },405);
    }

    const data=
     await CITYDETAIL(
      db,
      player,
      cityId
     );

    if(!data){
     return J({
      success:false,
      error:"CITY_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     ...data
    });
   }

   if(
    sub==="buildings" &&
    method==="GET"
   ){

    const data=
     await CITYBUILDINGS(
      db,
      player,
      cityId
     );

    if(!data){
     return J({
      success:false,
      error:"CITY_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     ...data
    });
   }

   if(
    sub==="buildings/upgrade" &&
    method==="POST"
   ){

    const body=
     await BODY(request);

    const data=
     await UPGRADEBUILDING(
      db,
      player,
      cityId,
      body
     );

    return J(
     data,
     data.success?200:400
    );
   }

   if(
    sub==="upgrade" &&
    method==="POST"
   ){

    const data=
     await UPGRADECITY(
      db,
      player,
      cityId
     );

    return J(
     data,
     data.success?200:400
    );
   }

   if(
    sub==="energy" &&
    method==="GET"
   ){

    const data=
     await CITYENERGY(
      db,
      player,
      cityId
     );

    if(!data){
     return J({
      success:false,
      error:"CITY_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     energy:data
    });
   }

   if(
    sub==="economy" &&
    method==="GET"
   ){

    const data=
     await CITYECONOMY(
      db,
      player,
      cityId
     );

    if(!data){
     return J({
      success:false,
      error:"CITY_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     economy:data
    });
   }

   if(
    sub==="queue" &&
    method==="GET"
   ){

    const data=
     await QUEUE(
      db,
      player,
      cityId
     );

    if(!data){
     return J({
      success:false,
      error:"CITY_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     ...data
    });
   }
  }

  if(
   path==="/api/nexus/research" &&
   method==="GET"
  ){

   return J(
    await RESEARCHLIST(
     db,
     player
    )
   );
  }

  const researchMatch=
   path.match(
    /^\/api\/nexus\/research\/([^/]+)$/
   );

  if(researchMatch){

   const code=
    decodeURIComponent(
     researchMatch[1]
    );

   if(method==="GET"){

    const data=
     await RESEARCHDETAIL(
      db,
      player,
      code
     );

    if(!data){
     return J({
      success:false,
      error:"RESEARCH_NOT_FOUND"
     },404);
    }

    return J({
     success:true,
     research:data
    });
   }
  }

  if(
   path==="/api/nexus/research/start" &&
   method==="POST"
  ){

   const body=
    await BODY(request);

   const data=
    await STARTRESEARCH(
     db,
     player,
     body
    );

   return J(
    data,
    data.success?200:400
   );
  }

  if(
   path==="/api/nexus/research/complete" &&
   method==="POST"
  ){

   await COMPLETE_RESEARCH(
    db,
    player.id
   );

   return J({
    success:true,
    message:"تحقیقات بررسی و وضعیت‌ها به‌روزرسانی شدند"
   });
  }

  if(
   path==="/api/nexus/research/status" &&
   method==="GET"
  ){

   await COMPLETE_RESEARCH(
    db,
    player.id
   );

   const active=
    await db.prepare(`
     SELECT
      pr.*,
      r.code,
      r.name_fa,
      r.name_en
     FROM tw_nexus_player_research pr
     JOIN tw_nexus_research r
      ON r.id=pr.research_id
     WHERE pr.player_id=?
       AND pr.status='RESEARCHING'
     ORDER BY pr.finish_at ASC
     LIMIT 1
    `).bind(
     player.id
    ).first();

   return J({
    success:true,
    active:active||null
   });
  }

  return J({
   success:false,
   error:"NOT_FOUND"
  },404);

 }catch(error){

  return J({
   success:false,
   error:"NEXUS_ERROR",
   message:String(
    error?.message||
    error
   )
  },500);
 }
    }
