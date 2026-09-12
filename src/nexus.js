const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"Content-Type":"application/json; charset=UTF-8","Cache-Control":"no-store","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type, Authorization, X-Telegram-Id","Access-Control-Allow-Methods":"GET, POST, OPTIONS"}});

const NOW=()=>Date.now();
const N=x=>Number(x||0);

function body(r){
    return r.json().catch(()=>({}));
}

async function player(e,r){
    const h=r.headers.get("X-Telegram-Id");
    const a=r.headers.get("Authorization");
    let tid=h||null;
    if(!tid&&a&&a.startsWith("Bearer "))tid=a.substring(7).trim();
    if(!tid)return null;
    const q=await e.DB.prepare(
        "SELECT * FROM players WHERE telegram_id=? LIMIT 1"
    ).bind(tid).first();
    return q||null;
}

async function ensureCountry(e,countryId){
    const t=NOW();
    await e.DB.prepare(
        `INSERT OR IGNORE INTO tw_nexus_economy_state
        (country_id,treasury,income_per_hour,expense_per_hour,production_value,trade_value,tax_value,economic_health,last_update)
        VALUES(?,?,?,?,?,?,?,?,?)`
    ).bind(countryId,1000000,0,0,0,0,0,80,t).run();

    await e.DB.prepare(
        `INSERT OR IGNORE INTO tw_nexus_energy_state
        (country_id,generation,consumption,reserve,stability,efficiency,grid_health,last_update)
        VALUES(?,?,?,?,?,?,?,?)`
    ).bind(countryId,0,0,0,100,100,100,t).run();
}

async function ensureCities(e,countryId){
    const q=await e.DB.prepare(
        "SELECT COUNT(*) AS c FROM tw_nexus_cities WHERE country_id=?"
    ).bind(countryId).first();

    if(N(q?.c)>0)return;

    const t=NOW();

    const cities=[
        ["CAPITAL","پایتخت",5000000,90,75,80,300,220,5000,50],
        ["INDUSTRIAL","مرکز صنعتی",3000000,82,95,70,250,240,7500,35],
        ["COASTAL","شهر ساحلی",2200000,85,65,72,220,170,4200,30]
    ];

    for(const c of cities){
        const x=await e.DB.prepare(
            `INSERT INTO tw_nexus_cities
            (country_id,name,code,population,stability,production,infrastructure,
            energy_capacity,energy_consumption,economy_output,research_output,level,created_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(
            countryId,
            c[1],
            c[0],
            c[2],
            c[3],
            c[4],
            c[5],
            c[6],
            c[7],
            c[8],
            c[9],
            1,
            t
        ).run();

        const cityId=x.meta?.last_row_id;
        if(!cityId)continue;

        const buildings=[
            ["INDUSTRY",1],
            ["INFRASTRUCTURE",1],
            ["ENERGY",1],
            ["RESEARCH",1]
        ];

        for(const b of buildings){
            await e.DB.prepare(
                `INSERT INTO tw_nexus_city_buildings
                (city_id,building_type,level,active,created_at,updated_at)
                VALUES(?,?,?,?,?,?)`
            ).bind(cityId,b[0],b[1],1,t,t).run();
        }
    }
}

async function cities(e,p){
    await ensureCities(e,p.country_id);

    const r=await e.DB.prepare(
        `SELECT * FROM tw_nexus_cities
         WHERE country_id=?
         ORDER BY level DESC,population DESC,id ASC`
    ).bind(p.country_id).all();

    return r.results||[];
}

async function city(e,p,id){
    const c=await e.DB.prepare(
        "SELECT * FROM tw_nexus_cities WHERE id=? AND country_id=? LIMIT 1"
    ).bind(id,p.country_id).first();

    if(!c)return null;

    const b=await e.DB.prepare(
        `SELECT * FROM tw_nexus_city_buildings
         WHERE city_id=?
         ORDER BY building_type`
    ).bind(id).all();

    const q=await e.DB.prepare(
        `SELECT * FROM tw_nexus_city_queue
         WHERE city_id=? AND status='ACTIVE'
         ORDER BY finish_at ASC`
    ).bind(id).all();

    return {
        ...c,
        buildings:b.results||[],
        queue:q.results||[]
    };
}

async function economy(e,p){
    await ensureCountry(e,p.country_id);

    const s=await e.DB.prepare(
        "SELECT * FROM tw_nexus_economy_state WHERE country_id=? LIMIT 1"
    ).bind(p.country_id).first();

    const c=await e.DB.prepare(
        `SELECT
         COALESCE(SUM(economy_output),0) AS output,
         COALESCE(SUM(production),0) AS production,
         COALESCE(SUM(research_output),0) AS research
         FROM tw_nexus_cities WHERE country_id=?`
    ).bind(p.country_id).first();

    const citiesCount=await e.DB.prepare(
        "SELECT COUNT(*) AS c FROM tw_nexus_cities WHERE country_id=?"
    ).bind(p.country_id).first();

    return {
        ...s,
        city_count:N(citiesCount?.c),
        national_output:N(c?.output),
        production:N(c?.production),
        research_output:N(c?.research)
    };
}

async function energy(e,p){
    await ensureCountry(e,p.country_id);

    const s=await e.DB.prepare(
        "SELECT * FROM tw_nexus_energy_state WHERE country_id=? LIMIT 1"
    ).bind(p.country_id).first();

    const src=await e.DB.prepare(
        `SELECT * FROM tw_nexus_energy_sources
         WHERE country_id=? AND active=1
         ORDER BY level DESC,id ASC`
    ).bind(p.country_id).all();

    const c=await e.DB.prepare(
        `SELECT
         COALESCE(SUM(energy_capacity),0) AS capacity,
         COALESCE(SUM(energy_consumption),0) AS consumption
         FROM tw_nexus_cities WHERE country_id=?`
    ).bind(p.country_id).first();

    const generation=N(s?.generation);
    const consumption=N(c?.consumption)||N(s?.consumption);
    const reserve=Math.max(0,generation-consumption);

    return {
        ...s,
        generation,
        consumption,
        reserve,
        city_capacity:N(c?.capacity),
        sources:src.results||[]
    };
}

async function research(e,p){
    const r=await e.DB.prepare(
        `SELECT
         r.*,
         COALESCE(pr.level,0) AS player_level,
         COALESCE(pr.progress,0) AS progress,
         COALESCE(pr.status,'LOCKED') AS player_status,
         pr.started_at,
         pr.finish_at
         FROM tw_nexus_research r
         LEFT JOIN tw_nexus_player_research pr
         ON pr.research_id=r.id AND pr.player_id=?
         WHERE r.active=1
         ORDER BY r.category,r.id`
    ).bind(p.id).all();

    return r.results||[];
}

async function startResearch(e,p,id){
    const r=await e.DB.prepare(
        "SELECT * FROM tw_nexus_research WHERE id=? AND active=1 LIMIT 1"
    ).bind(id).first();

    if(!r)return J({success:false,error:"Research not found"},404);

    const current=await e.DB.prepare(
        `SELECT * FROM tw_nexus_player_research
         WHERE player_id=? AND research_id=? LIMIT 1`
    ).bind(p.id,id).first();

    const currentLevel=N(current?.level);

    if(currentLevel>=N(r.max_level))
        return J({success:false,error:"Research already maxed"},400);

    if(current?.status==="RESEARCHING")
        return J({success:false,error:"Research already running"},400);

    const level=currentLevel+1;
    const cost=N(r.base_cost)*level;
    const time=N(r.base_time)*level;
    const finish=NOW()+time*1000;

    const wallet=await e.DB.prepare(
        "SELECT * FROM player_wallets WHERE player_id=? LIMIT 1"
    ).bind(p.id).first();

    if(!wallet)return J({success:false,error:"Wallet not found"},400);

    const money=N(wallet.balance??wallet.money??wallet.amount);

    if(money<cost)
        return J({success:false,error:"Insufficient funds",required:cost,balance:money},400);

    const column=wallet.balance!==undefined
        ?"balance"
        :wallet.money!==undefined
            ?"money"
            :"amount";

    await e.DB.prepare(
        `UPDATE player_wallets SET ${column}=${column}-? WHERE player_id=?`
    ).bind(cost,p.id).run();

    if(current){
        await e.DB.prepare(
            `UPDATE tw_nexus_player_research
             SET level=?,progress=0,status='RESEARCHING',
                 started_at=?,finish_at=?,updated_at=?
             WHERE player_id=? AND research_id=?`
        ).bind(level,NOW(),finish,NOW(),p.id,id).run();
    }else{
        await e.DB.prepare(
            `INSERT INTO tw_nexus_player_research
             (player_id,research_id,level,progress,status,started_at,finish_at,updated_at)
             VALUES(?,?,?,?,?,?,?,?)`
        ).bind(
            p.id,id,level,0,"RESEARCHING",NOW(),finish,NOW()
        ).run();
    }

    return J({
        success:true,
        research_id:id,
        level,
        cost,
        finish_at:finish
    });
}

async function upgradeCity(e,p,id){
    const c=await e.DB.prepare(
        "SELECT * FROM tw_nexus_cities WHERE id=? AND country_id=? LIMIT 1"
    ).bind(id,p.country_id).first();

    if(!c)return J({success:false,error:"City not found"},404);

    const level=N(c.level);
    const next=level+1;
    const cost=50000*next;
    const finish=NOW()+900000;

    const active=await e.DB.prepare(
        `SELECT * FROM tw_nexus_city_queue
         WHERE city_id=? AND status='ACTIVE'
         LIMIT 1`
    ).bind(id).first();

    if(active)return J({success:false,error:"City already upgrading"},400);

    const wallet=await e.DB.prepare(
        "SELECT * FROM player_wallets WHERE player_id=? LIMIT 1"
    ).bind(p.id).first();

    if(!wallet)return J({success:false,error:"Wallet not found"},400);

    const money=N(wallet.balance??wallet.money??wallet.amount);

    if(money<cost)
        return J({success:false,error:"Insufficient funds",required:cost,balance:money},400);

    const column=wallet.balance!==undefined
        ?"balance"
        :wallet.money!==undefined
            ?"money"
            :"amount";

    await e.DB.prepare(
        `UPDATE player_wallets SET ${column}=${column}-? WHERE player_id=?`
    ).bind(cost,p.id).run();

    await e.DB.prepare(
        `INSERT INTO tw_nexus_city_queue
        (city_id,action_type,target_type,target_level,cost,finish_at,status,created_at)
        VALUES(?,?,?,?,?,?,?,?)`
    ).bind(
        id,
        "UPGRADE",
        "CITY",
        next,
        cost,
        finish,
        "ACTIVE",
        NOW()
    ).run();

    return J({
        success:true,
        city_id:id,
        target_level:next,
        cost,
        finish_at:finish
    });
}

async function tick(e,countryId){
    const now=NOW();

    const queues=await e.DB.prepare(
        `SELECT * FROM tw_nexus_city_queue
         WHERE status='ACTIVE' AND finish_at<=?`
    ).bind(now).all();

    for(const q of queues.results||[]){
        const c=await e.DB.prepare(
            "SELECT * FROM tw_nexus_cities WHERE id=? AND country_id=? LIMIT 1"
        ).bind(q.city_id,countryId).first();

        if(!c)continue;

        await e.DB.prepare(
            `UPDATE tw_nexus_cities
             SET level=?,
                 production=MIN(100,production+5),
                 infrastructure=MIN(100,infrastructure+5),
                 stability=MIN(100,stability+2),
                 economy_output=economy_output+1000
             WHERE id=?`
        ).bind(q.target_level,q.city_id).run();

        await e.DB.prepare(
            "UPDATE tw_nexus_city_queue SET status='COMPLETED' WHERE id=?"
        ).bind(q.id).run();
    }

    const rq=await e.DB.prepare(
        `SELECT * FROM tw_nexus_player_research
         WHERE status='RESEARCHING' AND finish_at<=?`
    ).bind(now).all();

    for(const r of rq.results||[]){
        await e.DB.prepare(
            `UPDATE tw_nexus_player_research
             SET progress=100,status='COMPLETED',updated_at=?
             WHERE id=?`
        ).bind(now,r.id).run();
    }
}

export async function nexus(request,env){
    try{
        if(request.method==="OPTIONS")return J({success:true});

        const p=await player(env,request);

        if(!p)return J({
            success:false,
            error:"Authentication required"
        },401);

        if(!p.country_id)return J({
            success:false,
            error:"Country not selected"
        },400);

        await tick(env,p.country_id);

        const u=new URL(request.url);
        const path=u.pathname.replace(/\/+$/,"");
        const parts=path.split("/").filter(Boolean);
        const method=request.method;

        if(path==="/api/nexus"&&method==="GET"){
            const cs=await cities(env,p);
            const ec=await economy(env,p);
            const en=await energy(env,p);
            const re=await research(env,p);

            return J({
                success:true,
                nexus:"DELTA NEXUS",
                cities:cs,
                economy:ec,
                energy:en,
                research:re
            });
        }

        if(path==="/api/nexus/cities"&&method==="GET"){
            return J({
                success:true,
                cities:await cities(env,p)
            });
        }

        if(parts[2]==="cities"&&parts.length===4&&method==="GET"){
            const c=await city(env,p,N(parts[3]));

            if(!c)return J({
                success:false,
                error:"City not found"
            },404);

            return J({
                success:true,
                city:c
            });
        }

        if(parts[2]==="cities"&&parts.length===4&&parts[4]==="upgrade"&&method==="POST"){
            return upgradeCity(env,p,N(parts[3]));
        }

        if(path==="/api/nexus/economy"&&method==="GET"){
            return J({
                success:true,
                economy:await economy(env,p)
            });
        }

        if(path==="/api/nexus/energy"&&method==="GET"){
            return J({
                success:true,
                energy:await energy(env,p)
            });
        }

        if(path==="/api/nexus/research"&&method==="GET"){
            return J({
                success:true,
                research:await research(env,p)
            });
        }

        if(path==="/api/nexus/research/start"&&method==="POST"){
            const b=await body(request);
            return startResearch(env,p,N(b.research_id||b.id));
        }

        return J({
            success:false,
            error:"Nexus endpoint not found",
            path
        },404);

    }catch(e){
        return J({
            success:false,
            error:e?.message||String(e)
        },500);
    }
}
