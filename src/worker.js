import{un}from"./un.js";
import {economy} from "./economy.js";
import {admin,adminTelegramWebhook} from "./admin.js";
import {handleMessenger} from "./messenger.js";
import { alliance } from "./alliance.js";
import { war } from "./war.js";
import { diplomacy } from "./diplomacy.js";
import {equipment} from "./equipment.js";
import {news,newsFromEvent} from "./news.js";
import {nexus} from "./nexus.js";
import{crisis}from"./crisis.js";
import{warCore}from"./warcore.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const C=(r)=>r.headers.get("content-type")?.includes("application/json");
const B=async r=>C(r)?await r.json():{};
const token=()=>crypto.randomUUID();
const P=r=>{let a=r.headers.get("authorization")||r.headers.get("x-admin-token")||"";return a.replace(/^Bearer\s+/i,"").trim()};
const TG=async(env,method,body)=>{
 if(!env.TELEGRAM_BOT_TOKEN)return null;
 const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 try{return await r.json()}catch{return null}
};
const BOT_INFO=async env=>{
 try{
  const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
  return await r.json();
 }catch{return null}
};
const jsonFetch=async(url,opt={})=>{
 try{
  const r=await fetch(url,opt);
  return await r.json();
 }catch{return null}
};

async function SAVE_PLAYER_SESSION(env, tokenValue, player) {
  try {
    if (!env.DB || !tokenValue || !player) return false;

    const info = await env.DB
      .prepare("PRAGMA table_info(player_sessions)")
      .all();

    const cols = (info.results || [])
      .map(x => x.name)
      .filter(Boolean);

    if (!cols.length) return false;

    const data = {};

    if (cols.includes("token")) data.token = tokenValue;
    if (cols.includes("session_token")) data.session_token = tokenValue;
    if (cols.includes("access_token")) data.access_token = tokenValue;

    if (cols.includes("player_id")) {
      data.player_id = Number(player.id);
    }

    if (cols.includes("telegram_id")) {
      data.telegram_id = String(player.telegram_id || "");
    }

    if (cols.includes("created_at")) {
      data.created_at = new Date().toISOString();
    }

    if (cols.includes("last_login")) {
      data.last_login = new Date().toISOString();
    }

    const keys = Object.keys(data);

    if (!keys.length) return false;

    const placeholders = keys.map(() => "?").join(",");

    const values = keys.map(k => data[k]);

    await env.DB
      .prepare(
        `INSERT INTO player_sessions (${keys.join(",")})
         VALUES (${placeholders})`
      )
      .bind(...values)
      .run();

    return true;
  } catch (e) {
    console.log("SAVE_PLAYER_SESSION:", String(e));
    return false;
  }
}

async function AUTH_START(request,env){
 try{
  if(!env.AUTH_KV)return J({success:false,error:"AUTH_KV not configured"},500);
  const u=new URL(request.url);
  const challenge=crypto.randomUUID();
  const referral_code=u.searchParams.get("referral_code")||"";
  await env.AUTH_KV.put(`challenge:${challenge}`,JSON.stringify({
   created_at:Date.now(),
   referral_code
  }),{expirationTtl:600});
  let username="TitanWorldWarBot";
  const info=await BOT_INFO(env);
  if(info?.result?.username)username=info.result.username;
  return J({
   success:true,
   challenge,
   telegram_url:`https://t.me/${username}?start=${challenge}`,
   expires_in:600
  });
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function AUTH_STATUS(request,env){
 try{
  const u=new URL(request.url);
  const challenge=u.searchParams.get("challenge");
  if(!challenge)return J({success:false,error:"challenge_required"},400);
  const raw=await env.AUTH_KV.get(`challenge:${challenge}`);
  if(!raw)return J({success:true,authenticated:false,status:"expired"},404);
  const ch=JSON.parse(raw);
  if(!ch.telegram_id)return J({success:true,authenticated:false,status:"pending"});
  const telegramId=String(ch.telegram_id);
  const username=ch.username||"";
  let player=await env.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(telegramId).first();
  if(!player){
   const ins=await env.DB.prepare("INSERT INTO players(telegram_id,username,created_at,last_login) VALUES(?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").bind(telegramId,username).run();
   const id=ins.meta?.last_row_id;
   player=await env.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(id).first();
  }else{
   await env.DB.prepare("UPDATE players SET username=?,last_login=CURRENT_TIMESTAMP WHERE telegram_id=?").bind(username,telegramId).run();
  }
  const t=token();

const sessionData={
 player_id:player.id,
 telegram_id:telegramId,
 username,
 created_at:Date.now()
};

await env.AUTH_KV.put(
 `session:${t}`,
 JSON.stringify(sessionData),
 {expirationTtl:2592000}
);

await SAVE_PLAYER_SESSION(
 env,
 t,
 {
  id:player.id,
  telegram_id:telegramId
 }
);
  await env.AUTH_KV.delete(`challenge:${challenge}`);
  return J({
   success:true,
   authenticated:true,
   status:"complete",
   token:t,
   username,
   telegram_id:telegramId,
   player_id:player.id,
   player
  });
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function AUTH_VERIFY(request,env){
 try{
  const b=await B(request);
  const challenge=b.challenge;
  if(!challenge)return J({success:false,error:"challenge_required"},400);
  const raw=await env.AUTH_KV.get(`challenge:${challenge}`);
  if(!raw)return J({success:false,error:"challenge_expired"},404);
  const ch=JSON.parse(raw);
  if(!ch.telegram_id)return J({success:false,status:"pending",error:"telegram_verification_pending"},409);
  const fake=new Request(new URL(`/api/auth/status?challenge=${encodeURIComponent(challenge)}`,request.url));
  return AUTH_STATUS(fake,env);
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function TELEGRAM_WEBHOOK(request,env){
 try{
  const u=await B(request);
  const m=u?.message;
  if(!m)return J({success:true});
  const chatId=m.chat?.id;
  const telegramId=m.from?.id;
  const username=m.from?.username||m.from?.first_name||"";
  const text=(m.text||"").trim();
  if(!chatId||!telegramId)return J({success:true});
  if(text.startsWith("/start")){
   const arg=text.split(/\s+/)[1]||"";
   if(arg){
    const key=`challenge:${arg}`;
    const raw=await env.AUTH_KV.get(key);
    if(raw){
     const ch=JSON.parse(raw);
     ch.telegram_id=String(telegramId);
     ch.username=username;
     ch.verified_at=Date.now();
     await env.AUTH_KV.put(key,JSON.stringify(ch),{expirationTtl:600});
     await TG(env,"sendMessage",{chat_id:chatId,text:"✅ حساب تلگرام شما با موفقیت به بازی Titan World War متصل شد."});
     return J({success:true,status:"verified"});
    }
   }
   await TG(env,"sendMessage",{chat_id:chatId,text:"🎮 Titan World War\n\nبه ربات بازی خوش آمدید.\n\n/start برای شروع ورود\n/id دریافت شناسه\n/profile پروفایل\n/game وضعیت بازی\n/referral کد دعوت\n/news اخبار\n/missions ماموریت‌ها\n/help راهنما"});
   return J({success:true});
  }
  if(text==="/help"||text==="/commands"){
   await TG(env,"sendMessage",{chat_id:chatId,text:"🎮 دستورات Titan World War\n\n/start ورود و اتصال حساب\n/id شناسه تلگرام\n/profile پروفایل\n/game وضعیت بازی\n/referral کد دعوت\n/news اخبار\n/missions ماموریت‌ها"});
   return J({success:true});
  }
  if(text==="/id"){
   await TG(env,"sendMessage",{chat_id:chatId,text:`🆔 Telegram ID: ${telegramId}`});
   return J({success:true});
  }
  if(text==="/profile"){
   const p=await env.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(String(telegramId)).first();
   if(!p){
    await TG(env,"sendMessage",{chat_id:chatId,text:"❌ هنوز حساب بازی برای شما ساخته نشده است."});
   }else{
    await TG(env,"sendMessage",{chat_id:chatId,text:`👤 پروفایل\n\nID: ${p.id}\nنام کاربری: ${p.username||username}\nکشور: ${p.country_id||"انتخاب نشده"}`});
   }
   return J({success:true});
  }
  if(text==="/game"||text==="/status"){
   const p=await env.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(String(telegramId)).first();
   await TG(env,"sendMessage",{chat_id:chatId,text:p?`🎮 وضعیت بازی\n\nPlayer ID: ${p.id}\nCountry ID: ${p.country_id||"انتخاب نشده"}`:"❌ حساب بازی پیدا نشد."});
   return J({success:true});
  }
  
  if(text==="/referral"){
   const p=await env.DB.prepare("SELECT id FROM players WHERE telegram_id=? LIMIT 1").bind(String(telegramId)).first();
   if(!p){
    await TG(env,"sendMessage",{chat_id:chatId,text:"❌ ابتدا وارد بازی شوید."});
   }else{
    const code=`TITAN${String(p.id).padStart(6,"0")}`;
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS tw_referral_codes(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,player_id INTEGER NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)").run();
    await env.DB.prepare("INSERT OR IGNORE INTO tw_referral_codes(code,player_id) VALUES(?,?)").bind(code,p.id).run();
    await TG(env,"sendMessage",{chat_id:chatId,text:`🎁 کد دعوت شما:\n\n${code}`});
   }
   return J({success:true});
  }

  if(url.pathname==="/api/news"||url.pathname.startsWith("/api/news/")){
  return news(request,env);
  }
  
  if(text==="/news"){
   const r=await env.DB.prepare("SELECT id,title,content FROM tw_news WHERE active=1 ORDER BY id DESC LIMIT 5").all();
   const rows=r.results||[];
   const msg=rows.length?`📰 آخرین اخبار\n\n${rows.map((x,i)=>`${i+1}. ${x.title}\n${x.content||""}`).join("\n\n")}`:"📰 خبری موجود نیست.";
   await TG(env,"sendMessage",{chat_id:chatId,text:msg});
   return J({success:true});
  }
  if(text==="/missions"){
   try{
    const r=await env.DB.prepare("SELECT * FROM tw_missions ORDER BY id DESC LIMIT 10").all();
    const rows=r.results||[];
    await TG(env,"sendMessage",{chat_id:chatId,text:rows.length?`🎯 ماموریت‌ها\n\n${rows.map((x,i)=>`${i+1}. ${x.title||x.name||"Mission"}`).join("\n")}`:"🎯 ماموریتی وجود ندارد."});
   }catch{
    await TG(env,"sendMessage",{chat_id:chatId,text:"🎯 فعلاً ماموریتی موجود نیست."});
   }
   return J({success:true});
  }
  return J({success:true});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function COUNTRIES(request,env){
 try{
  const r=await env.DB.prepare("SELECT id,name,code,flag,treasury,population,created_at FROM countries ORDER BY id ASC").all();
  return J({success:true,countries:r.results||[]});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function PLAYER_ME(request,env){
 try{
  if(!env.DB){
   return J({
    success:false,
    error:"database_not_configured"
   },500);
  }

  const u=new URL(request.url);

  const queryTelegramId=
    u.searchParams.get("telegram_id");

  const authToken=
    P(request);

  let player=null;
  let authTelegramId=null;

  /*
  =========================================================
  1. AUTHENTICATION
  =========================================================
  */

  if(authToken&&env.AUTH_KV){

   try{

    const raw=
      await env.AUTH_KV.get(
        `session:${authToken}`
      );

    if(raw){

     const session=
       JSON.parse(raw);

     if(session?.player_id){

      player=
        await env.DB
          .prepare(
            "SELECT * FROM players WHERE id=? LIMIT 1"
          )
          .bind(
            Number(session.player_id)
          )
          .first();

      if(session.telegram_id){
       authTelegramId=
         String(session.telegram_id);
      }

     }

    }

   }catch(e){

    console.log(
      "PLAYER_ME_SESSION:",
      String(e)
    );

   }

  }

  /*
  =========================================================
  2. TELEGRAM FALLBACK
  =========================================================
  */

  if(!player&&queryTelegramId){

   player=
     await env.DB
       .prepare(
         "SELECT * FROM players WHERE telegram_id=? LIMIT 1"
       )
       .bind(
         String(queryTelegramId)
       )
       .first();

  }

  if(!player){

   return J({
    success:false,
    error:"player_not_found"
   },404);

  }

  /*
  =========================================================
  3. COUNTRY
  =========================================================
  */

  let country=null;

  if(player.country_id){

   try{

    country=
      await env.DB
        .prepare(`
          SELECT
            id,
            name,
            code,
            flag,
            treasury,
            population,
            created_at
          FROM countries
          WHERE id=?
          LIMIT 1
        `)
        .bind(
          Number(player.country_id)
        )
        .first();

   }catch(e){

    console.log(
      "PLAYER_ME_COUNTRY:",
      String(e)
    );

   }

  }

  /*
  =========================================================
  4. REAL COUNTRY DATA
  =========================================================
  */

  let realCountry=null;

  if(player.country_id){

   try{

    realCountry=
      await env.DB
        .prepare(`
          SELECT
            id,
            country_id,
            iso2,
            iso3,
            name_fa,
            name_en,
            capital_name_fa,
            capital_name_en,
            population,
            population_year,
            area_km2,
            gdp_usd,
            gdp_year,
            electricity_consumption_gwh,
            electricity_consumption_year,
            electricity_generation_gwh,
            electricity_generation_year,
            electricity_access_percent,
            data_source,
            updated_at
          FROM tw_real_countries
          WHERE country_id=?
          LIMIT 1
        `)
        .bind(
          Number(player.country_id)
        )
        .first();

   }catch(e){

    /*
    جدول اطلاعات واقعی کشور ممکن است هنوز
    برای بعضی حساب‌ها/کشورها وجود نداشته باشد.
    در این حالت پروفایل نباید خراب شود.
    */

    realCountry=null;

   }

  }

  /*
  =========================================================
  5. WALLET
  =========================================================
  */

  let wallet=null;

  try{

   wallet=
     await env.DB
       .prepare(`
         SELECT *
         FROM player_wallets
         WHERE player_id=?
         LIMIT 1
       `)
       .bind(
         Number(player.id)
       )
       .first();

  }catch(e){

   wallet=null;

  }

  /*
  =========================================================
  6. REFERRAL CODE
  =========================================================
  */

  let referralCode=null;

  try{

   await env.DB
     .prepare(`
       CREATE TABLE IF NOT EXISTS tw_referral_codes(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         code TEXT NOT NULL UNIQUE,
         player_id INTEGER NOT NULL,
         created_at DATETIME DEFAULT CURRENT_TIMESTAMP
       )
     `)
     .run();

   const existing=
     await env.DB
       .prepare(`
         SELECT
           id,
           code,
           player_id,
           created_at
         FROM tw_referral_codes
         WHERE player_id=?
         LIMIT 1
       `)
       .bind(
         Number(player.id)
       )
       .first();

   if(existing){

    referralCode=existing;

   }else{

    const code=
      `TITAN${String(player.id).padStart(6,"0")}`;

    await env.DB
      .prepare(`
        INSERT OR IGNORE INTO tw_referral_codes(
          code,
          player_id
        )
        VALUES(?,?)
      `)
      .bind(
        code,
        Number(player.id)
      )
      .run();

    referralCode=
      await env.DB
        .prepare(`
          SELECT
            id,
            code,
            player_id,
            created_at
          FROM tw_referral_codes
          WHERE player_id=?
          LIMIT 1
        `)
        .bind(
          Number(player.id)
        )
        .first();

   }

  }catch(e){

   console.log(
    "PLAYER_ME_REFERRAL_CODE:",
    String(e)
   );

  }

  /*
  =========================================================
  7. REFERRAL COUNT
  =========================================================
  */

  let referralCount=0;

  try{

   const r=
     await env.DB
       .prepare(`
         SELECT COUNT(*) AS count
         FROM tw_referrals
         WHERE referrer_player_id=?
       `)
       .bind(
         Number(player.id)
       )
       .first();

   referralCount=
     Number(r?.count||0);

  }catch(e){

   /*
   جدول referrals ممکن است هنوز خالی یا
   در نسخه قدیمی Worker وجود داشته باشد.
   */

   referralCount=0;

  }

  /*
  =========================================================
  8. INVENTORY COUNT
  =========================================================
  */

  let inventoryItems=0;

  try{

   const r=
     await env.DB
       .prepare(`
         SELECT
           COALESCE(SUM(amount),0) AS total
         FROM tw_inventory
         WHERE player_id=?
       `)
       .bind(
         Number(player.id)
       )
       .first();

   inventoryItems=
     Number(r?.total||0);

  }catch(e){

   inventoryItems=0;

  }

  /*
  =========================================================
  9. ARMY
  =========================================================
  */

  let army=null;

  try{

   army=
     await env.DB
       .prepare(`
         SELECT *
         FROM tw_army
         WHERE player_id=?
         LIMIT 1
       `)
       .bind(
         Number(player.id)
       )
       .first();

  }catch(e){

   army=null;

  }

  /*
  =========================================================
  10. PROFILE RESPONSE
  =========================================================
  */

  const money=
    Number(
      wallet?.money ??
      wallet?.balance ??
      wallet?.amount ??
      0
    );

  const username=
    String(
      player.username||
      "فرمانده"
    );

  const responsePlayer={
    ...player,

    /*
    Basic
    */

    player_id:
      Number(player.id),

    username,

    telegram_id:
      String(player.telegram_id||""),

    /*
    Country
    */

    country_id:
      player.country_id
        ? Number(player.country_id)
        : null,

    country_name:
      country?.name||
      realCountry?.name_fa||
      null,

    country_code:
      country?.code||
      realCountry?.iso2||
      null,

    country_flag:
      country?.flag||
      null,

    /*
    Economy
    */

    money,

    delta:
      money,

    /*
    Referral
    */

    referral_code:
      referralCode?.code||
      null,

    referral_count:
      referralCount,

    /*
    Inventory / Army
    */

    inventory_items:
      inventoryItems,

    army:

      army||null

  };

  /*
  =========================================================
  11. FINAL RESPONSE
  =========================================================
  */

  return J({

    success:true,

    player:responsePlayer,

    country:country||null,

    real_country:realCountry||null,

    wallet:wallet||{
      player_id:Number(player.id),
      money:money
    },

    referrals:{
      code:
        referralCode?.code||
        null,

      count:
        referralCount
    },

    stats:{
      inventory_items:
        inventoryItems,

      referral_count:
        referralCount
    },

    authenticated:
      !!player,

    session:{
      authenticated:
        !!authToken,

      telegram_id:
        authTelegramId||
        String(player.telegram_id||"")
    }

  });

 }catch(e){

  console.log(
    "PLAYER_ME:",
    String(e)
  );

  return J({
    success:false,
    error:"player_me_failed",
    message:String(e)
  },500);

 }
                 }
  

async function SELECT_COUNTRY(request,env){
 try{
  const b=await B(request);
  const countryId=Number(b.country_id);
  if(!countryId)return J({success:false,error:"country_id_required"},400);
  let p=null;
  if(b.telegram_id)p=await env.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(String(b.telegram_id)).first();
  const t=P(request);
  if(!p&&t){
   const s=await env.AUTH_KV.get(`session:${t}`);
   if(s)p=await env.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(JSON.parse(s).player_id).first();
  }
  if(!p)return J({success:false,error:"unauthorized"},401);
  const country=await env.DB.prepare("SELECT id,name,code,flag,treasury,population,created_at FROM countries WHERE id=? LIMIT 1").bind(countryId).first();
  if(!country)return J({success:false,error:"country_not_found"},404);
  await env.DB.prepare("UPDATE players SET country_id=? WHERE id=?").bind(countryId,p.id).run();
  const player=await env.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(p.id).first();
  return J({success:true,player,country});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function GAME_STATE(request,env){
 try{
  const u=new URL(request.url);
  const tg=u.searchParams.get("telegram_id");
  let p=null;
  if(tg)p=await env.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(String(tg)).first();
  if(!p){
   const t=P(request);
   if(t){
    const s=await env.AUTH_KV.get(`session:${t}`);
    if(s)p=await env.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(JSON.parse(s).player_id).first();
   }
  }
  if(!p)return J({success:false,error:"unauthorized"},401);
  let wallet=null,army=[],inventory=[];
  try{wallet=await env.DB.prepare("SELECT * FROM player_wallets WHERE player_id=? LIMIT 1").bind(p.id).first()}catch{}
  try{army=(await env.DB.prepare("SELECT * FROM tw_army WHERE player_id=?").bind(p.id).all()).results||[]}catch{}
  try{inventory=(await env.DB.prepare("SELECT * FROM tw_inventory WHERE player_id=?").bind(p.id).all()).results||[]}catch{}
  return J({success:true,player:p,wallet,army,inventory});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function NEWS(request,env){
 try{
  const r=await env.DB.prepare("SELECT id,title,content,image_url,active,created_at FROM tw_news WHERE active=1 ORDER BY id DESC").all();
  return J({success:true,news:r.results||[]});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function MISSIONS(request,env){
 try{
  const r=await env.DB.prepare("SELECT * FROM tw_missions ORDER BY id DESC").all();
  return J({success:true,missions:r.results||[]});
 }catch(e){
  return J({success:true,missions:[]});
 }
}

async function INIT(request,env){
 try{
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS tw_referral_codes(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,player_id INTEGER NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS tw_referrals(id INTEGER PRIMARY KEY AUTOINCREMENT,referrer_player_id INTEGER NOT NULL,referred_player_id INTEGER NOT NULL UNIQUE,referral_code TEXT NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS tw_news(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,content TEXT DEFAULT '',image_url TEXT DEFAULT '',active INTEGER DEFAULT 1,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)").run();
  return J({success:true,status:"initialized"});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function SIMPLE_GAME_ROUTE(request,env,p){
 try{
  const r=await economy(request,env);
  return r;
 }catch(e){return J({success:false,error:String(e)},500)}
}

const worker={
 async fetch(request,env){
  try{
   const u=new URL(request.url);
   const p=u.pathname;
   const method=request.method.toUpperCase();

   if(method==="GET"&&p==="/")return J({success:true,game:"Titan World War",service:"Titan Online",status:"online",database:!!env.DB});
   if(method==="GET"&&p==="/api/health")return J({success:true,game:"Titan World War",service:"Titan Online",status:"online",database:!!env.DB});
   if(method==="GET"&&p==="/api/test-bindings")return J({success:true,bindings:{DB:!!env.DB,AUTH_KV:!!env.AUTH_KV,TELEGRAM_BOT_TOKEN:!!env.TELEGRAM_BOT_TOKEN}});

   if(p==="/api/init"&&method==="POST")return INIT(request,env);

   if(p==="/api/auth/start"&&(method==="GET"||method==="POST"))return AUTH_START(request,env);
   if(p==="/api/auth/status"&&method==="GET")return AUTH_STATUS(request,env);
   if(p==="/api/auth/verify"&&method==="POST")return AUTH_VERIFY(request,env);

   if(method==="POST"&&p==="/api/telegram/webhook"){
const cloned=request.clone();
try{await TELEGRAM_WEBHOOK(request,env);}catch(e){}
try{await adminTelegramWebhook(cloned,env);}catch(e){}
return J({ok:true},200);
   }

   if(p.startsWith("/api/admin/")||p==="/api/admin"){
try{
return await admin(request,env);
}catch(e){
return J({success:false,error:String(e)},500);
}
   }
   if(p.startsWith("/api/economy"))return economy(request,env);

   if(p==="/api/game/army")return economy(request,env);
   if(p==="/api/game/buildings"||p==="/api/game/equipment"||p==="/api/game/technology"||p==="/api/game/medical")return economy(request,env);

   if(p.startsWith("/api/messenger/")||p.startsWith("/api/chat/")||p.startsWith("/api/public-chat/")||p.startsWith("/api/private-chat/"))return handleMessenger(request,env);

   if(p==="/api/un"||p.startsWith("/api/un/"))return await un(request,env);

   if(p==="/api/countries"&&method==="GET")return COUNTRIES(request,env);
   if(p==="/api/player/me"&&method==="GET")return PLAYER_ME(request,env);
   if(p==="/api/player/select-country"&&method==="POST")return SELECT_COUNTRY(request,env);
   if(p==="/api/game/state"&&method==="GET")return GAME_STATE(request,env);
  if(p==="/api/news/test-ai"&&(method==="GET"||method==="POST")){
  try{
    const result=await newsFromEvent(env,{
      event_type:"WAR_STARTED",
      country_id:1,
      player_id:1,
      importance:5,
      message:"یک درگیری جدید در جهان DELTA WORLD WAR آغاز شده است."
    });

    return J({
      success:true,
      test:true,
      result
    });
  }catch(e){
    return J({
      success:false,
      error:String(e?.message||e)
    },500);
  }
  }
   if(p==="/api/news"&&method==="GET")return NEWS(request,env);
   if(p==="/api/missions"&&method==="GET")return MISSIONS(request,env);
   /*
=========================================================
ALLIANCE SYSTEM
=========================================================
*/

if (p.startsWith("/api/alliances")) {
  try {
    return await alliance(request, env);
  } catch (e) {
    return J({
      success: false,
      error: String(e)
    }, 500);
  }
}
   if (p.startsWith("/api/diplomacy")) {
  try {
    return await diplomacy(request, env);
  } catch (e) {
    return J({
      success: false,
      error: String(e)
    }, 500);
  }
   }
   
   if (p.startsWith("/api/wars")) {
  try {
    return await war(request, env);
  } catch (e) {
    return J({
      success: false,
      error: String(e)
    }, 500);
  }
   }

   if (p.startsWith("/api/equipment")) {
  try {
    return await equipment(request, env);
  } catch (e) {
    return J({
      success: false,
      error: String(e)
    }, 500);
  }
   }

   if(p.startsWith("/api/nexus"))return await nexus(request,env);
   if(p.startsWith("/api/crisis"))return await crisis(request,env);
   if(p.startsWith("/api/war-core"))return await warCore(request,env);

   return J({success:false,error:"Route not found",path:p},404);
  }catch(e){
   return J({success:false,error:"Internal Server Error",message:String(e)},500);
  }
 }
};

export default worker;
