const J=(d,s=200)=>new Response(JSON.stringify(d),{
  status:s,
  headers:{
    "content-type":"application/json;charset=UTF-8",
    "cache-control":"no-store"
  }
});

const B=async r=>{
  try{
    return await r.json();
  }catch{
    return {};
  }
};

const T=v=>{
  return v===null||v===undefined?"":String(v);
};

const N=v=>{
  const n=Number(v);
  return Number.isFinite(n)?n:0;
};

const now=()=>{
  return new Date().toISOString();
};

const pick=a=>{
  return a[Math.floor(Math.random()*a.length)];
};

const safe=(v,f="")=>{
  const s=T(v).trim();
  return s||f;
};

async function player(env,id){
  if(!id)return null;

  try{
    return await env.DB.prepare(`
      SELECT
        p.id,
        p.username,
        p.country_id,
        c.name AS country_name,
        c.code AS country_code,
        c.flag AS country_flag
      FROM players p
      LEFT JOIN countries c
        ON c.id=p.country_id
      WHERE p.id=?
      LIMIT 1
    `).bind(id).first();
  }catch{
    return null;
  }
}

async function country(env,id){
  if(!id)return null;

  try{
    return await env.DB.prepare(`
      SELECT
        id,
        name,
        code,
        flag,
        population,
        treasury
      FROM countries
      WHERE id=?
      LIMIT 1
    `).bind(id).first();
  }catch{
    return null;
  }
}

function sourceFor(type){
  const t=T(type).toUpperCase();

  if(t.includes("WAR"))return pick([
    "BBC News",
    "CNN World",
    "Reuters",
    "DELTA News",
    "World Report"
  ]);

  if(t.includes("ECONOM"))return pick([
    "Reuters Business",
    "World Economy",
    "DELTA Business",
    "Global Market"
  ]);

  if(t.includes("DIPLO"))return pick([
    "World Report",
    "DELTA Diplomatic",
    "Global News",
    "Reuters"
  ]);

  return pick([
    "BBC News",
    "CNN World",
    "Reuters",
    "DELTA News",
    "World Report"
  ]);
}

function categoryFor(type){
  const t=T(type).toUpperCase();

  if(
    t.includes("WAR")||
    t.includes("BATTLE")||
    t.includes("OPERATION")||
    t.includes("MILITARY")
  )return "war";

  if(t.includes("ECONOM"))return "economy";

  if(
    t.includes("DIPLO")||
    t.includes("ALLIANCE")||
    t.includes("RELATION")
  )return "diplomacy";

  if(
    t.includes("DISASTER")||
    t.includes("CRISIS")||
    t.includes("EVENT")
  )return "world";

  return "global";
}

function titleFor(event,countryName){
  const type=T(event.event_type).toUpperCase();
  const country=safe(countryName,"یک کشور");

  if(
    type==="WAR_STARTED"||
    type==="WAR_START"
  ){
    return `جنگ جدید در ${country} آغاز شد`;
  }

  if(
    type==="OPERATION_COMPLETED"||
    type==="OPERATION_SUCCESS"
  ){
    return `عملیات نظامی در ${country} با موفقیت پایان یافت`;
  }

  if(
    type==="OPERATION_FAILED"
  ){
    return `عملیات نظامی در ${country} با شکست روبه‌رو شد`;
  }

  if(
    type==="COMMANDER_JOINED"
  ){
    return `یک فرمانده جدید به جنگ ${country} پیوست`;
  }

  if(
    type==="COMMANDER_LEFT"
  ){
    return `یک فرمانده از جنگ ${country} خارج شد`;
  }

  if(
    type==="FRONT_CHANGED"
  ){
    return `وضعیت جبهه در ${country} تغییر کرد`;
  }

  if(
    type==="OBJECTIVE_COMPLETED"
  ){
    return `یک هدف مهم نظامی در ${country} تکمیل شد`;
  }

  if(
    type==="WAR_ENDED"
  ){
    return `جنگ در ${country} به پایان رسید`;
  }

  if(type.includes("ECONOM")){
    return `تحولات اقتصادی جدید در ${country}`;
  }

  if(type.includes("DIPLO")){
    return `تحولات دیپلماتیک جدید در ${country}`;
  }

  return `تحولات جدید در ${country}`;
}

function contentFor(event,countryName,playerName){
  const type=T(event.event_type).toUpperCase();

  const country=safe(
    countryName,
    "این کشور"
  );

  const player=safe(
    playerName,
    "یک فرمانده"
  );

  const custom=safe(
    event.message,
    ""
  );

  if(custom){
    return custom;
  }

  if(
    type==="WAR_STARTED"||
    type==="WAR_START"
  ){
    return `تنش‌های نظامی در ${country} افزایش یافته و یک درگیری جدید وارد مرحله عملیاتی شده است. منابع محلی از آماده‌باش نیروهای دو طرف خبر می‌دهند.`;
  }

  if(
    type==="OPERATION_COMPLETED"||
    type==="OPERATION_SUCCESS"
  ){
    return `${player} یک عملیات نظامی را در منطقه تحت کنترل ${country} به پایان رساند. نتیجه این عملیات بر وضعیت جنگ و توازن نیروها تأثیر گذاشته است.`;
  }

  if(type==="OPERATION_FAILED"){
    return `یک عملیات نظامی در ${country} طبق برنامه پیش نرفت. فرماندهان اکنون در حال ارزیابی شرایط جدید جبهه هستند.`;
  }

  if(type==="COMMANDER_JOINED"){
    return `${player} به عنوان فرمانده وارد درگیری شد. پیوستن فرمانده جدید می‌تواند بر روند عملیات آینده تأثیرگذار باشد.`;
  }

  if(type==="COMMANDER_LEFT"){
    return `${player} از این درگیری خارج شد. وضعیت فرماندهی جبهه اکنون در حال بررسی است.`;
  }

  if(type==="FRONT_CHANGED"){
    return `گزارش‌های میدانی از تغییر وضعیت جبهه در ${country} حکایت دارد. توازن نیروها در این منطقه دستخوش تغییر شده است.`;
  }

  if(type==="OBJECTIVE_COMPLETED"){
    return `یک هدف مهم در جریان عملیات‌های جاری ${country} تکمیل شد و امتیاز جدیدی برای طرف موفق ثبت گردید.`;
  }

  if(type==="WAR_ENDED"){
    return `درگیری در ${country} پس از مجموعه‌ای از عملیات‌ها به پایان رسید. نتیجه نهایی در سوابق جنگ ثبت شد.`;
  }

  if(type.includes("ECONOM")){
    return `تحولات اقتصادی جدیدی در ${country} گزارش شده است. کارشناسان DELTA وضعیت اقتصادی کشور را تحت نظر دارند.`;
  }

  if(type.includes("DIPLO")){
    return `تحولات تازه‌ای در روابط دیپلماتیک ${country} گزارش شده است. جزئیات بیشتر در حال بررسی است.`;
  }

  return `یک رویداد مهم در ${country} رخ داده و سیستم خبری DELTA در حال بررسی ابعاد آن است.`;
}

function interviewFor(event,countryName,playerName){
  const type=T(event.event_type).toUpperCase();

  const country=safe(
    countryName,
    "این کشور"
  );

  const person=safe(
    playerName,
    "فرمانده منطقه"
  );

  if(
    !(
      type.includes("WAR")||
      type.includes("OPERATION")||
      type.includes("BATTLE")||
      type.includes("COMMANDER")||
      type.includes("CRISIS")
    )
  ){
    return null;
  }

  const questions=[
    "وضعیت فعلی منطقه را چگونه ارزیابی می‌کنید؟",
    "مهم‌ترین هدف شما در مرحله بعدی چیست؟",
    "آیا انتظار تغییر در وضعیت جبهه را دارید؟",
    "پیام شما به مردم چیست؟"
  ];

  const answers=[
    "شرایط همچنان تحت کنترل است و فرماندهی در حال بررسی تمام گزینه‌های موجود است.",
    "تمرکز ما روی حفظ ثبات و اجرای مرحله بعدی عملیات است.",
    "برای پیش‌بینی نتیجه نهایی هنوز زود است، اما وضعیت را لحظه‌به‌لحظه بررسی می‌کنیم.",
    "از مردم می‌خواهیم اخبار رسمی را دنبال کنند و آرامش خود را حفظ کنند."
  ];

  return {
    type:"interview",
    person,
    country,
    question:pick(questions),
    answer:pick(answers)
  };
}

async function insertNews(env,data){
  const result=await env.DB.prepare(`
    INSERT INTO news
    (title,content,type,country_id,created_at)
    VALUES(?,?,?,?,?)
  `).bind(
    safe(data.title,"خبر جدید"),
    safe(data.content,""),
    safe(data.type,"global"),
    data.country_id||null,
    now()
  ).run();

  return result;
}

async function createFromEvent(env,event){
  const c=await country(
    env,
    event.country_id
  );

  const p=await player(
    env,
    event.player_id
  );

  const countryName=
    safe(
      c?.name,
      event.country_name||"یک کشور"
    );

  const playerName=
    safe(
      p?.username,
      event.player_name||"فرمانده"
    );

  const category=
    categoryFor(
      event.event_type
    );

  const source=
    sourceFor(
      event.event_type
    );

  const title=
    titleFor(
      event,
      countryName
    );

  const content=
    contentFor(
      event,
      countryName,
      playerName
    );

  const result=
    await insertNews(
      env,
      {
        title,
        content,
        type:category,
        country_id:event.country_id||null
      }
    );

  let interview=null;

  if(
    N(event.importance)>=3
  ){
    interview=
      interviewFor(
        event,
        countryName,
        playerName
      );
  }

  if(interview){

    const interviewTitle=
      `مصاحبه اختصاصی ${source}`;

    const interviewContent=
      `🎙️ ${interview.person}\n\n`+
      `خبرنگار: ${interview.question}\n\n`+
      `${interview.person}: ${interview.answer}`;

    await insertNews(
      env,
      {
        title:interviewTitle,
        content:interviewContent,
        type:"interview",
        country_id:event.country_id||null
      }
    );
  }

  return {
    success:true,
    source,
    title,
    category,
    interview:!!interview,
    result
  };
}

async function listNews(env,url){
  const limit=
    Math.min(
      Math.max(
        N(url.searchParams.get("limit"))||30,
        1
      ),
      100
    );

  const type=
    safe(
      url.searchParams.get("type"),
      ""
    );

  let q=`
    SELECT
      n.id,
      n.title,
      n.content,
      n.type,
      n.country_id,
      n.created_at,
      c.name AS country_name,
      c.code AS country_code,
      c.flag AS country_flag
    FROM news n
    LEFT JOIN countries c
      ON c.id=n.country_id
  `;

  const args=[];

  if(type){
    q+=` WHERE n.type=? `;
    args.push(type);
  }

  q+=`
    ORDER BY n.id DESC
    LIMIT ?
  `;

  args.push(limit);

  const rows=
    await env.DB.prepare(q)
      .bind(...args)
      .all();

  return J({
    success:true,
    news:rows.results||[]
  });
}

async function getNews(env,id){
  const row=
    await env.DB.prepare(`
      SELECT
        n.id,
        n.title,
        n.content,
        n.type,
        n.country_id,
        n.created_at,
        c.name AS country_name,
        c.code AS country_code,
        c.flag AS country_flag
      FROM news n
      LEFT JOIN countries c
        ON c.id=n.country_id
      WHERE n.id=?
      LIMIT 1
    `).bind(id).first();

  if(!row){
    return J({
      success:false,
      error:"خبر پیدا نشد"
    },404);
  }

  return J({
    success:true,
    news:row
  });
}

async function createManual(env,request){
  const body=
    await B(request);

  const title=
    safe(body.title);

  const content=
    safe(body.content);

  if(!title||!content){
    return J({
      success:false,
      error:"title و content الزامی هستند"
    },400);
  }

  const result=
    await insertNews(
      env,
      {
        title,
        content,
        type:safe(body.type,"global"),
        country_id:body.country_id||null
      }
    );

  return J({
    success:true,
    result
  });
}

export async function news(request,env){

  const url=
    new URL(request.url);

  const path=
    url.pathname
      .replace(/^\/api\/news\/?/,"")
      .split("/")
      .filter(Boolean);

  if(
    request.method==="GET"&&
    path.length===0
  ){
    return listNews(
      env,
      url
    );
  }

  if(
    request.method==="GET"&&
    path.length===1
  ){
    return getNews(
      env,
      N(path[0])
    );
  }

  if(
    request.method==="POST"&&
    path.length===0
  ){
    return createManual(
      env,
      request
    );
  }

  return J({
    success:false,
    error:"News route not found"
  },404);
}

export async function newsFromEvent(env,event){
  try{
    return await createFromEvent(
      env,
      event
    );
  }catch(error){
    console.error(
      "NEWS_ENGINE_ERROR",
      error
    );

    return {
      success:false,
      error:T(error?.message,error)
    };
  }
}

export default news;
