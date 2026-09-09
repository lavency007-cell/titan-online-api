const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Admin-Token, X-Telegram-Id",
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

async function BODY(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function getToken(request) {
  const authorization =
    request.headers.get("Authorization");

  if (authorization) {
    if (authorization.startsWith("Bearer ")) {
      return authorization.slice(7).trim();
    }

    return authorization.trim();
  }

  return (
    request.headers.get("X-Admin-Token") ||
    ""
  ).trim();
}

function getTelegramId(request) {
  return (
    request.headers.get("X-Telegram-Id") ||
    ""
  ).trim();
}

function randomString(length = 48) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  let result = "";

  for (let i = 0; i < length; i++) {
    result +=
      chars[
        Math.floor(
          Math.random() * chars.length
        )
      ];
  }

  return result;
}

function randomCode(length = 6) {
  const chars = "0123456789";

  let result = "";

  for (let i = 0; i < length; i++) {
    result +=
      chars[
        Math.floor(
          Math.random() * chars.length
        )
      ];
  }

  return result;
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

async function getAdmin(env, telegramId) {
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
  admin
) {
  await env.AUTH_KV.put(
    `admin:${telegramId}`,
    JSON.stringify(admin)
  );
}

async function createAdminSession(
  env,
  telegramId,
  role
) {
  const token =
    randomString(48);

  await env.AUTH_KV.put(
    `admin_session:${token}`,
    JSON.stringify({
      telegram_id:
        String(telegramId),
      role:
        String(role || "ADMIN"),
      created_at:
        new Date().toISOString()
    }),
    {
      expirationTtl: 86400
    }
  );

  return token;
}

async function getAuthContext(
  request,
  env
) {
  const token =
    getToken(request);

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

  let sessionData;

  try {
    sessionData =
      JSON.parse(session);
  } catch {
    return {
      authenticated: false,
      admin: null,
      token
    };
  }

  const telegramId =
    String(
      sessionData.telegram_id || ""
    );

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

  if (admin.active === false) {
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
    await getAuthContext(
      request,
      env
    );

  if (!context.authenticated) {
    return {
      ok: false,
      response: J(
        {
          success: false,
          error:
            "Admin authentication required"
        },
        401
      )
    };
  }

  if (
    context.admin.role ===
    "OWNER"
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
        context.admin.permissions
      ) &&
      context.admin.permissions.includes(
        permission
      )
    )
  ) {
    return {
      ok: false,
      response: J(
        {
          success: false,
          error:
            "Permission denied"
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
      (
        telegram_id,
        action,
        details
      )
      VALUES (?, ?, ?)
    `)
      .bind(
        String(
          telegramId || ""
        ),
        String(
          action || ""
        ),
        JSON.stringify(
          details || {}
        )
      )
      .run();
  } catch {
  }
}

async function AUTH(
  request,
  env
) {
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
          error:
            "telegram_id required"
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
            "Admin not found"
        },
        404
      );
    }

    if (admin.active === false) {
      return J(
        {
          success: false,
          error:
            "Admin account disabled"
        },
        403
      );
    }

    const challenge =
      randomCode(6);

    await env.AUTH_KV.put(
      `admin_challenge:${challenge}`,
      JSON.stringify({
        telegram_id:
          telegramId,
        created_at:
          Date.now()
      }),
      {
        expirationTtl: 300
      }
    );

    return J({
      success: true,
      challenge,
      telegram_id:
        telegramId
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

    const rawChallenge =
      await env.AUTH_KV.get(
        `admin_challenge:${challenge}`
      );

    if (!rawChallenge) {
      return J(
        {
          success: false,
          error:
            "Challenge expired"
        },
        400
      );
    }

    let challengeData;

    try {
      challengeData =
        JSON.parse(
          rawChallenge
        );
    } catch {
      return J(
        {
          success: false,
          error:
            "Invalid challenge"
        },
        400
      );
    }

    const telegramId =
      String(
        challengeData.telegram_id ||
        ""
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
          error:
            "Admin not found"
        },
        404
      );
    }

    if (admin.active === false) {
      return J(
        {
          success: false,
          error:
            "Admin account disabled"
        },
        403
      );
    }

    const loginCode =
      String(
        admin.login_code ||
        ""
      );

    if (
      !loginCode ||
      code !== loginCode
    ) {
      return J(
        {
          success: false,
          error:
            "Invalid code"
        },
        401
      );
    }

    const token =
      await createAdminSession(
        env,
        telegramId,
        admin.role
      );

    await env.AUTH_KV.delete(
      `admin_challenge:${challenge}`
    );

    await ADMIN_LOG(
      env,
      telegramId,
      "LOGIN"
    );

    return J({
      success: true,
      token,
      admin: {
        telegram_id:
          telegramId,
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
      error:
        "Unknown auth action"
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
    !env.ADMIN_SETUP_KEY ||
    setupKey !==
      String(env.ADMIN_SETUP_KEY)
  ) {
    return J(
      {
        success: false,
        error:
          "Invalid setup key"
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
        error:
          "telegram_id required"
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
    telegram_id:
      telegramId,
    username,
    role: "OWNER",
    permissions:
      OWNER_PERMISSIONS,
    login_code:
      loginCode,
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
    "SETUP_OWNER"
  );

  return J({
    success: true,
    message:
      "Owner created successfully",
    admin: {
      telegram_id:
        telegramId,
      username,
      role: "OWNER",
      permissions:
        OWNER_PERMISSIONS
    },
    login_code:
      loginCode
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
        error:
          "telegram_id required"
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

  if (admin.active === false) {
    return J(
      {
        success: false,
        error:
          "Admin account disabled"
      },
      403
    );
  }

  const challenge =
    randomCode(6);

  await env.AUTH_KV.put(
    `admin_challenge:${challenge}`,
    JSON.stringify({
      telegram_id:
        telegramId,
      created_at:
        Date.now()
    }),
    {
      expirationTtl: 300
    }
  );

  return J({
    success: true,
    challenge,
    telegram_id:
      telegramId,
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
        error:
          "Telegram ID required"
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
    is_admin:
      !!admin,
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
  if (
    !env.TELEGRAM_BOT_TOKEN
  ) {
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
      error:
        "Invalid Telegram response"
    };
  }
}

async function WEBHOOK(
  request,
  env
) {
  if (
    request.method !==
    "POST"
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

  const telegramId =
    String(
      message?.from?.id || ""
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

    if (admin.active === false) {
      await TG(
        env,
        "sendMessage",
        {
          chat_id:
            message.chat.id,
          text:
            "حساب ادمین شما غیرفعال است."
        }
      );

      return J({
        success: true
      });
    }

    if (!admin.login_code) {
      admin.login_code =
        randomCode(6);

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
          `Titan Online Admin\n\nLogin Code: ${admin.login_code}\n\nRole: ${admin.role}`
      }
    );

    return J({
      success: true
    });
  }

  if (text === "/status") {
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
          ? `Admin: YES\nRole: ${admin.role}\nActive: ${admin.active !== false}`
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
        error:
          "Player not found"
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
    const result =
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
      result.results || [];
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
    Number(body.amount);

  if (
    !Number.isFinite(amount) ||
    amount === 0
  ) {
    return J(
      {
        success: false,
        error:
          "Invalid amount"
      },
      400
    );
  }

  const player =
    await env.DB.prepare(`
      SELECT
        id,
        username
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
        error:
          "Player not found"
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
      (
        player_id,
        money,
        gold,
        diamonds
      )
      VALUES (?, ?, 0, 0)
    `)
      .bind(
        playerId,
        Math.trunc(amount)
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
    auth.context.admin.telegram_id,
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
      key.name.slice(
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
      env
    );

  if (!auth.ok) {
    return auth.response;
  }

  if (
    auth.context.admin.role !==
    "OWNER"
  ) {
    return J(
      {
        success: false,
        error:
          "Only OWNER can create admins"
      },
      403
    );
  }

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
        error:
          "telegram_id required"
      },
      400
    );
  }

  const existing =
    await getAdmin(
      env,
      telegramId
    );

  if (existing) {
    return J(
      {
        success: false,
        error:
          "Admin already exists"
      },
      409
    );
  }

  const permissions =
    Array.isArray(
      body.permissions
    )
      ? body.permissions.filter(
          permission =>
            PERMS.includes(
              permission
            )
        )
      : [];

  const admin = {
    telegram_id:
      telegramId,
    username:
      String(
        body.username ||
        telegramId
      ),
    role: "ADMIN",
    permissions,
    login_code:
      String(
        body.login_code ||
        body.code ||
        randomCode(6)
      ),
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
    auth.context.admin.telegram_id,
    "ADMIN_CREATE",
    {
      telegram_id:
        telegramId
    }
  );

  return J({
    success: true,
    admin: {
      telegram_id:
        telegramId,
      username:
        admin.username,
      role:
        admin.role,
      permissions:
        admin.permissions
    },
    login_code:
      admin.login_code
  });
}

async function ADMIN_UPDATE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env
    );

  if (!auth.ok) {
    return auth.response;
  }

  if (
    auth.context.admin.role !==
    "OWNER"
  ) {
    return J(
      {
        success: false,
        error:
          "Only OWNER can update admins"
      },
      403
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
          "Admin not found"
      },
      404
    );
  }

  const body =
    await BODY(request);

  if (
    body.username !==
    undefined
  ) {
    admin.username =
      String(
        body.username
      );
  }

  if (
    Array.isArray(
      body.permissions
    )
  ) {
    admin.permissions =
      body.permissions.filter(
        permission =>
          PERMS.includes(
            permission
          )
      );
  }

  if (
    body.active !==
    undefined
  ) {
    admin.active =
      Boolean(
        body.active
      );
  }

  if (
    body.login_code ||
    body.code
  ) {
    admin.login_code =
      String(
        body.login_code ||
        body.code
      );
  }

  admin.updated_at =
    new Date().toISOString();

  await saveAdmin(
    env,
    telegramId,
    admin
  );

  await ADMIN_LOG(
    env,
    auth.context.admin.telegram_id,
    "ADMIN_UPDATE",
    {
      telegram_id:
        telegramId
    }
  );

  return J({
    success: true,
    admin
  });
}

async function ADMIN_DELETE(
  request,
  env,
  telegramId
) {
  const auth =
    await REQUIRE(
      request,
      env
    );

  if (!auth.ok) {
    return auth.response;
  }

  if (
    auth.context.admin.role !==
    "OWNER"
  ) {
    return J(
      {
        success: false,
        error:
          "Only OWNER can delete admins"
      },
      403
    );
  }

  if (
    String(
      auth.context.admin.telegram_id
    ) ===
    String(telegramId)
  ) {
    return J(
      {
        success: false,
        error:
          "OWNER cannot delete itself"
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
          "Admin not found"
      },
      404
    );
  }

  await env.AUTH_KV.delete(
    `admin:${telegramId}`
  );

  await ADMIN_LOG(
    env,
    auth.context.admin.telegram_id,
    "ADMIN_DELETE",
    {
      telegram_id:
        telegramId
    }
  );

  return J({
    success: true,
    message:
      "Admin deleted"
  });
}

async function DASHBOARD(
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

  let players = 0;
  let countries = 0;
  let news = 0;
  let missions = 0;
  let admins = 0;

  try {
    const row =
      await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM players
      `).first();

    players =
      Number(
        row?.count || 0
      );
  } catch {
  }

  try {
    const row =
      await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM countries
        WHERE active = 1
      `).first();

    countries =
      Number(
        row?.count || 0
      );
  } catch {
    try {
      const row =
        await env.DB.prepare(`
          SELECT COUNT(*) AS count
          FROM countries
        `).first();

      countries =
        Number(
          row?.count || 0
        );
    } catch {
    }
  }

  try {
    const row =
      await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM tw_news
      `).first();

    news =
      Number(
        row?.count || 0
      );
  } catch {
  }

  try {
    const row =
      await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM tw_missions
      `).first();

    missions =
      Number(
        row?.count || 0
      );
  } catch {
  }

  try {
    const result =
      await env.AUTH_KV.list({
        prefix: "admin:"
      });

    admins =
      (result.keys || []).length;
  } catch {
  }

  return J({
    success: true,
    dashboard: {
      players,
      countries,
      news,
      missions,
      admins
    },
    admin: {
      telegram_id:
        auth.context.admin.telegram_id,
      username:
        auth.context.admin.username ||
        "",
      role:
        auth.context.admin.role ||
        "ADMIN",
      permissions:
        auth.context.admin.permissions ||
        []
    }
  });
}

async function LOGS(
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

    const result =
      await env.DB.prepare(`
        SELECT *
        FROM tw_admin_logs
        ORDER BY id DESC
        LIMIT ?
      `)
        .bind(limit)
        .all();

    return J({
      success: true,
      logs:
        result.results || []
    });
  } catch (error) {
    return J(
      {
        success: false,
        error:
          error?.message ||
          "خطا در دریافت لاگ‌ها"
      },
      500
    );
  }
}

async function ME(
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

  return J({
    success: true,
    admin:
      auth.context.admin
  });
}

async function LOGOUT(
  request,
  env
) {
  const token =
    getToken(request);

  if (token) {
    await env.AUTH_KV.delete(
      `admin_session:${token}`
    );
  }

  return J({
    success: true,
    message:
      "Logged out successfully"
  });
}

export async function admin(
  request,
  env
) {
  try {
    if (
      request.method ===
      "OPTIONS"
    ) {
      return J({
        success: true
      });
    }

    const url =
      new URL(request.url);

    const path =
      url.pathname.replace(
        /^\/+|\/+$/g,
        ""
      );

    if (
      path ===
      "api/admin/auth"
    ) {
      return AUTH(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/setup-owner"
    ) {
      return SETUP_OWNER(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/telegram/start"
    ) {
      return TELEGRAM_START(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/telegram/status"
    ) {
      return TELEGRAM_STATUS(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/dashboard"
    ) {
      return DASHBOARD(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/me"
    ) {
      return ME(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/logout"
    ) {
      return LOGOUT(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/logs"
    ) {
      return LOGS(
        request,
        env
      );
    }

    if (
      path ===
      "api/admin/players"
    ) {
      if (
        request.method ===
        "GET"
      ) {
        return ADMIN_PLAYERS(
          request,
          env
        );
      }
    }

    const playerMatch =
      path.match(
        /^api\/admin\/players\/(\d+)$/
      );

    if (playerMatch) {
      if (
        request.method ===
        "GET"
      ) {
        return ADMIN_PLAYER(
          request,
          env,
          playerMatch[1]
        );
      }
    }

    const moneyMatch =
      path.match(
        /^api\/admin\/players\/(\d+)\/money$/
      );

    if (moneyMatch) {
      if (
        request.method ===
        "POST"
      ) {
        return ADMIN_PLAYER_MONEY(
          request,
          env,
          moneyMatch[1]
        );
      }
    }

    if (
      path ===
      "api/admin/list"
    ) {
      if (
        request.method ===
        "GET"
      ) {
        return ADMIN_LIST(
          request,
          env
        );
      }
    }

    if (
      path ===
      "api/admin/create"
    ) {
      if (
        request.method ===
        "POST"
      ) {
        return ADMIN_CREATE(
          request,
          env
        );
      }
    }

    const updateMatch =
      path.match(
        /^api\/admin\/update\/([^/]+)$/
      );

    if (updateMatch) {
      if (
        request.method ===
          "PUT" ||
        request.method ===
          "PATCH"
      ) {
        return ADMIN_UPDATE(
          request,
          env,
          decodeURIComponent(
            updateMatch[1]
          )
        );
      }
    }

    const deleteMatch =
      path.match(
        /^api\/admin\/delete\/([^/]+)$/
      );

    if (deleteMatch) {
      if (
        request.method ===
        "DELETE"
      ) {
        return ADMIN_DELETE(
          request,
          env,
          decodeURIComponent(
            deleteMatch[1]
          )
        );
      }
    }

    return J(
      {
        success: false,
        error:
          "Admin endpoint not found"
      },
      404
    );
  } catch (error) {
    return J(
      {
        success: false,
        error:
          error?.message ||
          "خطای داخلی Admin"
      },
      500
    );
  }
}

export const adminTelegramWebhook =
  WEBHOOK;
