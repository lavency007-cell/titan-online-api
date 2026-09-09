import { economy } from "./economy.js";
import {
  admin,
  adminTelegramWebhook
} from "./admin.js";
import {
  handleMessenger
} from "./messenger.js";


/* =========================================================
   CONFIG
========================================================= */

const GAME_NAME = "Titan World War";
const SERVICE_NAME = "Titan Online";


/* =========================================================
   JSON
========================================================= */

function J(data, status = 200) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods":
          "GET,POST,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization"
      }
    }
  );
}


/* =========================================================
   HELPERS
========================================================= */

async function P(db, telegramId) {
  if (!telegramId) {
    return null;
  }

  return await db.prepare(`
    SELECT *
    FROM players
    WHERE telegram_id = ?
    LIMIT 1
  `).bind(
    String(telegramId)
  ).first();
}


function W(text, status = 400) {
  return J({
    success: false,
    error: text
  }, status);
}


function M(message, status = 200) {
  return J({
    success: true,
    message
  }, status);
}


function C(value) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return null;
  }

  return String(value).trim();
}


async function TG(env, method, data = {}) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error(
      "TELEGRAM_BOT_TOKEN is not configured"
    );
  }

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(data)
    }
  );

  return await response.json();
}


/* =========================================================
   DATABASE INIT
========================================================= */

async function INIT(env) {
  const db = env.DB;

  if (!db) {
    throw new Error(
      "D1 binding DB is not configured"
    );
  }

  await db.batch([

    db.prepare(`
      CREATE TABLE IF NOT EXISTS players (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT UNIQUE NOT NULL,
        username TEXT DEFAULT '',
        country_id INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS countries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        code TEXT DEFAULT '',
        flag TEXT DEFAULT '',
        color TEXT DEFAULT '',
        active INTEGER DEFAULT 1
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_army (
        player_id INTEGER PRIMARY KEY,
        soldiers INTEGER DEFAULT 0,
        morale INTEGER DEFAULT 100
      `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_buildings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id INTEGER NOT NULL,
        building_type TEXT NOT NULL,
        level INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_equipment (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        amount INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_technology (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id INTEGER NOT NULL,
        technology TEXT NOT NULL,
        level INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_medical (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id INTEGER NOT NULL,
        health INTEGER DEFAULT 100,
        wounded INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_news (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_missions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        reward INTEGER DEFAULT 0,
        active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `)

  ]);
}


/* =========================================================
   AUTH STATUS
========================================================= */

async function AUTH_STATUS(request, env) {

  const url = new URL(request.url);

  const token =
    url.searchParams.get("token") ||
    request.headers.get("Authorization")?.replace(
      /^Bearer\s+/i,
      ""
    );

  if (!token) {
    return J({
      success: true,
      authenticated: false
    });
  }

  if (!env.AUTH_KV) {
    return W(
      "AUTH_KV is not configured",
      500
    );
  }

  const session =
    await env.AUTH_KV.get(
      `session:${token}`,
      "json"
    );

  if (!session) {
    return J({
      success: true,
      authenticated: false
    });
  }

  return J({
    success: true,
    authenticated: true,
    session
  });
}


/* =========================================================
   AUTH START
========================================================= */

async function AUTH_START(request, env) {

  const data = await request
    .json()
    .catch(() => ({}));

  const telegramId = C(
    data.telegram_id
  );

  if (!telegramId) {
    return W(
      "telegram_id is required"
    );
  }

  if (!env.AUTH_KV) {
    return W(
      "AUTH_KV is not configured",
      500
    );
  }

  const challenge =
    crypto.randomUUID();

  await env.AUTH_KV.put(
    `challenge:${challenge}`,
    JSON.stringify({
      telegram_id: telegramId,
      created_at: Date.now()
    }),
    {
      expirationTtl: 600
    }
  );

  return J({
    success: true,
    challenge
  });
}


/* =========================================================
   COUNTRIES
========================================================= */

async function COUNTRIES(env) {

  const result = await env.DB.prepare(`
    SELECT
      id,
      name,
      code,
      flag,
      treasury,
      population,
      created_at
    FROM countries
    ORDER BY id ASC
  `).all();

  return J({
    success: true,
    countries:
      result.results || []
  });
}


/* =========================================================
   PLAYER ME
========================================================= */

async function PLAYER_ME(request, env) {

  const url = new URL(request.url);

  const telegramId = C(
    url.searchParams.get(
      "telegram_id"
    )
  );

  if (!telegramId) {
    return W(
      "telegram_id is required"
    );
  }

  const player =
    await P(
      env.DB,
      telegramId
    );

  if (!player) {
    return W(
      "بازیکن پیدا نشد",
      404
    );
  }

  let country = null;

  if (player.country_id) {
    country =
      await env.DB.prepare(`
        SELECT *
        FROM countries
        WHERE id = ?
        LIMIT 1
      `).bind(
        player.country_id
      ).first();
  }

  return J({
    success: true,
    player,
    country
  });
}


/* =========================================================
   SELECT COUNTRY
========================================================= */

async function PLAYER_SELECT_COUNTRY(
  request,
  env
) {

  const data =
    await request
      .json()
      .catch(() => ({}));

  const telegramId =
    C(data.telegram_id);

  const countryId =
    Number(data.country_id);

  if (!telegramId) {
    return W(
      "telegram_id is required"
    );
  }

  if (
    !Number.isInteger(countryId) ||
    countryId <= 0
  ) {
    return W(
      "country_id is required"
    );
  }

  const player =
    await P(
      env.DB,
      telegramId
    );

  if (!player) {
    return W(
      "بازیکن پیدا نشد",
      404
    );
  }

  const country =
    await env.DB.prepare(`
      SELECT *
      FROM countries
      WHERE id = ?
        AND active = 1
      LIMIT 1
    `).bind(
      countryId
    ).first();

  if (!country) {
    return W(
      "کشور پیدا نشد",
      404
    );
  }

  await env.DB.prepare(`
    UPDATE players
    SET
      country_id = ?,
      last_login = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(
    countryId,
    player.id
  ).run();

  return J({
    success: true,
    player_id: player.id,
    country
  });
}


/* =========================================================
   GAME STATE
========================================================= */

async function GAME_STATE(
  request,
  env
) {

  const url =
    new URL(request.url);

  const telegramId =
    C(
      url.searchParams.get(
        "telegram_id"
      )
    );

  if (!telegramId) {
    return W(
      "telegram_id is required"
    );
  }

  const player =
    await P(
      env.DB,
      telegramId
    );

  if (!player) {
    return W(
      "بازیکن پیدا نشد",
      404
    );
  }

  let country = null;

  if (player.country_id) {
    country =
      await env.DB.prepare(`
        SELECT *
        FROM countries
        WHERE id = ?
        LIMIT 1
      `).bind(
        player.country_id
      ).first();
  }

  let army =
    await env.DB.prepare(`
      SELECT *
      FROM tw_army
      WHERE player_id = ?
      LIMIT 1
    `).bind(
      player.id
    ).first();

  if (!army) {
    army = {
      player_id: player.id,
      soldiers: 0,
      morale: 100
    };
  }

  return J({
    success: true,

    player,

    country,

    army
  });
}


/* =========================================================
   SIMPLE GAME ROUTES
========================================================= */

async function SIMPLE_GAME_ROUTE(
  path,
  request,
  env
) {

  const url =
    new URL(request.url);

  const telegramId =
    C(
      url.searchParams.get(
        "telegram_id"
      )
    );

  if (!telegramId) {
    return W(
      "telegram_id is required"
    );
  }

  const player =
    await P(
      env.DB,
      telegramId
    );

  if (!player) {
    return W(
      "بازیکن پیدا نشد",
      404
    );
  }

  const map = {

    "/api/game/buildings": [
      "tw_buildings",
      "buildings"
    ],

    "/api/game/equipment": [
      "tw_equipment",
      "equipment"
    ],

    "/api/game/technology": [
      "tw_technology",
      "technology"
    ],

    "/api/game/medical": [
      "tw_medical",
      "medical"
    ]

  };

  const q = map[path];

  if (!q) {
    return W(
      "route not found",
      404
    );
  }

  const result =
    await env.DB.prepare(`
      SELECT *
      FROM ${q[0]}
      WHERE player_id = ?
      ORDER BY id ASC
    `).bind(
      player.id
    ).all();

  return J({
    success: true,
    [q[1]]:
      result.results || []
  });
}


/* =========================================================
   NEWS
========================================================= */

async function NEWS(env) {

  const result =
    await env.DB.prepare(`
      SELECT *
      FROM tw_news
      WHERE active = 1
      ORDER BY id DESC
      LIMIT 50
    `).all();

  return J({
    success: true,
    news:
      result.results || []
  });
}


/* =========================================================
   MISSIONS
========================================================= */

async function MISSIONS(env) {

  const result =
    await env.DB.prepare(`
      SELECT *
      FROM tw_missions
      WHERE active = 1
      ORDER BY id ASC
    `).all();

  return J({
    success: true,
    missions:
      result.results || []
  });
}


/* =========================================================
   HEALTH
========================================================= */

async function HEALTH(env) {

  let database = false;

  try {

    await env.DB
      .prepare(
        "SELECT 1 AS ok"
      )
      .first();

    database = true;

  } catch {
    database = false;
  }

  return J({
    success: true,
    game: GAME_NAME,
    service: SERVICE_NAME,
    status: "online",
    database
  });
}


/* =========================================================
   TEST BINDINGS
========================================================= */

async function TEST_BINDINGS(env) {

  let db = false;
  let kv = false;
  let telegram = false;

  try {
    if (env.DB) {
      await env.DB
        .prepare(
          "SELECT 1"
        )
        .first();

      db = true;
    }
  } catch {}

  try {
    if (env.AUTH_KV) {
      await env.AUTH_KV
        .get("binding_test");

      kv = true;
    }
  } catch {}

  telegram =
    !!env.TELEGRAM_BOT_TOKEN;

  return J({
    success: true,
    bindings: {
      DB: db,
      AUTH_KV: kv,
      TELEGRAM_BOT_TOKEN: telegram
    }
  });
}


/* =========================================================
   DEFAULT FETCH
========================================================= */

export default {

  async fetch(request, env) {

    try {

      const url =
        new URL(request.url);

      const p =
        url.pathname;

      const method =
        request.method;


      /* ---------------------------------------------
         CORS
      --------------------------------------------- */

      if (method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods":
              "GET,POST,PUT,DELETE,OPTIONS",
            "Access-Control-Allow-Headers":
              "Content-Type, Authorization"
          }
        });
      }


      /* ---------------------------------------------
         ROOT
      --------------------------------------------- */

      if (
        method === "GET" &&
        p === "/"
      ) {

        return J({
          success: true,
          game: GAME_NAME,
          service: SERVICE_NAME,
          status: "online"
        });
      }


      /* ---------------------------------------------
         HEALTH
      --------------------------------------------- */

      if (
        method === "GET" &&
        p === "/api/health"
      ) {
        return HEALTH(env);
      }


      /* ---------------------------------------------
         TEST BINDINGS
      --------------------------------------------- */

      if (
        method === "GET" &&
        p === "/api/test-bindings"
      ) {
        return TEST_BINDINGS(env);
      }


      /* ---------------------------------------------
         DATABASE INIT
      --------------------------------------------- */

      if (
        method === "POST" &&
        p === "/api/init"
      ) {

        await INIT(env);

        return M(
          "Database initialized"
        );
      }


      /* ---------------------------------------------
         AUTH
      --------------------------------------------- */

      if (
        p === "/api/auth/start" &&
        method === "POST"
      ) {

        return AUTH_START(
          request,
          env
        );
      }


      if (
        p === "/api/auth/status" &&
        method === "GET"
      ) {

        return AUTH_STATUS(
          request,
          env
        );
      }


      /* ---------------------------------------------
         TELEGRAM WEBHOOK
      --------------------------------------------- */

      if (
        p === "/api/telegram/webhook" &&
        method === "POST"
      ) {

        return adminTelegramWebhook(
          request,
          env
        );
      }


      if (
        p === "/api/admin/telegram/webhook" &&
        method === "POST"
      ) {

        return adminTelegramWebhook(
          request,
          env
        );
      }


      /* ---------------------------------------------
         ADMIN
      --------------------------------------------- */

      if (
        p.startsWith("/api/admin/")
      ) {

        return admin(
          request,
          env
        );
      }


      /* ---------------------------------------------
         ECONOMY
      --------------------------------------------- */

      if (
        p.startsWith("/api/economy/")
      ) {

        return economy(
          request,
          env
        );
      }


      /* ---------------------------------------------
         ARMY
         
         مهم:
         این route عمداً قبل از SIMPLE_GAME_ROUTE
         نیست؛ economy.js باید /api/game/army
         را مدیریت کند.
      --------------------------------------------- */

      if (
        p === "/api/game/army"
      ) {

        return economy(
          request,
          env
        );
      }


      /* ---------------------------------------------
         MESSENGER
      --------------------------------------------- */

      if (
        p.startsWith("/api/messenger/") ||
        p.startsWith("/api/chat/") ||
        p.startsWith("/api/public-chat/") ||
        p.startsWith("/api/private-chat/")
      ) {

        return handleMessenger(
          request,
          env
        );
      }


      /* ---------------------------------------------
         COUNTRIES
      --------------------------------------------- */

      if (
        p === "/api/countries" &&
        method === "GET"
      ) {

        return COUNTRIES(env);
      }


      /* ---------------------------------------------
         PLAYER ME
      --------------------------------------------- */

      if (
        p === "/api/player/me" &&
        method === "GET"
      ) {

        return PLAYER_ME(
          request,
          env
        );
      }


      /* ---------------------------------------------
         SELECT COUNTRY
      --------------------------------------------- */

      if (
        p === "/api/player/select-country" &&
        method === "POST"
      ) {

        return PLAYER_SELECT_COUNTRY(
          request,
          env
        );
      }


      /* ---------------------------------------------
         GAME STATE
      --------------------------------------------- */

      if (
        p === "/api/game/state" &&
        method === "GET"
      ) {

        return GAME_STATE(
          request,
          env
        );
      }


      /* ---------------------------------------------
         BUILDINGS / EQUIPMENT /
         TECHNOLOGY / MEDICAL
      --------------------------------------------- */

      if (
        p === "/api/game/buildings" ||
        p === "/api/game/equipment" ||
        p === "/api/game/technology" ||
        p === "/api/game/medical"
      ) {

        return SIMPLE_GAME_ROUTE(
          p,
          request,
          env
        );
      }


      /* ---------------------------------------------
         NEWS
      --------------------------------------------- */

      if (
        p === "/api/news" &&
        method === "GET"
      ) {

        return NEWS(env);
      }


      /* ---------------------------------------------
         MISSIONS
      --------------------------------------------- */

      if (
        p === "/api/missions" &&
        method === "GET"
      ) {

        return MISSIONS(env);
      }


      /* ---------------------------------------------
         NOT FOUND
      --------------------------------------------- */

      return J({
        success: false,
        error: "Route not found",
        path: p
      }, 404);


    } catch (e) {

      console.error(
        "WORKER_ERROR:",
        e
      );

  return J({
        success: false,
        error:
          e?.message ||
          "Internal server error"
      }, 500);
    }
  }
};
