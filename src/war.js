function J(data,status=200){
  return new Response(JSON.stringify(data),{
    status,
    headers:{
      "content-type":"application/json;charset=UTF-8",
      "access-control-allow-origin":"*",
      "access-control-allow-methods":"GET,POST,OPTIONS",
      "access-control-allow-headers":"Content-Type,Authorization"
    }
  });
}

async function body(req){
  try{return await req.json();}catch{return {};}
}

function token(req){
  const a=req.headers.get("Authorization")||"";
  return a.startsWith("Bearer ")?a.slice(7).trim():null;
}

async function player(req,env){
async function player(req,env){
  const t=token(req);

  if(!t)return null;

  /*
   * اول AUTH_KV را بررسی می‌کنیم.
   * LoginActivity توکن را اینجا دریافت می‌کند.
   */
  try{
    if(env.AUTH_KV){

      const raw=
        await env.AUTH_KV.get(`session:${t}`);

      if(raw){

        const s=JSON.parse(raw);

        if(s?.player_id){

          const p=
            await env.DB.prepare(
              "SELECT * FROM players WHERE id=? LIMIT 1"
            )
            .bind(Number(s.player_id))
            .first();

          if(p)return p;
        }
      }
    }
  }catch(e){
    console.log(
      "AUTH_KV PLAYER:",
      String(e?.message||e)
    );
  }

  /*
   * سپس player_sessions را بررسی می‌کنیم
   * تا Sessionهای قبلی هم همچنان کار کنند.
   */
  try{

    const info=
      await env.DB
        .prepare(
          "PRAGMA table_info(player_sessions)"
        )
        .all();

    const cols=
      (info.results||[])
        .map(x=>String(x.name));

    if(cols.includes("token")){

      const p=
        await env.DB.prepare(`
          SELECT p.*
          FROM player_sessions s
          JOIN players p ON p.id=s.player_id
          WHERE s.token=?
          LIMIT 1
        `)
        .bind(t)
        .first();

      if(p)return p;
    }

    if(cols.includes("session_token")){

      const p=
        await env.DB.prepare(`
          SELECT p.*
          FROM player_sessions s
          JOIN players p ON p.id=s.player_id
          WHERE s.session_token=?
          LIMIT 1
        `)
        .bind(t)
        .first();

      if(p)return p;
    }

    if(cols.includes("access_token")){

      const p=
        await env.DB.prepare(`
          SELECT p.*
          FROM player_sessions s
          JOIN players p ON p.id=s.player_id
          WHERE s.access_token=?
          LIMIT 1
        `)
        .bind(t)
        .first();

      if(p)return p;
    }

  }catch(e){
    console.log(
      "PLAYER_SESSIONS PLAYER:",
      String(e?.message||e)
    );
  }

  return null;
}

async function columns(env,table){
  try{
    const r=await env.DB.prepare(`PRAGMA table_info(${table})`).all();
    return r.results||[];
  }catch{
    return [];
  }
}

function col(cols,names){
  for(const n of names){
    const x=cols.find(c=>String(c.name).toLowerCase()===n.toLowerCase());
    if(x)return x.name;
  }
  return null;
}

async function country(env,id){
  if(!id)return null;
  try{
    return await env.DB.prepare(
      "SELECT * FROM countries WHERE id=? LIMIT 1"
    ).bind(id).first();
  }catch{
    return null;
  }
}

async function getWar(env,id){
  try{
    return await env.DB.prepare(
      "SELECT * FROM tw_wars WHERE id=? LIMIT 1"
    ).bind(id).first();
  }catch{
    return null;
  }
}

async function listWars(req,env){
  try{
    const r=await env.DB.prepare(`
      SELECT * FROM tw_wars
      ORDER BY id DESC
      LIMIT 100
    `).all();

    return J({
      success:true,
      wars:r.results||[],
      count:(r.results||[]).length
    });
  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
}

async function warDetails(req,env,id){
  const w=await getWar(env,id);

  if(!w){
    return J({
      success:false,
      error:"جنگ پیدا نشد"
    },404);
  }

  let participants=[];

  try{
    const r=await env.DB.prepare(`
      SELECT * FROM tw_war_participants
      WHERE war_id=?
      ORDER BY id ASC
    `).bind(id).all();

    participants=r.results||[];
  }catch{}

  const attackerId=
    w.attacker_country_id||
    w.attacker_id||
    w.attackerCountryId||
    null;

  const defenderId=
    w.defender_country_id||
    w.defender_id||
    w.defenderCountryId||
    null;

  return J({
    success:true,
    war:w,
    attacker_country:await country(env,attackerId),
    defender_country:await country(env,defenderId),
    participants
  });
}

async function createWar(req,env){
  const p=await player(req,env);

  if(!p){
    return J({
      success:false,
      error:"احراز هویت انجام نشده است"
    },401);
  }

  const b=await body(req);

  const defenderId=Number(
    b.defender_country_id||
    b.defenderCountryId||
    b.country_id||
    b.countryId||
    0
  );

  const attackerId=Number(p.country_id||0);

  if(!attackerId){
    return J({
      success:false,
      error:"ابتدا کشور خود را انتخاب کنید"
    },400);
  }

  if(!defenderId){
    return J({
      success:false,
      error:"کشور هدف مشخص نشده است"
    },400);
  }

  if(attackerId===defenderId){
    return J({
      success:false,
      error:"نمی‌توانی با کشور خودت وارد جنگ شوی"
    },400);
  }

  const attacker=await country(env,attackerId);
  const defender=await country(env,defenderId);

  if(!attacker||!defender){
    return J({
      success:false,
      error:"کشور پیدا نشد"
    },404);
  }

  try{
    const old=await env.DB.prepare(`
      SELECT id FROM tw_wars
      WHERE (
        attacker_country_id=? AND defender_country_id=?
      ) OR (
        attacker_country_id=? AND defender_country_id=?
      )
      AND status='ACTIVE'
      LIMIT 1
    `).bind(
      attackerId,
      defenderId,
      defenderId,
      attackerId
    ).first();

    if(old){
      return J({
        success:false,
        error:"بین این دو کشور جنگ فعال وجود دارد"
      },409);
    }
  }catch{}

  const cols=await columns(env,"tw_wars");
  const names=cols.map(x=>String(x.name));

  const values={
    attacker_country_id:attackerId,
    defender_country_id:defenderId,
    status:"ACTIVE",
    phase:"ACTIVE",
    created_at:new Date().toISOString()
  };

  const insert=[];
  const params=[];

  for(const k of Object.keys(values)){
    if(names.includes(k)){
      insert.push(k);
      params.push(values[k]);
    }
  }

  if(!insert.length){
    return J({
      success:false,
      error:"ساختار جدول tw_wars نامعتبر است"
    },500);
  }

  try{
    const r=await env.DB.prepare(`
      INSERT INTO tw_wars (${insert.join(",")})
      VALUES (${insert.map(()=>"?").join(",")})
    `).bind(...params).run();

    const id=r.meta?.last_row_id||null;

    try{
      await env.DB.prepare(`
        INSERT INTO tw_war_participants
        (war_id,player_id,country_id,side,status,joined_at)
        VALUES (?,?,?,?,?,?)
      `).bind(
        id,
        p.id,
        attackerId,
        "ATTACKER",
        "ACTIVE",
        new Date().toISOString()
      ).run();
    }catch{}

    await news(
      env,
      "جنگ جدید آغاز شد",
      `جنگ میان ${attacker.name} و ${defender.name} آغاز شد.`,
      id
    );

    return J({
      success:true,
      message:"جنگ با موفقیت ایجاد شد",
      war_id:id,
      war:await getWar(env,id)
    },201);

  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
}

async function joinWar(req,env,id){
  const p=await player(req,env);

  if(!p){
    return J({
      success:false,
      error:"احراز هویت انجام نشده است"
    },401);
  }

  const w=await getWar(env,id);

  if(!w){
    return J({
      success:false,
      error:"جنگ پیدا نشد"
    },404);
  }

  const countryId=Number(p.country_id||0);

  const attacker=Number(
    w.attacker_country_id||
    w.attacker_id||
    0
  );

  const defender=Number(
    w.defender_country_id||
    w.defender_id||
    0
  );

  let side=null;

  if(countryId===attacker)side="ATTACKER";
  if(countryId===defender)side="DEFENDER";

  if(!side){
    return J({
      success:false,
      error:"کشور شما در این جنگ حضور ندارد"
    },403);
  }

  try{
    const old=await env.DB.prepare(`
      SELECT * FROM tw_war_participants
      WHERE war_id=? AND player_id=?
      LIMIT 1
    `).bind(id,p.id).first();

    if(old){
      return J({
        success:true,
        message:"قبلاً وارد جنگ شده‌ای",
        participant:old
      });
    }

    await env.DB.prepare(`
      INSERT INTO tw_war_participants
      (war_id,player_id,country_id,side,status,joined_at)
      VALUES (?,?,?,?,?,?)
    `).bind(
      id,
      p.id,
      countryId,
      side,
      "ACTIVE",
      new Date().toISOString()
    ).run();

    return J({
      success:true,
      message:"با موفقیت وارد جنگ شدی"
    });

  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
}

async function leaveWar(req,env,id){
  const p=await player(req,env);

  if(!p){
    return J({
      success:false,
      error:"احراز هویت انجام نشده است"
    },401);
  }

  try{
    await env.DB.prepare(`
      UPDATE tw_war_participants
      SET status='LEFT'
      WHERE war_id=? AND player_id=?
    `).bind(id,p.id).run();

    return J({
      success:true,
      message:"از جنگ خارج شدی"
    });
  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
}

async function battle(req,env,id){
  const p=await player(req,env);

  if(!p){
    return J({
      success:false,
      error:"احراز هویت انجام نشده است"
    },401);
  }

  const w=await getWar(env,id);

  if(!w){
    return J({
      success:false,
      error:"جنگ پیدا نشد"
    },404);
  }

  const attackerId=Number(
    w.attacker_country_id||w.attacker_id||0
  );

  const defenderId=Number(
    w.defender_country_id||w.defender_id||0
  );

  const myCountry=Number(p.country_id||0);

  if(myCountry!==attackerId&&myCountry!==defenderId){
    return J({
      success:false,
      error:"شما در این جنگ حضور ندارید"
    },403);
  }

  const attackerPower=100+Math.floor(Math.random()*101);
  const defenderPower=100+Math.floor(Math.random()*101);

  const winner=
    attackerPower>=defenderPower
      ?"ATTACKER"
      :"DEFENDER";

  const attacker=await country(env,attackerId);
  const defender=await country(env,defenderId);

  const attackerName=attacker?.name||"کشور مهاجم";
  const defenderName=defender?.name||"کشور مدافع";

  const winnerName=
    winner==="ATTACKER"
      ?attackerName
      :defenderName;

  const resultText=
    `${winnerName} در نبرد پیروز شد.`;

  let battleId=null;

  try{
    const cols=await columns(env,"tw_battles");
    const names=cols.map(x=>String(x.name));

    const data={
      war_id:id,
      winner:winner,
      attacker_power:attackerPower,
      defender_power:defenderPower,
      created_at:new Date().toISOString()
    };

    const insert=[];
    const params=[];

    for(const k of Object.keys(data)){
      if(names.includes(k)){
        insert.push(k);
        params.push(data[k]);
      }
    }

    if(insert.length){
      const r=await env.DB.prepare(`
        INSERT INTO tw_battles (${insert.join(",")})
        VALUES (${insert.map(()=>"?").join(",")})
      `).bind(...params).run();

      battleId=r.meta?.last_row_id||null;
    }
  }catch{}

  await news(
    env,
    "نتیجه نبرد",
    `${attackerName} و ${defenderName}: ${resultText}`,
    id
  );

  return J({
    success:true,
    message:resultText,
    battle:{
      id:battleId,
      war_id:id,
      winner,
      winner_country:winnerName,
      attacker:attackerName,
      defender:defenderName,
      attacker_power:attackerPower,
      defender_power:defenderPower
    }
  });
}

async function news(env,title,message,warId){
  const tables=["tw_news","news"];

  for(const table of tables){
    try{
      const cols=await columns(env,table);
      const names=cols.map(x=>String(x.name));

      const tc=col(cols,["title","headline"]);
      const mc=col(cols,["message","content","body"]);
      const cc=col(cols,["category","type"]);
      const wc=col(cols,["war_id","warId"]);
      const dc=col(cols,["created_at","createdAt"]);

      if(!tc||!mc)continue;

      const insert=[tc,mc];
      const params=[title,message];

      if(cc){
        insert.push(cc);
        params.push("WAR");
      }

      if(wc){
        insert.push(wc);
        params.push(warId);
      }

      if(dc){
        insert.push(dc);
        params.push(new Date().toISOString());
      }

      await env.DB.prepare(`
        INSERT INTO ${table} (${insert.join(",")})
        VALUES (${insert.map(()=>"?").join(",")})
      `).bind(...params).run();

      return;
    }catch{}
  }
}

export async function war(request,env){
  try{
    if(request.method==="OPTIONS"){
      return J({success:true});
    }

    const u=new URL(request.url);
    const p=u.pathname.replace(/\/+$/,"");

    if(request.method==="GET"&&p==="/api/wars"){
      return listWars(request,env);
    }

    if(request.method==="POST"&&p==="/api/wars/create"){
      return createWar(request,env);
    }

    if(request.method==="GET"&&p==="/api/wars/me"){
      const x=await player(request,env);

      if(!x){
        return J({
          success:false,
          error:"احراز هویت انجام نشده است"
        },401);
      }

      const id=Number(x.country_id||0);

      if(!id){
        return J({
          success:true,
          wars:[]
        });
      }

      try{
        const r=await env.DB.prepare(`
          SELECT * FROM tw_wars
          WHERE attacker_country_id=?
          OR defender_country_id=?
          ORDER BY id DESC
        `).bind(id,id).all();

        return J({
          success:true,
          wars:r.results||[]
        });
      }catch(e){
        return J({
          success:false,
          error:String(e?.message||e)
        },500);
      }
    }

    const m=p.match(/^\/api\/wars\/(\d+)(?:\/(join|leave|battle))?$/);

    if(!m){
      return J({
        success:false,
        error:"مسیر جنگ پیدا نشد"
      },404);
    }

    const id=Number(m[1]);
    const action=m[2];

    if(request.method==="GET"&&!action){
      return warDetails(request,env,id);
    }

    if(request.method==="POST"&&action==="join"){
      return joinWar(request,env,id);
    }

    if(request.method==="POST"&&action==="leave"){
      return leaveWar(request,env,id);
    }

    if(request.method==="POST"&&action==="battle"){
      return battle(request,env,id);
    }

    return J({
      success:false,
      error:"درخواست نامعتبر است"
    },400);

  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
}

export default war;
