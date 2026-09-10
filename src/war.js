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

const json=(data,status=200)=>new Response(
  JSON.stringify(data),
  {
    status,
    headers:{
      "content-type":"application/json;charset=UTF-8",
      "cache-control":"no-store",
      "access-control-allow-origin":"*"
    }
  }
);

const readJson=async request=>{
  try{
    return await request.json();
  }catch{
    return {};
  }
};

const getToken=request=>
  (request.headers.get("authorization")||"")
  .replace(/^Bearer\s+/i,"")
  .trim();


async function getPlayer(request,env){

  const token=getToken(request);

  if(
    !token||
    !env.AUTH_KV||
    !env.DB
  ){
    return null;
  }

  const raw=await env.AUTH_KV.get(
    `session:${token}`
  );

  if(!raw){
    return null;
  }

  let session;

  try{
    session=JSON.parse(raw);
  }catch{
    return null;
  }

  if(!session?.player_id){
    return null;
  }

  return await env.DB.prepare(`
    SELECT
      id,
      username,
      telegram_id,
      country_id
    FROM players
    WHERE id=?
    LIMIT 1
  `).bind(
    session.player_id
  ).first();
}


async function getCountry(env,countryId){

  if(!countryId){
    return null;
  }

  return await env.DB.prepare(`
    SELECT
      id,
      name,
      code,
      flag,
      treasury,
      population
    FROM countries
    WHERE id=?
    LIMIT 1
  `).bind(
    countryId
  ).first();
}


async function getPlayerAlliance(env,playerId){

  return await env.DB.prepare(`
    SELECT
      am.alliance_id,
      am.player_id,
      am.role,
      a.name,
      a.tag,
      a.status
    FROM tw_alliance_members am
    INNER JOIN tw_alliances a
      ON a.id=am.alliance_id
    WHERE am.player_id=?
      AND a.status='ACTIVE'
    LIMIT 1
  `).bind(
    playerId
  ).first();
}


async function getWar(env,warId){

  return await env.DB.prepare(`
    SELECT
      w.*,

      ac.name AS attacker_country_name,
      ac.code AS attacker_country_code,
      ac.flag AS attacker_country_flag,

      dc.name AS defender_country_name,
      dc.code AS defender_country_code,
      dc.flag AS defender_country_flag

    FROM tw_wars w

    INNER JOIN countries ac
      ON ac.id=w.attacker_country_id

    INNER JOIN countries dc
      ON dc.id=w.defender_country_id

    WHERE w.id=?
    LIMIT 1
  `).bind(
    warId
  ).first();
}


async function getWarParticipant(
  env,
  warId,
  countryId
){

  return await env.DB.prepare(`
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
}


async function logWarEvent(
  env,
  warId,
  eventType,
  playerId=null,
  countryId=null,
  data={}
){

  try{

    await env.DB.prepare(`
      INSERT INTO tw_war_logs(
        war_id,
        event_type,
        player_id,
        country_id,
        data
      )
      VALUES(?,?,?,?,?)
    `).bind(
      warId,
      eventType,
      playerId,
      countryId,
      JSON.stringify(data)
    ).run();

  }catch{}
}


async function createWarNews(
  env,
  title,
  content
){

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

    console.log(
      "WAR NEWS INSERT ERROR",
      String(e)
    );

  }
}


async function getCountryMilitary(
  env,
  countryId
){

  const playersResult=
    await env.DB.prepare(`
      SELECT id
      FROM players
      WHERE country_id=?
    `).bind(
      countryId
    ).all();

  const players=
    playersResult.results||[];

  let soldiers=0;
  let moraleTotal=0;
  let moralePlayers=0;
  let units=0;
  let attack=0;
  let defense=0;
  let accuracy=0;
  let rangeValue=0;
  let recon=0;
  let mobility=0;
  let technology=0;
  let air=0;
  let ground=0;
  let naval=0;


  for(const player of players){

    const army=
      await env.DB.prepare(`
        SELECT
          soldiers,
          morale
        FROM tw_army
        WHERE player_id=?
        LIMIT 1
      `).bind(
        player.id
      ).first();


    if(army){

      soldiers+=Math.max(
        0,
        Number(army.soldiers||0)
      );

      const morale=Math.max(
        0,
        Math.min(
          100,
          Number(army.morale??100)
        )
      );

      moraleTotal+=morale;
      moralePlayers++;

    }


    const inventory=
      await env.DB.prepare(`
        SELECT
          i.amount,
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
          ON s.id=i.item_id

        WHERE i.player_id=?
          AND i.amount>0
          AND s.active=1
      `).bind(
        player.id
      ).all();


    const items=
      inventory.results||[];


    for(const item of items){

      const amount=Math.max(
        0,
        Number(item.amount||0)
      );

      units+=amount;

      attack+=
        Number(item.damage||0)*
        amount;

      defense+=
        Number(item.defense||0)*
        amount;

      accuracy+=
        Number(item.accuracy||0)*
        amount;

      rangeValue+=
        Number(item.range_value||0)*
        amount;

      recon+=
        Number(item.recon||0)*
        amount;

      mobility+=
        Number(item.mobility||0)*
        amount;

      technology+=
        Number(item.tech_level||1)*
        amount;


      if(Number(item.category_id)===1){

        air+=amount;

      }else if(Number(item.category_id)===2){

        ground+=amount;

      }else if(Number(item.category_id)===3){

        naval+=amount;

      }

    }

  }


  const morale=
    moralePlayers>0
      ? moraleTotal/moralePlayers
      : 0;


  let readiness=0;


  if(
    soldiers>0||
    units>0
  ){

    const personnelFactor=
      Math.min(
        100,
        soldiers>0
          ? 50+
            Math.log10(
              soldiers+1
            )*8
          : 20
      );


    const equipmentFactor=
      units>0
        ? Math.min(
            100,
            40+
            Math.log10(
              units+1
            )*12
          )
        : 20;


    readiness=
      morale*0.45+
      personnelFactor*0.25+
      equipmentFactor*0.3;

  }


  readiness=Math.max(
    0,
    Math.min(
      100,
      Math.round(readiness)
    )
  );


  return {
    country_id:countryId,
    players:players.length,
    soldiers,
    units,
    morale:Math.round(morale),
    readiness,
    attack:Math.round(attack),
    defense:Math.round(defense),
    accuracy:Math.round(accuracy),
    range:Math.round(rangeValue),
    recon:Math.round(recon),
    mobility:Math.round(mobility),
    technology:Math.round(technology),
    air,
    ground,
    naval
  };

}


function terrainModifier(
  terrain,
  side
){

  const t=
    String(
      terrain||""
    ).toUpperCase();


  const modifiers={

    PLAINS:{
      attacker:1.02,
      defender:1.03
    },

    DESERT:{
      attacker:0.96,
      defender:0.98
    },

    MOUNTAIN:{
      attacker:0.72,
      defender:1.28
    },

    URBAN:{
      attacker:0.76,
      defender:1.24
    },

    FOREST:{
      attacker:0.84,
      defender:1.12
    },

    COASTAL:{
      attacker:1,
      defender:1
    },

    SEA:{
      attacker:1,
      defender:1
    }

  };


  const x=
    modifiers[t]||
    modifiers.PLAINS;


  return side==="attacker"
    ? x.attacker
    : x.defender;

}


function randomFactor(
  min,
  max
){

  return min+
    Math.random()*
    (max-min);

}


function calculateLogistics(
  military
){

  const mobility=
    Math.min(
      100,
      military.mobility/
      Math.max(
        1,
        military.units
      )
    );


  const recon=
    Math.min(
      100,
      military.recon/
      Math.max(
        1,
        military.units
      )
    );


  const technology=
    Math.min(
      100,
      military.technology/
      Math.max(
        1,
        military.units
      )*10
    );


  const logistics=
    military.readiness*0.45+
    mobility*0.2+
    recon*0.15+
    technology*0.2;


  return Math.max(
    0,
    Math.min(
      100,
      Math.round(logistics)
    )
  );

}


function calculateSupport(
  military
){

  let support=0;


  if(military.air>0){

    support+=25;

  }


  if(military.naval>0){

    support+=15;

  }


  if(military.recon>0){

    support+=10;

  }


  support+=Math.min(
    25,
    military.accuracy/
    Math.max(
      1,
      military.units
    )*
    0.25
  );


  return Math.max(
    0,
    Math.min(
      75,
      Math.round(support)
    )
  );

}


function calculateCombatStrength(
  military,
  side,
  terrain
){

  const logistics=
    calculateLogistics(
      military
    );

  const support=
    calculateSupport(
      military
    );

  const terrainFactor=
    terrainModifier(
      terrain,
      side
    );

  const moraleFactor=
    0.65+
    (military.morale/100)*
    0.35;

  const readinessFactor=
    0.65+
    (military.readiness/100)*
    0.35;

  const logisticsFactor=
    0.75+
    (logistics/100)*
    0.25;

  const supportFactor=
    1+
    (support/100)*
    0.2;

  const equipmentFactor=
    military.units>0
      ? Math.log10(
          military.units+1
        )*20
      : 0;

  const personnelFactor=
    military.soldiers>0
      ? Math.log10(
          military.soldiers+1
        )*15
      : 0;

  const technologyFactor=
    1+
    (
      Math.min(
        100,
        military.technology/
        Math.max(
          1,
          military.units
        )*
        10
      )/100
    )*
    0.15;


  const base=
    (
      equipmentFactor+
      personnelFactor
    )*
    moraleFactor*
    readinessFactor*
    logisticsFactor*
    supportFactor*
    technologyFactor;


  return Math.max(
    1,
    base*terrainFactor
  );

}


function calculateBattle(
  attacker,
  defender,
  terrain
){

  const attackerStrength=
    calculateCombatStrength(
      attacker,
      "attacker",
      terrain
    );


  const defenderStrength=
    calculateCombatStrength(
      defender,
      "defender",
      terrain
    );


  const attackerRoll=
    attackerStrength*
    randomFactor(
      0.88,
      1.12
    );


  const defenderRoll=
    defenderStrength*
    randomFactor(
      0.88,
      1.12
    );


  const attackerAdvantage=
    attackerRoll/
    (
      attackerRoll+
      defenderRoll
    );


  const defenderAdvantage=
    defenderRoll/
    (
      attackerRoll+
      defenderRoll
    );


  const totalPersonnel=Math.max(
    1,
    attacker.soldiers+
    defender.soldiers
  );


  const totalEquipment=Math.max(
    1,
    attacker.units+
    defender.units
  );


  let attackerLossRate=
    0.008+
    (
      defenderAdvantage*
      0.035
    );


  let defenderLossRate=
    0.008+
    (
      attackerAdvantage*
      0.035
    );


  if(attacker.readiness<40){

    attackerLossRate+=0.008;

  }


  if(defender.readiness<40){

    defenderLossRate+=0.008;

  }


  if(attacker.morale<40){

    attackerLossRate+=0.006;

  }


  if(defender.morale<40){

    defenderLossRate+=0.006;

  }


  attackerLossRate=
    Math.min(
      0.12,
      attackerLossRate
    );


  defenderLossRate=
    Math.min(
      0.12,
      defenderLossRate
    );


  const attackerLosses=
    Math.min(
      attacker.soldiers,
      Math.max(
        0,
        Math.round(
          attacker.soldiers*
          attackerLossRate
        )
      )
    );


  const defenderLosses=
    Math.min(
      defender.soldiers,
      Math.max(
        0,
        Math.round(
          defender.soldiers*
          defenderLossRate
        )
      )
    );


  const attackerEquipmentLosses=
    Math.min(
      attacker.units,
      Math.max(
        0,
        Math.round(
          attacker.units*
          (
            0.004+
            defenderAdvantage*
            0.018
          )
        )
      )
    );


  const defenderEquipmentLosses=
    Math.min(
      defender.units,
      Math.max(
        0,
        Math.round(
          defender.units*
          (
            0.004+
            attackerAdvantage*
            0.018
          )
        )
      )
    );


  let result="STALEMATE";


  if(
    attackerRoll>
    defenderRoll*1.2
  ){

    result="ATTACKER_ADVANTAGE";

  }else if(
    defenderRoll>
    attackerRoll*1.2
  ){

    result="DEFENDER_ADVANTAGE";

  }else if(
    attackerRoll>
    defenderRoll*1.05
  ){

    result="ATTACKER_ADVANTAGE";

  }else if(
    defenderRoll>
    attackerRoll*1.05
  ){

    result="DEFENDER_ADVANTAGE";

  }


  const ammunitionUsed=
    Math.max(
      0,
      Math.round(
        totalEquipment*
        randomFactor(
          2,
          6
        )
      )
    );


  const fuelUsed=
    Math.max(
      0,
      Math.round(
        (
          attacker.air+
          defender.air+
          attacker.mobility+
          defender.mobility
        )*
        randomFactor(
          1,
          3
        )
      )
    );


  return {

    result,

    attacker_strength:
      Math.round(
        attackerStrength
      ),

    defender_strength:
      Math.round(
        defenderStrength
      ),

    attacker_losses:
      attackerLosses,

    defender_losses:
      defenderLosses,

    attacker_equipment_losses:
      attackerEquipmentLosses,

    defender_equipment_losses:
      defenderEquipmentLosses,

    ammunition_used:
      ammunitionUsed,

    fuel_used:
      fuelUsed,

    attacker_logistics:
      calculateLogistics(
        attacker
      ),

    defender_logistics:
      calculateLogistics(
        defender
      ),

    attacker_support:
      calculateSupport(
        attacker
      ),

    defender_support:
      calculateSupport(
        defender
      ),

    attacker_roll:
      Math.round(
        attackerRoll
      ),

    defender_roll:
      Math.round(
        defenderRoll
      ),

    terrain

  };

}


async function applyCountryLosses(
  env,
  countryId,
  personnelLosses,
  equipmentLosses
){

  const playersResult=
    await env.DB.prepare(`
      SELECT id
      FROM players
      WHERE country_id=?
      ORDER BY id ASC
    `).bind(
      countryId
    ).all();


  const players=
    playersResult.results||[];


  if(!players.length){

    return;

  }


  let remainingPersonnel=
    Math.max(
      0,
      Math.floor(
        personnelLosses
      )
    );


  let remainingEquipment=
    Math.max(
      0,
      Math.floor(
        equipmentLosses
      )
    );


  for(const player of players){

    if(
      remainingPersonnel<=0&&
      remainingEquipment<=0
    ){

      break;

    }


    const army=
      await env.DB.prepare(`
        SELECT
          soldiers,
          morale
        FROM tw_army
        WHERE player_id=?
        LIMIT 1
      `).bind(
        player.id
      ).first();


    if(
      army&&
      remainingPersonnel>0
    ){

      const soldiers=
        Math.max(
          0,
          Number(
            army.soldiers||0
          )
        );


      const loss=
        Math.min(
          soldiers,
          remainingPersonnel
        );


      const nextSoldiers=
        soldiers-loss;


      const nextMorale=
        Math.max(
          0,
          Math.min(
            100,
            Number(
              army.morale??100
            )-
            Math.ceil(
              loss/
              Math.max(
                1,
                soldiers
              )*
              8
            )
          )
        );


      await env.DB.prepare(`
        UPDATE tw_army
        SET
          soldiers=?,
          morale=?
        WHERE player_id=?
      `).bind(
        nextSoldiers,
        nextMorale,
        player.id
      ).run();


      remainingPersonnel-=loss;

    }


    if(
      remainingEquipment>0
    ){

      const inv=
        await env.DB.prepare(`
          SELECT
            item_id,
            amount
          FROM tw_inventory
          WHERE player_id=?
            AND amount>0
          ORDER BY item_id ASC
        `).bind(
          player.id
        ).all();


      for(
        const item of
        inv.results||[]
      ){

        if(
          remainingEquipment<=0
        ){

          break;

        }


        const amount=
          Math.max(
            0,
            Number(
              item.amount||0
            )
          );


        const loss=
          Math.min(
            amount,
            remainingEquipment
          );


        if(loss>0){

          const next=
            amount-loss;


          await env.DB.prepare(`
            UPDATE tw_inventory
            SET
              amount=?,
              updated_at=CURRENT_TIMESTAMP
            WHERE player_id=?
              AND item_id=?
          `).bind(
            next,
            player.id,
            item.item_id
          ).run();


          remainingEquipment-=loss;

        }

      }

    }

  }

}


async function createWar(
  request,
  env,
  player
){

  if(!player.country_id){

    return json({
      success:false,
      error:"country_required"
    },400);

  }


  const body=
    await readJson(request);


  const defenderCountryId=
    Number(
      body.defender_country_id
    );


  const terrain=
    String(
      body.terrain||
      "PLAINS"
    ).toUpperCase();


  if(!defenderCountryId){

    return json({
      success:false,
      error:"defender_country_id_required"
    },400);

  }


  if(
    defenderCountryId===
    Number(
      player.country_id
    )
  ){

    return json({
      success:false,
      error:"cannot_attack_own_country"
    },400);

  }


  const defender=
    await getCountry(
      env,
      defenderCountryId
    );


  if(!defender){

    return json({
      success:false,
      error:"defender_country_not_found"
    },404);

  }


  const attackerAlliance=
    await getPlayerAlliance(
      env,
      player.id
    );


  const attackerCountry=
    await getCountry(
      env,
      player.country_id
    );


  const existing=
    await env.DB.prepare(`
      SELECT id
      FROM tw_wars
      WHERE
        (
          (
            attacker_country_id=?
            AND
            defender_country_id=?
          )
          OR
          (
            attacker_country_id=?
            AND
            defender_country_id=?
          )
        )
        AND
        status IN(
          'PREPARATION',
          'ACTIVE',
          'CEASEFIRE'
        )
      LIMIT 1
    `).bind(
      player.country_id,
      defenderCountryId,
      defenderCountryId,
      player.country_id
    ).first();


  if(existing){

    return json({
      success:false,
      error:"war_already_exists",
      war_id:existing.id
    },409);

  }


  const result=
    await env.DB.prepare(`
      INSERT INTO tw_wars(
        attacker_country_id,
        defender_country_id,
        attacker_alliance_id,
        status,
        phase,
        started_at
      )
      VALUES(
        ?,
        ?,
        ?,
        ?,
        ?,
        CURRENT_TIMESTAMP
      )
    `).bind(
      player.country_id,
      defenderCountryId,
      attackerAlliance?.alliance_id||null,
      WAR_STATUS.ACTIVE,
      WAR_PHASE.MOBILIZATION
    ).run();


  const warId=
    result.meta?.last_row_id;


  await env.DB.batch([

  env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status
    )
    VALUES(?,?,?,?,?)
  `).bind(
    warId,
    player.country_id,
    attackerAlliance?.alliance_id||null,
    "ATTACKER",
    PARTICIPANT_STATUS.ACCEPTED
  ),

  env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status
    )
    VALUES(?,?,?,?,?)
  `).bind(
    warId,
    defenderCountryId,
    null,
    "DEFENDER",
    PARTICIPANT_STATUS.ACCEPTED
  )

]);


await logWarEvent(
  env,
  warId,
  "WAR_CREATED",
  player.id,
  player.country_id,
  {
    defender_country_id:
      defenderCountryId,
    terrain
  }
);


await createWarNews(
  env,
  `جنگ میان ${attackerCountry.name} و ${defender.name} آغاز شد`,
  `کشور ${attackerCountry.name} به کشور ${defender.name} اعلان جنگ کرد.`
);


return json({
  success:true,
  war:
    await getWar(
      env,
      warId
    ),
  message:
    "جنگ با موفقیت ایجاد شد"
});

}


async function listWars(
  request,
  env
){

  const url=
    new URL(
      request.url
    );

  const status=
    url.searchParams.get(
      "status"
    );

  let result;

  if(status){

    result=
      await env.DB.prepare(`
        SELECT
          w.*,
          ac.name AS attacker_country_name,
          dc.name AS defender_country_name

        FROM tw_wars w

        INNER JOIN countries ac
          ON ac.id=w.attacker_country_id

        INNER JOIN countries dc
          ON dc.id=w.defender_country_id

        WHERE w.status=?

        ORDER BY w.id DESC
        LIMIT 100
      `).bind(
        status
      ).all();

  }else{

    result=
      await env.DB.prepare(`
        SELECT
          w.*,
          ac.name AS attacker_country_name,
          dc.name AS defender_country_name

        FROM tw_wars w

        INNER JOIN countries ac
          ON ac.id=w.attacker_country_id

        INNER JOIN countries dc
          ON dc.id=w.defender_country_id

        ORDER BY w.id DESC
        LIMIT 100
      `).all();

  }

  return json({
    success:true,
    wars:
      result.results||[]
  });

}


async function warDetails(
  request,
  env,
  warId
){

  const war=
    await getWar(
      env,
      warId
    );

  if(!war){

    return json({
      success:false,
      error:"war_not_found"
    },404);

  }

  const participants=
    (
      await env.DB.prepare(`
        SELECT
          wp.*,
          c.name AS country_name,
          c.code AS country_code,
          c.flag AS country_flag

        FROM tw_war_participants wp

        INNER JOIN countries c
          ON c.id=wp.country_id

        WHERE wp.war_id=?

        ORDER BY wp.side,wp.id
      `).bind(
        warId
      ).all()
    ).results||[];

  const battles=
    (
      await env.DB.prepare(`
        SELECT *
        FROM tw_battles
        WHERE war_id=?
        ORDER BY id DESC
        LIMIT 50
      `).bind(
        warId
      ).all()
    ).results||[];

  const logs=
    (
      await env.DB.prepare(`
        SELECT *
        FROM tw_war_logs
        WHERE war_id=?
        ORDER BY id DESC
        LIMIT 100
      `).bind(
        warId
      ).all()
    ).results||[];

  return json({
    success:true,
    war,
    participants,
    battles,
    logs
  });

}


async function joinWar(
  request,
  env,
  player,
  warId
){

  if(!player.country_id){

    return json({
      success:false,
      error:"country_required"
    },400);

  }

  const war=
    await getWar(
      env,
      warId
    );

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
    },409);

  }

  const existing=
    await getWarParticipant(
      env,
      warId,
      player.country_id
    );

  if(existing){

    return json({
      success:false,
      error:"already_participant"
    },409);

  }

  const body=
    await readJson(request);

  const side=
    String(
      body.side||""
    ).toUpperCase();

  if(
    side!=="ATTACKER"&&
    side!=="DEFENDER"
  ){

    return json({
      success:false,
      error:"side_required"
    },400);

  }

  const alliance=
    await getPlayerAlliance(
      env,
      player.id
    );

  await env.DB.prepare(`
    INSERT INTO tw_war_participants(
      war_id,
      country_id,
      alliance_id,
      side,
      status
    )
    VALUES(?,?,?,?,?)
  `).bind(
    warId,
    player.country_id,
    alliance?.alliance_id||null,
    side,
    PARTICIPANT_STATUS.ACCEPTED
  ).run();

  await logWarEvent(
    env,
    warId,
    "COUNTRY_JOINED",
    player.id,
    player.country_id,
    {
      side
    }
  );

  const joiningCountry=
    await getCountry(
      env,
      player.country_id
    );

  if(joiningCountry){

    await createWarNews(
      env,
      `${joiningCountry.name} وارد جنگ شد`,
      `کشور ${joiningCountry.name} به عنوان ${side==="ATTACKER"?"مهاجم":"مدافع"} وارد جنگ شد.`
    );

  }

  return json({
    success:true,
    message:
      "کشور به جنگ پیوست"
  });

}


async function leaveWar(
  request,
  env,
  player,
  warId
){

  if(!player.country_id){

    return json({
      success:false,
      error:"country_required"
    },400);

  }

  const participant=
    await getWarParticipant(
      env,
      warId,
      player.country_id
    );

  if(!participant){

    return json({
      success:false,
      error:"not_participant"
    },404);

  }

  const war=
    await getWar(
      env,
      warId
    );

  if(!war){

    return json({
      success:false,
      error:"war_not_found"
    },404);

  }

  if(
    participant.country_id===
    war.attacker_country_id||
    participant.country_id===
    war.defender_country_id
  ){

    return json({
      success:false,
      error:
        "main_war_participant_cannot_leave"
    },409);

  }

  await env.DB.prepare(`
    UPDATE tw_war_participants
    SET
      status='LEFT',
      left_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).bind(
    participant.id
  ).run();

  await logWarEvent(
    env,
    warId,
    "COUNTRY_LEFT",
    player.id,
    player.country_id,
    {}
  );

  const leavingCountry=
    await getCountry(
      env,
      player.country_id
    );

  if(leavingCountry){

    await createWarNews(
      env,
      `${leavingCountry.name} از جنگ خارج شد`,
      `کشور ${leavingCountry.name} از جنگ خارج شد.`
    );

  }

  return json({
    success:true,
    message:
      "کشور از جنگ خارج شد"
  });

}


async function runBattle(
  request,
  env,
  player,
  warId
){

  if(!player.country_id){

    return json({
      success:false,
      error:"country_required"
    },400);

  }

  const war=
    await getWar(
      env,
      warId
    );

  if(!war){

    return json({
      success:false,
      error:"war_not_found"
    },404);

  }

  if(
    war.status!=="ACTIVE"
  ){

    return json({
      success:false,
      error:"war_not_active"
    },409);

  }

  if(
    player.country_id!==
      war.attacker_country_id&&
    player.country_id!==
      war.defender_country_id
  ){

    return json({
      success:false,
      error:"not_main_war_country"
    },403);

  }

  const body=
    await readJson(request);

  const terrain=
    String(
      body.terrain||
      "PLAINS"
    ).toUpperCase();

  const attacker=
    await getCountryMilitary(
      env,
      war.attacker_country_id
    );

  const defender=
    await getCountryMilitary(
      env,
      war.defender_country_id
    );

  if(
    attacker.soldiers<=0&&
    attacker.units<=0
  ){

    return json({
      success:false,
      error:
        "attacker_has_no_forces"
    },409);

  }

  if(
    defender.soldiers<=0&&
    defender.units<=0
  ){

    return json({
      success:false,
      error:
        "defender_has_no_forces"
    },409);

  }

  const battle=
    calculateBattle(
      attacker,
      defender,
      terrain
    );

  await applyCountryLosses(
    env,
    war.attacker_country_id,
    battle.attacker_losses,
    battle.attacker_equipment_losses
  );

  await applyCountryLosses(
    env,
    war.defender_country_id,
    battle.defender_losses,
    battle.defender_equipment_losses
  );

  const result=
    await env.DB.prepare(`
      INSERT INTO tw_battles(
        war_id,
        attacker_country_id,
        defender_country_id,
        attacker_personnel,
        defender_personnel,
        attacker_equipment,
        defender_equipment,
        attacker_readiness,
        defender_readiness,
        attacker_logistics,
        defender_logistics,
        attacker_support,
        defender_support,
        attacker_losses,
        defender_losses,
        attacker_equipment_losses,
        defender_equipment_losses,
        ammunition_used,
        fuel_used,
        terrain,
        result
      )
      VALUES(
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?
      )
    `).bind(
      warId,
      war.attacker_country_id,
      war.defender_country_id,

      attacker.soldiers,
      defender.soldiers,

      attacker.units,
      defender.units,

      attacker.readiness,
      defender.readiness,

      battle.attacker_logistics,
      battle.defender_logistics,

      battle.attacker_support,
      battle.defender_support,

      battle.attacker_losses,
      battle.defender_losses,

      battle.attacker_equipment_losses,
      battle.defender_equipment_losses,

      battle.ammunition_used,
      battle.fuel_used,

      terrain,
      battle.result
    ).run();

  await logWarEvent(
    env,
    warId,
    "BATTLE",
    player.id,
    player.country_id,
    {
      battle_id:
        result.meta?.last_row_id,

      result:
        battle.result,

      attacker_losses:
        battle.attacker_losses,

      defender_losses:
        battle.defender_losses
    }
  );

  const attackerCountry=
    await getCountry(
      env,
      war.attacker_country_id
    );

  const defenderCountry=
    await getCountry(
      env,
      war.defender_country_id
    );

  if(
    attackerCountry&&
    defenderCountry
  ){

    let battleTitle=
      `نبرد میان ${attackerCountry.name} و ${defenderCountry.name}`;

    let battleContent=
      `یک نبرد میان ${attackerCountry.name} و ${defenderCountry.name} انجام شد. نتیجه نبرد: ${battle.result}.`;

    if(
      battle.result===
      "ATTACKER_ADVANTAGE"
    ){

      battleContent=
        `در نبرد میان ${attackerCountry.name} و ${defenderCountry.name}، ${attackerCountry.name} برتری به دست آورد.`;

    }else if(
      battle.result===
      "DEFENDER_ADVANTAGE"
    ){

      battleContent=
        `در نبرد میان ${attackerCountry.name} و ${defenderCountry.name}، ${defenderCountry.name} برتری به دست آورد.`;

    }else{

      battleContent=
        `نبرد میان ${attackerCountry.name} و ${defenderCountry.name} بدون برتری تعیین‌کننده به پایان رسید.`;

    }

    await createWarNews(
      env,
      battleTitle,
      battleContent
    );

  }

  const attackerAfter=
    await getCountryMilitary(
      env,
      war.attacker_country_id
    );

  const defenderAfter=
    await getCountryMilitary(
      env,
      war.defender_country_id
    );

  let warEnded=false;
  let winner=null;

  if(
    attackerAfter.soldiers<=0&&
    attackerAfter.units<=0
  ){

    warEnded=true;

    winner=
      war.defender_country_id;

  }else if(
    defenderAfter.soldiers<=0&&
    defenderAfter.units<=0
  ){

    warEnded=true;

    winner=
      war.attacker_country_id;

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
      winner,
      warId
    ).run();

    await logWarEvent(
      env,
      warId,
      "WAR_ENDED",
      player.id,
      player.country_id,
      {
        winner_country_id:
          winner
      }
    );

    const winnerCountry=
      await getCountry(
        env,
        winner
      );

    const loserCountryId=
      Number(winner)===
      Number(war.attacker_country_id)
        ? war.defender_country_id
        : war.attacker_country_id;

    const loserCountry=
      await getCountry(
        env,
        loserCountryId
      );

    if(
      winnerCountry&&
      loserCountry
    ){

      await createWarNews(
        env,
        `جنگ میان ${attackerCountry.name} و ${defenderCountry.name} پایان یافت`,
        `جنگ میان ${attackerCountry.name} و ${defenderCountry.name} به پایان رسید. کشور ${winnerCountry.name} پیروز شد و کشور ${loserCountry.name} شکست خورد.`
      );

    }

  }

  return json({
    success:true,
    battle,
    war_ended:warEnded,
    winner_country_id:winner,
    attacker:attackerAfter,
    defender:defenderAfter
  });

}


async function myWars(
  request,
  env,
  player
){

  if(!player.country_id){

    return json({
      success:true,
      wars:[]
    });

  }

  const result=
    await env.DB.prepare(`
      SELECT DISTINCT
        w.*,
        ac.name AS attacker_country_name,
        dc.name AS defender_country_name

      FROM tw_wars w

      INNER JOIN tw_war_participants wp
        ON wp.war_id=w.id

      INNER JOIN countries ac
        ON ac.id=w.attacker_country_id

      INNER JOIN countries dc
        ON dc.id=w.defender_country_id

      WHERE wp.country_id=?

      ORDER BY w.id DESC
      LIMIT 100
    `).bind(
      player.country_id
    ).all();

  return json({
    success:true,
    wars:
      result.results||[]
  });

}


export async function war(
  request,
  env
){

  const url=
    new URL(
      request.url
    );

  const path=
    url.pathname.replace(
      /\/+$/,
      ""
    )||"/";

  const method=
    request.method.toUpperCase();


  if(
    method==="GET"&&
    path==="/api/wars"
  ){

    return await listWars(
      request,
      env
    );

  }


  const player=
    await getPlayer(
      request,
      env
    );


  if(!player){

    return json({
      success:false,
      error:"unauthorized"
    },401);

  }


  if(
    method==="POST"&&
    path==="/api/wars/create"
  ){

    return await createWar(
      request,
      env,
      player
    );

  }


  if(
    method==="GET"&&
    path==="/api/wars/me"
  ){

    return await myWars(
      request,
      env,
      player
    );

  }


  let match=
    path.match(
      /^\/api\/wars\/(\d+)$/
    );


  if(
    method==="GET"&&
    match
  ){

    return await warDetails(
      request,
      env,
      Number(
        match[1]
      )
    );

  }


  match=
    path.match(
      /^\/api\/wars\/(\d+)\/join$/
    );


  if(
    method==="POST"&&
    match
  ){

    return await joinWar(
      request,
      env,
      player,
      Number(
        match[1]
      )
    );

  }


  match=
    path.match(
      /^\/api\/wars\/(\d+)\/leave$/
    );


  if(
    method==="POST"&&
    match
  ){

    return await leaveWar(
      request,
      env,
      player,
      Number(
        match[1]
      )
    );

  }


  match=
    path.match(
      /^\/api\/wars\/(\d+)\/battle$/
    );


  if(
    method==="POST"&&
    match
  ){

    return await runBattle(
      request,
      env,
      player,
      Number(
        match[1]
      )
    );

  }


  return json({
    success:false,
    error:
      "war_endpoint_not_found"
  },404);

}
