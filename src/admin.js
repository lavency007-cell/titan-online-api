const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Admin-Token",
  "Access-Control-Allow-Methods":
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

function J(data, status = 200) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: HEADERS
    }
  );
}

function randomString(length = 32) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  let result = "";

  for (let i = 0; i < length; i++) {
    result += chars.charAt(
      Math.floor(Math.random() * chars.length)
    );
  }

  return result;
}

function randomCode(length = 6) {
  const chars = "0123456789";

  let result = "";

  for (let i = 0; i < length; i++) {
    result += chars.charAt(
      Math.floor(Math.random() * chars.length)
    );
  }

  return result;
}

async function HASH(value) {
  const data =
    new TextEncoder().encode(String(value));

  const hash =
    await crypto.subtle.digest(
      "SHA-256",
      data
    );

  return Array.from(
    new Uint8Array(hash)
  )
    .map(
      b =>
        b.toString(16).padStart(2, "0")
    )
    .join("");
}

async function BODY(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function getToken(request) {
  const auth =
    request.headers.get("Authorization");

  if (auth) {
    if (
      auth.startsWith("Bearer ")
    ) {
      return auth.substring(7).trim();
    }

    return auth.trim();
  }

  return (
    request.headers.get(
      "X-Admin-Token"
    ) || ""
  ).trim();
}

function getTelegramId(request) {
  return (
    request.headers.get(
      "X-Telegram-Id"
    ) || ""
  ).trim();
}

const PERMS = [
  "MANAGE_PLAYERS",
  "MANAGE_MONEY",
  "MANAGE_STORE",
  "MANAGE_NEWS",
  "MANAGE_MISSIONS",
  "MANAGE_SETTINGS"
];

const OWNER_PERMISSIONS = [
  "MANAGE_PLAYERS",
  "MANAGE_MONEY",
  "MANAGE_STORE",
  "MANAGE_NEWS",
  "MANAGE_MISSIONS",
  "MANAGE_SETTINGS"
];

async function getAdmin(
  env,
  telegramId
) {
  if (!env.AUTH_KV || !telegramId) {
    return null;
  }

  const value =
    await env.AUTH_KV.get(
      `admin:${telegramId}`
    );

  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function saveAdmin(
  env,
  telegramId,
  data
) {
  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(data)
  );
}

async function GET_AUTH_CONTEXT(
  request,
  env
) {
  const token = getToken(request);

  if (!token) {
    return {
      authenticated: false,
      admin: null,
      token: null
    };
  }

  const session =
    await env.AUTH_KV.get(
      `admin_session:${token}`
    );

  if (!session) {
    return {
      authenticated: false,
      admin: null,
      token
    };
  }

  let data;

  try {
    data = JSON.parse(session);
  } catch {
    return {
      authenticated: false,
      admin: null,
      token
    };
  }

  const telegramId =
    String(data.telegram_id || "");

  if (!telegramId) {
    return {
      authenticated: false,
      admin: null,
      token
    };
  }

  const admin =
    await getAdmin(
      env,
      telegramId
    );

  if (!admin) {
    return {
      authenticated: false,
      admin: null,
      token
    };
  }

  return {
    authenticated: true,
    admin,
    token,
    telegram_id: telegramId
  };
}

async function REQUIRE(
  request,
  env,
  permission = null
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context.authenticated) {
    return {
      ok: false,
      response: J(
        {
          success: false,
          error: "Admin authentication required"
        },
        401
      )
    };
  }

  const admin =
    context.admin;

  if (
    admin.role === "OWNER"
  ) {
    return {
      ok: true,
      context
    };
  }

  if (
    permission &&
    !(
      Array.isArray(
        admin.permissions
      ) &&
      admin.permissions.includes(
        permission
      )
    )
  ) {
    return {
      ok: false,
      response: J(
        {
          success: false,
          error: "Permission denied"
        },
        403
      )
    };
  }

  return {
    ok: true,
    context
  };
}

async function ADMIN_LOG(
  env,
  telegramId,
  action,
  details = {}
) {
  try {
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS tw_admin_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT,
        action TEXT,
        details TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await env.DB.prepare(`
      INSERT INTO tw_admin_logs
      (telegram_id, action, details)
      VALUES (?, ?, ?)
    `)
      .bind(
        String(telegramId || ""),
        String(action || ""),
        JSON.stringify(details || {})
      )
      .run();
  } catch {
  }
}

async function AUTH(
  request,
  env
) {
  if (
    request.method === "OPTIONS"
  ) {
    return J({
      success: true
    });
  }

  const body =
    await BODY(request);

  const action =
    String(
      body.action || ""
    ).toUpperCase();

  if (action === "START") {
    const telegramId =
      String(
        body.telegram_id ||
        body.telegramId ||
        ""
      ).trim();

    if (!telegramId) {
      return J(
        {
          success: false,
          error: "telegram_id required"
        },
        400
      );
    }

    const admin =
      await getAdmin(
        env,
        telegramId
      );

    if (!admin) {
      return J(
        {
          success: false,
          error: "Admin not found"
        },
        404
      );
    }

    const challenge =
      randomCode(6);

    await env.AUTH_KV.put(
      `admin_challenge:${challenge}`,
      JSON.stringify({
        telegram_id: telegramId,
        created_at: Date.now()
      }),
      {
        expirationTtl: 300
      }
    );

    return J({
      success: true,
      challenge,
      telegram_id: telegramId,
      message:
        "Challenge created"
    });
  }

  if (action === "VERIFY") {
    const challenge =
      String(
        body.challenge || ""
      ).trim();

    const code =
      String(
        body.code || ""
      ).trim();

    if (!challenge || !code) {
      return J(
        {
          success: false,
          error:
            "challenge and code required"
        },
        400
      );
    }

    const challengeData =
      await env.AUTH_KV.get(
        `admin_challenge:${challenge}`
      );

    if (!challengeData) {
      return J(
        {
          success: false,
          error: "Challenge expired"
        },
        400
      );
    }

    let parsed;

    try {
      parsed =
        JSON.parse(
          challengeData
        );
    } catch {
      return J(
        {
          success: false,
          error: "Invalid challenge"
        },
        400
      );
    }

    const telegramId =
      String(
        parsed.telegram_id || ""
      );

    const admin =
      await getAdmin(
        env,
        telegramId
      );

    if (!admin) {
      return J(
        {
          success: false,
          error: "Admin not found"
        },
        404
      );
    }

    const expectedCode =
      String(
        admin.login_code || ""
      );

    if (
      !expectedCode ||
      code !== expectedCode
    ) {
      return J(
        {
          success: false,
          error: "Invalid code"
        },
        401
      );
    }

    const token =
      randomString(48);

    await env.AUTH_KV.put(
      `admin_session:${token}`,
      JSON.stringify({
        telegram_id: telegramId,
        role: admin.role,
        created_at: Date.now()
      }),
      {
        expirationTtl: 86400
      }
    );

    await env.AUTH_KV.delete(
      `admin_challenge:${challenge}`
    );

    await ADMIN_LOG(
      env,
      telegramId,
      "LOGIN",
      {}
    );

    return J({
      success: true,
      token,
      admin: {
        telegram_id: telegramId,
        username:
          admin.username || "",
        role:
          admin.role || "ADMIN",
        permissions:
          admin.permissions || []
      }
    });
  }

  return J(
    {
      success: false,
      error: "Unknown auth action"
    },
    400
  );
}

async function SETUP_OWNER(
  request,
  env
) {
  const body =
    await BODY(request);

  const setupKey =
    String(
      body.setup_key ||
      body.key ||
      ""
    ).trim();

  if (
    !setupKey ||
    !env.ADMIN_SETUP_KEY ||
    setupKey !==
      String(env.ADMIN_SETUP_KEY)
  ) {
    return J(
      {
        success: false,
        error: "Invalid setup key"
      },
      403
    );
  }

  const telegramId =
    String(
      body.telegram_id ||
      body.telegramId ||
      ""
    ).trim();

  if (!telegramId) {
    return J(
      {
        success: false,
        error: "telegram_id required"
      },
      400
    );
  }

  const username =
    String(
      body.username ||
      "OWNER"
    );

  const loginCode =
    String(
      body.login_code ||
      body.code ||
      randomCode(6)
    );

  const admin = {
    telegram_id: telegramId,
    username,
    role: "OWNER",
    permissions:
      OWNER_PERMISSIONS,
    login_code: loginCode,
    active: true,
    created_at:
      new Date().toISOString()
  };

  await saveAdmin(
    env,
    telegramId,
    admin
  );

  await ADMIN_LOG(
    env,
    telegramId,
    "SETUP_OWNER",
    {}
  );

  return J({
    success: true,
    message:
      "Owner created successfully",
    admin: {
      telegram_id: telegramId,
      username,
      role: "OWNER",
      permissions:
        OWNER_PERMISSIONS
    },
    login_code: loginCode
  });
}

async function TELEGRAM_START(
  request,
  env
) {
  const body =
    await BODY(request);

  const telegramId =
    String(
      body.telegram_id ||
      body.telegramId ||
      ""
    ).trim();

  if (!telegramId) {
    return J(
      {
        success: false,
        error: "telegram_id required"
      },
      400
    );
  }

  const admin =
    await getAdmin(
      env,
      telegramId
    );

  if (!admin) {
    return J(
      {
        success: false,
        error:
          "Telegram account is not an admin"
      },
      403
    );
  }

  const challenge =
    randomCode(6);

  await env.AUTH_KV.put(
    `admin_challenge:${challenge}`,
    JSON.stringify({
      telegram_id: telegramId,
      created_at: Date.now()
    }),
    {
      expirationTtl: 300
    }
  );

  return J({
    success: true,
    challenge,
    telegram_id: telegramId,
    role:
      admin.role || "ADMIN"
  });
}

async function TELEGRAM_STATUS(
  request,
  env
) {
  const telegramId =
    getTelegramId(request);

  if (!telegramId) {
    return J(
      {
        success: false,
        error: "Telegram ID required"
      },
      400
    );
  }

  const admin =
    await getAdmin(
      env,
      telegramId
    );

  return J({
    success: true,
    is_admin: !!admin,
    admin: admin
      ? {
          telegram_id:
            admin.telegram_id,
          username:
            admin.username || "",
          role:
            admin.role || "ADMIN",
          permissions:
            admin.permissions || [],
          active:
            admin.active !== false
        }
      : null
  });
}

async function TG(
  env,
  method,
  payload
) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    return {
      ok: false,
      error:
        "TELEGRAM_BOT_TOKEN not configured"
    };
  }

  const response =
    await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/json"
        },
        body:
          JSON.stringify(payload)
      }
    );

  try {
    return await response.json();
  } catch {
    return {
      ok: false,
      error: "Invalid Telegram response"
    };
  }
}

async function WEBHOOK(
  request,
  env
) {
  if (
    request.method !== "POST"
  ) {
    return J({
      success: true,
      message:
        "Telegram webhook online"
    });
  }

  const update =
    await BODY(request);

  const message =
    update?.message;

  if (!message) {
    return J({
      success: true
    });
  }

  const from =
    message.from;

  const telegramId =
    String(
      from?.id || ""
    );

  if (!telegramId) {
    return J({
      success: true
    });
  }

  const text =
    String(
      message.text || ""
    ).trim();

  if (
    text === "/start" ||
    text.startsWith("/start ")
  ) {
    const admin =
      await getAdmin(
        env,
        telegramId
      );

    if (!admin) {
      await TG(
        env,
        "sendMessage",
        {
          chat_id:
            message.chat.id,
          text:
            "شما دسترسی ادمین ندارید."
        }
      );

      return J({
        success: true
      });
    }

    const code =
      String(
        admin.login_code ||
        randomCode(6)
      );

    if (!admin.login_code) {
      admin.login_code = code;

      await saveAdmin(
        env,
        telegramId,
        admin
      );
    }

    await TG(
      env,
      "sendMessage",
      {
        chat_id:
          message.chat.id,
        text:
          `Titan Online Admin\n\nLogin Code: ${code}\n\nRole: ${admin.role}`
      }
    );

    return J({
      success: true
    });
  }

  if (
    text === "/status"
  ) {
    const admin =
      await getAdmin(
        env,
        telegramId
      );

    await TG(
      env,
      "sendMessage",
      {
        chat_id:
          message.chat.id,
        text: admin
          ? `Admin: YES\nRole: ${admin.role}`
          : "Admin: NO"
      }
    );

    return J({
      success: true
    });
  }

  return J({
    success: true
  });
}

async function ADMIN_PLAYERS(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (!auth.ok) {
    return auth.response;
  }

  const url =
    new URL(request.url);

  const search =
    url.searchParams.get(
      "search"
    );

  const limit =
    Math.min(
      Math.max(
        Number(
          url.searchParams.get(
            "limit"
          ) || 100
        ),
        1
      ),
      500
    );

  let result;

  if (search) {
    const value =
      `%${search}%`;

    result =
      await env.DB.prepare(`
        SELECT
          id,
          username,
          telegram_id,
          country_id,
          created_at,
          last_login
        FROM players
        WHERE
          username LIKE ?
          OR telegram_id LIKE ?
        ORDER BY id DESC
        LIMIT ?
      `)
        .bind(
          value,
          value,
          limit
        )
        .all();
  } else {
    result =
      await env.DB.prepare(`
        SELECT
          id,
          username,
          telegram_id,
          country_id,
          created_at,
          last_login
        FROM players
        ORDER BY id DESC
        LIMIT ?
      `)
        .bind(limit)
        .all();
  }

  return J({
    success: true,
    players:
      result.results || []
  });
}

async function ADMIN_PLAYER(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (!auth.ok) {
    return auth.response;
  }

  if (!playerId) {
    return J(
      {
        success: false,
        error: "Player ID required"
      },
      400
    );
  }

  const player =
    await env.DB.prepare(`
      SELECT *
      FROM players
      WHERE id = ?
      LIMIT 1
    `)
      .bind(playerId)
      .first();

  if (!player) {
    return J(
      {
        success: false,
        error: "Player not found"
      },
      404
    );
  }

  let wallet = null;
  let army = null;
  let inventory = [];

  try {
    wallet =
      await env.DB.prepare(`
        SELECT *
        FROM player_wallets
        WHERE player_id = ?
        LIMIT 1
      `)
        .bind(playerId)
        .first();
  } catch {
  }

  try {
    army =
      await env.DB.prepare(`
        SELECT *
        FROM tw_army
        WHERE player_id = ?
        LIMIT 1
      `)
        .bind(playerId)
        .first();
  } catch {
  }

  try {
    const inv =
      await env.DB.prepare(`
        SELECT
          i.*,
          s.name,
          s.price
        FROM tw_inventory i
        LEFT JOIN tw_store_items s
          ON s.id = i.item_id
        WHERE i.player_id = ?
        ORDER BY i.item_id
      `)
        .bind(playerId)
        .all();

    inventory =
      inv.results || [];
  } catch {
  }

  return J({
    success: true,
    player,
    wallet,
    army,
    inventory
  });
}

async function ADMIN_PLAYER_MONEY(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_MONEY"
    );

  if (!auth.ok) {
    return auth.response;
  }

  const body =
    await BODY(request);

  const amount =
    Number(
      body.amount
    );

  if (
    !Number.isFinite(amount) ||
    amount === 0
  ) {
    return J(
      {
        success: false,
        error: "Invalid amount"
      },
      400
    );
  }

  const player =
    await env.DB.prepare(`
      SELECT id, username
      FROM players
      WHERE id = ?
      LIMIT 1
    `)
      .bind(playerId)
      .first();

  if (!player) {
    return J(
      {
        success: false,
        error: "Player not found"
      },
      404
    );
  }

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS player_wallets (
      player_id INTEGER PRIMARY KEY,
      money INTEGER DEFAULT 0,
      gold INTEGER DEFAULT 0,
      diamonds INTEGER DEFAULT 0
    )
  `).run();

  const wallet =
    await env.DB.prepare(`
      SELECT *
      FROM player_wallets
      WHERE player_id = ?
      LIMIT 1
    `)
      .bind(playerId)
      .first();

  if (!wallet) {
    await env.DB.prepare(`
      INSERT INTO player_wallets
      (player_id, money, gold, diamonds)
      VALUES (?, ?, 0, 0)
    `)
      .bind(
        playerId,
        Math.max(
          0,
          Math.trunc(amount)
        )
      )
      .run();
  } else {
    const current =
      Number(
        wallet.money || 0
      );

    const next =
      current +
      Math.trunc(amount);

    await env.DB.prepare(`
      UPDATE player_wallets
      SET money = ?
      WHERE player_id = ?
    `)
      .bind(
        Math.max(0, next),
        playerId
      )
      .run();
  }

  await ADMIN_LOG(
    env,
    auth.context.admin
      .telegram_id,
    "PLAYER_MONEY",
    {
      player_id:
        Number(playerId),
      amount:
        Math.trunc(amount)
    }
  );

  const updated =
    await env.DB.prepare(`
      SELECT *
      FROM player_wallets
      WHERE player_id = ?
      LIMIT 1
    `)
      .bind(playerId)
      .first();

  return J({
    success: true,
    player,
    wallet: updated
  });
}

async function ADMIN_LIST(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env
    );

  if (!auth.ok) {
    return auth.response;
  }

  const list =
    await env.AUTH_KV.list({
      prefix: "admin:"
    });

  const admins = [];

  for (
    const key of list.keys || []
  ) {
    const telegramId =
      key.name.substring(
        "admin:".length
      );

    const admin =
      await getAdmin(
        env,
        telegramId
      );

    if (admin) {
      admins.push({
        telegram_id:
          telegramId,
        username:
          admin.username || "",
        role:
          admin.role || "ADMIN",
        permissions:
          admin.permissions || [],
        active:
          admin.active !== false,
        created_at:
          admin.created_at || null
      });
    }
  }

  return J({
    success: true,
    admins
  });
}

async function ADMIN_CREATE(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
 
async function HASH(value) {
  const data =
    new TextEncoder().encode(
      String(value)
    );

  const hash =
    await crypto.subtle.digest(
      "SHA-256",
      data
    );

  return Array.from(
    new Uint8Array(hash)
  )
    .map(
      x =>
        x.toString(16).padStart(2, "0")
    )
    .join("");
}

async function PARSE(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function TG(
  env,
  method,
  data = {}
) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error(
      "TELEGRAM_BOT_TOKEN is not configured"
    );
  }

  const response =
    await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
      {
        method: "POST",
        headers: {
          "content-type":
            "application/json"
        },
        body: JSON.stringify(data)
      }
    );

  return await response.json();
}

function OWNER(context) {
  return context?.role === "OWNER";
}

function HAS(
  context,
  permission
) {
  if (!context) {
    return false;
  }

  if (context.role === "OWNER") {
    return true;
  }

  return (
    Array.isArray(
      context.permissions
    ) &&
    context.permissions.includes(
      permission
    )
  );
}

async function AUDIT(
  db,
  context,
  action,
  targetType = "",
  targetId = "",
  details = {}
) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_admin_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT,
        role TEXT,
        action TEXT,
        target_type TEXT,
        target_id TEXT,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await db.prepare(`
      INSERT INTO tw_admin_logs
      (
        telegram_id,
        role,
        action,
        target_type,
        target_id,
        details
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      context?.telegram_id || "",
      context?.role || "",
      action,
      targetType,
      String(targetId || ""),
      JSON.stringify(details)
    ).run();

  } catch (e) {
    console.error(
      "AUDIT_ERROR",
      e
    );
  }
}

async function GET_AUTH_CONTEXT(
  request,
  env
) {
  const auth =
    request.headers.get(
      "Authorization"
    ) || "";

  let token = "";

  if (
    auth
      .toLowerCase()
      .startsWith("bearer ")
  ) {
    token =
      auth
        .slice(7)
        .trim();
  }

  const url =
    new URL(request.url);

  if (!token) {
    token =
      url.searchParams.get(
        "token"
      ) || "";
  }

  if (!token) {
    return null;
  }

  if (!env.AUTH_KV) {
    return null;
  }

  return await env.AUTH_KV.get(
    `admin_session:${token}`,
    "json"
  );
}

async function REQUIRE(
  request,
  env,
  permission = null
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return {
      error: J(
        {
          success: false,
          error:
            "احراز هویت لازم است"
        },
        401
      )
    };
  }

  if (
    permission &&
    !HAS(
      context,
      permission
    )
  ) {
    return {
      error: J(
        {
          success: false,
          error:
            "دسترسی کافی نیست"
        },
        403
      )
    };
  }

  return {
    context
  };
}

/* =========================================================
   AUTH
========================================================= */

async function AUTH(
  request,
  env
) {
  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  if (!telegramId) {
    return J(
      {
        success: false,
        error:
          "telegram_id is required"
      },
      400
    );
  }

  if (!env.AUTH_KV) {
    return J(
      {
        success: false,
        error:
          "AUTH_KV is not configured"
      },
      500
    );
  }

  const challenge =
    CHALLENGE();

  await env.AUTH_KV.put(
    `admin_challenge:${challenge}`,
    JSON.stringify({
      telegram_id:
        telegramId,
      created_at:
        Date.now()
    }),
    {
      expirationTtl: 600
    }
  );

  return J({
    success: true,
    challenge,
    expires_in: 600
  });
}

/* =========================================================
   OWNER SETUP
========================================================= */

async function SETUP_OWNER(
  request,
  env
) {
  const data =
    await PARSE(request);

  const setupKey =
    String(
      data.setup_key || ""
    );

  if (
    !env.ADMIN_SETUP_KEY ||
    setupKey !==
      env.ADMIN_SETUP_KEY
  ) {
    return J(
      {
        success: false,
        error:
          "invalid setup key"
      },
      403
    );
  }

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  if (!telegramId) {
    return J(
      {
        success: false,
        error:
          "telegram_id is required"
      },
      400
    );
  }

  if (!env.AUTH_KV) {
    return J(
      {
        success: false,
        error:
          "AUTH_KV is not configured"
      },
      500
    );
  }

  const permissions =
    [...PERMS];

  const admin = {
    telegram_id:
      telegramId,
    role: "OWNER",
    permissions,
    active: true,
    created_at: NOW()
  };

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(admin)
  );

  return J({
    success: true,
    message:
      "OWNER configured",
    admin
  });
}

/* =========================================================
   TELEGRAM START
========================================================= */

async function TELEGRAM_START(
  request,
  env
) {
  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  const challenge =
    String(
      data.challenge || ""
    ).trim();

  if (
    !telegramId ||
    !challenge
  ) {
    return J(
      {
        success: false,
        error:
          "telegram_id and challenge are required"
      },
      400
    );
  }

  if (!env.AUTH_KV) {
    return J(
      {
        success: false,
        error:
          "AUTH_KV is not configured"
      },
      500
    );
  }

  const stored =
    await env.AUTH_KV.get(
      `admin_challenge:${challenge}`,
      "json"
    );

  if (!stored) {
    return J(
      {
        success: false,
        error:
          "challenge expired"
      },
      401
    );
  }

  if (
    String(
      stored.telegram_id
    ) !== telegramId
  ) {
    return J(
      {
        success: false,
        error:
          "invalid challenge"
      },
      403
    );
  }

  const admin =
    await env.AUTH_KV.get(
      `admin:${telegramId}`,
      "json"
    );

  if (
    !admin ||
    admin.active === false
  ) {
    return J(
      {
        success: false,
        error:
          "admin access denied"
      },
      403
    );
  }

  const token =
    TOKEN();

  const session = {
    token,
    telegram_id:
      telegramId,
    role:
      admin.role,
    permissions:
      admin.permissions || [],
    created_at:
      NOW()
  };

  await env.AUTH_KV.put(
    `admin_session:${token}`,
    JSON.stringify(session),
    {
      expirationTtl: 86400
    }
  );

  await env.AUTH_KV.delete(
    `admin_challenge:${challenge}`
  );

  return J({
    success: true,
    authenticated: true,
    token,
    session
  });
}

/* =========================================================
   TELEGRAM STATUS
========================================================= */

async function TELEGRAM_STATUS(
  request,
  env
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return J({
      success: true,
      authenticated: false
    });
  }

  return J({
    success: true,
    authenticated: true,
    session: context
  });
}

/* =========================================================
   WEBHOOK
========================================================= */

async function WEBHOOK(
  request,
  env
) {
  const update =
    await request
      .json()
      .catch(() => null);

  if (!update) {
    return J(
      {
        success: false,
        error:
          "invalid telegram update"
      },
      400
    );
  }

  const message =
    update.message ||
    update.edited_message;

  if (!message) {
    return J({
      success: true,
      ignored: true
    });
  }

  const from =
    message.from;

  const telegramId =
    String(
      from?.id || ""
    );

  const text =
    String(
      message.text || ""
    ).trim();

  if (!telegramId) {
    return J({
      success: true,
      ignored: true
    });
  }

  if (
    text === "/start" ||
    text.startsWith("/start ")
  ) {
    const payload =
      text.split(" ")[1] || "";

    if (
      payload.startsWith(
        "admin_"
      )
    ) {
      const challenge =
        payload.slice(6);

      if (env.AUTH_KV) {
        const stored =
          await env.AUTH_KV.get(
            `admin_challenge:${challenge}`,
            "json"
          );

        if (
          stored &&
          String(
            stored.telegram_id
          ) === telegramId
        ) {
          const admin =
            await env.AUTH_KV.get(
              `admin:${telegramId}`,
              "json"
            );

          if (
            admin &&
            admin.active !== false
          ) {
            await TG(
              env,
              "sendMessage",
              {
                chat_id:
                  message.chat.id,
                text:
                  "احراز هویت مدیر انجام شد. حالا به پنل برگردید."
              }
            );

            return J({
              success: true,
              authenticated:
                true
            });
          }
        }
      }
    }
  }

  return J({
    success: true,
    processed: true
  });
}

export const adminTelegramWebhook =
  WEBHOOK;

/* =========================================================
   PLAYERS
========================================================= */

async function ADMIN_PLAYERS(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (auth.error) {
    return auth.error;
  }

  const url =
    new URL(request.url);

  const limit =
    Math.min(
      Math.max(
        Number(
          url.searchParams.get(
            "limit"
          ) || 50
        ),
        1
      ),
      200
    );

  const search =
    String(
      url.searchParams.get(
        "search"
      ) || ""
    ).trim();

  let result;

  if (search) {
    const like =
      `%${search}%`;

    result =
      await env.DB.prepare(`
        SELECT *
        FROM players
        WHERE
          username LIKE ?
          OR telegram_id LIKE ?
        ORDER BY id DESC
        LIMIT ?
      `).bind(
        like,
        like,
        limit
      ).all();

  } else {
    result =
      await env.DB.prepare(`
        SELECT *
        FROM players
        ORDER BY id DESC
        LIMIT ?
      `).bind(
        limit
      ).all();
  }

  return J({
    success: true,
    players:
      result.results || []
  });
}

/* =========================================================
   PLAYER
========================================================= */

async function ADMIN_PLAYER(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (auth.error) {
    return auth.error;
  }

  const player =
    await env.DB.prepare(`
      SELECT *
      FROM players
      WHERE id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  if (!player) {
    return J(
      {
        success: false,
        error:
          "player not found"
      },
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

  let wallet = null;

  try {
    wallet =
      await env.DB.prepare(`
        SELECT *
        FROM player_wallets
        WHERE player_id = ?
        LIMIT 1
      `).bind(
        playerId
      ).first();
  } catch {}

  let army = null;

  try {
    army =
      await env.DB.prepare(`
        SELECT *
        FROM tw_army
        WHERE player_id = ?
        LIMIT 1
      `).bind(
        playerId
      ).first();
  } catch {}

  return J({
    success: true,
    player,
    country,
    wallet,
    army
  });
}

/* =========================================================
   PLAYER MONEY
========================================================= */

async function ADMIN_PLAYER_MONEY(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_MONEY"
    );

  if (auth.error) {
    return auth.error;
  }

  const data =
    await PARSE(request);

  const amount =
    Number(data.amount);

  if (
    !Number.isFinite(amount) ||
    !Number.isInteger(amount)
  ) {
    return J(
      {
        success: false,
        error:
          "invalid amount"
      },
      400
    );
  }

  const player =
    await env.DB.prepare(`
      SELECT *
      FROM players
      WHERE id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  if (!player) {
    return J(
      {
        success: false,
        error:
          "player not found"
      },
      404
    );
  }

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS player_wallets (
      player_id INTEGER PRIMARY KEY,
      money INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  await env.DB.prepare(`
    INSERT INTO player_wallets
    (
      player_id,
      money
    )
    VALUES (?, ?)
    ON CONFLICT(player_id)
    DO UPDATE SET
      money =
        player_wallets.money +
        excluded.money,
      updated_at =
        CURRENT_TIMESTAMP
  `).bind(
    playerId,
    amount
  ).run();

  await AUDIT(
    env.DB,
    auth.context,
    "PLAYER_MONEY",
    "player",
    playerId,
    {
      amount
    }
  );

  const wallet =
    await env.DB.prepare(`
      SELECT *
      FROM player_wallets
      WHERE player_id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  return J({
    success: true,
    wallet
  });
}

/* =========================================================
   ADMIN LIST
========================================================= */

async function ADMIN_LIST(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!env.AUTH_KV) {
    return J(
      {
        success: false,
        error:
          "AUTH_KV is not configured"
      },
      500
    );
  }

  const admins = [];

  try {
    const list =
      await env.AUTH_KV.list({
        prefix: "admin:"
      });

    for (
      const key of
        list.keys || []
    ) {
      const telegramId =
        key.name.substring(
          "admin:".length
        );

      const admin =
        await env.AUTH_KV.get(
          key.name,
          "json"
        );

      if (admin) {
        admins.push({
          ...admin,
          telegram_id:
            admin.telegram_id ||
            telegramId
        });
      }
    }

  } catch (e) {
    console.error(
      "ADMIN_LIST_ERROR",
      e
    );
  }

  return J({
    success: true,
    admins
  });
}

/* =========================================================
   CREATE ADMIN
========================================================= */

async function ADMIN_CREATE(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
    return J(
      {
        success: false,
        error:
          "OWNER permission required"
      },
      403
    );
  }

  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  const role =
    String(
      data.role || "ADMIN"
    ).toUpperCase();

  let permissions =
    Array.isArray(
      data.permissions
    )
      ? data.permissions.filter(
          p => PERMS.includes(p)
        )
      : [...PERMS];

  if (!telegramId) {
    return J(
      {
        success: false,
        error:
          "telegram_id is required"
      },
      400
    );
  }

  if (
    role !== "ADMIN" &&
    role !== "OWNER"
  ) {
    return J(
      {
        success: false,
        error:
          "invalid role"
      },
      400
    );
  }

  if (role === "OWNER") {
    permissions =
      [...PERMS];
  }

  const record = {
    telegram_id:
      telegramId,
    role,
    permissions,
    active: true,
    created_at: NOW()
  };

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(record)
  );

  await AUDIT(
    env.DB,
    auth.context,
    "CREATE_ADMIN",
    "admin",
    telegramId,
    {
      role,
      permissions
    }
  );

  return J({
    success: true,
    admin: record
  });
}

/* =========================================================
   UPDATE ADMIN
========================================================= */

async function ADMIN_UPDATE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
    return J(
      {
        success: false,
        error:
          "OWNER permission required"
      },
      403
    );
  }

  const existing =
    await env.AUTH_KV.get(
      `admin:${telegramId}`,
      "json"
    );

  if (!existing) {
    return J(
      {
        success: false,
        error:
          "admin not found"
      },
      404
    );
  }

  const data =
    await PARSE(request);

  const updated = {
    ...existing
  };

  if (data.role) {
    const role =
      String(
        data.role
      ).toUpperCase();

    if (
      role !== "ADMIN" &&
      role !== "OWNER"
    ) {
      return J(
        {
          success: false,
          error:
            "invalid role"
        },
        400
      );
    }

    updated.role =
      role;
  }

  if (
    Array.isArray(
      data.permissions
    )
  ) {
    updated.permissions =
      data.permissions.filter(
        p => PERMS.includes(p)
      );
  }

  if (
    data.active !== undefined
  ) {
    updated.active =
      Boolean(data.active);
  }

  if (
    updated.role === "OWNER"
  ) {
    updated.permissions =
      [...PERMS];
  }

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(updated)
  );

  await AUDIT(
    env.DB,
    auth.context,
    "UPDATE_ADMIN",
    "admin",
    telegramId,
    updated
  );

  return J({
    success: true,
    admin: updated
  });
}

/* =========================================================
   DELETE ADMIN
========================================================= */

async function ADMIN_DELETE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
  const data = new TextEncoder().encode(
    String(value)
  );

  const hash =
    await crypto.subtle.digest(
      "SHA-256",
      data
    );

  return Array.from(
    new Uint8Array(hash)
  )
    .map(
      x => x.toString(16).padStart(2, "0")
    )
    .join("");
}

async function PARSE(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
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

function OWNER(context) {
  return context?.role === "OWNER";
}

function HAS(context, permission) {
  if (!context) return false;

  if (context.role === "OWNER") {
    return true;
  }

  return Array.isArray(context.permissions) &&
    context.permissions.includes(permission);
}

async function AUDIT(
  db,
  context,
  action,
  targetType = "",
  targetId = "",
  details = {}
) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_admin_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT,
        role TEXT,
        action TEXT,
        target_type TEXT,
        target_id TEXT,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await db.prepare(`
      INSERT INTO tw_admin_logs
      (
        telegram_id,
        role,
        action,
        target_type,
        target_id,
        details
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      context?.telegram_id || "",
      context?.role || "",
      action,
      targetType,
      String(targetId || ""),
      JSON.stringify(details)
    ).run();

  } catch (e) {
    console.error(
      "AUDIT_ERROR",
      e
    );
  }
}

async function GET_AUTH_CONTEXT(
  request,
  env
) {
  const auth =
    request.headers.get(
      "Authorization"
    ) || "";

  let token = "";

  if (
    auth.toLowerCase()
      .startsWith("bearer ")
  ) {
    token = auth.slice(7).trim();
  }

  const url =
    new URL(request.url);

  if (!token) {
    token =
      url.searchParams.get(
        "token"
      ) || "";
  }

  if (!token) {
    return null;
  }

  if (!env.AUTH_KV) {
    return null;
  }

  return await env.AUTH_KV.get(
    `admin_session:${token}`,
    "json"
  );
}

async function REQUIRE(
  request,
  env,
  permission = null
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return {
      error: J({
        success: false,
        error: "احراز هویت لازم است"
      }, 401)
    };
  }

  if (
    permission &&
    !HAS(context, permission)
  ) {
    return {
      error: J({
        success: false,
        error: "دسترسی کافی نیست"
      }, 403)
    };
  }

  return {
    context
  };
}

/* =========================================================
   AUTH
========================================================= */

async function AUTH(request, env) {
  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  if (!telegramId) {
    return J({
      success: false,
      error: "telegram_id is required"
    }, 400);
  }

  if (!env.AUTH_KV) {
    return J({
      success: false,
      error: "AUTH_KV is not configured"
    }, 500);
  }

  const challenge =
    CHALLENGE();

  await env.AUTH_KV.put(
    `admin_challenge:${challenge}`,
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
    challenge,
    expires_in: 600
  });
}

/* =========================================================
   OWNER SETUP
========================================================= */

async function SETUP_OWNER(
  request,
  env
) {
  const data =
    await PARSE(request);

  const setupKey =
    String(
      data.setup_key || ""
    );

  if (
    !env.ADMIN_SETUP_KEY ||
    setupKey !== env.ADMIN_SETUP_KEY
  ) {
    return J({
      success: false,
      error: "invalid setup key"
    }, 403);
  }

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  if (!telegramId) {
    return J({
      success: false,
      error: "telegram_id is required"
    }, 400);
  }

  if (!env.AUTH_KV) {
    return J({
      success: false,
      error: "AUTH_KV is not configured"
    }, 500);
  }

  const permissions =
    [...PERMS];

  const admin = {
    telegram_id: telegramId,
    role: "OWNER",
    permissions,
    active: true,
    created_at: NOW()
  };

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(admin)
  );

  return J({
    success: true,
    message: "OWNER configured",
    admin
  });
}

/* =========================================================
   TELEGRAM START
========================================================= */

async function TELEGRAM_START(
  request,
  env
) {
  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  const challenge =
    String(
      data.challenge || ""
    ).trim();

  if (
    !telegramId ||
    !challenge
  ) {
    return J({
      success: false,
      error:
        "telegram_id and challenge are required"
    }, 400);
  }

  if (!env.AUTH_KV) {
    return J({
      success: false,
      error: "AUTH_KV is not configured"
    }, 500);
  }

  const stored =
    await env.AUTH_KV.get(
      `admin_challenge:${challenge}`,
      "json"
    );

  if (!stored) {
    return J({
      success: false,
      error: "challenge expired"
    }, 401);
  }

  if (
    String(stored.telegram_id) !==
    telegramId
  ) {
    return J({
      success: false,
      error: "invalid challenge"
    }, 403);
  }

  const admin =
    await env.AUTH_KV.get(
      `admin:${telegramId}`,
      "json"
    );

  if (
    !admin ||
    admin.active === false
  ) {
    return J({
      success: false,
      error: "admin access denied"
    }, 403);
  }

  const token =
    TOKEN();

  const session = {
    token,
    telegram_id: telegramId,
    role: admin.role,
    permissions:
      admin.permissions || [],
    created_at: NOW()
  };

  await env.AUTH_KV.put(
    `admin_session:${token}`,
    JSON.stringify(session),
    {
      expirationTtl: 86400
    }
  );

  await env.AUTH_KV.delete(
    `admin_challenge:${challenge}`
  );

  return J({
    success: true,
    authenticated: true,
    token,
    session
  });
}

/* =========================================================
   TELEGRAM STATUS
========================================================= */

async function TELEGRAM_STATUS(
  request,
  env
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return J({
      success: true,
      authenticated: false
    });
  }

  return J({
    success: true,
    authenticated: true,
    session: context
  });
}

/* =========================================================
   WEBHOOK
========================================================= */

async function WEBHOOK(
  request,
  env
) {
  const update =
    await request
      .json()
      .catch(() => null);

  if (!update) {
    return J({
      success: false,
      error: "invalid telegram update"
    }, 400);
  }

  const message =
    update.message ||
    update.edited_message;

  if (!message) {
    return J({
      success: true,
      ignored: true
    });
  }

  const from =
    message.from;

  const telegramId =
    String(
      from?.id || ""
    );

  const text =
    String(
      message.text || ""
    ).trim();

  if (!telegramId) {
    return J({
      success: true,
      ignored: true
    });
  }

  if (
    text === "/start" ||
    text.startsWith("/start ")
  ) {
    const payload =
      text.split(" ")[1] || "";

    if (
      payload.startsWith("admin_")
    ) {
      const challenge =
        payload.slice(6);

      if (env.AUTH_KV) {
        const stored =
          await env.AUTH_KV.get(
            `admin_challenge:${challenge}`,
            "json"
          );

        if (
          stored &&
          String(stored.telegram_id) ===
          telegramId
        ) {
          const admin =
            await env.AUTH_KV.get(
              `admin:${telegramId}`,
              "json"
            );

          if (
            admin &&
            admin.active !== false
          ) {
            await TG(
              env,
              "sendMessage",
              {
                chat_id:
                  message.chat.id,
                text:
                  "احراز هویت مدیر انجام شد. حالا به پنل برگردید."
              }
            );

            return J({
              success: true,
              authenticated: true
            });
          }
        }
      }
    }
  }

  return J({
    success: true,
    processed: true
  });
}

export const adminTelegramWebhook =
  WEBHOOK;

/* =========================================================
   PLAYERS
========================================================= */

async function ADMIN_PLAYERS(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (auth.error) {
    return auth.error;
  }

  const url =
    new URL(request.url);

  const limit =
    Math.min(
      Math.max(
        Number(
          url.searchParams.get(
            "limit"
          ) || 50
        ),
        1
      ),
      200
    );

  const search =
    String(
      url.searchParams.get(
        "search"
      ) || ""
    ).trim();

  let result;

  if (search) {
    const like =
      `%${search}%`;

    result =
      await env.DB.prepare(`
        SELECT *
        FROM players
        WHERE
          username LIKE ?
          OR telegram_id LIKE ?
        ORDER BY id DESC
        LIMIT ?
      `).bind(
        like,
        like,
        limit
      ).all();

  } else {
    result =
      await env.DB.prepare(`
        SELECT *
        FROM players
        ORDER BY id DESC
        LIMIT ?
      `).bind(
        limit
      ).all();
  }

  return J({
    success: true,
    players:
      result.results || []
  });
}

/* =========================================================
   PLAYER
========================================================= */

async function ADMIN_PLAYER(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_PLAYERS"
    );

  if (auth.error) {
    return auth.error;
  }

  const player =
    await env.DB.prepare(`
      SELECT *
      FROM players
      WHERE id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  if (!player) {
    return J({
      success: false,
      error: "player not found"
    }, 404);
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

  let wallet = null;

  try {
    wallet =
      await env.DB.prepare(`
        SELECT *
        FROM player_wallets
        WHERE player_id = ?
        LIMIT 1
      `).bind(
        playerId
      ).first();
  } catch {}

  let army = null;

  try {
    army =
      await env.DB.prepare(`
        SELECT *
        FROM tw_army
        WHERE player_id = ?
        LIMIT 1
      `).bind(
        playerId
      ).first();
  } catch {}

  return J({
    success: true,
    player,
    country,
    wallet,
    army
  });
}

/* =========================================================
   PLAYER MONEY
========================================================= */

async function ADMIN_PLAYER_MONEY(
  request,
  env,
  playerId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_MONEY"
    );

  if (auth.error) {
    return auth.error;
  }

  const data =
    await PARSE(request);

  const amount =
    Number(data.amount);

  if (
    !Number.isFinite(amount) ||
    !Number.isInteger(amount)
  ) {
    return J({
      success: false,
      error: "invalid amount"
    }, 400);
  }

  const player =
    await env.DB.prepare(`
      SELECT *
      FROM players
      WHERE id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  if (!player) {
    return J({
      success: false,
      error: "player not found"
    }, 404);
  }

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS player_wallets (
      player_id INTEGER PRIMARY KEY,
      money INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  await env.DB.prepare(`
    INSERT INTO player_wallets
    (
      player_id,
      money
    )
    VALUES (?, ?)
    ON CONFLICT(player_id)
    DO UPDATE SET
      money = player_wallets.money + excluded.money,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    playerId,
    amount
  ).run();

  await AUDIT(
    env.DB,
    auth.context,
    "PLAYER_MONEY",
    "player",
    playerId,
    {
      amount
    }
  );

  const wallet =
    await env.DB.prepare(`
      SELECT *
      FROM player_wallets
      WHERE player_id = ?
      LIMIT 1
    `).bind(
      playerId
    ).first();

  return J({
    success: true,
    wallet
  });
}

/* =========================================================
   ADMIN LIST
========================================================= */

async function ADMIN_LIST(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!env.AUTH_KV) {
    return J({
      success: false,
      error: "AUTH_KV is not configured"
    }, 500);
  }

  const list = [];

  try {
    const result =
      await env.DB.prepare(`
        SELECT
          telegram_id,
          role,
          active,
          created_at
        FROM tw_admins
        ORDER BY id DESC
      `).all();

    for (
      const row of
      result.results || []
    ) {
      list.push(row);
    }

  } catch {
    return J({
      success: true,
      admins: list
    });
  }

  return J({
    success: true,
    admins: list
  });
}

/* =========================================================
   CREATE ADMIN
========================================================= */

async function ADMIN_CREATE(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
    return J({
      success: false,
      error: "OWNER permission required"
    }, 403);
  }

  const data =
    await PARSE(request);

  const telegramId =
    String(
      data.telegram_id || ""
    ).trim();

  const role =
    String(
      data.role || "ADMIN"
    ).toUpperCase();

  let permissions =
    Array.isArray(
      data.permissions
    )
      ? data.permissions.filter(
          p => PERMS.includes(p)
        )
      : [...PERMS];

  if (!telegramId) {
    return J({
      success: false,
      error: "telegram_id is required"
    }, 400);
  }

  if (
    role !== "ADMIN" &&
    role !== "OWNER"
  ) {
    return J({
      success: false,
      error: "invalid role"
    }, 400);
  }

  if (role === "OWNER") {
    permissions =
      [...PERMS];
  }

  const record = {
    telegram_id: telegramId,
    role,
    permissions,
    active: true,
    created_at: NOW()
  };

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(record)
  );

  await AUDIT(
    env.DB,
    auth.context,
    "CREATE_ADMIN",
    "admin",
    telegramId,
    {
      role,
      permissions
    }
  );

  return J({
    success: true,
    admin: record
  });
}

/* =========================================================
   UPDATE ADMIN
========================================================= */

async function ADMIN_UPDATE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
    return J({
      success: false,
      error: "OWNER permission required"
    }, 403);
  }

  const existing =
    await env.AUTH_KV.get(
      `admin:${telegramId}`,
      "json"
    );

  if (!existing) {
    return J({
      success: false,
      error: "admin not found"
    }, 404);
  }

  const data =
    await PARSE(request);

  const updated = {
    ...existing
  };

  if (data.role) {
    const role =
      String(
        data.role
      ).toUpperCase();

    if (
      role !== "ADMIN" &&
      role !== "OWNER"
    ) {
      return J({
        success: false,
        error: "invalid role"
      }, 400);
    }

    updated.role = role;
  }

  if (
    Array.isArray(
      data.permissions
    )
  ) {
    updated.permissions =
      data.permissions.filter(
        p => PERMS.includes(p)
      );
  }

  if (
    data.active !== undefined
  ) {
    updated.active =
      Boolean(data.active);
  }

  if (
    updated.role === "OWNER"
  ) {
    updated.permissions =
      [...PERMS];
  }

  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(updated)
  );

  await AUDIT(
    env.DB,
    auth.context,
    "UPDATE_ADMIN",
    "admin",
    telegramId,
    updated
  );

  return J({
    success: true,
    admin: updated
  });
}

/* =========================================================
   DELETE ADMIN
========================================================= */

async function ADMIN_DELETE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  if (!OWNER(auth.context)) {
    return J({
      success: false,
      error: "OWNER permission required"
    }, 403);
  }

  const existing =
    await env.AUTH_KV.get(
      `admin:${telegramId}`,
      "json"
    );

  if (!existing) {
    return J({
      success: false,
      error: "admin not found"
    }, 404);
  }

  if (
    existing.role === "OWNER"
  ) {
    return J({
      success: false,
      error: "OWNER cannot be deleted"
    }, 403);
  }

  await env.AUTH_KV.delete(
    `admin:${telegramId}`
  );

  await AUDIT(
    env.DB,
    auth.context,
    "DELETE_ADMIN",
    "admin",
    telegramId
  );

  return J({
    success: true,
    deleted: true
  });
}

/* =========================================================
   DASHBOARD
========================================================= */

async function DASHBOARD(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  let players = 0;
  let countries = 0;

  try {
    const row =
      await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM players
      `).first();

    players =
      Number(row?.count || 0);
  } catch {}

  try {
  const row =
    await env.DB.prepare(`
      SELECT COUNT(*) AS count
      FROM countries
      WHERE active = 1
    `).first();

  return J({
    success: true,
    count: Number(row?.count || 0)
  });

} catch (error) {
  return J({
    success: false,
    error: error?.message || "خطا در دریافت تعداد کشورها"
  }, 500);
  }
    }

  return J({
    success: true,
    dashboard: {
      players,
      countries
    }
  });
}

/* =========================================================
   LOGS
========================================================= */

async function LOGS(
  request,
  env
) {
  const auth =
    await REQUIRE(
      request,
      env,
      "MANAGE_SETTINGS"
    );

  if (auth.error) {
    return auth.error;
  }

  const url =
    new URL(request.url);

  const limit =
    Math.min(
      Math.max(
        Number(
          url.searchParams.get(
            "limit"
          ) || 100
        ),
        1
      ),
      500
    );

  try {
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS tw_admin_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT,
        role TEXT,
        action TEXT,
        target_type TEXT,
        target_id TEXT,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    const result =
      await env.DB.prepare(`
        SELECT *
        FROM tw_admin_logs
        ORDER BY id DESC
        LIMIT ?
      `).bind(
        limit
      ).all();

    return J({
      success: true,
      logs:
        result.results || []
    });

  } catch (error) {
    return J({
      success: false,
      error:
        error?.message ||
        "خطا در دریافت لاگ‌ها"
    }, 500);
  }
}

/* =========================================================
   ME
========================================================= */

async function ME(
  request,
  env
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return J({
      success: false,
      authenticated: false
    }, 401);
  }

  return J({
    success: true,
    authenticated: true,
    admin: context
  });
}

/* =========================================================
   LOGOUT
========================================================= */

async function LOGOUT(
  request,
  env
) {
  const context =
    await GET_AUTH_CONTEXT(
      request,
      env
    );

  if (!context) {
    return J({
      success: true,
      logged_out: true
    });
  }

  if (
    env.AUTH_KV &&
    context.token
  ) {
    await env.AUTH_KV.delete(
      `admin_session:${context.token}`
    );
  }

  return J({
    success: true,
    logged_out: true
  });
}

/* =========================================================
   ROUTER
========================================================= */

export async function admin(
  request,
  env
) {
  try {
    const url =
      new URL(request.url);

    const path =
      url.pathname;

    const method =
      request.method;

    /* OPTIONS */

    if (
      method === "OPTIONS"
    ) {
      return new Response(
        null,
        {
          status: 204,
          headers: HEADERS
        }
      );
    }

    /* =====================================================
       AUTH
    ===================================================== */

    if (
      path ===
        "/api/admin/auth" &&
      method === "POST"
    ) {
      return AUTH(
        request,
        env
      );
    }

    /* =====================================================
       OWNER SETUP
    ===================================================== */

    if (
      path ===
        "/api/admin/setup-owner" &&
      method === "POST"
    ) {
      return SETUP_OWNER(
        request,
        env
      );
    }

    /* =====================================================
       TELEGRAM AUTH
    ===================================================== */

    if (
      path ===
        "/api/admin/telegram/start" &&
      method === "POST"
    ) {
      return TELEGRAM_START(
        request,
        env
      );
    }

    if (
      path ===
        "/api/admin/telegram/status" &&
      method === "GET"
    ) {
      return TELEGRAM_STATUS(
        request,
        env
      );
    }

    /* =====================================================
       TELEGRAM WEBHOOK
    ===================================================== */

    if (
      (
        path ===
          "/api/admin/telegram/webhook" ||
        path ===
          "/api/telegram/webhook"
      ) &&
      method === "POST"
    ) {
      return WEBHOOK(
        request,
        env
      );
    }

    /* =====================================================
       PLAYERS
    ===================================================== */

    if (
      path ===
        "/api/admin/players" &&
      method === "GET"
    ) {
      return ADMIN_PLAYERS(
        request,
        env
      );
    }

    const playerMatch =
      path.match(
        /^\/api\/admin\/players\/(\d+)$/
      );

    if (
      playerMatch &&
      method === "GET"
    ) {
      return ADMIN_PLAYER(
        request,
        env,
        Number(
          playerMatch[1]
        )
      );
    }

    /* =====================================================
       PLAYER MONEY
    ===================================================== */

    const moneyMatch =
      path.match(
        /^\/api\/admin\/players\/(\d+)\/money$/
      );

    if (
      moneyMatch &&
      method === "POST"
    ) {
      return ADMIN_PLAYER_MONEY(
        request,
        env,
        Number(
          moneyMatch[1]
        )
      );
    }

    /* =====================================================
       ADMIN LIST
    ===================================================== */

    if (
      path ===
        "/api/admin/admins" &&
      method === "GET"
    ) {
      return ADMIN_LIST(
        request,
        env
      );
    }

    /* =====================================================
       CREATE ADMIN
    ===================================================== */

    if (
      path ===
        "/api/admin/admins" &&
      method === "POST"
    ) {
      return ADMIN_CREATE(
        request,
        env
      );
    }

    /* =====================================================
       UPDATE / DELETE ADMIN
    ===================================================== */

    const adminMatch =
      path.match(
        /^\/api\/admin\/admins\/([^/]+)$/
      );

    if (
      adminMatch &&
      method === "PUT"
    ) {
      return ADMIN_UPDATE(
        request,
        env,
        decodeURIComponent(
          adminMatch[1]
        )
      );
    }

    if (
      adminMatch &&
      method === "DELETE"
    ) {
      return ADMIN_DELETE(
        request,
        env,
        decodeURIComponent(
          adminMatch[1]
        )
      );
    }

    /* =====================================================
       DASHBOARD
    ===================================================== */

    if (
      path ===
        "/api/admin/dashboard" &&
      method === "GET"
    ) {
      return DASHBOARD(
        request,
        env
      );
    }

    /* =====================================================
       LOGS
    ===================================================== */

    if (
      path ===
        "/api/admin/logs" &&
      method === "GET"
    ) {
      return LOGS(
        request,
        env
      );
    }

    /* =====================================================
       ME
    ===================================================== */

    if (
      path ===
        "/api/admin/me" &&
      method === "GET"
    ) {
      return ME(
        request,
        env
      );
    }

    /* =====================================================
       LOGOUT
    ===================================================== */

    if (
      path ===
        "/api/admin/logout" &&
      method === "POST"
    ) {
      return LOGOUT(
        request,
        env
      );
    }

    /* =====================================================
       NOT FOUND
    ===================================================== */

    return J({
      success: false,
      error:
        "Admin route not found",
      path
    }, 404);

  } catch (error) {
    console.error(
      "ADMIN_ERROR:",
      error
    );

    return J({
      success: false,
      error:
        error?.message ||
        "Internal server error"
    }, 500);
  }
}
