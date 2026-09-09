const J = (data, status = 200) =>
  new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
      }
    }
  );

const TXT = (value, fallback = "") =>
  value === undefined || value === null
    ? fallback
    : String(value).trim();

const NUM = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const BOOL = value =>
  value === true ||
  value === 1 ||
  value === "1" ||
  value === "true";

async function BODY(request) {
  try {
    const text = await request.text();

    if (!text) {
      return {};
    }

    return JSON.parse(text);
  } catch {
    return {};
  }
}

function TG_ID(request, body = {}) {
  const url = new URL(request.url);

  return (
    TXT(body.telegram_id) ||
    TXT(body.telegramId) ||
    TXT(url.searchParams.get("telegram_id")) ||
    TXT(url.searchParams.get("telegramId"))
  );
}

function PLAYER_ID(request, body = {}) {
  const url = new URL(request.url);

  return NUM(
    body.player_id ||
    body.playerId ||
    url.searchParams.get("player_id") ||
    url.searchParams.get("playerId"),
    0
  );
}

function USERNAME(body = {}) {
  return TXT(
    body.username ||
    body.user ||
    body.name
  );
}

async function INIT_MESSENGER(env) {
  const db = env.DB;

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_user_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT UNIQUE,
        player_id INTEGER,
        username TEXT,
        display_name TEXT,
        avatar TEXT,
        bio TEXT,
        online INTEGER DEFAULT 0,
        last_seen TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT DEFAULT 'global',
        name TEXT,
        description TEXT,
        owner_telegram_id TEXT,
        avatar TEXT,
        is_public INTEGER DEFAULT 1,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_conversation_members (
        conversation_id INTEGER NOT NULL,
        telegram_id TEXT NOT NULL,
        role TEXT DEFAULT 'member',
        joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
        last_read_id INTEGER DEFAULT 0,
        PRIMARY KEY (conversation_id, telegram_id)
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        sender_telegram_id TEXT NOT NULL,
        sender_username TEXT,
        sender_display_name TEXT,
        content TEXT DEFAULT '',
        message_type TEXT DEFAULT 'text',
        reply_to_id INTEGER,
        edited INTEGER DEFAULT 0,
        deleted INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `)
  ]);

  const global = await db.prepare(`
    SELECT id
    FROM tw_conversations
    WHERE type = 'global'
    LIMIT 1
  `).first();

  if (!global) {
    await db.prepare(`
      INSERT INTO tw_conversations
      (
        type,
        name,
        description,
        is_public,
        is_active
      )
      VALUES
      (
        'global',
        'Titan Online',
        'Global Titan Online Chat',
        1,
        1
      )
    `).run();
  }

  return true;
}

async function PROFILE_GET(env, telegramId) {
  if (!telegramId) {
    return null;
  }

  return await env.DB.prepare(`
    SELECT *
    FROM tw_user_profiles
    WHERE telegram_id = ?
    LIMIT 1
  `)
    .bind(telegramId)
    .first();
}

async function PROFILE_CREATE(env, telegramId, data = {}) {
  const db = env.DB;

  const username = TXT(data.username);
  const displayName =
    TXT(data.display_name) ||
    TXT(data.displayName) ||
    username ||
    `Player ${telegramId}`;

  const avatar = TXT(data.avatar);
  const bio = TXT(data.bio);
  const playerId = NUM(data.player_id || data.playerId, 0);

  const old = await PROFILE_GET(env, telegramId);

  if (old) {
    await db.prepare(`
      UPDATE tw_user_profiles
      SET
        player_id = CASE
          WHEN ? > 0 THEN ?
          ELSE player_id
        END,
        username = CASE
          WHEN ? <> '' THEN ?
          ELSE username
        END,
        display_name = CASE
          WHEN ? <> '' THEN ?
          ELSE display_name
        END,
        avatar = CASE
          WHEN ? <> '' THEN ?
          ELSE avatar
        END,
        bio = CASE
          WHEN ? <> '' THEN ?
          ELSE bio
        END,
        online = 1,
        last_seen = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE telegram_id = ?
    `)
      .bind(
        playerId,
        playerId,
        username,
        username,
        displayName,
        displayName,
        avatar,
        avatar,
        bio,
        bio,
        telegramId
      )
      .run();

    return await PROFILE_GET(env, telegramId);
  }

  await db.prepare(`
    INSERT INTO tw_user_profiles
    (
      telegram_id,
      player_id,
      username,
      display_name,
      avatar,
      bio,
      online,
      last_seen
    )
    VALUES (?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
  `)
    .bind(
      telegramId,
      playerId || null,
      username || null,
      displayName,
      avatar || null,
      bio || null
    )
    .run();

  return await PROFILE_GET(env, telegramId);
}

async function ENSURE_USER(env, telegramId, data = {}) {
  if (!telegramId) {
    return null;
  }

  return await PROFILE_CREATE(
    env,
    telegramId,
    data
  );
}

async function GLOBAL_CHAT(env) {
  return await env.DB.prepare(`
    SELECT *
    FROM tw_conversations
    WHERE type = 'global'
      AND is_active = 1
    ORDER BY id ASC
    LIMIT 1
  `).first();
}

async function CONVERSATION_GET(env, id) {
  return await env.DB.prepare(`
    SELECT *
    FROM tw_conversations
    WHERE id = ?
    LIMIT 1
  `)
    .bind(id)
    .first();
}

async function IS_MEMBER(env, conversationId, telegramId) {
  if (!conversationId || !telegramId) {
    return false;
  }

  const row = await env.DB.prepare(`
    SELECT *
    FROM tw_conversation_members
    WHERE conversation_id = ?
      AND telegram_id = ?
    LIMIT 1
  `)
    .bind(conversationId, telegramId)
    .first();

  return !!row;
}

async function ADD_MEMBER(
  env,
  conversationId,
  telegramId,
  role = "member"
) {
  await env.DB.prepare(`
    INSERT OR IGNORE INTO tw_conversation_members
    (
      conversation_id,
      telegram_id,
      role
    )
    VALUES (?, ?, ?)
  `)
    .bind(
      conversationId,
      telegramId,
      role
    )
    .run();

  return true;
}

async function REMOVE_MEMBER(
  env,
  conversationId,
  telegramId
) {
  await env.DB.prepare(`
    DELETE FROM tw_conversation_members
    WHERE conversation_id = ?
      AND telegram_id = ?
  `)
    .bind(
      conversationId,
      telegramId
    )
    .run();

  return true;
}

async function CONVERSATIONS(env, telegramId) {
  if (!telegramId) {
    return [];
  }

  const result = await env.DB.prepare(`
    SELECT
      c.*,
      m.role AS member_role,
      m.last_read_id,
      (
        SELECT COUNT(*)
        FROM tw_messages x
        WHERE x.conversation_id = c.id
          AND x.deleted = 0
      ) AS message_count,
      (
        SELECT MAX(x.id)
        FROM tw_messages x
        WHERE x.conversation_id = c.id
          AND x.deleted = 0
      ) AS last_message_id
    FROM tw_conversations c
    INNER JOIN tw_conversation_members m
      ON m.conversation_id = c.id
    WHERE m.telegram_id = ?
      AND c.is_active = 1
    ORDER BY c.updated_at DESC, c.id DESC
  `)
    .bind(telegramId)
    .all();

  return result.results || [];
}

async function JOIN_GLOBAL(env, telegramId) {
  const global = await GLOBAL_CHAT(env);

  if (!global) {
    return null;
  }

  await ADD_MEMBER(
    env,
    global.id,
    telegramId,
    "member"
  );

  return global;
}

async function CREATE_CONVERSATION(
  env,
  telegramId,
  body
) {
  if (!telegramId) {
    return J({
      success: false,
      error: "telegram_id الزامی است"
    }, 400);
  }

  const type = TXT(body.type, "group").toLowerCase();

  const allowed = [
    "private",
    "group",
    "channel",
    "alliance",
    "global"
  ];

  if (!allowed.includes(type)) {
    return J({
      success: false,
      error: "نوع گفتگو نامعتبر است"
    }, 400);
  }

  if (type === "private") {
    const target =
      TXT(body.target_telegram_id) ||
      TXT(body.targetTelegramId) ||
      TXT(body.user_telegram_id);

    if (!target) {
      return J({
        success: false,
        error: "کاربر مقصد مشخص نشده است"
      }, 400);
    }

    const existing = await env.DB.prepare(`
      SELECT c.*
      FROM tw_conversations c
      INNER JOIN tw_conversation_members a
        ON a.conversation_id = c.id
      INNER JOIN tw_conversation_members b
        ON b.conversation_id = c.id
      WHERE c.type = 'private'
        AND a.telegram_id = ?
        AND b.telegram_id = ?
        AND c.is_active = 1
      LIMIT 1
    `)
      .bind(
        telegramId,
        target
      )
      .first();

    if (existing) {
      return J({
        success: true,
        conversation: existing,
        existing: true
      });
    }

    const targetProfile =
      await PROFILE_GET(
        env,
        target
      );

    const myProfile =
      await PROFILE_GET(
        env,
        telegramId
      );

    const name =
      targetProfile?.display_name ||
      targetProfile?.username ||
      target;

    await env.DB.prepare(`
      INSERT INTO tw_conversations
      (
        type,
        name,
        description,
        owner_telegram_id,
        is_public,
        is_active
      )
      VALUES
      (
        'private',
        ?,
        ?,
        ?,
        0,
        1
      )
    `)
      .bind(
        name,
        `Private chat between ${
          myProfile?.display_name ||
          myProfile?.username ||
          telegramId
        } and ${name}`,
        telegramId
      )
      .run();

    const conversation =
      await env.DB.prepare(`
        SELECT *
        FROM tw_conversations
        WHERE id = last_insert_rowid()
        LIMIT 1
      `).first();

    await ADD_MEMBER(
      env,
      conversation.id,
      telegramId,
      "member"
    );

    await ADD_MEMBER(
      env,
      conversation.id,
      target,
      "member"
    );

    return J({
      success: true,
      conversation
    });
  }

  const name =
    TXT(body.name) ||
    (type === "channel"
      ? "New Channel"
      : type === "alliance"
        ? "New Alliance"
        : "New Group");

  const description =
    TXT(body.description);

  const isPublic =
    body.is_public === undefined
      ? 1
      : BOOL(body.is_public)
        ? 1
        : 0;

  await env.DB.prepare(`
    INSERT INTO tw_conversations
    (
      type,
      name,
      description,
      owner_telegram_id,
      avatar,
      is_public,
      is_active
    )
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `)
    .bind(
      type,
      name,
      description || null,
      telegramId,
      TXT(body.avatar) || null,
      isPublic
    )
    .run();

  const conversation =
    await env.DB.prepare(`
      SELECT *
      FROM tw_conversations
      WHERE id = last_insert_rowid()
      LIMIT 1
    `).first();

  await ADD_MEMBER(
    env,
    conversation.id,
    telegramId,
    "owner"
  );

  return J({
    success: true,
    conversation
  });
}

async function SEND_MESSAGE(
  env,
  telegramId,
  body
) {
  const conversationId =
    NUM(
      body.conversation_id ||
      body.conversationId
    );

  const content =
    TXT(body.content);

  if (!telegramId) {
    return J({
      success: false,
      error: "telegram_id الزامی است"
    }, 400);
  }

  if (!conversationId) {
    return J({
      success: false,
      error: "conversation_id الزامی است"
    }, 400);
  }

  if (!content) {
    return J({
      success: false,
      error: "متن پیام خالی است"
    }, 400);
  }

  if (content.length > 5000) {
    return J({
      success: false,
      error: "پیام بیش از حد طولانی است"
    }, 400);
  }

  const conversation =
    await CONVERSATION_GET(
      env,
      conversationId
    );

  if (!conversation || !conversation.is_active) {
    return J({
      success: false,
      error: "گفتگو پیدا نشد"
    }, 404);
  }

  const member =
    await IS_MEMBER(
      env,
      conversationId,
      telegramId
    );

  if (!member) {
    if (
      conversation.type === "global" ||
      (
        conversation.is_public &&
        body.auto_join !== false
      )
    ) {
      await ADD_MEMBER(
        env,
        conversationId,
        telegramId,
        "member"
      );
    } else {
      return J({
        success: false,
        error: "عضو این گفتگو نیستید"
      }, 403);
    }
  }

  const profile =
    await ENSURE_USER(
      env,
      telegramId,
      body
    );

  const replyTo =
    NUM(
      body.reply_to_id ||
      body.replyToId
    );

  await env.DB.prepare(`
    INSERT INTO tw_messages
    (
      conversation_id,
      sender_telegram_id,
      sender_username,
      sender_display_name,
      content,
      message_type,
      reply_to_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      conversationId,
      telegramId,
      profile?.username || null,
      profile?.display_name || null,
      content,
      TXT(body.message_type, "text"),
      replyTo || null
    )
    .run();

  const message =
    await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE id = last_insert_rowid()
      LIMIT 1
    `).first();

  await env.DB.prepare(`
    UPDATE tw_conversations
    SET updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(conversationId)
    .run();

  return J({
    success: true,
    message
  });
}

async function MESSAGES(
  env,
  telegramId,
  conversationId,
  url
) {
  const conversation =
    await CONVERSATION_GET(
      env,
      conversationId
    );

  if (!conversation) {
    return J({
      success: false,
      error: "گفتگو پیدا نشد"
    }, 404);
  }

  const member =
    await IS_MEMBER(
      env,
      conversationId,
      telegramId
    );

  if (!member) {
    return J({
      success: false,
      error: "شما عضو این گفتگو نیستید"
    }, 403);
  }

  const limit = Math.min(
    Math.max(
      NUM(
        url.searchParams.get("limit"),
        50
      ),
      1
    ),
    100
  );

  const before =
    NUM(
      url.searchParams.get("before"),
      0
    );

  let result;

  if (before > 0) {
    result = await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE conversation_id = ?
        AND id < ?
      ORDER BY id DESC
      LIMIT ?
    `)
      .bind(
        conversationId,
        before,
        limit
      )
      .all();
  } else {
    result = await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE conversation_id = ?
      ORDER BY id DESC
      LIMIT ?
    `)
      .bind(
        conversationId,
        limit
      )
      .all();
  }

  const messages =
    (result.results || []).reverse();

  return J({
    success: true,
    conversation,
    messages
  });
}

async function MEMBERS(
  env,
  telegramId,
  conversationId
) {
  const member =
    await IS_MEMBER(
      env,
      conversationId,
      telegramId
    );

  if (!member) {
    return J({
      success: false,
      error: "دسترسی ندارید"
    }, 403);
  }

  const result =
    await env.DB.prepare(`
      SELECT
        m.conversation_id,
        m.telegram_id,
        m.role,
        m.joined_at,
        m.last_read_id,
        p.player_id,
        p.username,
        p.display_name,
        p.avatar,
        p.bio,
        p.online,
        p.last_seen
      FROM tw_conversation_members m
      LEFT JOIN tw_user_profiles p
        ON p.telegram_id = m.telegram_id
      WHERE m.conversation_id = ?
      ORDER BY
        CASE m.role
          WHEN 'owner' THEN 0
          WHEN 'admin' THEN 1
          ELSE 2
        END,
        m.joined_at ASC
    `)
      .bind(conversationId)
      .all();

  return J({
    success: true,
    members: result.results || []
  });
}

async function JOIN(
  env,
  telegramId,
  conversationId
) {
  const conversation =
    await CONVERSATION_GET(
      env,
      conversationId
    );

  if (!conversation) {
    return J({
      success: false,
      error: "گفتگو پیدا نشد"
    }, 404);
  }

  if (
    !conversation.is_public &&
    conversation.type !== "global"
  ) {
    return J({
      success: false,
      error: "این گفتگو خصوصی است"
    }, 403);
  }

  await ENSURE_USER(
    env,
    telegramId
  );

  await ADD_MEMBER(
    env,
    conversationId,
    telegramId,
    "member"
  );

  return J({
    success: true,
    conversation
  });
}

async function LEAVE(
  env,
  telegramId,
  conversationId
) {
  const conversation =
    await CONVERSATION_GET(
      env,
      conversationId
    );

  if (!conversation) {
    return J({
      success: false,
      error: "گفتگو پیدا نشد"
    }, 404);
  }

  if (conversation.type === "global") {
    return J({
      success: false,
      error: "از چت عمومی نمی‌توانید خارج شوید"
    }, 400);
  }

  await REMOVE_MEMBER(
    env,
    conversationId,
    telegramId
  );

  return J({
    success: true
  });
}

async function READ(
  env,
  telegramId,
  conversationId,
  messageId
) {
  if (
    !(await IS_MEMBER(
      env,
      conversationId,
      telegramId
    ))
  ) {
    return J({
      success: false,
      error: "عضو گفتگو نیستید"
    }, 403);
  }

  await env.DB.prepare(`
    UPDATE tw_conversation_members
    SET last_read_id = ?
    WHERE conversation_id = ?
      AND telegram_id = ?
  `)
    .bind(
      messageId,
      conversationId,
      telegramId
    )
    .run();

  return J({
    success: true
  });
}

async function EDIT_MESSAGE(
  env,
  telegramId,
  messageId,
  content
) {
  const message =
    await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE id = ?
      LIMIT 1
    `)
      .bind(messageId)
      .first();

  if (!message) {
    return J({
      success: false,
      error: "پیام پیدا نشد"
    }, 404);
  }

  if (
    String(message.sender_telegram_id) !==
    String(telegramId)
  ) {
    return J({
      success: false,
      error: "فقط فرستنده می‌تواند پیام را ویرایش کند"
    }, 403);
  }

  if (!content) {
    return J({
      success: false,
      error: "متن پیام خالی است"
    }, 400);
  }

  await env.DB.prepare(`
    UPDATE tw_messages
    SET
      content = ?,
      edited = 1,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(
      content,
      messageId
    )
    .run();

  const updated =
    await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE id = ?
      LIMIT 1
    `)
      .bind(messageId)
      .first();

  return J({
    success: true,
    message: updated
  });
}

async function DELETE_MESSAGE(
  env,
  telegramId,
  messageId
) {
  const message =
    await env.DB.prepare(`
      SELECT *
      FROM tw_messages
      WHERE id = ?
      LIMIT 1
    `)
      .bind(messageId)
      .first();

  if (!message) {
    return J({
      success: false,
      error: "پیام پیدا نشد"
    }, 404);
  }

  const member =
    await env.DB.prepare(`
      SELECT *
      FROM tw_conversation_members
      WHERE conversation_id = ?
        AND telegram_id = ?
      LIMIT 1
    `)
      .bind(
        message.conversation_id,
        telegramId
      )
      .first();

  const own =
    String(message.sender_telegram_id) ===
    String(telegramId);

  const admin =
    member &&
    (
      member.role === "owner" ||
      member.role === "admin"
    );

  if (!own && !admin) {
    return J({
      success: false,
      error: "اجازه حذف این پیام را ندارید"
    }, 403);
  }

  await env.DB.prepare(`
    UPDATE tw_messages
    SET
      deleted = 1,
      content = '',
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(
      messageId
    )
    .run();

  return J({
    success: true
  });
}

async function SEARCH_USERS(
  env,
  telegramId,
  query
) {
  if (!query) {
    return J({
      success: true,
      users: []
    });
  }

  const q = `%${query}%`;

  const result =
    await env.DB.prepare(`
      SELECT
        id,
        telegram_id,
        player_id,
        username,
        display_name,
        avatar,
        bio,
        online,
        last_seen
      FROM tw_user_profiles
      WHERE telegram_id <> ?
        AND (
          username LIKE ?
          OR display_name LIKE ?
          OR CAST(player_id AS TEXT) LIKE ?
        )
      ORDER BY
        online DESC,
        display_name ASC
      LIMIT 50
    `)
      .bind(
        telegramId,
        q,
        q,
        q
      )
      .all();

  return J({
    success: true,
    users:
      result.results || []
  });
}

async function PROFILE_UPDATE(
  env,
  telegramId,
  body
) {
  const profile =
    await ENSURE_USER(
      env,
      telegramId,
      body
    );

  const username =
    TXT(body.username);

  const displayName =
    TXT(
      body.display_name ||
      body.displayName
    );

  const avatar =
    TXT(body.avatar);

  const bio =
    TXT(body.bio);

  await env.DB.prepare(`
    UPDATE tw_user_profiles
    SET
      username = CASE
        WHEN ? <> '' THEN ?
        ELSE username
      END,
      display_name = CASE
        WHEN ? <> '' THEN ?
        ELSE display_name
      END,
      avatar = CASE
        WHEN ? <> '' THEN ?
        ELSE avatar
      END,
      bio = CASE
        WHEN ? <> '' THEN ?
        ELSE bio
      END,
      updated_at = CURRENT_TIMESTAMP
    WHERE telegram_id = ?
  `)
    .bind(
      username,
      username,
      displayName,
      displayName,
      avatar,
      avatar,
      bio,
      bio,
      telegramId
    )
    .run();

  const updated =
    await PROFILE_GET(
      env,
      telegramId
    );

  return J({
    success: true,
    profile:
      updated || profile
  });
}

async function PROFILE_STATUS(
  env,
  telegramId,
  online
) {
  await ENSURE_USER(
    env,
    telegramId
  );

  await env.DB.prepare(`
    UPDATE tw_user_profiles
    SET
      online = ?,
      last_seen = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE telegram_id = ?
  `)
    .bind(
      online ? 1 : 0,
      telegramId
    )
    .run();

  return J({
    success: true
  });
}

async function CONVERSATION_DELETE(
  env,
  telegramId,
  conversationId
) {
  const conversation =
    await CONVERSATION_GET(
      env,
      conversationId
    );

  if (!conversation) {
    return J({
      success: false,
      error: "گفتگو پیدا نشد"
    }, 404);
  }

  if (
    String(
      conversation.owner_telegram_id
    ) !== String(telegramId)
  ) {
    return J({
      success: false,
      error:
        "فقط سازنده می‌تواند گفتگو را حذف کند"
    }, 403);
  }

  await env.DB.prepare(`
    UPDATE tw_conversations
    SET
      is_active = 0,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(
      conversationId
    )
    .run();

  return J({
    success: true
  });
}

async function ALL_PUBLIC_CONVERSATIONS(
  env
) {
  const result =
    await env.DB.prepare(`
      SELECT
        c.*,
        (
          SELECT COUNT(*)
          FROM tw_conversation_members m
          WHERE m.conversation_id = c.id
        ) AS member_count,
        (
          SELECT COUNT(*)
          FROM tw_messages x
          WHERE x.conversation_id = c.id
            AND x.deleted = 0
        ) AS message_count
      FROM tw_conversations c
      WHERE c.is_active = 1
        AND c.is_public = 1
      ORDER BY
        CASE c.type
          WHEN 'global' THEN 0
          WHEN 'channel' THEN 1
          WHEN 'alliance' THEN 2
          ELSE 3
        END,
        c.updated_at DESC
    `)
      .all();

  return J({
    success: true,
    conversations:
      result.results || []
  });
}

async function CHAT_HOME(
  env,
  telegramId,
  body
) {
  await ENSURE_USER(
    env,
    telegramId,
    body
  );

  const global =
    await JOIN_GLOBAL(
      env,
      telegramId
    );

  const conversations =
    await CONVERSATIONS(
      env,
      telegramId
    );

  const profile =
    await PROFILE_GET(
      env,
      telegramId
    );

  return J({
    success: true,
    profile,
    global,
    conversations
  });
}

export async function handleMessenger(
  request,
  env
) {
  try {
    if (request.method === "OPTIONS") {
      return J({
        success: true
      });
    }

    await INIT_MESSENGER(env);

    const url =
      new URL(request.url);

    let path =
      url.pathname.replace(
        /\/+/g,
        "/"
      );

    if (
      path.length > 1 &&
      path.endsWith("/")
    ) {
      path =
        path.slice(
          0,
          -1
        );
    }

    const body =
      request.method === "GET"
        ? {}
        : await BODY(request);

    const telegramId =
      TG_ID(
        request,
        body
      );

    if (
      path === "/api/messenger/init"
    ) {
      return J({
        success: true,
        initialized: true
      });
    }

    if (
      path === "/api/messenger/home" ||
      path === "/api/chat/home"
    ) {
      if (!telegramId) {
        return J({
          success: false,
          error:
            "telegram_id الزامی است"
        }, 400);
      }

      return await CHAT_HOME(
        env,
        telegramId,
        body
      );
    }

    if (
      path === "/api/messenger/profile" ||
      path === "/api/chat/profile"
    ) {
      if (!telegramId) {
        return J({
          success: false,
          error:
            "telegram_id الزامی است"
        }, 400);
      }

      if (
        request.method === "GET"
      ) {
        const profile =
          await PROFILE_GET(
            env,
            telegramId
          );

        return J({
          success: true,
          profile
        });
      }

      return await PROFILE_UPDATE(
        env,
        telegramId,
        body
      );
    }

    if (
      path ===
        "/api/messenger/profile/status" ||
      path ===
        "/api/chat/profile/status"
    ) {
      if (!telegramId) {
        return J({
          success: false,
          error:
            "telegram_id الزامی است"
        }, 400);
      }

      return await PROFILE_STATUS(
        env,
        telegramId,
        BOOL(body.online)
      );
    }

    if (
      path ===
        "/api/messenger/users/search" ||
      path ===
        "/api/chat/users/search"
    ) {
      const query =
        TXT(
          body.query ||
          url.searchParams.get("q") ||
          url.searchParams.get("query")
        );

      return await SEARCH_USERS(
        env,
        telegramId,
        query
      );
    }

    if (
      path === "/api/messenger/users" ||
      path === "/api/chat/users"
    ) {
      const query =
        TXT(
          url.searchParams.get("q") ||
          url.searchParams.get("query")
        );

      return await SEARCH_USERS(
        env,
        telegramId,
        query
      );
    }

    if (
      path ===
        "/api/messenger/conversations" ||
      path ===
        "/api/chat/conversations"
    ) {
      if (!telegramId) {
        return J({
          success: false,
          error:
            "telegram_id الزامی است"
        }, 400);
      }

      if (
        request.method === "GET"
      ) {
        return J({
          success: true,
          conversations:
            await CONVERSATIONS(
              env,
              telegramId
            )
        });
      }

      return await CREATE_CONVERSATION(
        env,
        telegramId,
        body
      );
    }

    if (
      path ===
        "/api/messenger/conversations/public" ||
      path ===
        "/api/chat/conversations/public"
    ) {
      return await ALL_PUBLIC_CONVERSATIONS(
        env
      );
    }

    if (
      path ===
        "/api/messenger/conversation/create" ||
      path ===
        "/api/chat/conversation/create"
    ) {
      return await CREATE_CONVERSATION(
        env,
        telegramId,
        body
      );
    }

    if (
      path ===
        "/api/messenger/conversation/delete" ||
      path ===
        "/api/chat/conversation/delete"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId
        );

      return await CONVERSATION_DELETE(
        env,
        telegramId,
        conversationId
      );
    }

    if (
      path === "/api/messenger/join" ||
      path === "/api/chat/join" ||
      path ===
        "/api/messenger/group/join" ||
      path ===
        "/api/chat/group/join"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId ||
          url.searchParams.get(
            "conversation_id"
          )
        );

      return await JOIN(
        env,
        telegramId,
        conversationId
      );
    }

    if (
      path === "/api/messenger/leave" ||
      path === "/api/chat/leave" ||
      path ===
        "/api/messenger/group/leave" ||
      path ===
        "/api/chat/group/leave"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId ||
          url.searchParams.get(
            "conversation_id"
          )
        );

      return await LEAVE(
        env,
        telegramId,
        conversationId
      );
    }

    if (
      path ===
        "/api/messenger/members" ||
      path ===
        "/api/chat/members"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId ||
          url.searchParams.get(
            "conversation_id"
          )
        );

      return await MEMBERS(
        env,
        telegramId,
        conversationId
      );
    }

    if (
      path ===
        "/api/messenger/messages" ||
      path ===
        "/api/chat/messages"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId ||
          url.searchParams.get(
            "conversation_id"
          )
        );

      return await MESSAGES(
        env,
        telegramId,
        conversationId,
        url
      );
    }

    if (
      path === "/api/messenger/send" ||
      path === "/api/chat/send" ||
      path ===
        "/api/messenger/message/send" ||
      path ===
        "/api/chat/message/send"
    ) {
      return await SEND_MESSAGE(
        env,
        telegramId,
        body
      );
    }

    if (
      path === "/api/messenger/read" ||
      path === "/api/chat/read"
    ) {
      const conversationId =
        NUM(
          body.conversation_id ||
          body.conversationId
        );

      const messageId =
        NUM(
          body.message_id ||
          body.messageId
        );

      return await READ(
        env,
        telegramId,
        conversationId,
        messageId
      );
    }

    if (
      path ===
        "/api/messenger/message/edit" ||
      path ===
        "/api/chat/message/edit"
    ) {
      const messageId =
        NUM(
          body.message_id ||
          body.messageId
        );

      const content =
        TXT(body.content);

      return await EDIT_MESSAGE(
        env,
        telegramId,
        messageId,
        content
      );
    }

    if (
      path ===
        "/api/messenger/message/delete" ||
      path ===
        "/api/chat/message/delete"
    ) {
      const messageId =
        NUM(
          body.message_id ||
          body.messageId
        );

      return await DELETE_MESSAGE(
        env,
        telegramId,
        messageId
      );
    }

    if (
      path === "/api/messenger/global" ||
      path === "/api/chat/global"
    ) {
      if (!telegramId) {
        return J({
          success: false,
          error:
            "telegram_id الزامی است"
        }, 400);
      }

      const global =
        await JOIN_GLOBAL(
          env,
          telegramId
        );

      return await MESSAGES(
        env,
        telegramId,
        global.id,
        url
      );
    }

    if (
      path === "/api/messenger/private" ||
      path === "/api/chat/private"
    ) {
      return await CREATE_CONVERSATION(
        env,
        telegramId,
        {
          ...body,
          type: "private"
        }
      );
    }

    if (
      path === "/api/messenger/group" ||
      path === "/api/chat/group"
    ) {
      return await CREATE_CONVERSATION(
        env,
        telegramId,
        {
          ...body,
          type: "group"
        }
      );
    }

    if (
      path === "/api/messenger/channel" ||
      path === "/api/chat/channel"
    ) {
      return await CREATE_CONVERSATION(
        env,
        telegramId,
        {
          ...body,
          type: "channel"
        }
      );
    }

    if (
      path === "/api/messenger/alliance" ||
      path === "/api/chat/alliance"
    ) {
      return await CREATE_CONVERSATION(
        env,
        telegramId,
        {
          ...body,
          type: "alliance"
        }
      );
    }

    return J({
      success: false,
      error:
        "Messenger endpoint not found"
    }, 404);

  } catch (error) {
    return J({
      success: false,
      error:
        error?.message ||
        "خطای داخلی Messenger"
    }, 500);
  }
}
