(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var DIFFICULTIES = {
    easy: {
      reactionTime: 0.52,
      aimSpeed: 4.0,
      aimJitter: 0.095,
      headshotProb: 0.08,
      strafeFreq: 0.35,
      slideJumpProb: 0.06,
      utilityProb: 0.18,
      predictLead: 0.15,
      fireCone: 0.25,
      burstControl: 0.35
    },
    medium: {
      reactionTime: 0.30,
      aimSpeed: 7.4,
      aimJitter: 0.048,
      headshotProb: 0.24,
      strafeFreq: 0.68,
      slideJumpProb: 0.28,
      utilityProb: 0.48,
      predictLead: 0.55,
      fireCone: 0.17,
      burstControl: 0.65
    },
    hard: {
      reactionTime: 0.17,
      aimSpeed: 12.2,
      aimJitter: 0.022,
      headshotProb: 0.46,
      strafeFreq: 0.90,
      slideJumpProb: 0.58,
      utilityProb: 0.78,
      predictLead: 0.85,
      fireCone: 0.12,
      burstControl: 0.85
    },
    demon: {
      reactionTime: 0.08,
      aimSpeed: 19.0,
      aimJitter: 0.007,
      headshotProb: 0.68,
      strafeFreq: 1.0,
      slideJumpProb: 0.88,
      utilityProb: 0.96,
      predictLead: 1.0,
      fireCone: 0.09,
      burstControl: 0.96
    }
  };

  var BOT_SETTINGS = {
    sprintMode: 'hold',
    crouchMode: 'hold',
    autoSprint: false
  };

  var FALLBACK_POOLS = {
    primary: [
      'assault_rifle', 'burst_rifle', 'sniper', 'shotgun', 'bow', 'crossbow',
      'rpg', 'grenade_launcher', 'minigun', 'flamethrower', 'paintball_gun', 'energy_rifle'
    ],
    secondary: [
      'handgun', 'revolver', 'uzi', 'shorty', 'daggers', 'flare_gun',
      'slingshot', 'exogun', 'spray', 'energy_pistols'
    ],
    melee: [
      'fists', 'knife', 'katana', 'scythe', 'chainsaw', 'battle_axe', 'trowel'
    ],
    utility: [
      'grenade', 'flashbang', 'smoke_grenade', 'molotov', 'medkit',
      'satchel', 'subspace_tripmine', 'freeze_ray', 'jump_pad'
    ]
  };

  var ARCHETYPES = [
    { primary: 'assault_rifle', secondary: 'handgun', melee: 'knife', utility: 'grenade' },
    { primary: 'burst_rifle', secondary: 'revolver', melee: 'katana', utility: 'flashbang' },
    { primary: 'sniper', secondary: 'uzi', melee: 'scythe', utility: 'medkit' },
    { primary: 'shotgun', secondary: 'exogun', melee: 'fists', utility: 'molotov' },
    { primary: 'energy_rifle', secondary: 'energy_pistols', melee: 'katana', utility: 'freeze_ray' },
    { primary: 'bow', secondary: 'daggers', melee: 'fists', utility: 'smoke_grenade' },
    { primary: 'rpg', secondary: 'spray', melee: 'battle_axe', utility: 'jump_pad' },
    { primary: 'flamethrower', secondary: 'shorty', melee: 'trowel', utility: 'satchel' },
    { primary: 'crossbow', secondary: 'slingshot', melee: 'knife', utility: 'subspace_tripmine' },
    { primary: 'minigun', secondary: 'revolver', melee: 'chainsaw', utility: 'medkit' },
    { primary: 'paintball_gun', secondary: 'flare_gun', melee: 'scythe', utility: 'grenade' },
    { primary: 'grenade_launcher', secondary: 'uzi', melee: 'battle_axe', utility: 'molotov' }
  ];

  var _brains = new WeakMap();

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function normalizeAngle(a) {
    var twoPi = Math.PI * 2;
    a = a % twoPi;
    if (a > Math.PI) a -= twoPi;
    if (a < -Math.PI) a += twoPi;
    return a;
  }

  function angleDiff(a, b) {
    return normalizeAngle(b - a);
  }

  function dist3(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    var dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  function distXZ(a, b) {
    var dx = a.x - b.x;
    var dz = a.z - b.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function getWeaponDef(id) {
    if (!id) return null;
    if (Rivals.WeaponAPI && typeof Rivals.WeaponAPI.get === 'function') {
      return Rivals.WeaponAPI.get(id);
    }
    return (Rivals.WEAPONS && Rivals.WEAPONS[id]) || null;
  }

  function isWeaponBanned(id, bannedList) {
    if (!bannedList || !bannedList.length) return false;
    if (Rivals.WeaponAPI && typeof Rivals.WeaponAPI.isBanned === 'function') {
      return Rivals.WeaponAPI.isBanned(id, bannedList);
    }
    return bannedList.indexOf(id) !== -1;
  }

  function getAvailableForSlot(slot, bannedList) {
    var list = [];
    if (Rivals.WeaponAPI && typeof Rivals.WeaponAPI.listBySlot === 'function') {
      var defs = Rivals.WeaponAPI.listBySlot(slot);
      for (var i = 0; i < defs.length; i++) {
        if (!isWeaponBanned(defs[i].id, bannedList)) {
          list.push(defs[i].id);
        }
      }
    }
    if (list.length === 0) {
      var fallback = FALLBACK_POOLS[slot] || [];
      for (var j = 0; j < fallback.length; j++) {
        if (!isWeaponBanned(fallback[j], bannedList)) {
          list.push(fallback[j]);
        }
      }
    }
    if (list.length === 0) {
      list = (FALLBACK_POOLS[slot] || ['assault_rifle']).slice();
    }
    return list;
  }

  function getBrain(bot) {
    var brain = _brains.get(bot);
    if (!brain) {
      brain = {
        path: [],
        pathIdx: 0,
        goalWpIdx: -1,
        repathTimer: 0,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeTimer: 0.5 + Math.random() * 0.6,
        jumpCooldown: 0,
        slideCooldown: 0,
        slideJumpStep: 0,
        switchCooldown: 0,
        utilityCooldown: 0.8 + Math.random() * 1.2,
        reloadCooldown: 0,
        spottedEnemyId: null,
        reactionTimer: 0,
        lastSeenEnemyPos: null,
        lastSeenAge: 999,
        stuckTimer: 0,
        lastCheckPos: null,
        unstuckTimer: 0,
        unstuckDir: 1,
        jitterYaw: 0,
        jitterPitch: 0,
        jitterTimer: 0,
        wantHeadshot: false,
        burstTimer: 0,
        burstPauseTimer: 0,
        chargeTimer: 0,
        cookingUtility: false,
        cookTimer: 0,
        cookTargetTime: 0.6,
        satchelPendingTimer: -1,
        wasFireHeld: false,
        wasAltFireHeld: false,
        wasJumpHeld: false,
        wasCrouchHeld: false,
        roamWpIdx: -1,
        roamTimer: 0,
        clockSec: 0
      };
      _brains.set(bot, brain);
    }
    return brain;
  }

  function resetBotBrain(bot) {
    if (!bot) return;
    _brains.delete(bot);
    getBrain(bot);
  }

  function getDifficultyProfile(diff) {
    return DIFFICULTIES[diff] || DIFFICULTIES.medium;
  }

  function getAmmoState(bot, weaponId) {
    if (!bot || !bot.ammo || !weaponId) return null;
    return bot.ammo[weaponId] || null;
  }

  function hasUsableAmmo(bot, slot) {
    if (!bot || !bot.loadout) return false;
    var wId = bot.loadout[slot];
    var def = getWeaponDef(wId);
    if (!def) return false;
    if (slot === 'melee' || def.infiniteAmmo || def.noReload || def.heatBased) {
      var stInf = getAmmoState(bot, wId);
      if (stInf && stInf.overheated) return false;
      return true;
    }
    if (slot === 'utility') {
      return Boolean(bot.utilityState && bot.utilityState.charges > 0 && bot.utilityState.cooldown <= 0);
    }
    var st = getAmmoState(bot, wId);
    if (!st) return true;
    return st.mag > 0 || st.reserve > 0;
  }

  function hasLoadedMag(bot, slot) {
    if (!bot || !bot.loadout) return false;
    var wId = bot.loadout[slot];
    var def = getWeaponDef(wId);
    if (!def) return false;
    if (slot === 'melee' || def.noReload) return true;
    var st = getAmmoState(bot, wId);
    if (!st) return true;
    if (def.heatBased) return !st.overheated;
    return st.mag > 0 && !st.reloading;
  }

  function findNearestWaypoint(pos, mapData, hazardRadius) {
    var wps = mapData && mapData.waypoints;
    if (!wps || !wps.length) return -1;
    var bestIdx = -1;
    var bestScore = Infinity;
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      var d = dist3(pos, wp) + Math.abs(pos.y - wp.y) * 1.2;
      var rad = Math.hypot(wp.x, wp.z);
      if (hazardRadius < 500 && rad > hazardRadius - 1.5) {
        d += 50;
      }
      if (d < bestScore) {
        bestScore = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function findShortestPath(startIdx, goalIdx, waypoints, hazardRadius) {
    if (!waypoints || startIdx < 0 || goalIdx < 0 || startIdx >= waypoints.length || goalIdx >= waypoints.length) {
      return [];
    }
    if (startIdx === goalIdx) return [goalIdx];

    var n = waypoints.length;
    var dist = new Float64Array(n);
    var prev = new Int32Array(n);
    var visited = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      dist[i] = Infinity;
      prev[i] = -1;
    }
    dist[startIdx] = 0;

    for (var step = 0; step < n; step++) {
      var u = -1;
      var minD = Infinity;
      for (var k = 0; k < n; k++) {
        if (!visited[k] && dist[k] < minD) {
          minD = dist[k];
          u = k;
        }
      }
      if (u === -1 || u === goalIdx) break;
      visited[u] = 1;

      var wpU = waypoints[u];
      var neighbors = wpU.neighbors || [];
      for (var j = 0; j < neighbors.length; j++) {
        var v = neighbors[j];
        if (v < 0 || v >= n || visited[v]) continue;
        var wpV = waypoints[v];
        var edgeCost = dist3(wpU, wpV);
        if (hazardRadius < 500 && Math.hypot(wpV.x, wpV.z) > hazardRadius - 1.5) {
          edgeCost += 45;
        }
        var alt = dist[u] + edgeCost;
        if (alt < dist[v]) {
          dist[v] = alt;
          prev[v] = u;
        }
      }
    }

    if (prev[goalIdx] === -1) return [goalIdx];
    var path = [];
    var cur = goalIdx;
    while (cur !== -1) {
      path.push(cur);
      if (cur === startIdx) break;
      cur = prev[cur];
    }
    path.reverse();
    return path;
  }

  function pointToSegmentDistSq(p, a, b) {
    var abx = b.x - a.x;
    var aby = b.y - a.y;
    var abz = b.z - a.z;
    var lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-8) {
      var dx0 = p.x - a.x;
      var dy0 = p.y - a.y;
      var dz0 = p.z - a.z;
      return dx0 * dx0 + dy0 * dy0 + dz0 * dz0;
    }
    var t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq, 0, 1);
    var cx = a.x + abx * t;
    var cy = a.y + aby * t;
    var cz = a.z + abz * t;
    var dx = p.x - cx;
    var dy = p.y - cy;
    var dz = p.z - cz;
    return dx * dx + dy * dy + dz * dz;
  }

  function getSmokeClouds(context) {
    if (context && Array.isArray(context.smokeClouds)) {
      return context.smokeClouds;
    }
    if (Rivals.Combat && typeof Rivals.Combat.getSmokeClouds === 'function') {
      return Rivals.Combat.getSmokeClouds() || [];
    }
    return [];
  }

  function getActiveHazards(context) {
    var hazards = [];
    if (context && Array.isArray(context.hazards)) {
      return context.hazards;
    }
    if (Rivals.Combat) {
      if (typeof Rivals.Combat.getActiveHazards === 'function') {
        return Rivals.Combat.getActiveHazards() || [];
      }
      if (typeof Rivals.Combat.getHazards === 'function') {
        return Rivals.Combat.getHazards() || [];
      }
    }
    return hazards;
  }

  function hasLineOfSight(eyePos, targetPos, mapData, smokeClouds) {
    var dx = targetPos.x - eyePos.x;
    var dy = targetPos.y - eyePos.y;
    var dz = targetPos.z - eyePos.z;
    var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 0.1) return true;

    if (smokeClouds && smokeClouds.length > 0 && dist > 3.2) {
      for (var s = 0; s < smokeClouds.length; s++) {
        var sc = smokeClouds[s];
        var center = sc.pos || sc.position || sc;
        var rad = (sc.radius || 4.8) * 0.92;
        if (center && typeof center.x === 'number') {
          if (pointToSegmentDistSq(center, eyePos, targetPos) < rad * rad) {
            return false;
          }
        }
      }
    }

    if (mapData && Rivals.Physics && typeof Rivals.Physics.raycastWorld === 'function') {
      var dir = { x: dx / dist, y: dy / dist, z: dz / dist };
      var hit = Rivals.Physics.raycastWorld(eyePos, dir, dist - 0.35, mapData);
      if (hit && hit.hit && hit.dist < dist - 0.5) {
        return false;
      }
    }
    return true;
  }

  function getWeaponOptimalRange(weaponDef) {
    if (!weaponDef) return { min: 10, max: 20, ideal: 15 };
    var id = weaponDef.id;
    if (id === 'sniper' || id === 'crossbow' || id === 'energy_rifle') {
      return { min: 14, max: 34, ideal: 22 };
    }
    if (id === 'bow' || id === 'burst_rifle') {
      return { min: 11, max: 28, ideal: 18 };
    }
    if (id === 'shotgun' || id === 'shorty') {
      return { min: 2.5, max: 9.5, ideal: 5.5 };
    }
    if (id === 'flamethrower') {
      return { min: 2.0, max: 7.5, ideal: 4.5 };
    }
    if (weaponDef.slot === 'melee') {
      return { min: 0.8, max: 2.4, ideal: 1.5 };
    }
    if (id === 'uzi' || id === 'spray') {
      return { min: 4.0, max: 13.0, ideal: 8.5 };
    }
    return { min: 8.5, max: 20.0, ideal: 14.0 };
  }

  function findCoverWaypoint(botPos, threatPos, mapData, hazardRadius) {
    var wps = mapData && mapData.waypoints;
    if (!wps || !wps.length) return -1;
    var bestIdx = -1;
    var bestScore = Infinity;
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      if (hazardRadius < 500 && Math.hypot(wp.x, wp.z) > hazardRadius - 2.0) continue;
      var dBot = dist3(botPos, wp);
      var dThreat = threatPos ? dist3(threatPos, wp) : 15;
      var eyeWp = { x: wp.x, y: wp.y + 1.4, z: wp.z };
      var hidden = threatPos ? !hasLineOfSight(eyeWp, threatPos, mapData, null) : true;
      var score = dBot - Math.min(dThreat, 20) * 0.45 - (hidden ? 14 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function findNearbyJumpPad(botPos, goalPos, mapData) {
    if (!mapData) return null;
    var pads = [];
    if (Array.isArray(mapData.jumpPads)) pads = pads.concat(mapData.jumpPads);
    if (Array.isArray(mapData.deployablePads)) pads = pads.concat(mapData.deployablePads);
    if (!pads.length) return null;

    var wantElevation = goalPos && (goalPos.y - botPos.y > 2.0);
    var bestPad = null;
    var bestDist = wantElevation ? 9.0 : 4.2;

    for (var i = 0; i < pads.length; i++) {
      var pad = pads[i];
      var d = distXZ(botPos, pad);
      if (Math.abs(pad.y - botPos.y) < 1.8 && d < bestDist) {
        if (wantElevation || (goalPos && distXZ(pad, goalPos) < distXZ(botPos, goalPos))) {
          bestDist = d;
          bestPad = pad;
        }
      }
    }
    return bestPad;
  }

  function computeFeelerSteer(bot, wishX, wishZ, mapData) {
    var result = { wishX: wishX, wishZ: wishZ, jumpForStep: false };
    if (!mapData || !Rivals.Physics || typeof Rivals.Physics.raycastWorld !== 'function') {
      return result;
    }
    var len = Math.hypot(wishX, wishZ);
    if (len < 0.05) return result;
    var nx = wishX / len;
    var nz = wishZ / len;

    var shinOrigin = { x: bot.pos.x, y: bot.pos.y + 0.35, z: bot.pos.z };
    var chestOrigin = { x: bot.pos.x, y: bot.pos.y + 1.05, z: bot.pos.z };
    var dirFwd = { x: nx, y: 0, z: nz };

    var lowHit = Rivals.Physics.raycastWorld(shinOrigin, dirFwd, 1.35, mapData);
    var highHit = Rivals.Physics.raycastWorld(chestOrigin, dirFwd, 1.55, mapData);

    // Low ledge/step ahead with clear chest space -> jump up cleanly
    if (lowHit && lowHit.hit && (!highHit || !highHit.hit || highHit.dist > 1.4)) {
      result.jumpForStep = true;
      return result;
    }

    // Wall ahead -> test ±45° feelers and steer toward open side
    if (highHit && highHit.hit && highHit.dist < 1.25) {
      var angle = Math.PI * 0.28;
      var cosA = Math.cos(angle);
      var sinA = Math.sin(angle);
      var leftDir = { x: nx * cosA - nz * sinA, y: 0, z: nx * sinA + nz * cosA };
      var rightDir = { x: nx * cosA + nz * sinA, y: 0, z: -nx * sinA + nz * cosA };

      var hitL = Rivals.Physics.raycastWorld(chestOrigin, leftDir, 2.8, mapData);
      var hitR = Rivals.Physics.raycastWorld(chestOrigin, rightDir, 2.8, mapData);
      var clearL = hitL && hitL.hit ? hitL.dist : 2.8;
      var clearR = hitR && hitR.hit ? hitR.dist : 2.8;

      if (clearL >= clearR) {
        result.wishX = leftDir.x;
        result.wishZ = leftDir.z;
      } else {
        result.wishX = rightDir.x;
        result.wishZ = rightDir.z;
      }
    }
    return result;
  }

  function computePredictedAimPoint(botEye, target, weaponDef, profile, wantHeadshot, isThrowable) {
    var targetY = target.pos.y + (wantHeadshot ? (target.crouching ? 0.88 : 1.56) : (target.crouching ? 0.48 : 0.98));
    var tx = target.pos.x;
    var ty = targetY;
    var tz = target.pos.z;

    var dx = tx - botEye.x;
    var dy = ty - botEye.y;
    var dz = tz - botEye.z;
    var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    var speed = 0;
    var gravityMult = 0;
    if (weaponDef) {
      if (isThrowable) {
        speed = weaponDef.throwSpeed || 22;
        gravityMult = weaponDef.gravityMult !== undefined ? weaponDef.gravityMult : 0.9;
      } else if (weaponDef.delivery === 'projectile') {
        speed = weaponDef.projSpeed || weaponDef.projSpeedMax || 60;
        gravityMult = weaponDef.gravityMult || 0;
      }
    }

    if (speed > 0 && target.vel) {
      var tFlight = dist / speed;
      var leadScale = profile.predictLead;
      tx += (target.vel.x || 0) * tFlight * leadScale;
      tz += (target.vel.z || 0) * tFlight * leadScale;
      ty += (target.vel.y || 0) * tFlight * leadScale * 0.5;
      var g = (Rivals.Config && Rivals.Config.GRAVITY) || 30;
      if (gravityMult > 0) {
        ty += 0.5 * g * gravityMult * tFlight * tFlight;
      }
    }

    return { x: tx, y: ty, z: tz };
  }

  function aimAtPoint(bot, brain, profile, eyePos, targetPoint, dt) {
    var dx = targetPoint.x - eyePos.x;
    var dy = targetPoint.y - eyePos.y;
    var dz = targetPoint.z - eyePos.z;
    var horiz = Math.hypot(dx, dz);

    // Matches Three.js YXZ convention: forward=(-sin(yaw),0,-cos(yaw)), +pitch looks up
    var desiredYaw = Math.atan2(-dx, -dz) + brain.jitterYaw;
    var desiredPitch = clamp(Math.atan2(dy, Math.max(0.001, horiz)) + brain.jitterPitch, -1.42, 1.42);

    var yawDelta = angleDiff(bot.yaw, desiredYaw);
    var pitchDelta = desiredPitch - bot.pitch;
    var maxStep = profile.aimSpeed * dt;

    bot.yaw = normalizeAngle(bot.yaw + clamp(yawDelta, -maxStep, maxStep));
    bot.pitch = clamp(bot.pitch + clamp(pitchDelta, -maxStep * 0.85, maxStep * 0.85), -1.45, 1.45);

    return {
      yawError: Math.abs(yawDelta),
      pitchError: Math.abs(pitchDelta),
      totalError: Math.hypot(yawDelta, pitchDelta)
    };
  }

  var Bots = {
    DIFFICULTIES: DIFFICULTIES,
    BOT_SETTINGS: BOT_SETTINGS,

    pickLoadout: function (bot, bannedWeapons, indexHint) {
      var idx = typeof indexHint === 'number' ? indexHint : Math.floor(Math.random() * ARCHETYPES.length);
      var arch = ARCHETYPES[idx % ARCHETYPES.length];
      var banned = bannedWeapons || [];

      var slots = ['primary', 'secondary', 'melee', 'utility'];
      var loadout = {};
      for (var i = 0; i < slots.length; i++) {
        var slot = slots[i];
        var chosen = arch[slot];
        if (!chosen || isWeaponBanned(chosen, banned)) {
          var pool = getAvailableForSlot(slot, banned);
          chosen = pool[Math.floor(Math.random() * pool.length)];
        }
        loadout[slot] = chosen;
      }

      if (bot) {
        bot.loadout = loadout;
        bot.activeSlot = 'primary';
        if (Rivals.Utils && typeof Rivals.Utils.initWeaponAmmoForPlayer === 'function') {
          Rivals.Utils.initWeaponAmmoForPlayer(bot);
        }
      }
      return loadout;
    },

    prepareBotsForRound: function (players, bannedWeapons) {
      if (!players || !players.length) return;
      var botIndex = 0;
      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || !p.isBot) continue;
        resetBotBrain(p);
        var needLoadout = !p.loadout || !p.loadout.primary;
        if (!needLoadout && bannedWeapons && bannedWeapons.length) {
          if (
            isWeaponBanned(p.loadout.primary, bannedWeapons) ||
            isWeaponBanned(p.loadout.secondary, bannedWeapons) ||
            isWeaponBanned(p.loadout.melee, bannedWeapons) ||
            isWeaponBanned(p.loadout.utility, bannedWeapons)
          ) {
            needLoadout = true;
          }
        }
        if (needLoadout) {
          this.pickLoadout(p, bannedWeapons, botIndex);
        } else if (Rivals.Utils && typeof Rivals.Utils.initWeaponAmmoForPlayer === 'function') {
          Rivals.Utils.initWeaponAmmoForPlayer(p);
        }
        botIndex++;
      }
    },

    resetRound: function (players) {
      if (!players) return;
      for (var i = 0; i < players.length; i++) {
        if (players[i] && players[i].isBot) {
          resetBotBrain(players[i]);
        }
      }
    },

    think: function (bot, dt, players, mapData, matchState, context) {
      var input = {
        moveX: 0,
        moveZ: 0,
        jumpPressed: false,
        jumpHeld: false,
        sprintHeld: false,
        crouchPressed: false,
        crouchHeld: false,
        firePressed: false,
        fireHeld: false,
        altFirePressed: false,
        altFireHeld: false,
        reloadPressed: false,
        switchSlot: null
      };

      if (!bot || !bot.alive) return input;
      dt = Math.min(dt || (1 / 60), 0.1);

      var brain = getBrain(bot);
      brain.clockSec += dt;
      var profile = getDifficultyProfile(bot.botDifficulty);
      var rawHazardRadius = (matchState && typeof matchState.hazardRadius === 'number') ? matchState.hazardRadius : 999;
      var maxMapRadius = (mapData && mapData.bounds && typeof mapData.bounds.maxRadius === 'number')
        ? mapData.bounds.maxRadius
        : 100;
      var overtimeActive = Boolean(
        (matchState && matchState.overtimeActive) ||
        (rawHazardRadius < maxMapRadius - 0.5 && rawHazardRadius < 400)
      );
      var hazardRadius = overtimeActive ? rawHazardRadius : 999;

      // Ensure bot has ammo initialized if spawned straight into combat
      if (!bot.ammo || (bot.loadout && bot.loadout.primary && !bot.ammo[bot.loadout.primary])) {
        if (Rivals.Utils && typeof Rivals.Utils.initWeaponAmmoForPlayer === 'function') {
          Rivals.Utils.initWeaponAmmoForPlayer(bot);
        }
      }

      // Tick brain cooldowns
      brain.repathTimer = Math.max(0, brain.repathTimer - dt);
      brain.strafeTimer = Math.max(0, brain.strafeTimer - dt);
      brain.jumpCooldown = Math.max(0, brain.jumpCooldown - dt);
      brain.slideCooldown = Math.max(0, brain.slideCooldown - dt);
      brain.switchCooldown = Math.max(0, brain.switchCooldown - dt);
      brain.utilityCooldown = Math.max(0, brain.utilityCooldown - dt);
      brain.reloadCooldown = Math.max(0, brain.reloadCooldown - dt);
      brain.unstuckTimer = Math.max(0, brain.unstuckTimer - dt);
      brain.burstPauseTimer = Math.max(0, brain.burstPauseTimer - dt);
      brain.lastSeenAge += dt;

      if (brain.satchelPendingTimer >= 0) {
        brain.satchelPendingTimer -= dt;
      }

      // Update smooth aim jitter periodically (not every frame)
      brain.jitterTimer -= dt;
      if (brain.jitterTimer <= 0) {
        brain.jitterTimer = 0.16 + Math.random() * 0.22;
        brain.jitterYaw = (Math.random() * 2 - 1) * profile.aimJitter;
        brain.jitterPitch = (Math.random() * 2 - 1) * profile.aimJitter * 0.75;
        brain.wantHeadshot = Math.random() < profile.headshotProb;
      }

      // Frozen: cannot move or shoot
      if (bot.status && bot.status.frozenTimer > 0) {
        brain.wasFireHeld = false;
        brain.wasAltFireHeld = false;
        return input;
      }

      var eyePos = {
        x: bot.pos.x,
        y: bot.pos.y + (typeof bot.cameraHeight === 'number' ? bot.cameraHeight : (bot.crouching ? 0.92 : 1.62)),
        z: bot.pos.z
      };

      var smokeClouds = getSmokeClouds(context);
      var activeHazards = getActiveHazards(context);
      var blinded = Boolean(bot.status && bot.status.blindTimer > 0.35);

      // 1. Target Acquisition
      var bestEnemy = null;
      var bestEnemyScore = Infinity;
      var closestKnownEnemy = null;
      var closestKnownDist = Infinity;

      if (players && players.length) {
        for (var i = 0; i < players.length; i++) {
          var other = players[i];
          if (!other || !other.alive || other.team === bot.team || other.id === bot.id) continue;

          var d = dist3(bot.pos, other.pos);
          if (d < closestKnownDist) {
            closestKnownDist = d;
            closestKnownEnemy = other;
          }

          if (blinded && d > 3.5) continue;

          var enemyHead = {
            x: other.pos.x,
            y: other.pos.y + (other.crouching ? 0.88 : 1.56),
            z: other.pos.z
          };
          var enemyChest = {
            x: other.pos.x,
            y: other.pos.y + (other.crouching ? 0.5 : 1.0),
            z: other.pos.z
          };

          if (hasLineOfSight(eyePos, enemyHead, mapData, smokeClouds) ||
              hasLineOfSight(eyePos, enemyChest, mapData, smokeClouds)) {
            var score = d + (other.hp / 150) * 8;
            if (score < bestEnemyScore) {
              bestEnemyScore = score;
              bestEnemy = other;
            }
          }
        }
      }

      // Track reaction delay when acquiring a new enemy
      if (bestEnemy) {
        if (brain.spottedEnemyId !== bestEnemy.id) {
          brain.spottedEnemyId = bestEnemy.id;
          brain.reactionTimer = profile.reactionTime;
        } else {
          brain.reactionTimer = Math.max(0, brain.reactionTimer - dt);
        }
        brain.lastSeenEnemyPos = { x: bestEnemy.pos.x, y: bestEnemy.pos.y, z: bestEnemy.pos.z };
        brain.lastSeenAge = 0;
      } else {
        brain.spottedEnemyId = null;
        brain.reactionTimer = profile.reactionTime;
      }

      var activeSlot = bot.activeSlot || 'primary';
      var activeWeaponId = bot.loadout ? bot.loadout[activeSlot] : 'assault_rifle';
      var activeWeaponDef = getWeaponDef(activeWeaponId);
      var enemyDist = bestEnemy ? dist3(bot.pos, bestEnemy.pos) : Infinity;

      // 2. Check Overtime Hazard Ring & Local Fire/Tripmine Hazards
      var distFromOrigin = Math.hypot(bot.pos.x, bot.pos.z);
      var outsideHazard = hazardRadius < 500 && distFromOrigin > hazardRadius - 3.0;

      var hazardRepulseX = 0;
      var hazardRepulseZ = 0;
      var tripmineTarget = null;
      for (var h = 0; h < activeHazards.length; h++) {
        var hz = activeHazards[h];
        if (!hz || !hz.pos) continue;
        if (hz.team && hz.team === bot.team && hz.type === 'tripmine') continue;
        var hDist = dist3(bot.pos, hz.pos);
        var avoidR = (hz.radius || 4.0) + 1.8;
        if (hDist < avoidR) {
          var rx = bot.pos.x - hz.pos.x;
          var rz = bot.pos.z - hz.pos.z;
          var rLen = Math.hypot(rx, rz) || 1;
          hazardRepulseX += (rx / rLen) * 1.5;
          hazardRepulseZ += (rz / rLen) * 1.5;
        }
        if (hz.type === 'tripmine' && hz.ownerId !== bot.id && hDist < 15 && !bestEnemy) {
          if (hasLineOfSight(eyePos, hz.pos, mapData, smokeClouds)) {
            tripmineTarget = hz.pos;
          }
        }
      }

      // 3. Medkit Channeling Check
      var isChannelingMedkit = Boolean(
        bot.utilityState &&
        bot.utilityState.channeling &&
        bot.loadout &&
        bot.loadout.utility === 'medkit'
      );
      var wantMedkit = Boolean(
        !outsideHazard &&
        bot.hp < 65 &&
        bot.loadout &&
        bot.loadout.utility === 'medkit' &&
        hasUsableAmmo(bot, 'utility') &&
        (!bestEnemy || enemyDist > 7.5)
      );

      // Handle remote satchel detonation first
      if (
        brain.satchelPendingTimer >= 0 &&
        brain.satchelPendingTimer <= 0.05 &&
        bot.loadout &&
        bot.loadout.utility === 'satchel'
      ) {
        if (activeSlot !== 'utility') {
          input.switchSlot = 'utility';
        } else {
          input.altFirePressed = true;
          input.altFireHeld = true;
          brain.satchelPendingTimer = -1;
        }
      }

      // 4. Smart Slot Switching
      var desiredSlot = null;
      var utilityId = bot.loadout ? bot.loadout.utility : null;
      var utilityDef = getWeaponDef(utilityId);
      var primaryId = bot.loadout ? bot.loadout.primary : null;
      var primaryDef = getWeaponDef(primaryId);
      var secondaryId = bot.loadout ? bot.loadout.secondary : null;
      var meleeId = bot.loadout ? bot.loadout.melee : null;

      if (brain.cookingUtility) {
        desiredSlot = 'utility';
      } else if (isChannelingMedkit || wantMedkit) {
        if (bestEnemy && enemyDist < 6.0) {
          // Enemy rushed us during medkit -> abort heal and fight!
          desiredSlot = hasUsableAmmo(bot, 'primary') ? 'primary' : (hasUsableAmmo(bot, 'secondary') ? 'secondary' : 'melee');
        } else {
          desiredSlot = 'utility';
        }
      } else if (brain.switchCooldown <= 0) {
        // Priority: Utility deployment
        if (
          utilityId &&
          utilityId !== 'medkit' &&
          hasUsableAmmo(bot, 'utility') &&
          brain.utilityCooldown <= 0 &&
          Math.random() < profile.utilityProb * dt * 2.5
        ) {
          var canUseUtil = false;
          if (utilityId === 'freeze_ray' && bestEnemy && enemyDist >= 3.5 && enemyDist <= 28 && !(bestEnemy.status && bestEnemy.status.frozenTimer > 0.3)) {
            canUseUtil = true;
          } else if ((utilityId === 'grenade' || utilityId === 'molotov' || utilityId === 'flashbang') && ((bestEnemy && enemyDist >= 6 && enemyDist <= 24) || (!bestEnemy && brain.lastSeenAge < 2.2 && brain.lastSeenEnemyPos))) {
            canUseUtil = true;
          } else if (utilityId === 'smoke_grenade' && bestEnemy && bot.hp < 85 && enemyDist > 8) {
            canUseUtil = true;
          } else if (utilityId === 'satchel' && bestEnemy && enemyDist >= 4 && enemyDist <= 16 && brain.satchelPendingTimer < 0) {
            canUseUtil = true;
          } else if (utilityId === 'subspace_tripmine' && !bestEnemy) {
            canUseUtil = true;
          } else if (utilityId === 'jump_pad' && outsideHazard) {
            canUseUtil = true;
          }

          if (canUseUtil) {
            desiredSlot = 'utility';
          }
        }

        // Priority: Combat Weapon Selection if not choosing utility
        if (!desiredSlot) {
          if (outsideHazard && !bestEnemy) {
            desiredSlot = 'melee';
          } else if (bestEnemy) {
            if (enemyDist < 2.7 && meleeId) {
              desiredSlot = 'melee';
            } else if (!hasLoadedMag(bot, 'primary')) {
              if (hasLoadedMag(bot, 'secondary')) {
                desiredSlot = 'secondary';
              } else if (hasUsableAmmo(bot, 'primary')) {
                desiredSlot = 'primary';
              } else if (hasUsableAmmo(bot, 'secondary')) {
                desiredSlot = 'secondary';
              } else {
                desiredSlot = 'melee';
              }
            } else if (
              primaryDef &&
              (primaryDef.id === 'shotgun' || primaryDef.id === 'flamethrower') &&
              enemyDist > 17 &&
              hasLoadedMag(bot, 'secondary')
            ) {
              desiredSlot = 'secondary';
            } else {
              desiredSlot = 'primary';
            }
          } else {
            // Out of combat: sprint faster with melee if traveling far & guns are topped up
            var pAmmo = getAmmoState(bot, primaryId);
            var primaryNeedsReload = pAmmo && !primaryDef.infiniteAmmo && pAmmo.mag < pAmmo.maxMag * 0.5 && pAmmo.reserve > 0;
            if (primaryNeedsReload) {
              desiredSlot = 'primary';
            } else if (brain.lastSeenAge > 3.5 && meleeId) {
              desiredSlot = 'melee';
            } else {
              desiredSlot = 'primary';
            }
          }
        }
      }

      if (desiredSlot && desiredSlot !== activeSlot) {
        input.switchSlot = desiredSlot;
        activeSlot = desiredSlot;
        activeWeaponId = bot.loadout ? bot.loadout[activeSlot] : activeWeaponId;
        activeWeaponDef = getWeaponDef(activeWeaponId);
        brain.switchCooldown = 0.25;
      }

      // 5. Navigation & Tactical Movement Goal
      var goalPos = null;
      if (outsideHazard) {
        goalPos = { x: 0, y: bot.pos.y, z: 0 };
      } else if (wantMedkit) {
        var coverIdx = findCoverWaypoint(bot.pos, brain.lastSeenEnemyPos, mapData, hazardRadius);
        if (coverIdx >= 0 && mapData.waypoints) {
          goalPos = mapData.waypoints[coverIdx];
        } else {
          goalPos = bot.pos;
        }
      } else if (bestEnemy) {
        var opt = getWeaponOptimalRange(activeWeaponDef);
        if (enemyDist > opt.max) {
          goalPos = bestEnemy.pos;
        } else if (enemyDist < opt.min) {
          // Backpedal away from target
          var awayX = bot.pos.x - bestEnemy.pos.x;
          var awayZ = bot.pos.z - bestEnemy.pos.z;
          var awayLen = Math.hypot(awayX, awayZ) || 1;
          goalPos = {
            x: bot.pos.x + (awayX / awayLen) * 8,
            y: bot.pos.y,
            z: bot.pos.z + (awayZ / awayLen) * 8
          };
        }
      } else if (brain.lastSeenAge < 5.0 && brain.lastSeenEnemyPos) {
        goalPos = brain.lastSeenEnemyPos;
      } else if (closestKnownEnemy) {
        goalPos = closestKnownEnemy.pos;
      } else if (mapData && mapData.waypoints && mapData.waypoints.length) {
        brain.roamTimer -= dt;
        if (brain.roamWpIdx < 0 || brain.roamTimer <= 0 || dist3(bot.pos, mapData.waypoints[brain.roamWpIdx]) < 2.5) {
          brain.roamWpIdx = Math.floor(Math.random() * mapData.waypoints.length);
          brain.roamTimer = 5.0;
        }
        goalPos = mapData.waypoints[brain.roamWpIdx];
      }

      // Compute waypoint path when out of LoS or traversing > 6m
      var moveTargetPos = goalPos;
      if (goalPos && mapData && mapData.waypoints && mapData.waypoints.length && (!bestEnemy || outsideHazard || wantMedkit || enemyDist > 16)) {
        var startWp = findNearestWaypoint(bot.pos, mapData, hazardRadius);
        var goalWp = findNearestWaypoint(goalPos, mapData, hazardRadius);
        if (startWp >= 0 && goalWp >= 0 && startWp !== goalWp) {
          if (brain.repathTimer <= 0 || brain.goalWpIdx !== goalWp || !brain.path.length) {
            brain.path = findShortestPath(startWp, goalWp, mapData.waypoints, hazardRadius);
            brain.pathIdx = 0;
            brain.goalWpIdx = goalWp;
            brain.repathTimer = 0.45;
          }
          while (brain.pathIdx < brain.path.length - 1) {
            var wpNode = mapData.waypoints[brain.path[brain.pathIdx]];
            if (distXZ(bot.pos, wpNode) < 2.0 && Math.abs(bot.pos.y - wpNode.y) < 2.5) {
              brain.pathIdx++;
            } else {
              break;
            }
          }
          if (brain.pathIdx < brain.path.length) {
            moveTargetPos = mapData.waypoints[brain.path[brain.pathIdx]];
          }
        }
      }

      // Check nearby jump pad toward elevated waypoint/goal
      if (moveTargetPos && !wantMedkit) {
        var pad = findNearbyJumpPad(bot.pos, moveTargetPos, mapData);
        if (pad) {
          moveTargetPos = pad;
        }
      }

      // 6. Compute World Wish Direction + Strafe + Feeler Avoidance + Unstuck
      var wishX = 0;
      var wishZ = 0;

      if (moveTargetPos) {
        var dxM = moveTargetPos.x - bot.pos.x;
        var dzM = moveTargetPos.z - bot.pos.z;
        var dM = Math.hypot(dxM, dzM);
        if (dM > 0.6) {
          wishX = dxM / dM;
          wishZ = dzM / dM;
        }
      }

      // Combat strafing perpendicular to enemy line
      if (bestEnemy && !outsideHazard && !wantMedkit) {
        if (brain.strafeTimer <= 0) {
          brain.strafeTimer = 0.38 + Math.random() * 0.65;
          brain.strafeDir = Math.random() < 0.5 ? -1 : 1;
        }
        var toEx = bestEnemy.pos.x - bot.pos.x;
        var toEz = bestEnemy.pos.z - bot.pos.z;
        var toELen = Math.hypot(toEx, toEz) || 1;
        var perpX = -toEz / toELen;
        var perpZ = toEx / toELen;
        var strafeWeight = profile.strafeFreq * (activeWeaponDef && activeWeaponDef.slot === 'melee' ? 0.35 : 0.85);
        wishX += perpX * brain.strafeDir * strafeWeight;
        wishZ += perpZ * brain.strafeDir * strafeWeight;
      }

      // Repel from ground hazards
      wishX += hazardRepulseX;
      wishZ += hazardRepulseZ;

      // Stuck detection & recovery
      if (!brain.lastCheckPos) {
        brain.lastCheckPos = { x: bot.pos.x, y: bot.pos.y, z: bot.pos.z };
      }
      var wishMag = Math.hypot(wishX, wishZ);
      if (wishMag > 0.25 && !isChannelingMedkit && !wantMedkit) {
        brain.stuckTimer += dt;
        if (brain.stuckTimer >= 0.45) {
          var movedDist = distXZ(bot.pos, brain.lastCheckPos);
          brain.lastCheckPos.x = bot.pos.x;
          brain.lastCheckPos.y = bot.pos.y;
          brain.lastCheckPos.z = bot.pos.z;
          brain.stuckTimer = 0;
          if (movedDist < 0.35) {
            brain.unstuckTimer = 0.55;
            brain.unstuckDir = -brain.unstuckDir;
            brain.repathTimer = 0;
            if (bot.onGround && brain.jumpCooldown <= 0) {
              input.jumpPressed = true;
              input.jumpHeld = true;
              brain.jumpCooldown = 0.5;
            }
          }
        }
      } else {
        brain.stuckTimer = 0;
      }

      if (brain.unstuckTimer > 0) {
        var rightVecX = Math.cos(bot.yaw);
        var rightVecZ = -Math.sin(bot.yaw);
        wishX += rightVecX * brain.unstuckDir * 1.4;
        wishZ += rightVecZ * brain.unstuckDir * 1.4;
      }

      // Normalize wish vector & apply obstacle feelers
      var wNorm = Math.hypot(wishX, wishZ);
      if (wNorm > 0.05) {
        wishX /= wNorm;
        wishZ /= wNorm;
        var feeler = computeFeelerSteer(bot, wishX, wishZ, mapData);
        wishX = feeler.wishX;
        wishZ = feeler.wishZ;
        if (feeler.jumpForStep && bot.onGround && brain.jumpCooldown <= 0) {
          input.jumpPressed = true;
          input.jumpHeld = true;
          brain.jumpCooldown = 0.45;
        }
      }

      // Sprint & Slide-Jump movement tech
      var isScopedSniper = Boolean(activeWeaponDef && activeWeaponDef.canScope && bot.weaponState && bot.weaponState.scoped);
      var isChargingBow = Boolean(activeWeaponDef && activeWeaponDef.chargeable && bot.weaponState && bot.weaponState.chargingBow);
      if (wNorm > 0.2 && !wantMedkit && !isChannelingMedkit && !isScopedSniper && !isChargingBow) {
        input.sprintHeld = true;
      }

      if (wantMedkit || isChannelingMedkit) {
        input.crouchHeld = true;
        if (!brain.wasCrouchHeld) input.crouchPressed = true;
      }

      // Slide-jump tech during combat or fast rotation
      var horizSpeed = bot.vel ? Math.hypot(bot.vel.x, bot.vel.z) : 0;
      if (brain.slideJumpStep === 1) {
        input.jumpPressed = true;
        input.jumpHeld = true;
        brain.slideJumpStep = 0;
        brain.jumpCooldown = 0.55;
      } else if (
        bot.onGround &&
        input.sprintHeld &&
        horizSpeed > 9.0 &&
        brain.slideCooldown <= 0 &&
        (bestEnemy || outsideHazard) &&
        Math.random() < profile.slideJumpProb * dt * 1.4
      ) {
        input.crouchPressed = true;
        input.crouchHeld = true;
        brain.slideCooldown = 1.6;
        brain.slideJumpStep = 1;
      }

      // Passive double-jump when using Fists/Bow/Daggers in combat or reaching high ground
      if (
        !bot.onGround &&
        activeWeaponDef &&
        activeWeaponDef.doubleJump &&
        bot.airJumpsLeft > 0 &&
        brain.jumpCooldown <= 0 &&
        ((bestEnemy && Math.random() < 0.06) || (moveTargetPos && moveTargetPos.y - bot.pos.y > 1.5 && bot.vel.y < 1.0))
      ) {
        input.jumpPressed = true;
        input.jumpHeld = true;
        brain.jumpCooldown = 0.4;
      }

      // 7. Aiming & Combat Firing
      var aimAccuracy = { totalError: Math.PI };

      if (bestEnemy) {
        var isThrowable = Boolean(activeWeaponDef && activeWeaponDef.delivery === 'throwable');
        var aimTarget = computePredictedAimPoint(
          eyePos,
          bestEnemy,
          activeWeaponDef,
          profile,
          brain.wantHeadshot,
          isThrowable
        );
        aimAccuracy = aimAtPoint(bot, brain, profile, eyePos, aimTarget, dt);
      } else if (tripmineTarget) {
        aimAccuracy = aimAtPoint(bot, brain, profile, eyePos, tripmineTarget, dt);
      } else if (moveTargetPos && wNorm > 0.1) {
        var lookPoint = {
          x: bot.pos.x + wishX * 10,
          y: eyePos.y - 0.05,
          z: bot.pos.z + wishZ * 10
        };
        if (brain.lastSeenAge < 3.5 && brain.lastSeenEnemyPos) {
          lookPoint = {
            x: brain.lastSeenEnemyPos.x,
            y: brain.lastSeenEnemyPos.y + 1.35,
            z: brain.lastSeenEnemyPos.z
          };
        }
        aimAtPoint(bot, brain, { aimSpeed: Math.min(profile.aimSpeed, 9.0) }, eyePos, lookPoint, dt);
      }

      // Project world wish direction onto bot's facing basis (moveZ=+forward, moveX=+right)
      var fwdX = -Math.sin(bot.yaw);
      var fwdZ = -Math.cos(bot.yaw);
      var rightX = Math.cos(bot.yaw);
      var rightZ = -Math.sin(bot.yaw);
      input.moveZ = clamp(wishX * fwdX + wishZ * fwdZ, -1, 1);
      input.moveX = clamp(wishX * rightX + wishZ * rightZ, -1, 1);

      // 8. Weapon Execution Logic
      if (activeSlot === 'utility' && activeWeaponDef) {
        if (activeWeaponId === 'medkit') {
          if (wantMedkit || isChannelingMedkit) {
            input.fireHeld = true;
            if (!brain.wasFireHeld) input.firePressed = true;
          }
        } else if (activeWeaponId === 'jump_pad') {
          bot.pitch = clamp(-0.9, -1.45, 1.45);
          input.firePressed = true;
          input.fireHeld = true;
          brain.utilityCooldown = 3.0;
        } else if (activeWeaponId === 'subspace_tripmine') {
          bot.pitch = clamp(-0.65, -1.45, 1.45);
          input.firePressed = true;
          input.fireHeld = true;
          brain.utilityCooldown = 4.0;
        } else if (activeWeaponId === 'freeze_ray') {
          if (bestEnemy && brain.reactionTimer <= 0 && aimAccuracy.totalError < profile.fireCone * 1.4) {
            input.firePressed = !brain.wasFireHeld;
            input.fireHeld = true;
            brain.utilityCooldown = 2.5;
          }
        } else if (activeWeaponDef.delivery === 'throwable') {
          if (activeWeaponDef.cookable) {
            if (!brain.cookingUtility) {
              brain.cookingUtility = true;
              brain.cookTimer = 0;
              brain.cookTargetTime = clamp((enemyDist || 12) / 26, 0.35, 1.2);
            }
            brain.cookTimer += dt;
            if (brain.cookTimer < brain.cookTargetTime) {
              input.fireHeld = true;
              if (!brain.wasFireHeld) input.firePressed = true;
            } else {
              // Release cooked grenade
              input.fireHeld = false;
              brain.cookingUtility = false;
              brain.utilityCooldown = 3.5;
            }
          } else if (bestEnemy || brain.lastSeenEnemyPos) {
            input.firePressed = !brain.wasFireHeld;
            input.fireHeld = true;
            brain.utilityCooldown = 3.2;
          }
        }
      } else if (tripmineTarget && activeWeaponDef && activeWeaponDef.slot !== 'melee') {
        if (aimAccuracy.totalError < profile.fireCone) {
          input.firePressed = !brain.wasFireHeld;
          input.fireHeld = true;
        }
      } else if (bestEnemy && activeWeaponDef) {
        var weaponRange = activeWeaponDef.range || 100;
        var canReach = enemyDist <= weaponRange + 1.5;
        var reactionReady = brain.reactionTimer <= 0;

        if (activeWeaponDef.id === 'minigun') {
          // Pre-spin when close or recently spotted enemy
          if (enemyDist < 26 || brain.lastSeenAge < 2.0) {
            input.altFireHeld = true;
          }
          if (reactionReady && canReach && aimAccuracy.totalError < profile.fireCone * 1.8) {
            input.fireHeld = true;
            if (!brain.wasFireHeld) input.firePressed = true;
          }
        } else if (activeWeaponDef.id === 'bow') {
          if (reactionReady && canReach) {
            var targetCharge = enemyDist > 16 ? 0.8 : 0.45;
            if (!bot.weaponState || !bot.weaponState.chargingBow) {
              input.fireHeld = true;
              input.firePressed = true;
              brain.chargeTimer = 0;
            } else {
              brain.chargeTimer += dt;
              if (brain.chargeTimer < targetCharge || aimAccuracy.totalError > profile.fireCone * 1.4) {
                input.fireHeld = true;
              } else {
                // Release arrow cleanly
                input.fireHeld = false;
              }
            }
          }
        } else if (activeWeaponDef.id === 'sniper') {
          if (enemyDist > 11 && aimAccuracy.totalError < 0.35) {
            input.altFireHeld = true;
            if (!brain.wasAltFireHeld) input.altFirePressed = true;
          }
          if (reactionReady && canReach && aimAccuracy.totalError < profile.fireCone * 0.75) {
            input.firePressed = !brain.wasFireHeld;
            input.fireHeld = true;
          }
        } else if (activeWeaponDef.id === 'flamethrower') {
          if (reactionReady && enemyDist <= 9.5 && aimAccuracy.totalError < 0.42) {
            input.fireHeld = true;
            if (!brain.wasFireHeld) input.firePressed = true;
          }
          if (enemyDist < 3.8 && (!bot.weaponState || bot.weaponState.fireCooldown <= 0)) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          }
        } else if (activeWeaponDef.slot === 'melee') {
          if (activeWeaponDef.id === 'katana' && bot.status && (brain.clockSec - bot.status.lastDamagedTime < 0.45) && enemyDist > 3.5) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          } else if (activeWeaponDef.id === 'trowel' && bot.hp < 75 && bot.status && (brain.clockSec - bot.status.lastDamagedTime < 0.45)) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          } else if ((activeWeaponDef.id === 'scythe' || activeWeaponDef.id === 'chainsaw') && enemyDist > 4.2 && enemyDist < 12) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          } else if (activeWeaponDef.id === 'battle_axe' && enemyDist > 3.5 && enemyDist < 8.5) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          } else if (activeWeaponDef.id === 'knife' && enemyDist <= 3.3) {
            input.altFirePressed = !brain.wasAltFireHeld;
            input.altFireHeld = true;
          }

          if (enemyDist <= (activeWeaponDef.range || 3.0) + 0.6 && aimAccuracy.totalError < 0.65) {
            if (activeWeaponDef.continuous) {
              input.fireHeld = true;
              if (!brain.wasFireHeld) input.firePressed = true;
            } else {
              input.firePressed = !brain.wasFireHeld;
              input.fireHeld = !brain.wasFireHeld;
            }
          }
        } else {
          // Standard hitscan / projectile guns (primary & secondary)
          var coneScale = (activeWeaponDef.pellets || activeWeaponDef.fireMode === 'auto') ? 1.5 : 1.0;
          if (reactionReady && canReach && aimAccuracy.totalError < profile.fireCone * coneScale) {
            if (activeWeaponDef.id === 'revolver' && enemyDist < 7.0) {
              input.altFirePressed = !brain.wasAltFireHeld;
              input.altFireHeld = true;
            } else if (activeWeaponDef.id === 'daggers' && enemyDist < 9.5) {
              input.altFirePressed = !brain.wasAltFireHeld;
              input.altFireHeld = true;
            } else if (activeWeaponDef.fireMode === 'auto') {
              if (brain.burstPauseTimer <= 0) {
                input.fireHeld = true;
                if (!brain.wasFireHeld) input.firePressed = true;
                brain.burstTimer += dt;
                // Tap-burst discipline at longer range on higher difficulties
                if (
                  enemyDist > 18 &&
                  profile.burstControl > 0.5 &&
                  activeWeaponDef.id !== 'energy_rifle' &&
                  activeWeaponDef.id !== 'paintball_gun' &&
                  brain.burstTimer > 0.35
                ) {
                  brain.burstTimer = 0;
                  brain.burstPauseTimer = 0.14;
                }
              }
            } else {
              // Semi-auto / burst: alternate clean edges every shot cooldown
              var readyToTap = !bot.weaponState || bot.weaponState.fireCooldown <= 0.02;
              if (readyToTap && !brain.wasFireHeld) {
                input.firePressed = true;
                input.fireHeld = true;
              }
            }
          }
        }
      }

      // Reload management when safe or mag empty
      if (activeWeaponDef && !activeWeaponDef.infiniteAmmo && !activeWeaponDef.noReload && activeWeaponDef.slot !== 'utility' && activeWeaponDef.slot !== 'melee') {
        var st = getAmmoState(bot, activeWeaponId);
        if (st && !st.reloading && st.reserve > 0 && brain.reloadCooldown <= 0) {
          var emptyMag = st.mag <= 0;
          var lowSafeReload = !bestEnemy && brain.lastSeenAge > 1.5 && st.mag < Math.max(1, Math.floor(st.maxMag * 0.45));
          if (emptyMag || lowSafeReload) {
            input.reloadPressed = true;
            brain.reloadCooldown = 0.5;
          }
        }
      }

      brain.wasFireHeld = input.fireHeld;
      brain.wasAltFireHeld = input.altFireHeld;
      brain.wasJumpHeld = input.jumpHeld;
      brain.wasCrouchHeld = input.crouchHeld;

      return input;
    },

    computeInput: function (bot, dt, players, mapData, matchState, context) {
      return this.think(bot, dt, players, mapData, matchState, context);
    },

    updateAll: function (players, dt, mapData, matchState, context) {
      if (!players || !players.length) return {};
      var inputsById = Object.create(null);
      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || !p.isBot || !p.alive) continue;
        var inp = this.think(p, dt, players, mapData, matchState, context);
        inputsById[p.id] = inp;
      }
      return inputsById;
    }
  };

  Rivals.Bots = Bots;
})(typeof window !== 'undefined' ? window : globalThis);
