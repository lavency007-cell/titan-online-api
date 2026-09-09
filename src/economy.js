const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

const J = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: JSON_HEADERS
  });

const P = async (db, telegramId) => {
  if (!telegramId) return null;

  return await db.prepare(`
    SELECT *
    FROM players
    WHERE telegram_id = ?
    LIMIT 1
  `).bind(String(telegramId)).first();
};

const WALLET = async (db, playerId) => {
  return await db.prepare(`
    SELECT *
    FROM player_wallets
    WHERE player_id = ?
    LIMIT 1
  `).bind(playerId).first();
};

const INIT_ECONOMY = async (db) => {
  try {
    await db.batch([
      db.prepare(`
        CREATE TABLE IF NOT EXISTS player_wallets (
          player_id INTEGER PRIMARY KEY,
          money INTEGER DEFAULT 0,
          gold INTEGER DEFAULT 0,
          diamonds INTEGER DEFAULT 0,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_store_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          icon TEXT DEFAULT '',
          active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_store_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category_id INTEGER,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          price INTEGER DEFAULT 0,
          damage INTEGER DEFAULT 0,
          defense INTEGER DEFAULT 0,
          accuracy INTEGER DEFAULT 0,
          range_value INTEGER DEFAULT 0,
          recon INTEGER DEFAULT 0,
          mobility INTEGER DEFAULT 0,
          tech_level INTEGER DEFAULT 1,
          icon TEXT DEFAULT '',
          active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_inventory (
          player_id INTEGER NOT NULL,
          item_id INTEGER NOT NULL,
          amount INTEGER DEFAULT 0,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(player_id,item_id)
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_economy_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          player_id INTEGER NOT NULL,
          type TEXT NOT NULL,
          amount INTEGER DEFAULT 0,
          balance_after INTEGER DEFAULT 0,
          item_id INTEGER,
          description TEXT DEFAULT '',
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_economy_meta (
          key TEXT PRIMARY KEY,
          value TEXT DEFAULT ''
        )
      `),

      db.prepare(`
        CREATE TABLE IF NOT EXISTS tw_army (
          player_id INTEGER PRIMARY KEY,
          soldiers INTEGER DEFAULT 0,
          morale INTEGER DEFAULT 100
        )
      `)
    ]);

    await db.batch([
      db.prepare(`
        INSERT OR IGNORE INTO tw_store_categories
        (id,name,description,icon,active)
        VALUES
        (1,'هواپیما','یگان‌های هوایی','✈️',1)
      `),

      db.prepare(`
        INSERT OR IGNORE INTO tw_store_categories
        (id,name,description,icon,active)
        VALUES
        (2,'زمینی','یگان‌های زمینی','🛡️',1)
      `),

      db.prepare(`
        INSERT OR IGNORE INTO tw_store_categories
        (id,name,description,icon,active)
        VALUES
        (3,'دریایی','یگان‌های دریایی','⚓',1)
      `),

      db.prepare(`
        INSERT OR IGNORE INTO tw_store_items
        (
          id,
          category_id,
          name,
          description,
          price,
          damage,
          defense,
          accuracy,
          range_value,
          recon,
          mobility,
          tech_level,
          active
        )
        VALUES
        (
          101,
          1,
          'B-2 Spirit',
          'بمب‌افکن رادارگریز راهبردی',
          520000,
          98,
          65,
          92,
          96,
          78,
          45,
          5,
          1
        )
      `)
    ]);

    return {
      success: true,
      message: "Economy initialized"
    };

  } catch (error) {
    return {
      success: false,
      error: error?.message || "Economy initialization failed"
    };
  }
};

const addInventory = async (db, playerId, itemId, amount) => {
  const old = await db.prepare(`
    SELECT amount
    FROM tw_inventory
    WHERE player_id = ? AND item_id = ?
    LIMIT 1
  `).bind(playerId, itemId).first();

  const current = Number(old?.amount || 0);
  const next = current + Number(amount || 0);

  await db.prepare(`
    INSERT INTO tw_inventory
    (player_id,item_id,amount,updated_at)
    VALUES (?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(player_id,item_id)
    DO UPDATE SET
      amount = excluded.amount,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    playerId,
    itemId,
    next
  ).run();

  return next;
};

const buyItem = async (db, telegramId, itemId, amount) => {
  const player = await P(db, telegramId);

  if (!player) {
    return {
      success: false,
      error: "بازیکن پیدا نشد"
    };
  }

  const qty = Math.floor(Number(amount || 1));

  if (!Number.isFinite(qty) || qty < 1 || qty > 100000) {
    return {
      success: false,
      error: "تعداد نامعتبر است"
    };
  }

  const item = await db.prepare(`
    SELECT *
    FROM tw_store_items
    WHERE id = ? AND active = 1
    LIMIT 1
  `).bind(itemId).first();

  if (!item) {
    return {
      success: false,
      error: "آیتم پیدا نشد"
    };
  }

  const total = Number(item.price || 0) * qty;

  const wallet = await WALLET(db, player.id);

  if (!wallet) {
    return {
      success: false,
      error: "کیف پول بازیکن پیدا نشد"
    };
  }

  const money = Number(wallet.money || 0);

  if (money < total) {
    return {
      success: false,
      error: "موجودی کافی نیست",
      balance: money,
      required: total
    };
  }

  const newBalance = money - total;

  await db.batch([
    db.prepare(`
      UPDATE player_wallets
      SET money = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE player_id = ?
    `).bind(
      newBalance,
      player.id
    ),

    db.prepare(`
      INSERT INTO tw_inventory
      (player_id,item_id,amount,updated_at)
      VALUES (
        ?,
        ?,
        ?,
        CURRENT_TIMESTAMP
      )
      ON CONFLICT(player_id,item_id)
      DO UPDATE SET
        amount = tw_inventory.amount + excluded.amount,
        updated_at = CURRENT_TIMESTAMP
    `).bind(
      player.id,
      item.id,
      qty
    ),

    db.prepare(`
      INSERT INTO tw_economy_transactions
      (
        player_id,
        type,
        amount,
        balance_after,
        item_id,
        description
      )
      VALUES (?,?,?,?,?,?)
    `).bind(
      player.id,
      "BUY",
      -total,
      newBalance,
      item.id,
      `خرید ${item.name} × ${qty}`
    )
  ]);

  const inventory = await db.prepare(`
    SELECT amount
    FROM tw_inventory
    WHERE player_id = ? AND item_id = ?
    LIMIT 1
  `).bind(
    player.id,
    item.id
  ).first();

  return {
    success: true,
    message: "خرید با موفقیت انجام شد",
    item: {
      id: item.id,
      name: item.name,
      amount: qty,
      total_price: total
    },
    balance: newBalance,
    inventory_amount: Number(inventory?.amount || 0)
  };
};

const GAME_ARMY = async (db, telegramId) => {
  const pl = await P(db, telegramId);

  if (!pl) {
    return {
      success: false,
      error: "بازیکن پیدا نشد"
    };
  }

  const army = await db.prepare(`
    SELECT *
    FROM tw_army
    WHERE player_id = ?
    LIMIT 1
  `).bind(pl.id).first();

  const inventory = await db.prepare(`
    SELECT
      i.item_id,
      i.amount,
      s.name,
      s.description,
      s.damage,
      s.defense,
      s.accuracy,
      s.range_value,
      s.recon,
      s.mobility,
      s.tech_level,
      s.price,
      s.category_id
    FROM tw_inventory i
    INNER JOIN tw_store_items s
      ON s.id = i.item_id
    WHERE
      i.player_id = ?
      AND i.amount > 0
      AND s.active = 1
    ORDER BY
      s.category_id,
      s.id
  `).bind(pl.id).all();

  const items = inventory.results || [];

  let units = 0;
  let power = 0;

  for (const x of items) {
    const amount = Number(x.amount || 0);

    units += amount;

    const itemPower =
      Number(x.damage || 0) +
      Number(x.defense || 0) +
      Number(x.accuracy || 0) +
      Number(x.range_value || 0);

    power += itemPower * amount;
  }

  const soldiers =
    Number(army?.soldiers || 0);

  const morale =
    Math.max(
      0,
      Math.min(
        100,
        Number(army?.morale ?? 100)
      )
    );

  return {
    success: true,

    army: {
      player_id: pl.id,
      soldiers,
      morale,
      units,
      power,
      readiness: units > 0 ? morale : 0
    },

    inventory: items
  };
};

const GAME_WALLET = async (db, telegramId) => {
  const player = await P(db, telegramId);

  if (!player) {
    return {
      success: false,
      error: "بازیکن پیدا نشد"
    };
  }

  let wallet = await WALLET(db, player.id);

  if (!wallet) {
    await db.prepare(`
      INSERT OR IGNORE INTO player_wallets
      (player_id,money,gold,diamonds)
      VALUES (?,0,0,0)
    `).bind(player.id).run();

    wallet = await WALLET(db, player.id);
  }

  return {
    success: true,
    wallet: {
      player_id: player.id,
      money: Number(wallet?.money || 0),
      gold: Number(wallet?.gold || 0),
      diamonds: Number(wallet?.diamonds || 0)
    }
  };
};

const STORE_CATEGORIES = async db => {
  const result = await db.prepare(`
    SELECT *
    FROM tw_store_categories
    WHERE active = 1
    ORDER BY id
  `).all();

  return {
    success: true,
    categories: result.results || []
  };
};

const STORE_ITEMS = async (db, url) => {
  const category =
    url.searchParams.get("category_id");

  let result;

  if (category) {
    result = await db.prepare(`
      SELECT *
      FROM tw_store_items
      WHERE active = 1
        AND category_id = ?
      ORDER BY id
    `).bind(category).all();
  } else {
    result = await db.prepare(`
      SELECT *
      FROM tw_store_items
      WHERE active = 1
      ORDER BY category_id,id
    `).all();
  }

  return {
    success: true,
    items: result.results || []
  };
};

const STORE_ITEM = async (db, id) => {
  const item = await db.prepare(`
    SELECT *
    FROM tw_store_items
    WHERE id = ? AND active = 1
    LIMIT 1
  `).bind(id).first();

  if (!item) {
    return {
      success: false,
      error: "آیتم پیدا نشد"
    };
  }

  return {
    success: true,
    item
  };
};

const PLAYER_INVENTORY = async (db, telegramId) => {
  const player = await P(db, telegramId);

  if (!player) {
    return {
      success: false,
      error: "بازیکن پیدا نشد"
    };
  }

  const result = await db.prepare(`
    SELECT
      i.item_id,
      i.amount,
      i.updated_at,
      s.name,
      s.description,
      s.price,
      s.damage,
      s.defense,
      s.accuracy,
      s.range_value,
      s.recon,
      s.mobility,
      s.tech_level,
      s.category_id
    FROM tw_inventory i
    INNER JOIN tw_store_items s
      ON s.id = i.item_id
    WHERE
      i.player_id = ?
      AND i.amount > 0
    ORDER BY
      s.category_id,
      s.id
  `).bind(player.id).all();

  return {
    success: true,
    inventory: result.results || []
  };
};

const TRANSACTIONS = async (db, telegramId, url) => {
  const player = await P(db, telegramId);

  if (!player) {
    return {
      success: false,
      error: "بازیکن پیدا نشد"
    };
  }

  const limitRaw =
    Number(url.searchParams.get("limit") || 50);

  const limit =
    Math.max(
      1,
      Math.min(
        100,
        Math.floor(limitRaw)
      )
    );

  const result = await db.prepare(`
    SELECT *
    FROM tw_economy_transactions
    WHERE player_id = ?
    ORDER BY id DESC
    LIMIT ?
  `).bind(
    player.id,
    limit
  ).all();

  return {
    success: true,
    transactions: result.results || []
  };
};

export async function economy(request, env) {
  const db = env.DB;

  if (!db) {
    return J({
      success: false,
      error: "DB binding پیدا نشد"
    }, 500);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: JSON_HEADERS
    });
  }

  const url = new URL(request.url);
  const path = url.pathname;

  try {

    if (
      path === "/api/economy/init" &&
      request.method === "POST"
    ) {
      return J(
        await INIT_ECONOMY(db)
      );
    }

    if (
      path === "/api/economy/wallet" &&
      request.method === "GET"
    ) {
      const telegramId =
        url.searchParams.get("telegram_id");

      return J(
        await GAME_WALLET(
          db,
          telegramId
        )
      );
    }

    if (
      path === "/api/economy/categories" &&
      request.method === "GET"
    ) {
      return J(
        await STORE_CATEGORIES(db)
      );
    }

    if (
      path === "/api/economy/items" &&
      request.method === "GET"
    ) {
      return J(
        await STORE_ITEMS(
          db,
          url
        )
      );
    }

    if (
      path.startsWith("/api/economy/items/") &&
      request.method === "GET"
    ) {
      const id =
        path.split("/").pop();

      return J(
        await STORE_ITEM(
          db,
          Number(id)
        )
      );
    }

    if (
      path === "/api/economy/inventory" &&
      request.method === "GET"
    ) {
      const telegramId =
        url.searchParams.get("telegram_id");

      return J(
        await PLAYER_INVENTORY(
          db,
          telegramId
        )
      );
    }

    if (
      path === "/api/economy/buy" &&
      request.method === "POST"
    ) {
      const body =
        await request.json();

      return J(
        await buyItem(
          db,
          body.telegram_id,
          Number(body.item_id),
          Number(body.amount || 1)
        )
      );
    }

    if (
      path === "/api/economy/transactions" &&
      request.method === "GET"
    ) {
      const telegramId =
        url.searchParams.get("telegram_id");

      return J(
        await TRANSACTIONS(
          db,
          telegramId,
          url
        )
      );
    }

    if (
      path === "/api/game/army" &&
      request.method === "GET"
    ) {
      const telegramId =
        url.searchParams.get("telegram_id");

      return J(
        await GAME_ARMY(
          db,
          telegramId
        )
      );
    }

    return J({
      success: false,
      error: "Economy endpoint not found"
    }, 404);

  } catch (error) {

    return J({
      success: false,
      error:
        error?.message ||
        "خطای داخلی Economy"
    }, 500);

  }
    }
