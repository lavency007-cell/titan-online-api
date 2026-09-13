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

const T=v=>v===null||v===undefined?"":String(v);

const N=v=>{
  const n=Number(v);
  return Number.isFinite(n)?n:0;
};

const now=()=>new Date().toISOString();

const pick=a=>a[Math.floor(Math.random()*a.length)];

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
      LEFT JOIN countries c ON c.id=p.country_id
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

  if(
    t.includes("WAR")||
    t.includes("BATTLE")||
    t.includes("MILITARY")||
    t.includes("OPERATION")
  ){
    return pick([
      "DELTA News",
      "World Report",
      "International Desk",
      "Global News Network",
      "DELTA World"
    ]);
  }

  if(t.includes("ECONOM")){
    return pick([
      "DELTA Business",
      "World Economy",
      "Global Market",
      "DELTA Financial Desk"
    ]);
  }

  if(
    t.includes("DIPLO")||
    t.includes("ALLIANCE")||
    t.includes("RELATION")
  ){
    return pick([
      "DELTA Diplomatic",
      "World Report",
      "International Desk",
      "Global Affairs"
    ]);
  }
  if(
 t.includes("UN_")||
 t.includes("UNITED")||
 t.includes("COUNCIL")||
 t.includes("RESOLUTION")||
 t.includes("SANCTION")
){
 return pick([
  "DELTA World",
  "International Desk",
  "World Report",
  "Global Affairs",
  "DELTA News"
 ]);
  }

  if(
    t.includes("CRISIS")||
    t.includes("DISASTER")||
    t.includes("EVENT")
  ){
    return pick([
      "DELTA News",
      "World Report",
      "Global News Network"
    ]);
  }

  return pick([
    "DELTA News",
    "World Report",
    "International Desk",
    "Global News Network"
  ]);
}

function categoryFor(type){
  const t=T(type).toUpperCase();

  if(
    t.includes("WAR")||
    t.includes("BATTLE")||
    t.includes("OPERATION")||
    t.includes("MILITARY")||
    t.includes("COMMANDER")
  ){
    return "war";
  }

  if(t.includes("ECONOM")){
    return "economy";
  }

  if(
    t.includes("DIPLO")||
    t.includes("ALLIANCE")||
    t.includes("RELATION")
  ){
    return "diplomacy";
  }

  if(
    t.includes("DISASTER")||
    t.includes("CRISIS")||
    t.includes("EVENT")
  ){
    return "world";
  }

  if(
    t.includes("UN_")||
    t.includes("UNITED")||
    t.includes("COUNCIL")||
    t.includes("RESOLUTION")||
    t.includes("SANCTION")
  ){
    return "global";
  }

  return "world";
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

  if(type==="OPERATION_FAILED"){
    return `عملیات نظامی در ${country} با شکست روبه‌رو شد`;
  }

  if(type==="COMMANDER_JOINED"){
    return `فرمانده جدیدی وارد جنگ ${country} شد`;
  }

  if(type==="COMMANDER_LEFT"){
    return `یک فرمانده از جنگ ${country} خارج شد`;
  }

  if(type==="FRONT_CHANGED"){
    return `وضعیت جبهه در ${country} تغییر کرد`;
  }

  if(type==="OBJECTIVE_COMPLETED"){
    return `یک هدف مهم نظامی در ${country} تکمیل شد`;
  }

  if(type==="WAR_ENDED"){
    return `جنگ در ${country} به پایان رسید`;
  }

  if(type.includes("ECONOM")){
    return `تحولات اقتصادی جدید در ${country}`;
  }

  if(type.includes("DIPLO")){
    return `تحولات دیپلماتیک جدید در ${country}`;
  }

  if(type.includes("CRISIS")){
    return `بحران جدیدی در ${country} گزارش شد`;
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
    return `تنش‌های نظامی در ${country} افزایش یافته و یک درگیری جدید وارد مرحله عملیاتی شده است.`;
  }

  if(
    type==="OPERATION_COMPLETED"||
    type==="OPERATION_SUCCESS"
  ){
    return `${player} یک عملیات نظامی را در منطقه تحت کنترل ${country} به پایان رساند. نتیجه این عملیات بر وضعیت جنگ و توازن نیروها تأثیر گذاشته است.`;
  }

  if(type==="OPERATION_FAILED"){
    return `یک عملیات نظامی در ${country} طبق برنامه پیش نرفت و فرماندهی در حال ارزیابی شرایط جدید است.`;
  }

  if(type==="COMMANDER_JOINED"){
    return `${player} به عنوان فرمانده وارد این درگیری شد. حضور فرمانده جدید می‌تواند بر روند عملیات آینده تأثیر بگذارد.`;
  }

  if(type==="COMMANDER_LEFT"){
    return `${player} از این درگیری خارج شد و وضعیت فرماندهی منطقه در حال بررسی است.`;
  }

  if(type==="FRONT_CHANGED"){
    return `گزارش‌های میدانی از تغییر وضعیت جبهه در ${country} حکایت دارد.`;
  }

  if(type==="OBJECTIVE_COMPLETED"){
    return `یک هدف مهم در جریان عملیات‌های جاری ${country} تکمیل شد.`;
  }

  if(type==="WAR_ENDED"){
    return `درگیری در ${country} پس از مجموعه‌ای از عملیات‌ها به پایان رسید و نتیجه نهایی ثبت شد.`;
  }

  if(type.includes("ECONOM")){
    return `تحولات اقتصادی جدیدی در ${country} گزارش شده است.`;
  }

  if(type.includes("DIPLO")){
    return `تحولات تازه‌ای در روابط دیپلماتیک ${country} گزارش شده است.`;
  }

  return `یک رویداد مهم در ${country} رخ داده و سیستم خبری DELTA در حال بررسی ابعاد آن است.`;
}

function interviewFor(event,countryName,playerName){
  const type=T(event.event_type).toUpperCase();

  if(!(
    type.includes("WAR")||
    type.includes("OPERATION")||
    type.includes("BATTLE")||
    type.includes("COMMANDER")||
    type.includes("CRISIS")
  )){
    return null;
  }

  return {
    type:"interview",

    person:safe(
      playerName,
      "فرمانده منطقه"
    ),

    country:safe(
      countryName,
      "این کشور"
    ),

    question:pick([
      "وضعیت فعلی منطقه را چگونه ارزیابی می‌کنید؟",
      "مهم‌ترین هدف شما در مرحله بعدی چیست؟",
      "آیا انتظار تغییر در وضعیت جبهه را دارید؟",
      "پیام شما به مردم چیست؟"
    ]),

    answer:pick([
      "شرایط همچنان تحت کنترل است و فرماندهی تمام گزینه‌های موجود را بررسی می‌کند.",
      "تمرکز ما روی حفظ ثبات و اجرای مرحله بعدی برنامه است.",
      "برای پیش‌بینی نتیجه نهایی هنوز زود است، اما شرایط لحظه‌به‌لحظه بررسی می‌شود.",
      "از مردم می‌خواهیم اخبار رسمی DELTA را دنبال کنند."
    ])
  };
}

function publicInterviewFor(event,countryName){
  const type=T(event.event_type).toUpperCase();

  if(!(
    type.includes("WAR")||
    type.includes("BATTLE")||
    type.includes("CRISIS")||
    type.includes("OPERATION")||
    type.includes("ECONOM")
  )){
    return null;
  }

  const names=[
    "شهروند محلی",
    "مغازه‌دار",
    "دانشجو",
    "کارمند",
    "راننده",
    "کشاورز",
    "ساکن منطقه"
  ];

  return {
    type:"public",

    person:pick(names),

    country:safe(
      countryName,
      "این کشور"
    ),

    question:pick([
      "شرایط فعلی را چگونه می‌بینید؟",
      "این اتفاق چه تأثیری روی زندگی مردم گذاشته است؟",
      "مهم‌ترین نگرانی مردم چیست؟",
      "انتظار شما از فرماندهی کشور چیست؟"
    ]),

    answer:pick([
      "مردم نگران شرایط هستند اما امیدوارند وضعیت هرچه سریع‌تر آرام شود.",
      "همه اخبار را دنبال می‌کنند و منتظر تصمیم‌های جدید هستند.",
      "مهم‌ترین مسئله برای مردم حفظ امنیت و ثبات زندگی روزمره است.",
      "امیدواریم تصمیم‌ها با در نظر گرفتن شرایط مردم گرفته شود."
    ])
  };
}

function streetReportFor(event,countryName){
  const type=T(event.event_type).toUpperCase();

  if(!(
    type.includes("WAR")||
    type.includes("BATTLE")||
    type.includes("CRISIS")||
    type.includes("OPERATION")
  )){
    return null;
  }

  return {
    type:"street_report",

    country:safe(
      countryName,
      "این کشور"
    ),

    reporter:pick([
      "خبرنگار میدانی DELTA",
      "گزارشگر ویژه",
      "خبرنگار منطقه‌ای"
    ]),

    text:pick([
      `گزارشگر DELTA از ${countryName}: فضای عمومی منطقه تحت تأثیر تحولات اخیر قرار گرفته است و شهروندان اخبار را با دقت دنبال می‌کنند.`,
      `گزارش میدانی از ${countryName}: نشانه‌هایی از افزایش فعالیت‌های مرتبط با بحران دیده می‌شود و وضعیت همچنان در حال تغییر است.`,
      `خبرنگار DELTA گزارش می‌دهد: مردم منطقه منتظر اطلاعات رسمی درباره ادامه تحولات هستند.`
    ])
  };
}

function reactionFor(event,countryName){
  return {
    type:"public_reaction",

    country:safe(
      countryName,
      "این کشور"
    ),

    text:pick([
      "واکنش‌های عمومی به این اتفاق در سراسر کشور ادامه دارد.",
      "شهروندان در شبکه‌های ارتباطی DELTA درباره این رویداد بحث می‌کنند.",
      "افکار عمومی نسبت به تحولات اخیر واکنش‌های متفاوتی نشان داده است."
    ])
  };
}

function analysisFor(event,countryName){
  return {
    type:"analysis",

    country:safe(
      countryName,
      "این کشور"
    ),

    text:pick([
      `کارشناسان DELTA معتقدند تحولات اخیر در ${countryName} می‌تواند بر توازن قدرت منطقه تأثیر بگذارد.`,
      `تحلیلگران وضعیت ${countryName} را یکی از نقاط مهم تحولات اخیر می‌دانند.`,
      `از نگاه کارشناسان، ادامه این روند می‌تواند شرایط سیاسی و نظامی منطقه را تغییر دهد.`
    ])
  };
}

function cleanAIText(text){
  let s=T(text).trim();

  if(!s){
    return "";
  }

  if(
    s.startsWith("```")
  ){
    s=s
      .replace(/^```json\s*/i,"")
      .replace(/^```\s*/i,"")
      .replace(/\s*```$/,"")
      .trim();
  }

  return s;
}

function parseAI(text){
  const cleaned=cleanAIText(text);

  if(!cleaned){
    return null;
  }

  try{
    return JSON.parse(cleaned);
  }catch{}

  const start=cleaned.indexOf("{");
  const end=cleaned.lastIndexOf("}");

  if(
    start>=0&&
    end>start
  ){
    try{
      return JSON.parse(
        cleaned.slice(start,end+1)
      );
    }catch{}
  }

  return null;
}

async function openrouter(env,event,context){

  const key=safe(
    env.OPENROUTER_API_KEY
  );

  if(!key){
    console.log(
      "OPENROUTER_ERROR",
      "OPENROUTER_API_KEY is missing"
    );

    return null;
  }

  const prompt=`
تو نویسنده ارشد شبکه خبری کاملاً خیالی بازی DELTA WORLD WAR هستی.

تمام کشورها، فرماندهان، جنگ‌ها، اقتصاد، سیاست و اتفاقات داخل این درخواست متعلق به دنیای ساختگی بازی هستند.

هیچ ادعایی درباره دنیای واقعی ایجاد نکن.

بر اساس داده‌های زیر یک بسته خبری حرفه‌ای فارسی تولید کن.

EVENT:
${JSON.stringify(event)}

CONTEXT:
${JSON.stringify(context)}

خروجی باید فقط JSON معتبر باشد.

ساختار دقیق:

{
  "title":"",
  "content":"",
  "public_report":"",
  "commander_interview_question":"",
  "commander_interview_answer":"",
  "public_interview_question":"",
  "public_interview_answer":"",
  "analysis":"",
  "reaction":"",
  "importance":1
}

قوانین:

- فارسی طبیعی و حرفه‌ای
- لحن شبکه خبری بین‌المللی
- کاملاً متعلق به دنیای خیالی DELTA WORLD WAR
- اطلاعاتی که در EVENT و CONTEXT وجود ندارند اختراع نکن
- خبر اصلی 2 تا 4 پاراگراف کوتاه باشد
- public_report کوتاه باشد
- مصاحبه فرمانده شامل یک سوال و پاسخ کوتاه باشد
- مصاحبه مردمی شامل یک سوال و پاسخ کوتاه باشد
- analysis کوتاه باشد
- reaction کوتاه باشد
- importance عددی بین 1 تا 5 باشد
- هیچ Markdown استفاده نکن
- هیچ متن خارج از JSON ننویس
`;

  try{

    const response=await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method:"POST",

        headers:{
          "Authorization":`Bearer ${key}`,
          "Content-Type":"application/json",

          "HTTP-Referer":
            "https://titanww-api.lavency007.workers.dev",

          "X-Title":
            "DELTA WORLD WAR"
        },

        body:JSON.stringify({
          model:"openrouter/free",

          messages:[
            {
              role:"system",
              content:
                "You are a professional fictional news generator for the strategy game DELTA WORLD WAR. Return valid JSON only."
            },
            {
              role:"user",
              content:prompt
            }
          ],

          temperature:0.7,

          max_tokens:1400,

          response_format:{
            type:"json_object"
          }
        })
      }
    );

    if(!response.ok){

      const errorText=
        await response.text();

      console.log(
        "OPENROUTER_HTTP_ERROR",
        response.status,
        errorText
      );

      return null;
    }

    const data=
      await response.json();

    const text=
      data?.choices?.[0]?.message?.content||"";

    if(!text){

      console.log(
        "OPENROUTER_EMPTY_RESPONSE",
        JSON.stringify(data)
      );

      return null;
    }

    const parsed=
      parseAI(text);

    if(!parsed){

      console.log(
        "OPENROUTER_INVALID_JSON",
        text
      );

      return null;
    }

    console.log(
      "OPENROUTER_SUCCESS",
      data?.model||"unknown"
    );

    return parsed;

  }catch(error){

    console.log(
      "OPENROUTER_EXCEPTION",
      String(
        error?.message||error
      )
    );

    return null;
  }
}

async function insertNews(env,data){

  const result=
    await env.DB.prepare(`
      INSERT INTO news
      (title,content,type,country_id,created_at)
      VALUES(?,?,?,?,?)
    `).bind(

      safe(
        data.title,
        "خبر جدید"
      ),

      safe(
        data.content,
        ""
      ),

      safe(
        data.type,
        "global"
      ),

      data.country_id||null,

      now()

    ).run();

  return result;
}

async function createFromEvent(env,event){

  const c=
    await country(
      env,
      event.country_id
    );

  const p=
    await player(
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

  const fallbackTitle=
    titleFor(
      event,
      countryName
    );

  const fallbackContent=
    contentFor(
      event,
      countryName,
      playerName
    );

  const ai=
    await openrouter(
      env,
      event,
      {
        country_name:
          countryName,

        player_name:
          playerName,

        category,
        source
      }
    );

  const title=
    safe(
      ai?.title,
      fallbackTitle
    );

  const content=
    safe(
      ai?.content,
      fallbackContent
    );

  const result=
    await insertNews(
      env,
      {
        title,
        content,
        type:category,
        country_id:
          event.country_id||null
      }
    );

  const importance=
    N(event.importance)||
    N(ai?.importance)||
    1;

  const generated=[];

  if(importance>=3){

    const commanderInterview=
      interviewFor(
        event,
        countryName,
        playerName
      );

    if(commanderInterview){

      const question=
        safe(
          ai?.commander_interview_question,
          commanderInterview.question
        );

      const answer=
        safe(
          ai?.commander_interview_answer,
          commanderInterview.answer
        );

      await insertNews(
        env,
        {
          title:
            `مصاحبه اختصاصی با ${commanderInterview.person}`,

          content:
            `🎙️ مصاحبه اختصاصی DELTA\n\n`+
            `خبرنگار: ${question}\n\n`+
            `${commanderInterview.person}: ${answer}`,

          type:"interview",

          country_id:
            event.country_id||null
        }
      );

      generated.push(
        "commander_interview"
      );
    }

    const publicInterview=
      publicInterviewFor(
        event,
        countryName
      );

    if(publicInterview){

      const question=
        safe(
          ai?.public_interview_question,
          publicInterview.question
        );

      const answer=
        safe(
          ai?.public_interview_answer,
          publicInterview.answer
        );

      await insertNews(
        env,
        {
          title:
            `مصاحبه مردمی از ${countryName}`,

          content:
            `🎙️ گزارش مردمی DELTA\n\n`+
            `خبرنگار: ${question}\n\n`+
            `${publicInterview.person}: ${answer}`,

          type:"interview",

          country_id:
            event.country_id||null
        }
      );

      generated.push(
        "public_interview"
      );
    }

    if(ai?.public_report){

      await insertNews(
        env,
        {
          title:
            `گزارش مردمی از ${countryName}`,

          content:
            `📡 گزارش مردمی DELTA\n\n`+
            safe(
              ai.public_report,
              ""
            ),

          type:"world",

          country_id:
            event.country_id||null
        }
      );

      generated.push(
        "public_report"
      );

    }else{

      const street=
        streetReportFor(
          event,
          countryName
        );

      if(street){

        await insertNews(
          env,
          {
            title:
              `گزارش میدانی از ${countryName}`,

            content:
              `📡 ${street.reporter}\n\n`+
              street.text,

            type:"world",

            country_id:
              event.country_id||null
          }
        );

        generated.push(
          "street_report"
        );
      }
    }

    const analysis=
      analysisFor(
        event,
        countryName
      );

    if(analysis){

      const text=
        safe(
          ai?.analysis,
          analysis.text
        );

      await insertNews(
        env,
        {
          title:
            `تحلیل کارشناسی: ${title}`,

          content:
            `📊 تحلیل DELTA\n\n${text}`,

          type:"global",

          country_id:
            event.country_id||null
        }
      );

      generated.push(
        "analysis"
      );
    }

    const reaction=
      reactionFor(
        event,
        countryName
      );

    if(reaction){

      const text=
        safe(
          ai?.reaction,
          reaction.text
        );

      await insertNews(
        env,
        {
          title:
            `واکنش مردم به ${title}`,

          content:
            `🗣️ واکنش عمومی\n\n${text}`,

          type:"world",

          country_id:
            event.country_id||null
        }
      );

      generated.push(
        "public_reaction"
      );
    }
  }

  return {
    success:true,

    source,

    title,

    category,

    ai_generated:
      !!ai,

    generated,

    result
  };
}

async function listNews(env,url){

  const limit=
    Math.min(
      Math.max(
        N(
          url.searchParams.get(
            "limit"
          )
        )||30,
        1
      ),
      100
    );

  const type=
    safe(
      url.searchParams.get(
        "type"
      ),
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

    q+=`
      WHERE n.type=?
    `;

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
    news:
      rows.results||[]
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
    `)
    .bind(id)
    .first();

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
        type:
          safe(
            body.type,
            "global"
          ),
        country_id:
          body.country_id||null
      }
    );

  return J({
    success:true,
    result
  });
}

export async function news(request,env){

  const url=
    new URL(
      request.url
    );

  const path=
    url.pathname
      .replace(
        /^\/api\/news\/?/,
        ""
      )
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

export async function newsFromEvent(
  env,
  event
){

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
      error:
        T(
          error?.message,
          error
        )
    };
  }
}

export default news;
