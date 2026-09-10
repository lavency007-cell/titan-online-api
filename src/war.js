const WAR_STATUS={
  PREPARATION:"PREPARATION",
  ACTIVE:"ACTIVE",
  CEASEFIRE:"CEASEFIRE",
  PEACE:"PEACE",
  ENDED:"ENDED"
};

const WAR_PHASE={
  PREPARATION:"PREPARATION",
  MOBILIZATION:"MOBILIZATION",
  INITIAL_OFFENSIVE:"INITIAL_OFFENSIVE",
  FRONTLINE_WAR:"FRONTLINE_WAR",
  ATTRITION:"ATTRITION",
  COUNTEROFFENSIVE:"COUNTEROFFENSIVE",
  NEGOTIATION:"NEGOTIATION",
  CEASEFIRE:"CEASEFIRE",
  PEACE:"PEACE"
};

const PARTICIPANT_STATUS={
  ACCEPTED:"ACCEPTED",
  LEFT:"LEFT",
  DEFEATED:"DEFEATED"
};

function json(data,status=200){
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers:{
        "content-type":"application/json; charset=UTF-8",
        "cache-control":"no-store"
      }
    }
  );
}

async function readJson(request){
  try{
    return await request.json();
  }catch{
    return {};
  }
}

function getToken(request){
  const header=request.headers.get("Authorization")||"";
  if(!header.startsWith("Bearer "))return null;
  return header.slice(7).trim();
}

async function getPlayer(request,env){
  const token=getToken(request);
  if(!token)return null;

  const result=await env.DB.prepare(`
    SELECT p.*,s.token,s.expires_at
    FROM player_sessions s
    JOIN players p ON p.id=s.player_id
    WHERE s.token=?
    LIMIT 1
  `).bind(token).first();

  if(!result)return null;

  if(result.expires_at){
    const expires=new Date(result.expires_at).getTime();
    if(!Number.isNaN(expires)&&expires<Date.now())return null;
  }

  return result;
}

async function getCountry(env,countryId){
  if(!countryId)return null;

  return await env.DB.prepare(`
    SELECT *
    FROM countries
    WHERE id=?
    LIMIT 1
  `).bind(countryId).first();
}

async function getPlayerAlliance(env,playerId){
  return await env.DB.prepare(`
    SELECT
      a.*,
      am.role,
      am.status AS member_status
    FROM tw_alliance_members am
    JOIN tw_alliances a ON a.id=am.alliance_id
    WHERE am.player_id=?
      AND am.status='ACTIVE'
      AND a.status='ACTIVE'
    LIMIT 1
  `).bind(playerId).first();
}

async function getWar(env,warId){
  return await env.DB.prepare(`
    SELECT
      w.*,
      ca.name AS attacker_country_name,
      ca.code AS attacker_country_code,
      ca.flag AS attacker_country_flag,
      cd.name AS defender_country_name,
      cd.code AS defender_country_code,
      cd.flag AS defender_country_flag
    FROM tw_wars w
    LEFT JOIN countries ca ON ca.id=w.attacker_country_id
    LEFT JOIN countries cd ON cd.id=w.defender_country_id
    WHERE w.id=?
    LIMIT 1
  `).bind(warId).first();
}

async function getWarParticipant(env,warId,countryId){
  return await env.DB.prepare(`
    SELECT *
    FROM tw_war_participants
    WHERE war_id=?
      AND country_id=?
      AND status='ACCEPTED'
    LIMIT 1
  `).bind(warId,countryId).first();
}

async function logWarEvent(env,warId,countryId,playerId,eventType,message){
  try{
    await env.DB.prepare(`
      INSERT INTO tw_war_logs(
        war_id,
        country_id,
        player_id,
        event_type,
        message,
        created_at
      )
      VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
    `).bind(
      warId,
      countryId||null,
      playerId||null,
      eventType,
      message
    ).run();
  }catch(e){
    console.log("WAR LOG ERROR",String(e));
  }
}

async function createWarNews(env,title,content){
  try{
    await env.DB.prepare(`
      INSERT INTO tw_news(
        title,
        content,
        category,
        active
      )
      VALUES(?,?,?,1)
    `).bind(
      title,
      content,
      "WAR"
    ).run();
  }catch(e){
    console.log("WAR NEWS INSERT ERROR",String(e));
  }
}

async function getArmySchema(env){
  try{
    const result=await env.DB.prepare(`
      PRAGMA table_info(tw_army)
    `).all();

    const columns=(result.results||[]).map(x=>String(x.name));

    if(!columns.length)return null;

    const findColumn=(names)=>{
      for(const name of names){
        if(columns.includes(name))return name;
      }
      return null;
    };

    return {
      playerId:findColumn([
        "player_id",
        "playerId",
        "owner_id"
      ]),
      soldiers:findColumn([
        "soldiers",
        "manpower",
        "personnel",
        "troops"
      ]),
      units:findColumn([
        "units",
        "army",
        "unit_count"
      ]),
      equipment:findColumn([
        "equipment",
        "equipment_count"
      ]),
      power:findColumn([
        "power",
        "combat_power",
        "strength"
      ])
    };
  }catch(e){
    console.log("ARMY SCHEMA ERROR",String(e));
    return null;
  }
}

async function getCountryMilitary(env,countryId){
  let soldiers=0;
  let units=0;
  let equipment=0;
  let power=0;

  try{
    const players=await env.DB.prepare(`
      SELECT id
      FROM players
      WHERE country_id=?
    `).bind(countryId).all();

    const rows=players.results||[];

    const schema=await getArmySchema(env);

    if(schema&&schema.playerId){
      for(const player of rows){
        try{
          const fields=[schema.playerId];

          if(schema.soldiers)fields.push(schema.soldiers);
          if(schema.units)fields.push(schema.units);
          if(schema.equipment)fields.push(schema.equipment);
          if(schema.power)fields.push(schema.power);

          const select=fields.map(x=>`"${x}"`).join(",");

          const army=await env.DB.prepare(`
            SELECT ${select}
            FROM tw_army
            WHERE "${schema.playerId}"=?
            LIMIT 1
          `).bind(player.id).first();

          if(army){
            if(schema.soldiers)soldiers+=Number(army[schema.soldiers]||0);
            if(schema.units)units+=Number(army[schema.units]||0);
            if(schema.equipment)equipment+=Number(army[schema.equipment]||0);
            if(schema.power)power+=Number(army[schema.power]||0);
          }
        }catch(e){
          console.log("TW ARMY READ ERROR",String(e));
        }
      }
    }

    if(
      soldiers===0&&
      units===0&&
      equipment===0&&
      power===0
    ){
      for(const player of rows){
        try{
          const military=await env.DB.prepare(`
            SELECT soldiers,units,equipment,power
            FROM player_military
            WHERE player_id=?
            LIMIT 1
          `).bind(player.id).first();

          if(military){
            soldiers+=Number(military.soldiers||0);
            units+=Number(military.units||0);
            equipment+=Number(military.equipment||0);
            power+=Number(military.power||0);
          }
        }catch(e){}
      }
    }
  }catch(e){
    console.log("COUNTRY MILITARY ERROR",String(e));
  }

  return{
    soldiers,
    units,
    equipment,
    power
  };
}

function terrainModifier(terrain){
  const values={
    PLAINS:1.00,
    DESERT:0.95,
    MOUNTAIN:0.78,
    FOREST:0.88,
    URBAN:0.82,
    COASTAL:0.94,
    SEA:0.90
  };

  return values[
    String(terrain||"PLAINS").toUpperCase()
  ]||1.00;
}

function randomFactor(){
  return 0.90+Math.random()*0.20;
}

function calculateLogistics(military){
  const soldiers=Math.max(0,Number(military.soldiers||0));
  const units=Math.max(0,Number(military.units||0));
  const equipment=Math.max(0,Number(military.equipment||0));

  let logistics=
    100-
    (soldiers/100000)*8-
    (units/1000)*4-
    (equipment/1000)*3;

  logistics=Math.max(
    40,
    Math.min(100,logistics)
  );

  return logistics/100;
}

function calculateSupport(military){
  const soldiers=Number(military.soldiers||0);
  const units=Number(military.units||0);
  const equipment=Number(military.equipment||0);

  let support=
    0.70+
    Math.min(0.20,soldiers/500000)+
    Math.min(0.10,units/5000)+
    Math.min(0.10,equipment/5000);

  return Math.min(1.10,support);
}

function equipmentModifier(equipment){
  if(!equipment){
    return{
      damage:0,
      defense:0,
      accuracy:0,
      range:0,
      recon:0,
      mobility:0,
      power:1
    };
  }

  const damage=Number(equipment.damage||0);
  const defense=Number(equipment.defense||0);
  const accuracy=Number(equipment.accuracy||0);
  const range=Number(equipment.range_value||0);
  const recon=Number(equipment.recon||0);
  const mobility=Number(equipment.mobility||0);

  const bonus=
    1+
    damage*0.004+
    defense*0.003+
    accuracy*0.002+
    range*0.0015+
    recon*0.001+
    mobility*0.0015;

  return{
    damage,
    defense,
    accuracy,
    range,
    recon,
    mobility,
    power:Math.max(0.5,bonus)
  };
}

function calculateCombatStrength(
  military,
  terrain,
  selectedEquipment=null
){
  const soldiers=Math.max(
    0,
    Number(military.soldiers||0)
  );

  const units=Math.max(
    0,
    Number(military.units||0)
  );

  const equipment=Math.max(
    0,
    Number(military.equipment||0)
  );

  const basePower=Math.max(
    1,
    Number(military.power||0)
  );

  const manpowerPower=soldiers*0.015;
  const unitPower=units*15;
  const equipmentPower=equipment*8;

  const logistics=calculateLogistics(military);
  const support=calculateSupport(military);
  const terrainValue=terrainModifier(terrain);
  const equipmentValue=equipmentModifier(selectedEquipment);

  const strength=
    (
      basePower+
      manpowerPower+
      unitPower+
      equipmentPower
    )*
    logistics*
    support*
    terrainValue*
    equipmentValue.power*
    randomFactor();

  return Math.max(1,strength);
}

function calculateBattle(
  attacker,
  defender,
  terrain,
  attackerEquipment=null,
  defenderEquipment=null
){
  const attackerStrength=
    calculateCombatStrength(
      attacker,
      terrain,
      attackerEquipment
    );

  const defenderStrength=
    calculateCombatStrength(
      defender,
      terrain,
      defenderEquipment
    );

  const total=
    attackerStrength+
    defenderStrength;

  const attackerRatio=
    attackerStrength/total;

  const defenderRatio=
    defenderStrength/total;

  let winner="DRAW";

  if(attackerRatio>=0.56){
    winner="ATTACKER";
  }else if(defenderRatio>=0.56){
    winner="DEFENDER";
  }

  const attackerLossPercent=
    winner==="ATTACKER"
      ?0.035+Math.random()*0.025
      :winner==="DEFENDER"
        ?0.060+Math.random()*0.040
        :0.050+Math.random()*0.030;

  const defenderLossPercent=
    winner==="DEFENDER"
      ?0.035+Math.random()*0.025
      :winner==="ATTACKER"
        ?0.060+Math.random()*0.040
        :0.050+Math.random()*0.030;

  const attackerSoldierLoss=Math.max(
    0,
    Math.floor(
      Number(attacker.soldiers||0)*
      attackerLossPercent
    )
  );

  const defenderSoldierLoss=Math.max(
    0,
    Math.floor(
      Number(defender.soldiers||0)*
      defenderLossPercent
    )
  );

  const attackerUnitLoss=Math.max(
    0,
    Math.floor(
      Number(attacker.units||0)*
      attackerLossPercent*
      0.65
    )
  );

  const defenderUnitLoss=Math.max(
    0,
    Math.floor(
      Number(defender.units||0)*
      defenderLossPercent*
      0.65
    )
  );

  const attackerEquipmentLoss=Math.max(
    0,
    Math.floor(
      Number(attacker.equipment||0)*
      attackerLossPercent*
      0.55
    )
  );

  const defenderEquipmentLoss=Math.max(
    0,
    Math.floor(
      Number(defender.equipment||0)*
      defenderLossPercent*
      0.55
    )
  );

  return{
    winner,
    attacker_strength:Math.round(attackerStrength),
    defender_strength:Math.round(defenderStrength),
    attacker_ratio:Number(
      (attackerRatio*100).toFixed(2)
    ),
    defender_ratio:Number(
      (defenderRatio*100).toFixed(2)
    ),
    attacker_losses:{
      soldiers:attackerSoldierLoss,
      units:attackerUnitLoss,
      equipment:attackerEquipmentLoss
    },
    defender_losses:{
      soldiers:defenderSoldierLoss,
      units:defenderUnitLoss,
      equipment:defenderEquipmentLoss
    },
    attacker_equipment:attackerEquipment
      ?{
        id:attackerEquipment.id,
        name:attackerEquipment.name
      }
      :null,
    defender_equipment:defenderEquipment
      ?{
        id:defenderEquipment.id,
        name:defenderEquipment.name
      }
      :null
  };
}

async function applyCountryLosses(
  env,
  countryId,
  losses
){
  try{
    const players=await env.DB.prepare(`
      SELECT id
      FROM players
      WHERE country_id=?
    `).bind(countryId).all();

    const rows=players.results||[];

    if(!rows.length)return;

    const totalLoss=Math.max(1,rows.length);
    const schema=await getArmySchema(env);
    const batch=[];

    if(schema&&schema.playerId){
      for(const player of rows){
        const armyFields=[];

        if(schema.soldiers)armyFields.push(schema.soldiers);
        if(schema.units)armyFields.push(schema.units);
        if(schema.equipment)armyFields.push(schema.equipment);
        if(schema.power)armyFields.push(schema.power);

        if(!armyFields.length)continue;

        try{
          const select=armyFields
            .map(x=>`"${x}"`)
            .join(",");

          const military=await env.DB.prepare(`
            SELECT ${select}
            FROM tw_army
            WHERE "${schema.playerId}"=?
            LIMIT 1
          `).bind(player.id).first();

          if(!military)continue;

          const soldiersLoss=Math.floor(
            Number(losses.soldiers||0)/totalLoss
          );

          const unitsLoss=Math.floor(
            Number(losses.units||0)/totalLoss
          );

          const equipmentLoss=Math.floor(
            Number(losses.equipment||0)/totalLoss
          );

          const sets=[];
          const values=[];

          if(schema.soldiers){
            sets.push(`"${schema.soldiers}"=?`);
            values.push(
              Math.max(
                0,
                Number(military[schema.soldiers]||0)-
                soldiersLoss
              )
            );
          }

          if(schema.units){
            sets.push(`"${schema.units}"=?`);
            values.push(
              Math.max(
                0,
                Number(military[schema.units]||0)-
                unitsLoss
              )
            );
          }

          if(schema.equipment){
            sets.push(`"${schema.equipment}"=?`);
            values.push(
              Math.max(
                0,
                Number(military[schema.equipment]||0)-
                equipmentLoss
              )
            );
          }

          if(schema.power){
            const oldPower=Number(
              military[schema.power]||0
            );

            const newPower=Math.max(
              0,
              Math.floor(
                oldPower-
                soldiersLoss*0.02-
                unitsLoss*2-
                equipmentLoss*1.5
              )
            );

            sets.push(`"${schema.power}"=?`);
            values.push(newPower);
          }

          if(sets.length){
            values.push(player.id);

            batch.push(
              env.DB.prepare(`
                UPDATE tw_army
                SET ${sets.join(",")}
                WHERE "${schema.playerId}"=?
              `).bind(...values)
            );
          }
        }catch(e){
          console.log("TW ARMY LOSS ERROR",String(e));
        }
      }

      if(batch.length){
        await env.DB.batch(batch);
      }

      return;
    }

    for(const player of rows){
      try{
        const military=await env.DB.prepare(`
          SELECT soldiers,units,equipment,power
          FROM player_military
          WHERE player_id=?
          LIMIT 1
        `).bind(player.id).first();

        if(!military)continue;

        const soldiersLoss=Math.floor(
          Number(losses.soldiers||0)/totalLoss
        );

        const unitsLoss=Math.floor(
          Number(losses.units||0)/totalLoss
        );

        const equipmentLoss=Math.floor(
          Number(losses.equipment||0)/totalLoss
        );

        const newSoldiers=Math.max(
          0,
          Number(military.soldiers||0)-soldiersLoss
        );

        const newUnits=Math.max(
          0,
          Number(military.units||0)-unitsLoss
        );

        const newEquipment=Math.max(
          0,
          Number(military.equipment||0)-equipmentLoss
        );

        const newPower=Math.max(
          0,
          Math.floor(
            Number(military.power||0)-
            soldiersLoss*0.02-
            unitsLoss*2-
            equipmentLoss*1.5
          )
        );

        await env.DB.prepare(`
          UPDATE player_military
          SET soldiers=?,units=?,equipment=?,power=?
          WHERE player_id=?
        `).bind(
          newSoldiers,
          newUnits,
          newEquipment,
          newPower,
          player.id
        ).run();
      }catch(e){}
    }
  }catch(e){
    console.log("COUNTRY LOSSES ERROR",String(e));
  }
}

async function findEquipment(env,body){
  let itemId=Number(
    body.item_id||
    body.equipment_id||
    0
  );

  const equipmentName=String(
    body.equipment_name||
    body.equipment||
    ""
  ).trim();

  if(itemId>0){
    const item=await env.DB.prepare(`
      SELECT
        id,
        category_id,
        name,
        description,
        damage,
        defense,
        accuracy,
        range_value,
        recon,
        mobility,
        tech_level,
        price,
        stock,
        active
      FROM tw_store_items
      WHERE id=?
        AND active=1
      LIMIT 1
    `).bind(itemId).first();

    return item||null;
  }

  if(equipmentName){
    return await env.DB.prepare(`
      SELECT
        id,
        category_id,
        name,
        description,
        damage,
        defense,
        accuracy,
        range_value,
        recon,
        mobility,
        tech_level,
        price,
        stock,
        active
      FROM tw_store_items
      WHERE active=1
        AND LOWER(name)=LOWER(?)
      LIMIT 1
    `).bind(equipmentName).first();
  }

  return null;
}

async function getPlayerEquipment(
  env,
  playerId,
  equipmentId
){
  return await env.DB.prepare(`
    SELECT
      i.id AS inventory_id,
      i.player_id,
      i.item_id,
      i.amount,
      e.id,
      e.name,
      e.description,
      e.category_id,
      e.damage,
      e.defense,
      e.accuracy,
      e.range_value,
      e.recon,
      e.mobility,
      e.tech_level
    FROM tw_inventory i
    JOIN tw_store_items e ON e.id=i.item_id
    WHERE i.player_id=?
      AND i.item_id=?
      AND e.active=1
    LIMIT 1
  `).bind(
    playerId,
    equipmentId
  ).first();
}

async function consumeEquipment(
  env,
  playerId,
  equipmentId,
  amount
){
  const inventory=await getPlayerEquipment(
    env,
    playerId,
    equipmentId
  );

  if(!inventory){
    return{
      success:false,
      error:"equipment_not_owned",
      available:0
    };
  }

  const available=Number(
    inventory.amount||0
  );

  if(available<amount){
    return{
      success:false,
      error:"insufficient_equipment",
      available
    };
  }

  const updated=await env.DB.prepare(`
    UPDATE tw_inventory
    SET amount=amount-?
    WHERE id=?
      AND amount>=?
  `).bind(
    amount,
    inventory.inventory_id,
    amount
  ).run();

  if(!updated.success){
    return{
      success:false,
      error:"equipment_consume_failed"
    };
  }

  const after=await env.DB.prepare(`
    SELECT amount
    FROM tw_inventory
    WHERE id=?
    LIMIT 1
  `).bind(
    inventory.inventory_id
  ).first();

  return{
    success:true,
    equipment:inventory,
    used_amount:amount,
    remaining_amount:Number(
      after?.amount||0
    )
  };
}

async function createWar(request,env,player){
  const body=await readJson(request);

  const attackerCountryId=Number(
    player.country_id||0
  );

  const defenderCountryId=Number(
    body.defender_country_id||0
  );

  const terrain=String(
    body.terrain||"PLAINS"
  ).toUpperCase();

  if(!attackerCountryId){
  return json({
    success:false,
    error:"country_not_selected"
  },400);
}

if(!defenderCountryId){
  return json({
    success:false,
    error:"defender_country_required"
  },400);
}

if(attackerCountryId===defenderCountryId){
  return json({
    success:false,
    error:"cannot_attack_own_country"
  },400);
}

const attackerCountry=await getCountry(
  env,
  attackerCountryId
);

const defenderCountry=await getCountry(
  env,
  defenderCountryId
);

if(!attackerCountry){
  return json({
    success:false,
    error:"attacker_country_not_found"
  },404);
}

if(!defenderCountry){
  return json({
    success:false,
    error:"defender_country_not_found"
  },404);
}

const existing=await env.DB.prepare(`
  SELECT id
  FROM tw_wars
  WHERE(
    attacker_country_id=? AND
    defender_country_id=?
  )
  OR(
    attacker_country_id=? AND
    defender_country_id=?
  )
  AND status IN(
    'PREPARATION',
    'ACTIVE',
    'CEASEFIRE'
  )
  LIMIT 1
`).bind(
  attackerCountryId,
  defenderCountryId,
  defenderCountryId,
  attackerCountryId
).first();

if(existing){
  return json({
    success:false,
    error:"war_already_exists",
    war_id:existing.id
  },409);
}

const alliance=await getPlayerAlliance(
  env,
  player.id
);

const attackerAllianceId=
  alliance?alliance.id:null;

const inserted=await env.DB.prepare(`
  INSERT INTO tw_wars(
    attacker_country_id,
    defender_country_id,
    attacker_alliance_id,
    status,
    phase,
    terrain,
    started_at
  )
  VALUES(
    ?,
    ?,
    ?,
    'ACTIVE',
    'MOBILIZATION',
    ?,
    CURRENT_TIMESTAMP
  )
  RETURNING id
`).bind(
  attackerCountryId,
  defenderCountryId,
  attackerAllianceId,
  terrain
).first();

if(!inserted){
  return json({
    success:false,
    error:"war_create_failed"
  },500);
}

const warId=inserted.id;

await env.DB.batch([
  env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status,
      joined_at
    )
    VALUES(
      ?,
      ?,
      ?,
      'ATTACKER',
      'ACCEPTED',
      CURRENT_TIMESTAMP
    )
  `).bind(
    warId,
    attackerCountryId,
    attackerAllianceId
  ),
  env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status,
      joined_at
    )
    VALUES(
      ?,
      ?,
      NULL,
      'DEFENDER',
      'ACCEPTED',
      CURRENT_TIMESTAMP
    )
  `).bind(
    warId,
    defenderCountryId
  )
]);

await logWarEvent(
  env,
  warId,
  attackerCountryId,
  player.id,
  "WAR_CREATED",
  `کشور ${attackerCountry.name} به کشور ${defenderCountry.name} اعلان جنگ کرد.`
);

await createWarNews(
  env,
  `جنگ میان ${attackerCountry.name} و ${defenderCountry.name} آغاز شد`,
  `کشور ${attackerCountry.name} به کشور ${defenderCountry.name} اعلان جنگ کرد.`
);

return json({
  success:true,
  war_id:warId,
  war:await getWar(env,warId)
});
}

async function listWars(request,env){
  const url=new URL(request.url);
  const status=url.searchParams.get("status");

  let query=`
    SELECT
      w.*,
      ca.name AS attacker_country_name,
      ca.code AS attacker_country_code,
      ca.flag AS attacker_country_flag,
      cd.name AS defender_country_name,
      cd.code AS defender_country_code,
      cd.flag AS defender_country_flag
    FROM tw_wars w
    LEFT JOIN countries ca
      ON ca.id=w.attacker_country_id
    LEFT JOIN countries cd
      ON cd.id=w.defender_country_id
  `;

  const values=[];

  if(status){
    query+=` WHERE w.status=?`;
    values.push(
      String(status).toUpperCase()
    );
  }

  query+=`
    ORDER BY w.id DESC
    LIMIT 100
  `;

  const result=await env.DB.prepare(
    query
  ).bind(...values).all();

  return json({
    success:true,
    wars:result.results||[]
  });
}

async function warDetails(request,env,warId){
  const war=await getWar(env,warId);

  if(!war){
    return json({
      success:false,
      error:"war_not_found"
    },404);
  }

  const participants=await env.DB.prepare(`
    SELECT
      p.*,
      c.name AS country_name,
      c.code AS country_code,
      c.flag AS country_flag
    FROM tw_war_participants p
    LEFT JOIN countries c
      ON c.id=p.country_id
    WHERE p.war_id=?
    ORDER BY p.side ASC,p.id ASC
  `).bind(warId).all();

  const battles=await env.DB.prepare(`
    SELECT *
    FROM tw_battles
    WHERE war_id=?
    ORDER BY id DESC
    LIMIT 50
  `).bind(warId).all();

  const logs=await env.DB.prepare(`
    SELECT *
    FROM tw_war_logs
    WHERE war_id=?
    ORDER BY id DESC
    LIMIT 100
  `).bind(warId).all();

  return json({
    success:true,
    war,
    participants:participants.results||[],
    battles:battles.results||[],
    logs:logs.results||[]
  });
}

async function joinWar(request,env,player,warId){
  const body=await readJson(request);
  const side=String(body.side||"").toUpperCase();
  const countryId=Number(player.country_id||0);

  if(!countryId){
    return json({
      success:false,
      error:"country_not_selected"
    },400);
  }

  if(side!=="ATTACKER"&&side!=="DEFENDER"){
    return json({
      success:false,
      error:"invalid_side"
    },400);
  }

  const war=await getWar(env,warId);

  if(!war){
    return json({
      success:false,
      error:"war_not_found"
    },404);
  }

  if(
    war.status==="ENDED"||
    war.status==="PEACE"
  ){
    return json({
      success:false,
      error:"war_closed"
    },400);
  }

  if(
    Number(war.attacker_country_id)===countryId||
    Number(war.defender_country_id)===countryId
  ){
    return json({
      success:false,
      error:"already_main_participant"
    },409);
  }

  const existing=await env.DB.prepare(`
    SELECT *
    FROM tw_war_participants
    WHERE war_id=?
      AND country_id=?
      AND status='ACCEPTED'
    LIMIT 1
  `).bind(
    warId,
    countryId
  ).first();

  if(existing){
    return json({
      success:false,
      error:"already_participant"
    },409);
  }

  const alliance=await getPlayerAlliance(
    env,
    player.id
  );

  const allianceId=
    alliance?alliance.id:null;

  const country=await getCountry(
    env,
    countryId
  );

  if(!country){
    return json({
      success:false,
      error:"country_not_found"
    },404);
  }

  await env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status,
      joined_at
    )
    VALUES(
      ?,
      ?,
      ?,
      ?,
      'ACCEPTED',
      CURRENT_TIMESTAMP
    )
  `).bind(
    warId,
    countryId,
    allianceId,
    side
  ).run();

  await logWarEvent(
    env,
    warId,
    countryId,
    player.id,
    "COUNTRY_JOINED",
    `کشور ${country.name} به عنوان ${side==="ATTACKER"?"مهاجم":"مدافع"} وارد جنگ شد.`
  );

  await createWarNews(
    env,
    `${country.name} وارد جنگ شد`,
    `کشور ${country.name} به عنوان ${side==="ATTACKER"?"مهاجم":"مدافع"} وارد جنگ شد.`
  );

  return json({
    success:true,
    message:"country_joined",
    war_id:warId
  });
}

async function leaveWar(request,env,player,warId){
  const countryId=Number(player.country_id||0);

  if(!countryId){
    return json({
      success:false,
      error:"country_not_selected"
    },400);
  }

  const war=await getWar(env,warId);

  if(!war){
    return json({
      success:false,
      error:"war_not_found"
    },404);
  }

  if(
    countryId===Number(war.attacker_country_id)||
    countryId===Number(war.defender_country_id)
  ){
    return json({
      success:false,
      error:"main_participant_cannot_leave"
    },400);
  }

  const participant=await getWarParticipant(
    env,
    warId,
    countryId
  );

  if(!participant){
    return json({
      success:false,
      error:"not_participant"
    },404);
  }

  const country=await getCountry(
    env,
    countryId
  );

  if(!country){
    return json({
      success:false,
      error:"country_not_found"
    },404);
  }

  await env.DB.prepare(`
    UPDATE tw_war_participants
    SET
      status='LEFT',
      left_at=CURRENT_TIMESTAMP
    WHERE war_id=?
      AND country_id=?
  `).bind(
    warId,
    countryId
  ).run();

  await logWarEvent(
    env,
    warId,
    countryId,
    player.id,
    "COUNTRY_LEFT",
    `کشور ${country.name} از جنگ خارج شد.`
  );

  await createWarNews(
    env,
    `${country.name} از جنگ خارج شد`,
    `کشور ${country.name} از جنگ خارج شد.`
  );

  return json({
    success:true,
    message:"country_left"
  });
}

async function runBattle(request,env,player,warId){
  const body=await readJson(request);
  const terrain=String(
    body.terrain||"PLAINS"
  ).toUpperCase();

  const countryId=Number(
    player.country_id||0
  );

  if(!countryId){
    return json({
      success:false,
      error:"country_not_selected"
    },400);
  }

  const war=await getWar(env,warId);

  if(!war){
    return json({
      success:false,
      error:"war_not_found"
    },404);
  }

  if(war.status!=="ACTIVE"){
    return json({
      success:false,
      error:"war_not_active"
    },400);
  }

  const isAttacker=
    Number(war.attacker_country_id)===countryId;

  const isDefender=
    Number(war.defender_country_id)===countryId;

  if(!isAttacker&&!isDefender){
    return json({
      success:false,
      error:"only_main_war_countries_can_battle"
    },403);
  }

  const attacker=await getCountryMilitary(
    env,
    war.attacker_country_id
  );

  const defender=await getCountryMilitary(
    env,
    war.defender_country_id
  );

  if(
    attacker.soldiers<=0&&
    attacker.units<=0
  ){
    return json({
      success:false,
      error:"attacker_has_no_forces"
    },400);
  }

  if(
    defender.soldiers<=0&&
    defender.units<=0
  ){
    return json({
      success:false,
      error:"defender_has_no_forces"
    },400);
  }

  let attackerEquipment=null;
  let defenderEquipment=null;
  let consumedEquipment=null;

  const requestedItem=
    body.item_id||
    body.equipment_id||
    body.equipment_name||
    body.equipment;

  if(requestedItem){
    const equipment=await findEquipment(
      env,
      body
    );

    if(!equipment){
      return json({
        success:false,
        error:"equipment_not_found",
        message:"تجهیزات انتخاب‌شده پیدا نشد."
      },404);
    }

    const amount=Math.max(
      1,
      Number(body.amount||1)
    );

    const consume=await consumeEquipment(
      env,
      player.id,
      equipment.id,
      amount
    );

    if(!consume.success){
      return json({
        success:false,
        error:consume.error,
        message:"موجودی این تجهیزات کافی نیست.",
        equipment:{
          id:equipment.id,
          name:equipment.name
        },
        available:consume.available||0,
        requested:amount
      },400);
    }

    consumedEquipment={
      id:equipment.id,
      name:equipment.name,
      amount,
      remaining_amount:
        consume.remaining_amount
    };

    if(isAttacker){
      attackerEquipment=equipment;
    }else{
      defenderEquipment=equipment;
    }
  }

  const battle=calculateBattle(
    attacker,
    defender,
    terrain,
    attackerEquipment,
    defenderEquipment
  );

  await applyCountryLosses(
    env,
    war.attacker_country_id,
    battle.attacker_losses
  );

  await applyCountryLosses(
    env,
    war.defender_country_id,
    battle.defender_losses
  );

  await env.DB.prepare(`
    INSERT INTO tw_battles(
      war_id,
      terrain,
      attacker_strength,
      defender_strength,
      attacker_losses,
      defender_losses,
      winner,
      created_at
    )
    VALUES(
      ?,
      ?,
      ?,
      ?,
      ?,
      ?,
      ?,
      CURRENT_TIMESTAMP
    )
  `).bind(
    warId,
    terrain,
    battle.attacker_strength,
    battle.defender_strength,
    JSON.stringify(battle.attacker_losses),
    JSON.stringify(battle.defender_losses),
    battle.winner
  ).run();

  await logWarEvent(
    env,
    warId,
    countryId,
    player.id,
    "BATTLE",
    `نبرد میان ${war.attacker_country_name} و ${war.defender_country_name} در زمین ${terrain} انجام شد. نتیجه: ${battle.winner}.`
  );

  let battleNewsContent="";

  if(battle.winner==="ATTACKER"){
    battleNewsContent=
      `در نبرد میان ${war.attacker_country_name} و ${war.defender_country_name}، ${war.attacker_country_name} برتری به دست آورد.`;
  }else if(battle.winner==="DEFENDER"){
    battleNewsContent=
      `در نبرد میان ${war.attacker_country_name} و ${war.defender_country_name}، ${war.defender_country_name} برتری به دست آورد.`;
  }else{
    battleNewsContent=
      `نبرد میان ${war.attacker_country_name} و ${war.defender_country_name} بدون برتری تعیین‌کننده به پایان رسید.`;
  }

  if(consumedEquipment){
    battleNewsContent+=
      ` نیروهای ${isAttacker?"مهاجم":"مدافع"} از ${consumedEquipment.name} استفاده کردند.`;
  }

  await createWarNews(
    env,
    `نبرد میان ${war.attacker_country_name} و ${war.defender_country_name}`,
    battleNewsContent
  );

  const attackerAfter=await getCountryMilitary(
    env,
    war.attacker_country_id
  );

  const defenderAfter=await getCountryMilitary(
    env,
    war.defender_country_id
  );

  let warEnded=false;
  let winnerCountryId=null;

  const attackerDestroyed=
    attackerAfter.soldiers<=0&&
    attackerAfter.units<=0;

  const defenderDestroyed=
    defenderAfter.soldiers<=0&&
    defenderAfter.units<=0;

  if(
    attackerDestroyed&&
    !defenderDestroyed
  ){
    warEnded=true;
    winnerCountryId=
      Number(war.defender_country_id);
  }else if(
    defenderDestroyed&&
    !attackerDestroyed
  ){
    warEnded=true;
    winnerCountryId=
      Number(war.attacker_country_id);
  }

  if(warEnded){
    await env.DB.prepare(`
      UPDATE tw_wars
      SET
        status='ENDED',
        phase='PEACE',
        winner_country_id=?,
        ended_at=CURRENT_TIMESTAMP
      WHERE id=?
    `).bind(
      winnerCountryId,
      warId
    ).run();

    const winnerCountry=await getCountry(
      env,
      winnerCountryId
    );

    const loserCountryId=
      winnerCountryId===
      Number(war.attacker_country_id)
        ?Number(war.defender_country_id)
        :Number(war.attacker_country_id);

    const loserCountry=await getCountry(
      env,
      loserCountryId
    );

    await logWarEvent(
      env,
      warId,
      winnerCountryId,
      player.id,
      "WAR_ENDED",
      `جنگ به پایان رسید. ${winnerCountry.name} پیروز شد.`
    );

    await createWarNews(
      env,
      `جنگ میان ${war.attacker_country_name} و ${war.defender_country_name} پایان یافت`,
      `جنگ میان ${war.attacker_country_name} و ${war.defender_country_name} به پایان رسید. کشور ${winnerCountry.name} پیروز شد و کشور ${loserCountry.name} شکست خورد.`
    );
  }

  return json({
    success:true,
    battle,
    equipment_used:consumedEquipment,
    war_ended:warEnded,
    winner_country_id:winnerCountryId,
    attacker:{
      country_id:Number(war.attacker_country_id),
      country_name:war.attacker_country_name,
      soldiers:attackerAfter.soldiers,
      units:attackerAfter.units,
      equipment:attackerAfter.equipment,
      power:attackerAfter.power
    },
    defender:{
      country_id:Number(war.defender_country_id),
      country_name:war.defender_country_name,
      soldiers:defenderAfter.soldiers,
      units:defenderAfter.units,
      equipment:defenderAfter.equipment,
      power:defenderAfter.power
    }
  });
    }
