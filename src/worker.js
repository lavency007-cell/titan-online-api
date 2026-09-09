import { economy } from "./economy.js";
import { admin, adminTelegramWebhook } from "./admin.js";
import { handleMessenger } from "./messenger.js";

const API="https://titanww-api.lavency007.workers.dev";

const HEADERS={
"Content-Type":"application/json; charset=utf-8",
"Access-Control-Allow-Origin":"*",
"Access-Control-Allow-Headers":"Content-Type, Authorization, X-Admin-Token, X-Telegram-Id",
"Access-Control-Allow-Methods":"GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

function J(data,status=200){
return new Response(JSON.stringify(data),{status,headers:HEADERS});
}

function C(v){
return String(v??"").trim();
}

async function B(request){
try{return await request.json();}catch{return {};}
}

function token(request){
const a=request.headers.get("Authorization")||"";
if(a.startsWith("Bearer "))return a.slice(7).trim();
return a.trim()||request.headers.get("X-Admin-Token")||"";
}

async function P(db,telegramId){
return await db.prepare(`
SELECT id,username,telegram_id,country_id,created_at,last_login
FROM players
WHERE telegram_id=?
LIMIT 1
`).bind(String(telegramId)).first();
}

async function TG(env,method,payload){
if(!env.TELEGRAM_BOT_TOKEN)return {ok:false,error:"TELEGRAM_BOT_TOKEN not configured"};
try{
const r=await fetch(
`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
{
method:"POST",
headers:{"Content-Type":"application/json"},
body:JSON.stringify(payload)
});
return await r.json();
}catch(e){
return {ok:false,error:String(e)};
}
}

async function BOT_INFO(env){
if(!env.TELEGRAM_BOT_TOKEN)return null;
try{
const r=await TG(env,"getMe",{});
return r?.result||null;
}catch{return null;}
}

async function AUTH_START(request,env){
if(!env.AUTH_KV)return J({success:false,error:"AUTH_KV is not configured"},500);

const challenge=crypto.randomUUID();

await env.AUTH_KV.put(
`challenge:${challenge}`,
JSON.stringify({
created_at:Date.now()
}),
{expirationTtl:600}
);

const bot=await BOT_INFO(env);

let telegram_url=null;

if(bot?.username){
telegram_url=`https://t.me/${bot.username}?start=${challenge}`;
}

return J({
success:true,
challenge,
telegram_url,
expires_in:600
});
}

async function AUTH_STATUS(request,env){
if(!env.AUTH_KV)return J({success:false,error:"AUTH_KV is not configured"},500);

const url=new URL(request.url);
const challenge=C(url.searchParams.get("challenge"));

if(!challenge){
return J({
success:true,
authenticated:false,
status:"pending"
});
}

const raw=await env.AUTH_KV.get(`challenge:${challenge}`,"json");

if(!raw){
return J({
success:true,
authenticated:false,
status:"expired"
});
}

if(!raw.telegram_id){
return J({
success:true,
authenticated:false,
status:"pending"
});
}

const telegramId=C(raw.telegram_id);

if(!env.DB){
return J({success:false,error:"D1 binding DB is not configured"},500);
}

let player=await P(env.DB,telegramId);

if(!player){
const username=C(raw.username||"");

await env.DB.prepare(`
INSERT INTO players
(telegram_id,username,last_login)
VALUES(?,?,CURRENT_TIMESTAMP)
`).bind(
telegramId,
username
).run();

player=await P(env.DB,telegramId);
}else{
await env.DB.prepare(`
UPDATE players
SET last_login=CURRENT_TIMESTAMP
WHERE id=?
`).bind(player.id).run();

player=await P(env.DB,telegramId);
}

if(!player){
return J({success:false,error:"Player creation failed"},500);
}

const session=crypto.randomUUID();

await env.AUTH_KV.put(
`session:${session}`,
JSON.stringify({
telegram_id:telegramId,
player_id:player.id,
created_at:Date.now()
}),
{expirationTtl:2592000}
);

await env.AUTH_KV.delete(`challenge:${challenge}`);

return J({
success:true,
authenticated:true,
status:"complete",
token:session,
username:player.username||"",
telegram_id:telegramId,
player_id:player.id,
player
});
}

async function AUTH_VERIFY(request,env){
const body=await B(request);
const challenge=C(body.challenge);

if(!challenge)return J({success:false,error:"challenge is required"},400);

if(!env.AUTH_KV)return J({success:false,error:"AUTH_KV is not configured"},500);

const data=await env.AUTH_KV.get(`challenge:${challenge}`,"json");

if(!data)return J({success:false,error:"challenge is invalid or expired"},401);

const telegramId=C(data.telegram_id);

if(!telegramId){
return J({
success:false,
error:"Telegram verification is still pending"
},409);
}

return await AUTH_STATUS(
new Request(
`${API}/api/auth/status?challenge=${encodeURIComponent(challenge)}`
),
env
);
}

async function TELEGRAM_WEBHOOK(request,env){
if(request.method!=="POST"){
return J({
success:true,
message:"Telegram webhook online"
});
}

const update=await B(request);
const message=update?.message;

if(!message){
return J({success:true});
}

const telegramId=C(message?.from?.id);

if(!telegramId){
return J({success:true});
}

const chatId=message?.chat?.id;
const text=C(message?.text);

const parts=text.split(/\s+/);
const command=C(parts[0]).toLowerCase();
const argument=C(parts.slice(1).join(" "));

if(command==="/start"){
if(argument){
const key=`challenge:${argument}`;
const challenge=await env.AUTH_KV?.get(key,"json");

if(challenge){
challenge.telegram_id=telegramId;
challenge.username=C(
message?.from?.username ||
`${message?.from?.first_name||""} ${message?.from?.last_name||""}`
);

await env.AUTH_KV.put(
key,
JSON.stringify(challenge),
{expirationTtl:600}
);

await TG(env,"sendMessage",{
chat_id:chatId,
text:
"✅ حساب تلگرام شما تأیید شد.\n\n" +
"به برنامه Titan World War برگردید."
});
}else{
await TG(env,"sendMessage",{
chat_id:chatId,
text:
"⚠️ لینک ورود منقضی شده است.\n\n" +
"دوباره از داخل بازی وارد شوید."
});
}
}else{
await TG(env,"sendMessage",{
chat_id:chatId,
text:
"🎮 به Titan World War خوش آمدید!\n\n"+
"برای ورود به بازی، از داخل برنامه درخواست ورود بدهید.\n\n"+
"دستورات:\n"+
"/help\n"+
"/id\n"+
"/profile\n"+
"/game\n"+
"/referral\n"+
"/news\n"+
"/missions"
});
}
return J({success:true});
}

if(command==="/help"||command==="/commands"){
await TG(env,"sendMessage",{
chat_id:chatId,
text:
"🎮 Titan World War\n\n"+
"/start - ورود به بازی\n"+
"/id - نمایش Telegram ID\n"+
"/profile - پروفایل\n"+
"/game - وضعیت بازی\n"+
"/referral - کد دعوت\n"+
"/news - اخبار\n"+
"/missions - مأموریت‌ها\n"+
"/help - راهنما"
});
return J({success:true});
}

if(command==="/id"){
await TG(env,"sendMessage",{
chat_id:chatId,
text:`🆔 Telegram ID:\n${telegramId}`
});
return J({success:true});
}

if(command==="/profile"){
const player=env.DB?await P(env.DB,telegramId):null;

if(!player){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"❌ هنوز حساب بازی شما ساخته نشده است."
});
}else{
await TG(env,"sendMessage",{
chat_id:chatId,
text:
"👤 پروفایل Titan World War\n\n"+
`نام: ${player.username||"بدون نام"}\n`+
`Player ID: ${player.id}\n`+
`Telegram ID: ${player.telegram_id}\n`+
`کشور: ${player.country_id||"انتخاب نشده"}`
});
}
return J({success:true});
}

if(command==="/game"||command==="/status"){
const player=env.DB?await P(env.DB,telegramId):null;

await TG(env,"sendMessage",{
chat_id:chatId,
text:player
?"🎮 وضعیت بازی\n\n✅ حساب فعال است\n"+
`👤 Player ID: ${player.id}\n`+
`🌍 Country ID: ${player.country_id||"انتخاب نشده"}`
:"❌ حساب بازی پیدا نشد."
});

return J({success:true});
}

if(command==="/referral"){
const player=env.DB?await P(env.DB,telegramId):null;

if(!player){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"❌ ابتدا وارد بازی شوید."
});
return J({success:true});
}

const code=`TITAN${String(player.id).padStart(6,"0")}`;

await env.DB.prepare(`
CREATE TABLE IF NOT EXISTS tw_referral_codes(
id INTEGER PRIMARY KEY AUTOINCREMENT,
code TEXT NOT NULL UNIQUE,
player_id INTEGER NOT NULL,
created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`).run();

await env.DB.prepare(`
INSERT OR IGNORE INTO tw_referral_codes
(code,player_id)
VALUES(?,?)
`).bind(code,player.id).run();

await TG(env,"sendMessage",{
chat_id:chatId,
text:
"🎁 کد دعوت شما:\n\n"+
`${code}\n\n`+
"این کد را برای دوستانتان ارسال کنید."
});

return J({success:true});
}

if(command==="/news"){
if(!env.DB){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"❌ دیتابیس در دسترس نیست."
});
return J({success:true});
}

const result=await env.DB.prepare(`
SELECT id,title,content
FROM tw_news
WHERE active=1
ORDER BY id DESC
LIMIT 5
`).all();

const news=result.results||[];

if(!news.length){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"📰 در حال حاضر خبری وجود ندارد."
});
}else{
let out="📰 آخرین اخبار Titan World War\n\n";

for(const n of news){
out+=`🔹 ${n.title}\n${n.content||""}\n\n`;
}

await TG(env,"sendMessage",{
chat_id:chatId,
text:out.slice(0,4000)
});
}

return J({success:true});
}

if(command==="/missions"){
if(!env.DB){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"❌ دیتابیس در دسترس نیست."
});
return J({success:true});
}

try{
const result=await env.DB.prepare(`
SELECT *
FROM tw_missions
ORDER BY id DESC
LIMIT 5
`).all();

const missions=result.results||[];

if(!missions.length){
await TG(env,"sendMessage",{
chat_id:chatId,
text:"🎯 مأموریتی ثبت نشده است."
});
}else{
let out="🎯 مأموریت‌ها\n\n";

for(const m of missions){
out+=`🔹 ${m.title||m.name||"Mission"}\n`;
if(m.description)out+=`${m.description}\n`;
out+="\n";
}

await TG(env,"sendMessage",{
chat_id:chatId,
text:out.slice(0,4000)
});
}
}catch{
await TG(env,"sendMessage",{
chat_id:chatId,
text:"🎯 سیستم مأموریت در حال آماده‌سازی است."
});
}

return J({success:true});
}

return J({success:true});
}

async function COUNTRIES(env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

try{
const result=await env.DB.prepare(`
SELECT
id,
name,
code,
flag,
treasury,
population,
created_at
FROM countries
ORDER BY id
`).all();

return J({
success:true,
countries:result.results||[]
});
}catch(e){
return J({
success:false,
error:"Failed to load countries",
details:String(e)
},500);
}
}

async function PLAYER_ME(request,env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

const url=new URL(request.url);

let telegramId=C(url.searchParams.get("telegram_id"));

const auth=token(request);

if(!telegramId&&auth&&env.AUTH_KV){
const session=await env.AUTH_KV.get(`session:${auth}`,"json");
if(session)telegramId=C(session.telegram_id);
}

if(!telegramId){
return J({
success:false,
error:"Authentication required"
},401);
}

const player=await P(env.DB,telegramId);

if(!player){
return J({
success:false,
error:"Player not found"
},404);
}

return J({
success:true,
player
});
}

async function SELECT_COUNTRY(request,env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

const body=await B(request);

let telegramId=C(body.telegram_id);

const auth=token(request);

if(!telegramId&&auth&&env.AUTH_KV){
const session=await env.AUTH_KV.get(`session:${auth}`,"json");
if(session)telegramId=C(session.telegram_id);
}

const countryId=Number(body.country_id);

if(!telegramId)return J({success:false,error:"Authentication required"},401);

if(!Number.isInteger(countryId)||countryId<=0){
return J({success:false,error:"Invalid country_id"},400);
}

const player=await P(env.DB,telegramId);

if(!player){
return J({success:false,error:"Player not found"},404);
}

const country=await env.DB.prepare(`
SELECT id,name,code,flag,treasury,population
FROM countries
WHERE id=?
LIMIT 1
`).bind(countryId).first();

if(!country){
return J({success:false,error:"Country not found"},404);
}

if(player.country_id){
return J({
success:false,
error:"Country already selected",
country_id:player.country_id
},409);
}

await env.DB.prepare(`
UPDATE players
SET country_id=?
WHERE id=?
`).bind(
countryId,
player.id
).run();

const updated=await P(env.DB,telegramId);

return J({
success:true,
message:"Country selected successfully",
player:updated,
country
});
}

async function GAME_STATE(request,env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

const url=new URL(request.url);
let telegramId=C(url.searchParams.get("telegram_id"));

const auth=token(request);

if(!telegramId&&auth&&env.AUTH_KV){
const session=await env.AUTH_KV.get(`session:${auth}`,"json");
if(session)telegramId=C(session.telegram_id);
}

if(!telegramId)return J({success:false,error:"Authentication required"},401);

const player=await P(env.DB,telegramId);

if(!player)return J({success:false,error:"Player not found"},404);

let country=null;
let wallet=null;
let army=null;

if(player.country_id){
country=await env.DB.prepare(`
SELECT id,name,code,flag,treasury,population
FROM countries
WHERE id=?
LIMIT 1
`).bind(player.country_id).first();
}

try{
wallet=await env.DB.prepare(`
SELECT *
FROM player_wallets
WHERE player_id=?
LIMIT 1
`).bind(player.id).first();
}catch{}

try{
army=await env.DB.prepare(`
SELECT *
FROM tw_army
WHERE player_id=?
LIMIT 1
`).bind(player.id).first();
}catch{}

return J({
success:true,
player,
country,
wallet,
army
});
}

async function NEWS(env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

const result=await env.DB.prepare(`
SELECT id,title,content,image_url,active,created_at
FROM tw_news
WHERE active=1
ORDER BY id DESC
LIMIT 50
`).all();

return J({
success:true,
news:result.results||[]
});
}

async function MISSIONS(env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

try{
const result=await env.DB.prepare(`
SELECT *
FROM tw_missions
ORDER BY id DESC
LIMIT 100
`).all();

return J({
success:true,
missions:result.results||[]
});
}catch{
return J({
success:true,
missions:[]
});
}

async function INIT(env){
if(!env.DB)return J({success:false,error:"D1 binding DB is not configured"},500);

try{
await env.DB.prepare(`
CREATE TABLE IF NOT EXISTS tw_referral_codes(
id INTEGER PRIMARY KEY AUTOINCREMENT,
code TEXT NOT NULL UNIQUE,
player_id INTEGER NOT NULL,
created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`).run();

await env.DB.prepare(`
CREATE TABLE IF NOT EXISTS tw_referrals(
id INTEGER PRIMARY KEY AUTOINCREMENT,
referrer_player_id INTEGER NOT NULL,
referred_player_id INTEGER NOT NULL UNIQUE,
referral_code TEXT NOT NULL,
created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`).run();

return J({
success:true,
message:"Titan World War initialized"
});
}catch(e){
return J({
success:false,
error:String(e)
},500);
}
}

async function SIMPLE_GAME_ROUTE(request,env){
return economy(request,env);
}

const worker={
async fetch(request,env){
try{
const url=new URL(request.url);
const method=request.method;
const p=url.pathname;

if(method==="OPTIONS"){
return new Response(null,{
status:204,
headers:HEADERS
});
}

if(method==="GET"&&p==="/"){
return J({
success:true,
game:"Titan World War",
service:"Titan Online",
status:"online",
database:!!env.DB,
auth:!!env.AUTH_KV,
telegram:!!env.TELEGRAM_BOT_TOKEN
});
}

if(method==="GET"&&p==="/api/health"){
return J({
success:true,
game:"Titan World War",
service:"Titan Online",
status:"online",
database:!!env.DB,
auth:!!env.AUTH_KV,
telegram:!!env.TELEGRAM_BOT_TOKEN
});
}

if(method==="GET"&&p==="/api/test-bindings"){
return J({
success:true,
bindings:{
DB:!!env.DB,
AUTH_KV:!!env.AUTH_KV,
TELEGRAM_BOT_TOKEN:!!env.TELEGRAM_BOT_TOKEN
}
});
}

if(method==="POST"&&p==="/api/init"){
return INIT(env);
}

if((method==="GET"||method==="POST")&&p==="/api/auth/start"){
return AUTH_START(request,env);
}

if(method==="GET"&&p==="/api/auth/status"){
return AUTH_STATUS(request,env);
}

if(method==="POST"&&p==="/api/auth/verify"){
return AUTH_VERIFY(request,env);
}

if(method==="POST"&&p==="/api/telegram/webhook"){
const cloned=request.clone();
let result;

try{
result=await TELEGRAM_WEBHOOK(request,env);
}catch(e){
result=J({
success:false,
error:String(e)
},500);
}

try{
await adminTelegramWebhook(cloned,env);
}catch{}

return result;
}

if(p.startsWith("/api/admin")){
return admin(request,env);
}

if(p.startsWith("/api/economy")){
return economy(request,env);
}

if(p==="/api/game/army"){
return economy(request,env);
}

if(
p.startsWith("/api/messenger")||
p.startsWith("/api/chat")||
p.startsWith("/api/public-chat")||
p.startsWith("/api/private-chat")
){
return handleMessenger(request,env);
}

if(method==="GET"&&p==="/api/countries"){
return COUNTRIES(env);
}

if(p==="/api/player/me"){
return PLAYER_ME(request,env);
}

if(method==="POST"&&p==="/api/player/select-country"){
return SELECT_COUNTRY(request,env);
}

if(method==="GET"&&p==="/api/game/state"){
return GAME_STATE(request,env);
}

if(
p==="/api/game/buildings"||
p==="/api/game/equipment"||
p==="/api/game/technology"||
p==="/api/game/medical"
){
return SIMPLE_GAME_ROUTE(request,env);
}

if(method==="GET"&&p==="/api/news"){
return NEWS(env);
}

if(method==="GET"&&p==="/api/missions"){
return MISSIONS(env);
}

return J({
success:false,
error:"Route not found",
path:p
},404);

}catch(e){
return J({
success:false,
error:"Internal Server Error",
message:String(e)
},500);
}
}
};

export default worker;
async fetch(request,env){
try{
const url=new URL(request.url);
const method=request.method;
const p=url.pathname;

if(method==="OPTIONS"){
return new Response(null,{
status:204,
headers:HEADERS
});
}

if(method==="GET"&&p==="/"){
return J({
success:true,
game:"Titan World War",
service:"Titan Online",
status:"online",
database:!!env.DB,
auth:!!env.AUTH_KV,
telegram:!!env.TELEGRAM_BOT_TOKEN
});
}

if(method==="GET"&&p==="/api/health"){
return J({
success:true,
game:"Titan World War",
service:"Titan Online",
status:"online",
database:!!env.DB,
auth:!!env.AUTH_KV,
telegram:!!env.TELEGRAM_BOT_TOKEN
});
}

if(method==="GET"&&p==="/api/test-bindings"){
return J({
success:true,
bindings:{
DB:!!env.DB,
AUTH_KV:!!env.AUTH_KV,
TELEGRAM_BOT_TOKEN:!!env.TELEGRAM_BOT_TOKEN
}
});
}

if(method==="POST"&&p==="/api/init"){
return await INIT(env);
}

if((method==="GET"||method==="POST")&&p==="/api/auth/start"){
return await AUTH_START(request,env);
}

if(method==="GET"&&p==="/api/auth/status"){
return await AUTH_STATUS(request,env);
}

if(method==="POST"&&p==="/api/auth/verify"){
return await AUTH_VERIFY(request,env);
}

if(method==="POST"&&p==="/api/telegram/webhook"){
const cloned=request.clone();

let result;

try{
result=await TELEGRAM_WEBHOOK(request,env);
}catch(e){
result=J({
success:false,
error:String(e)
},500);
}

try{
await adminTelegramWebhook(cloned,env);
}catch{}

return result;
}

if(p.startsWith("/api/admin")){
return await admin(request,env);
}

if(p.startsWith("/api/economy")){
return await economy(request,env);
}

if(p==="/api/game/army"){
return await economy(request,env);
}

if(
p.startsWith("/api/messenger")||
p.startsWith("/api/chat")||
p.startsWith("/api/public-chat")||
p.startsWith("/api/private-chat")
){
return await handleMessenger(request,env);
}

if(method==="GET"&&p==="/api/countries"){
return await COUNTRIES(env);
}

if(p==="/api/player/me"){
return await PLAYER_ME(request,env);
}

if(method==="POST"&&p==="/api/player/select-country"){
return await SELECT_COUNTRY(request,env);
}

if(method==="GET"&&p==="/api/game/state"){
return await GAME_STATE(request,env);
}

if(
p==="/api/game/buildings"||
p==="/api/game/equipment"||
p==="/api/game/technology"||
p==="/api/game/medical"
){
return await SIMPLE_GAME_ROUTE(request,env);
}

if(method==="GET"&&p==="/api/news"){
return await NEWS(env);
}

if(method==="GET"&&p==="/api/missions"){
return await MISSIONS(env);
}

return J({
success:false,
error:"Route not found",
path:p
},404);

}catch(e){
return J({
success:false,
error:"Internal Server Error",
message:String(e)
},500);
}
}
};
