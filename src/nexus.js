import {newsFromEvent} from "./news.js";

const J=(data,status=200)=>new Response(JSON.stringify(data),{
  status,
  headers:{
    "content-type":"application/json;charset=UTF-8",
    "cache-control":"no-store",
    "access-control-allow-origin":"*",
    "access-control-allow-headers":"Content-Type, Authorization, X-Telegram-Id",
    "access-control-allow-methods":"GET, POST, OPTIONS"
  }
});

const REQ=x=>x?.request||x;
const ENV=x=>x?.DB?x:x?.env||{};
const DB=x=>x?.DB||x?.env?.DB;
const KV=x=>x?.AUTH_KV||x?.env?.AUTH_KV;

const N=x=>Number(x||0);
const S=x=>String(x??"");
const NOW=()=>Date.now();

async function BODY(x){
  const r=REQ(x);
  if(!r)return{};
  const type=r.headers.get("content-type")||"";
  if(!type.includes("json"))return{};
  return await r.json().catch(()=>({}));
}

function TOKEN(x){
  const r=REQ(x);
  const h=r?.headers?.get("Authorization")||"";
  if(!h.startsWith("Bearer "))return"";
  return h.substring(7).trim();
}

function TELEGRAM(x){
  const r=REQ(x);
  return S(
    r?.headers?.get("X-Telegram-Id")||
    r?.headers?.get("x-telegram-id")||
    ""
  ).trim();
}

async function PLAYER(db,request){
  if(!db)return null;

  const tg=TELEGRAM(request);

  if(tg){
    const p=await db.prepare(`
      SELECT *
      FROM players
      WHERE CAST(telegram_id AS TEXT)=?
      LIMIT 1
    `).bind(tg).first().catch(()=>null);

    if(p)return p;
  }

  const token=TOKEN(request);

  if(token){
    const queries=[
      `
      SELECT p.*
      FROM players p
      JOIN player_sessions s
        ON s.player_id=p.id
      WHERE s.token=?
      LIMIT 1
      `,
      `
      SELECT p.*
      FROM players p
      JOIN player_sessions s
        ON s.player_id=p.id
      WHERE s.access_token=?
      LIMIT 1
      `,
      `
      SELECT *
      FROM players
      WHERE id IN(
        SELECT player_id
        FROM player_sessions
        WHERE token=?
      )
      LIMIT 1
      `
    ];

    for(const q of queries){
      const p=await db.prepare(q).bind(token).first().catch(()=>null);
      if(p)return p;
    }

    if(KV(request)){
      const value=await KV(request).get(token).catch(()=>null);
      if(value){
        let obj=value;
        try{
          obj=JSON.parse(value);
        }catch{}

        const pid=N(obj?.player_id||obj?.id||value);

        if(pid){
          const p=await db.prepare(`
            SELECT *
            FROM players
            WHERE id=?
            LIMIT 1
          `).bind(pid).first().catch(()=>null);

          if(p)return p;
        }
      }
    }
  }

  return null;
}

async function REQUIREPLAYER(db,request){
  const p=await PLAYER(db,request);
  if(!p)return{
    error:J({
      success:false,
      error:"احراز هویت انجام نشد"
    },401)
  };
  return{player:p};
}

async function TABLEINFO(db,table){
  return await db.prepare(
    `PRAGMA table_info(${table})`
  ).all().catch(()=>({results:[]}));
}

function HASCOL(info,name){
  return (info?.results||[]).some(x=>x.name===name);
}

async function MIGRATE_RESEARCH(db){

  await db.prepare(`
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
  `).run().catch(()=>{});

  const info=await TABLEINFO(db,"tw_nexus_research");

  if(
    HASCOL(info,"research_key")||
    !HASCOL(info,"code")
  ){

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_nexus_research_new(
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
    `).run();

    const old=await db.prepare(`
      SELECT *
      FROM tw_nexus_research
      ORDER BY id
    `).all().catch(()=>({results:[]}));

    const rows=old.results||[];

    for(const r of rows){

      const code=S(
        r.code||
        r.research_key||
        `LEGACY_${N(r.id)}`
      );

      const name=S(
        r.name_fa||
        r.name||
        code
      );

      const description=S(
        r.description_fa||
        r.description||
        ""
      );

      const category=S(r.category||"GENERAL");

      const maxLevel=N(r.max_level)||10;

      const cost=N(r.base_cost)||1000;

      const time=N(r.base_time)||3600;

      await db.prepare(`
        INSERT OR IGNORE INTO tw_nexus_research_new(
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
        code,
        name,
        code,
        description,
        category,
        maxLevel,
        cost,
        1.55,
        time,
        1.25,
        "GENERAL",
        1,
        "",
        N(r.active)?1:1,
        N(r.created_at)||NOW()
      ).run().catch(()=>{});
    }

    await db.prepare(`
      DROP TABLE tw_nexus_research
    `).run();

    await db.prepare(`
      ALTER TABLE tw_nexus_research_new
      RENAME TO tw_nexus_research
    `).run();
  }

  await db.prepare(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_nexus_research_code
    ON tw_nexus_research(code)
  `).run().catch(()=>{});
}

async function TABLES(db){

  await db.prepare(`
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
  `).run().catch(()=>{});

  await db.prepare(`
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
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE INDEX IF NOT EXISTS
    idx_real_cities_country
    ON tw_real_cities(country_id)
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE INDEX IF NOT EXISTS
    idx_real_cities_capital
    ON tw_real_cities(country_id,is_capital)
  `).run().catch(()=>{});

  await db.prepare(`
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
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS tw_city_buildings(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city_id INTEGER NOT NULL,
      building_type TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      construction_until INTEGER DEFAULT 0,
      updated_at INTEGER NOT NULL
    )
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_city_building_unique
    ON tw_city_buildings(city_id,building_type)
  `).run().catch(()=>{});

  await db.prepare(`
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
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE INDEX IF NOT EXISTS
    idx_city_queue_city
    ON tw_city_construction_queue(city_id)
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE INDEX IF NOT EXISTS
    idx_city_queue_active
    ON tw_city_construction_queue(status,finish_at)
  `).run().catch(()=>{});

  await db.prepare(`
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
  `).run().catch(()=>{});

  await db.prepare(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_player_research_unique
    ON tw_nexus_player_research(player_id,research_id)
  `).run().catch(()=>{});

  await MIGRATE_RESEARCH(db);
}

const RESEARCH=[
  {
    code:"URBAN_SYSTEMS",
    name_fa:"سامانه‌های شهری",
    name_en:"Urban Systems",
    description_fa:"افزایش ظرفیت توسعه و زیرساخت شهرها.",
    category:"CITY",
    max_level:10,
    base_cost:2500,
    cost_growth:1.55,
    base_time:1800,
    time_growth:1.25,
    effect_type:"INFRASTRUCTURE",
    effect_value:2,
    prerequisites:""
  },
  {
    code:"INDUSTRIAL_SYSTEMS",
    name_fa:"سامانه‌های صنعتی",
    name_en:"Industrial Systems",
    description_fa:"بازده تولید صنعتی شهرها را افزایش می‌دهد.",
    category:"INDUSTRY",
    max_level:10,
    base_cost:4000,
    cost_growth:1.55,
    base_time:2400,
    time_growth:1.25,
    effect_type:"INDUSTRY",
    effect_value:2,
    prerequisites:"URBAN_SYSTEMS"
  },
  {
    code:"ENERGY_SYSTEMS",
    name_fa:"سامانه‌های انرژی",
    name_en:"Energy Systems",
    description_fa:"ظرفیت و بهره‌وری شبکه انرژی را افزایش می‌دهد.",
    category:"ENERGY",
    max_level:10,
    base_cost:5000,
    cost_growth:1.55,
    base_time:2700,
    time_growth:1.25,
    effect_type:"ENERGY",
    effect_value:3,
    prerequisites:"URBAN_SYSTEMS"
  },
  {
    code:"SMART_GRID",
    name_fa:"شبکه هوشمند",
    name_en:"Smart Grid",
    description_fa:"توازن مصرف و تولید انرژی را بهبود می‌دهد.",
    category:"ENERGY",
    max_level:10,
    base_cost:7000,
    cost_growth:1.55,
    base_time:3600,
    time_growth:1.25,
    effect_type:"EFFICIENCY",
    effect_value:3,
    prerequisites:"ENERGY_SYSTEMS"
  },
  {
    code:"ADVANCED_PRODUCTION",
    name_fa:"تولید پیشرفته",
    name_en:"Advanced Production",
    description_fa:"توان تولید صنعتی و اقتصادی را تقویت می‌کند.",
    category:"INDUSTRY",
    max_level:10,
    base_cost:8500,
    cost_growth:1.55,
    base_time:4200,
    time_growth:1.25,
    effect_type:"PRODUCTION",
    effect_value:4,
    prerequisites:"INDUSTRIAL_SYSTEMS"
  },
  {
    code:"MEGACITY_NETWORK",
    name_fa:"شبکه کلان‌شهری",
    name_en:"Megacity Network",
    description_fa:"توسعه هم‌زمان زیرساخت، صنعت و انرژی را تقویت می‌کند.",
    category:"CITY",
    max_level:10,
    base_cost:12000,
    cost_growth:1.55,
    base_time:5400,
    time_growth:1.25,
    effect_type:"GLOBAL",
    effect_value:5,
    prerequisites:"SMART_GRID,ADVANCED_PRODUCTION"
  }
];

async function SEEDRESEARCH(db){

  for(const r of RESEARCH){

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
      r.code,
      r.name_fa,
      r.name_en,
      r.description_fa,
      r.category,
      r.max_level,
      r.base_cost,
      r.cost_growth,
      r.base_time,
      r.time_growth,
      r.effect_type,
      r.effect_value,
      r.prerequisites,
      1,
      NOW()
    ).run().catch(()=>{});
  }
}

const BUILDINGS=[
  "INFRASTRUCTURE",
  "INDUSTRY",
  "POWER",
  "RESEARCH",
  "COMMERCE",
  "RESIDENTIAL"
];

function BUILDINGNAME(type){

  const names={
    INFRASTRUCTURE:"زیرساخت شهری",
    INDUSTRY:"مجتمع صنعتی",
    POWER:"مرکز انرژی",
    RESEARCH:"مرکز تحقیقات",
    COMMERCE:"مرکز تجاری",
    RESIDENTIAL:"مناطق مسکونی"
  };

  return names[S(type).toUpperCase()]||"ساختمان شهری";
}

function BUILDINGCOST(type,level){

  const base={
    INFRASTRUCTURE:5000,
    INDUSTRY:7500,
    POWER:6500,
    RESEARCH:8000,
    COMMERCE:6000,
    RESIDENTIAL:4500
  };

  return Math.floor(
    (base[S(type).toUpperCase()]||5000)*
    Math.pow(1.65,Math.max(0,N(level)-1))
  );
}

function BUILDINGTIME(type,level){

  const base={
    INFRASTRUCTURE:900,
    INDUSTRY:1200,
    POWER:1100,
    RESEARCH:1500,
    COMMERCE:1000,
    RESIDENTIAL:800
  };

  return Math.floor(
    (base[S(type).toUpperCase()]||900)*
    Math.pow(1.25,Math.max(0,N(level)-1))
  );
}

async function COUNTRY(db,player){

  if(!player?.country_id)return null;

  return await db.prepare(`
    SELECT
      c.id,
      c.name,
      c.code,
      c.flag,
      c.treasury,
      c.population,
      c.created_at,
      rc.iso2,
      rc.iso3,
      rc.name_fa AS real_name_fa,
      rc.name_en AS real_name_en,
      rc.capital_name_fa AS capital_name_fa,
      rc.capital_name_en AS capital_name_en,
      rc.population AS real_population,
      rc.population_year AS population_year,
      rc.area_km2 AS area_km2,
      rc.gdp_usd AS gdp_usd,
      rc.gdp_year AS gdp_year,
      rc.electricity_consumption_gwh AS electricity_consumption_gwh,
      rc.electricity_consumption_year AS electricity_consumption_year,
      rc.electricity_generation_gwh AS electricity_generation_gwh,
      rc.electricity_generation_year AS electricity_generation_year,
      rc.electricity_access_percent AS electricity_access_percent,
      rc.data_source AS data_source
    FROM countries c
    LEFT JOIN tw_real_countries rc
      ON rc.country_id=c.id
    WHERE c.id=?
    LIMIT 1
  `).bind(player.country_id).first().catch(()=>null);
}

async function INITCITY(db,cityId){

  const existing=await db.prepare(`
    SELECT *
    FROM tw_city_game_state
    WHERE city_id=?
    LIMIT 1
  `).bind(cityId).first().catch(()=>null);

  if(!existing){

    await db.prepare(`
      INSERT OR IGNORE INTO tw_city_game_state(
        city_id,
        level,
        infrastructure_level,
        industry_level,
        energy_level,
        research_level,
        stability,
        updated_at
      )
      VALUES(?,?,?,?,?,?,?,?)
    `).bind(
      cityId,
      1,
      1,
      1,
      1,
      1,
      80,
      NOW()
    ).run().catch(()=>{});
  }

  for(const type of BUILDINGS){

    await db.prepare(`
      INSERT OR IGNORE INTO tw_city_buildings(
        city_id,
        building_type,
        level,
        active,
        construction_until,
        updated_at
      )
      VALUES(?,?,?,?,?,?)
    `).bind(
      cityId,
      type,
      1,
      1,
      0,
      NOW()
    ).run().catch(()=>{});
  }
}

async function COMPLETEQUEUE(db,cityId){

  const now=NOW();

  const rows=await db.prepare(`
    SELECT *
    FROM tw_city_construction_queue
    WHERE city_id=?
      AND status='ACTIVE'
      AND finish_at<=?
    ORDER BY id
  `).bind(cityId,now).all().catch(()=>({results:[]}));

  for(const q of rows.results||[]){

    if(q.action_type==="BUILDING"){

      await db.prepare(`
        UPDATE tw_city_buildings
        SET
          level=?,
          construction_until=0,
          updated_at=?
        WHERE city_id=?
          AND building_type=?
      `).bind(
        N(q.target_level),
        now,
        cityId,
        q.target_type
      ).run().catch(()=>{});
    }

    if(q.action_type==="CITY"){

      const target=S(q.target_type);

      if(target==="CITY"){

        await db.prepare(`
          UPDATE tw_city_game_state
          SET level=?,
              updated_at=?
          WHERE city_id=?
        `).bind(
          N(q.target_level),
          now,
          cityId
        ).run().catch(()=>{});
      }

      const map={
        INFRASTRUCTURE:"infrastructure_level",
        INDUSTRY:"industry_level",
        POWER:"energy_level",
        RESEARCH:"research_level"
      };

      const column=map[target];

      if(column){

        await db.prepare(`
          UPDATE tw_city_game_state
          SET ${column}=?,
              updated_at=?
          WHERE city_id=?
        `).bind(
          N(q.target_level),
          now,
          cityId
        ).run().catch(()=>{});
      }
    }

    await db.prepare(`
      UPDATE tw_city_construction_queue
      SET status='COMPLETED'
      WHERE id=?
    `).bind(q.id).run().catch(()=>{});
  }
}

async function WALLET(db,playerId){

  let wallet=await db.prepare(`
    SELECT *
    FROM player_wallets
    WHERE player_id=?
    LIMIT 1
  `).bind(playerId).first().catch(()=>null);

  if(!wallet){

    await db.prepare(`
      INSERT OR IGNORE INTO player_wallets(
        player_id,
        money
      )
      VALUES(?,?)
    `).bind(
      playerId,
      0
    ).run().catch(()=>{});

    wallet=await db.prepare(`
      SELECT *
      FROM player_wallets
      WHERE player_id=?
      LIMIT 1
    `).bind(playerId).first().catch(()=>null);
  }

  return wallet;
}

async function MONEY(db,playerId){
  const w=await WALLET(db,playerId);
  return N(w?.money||w?.balance||0);
}

async function TAKE(db,playerId,amount){

  amount=Math.max(0,N(amount));

  const money=await MONEY(db,playerId);

  if(money<amount){
    return{
      ok:false,
      money
    };
  }

  await db.prepare(`
    UPDATE player_wallets
    SET money=money-?
    WHERE player_id=?
  `).bind(
    amount,
    playerId
  ).run();

  return{
    ok:true,
    money:money-amount
  };
}

async function CITY(db,player,cityId){

  const id=N(cityId);

  if(!id||!player?.country_id)return null;

  await INITCITY(db,id);
  await COMPLETEQUEUE(db,id);

  return await db.prepare(`
    SELECT
      rc.id,
      rc.country_id,
      rc.name_fa,
      rc.name_en,
      rc.code,
      rc.is_capital,
      rc.population,
      rc.population_year,
      rc.area_km2,
            rc.electricity_consumption_gwh,
      rc.electricity_consumption_year,
      rc.electricity_generation_gwh,
      rc.electricity_generation_year,
      rc.data_source,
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
    id,
    player.country_id
  ).first().catch(()=>null);
}

async function CITYBUILDINGS(db,cityId){

  await INITCITY(db,cityId);

  return await db.prepare(`
    SELECT
      id,
      city_id,
      building_type,
      level,
      active,
      construction_until,
      updated_at
    FROM tw_city_buildings
    WHERE city_id=?
    ORDER BY id
  `).bind(cityId).all().catch(()=>({results:[]}));
}

async function QUEUE(db,cityId){

  await COMPLETEQUEUE(db,cityId);

  return await db.prepare(`
    SELECT
      id,
      city_id,
      action_type,
      target_type,
      target_level,
      cost,
      finish_at,
      status,
      created_at
    FROM tw_city_construction_queue
    WHERE city_id=?
    ORDER BY
      CASE
        WHEN status='ACTIVE' THEN 0
        ELSE 1
      END,
      finish_at ASC,
      id ASC
  `).bind(cityId).all().catch(()=>({results:[]}));
}

async function LISTCITIES(db,player){

  const country=await COUNTRY(db,player);

  if(!country)return[];

  const rows=await db.prepare(`
    SELECT
      rc.id,
      rc.country_id,
      rc.name_fa,
      rc.name_en,
      rc.code,
      rc.is_capital,
      rc.population,
      rc.population_year,
      rc.area_km2,
      rc.electricity_consumption_gwh,
      rc.electricity_consumption_year,
      rc.electricity_generation_gwh,
      rc.electricity_generation_year,
      rc.data_source,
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
    ORDER BY
      rc.is_capital DESC,
      rc.population DESC,
      rc.id ASC
  `).bind(
    player.country_id
  ).all().catch(()=>({results:[]}));

  return(rows.results||[]).map(city=>({
    ...city,
    country_id:country.id,
    country_name_fa:
      country.real_name_fa||
      country.name||
      "",
    country_name_en:
      country.real_name_en||
      country.name||
      "",
    country_code:
      country.iso2||
      country.code||
      "",
    country_flag:
      country.flag||
      "",
    capital_name_fa:
      country.capital_name_fa||
      "",
    capital_name_en:
      country.capital_name_en||
      ""
  }));
}

function CITYENERGYDATA(city){

  const generation=
    N(city.electricity_generation_gwh);

  const consumption=
    N(city.electricity_consumption_gwh);

  const energyLevel=
    Math.max(
      1,
      N(city.energy_level)||1
    );

  const capacity=
    generation>0
      ? generation*(1+energyLevel*0.03)
      : energyLevel*100;

  const balance=
    generation-consumption;

  const access=
    city.electricity_access_percent!=null
      ? N(city.electricity_access_percent)
      : 0;

  return{
    city_id:N(city.id),
    generation_gwh:generation,
    consumption_gwh:consumption,
    balance_gwh:balance,
    capacity_gwh:capacity,
    energy_level:energyLevel,
    electricity_access_percent:access,
    stable:balance>=0
  };
}

async function CITYENERGY(db,player,cityId){

  const city=await CITY(
    db,
    player,
    cityId
  );

  if(!city)return null;

  return{
    city,
    energy:CITYENERGYDATA(city)
  };
}

async function CITYECONOMY(db,player,cityId){

  const city=await CITY(
    db,
    player,
    cityId
  );

  if(!city)return null;

  const infrastructure=
    N(city.infrastructure_level)||1;

  const industry=
    N(city.industry_level)||1;

  const research=
    N(city.research_level)||1;

  const population=
    N(city.population)||0;

  const production=Math.floor(
    Math.max(
      0,
      population/100000
    )*
    (1+industry*0.15)
  );

  const output=Math.floor(
    production*
    (1+infrastructure*0.08)
  );

  const researchOutput=
    Math.floor(research*10);

  return{
    city,
    economy:{
      production,
      economic_output:output,
      research_output:researchOutput,
      population,
      industry_level:industry,
      infrastructure_level:infrastructure,
      research_level:research
    }
  };
}

async function UPGRADECITY(
  db,
  player,
  cityId,
  body
){

  const city=await CITY(
    db,
    player,
    cityId
  );

  if(!city){
    return{
      error:"شهر پیدا نشد"
    };
  }

  const target=S(
    body.type||
    body.target_type||
    "CITY"
  ).toUpperCase();

  const allowed=[
    "CITY",
    "INFRASTRUCTURE",
    "INDUSTRY",
    "POWER",
    "RESEARCH"
  ];

  if(!allowed.includes(target)){
    return{
      error:"نوع ارتقا نامعتبر است"
    };
  }

  const state=
    await db.prepare(`
      SELECT *
      FROM tw_city_game_state
      WHERE city_id=?
      LIMIT 1
    `).bind(cityId)
    .first()
    .catch(()=>null);

  const map={
    CITY:"level",
    INFRASTRUCTURE:"infrastructure_level",
    INDUSTRY:"industry_level",
    POWER:"energy_level",
    RESEARCH:"research_level"
  };

  const column=map[target];

  const current=
    N(state?.[column])||1;

  const next=current+1;

  const cost=Math.floor(
    10000*
    Math.pow(1.6,current-1)
  );

  const time=Math.floor(
    1800*
    Math.pow(1.25,current-1)
  );

  const activeQueue=
    await db.prepare(`
      SELECT id
      FROM tw_city_construction_queue
      WHERE city_id=?
        AND status='ACTIVE'
      LIMIT 1
    `).bind(cityId)
    .first()
    .catch(()=>null);

  if(activeQueue){
    return{
      error:"این شهر در حال ساخت یا ارتقا است"
    };
  }

  const paid=await TAKE(
    db,
    player.id,
    cost
  );

  if(!paid.ok){
    return{
      error:"موجودی کافی نیست",
      money:paid.money,
      required:cost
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
    VALUES(?,?,?,?,?,?,?,?)
  `).bind(
    cityId,
    "CITY",
    target,
    next,
    cost,
    finish,
    "ACTIVE",
    NOW()
  ).run();

  return{
    success:true,
    city_id:N(cityId),
    target_type:target,
    target_level:next,
    cost,
    duration:time,
    finish_at:finish
  };
}

async function UPGRADEBUILDING(
  db,
  player,
  cityId,
  body
){

  const city=await CITY(
    db,
    player,
    cityId
  );

  if(!city){
    return{
      error:"شهر پیدا نشد"
    };
  }

  const type=S(
    body.building_type||
    body.type||
    ""
  ).toUpperCase();

  if(!BUILDINGS.includes(type)){
    return{
      error:"نوع ساختمان نامعتبر است"
    };
  }

  const building=
    await db.prepare(`
      SELECT *
      FROM tw_city_buildings
      WHERE city_id=?
        AND building_type=?
      LIMIT 1
    `).bind(
      cityId,
      type
    ).first()
    .catch(()=>null);

  const current=
    N(building?.level)||1;

  const next=current+1;

  const activeQueue=
    await db.prepare(`
      SELECT id
      FROM tw_city_construction_queue
      WHERE city_id=?
        AND status='ACTIVE'
      LIMIT 1
    `).bind(cityId)
    .first()
    .catch(()=>null);

  if(activeQueue){
    return{
      error:"این شهر در حال انجام یک پروژه دیگر است"
    };
  }

  const cost=
    BUILDINGCOST(
      type,
      current
    );

  const seconds=
    BUILDINGTIME(
      type,
      current
    );

  const paid=await TAKE(
    db,
    player.id,
    cost
  );

  if(!paid.ok){
    return{
      error:"موجودی کافی نیست",
      required:cost,
      money:paid.money
    };
  }

  const finish=
    NOW()+
    seconds*1000;

  await db.prepare(`
    UPDATE tw_city_buildings
    SET
      active=1,
      construction_until=?,
      updated_at=?
    WHERE city_id=?
      AND building_type=?
  `).bind(
    finish,
    NOW(),
    cityId,
    type
  ).run();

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
    VALUES(?,?,?,?,?,?,?,?)
  `).bind(
    cityId,
    "BUILDING",
    type,
    next,
    cost,
    finish,
    "ACTIVE",
    NOW()
  ).run();

  return{
    success:true,
    city_id:N(cityId),
    building_type:type,
    building_name:
      BUILDINGNAME(type),
    current_level:current,
    target_level:next,
    cost,
    duration:seconds,
    finish_at:finish
  };
}

function RESEARCHCOST(
  research,
  level
){

  return Math.floor(
    N(research.base_cost)*
    Math.pow(
      N(research.cost_growth)||1.55,
      Math.max(0,level-1)
    )
  );
}

function RESEARCHTIME(
  research,
  level
){

  return Math.floor(
    N(research.base_time)*
    Math.pow(
      N(research.time_growth)||1.25,
      Math.max(0,level-1)
    )
  );
}

async function RESEARCHSTATUS(
  db,
  playerId
){

  const rows=
    await db.prepare(`
      SELECT
        r.id,
        r.code,
        r.name_fa,
        r.name_en,
        r.description_fa,
        r.category,
        r.max_level,
        r.base_cost,
        r.base_time,
        r.effect_type,
        r.effect_value,
        COALESCE(pr.level,0) AS level,
        COALESCE(pr.progress,0) AS progress,
        COALESCE(pr.status,'IDLE') AS status,
        COALESCE(pr.started_at,0) AS started_at,
        COALESCE(pr.finish_at,0) AS finish_at
      FROM tw_nexus_research r
      LEFT JOIN tw_nexus_player_research pr
        ON pr.research_id=r.id
       AND pr.player_id=?
      WHERE r.active=1
      ORDER BY r.id
    `).bind(
      playerId
    ).all()
    .catch(()=>({results:[]}));

  return rows.results||[];
}

async function RESEARCHLIST(
  db,
  player
){

  const rows=
    await db.prepare(`
      SELECT
        r.id,
        r.code,
        r.name_fa,
        r.name_en,
        r.description_fa,
        r.category,
        r.max_level,
        r.base_cost,
        r.cost_growth,
        r.base_time,
        r.time_growth,
        r.effect_type,
        r.effect_value,
        r.prerequisites,
        r.active,
        COALESCE(pr.level,0) AS level,
        COALESCE(pr.progress,0) AS progress,
        COALESCE(pr.status,'IDLE') AS status,
        COALESCE(pr.started_at,0) AS started_at,
        COALESCE(pr.finish_at,0) AS finish_at
      FROM tw_nexus_research r
      LEFT JOIN tw_nexus_player_research pr
        ON pr.research_id=r.id
       AND pr.player_id=?
      WHERE r.active=1
      ORDER BY r.id
    `).bind(
      player.id
    ).all();

  return(rows.results||[]).map(r=>{

    const level=N(r.level);

    const maxLevel=
      N(r.max_level);

    const next=
      level<maxLevel
        ? level+1
        : level;

    return{
      ...r,
      level,
      next_level:next,
      next_cost:
        level<maxLevel
          ? RESEARCHCOST(r,next)
          : 0,
      next_time:
        level<maxLevel
          ? RESEARCHTIME(r,next)
          : 0
    };
  });
}

async function RESEARCHDETAIL(
  db,
  player,
  code
){

  const r=
    await db.prepare(`
      SELECT *
      FROM tw_nexus_research
      WHERE code=?
        AND active=1
      LIMIT 1
    `).bind(code)
    .first();

  if(!r)return null;

  const state=
    await db.prepare(`
      SELECT *
      FROM tw_nexus_player_research
      WHERE player_id=?
        AND research_id=?
      LIMIT 1
    `).bind(
      player.id,
      r.id
    ).first()
    .catch(()=>null);

  const level=
    N(state?.level)||0;

  return{
    ...r,
    level,
    progress:
      N(state?.progress)||0,
    status:
      S(state?.status||"IDLE"),
    started_at:
      N(state?.started_at),
    finish_at:
      N(state?.finish_at),
    next_level:
      level<N(r.max_level)
        ? level+1
        : level,
    next_cost:
      level<N(r.max_level)
        ? RESEARCHCOST(r,level+1)
        : 0,
    next_time:
      level<N(r.max_level)
        ? RESEARCHTIME(r,level+1)
        : 0
  };
}

async function PREREQUISITES(
  db,
  player,
  research
){

  const raw=
    S(research.prerequisites||"")
      .split(",")
      .map(x=>x.trim())
      .filter(Boolean);

  if(!raw.length){
    return{
      ok:true,
      missing:[]
    };
  }

  const missing=[];

  for(const code of raw){

    const item=
      await db.prepare(`
        SELECT
          r.code,
          r.name_fa,
          COALESCE(pr.level,0) AS level
        FROM tw_nexus_research r
        LEFT JOIN tw_nexus_player_research pr
          ON pr.research_id=r.id
         AND pr.player_id=?
        WHERE r.code=?
        LIMIT 1
      `).bind(
        player.id,
        code
      ).first()
      .catch(()=>null);

    if(
      !item||
      N(item.level)<1
    ){
      missing.push({
        code,
        name_fa:
          item?.name_fa||code,
        level:
          N(item?.level)
      });
    }
  }

  return{
    ok:missing.length===0,
    missing
  };
}

async function STARTRESEARCH(
  db,
  player,
  body
){

  const code=S(
    body.code||
    body.research_code||
    ""
  ).trim().toUpperCase();

  if(!code){
    return{
      error:"کد تحقیق ارسال نشده است"
    };
  }

  const research=
    await db.prepare(`
      SELECT *
      FROM tw_nexus_research
      WHERE code=?
        AND active=1
      LIMIT 1
    `).bind(code).first();

  if(!research){
    return{
      error:"تحقیق پیدا نشد"
    };
  }

  const active=
    await db.prepare(`
      SELECT
        pr.*,
        r.code,
        r.name_fa
      FROM tw_nexus_player_research pr
      JOIN tw_nexus_research r
        ON r.id=pr.research_id
      WHERE pr.player_id=?
        AND pr.status='ACTIVE'
      LIMIT 1
    `).bind(
      player.id
    ).first()
    .catch(()=>null);

  if(active){
    return{
      error:"هم‌زمان فقط یک تحقیق می‌تواند فعال باشد",
      code:active.code,
      finish_at:N(active.finish_at)
    };
  }

  const state=
    await db.prepare(`
      SELECT *
      FROM tw_nexus_player_research
      WHERE player_id=?
        AND research_id=?
      LIMIT 1
    `).bind(
      player.id,
      research.id
    ).first()
    .catch(()=>null);

  const level=
    N(state?.level)||0;

  if(
    level>=N(research.max_level)
  ){
    return{
      error:"این تحقیق به حداکثر سطح رسیده است"
    };
  }

  const prerequisites=
    await PREREQUISITES(
      db,
      player,
      research
    );

  if(!prerequisites.ok){
    return{
      error:"پیش‌نیازهای تحقیق تکمیل نشده‌اند",
      missing:prerequisites.missing
    };
  }

  const next=level+1;

  const cost=
    RESEARCHCOST(
      research,
      next
    );

  const seconds=
    RESEARCHTIME(
      research,
      next
    );

  const paid=await TAKE(
    db,
    player.id,
    cost
  );

  if(!paid.ok){
    return{
      error:"موجودی کافی نیست",
      required:cost,
      money:paid.money
    };
  }

  const start=NOW();

  const finish=
    start+
    seconds*1000;

  if(state){

    await db.prepare(`
      UPDATE tw_nexus_player_research
      SET
        progress=0,
        status='ACTIVE',
        started_at=?,
        finish_at=?,
        updated_at=?
      WHERE player_id=?
        AND research_id=?
    `).bind(
      start,
      finish,
      start,
      player.id,
      research.id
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
      VALUES(?,?,?,?,?,?,?,?)
    `).bind(
      player.id,
      research.id,
      0,
      0,
      "ACTIVE",
      start,
      finish,
      start
    ).run();
  }

  return{
    success:true,
    code:research.code,
    name_fa:research.name_fa,
    level:next,
    cost,
    duration:seconds,
    started_at:start,
    finish_at:finish
  };
}

async function COMPLETE_RESEARCH(
  db,
  player,
  body
){

  let state=null;

  if(body.code){

    state=
      await db.prepare(`
        SELECT
          pr.*,
          r.code,
          r.name_fa,
          r.max_level
        FROM tw_nexus_player_research pr
        JOIN tw_nexus_research r
          ON r.id=pr.research_id
        WHERE pr.player_id=?
          AND r.code=?
        LIMIT 1
      `).bind(
        player.id,
        S(body.code).toUpperCase()
      ).first()
      .catch(()=>null);

  }else{

    state=
      await db.prepare(`
        SELECT
          pr.*,
          r.code,
          r.name_fa,
          r.max_level
        FROM tw_nexus_player_research pr
        JOIN tw_nexus_research r
          ON r.id=pr.research_id
        WHERE pr.player_id=?
          AND pr.status='ACTIVE'
        ORDER BY pr.finish_at ASC
        LIMIT 1
      `).bind(
        player.id
      ).first()
      .catch(()=>null);
  }

  if(!state){
    return{
      error:"تحقیق فعالی پیدا نشد"
    };
  }

  if(state.status!=="ACTIVE"){
    return{
      error:"این تحقیق فعال نیست"
    };
  }

  if(N(state.finish_at)>NOW()){
    return{
      error:"زمان تحقیق هنوز تمام نشده است",
      finish_at:N(state.finish_at)
    };
  }

  const newLevel=Math.min(
    N(state.level)+1,
    N(state.max_level)
  );

  await db.prepare(`
    UPDATE tw_nexus_player_research
    SET
      level=?,
      progress=100,
      status='COMPLETED',
      started_at=0,
      finish_at=0,
      updated_at=?
    WHERE id=?
  `).bind(
    newLevel,
    NOW(),
    state.id
  ).run();

  return{
    success:true,
    code:state.code,
    name_fa:state.name_fa,
    level:newLevel,
    status:"COMPLETED"
  };
}

async function ROOT(
  db,
  player
){

  const country=
    await COUNTRY(
      db,
      player
    );

  const cities=
    country
      ? await LISTCITIES(
          db,
          player
        )
      : [];

  const research=
    await RESEARCHSTATUS(
      db,
      player.id
    );

  const wallet=
    await WALLET(
      db,
      player.id
    );

  return{
    success:true,
    game:"DELTA WORLD WAR",
    service:"Titan Online",
    player:{
      id:N(player.id),
      username:S(player.username),
      telegram_id:S(player.telegram_id),
      country_id:N(player.country_id)
    },
    wallet,
    country,
    cities,
    research
  };
}

export async function nexus(
  request,
  env
){

  const db=DB(env);

  if(!db){
    return J({
      success:false,
      error:"D1 database is not available"
    },500);
  }

  const req=REQ(request);

  if(req?.method==="OPTIONS"){
    return new Response(null,{
      status:204,
      headers:{
        "access-control-allow-origin":"*",
        "access-control-allow-headers":
          "Content-Type, Authorization, X-Telegram-Id",
        "access-control-allow-methods":
          "GET, POST, OPTIONS"
      }
    });
  }

  try{

    await TABLES(db);
    await SEEDRESEARCH(db);

    const url=
      new URL(req.url);

    const p=
      url.pathname.replace(
        /\/+$/,
        ""
      )||"/";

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

    if(p==="/api/nexus"){
      return J(
        await ROOT(
          db,
          player
        )
      );
    }

    if(p==="/api/nexus/cities"){

      const cities=
        await LISTCITIES(
          db,
          player
        );

      return J({
        success:true,
        cities
      });
    }

    const cityMatch=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)$/
      );

        const cityMatch=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)$/
      );

    if(cityMatch){

      const city=
        await CITY(
          db,
          player,
          N(cityMatch[1])
        );

      if(!city){
        return J({
          success:false,
          error:"شهر پیدا نشد"
        },404);
      }

      return J({
        success:true,
        city
      });
    }

    const buildingList=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/buildings$/
      );

    if(buildingList){

      const cityId=
        N(buildingList[1]);

      const city=
        await CITY(
          db,
          player,
          cityId
        );

      if(!city){
        return J({
          success:false,
          error:"شهر پیدا نشد"
        },404);
      }

      const buildings=
        await CITYBUILDINGS(
          db,
          cityId
        );

      return J({
        success:true,
        city,
        buildings:
          buildings.results||[]
      });
    }

    const buildingUpgrade=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/buildings\/upgrade$/
      );

    if(
      buildingUpgrade &&
      req.method==="POST"
    ){

      const cityId=
        N(buildingUpgrade[1]);

      const body=
        await BODY(request);

      const result=
        await UPGRADEBUILDING(
          db,
          player,
          cityId,
          body
        );

      if(result.error){

        return J({
          success:false,
          ...result
        },400);
      }

      return J(result);
    }

    const cityUpgrade=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/upgrade$/
      );

    if(
      cityUpgrade &&
      req.method==="POST"
    ){

      const cityId=
        N(cityUpgrade[1]);

      const body=
        await BODY(request);

      const result=
        await UPGRADECITY(
          db,
          player,
          cityId,
          body
        );

      if(result.error){

        return J({
          success:false,
          ...result
        },400);
      }

      return J(result);
    }

    const energy=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/energy$/
      );

    if(energy){

      const cityId=
        N(energy[1]);

      const result=
        await CITYENERGY(
          db,
          player,
          cityId
        );

      if(!result){

        return J({
          success:false,
          error:"شهر پیدا نشد"
        },404);
      }

      return J({
        success:true,
        ...result
      });
    }

    const cityEconomy=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/economy$/
      );

    if(cityEconomy){

      const cityId=
        N(cityEconomy[1]);

      const result=
        await CITYECONOMY(
          db,
          player,
          cityId
        );

      if(!result){

        return J({
          success:false,
          error:"شهر پیدا نشد"
        },404);
      }

      return J({
        success:true,
        ...result
      });
    }

    const queue=
      p.match(
        /^\/api\/nexus\/cities\/(\d+)\/queue$/
      );

    if(queue){

      const cityId=
        N(queue[1]);

      const city=
        await CITY(
          db,
          player,
          cityId
        );

      if(!city){

        return J({
          success:false,
          error:"شهر پیدا نشد"
        },404);
      }

      const result=
        await QUEUE(
          db,
          cityId
        );

      return J({
        success:true,
        queue:
          result.results||[]
      });
    }

    if(
      p==="/api/nexus/research"
    ){

      const research=
        await RESEARCHLIST(
          db,
          player
        );

      return J({
        success:true,
        research
      });
    }

    if(
      p==="/api/nexus/research/status"
    ){

      const research=
        await RESEARCHSTATUS(
          db,
          player.id
        );

      return J({
        success:true,
        research
      });
    }

    if(
      p==="/api/nexus/research/start" &&
      req.method==="POST"
    ){

      const body=
        await BODY(request);

      const result=
        await STARTRESEARCH(
          db,
          player,
          body
        );

      if(result.error){

        return J({
          success:false,
          ...result
        },400);
      }

      return J(result);
    }

    if(
      p==="/api/nexus/research/complete" &&
      req.method==="POST"
    ){

      const body=
        await BODY(request);

      const result=
        await COMPLETE_RESEARCH(
          db,
          player,
          body
        );

      if(result.error){

        return J({
          success:false,
          ...result
        },400);
      }

      return J(result);
    }

    const researchDetail=
      p.match(
        /^\/api\/nexus\/research\/([^/]+)$/
      );

    if(researchDetail){

      const code=
        decodeURIComponent(
          researchDetail[1]
        ).toUpperCase();

      const result=
        await RESEARCHDETAIL(
          db,
          player,
          code
        );

      if(!result){

        return J({
          success:false,
          error:"تحقیق پیدا نشد"
        },404);
      }

      return J({
        success:true,
        research:result
      });
    }

    return J({
      success:false,
      error:"Nexus route not found",
      path:p
    },404);

  }catch(error){

    return J({
      success:false,
      error:"Nexus server error",
      message:S(
        error?.message||
        error
      ),
      path:new URL(
        req.url
      ).pathname
    },500);
  }
}

export default nexus;
