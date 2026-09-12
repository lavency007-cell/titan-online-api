import {newsFromEvent} from "./news.js";

const J=(data,status=200)=>new Response(JSON.stringify(data),{
    status,
    headers:{
        "Content-Type":"application/json;charset=UTF-8",
        "Cache-Control":"no-store"
    }
});

const NOW=()=>Date.now();
const N=x=>Number(x||0);
const S=x=>String(x??"");
const U=x=>S(x).toUpperCase();

async function BODY(request){
    const type=request.headers.get("content-type")||"";
    if(!type.includes("json"))return {};
    return await request.json().catch(()=>({}));
}

function TOKEN(request){
    const h=request.headers.get("Authorization")||"";
    return h.startsWith("Bearer ")?h.substring(7).trim():null;
}

async function PLAYER(env,request){
    const db=env.DB;
    const telegram=
        request.headers.get("X-Telegram-Id")||
        request.headers.get("x-telegram-id");

    if(telegram){
        return await db.prepare(
            "SELECT * FROM players WHERE telegram_id=? LIMIT 1"
        ).bind(String(telegram)).first();
    }

    const token=TOKEN(request);
    if(!token)return null;

    const session=await db.prepare(
        "SELECT * FROM player_sessions WHERE token=? OR access_token=? LIMIT 1"
    ).bind(token,token).first().catch(()=>null);

    if(!session)return null;

    const playerId=
        session.player_id||
        session.user_id||
        session.id;

    if(!playerId)return null;

    return await db.prepare(
        "SELECT * FROM players WHERE id=? LIMIT 1"
    ).bind(playerId).first();
}

function AUTH(player){
    if(!player)return J({
        success:false,
        error:"AUTH_REQUIRED",
        message:"ورود به حساب الزامی است"
    },401);

    return null;
}

async function ENSURETABLES(db){
    await db.batch([
        db.prepare(`
            CREATE TABLE IF NOT EXISTS tw_real_countries (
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
            CREATE TABLE IF NOT EXISTS tw_real_cities (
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
            CREATE TABLE IF NOT EXISTS tw_city_game_state (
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
            CREATE TABLE IF NOT EXISTS tw_city_buildings (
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
            CREATE TABLE IF NOT EXISTS tw_city_construction_queue (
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
            CREATE UNIQUE INDEX IF NOT EXISTS idx_real_country_country
            ON tw_real_countries(country_id)
        `),
        db.prepare(`
            CREATE INDEX IF NOT EXISTS idx_real_city_country
            ON tw_real_cities(country_id)
        `),
        db.prepare(`
            CREATE INDEX IF NOT EXISTS idx_real_city_capital
            ON tw_real_cities(country_id,is_capital)
        `),
        db.prepare(`
            CREATE UNIQUE INDEX IF NOT EXISTS idx_city_building_unique
            ON tw_city_buildings(city_id,building_type)
        `),
        db.prepare(`
            CREATE INDEX IF NOT EXISTS idx_city_queue_city
            ON tw_city_construction_queue(city_id)
        `),
        db.prepare(`
            CREATE INDEX IF NOT EXISTS idx_city_queue_active
            ON tw_city_construction_queue(status,finish_at)
        `)
    ]);
}

async function COUNTRY(db,player){
    if(!player?.country_id)return null;

    return await db.prepare(`
        SELECT
            c.*,
            rc.id AS real_id,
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
            rc.electricity_consumption_year,
            rc.electricity_generation_gwh,
            rc.electricity_generation_year,
            rc.electricity_access_percent,
            rc.data_source
        FROM countries c
        LEFT JOIN tw_real_countries rc
            ON rc.country_id=c.id
        WHERE c.id=?
        LIMIT 1
    `).bind(player.country_id).first();
}

async function CITY(db,player,cityId){
    const countryId=N(player.country_id);

    return await db.prepare(`
        SELECT
            rc.*,
            c.name AS country_name,
            c.code AS country_code,
            c.flag AS country_flag,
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
    `).bind(cityId,countryId).first();
}

async function INITCITY(db,cityId){
    const now=NOW();

    await db.prepare(`
        INSERT OR IGNORE INTO tw_city_game_state
        (city_id,level,infrastructure_level,industry_level,energy_level,research_level,stability,updated_at)
        VALUES(?,1,1,1,1,1,80,?)
    `).bind(cityId,now).run();

    const buildings=[
        "INFRASTRUCTURE",
        "INDUSTRY",
        "POWER",
        "RESEARCH",
        "COMMERCE",
        "RESIDENTIAL"
    ];

    for(const type of buildings){
        await db.prepare(`
            INSERT OR IGNORE INTO tw_city_buildings
            (city_id,building_type,level,active,construction_until,updated_at)
            VALUES(?,?,1,1,0,?)
        `).bind(cityId,type,now).run();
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
        ORDER BY id ASC
    `).bind(cityId,now).all();

    if(!rows.results?.length)return;

    for(const q of rows.results){
        const target=U(q.target_type);

        if(q.action_type==="BUILDING"){
            await db.prepare(`
                UPDATE tw_city_buildings
                SET level=?,
                    construction_until=0,
                    updated_at=?
                WHERE city_id=?
                  AND building_type=?
            `).bind(q.target_level,now,cityId,target).run();
        }

        if(q.action_type==="CITY"){
            await db.prepare(`
                UPDATE tw_city_game_state
                SET level=?,
                    updated_at=?
                WHERE city_id=?
            `).bind(q.target_level,now,cityId);
        }

        await db.prepare(`
            UPDATE tw_city_construction_queue
            SET status='COMPLETED'
            WHERE id=?
        `).bind(q.id).run();
    }
}

function BUILDINGINFO(type){
    const t=U(type);

    const data={
        INFRASTRUCTURE:{
            fa:"زیرساخت شهری",
            desc:"افزایش ظرفیت و پایداری زیرساخت شهر",
            baseCost:12000,
            baseTime:900,
            effects:{
                infrastructure:4,
                stability:1
            }
        },
        INDUSTRY:{
            fa:"مجتمع صنعتی",
            desc:"افزایش ظرفیت تولید و خروجی اقتصادی",
            baseCost:18000,
            baseTime:1200,
            effects:{
                industry:5,
                economy:3
            }
        },
        POWER:{
            fa:"شبکه انرژی",
            desc:"افزایش ظرفیت و بهره‌وری انرژی",
            baseCost:16000,
            baseTime:1000,
            effects:{
                energy:6,
                efficiency:2
            }
        },
        RESEARCH:{
            fa:"مرکز تحقیقات",
            desc:"افزایش ظرفیت تحقیقاتی شهر",
            baseCost:22000,
            baseTime:1500,
            effects:{
                research:5
            }
        },
        COMMERCE:{
            fa:"مرکز تجاری",
            desc:"افزایش درآمد و فعالیت اقتصادی",
            baseCost:15000,
            baseTime:1100,
            effects:{
                economy:4
            }
        },
        RESIDENTIAL:{
            fa:"شبکه مسکونی",
            desc:"افزایش ظرفیت شهری و پایداری",
            baseCost:10000,
            baseTime:800,
            effects:{
                population:2,
                stability:2
            }
        }
    };

    return data[t]||null;
}

function COST(base,level){
    return Math.floor(
        N(base)*
        Math.pow(1.55,Math.max(0,level-1))
    );
}

function TIME(base,level){
    return Math.floor(
        N(base)*
        Math.pow(1.30,Math.max(0,level-1))
    );
}

async function WALLET(db,player){
    return await db.prepare(`
        SELECT *
        FROM player_wallets
        WHERE player_id=?
        LIMIT 1
    `).bind(player.id).first().catch(()=>null);
}

async function MONEY(db,player){
    const wallet=await WALLET(db,player);
    return N(wallet?.money??wallet?.balance??wallet?.delta);
}

async function TAKE(db,player,amount){
    const wallet=await WALLET(db,player);
    if(!wallet)return false;

    const field=
        wallet.money!==undefined?"money":
        wallet.balance!==undefined?"balance":
        wallet.delta!==undefined?"delta":null;

    if(!field)return false;

    const current=N(wallet[field]);
    if(current<amount)return false;

    await db.prepare(`
        UPDATE player_wallets
        SET ${field}=?
        WHERE player_id=?
    `).bind(current-amount,player.id).run();

    return true;
}

async function CITYBUILDINGS(db,cityId){
    const rows=await db.prepare(`
        SELECT *
        FROM tw_city_buildings
        WHERE city_id=?
        ORDER BY id ASC
    `).bind(cityId).all();

    return (rows.results||[]).map(x=>{
        const info=BUILDINGINFO(x.building_type);
        return {
            id:x.id,
            type:x.building_type,
            name:info?.fa||x.building_type,
            description:info?.desc||"",
            level:N(x.level),
            active:N(x.active)===1,
            construction_until:N(x.construction_until),
            upgrade_cost:COST(info?.baseCost||10000,N(x.level)+1),
            upgrade_time:TIME(info?.baseTime||900,N(x.level)+1),
            effects:info?.effects||{}
        };
    });
}

async function QUEUE(db,cityId){
    const rows=await db.prepare(`
        SELECT *
        FROM tw_city_construction_queue
        WHERE city_id=?
          AND status='ACTIVE'
        ORDER BY finish_at ASC,id ASC
    `).bind(cityId).all();

    return rows.results||[];
}

function REALCITY(row){
    return {
        id:N(row.id),
        name:row.name_fa,
        name_en:row.name_en,
        code:row.code,
        capital:N(row.is_capital)===1,
        population:N(row.population),
        population_year:N(row.population_year),
        area_km2:N(row.area_km2),
        electricity_consumption_gwh:N(row.electricity_consumption_gwh),
        electricity_consumption_year:N(row.electricity_consumption_year),
        electricity_generation_gwh:N(row.electricity_generation_gwh),
        electricity_generation_year:N(row.electricity_generation_year),
        source:row.data_source||""
    };
}

function GAMECITY(row){
    return {
        level:N(row.level)||1,
        infrastructure_level:N(row.infrastructure_level)||1,
        industry_level:N(row.industry_level)||1,
        energy_level:N(row.energy_level)||1,
        research_level:N(row.research_level)||1,
        stability:N(row.stability)||80
    };
}

async function LISTCITIES(env,player){
    const db=env.DB;
    const country=await COUNTRY(db,player);

    if(!country){
        return J({
            success:false,
            error:"COUNTRY_NOT_SELECTED",
            message:"ابتدا کشور خود را انتخاب کنید"
        },400);
    }

    const rows=await db.prepare(`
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
        ORDER BY rc.is_capital DESC,rc.population DESC,rc.id ASC
    `).bind(country.country_id).all();

    for(const city of rows.results||[]){
        await INITCITY(db,city.id);
    }

    const refreshed=await db.prepare(`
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
        ORDER BY rc.is_capital DESC,rc.population DESC,rc.id ASC
    `).bind(country.country_id).all();

    return J({
        success:true,
        country:{
            id:N(country.country_id),
            name:country.name,
            code:country.code,
            flag:country.flag,
            capital:country.capital_name_fa||"",
            population:N(country.real_population||country.population),
            population_year:N(country.population_year),
            area_km2:N(country.area_km2),
            gdp_usd:N(country.gdp_usd),
            gdp_year:N(country.gdp_year),
            electricity_consumption_gwh:N(country.electricity_consumption_gwh),
            electricity_consumption_year:N(country.electricity_consumption_year),
            electricity_generation_gwh:N(country.electricity_generation_gwh),
            electricity_generation_year:N(country.electricity_generation_year),
            electricity_access_percent:N(country.electricity_access_percent),
            source:country.data_source||""
        },
        cities:(refreshed.results||[]).map(x=>({
            real:REALCITY(x),
            game:GAMECITY(x)
        }))
    });
}

async function CITYDETAIL(env,player,cityId){
    const db=env.DB;

    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    await INITCITY(db,city.id);
    await COMPLETEQUEUE(db,city.id);

    const fresh=await CITY(db,player,cityId);
    const buildings=await CITYBUILDINGS(db,city.id);
    const queue=await QUEUE(db,city.id);
    const money=await MONEY(db,player);

    const country=await COUNTRY(db,player);

    return J({
        success:true,
        city:{
            real:REALCITY(fresh),
            game:GAMECITY(fresh)
        },
        country:{
            id:N(country.country_id),
            name:country.name,
            code:country.code,
            flag:country.flag,
            capital:country.capital_name_fa||""
        },
        economy:{
            wallet:money,
            base_output:
                Math.floor(
                    N(fresh.population)/100000+
                    N(fresh.gdp_usd)/1000000000
                ),
            industry_level:N(fresh.industry_level)||1
        },
        energy:{
            real_consumption_gwh:N(fresh.electricity_consumption_gwh),
            real_generation_gwh:N(fresh.electricity_generation_gwh),
            data_year:
                N(fresh.electricity_consumption_year)||
                N(fresh.electricity_generation_year),
            game_energy_level:N(fresh.energy_level)||1,
            source:fresh.data_source||""
        },
        buildings,
        queue
    });
}

async function UPGRADECITY(env,player,cityId){
    const db=env.DB;
    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    await INITCITY(db,cityId);
    await COMPLETEQUEUE(db,cityId);

    const state=await db.prepare(`
        SELECT *
        FROM tw_city_game_state
        WHERE city_id=?
        LIMIT 1
    `).bind(cityId).first();

    const level=N(state?.level)||1;
    const maxLevel=20;

    if(level>=maxLevel){
        return J({
            success:false,
            error:"MAX_LEVEL",
            message:"سطح شهر به حداکثر رسیده است"
        },400);
    }

    const active=await db.prepare(`
        SELECT id
        FROM tw_city_construction_queue
        WHERE city_id=?
          AND status='ACTIVE'
        LIMIT 1
    `).bind(cityId).first();

    if(active){
        return J({
            success:false,
            error:"QUEUE_BUSY",
            message:"شهر در حال ساخت یا ارتقا است"
        },400);
    }

    const cost=COST(50000,level+1);
    const time=TIME(1800,level+1);

    const money=await MONEY(db,player);

    if(money<cost){
        return J({
            success:false,
            error:"INSUFFICIENT_FUNDS",
            message:"موجودی کافی نیست",
            required:cost,
            wallet:money
        },400);
    }

    const taken=await TAKE(db,player,cost);

    if(!taken){
        return J({
            success:false,
            error:"PAYMENT_FAILED",
            message:"پرداخت انجام نشد"
        },400);
    }

    const finish=NOW()+time*1000;

    await db.prepare(`
        INSERT INTO tw_city_construction_queue
        (city_id,action_type,target_type,target_level,cost,finish_at,status,created_at)
        VALUES(?,?,?,?,?,?,'ACTIVE',?)
    `).bind(
        cityId,
        "BUILDING",
        type,
        target,
        cost,
        finish,
        NOW()
    ).run();

    await db.prepare(`
        UPDATE tw_city_buildings
        SET construction_until=?,
            updated_at=?
        WHERE city_id=?
          AND building_type=?
    `).bind(finish,NOW(),cityId,type).run();

    await newsFromEvent(env,{
        type:"CITY_BUILDING_UPGRADE_STARTED",
        title:"ارتقای ساختمان آغاز شد",
        description:`ارتقای ${info.fa} در شهر ${city.name_fa} آغاز شد`,
        country_id:player.country_id,
        player_id:player.id
    }).catch(()=>null);

    return J({
        success:true,
        message:"ارتقای ساختمان آغاز شد",
        city_id:cityId,
        building_type:type,
        current_level:level,
        target_level:target,
        cost,
        finish_at:finish,
        duration_seconds:time
    });
}

async function BUILDINGS(env,player,cityId){
    const db=env.DB;
    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    await INITCITY(db,cityId);
    await COMPLETEQUEUE(db,cityId);

    return J({
        success:true,
        city_id:cityId,
        buildings:await CITYBUILDINGS(db,cityId)
    });
}

async function CITYENERGY(env,player,cityId){
    const db=env.DB;
    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    const buildings=await CITYBUILDINGS(db,cityId);

    let powerLevel=1;
    let powerBonus=0;

    for(const b of buildings){
        if(b.type==="POWER"){
            powerLevel=b.level;
            powerBonus=(b.level-1)*6;
        }
    }

    return J({
        success:true,
        city_id:cityId,
        real:{
            consumption_gwh:N(city.electricity_consumption_gwh),
            consumption_year:N(city.electricity_consumption_year),
            generation_gwh:N(city.electricity_generation_gwh),
            generation_year:N(city.electricity_generation_year),
            source:city.data_source||""
        },
        game:{
            energy_level:N(city.energy_level)||1,
            power_building_level:powerLevel,
            capacity_bonus:powerBonus
        }
    });
}

async function CITYECONOMY(env,player,cityId){
    const db=env.DB;
    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    const buildings=await CITYBUILDINGS(db,cityId);

    let industry=1;
    let commerce=1;

    for(const b of buildings){
        if(b.type==="INDUSTRY")industry=b.level;
        if(b.type==="COMMERCE")commerce=b.level;
    }

    const realGdp=N(city.gdp_usd);

    const baseOutput=Math.floor(
        N(city.population)/100000+
        realGdp/1000000000
    );

    const multiplier=
        1+
        Math.max(0,industry-1)*0.05+
        Math.max(0,commerce-1)*0.04;

    return J({
        success:true,
        city_id:cityId,
        real:{
            population:N(city.population),
            population_year:N(city.population_year),
            gdp_usd:realGdp,
            gdp_year:N(city.gdp_year),
            source:city.data_source||""
        },
        game:{
            industry_level:industry,
            commerce_level:commerce,
            base_output:baseOutput,
            estimated_game_output:Math.floor(baseOutput*multiplier)
        }
    });
}

async function CITYQUEUE(env,player,cityId){
    const db=env.DB;
    const city=await CITY(db,player,cityId);

    if(!city){
        return J({
            success:false,
            error:"CITY_NOT_FOUND",
            message:"شهر پیدا نشد"
        },404);
    }

    await COMPLETEQUEUE(db,cityId);

    return J({
        success:true,
        city_id:cityId,
        queue:await QUEUE(db,cityId),
        server_time:NOW()
    });
}

async function ROOT(env,player){
    const db=env.DB;
    const country=await COUNTRY(db,player);

    if(!country){
        return J({
            success:true,
            country:null,
            cities:[]
        });
    }

    const count=await db.prepare(`
        SELECT COUNT(*) AS total
        FROM tw_real_cities
        WHERE country_id=?
    `).bind(player.country_id).first();

    return J({
        success:true,
        country:{
            id:N(country.country_id),
            name:country.name,
            code:country.code,
            flag:country.flag,
            capital:country.capital_name_fa||""
        },
        real_data:{
            population:N(country.real_population||country.population),
            population_year:N(country.population_year),
            area_km2:N(country.area_km2),
            gdp_usd:N(country.gdp_usd),
            gdp_year:N(country.gdp_year),
            electricity_consumption_gwh:N(country.electricity_consumption_gwh),
            electricity_generation_gwh:N(country.electricity_generation_gwh),
            electricity_access_percent:N(country.electricity_access_percent),
            source:country.data_source||""
        },
        city_count:N(count?.total)
    });
}

export async function nexus(request,env){
    try{
        await ENSURETABLES(env.DB);

        const player=await PLAYER(env,request);
        const auth=AUTH(player);

        if(auth)return auth;

        const url=new URL(request.url);
        const path=url.pathname.replace(/\/+/g,"/");
        const parts=path.split("/").filter(Boolean);
        const method=request.method.toUpperCase();

        /*
         * /api/nexus
         */
        if(path==="/api/nexus"&&method==="GET"){
            return await ROOT({
                DB:env.DB,
                request
            },player);
        }

        /*
         * /api/nexus/cities
         */
        if(
            path==="/api/nexus/cities"&&
            method==="GET"
        ){
            return await LISTCITIES(env,player);
        }

        /*
         * /api/nexus/cities/:id
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===4&&
            method==="GET"
        ){
            return await CITYDETAIL(
                env,
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/buildings
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===5&&
            parts[4]==="buildings"&&
            method==="GET"
        ){
            return await BUILDINGS(
                env,
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/buildings/upgrade
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===6&&
            parts[4]==="buildings"&&
            parts[5]==="upgrade"&&
            method==="POST"
        ){
            return await UPGRADEBUILDING(
                {
                    DB:env.DB,
                    request
                },
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/upgrade
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===5&&
            parts[4]==="upgrade"&&
            method==="POST"
        ){
            return await UPGRADECITY(
                {
                    DB:env.DB,
                    request
                },
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/energy
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===5&&
            parts[4]==="energy"&&
            method==="GET"
        ){
            return await CITYENERGY(
                env,
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/economy
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===5&&
            parts[4]==="economy"&&
            method==="GET"
        ){
            return await CITYECONOMY(
                env,
                player,
                N(parts[3])
            );
        }

        /*
         * /api/nexus/cities/:id/queue
         */
        if(
            parts[0]==="api"&&
            parts[1]==="nexus"&&
            parts[2]==="cities"&&
            parts.length===5&&
            parts[4]==="queue"&&
            method==="GET"
        ){
            return await CITYQUEUE(
                env,
                player,
                N(parts[3])
            );
        }

        return J({
            success:false,
            error:"NEXUS_ROUTE_NOT_FOUND",
            message:"مسیر Nexus پیدا نشد"
        },404);

    }catch(error){
        console.error("NEXUS_ERROR",error);

        return J({
            success:false,
            error:"NEXUS_INTERNAL_ERROR",
            message:"خطای داخلی Nexus",
            detail:String(error?.message||error)
        },500);
    }
            }
