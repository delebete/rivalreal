(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var CONSTANTS = {
    walkSpeed: 8.2,
    sprintSpeed: 11.8,
    crouchSpeed: 4.6,
    slideSpeed: 18.5,
    slideMinSpeed: 8.5,
    slideFriction: 2.3,
    slideDuration: 0.72,
    jumpVel: 10.6,
    gravity: 30,
    groundAccel: 75,
    groundFriction: 11,
    airAccel: 22,
    airCap: 3.8,
    meleeSpeedMult: 1.15,
    stepHeight: 0.48
  };

  function getConfig() {
    return Rivals.Config || {
      SUBSTEPS: 2,
      GRAVITY: 30,
      PLAYER_RADIUS: 0.45,
      STAND_HEIGHT: 1.8,
      CROUCH_HEIGHT: 1.05,
      EYE_STAND: 1.62,
      EYE_CROUCH: 0.92,
      HEAD_RADIUS: 0.24
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getRampTopAtPoint(ramp, x, z) {
    var t = 0;
    if (ramp.dir === 'px') {
      var dx = ramp.maxX - ramp.minX;
      t = dx > 1e-6 ? clamp((x - ramp.minX) / dx, 0, 1) : 0;
    } else if (ramp.dir === 'nx') {
      var dx2 = ramp.maxX - ramp.minX;
      t = dx2 > 1e-6 ? clamp((ramp.maxX - x) / dx2, 0, 1) : 0;
    } else if (ramp.dir === 'pz') {
      var dz = ramp.maxZ - ramp.minZ;
      t = dz > 1e-6 ? clamp((z - ramp.minZ) / dz, 0, 1) : 0;
    } else {
      var dz2 = ramp.maxZ - ramp.minZ;
      t = dz2 > 1e-6 ? clamp((ramp.maxZ - z) / dz2, 0, 1) : 0;
    }
    return ramp.yLow + t * (ramp.yHigh - ramp.yLow);
  }

  function getRampFootprintTop(ramp, x, z, r) {
    var sx = x;
    var sz = z;
    if (ramp.dir === 'px') sx = x + r;
    else if (ramp.dir === 'nx') sx = x - r;
    else if (ramp.dir === 'pz') sz = z + r;
    else sz = z - r;
    return getRampTopAtPoint(ramp, sx, sz);
  }

  function getRampBottomAtPoint(ramp, x, z) {
    if (ramp.solidToGround || ramp.yLow <= 0.01) {
      return -2.0;
    }
    var thick = ramp.thickness !== undefined ? ramp.thickness : 0.5;
    return Math.max(0, getRampTopAtPoint(ramp, x, z) - thick);
  }

  function collectActiveAABBs(mapData) {
    var list = [];
    if (!mapData) return list;
    if (mapData.colliders) {
      for (var i = 0; i < mapData.colliders.length; i++) {
        list.push(mapData.colliders[i]);
      }
    }
    if (mapData.dynamicWalls) {
      for (var j = 0; j < mapData.dynamicWalls.length; j++) {
        var w = mapData.dynamicWalls[j];
        if (!w || w.hp <= 0) continue;
        if (w.subColliders && w.subColliders.length > 0) {
          for (var k = 0; k < w.subColliders.length; k++) {
            list.push(w.subColliders[k]);
          }
        } else if (w.collider) {
          list.push(w.collider);
        }
      }
    }
    return list;
  }

  function isPositionFree(x, y, z, r, h, aabbs, ramps) {
    for (var i = 0; i < aabbs.length; i++) {
      var b = aabbs[i];
      if (
        x + r > b.minX + 0.005 &&
        x - r < b.maxX - 0.005 &&
        y + h > b.minY + 0.005 &&
        y < b.maxY - 0.005 &&
        z + r > b.minZ + 0.005 &&
        z - r < b.maxZ - 0.005
      ) {
        return false;
      }
    }
    if (ramps) {
      for (var j = 0; j < ramps.length; j++) {
        var rp = ramps[j];
        if (
          x + r > rp.minX + 0.005 &&
          x - r < rp.maxX - 0.005 &&
          z + r > rp.minZ + 0.005 &&
          z - r < rp.maxZ - 0.005
        ) {
          var topY = getRampFootprintTop(rp, x, z, r);
          var botY = getRampBottomAtPoint(rp, x, z);
          if (y + h > botY + 0.02 && y < topY - CONSTANTS.stepHeight - 0.08) {
            return false;
          }
        }
      }
    }
    return true;
  }

  function resolveHorizontal(pos, vel, r, h, aabbs, ramps, allowStepUp) {
    var stepUpTargetY = pos.y;
    var stepped = false;

    for (var iter = 0; iter < 3; iter++) {
      // Static & dynamic AABB resolution
      for (var i = 0; i < aabbs.length; i++) {
        var b = aabbs[i];
        if (
          pos.x + r <= b.minX ||
          pos.x - r >= b.maxX ||
          pos.z + r <= b.minZ ||
          pos.z - r >= b.maxZ
        ) {
          continue;
        }
        if (pos.y + h <= b.minY + 0.02 || pos.y >= b.maxY - 0.01) {
          continue;
        }

        // Smooth step-up over low ledges (stairs/train floor/sidewalk curbs)
        var riseNeeded = b.maxY - pos.y;
        if (allowStepUp && riseNeeded > 0 && riseNeeded <= CONSTANTS.stepHeight && vel.y <= 3.0) {
          if (isPositionFree(pos.x, b.maxY + 0.001, pos.z, r, h, aabbs, ramps)) {
            if (b.maxY > stepUpTargetY) {
              stepUpTargetY = b.maxY;
              stepped = true;
            }
            continue;
          }
        }

        var penLeft = (pos.x + r) - b.minX;
        var penRight = b.maxX - (pos.x - r);
        var penFront = (pos.z + r) - b.minZ;
        var penBack = b.maxZ - (pos.z - r);
        var minPen = penLeft;
        var axis = 0; // 0:-x, 1:+x, 2:-z, 3:+z

        if (penRight < minPen) { minPen = penRight; axis = 1; }
        if (penFront < minPen) { minPen = penFront; axis = 2; }
        if (penBack < minPen) { minPen = penBack; axis = 3; }

        if (axis === 0) {
          pos.x -= penLeft;
          if (vel.x > 0) vel.x = 0;
        } else if (axis === 1) {
          pos.x += penRight;
          if (vel.x < 0) vel.x = 0;
        } else if (axis === 2) {
          pos.z -= penFront;
          if (vel.z > 0) vel.z = 0;
        } else {
          pos.z += penBack;
          if (vel.z < 0) vel.z = 0;
        }
      }

      // Ramp side/wall blocking when below ramp slope
      if (ramps) {
        for (var j = 0; j < ramps.length; j++) {
          var rp = ramps[j];
          if (
            pos.x + r <= rp.minX ||
            pos.x - r >= rp.maxX ||
            pos.z + r <= rp.minZ ||
            pos.z - r >= rp.maxZ
          ) {
            continue;
          }
          var slopeTop = getRampFootprintTop(rp, pos.x, pos.z, r);
          var slopeBot = getRampBottomAtPoint(rp, pos.x, pos.z);
          if (pos.y + h <= slopeBot + 0.02) {
            continue; // Walking cleanly underneath elevated ramp
          }
          if (pos.y >= slopeTop - CONSTANTS.stepHeight - 0.12 && pos.y >= slopeBot - 0.15) {
            continue; // Walkable slope surface
          }

          var rPenLeft = (pos.x + r) - rp.minX;
          var rPenRight = rp.maxX - (pos.x - r);
          var rPenFront = (pos.z + r) - rp.minZ;
          var rPenBack = rp.maxZ - (pos.z - r);
          var rMin = rPenLeft;
          var rAxis = 0;

          if (rPenRight < rMin) { rMin = rPenRight; rAxis = 1; }
          if (rPenFront < rMin) { rMin = rPenFront; rAxis = 2; }
          if (rPenBack < rMin) { rMin = rPenBack; rAxis = 3; }

          if (rAxis === 0) {
            pos.x -= rPenLeft;
            if (vel.x > 0) vel.x = 0;
          } else if (rAxis === 1) {
            pos.x += rPenRight;
            if (vel.x < 0) vel.x = 0;
          } else if (rAxis === 2) {
            pos.z -= rPenFront;
            if (vel.z > 0) vel.z = 0;
          } else {
            pos.z += rPenBack;
            if (vel.z < 0) vel.z = 0;
          }
        }
      }
    }

    if (stepped) {
      pos.y = stepUpTargetY;
    }
  }

  function findSupportGroundY(x, y, z, r, h, aabbs, ramps) {
    var bestY = -9999;
    var maxStepReach = y + CONSTANTS.stepHeight + 0.08;

    for (var i = 0; i < aabbs.length; i++) {
      var b = aabbs[i];
      if (
        x + r > b.minX + 0.002 &&
        x - r < b.maxX - 0.002 &&
        z + r > b.minZ + 0.002 &&
        z - r < b.maxZ - 0.002
      ) {
        if (b.maxY <= maxStepReach && b.maxY > bestY) {
          bestY = b.maxY;
        }
      }
    }

    if (ramps) {
      for (var j = 0; j < ramps.length; j++) {
        var rp = ramps[j];
        if (
          x + r > rp.minX &&
          x - r < rp.maxX &&
          z + r > rp.minZ &&
          z - r < rp.maxZ
        ) {
          var slopeTop = getRampFootprintTop(rp, x, z, r);
          var slopeBot = getRampBottomAtPoint(rp, x, z);
          if (y + h > slopeBot + 0.02 && y >= slopeBot - 0.15 && slopeTop <= maxStepReach && slopeTop > bestY) {
            bestY = slopeTop;
          }
        }
      }
    }

    return bestY;
  }

  function findCeilingY(x, y, nextY, z, r, h, aabbs, ramps) {
    var bestCeil = 99999;
    var oldTop = y + h;
    var newTop = nextY + h;

    for (var i = 0; i < aabbs.length; i++) {
      var b = aabbs[i];
      if (
        x + r > b.minX + 0.005 &&
        x - r < b.maxX - 0.005 &&
        z + r > b.minZ + 0.005 &&
        z - r < b.maxZ - 0.005
      ) {
        if (b.minY >= oldTop - 0.15 && b.minY < newTop && b.minY < bestCeil) {
          bestCeil = b.minY;
        }
      }
    }

    if (ramps) {
      for (var j = 0; j < ramps.length; j++) {
        var rp = ramps[j];
        if (rp.solidToGround || rp.yLow <= 0.01) continue;
        if (
          x + r > rp.minX + 0.005 &&
          x - r < rp.maxX - 0.005 &&
          z + r > rp.minZ + 0.005 &&
          z - r < rp.maxZ - 0.005
        ) {
          var botY = getRampBottomAtPoint(rp, x, z);
          if (botY >= oldTop - 0.15 && botY < newTop && botY < bestCeil) {
            bestCeil = botY;
          }
        }
      }
    }

    return bestCeil;
  }

  function clampBounds(pos, vel, r, mapData) {
    if (mapData && mapData.bounds) {
      var b = mapData.bounds;
      if (pos.x - r < b.minX) {
        pos.x = b.minX + r;
        if (vel.x < 0) vel.x = 0;
      } else if (pos.x + r > b.maxX) {
        pos.x = b.maxX - r;
        if (vel.x > 0) vel.x = 0;
      }
      if (pos.z - r < b.minZ) {
        pos.z = b.minZ + r;
        if (vel.z < 0) vel.z = 0;
      } else if (pos.z + r > b.maxZ) {
        pos.z = b.maxZ - r;
        if (vel.z > 0) vel.z = 0;
      }
    }

    // Out-of-bounds safety floor
    if (pos.y < -15) {
      pos.y = 1.5;
      vel.y = 0;
    }
  }

  function getWeaponSpeedMultiplier(player, weaponDef) {
    var mult = 1.0;
    var ws = player.weaponState || {};
    var us = player.utilityState || {};

    if (weaponDef) {
      if (typeof weaponDef.moveSpeedMult === 'number') {
        mult *= weaponDef.moveSpeedMult;
      } else if (weaponDef.slot === 'melee') {
        mult *= CONSTANTS.meleeSpeedMult;
      }
    }

    if (ws.scoped) {
      mult *= (weaponDef && typeof weaponDef.scopedSpeedMult === 'number')
        ? weaponDef.scopedSpeedMult
        : 0.55;
    }

    if (weaponDef && weaponDef.id === 'minigun' && (ws.spinning || (ws.spinUp || 0) > 0.15)) {
      mult *= typeof weaponDef.spinSpeedMult === 'number' ? weaponDef.spinSpeedMult : 0.55;
    }

    if (us.channeling) {
      mult *= 0.65;
    }

    return mult;
  }

  function checkJumpPads(player, mapData, wishDirX, wishDirZ, hasWish, fwdX, fwdZ, hasDoubleJump) {
    if (!mapData) return null;
    if ((player._padCooldown || 0) > 0) return null;
    var r = getConfig().PLAYER_RADIUS || 0.45;
    var lists = [];
    if (mapData.jumpPads) lists.push(mapData.jumpPads);
    if (mapData.deployablePads) lists.push(mapData.deployablePads);

    for (var l = 0; l < lists.length; l++) {
      var pads = lists[l];
      for (var i = 0; i < pads.length; i++) {
        var pad = pads[i];
        var dx = player.pos.x - pad.x;
        var dz = player.pos.z - pad.z;
        var distSq = dx * dx + dz * dz;
        var trigR = (pad.radius || 1.4) + r * 0.45;
        if (distSq <= trigR * trigR && Math.abs(player.pos.y - pad.y) <= 1.25) {
          player.vel.y = pad.vy || 16.5;
          player.onGround = false;
          player.sliding = false;
          player.slideTimer = 0;
          player._padCooldown = 0.28;
          player._usedAirJumpThisAirborne = false;
          player.airJumpsLeft = hasDoubleJump ? 1 : 0;

          var hBoost = pad.hBoost || 0;
          if (hBoost > 0) {
            if (hasWish) {
              player.vel.x += wishDirX * hBoost;
              player.vel.z += wishDirZ * hBoost;
            } else {
              player.vel.x += fwdX * (hBoost * 0.45);
              player.vel.z += fwdZ * (hBoost * 0.45);
            }
          }
          return pad;
        }
      }
    }
    return null;
  }

  function rayIntersectAABB(ox, oy, oz, dx, dy, dz, box, maxDist) {
    var tmin = 0;
    var tmax = maxDist;
    var nx = 0, ny = 0, nz = 0;

    // X slab
    if (Math.abs(dx) < 1e-9) {
      if (ox < box.minX || ox > box.maxX) return null;
    } else {
      var invX = 1 / dx;
      var tx1 = (box.minX - ox) * invX;
      var tx2 = (box.maxX - ox) * invX;
      var nSignX = -1;
      if (tx1 > tx2) {
        var tmpX = tx1; tx1 = tx2; tx2 = tmpX;
        nSignX = 1;
      }
      if (tx1 > tmin) {
        tmin = tx1;
        nx = nSignX; ny = 0; nz = 0;
      }
      if (tx2 < tmax) tmax = tx2;
      if (tmin > tmax) return null;
    }

    // Y slab
    if (Math.abs(dy) < 1e-9) {
      if (oy < box.minY || oy > box.maxY) return null;
    } else {
      var invY = 1 / dy;
      var ty1 = (box.minY - oy) * invY;
      var ty2 = (box.maxY - oy) * invY;
      var nSignY = -1;
      if (ty1 > ty2) {
        var tmpY = ty1; ty1 = ty2; ty2 = tmpY;
        nSignY = 1;
      }
      if (ty1 > tmin) {
        tmin = ty1;
        nx = 0; ny = nSignY; nz = 0;
      }
      if (ty2 < tmax) tmax = ty2;
      if (tmin > tmax) return null;
    }

    // Z slab
    if (Math.abs(dz) < 1e-9) {
      if (oz < box.minZ || oz > box.maxZ) return null;
    } else {
      var invZ = 1 / dz;
      var tz1 = (box.minZ - oz) * invZ;
      var tz2 = (box.maxZ - oz) * invZ;
      var nSignZ = -1;
      if (tz1 > tz2) {
        var tmpZ = tz1; tz1 = tz2; tz2 = tmpZ;
        nSignZ = 1;
      }
      if (tz1 > tmin) {
        tmin = tz1;
        nx = 0; ny = 0; nz = nSignZ;
      }
      if (tz2 < tmax) tmax = tz2;
      if (tmin > tmax) return null;
    }

    if (tmin < 0 || tmin > maxDist) return null;
    return {
      dist: tmin,
      nx: nx,
      ny: ny,
      nz: nz
    };
  }

  function rayIntersectRamp(ox, oy, oz, dx, dy, dz, rp, maxDist) {
    var best = null;
    var rx = rp.maxX - rp.minX;
    var rz = rp.maxZ - rp.minZ;
    var ry = rp.yHigh - rp.yLow;
    var eps = 1e-4;

    function checkCandidate(t, nx, ny, nz) {
      if (t < 0 || t > maxDist) return;
      if (best && t >= best.dist) return;
      var hx = ox + dx * t;
      var hy = oy + dy * t;
      var hz = oz + dz * t;
      if (hx < rp.minX - eps || hx > rp.maxX + eps || hz < rp.minZ - eps || hz > rp.maxZ + eps) {
        return;
      }
      var topY = getRampTopAtPoint(rp, hx, hz);
      var botY = rp.solidToGround || rp.yLow <= 0.01 ? 0 : Math.max(0, topY - (rp.thickness || 0.5));
      if (hy < botY - eps || hy > topY + eps) return;
      var nLen = Math.hypot(nx, ny, nz) || 1;
      best = {
        dist: t,
        nx: nx / nLen,
        ny: ny / nLen,
        nz: nz / nLen
      };
    }

    // 1. Sloped top plane
    var snx = 0, sny = 1, snz = 0, px0 = rp.minX, py0 = rp.yLow, pz0 = rp.minZ;
    if (rp.dir === 'px') {
      snx = -ry; sny = rx; snz = 0;
      px0 = rp.minX; py0 = rp.yLow; pz0 = rp.minZ;
    } else if (rp.dir === 'nx') {
      snx = ry; sny = rx; snz = 0;
      px0 = rp.maxX; py0 = rp.yLow; pz0 = rp.minZ;
    } else if (rp.dir === 'pz') {
      snx = 0; sny = rz; snz = -ry;
      px0 = rp.minX; py0 = rp.yLow; pz0 = rp.minZ;
    } else {
      snx = 0; sny = rz; snz = ry;
      px0 = rp.minX; py0 = rp.yLow; pz0 = rp.maxZ;
    }
    var denom = dx * snx + dy * sny + dz * snz;
    if (denom < -1e-7) {
      var tSlope = ((px0 - ox) * snx + (py0 - oy) * sny + (pz0 - oz) * snz) / denom;
      if (tSlope >= 0 && tSlope <= maxDist) {
        var shx = ox + dx * tSlope;
        var shz = oz + dz * tSlope;
        if (shx >= rp.minX - eps && shx <= rp.maxX + eps && shz >= rp.minZ - eps && shz <= rp.maxZ + eps) {
          var sLen = Math.hypot(snx, sny, snz) || 1;
          best = { dist: tSlope, nx: snx / sLen, ny: sny / sLen, nz: snz / sLen };
        }
      }
    }

    // 2. Vertical side/end faces
    if (dx > 1e-7) checkCandidate((rp.minX - ox) / dx, -1, 0, 0);
    if (dx < -1e-7) checkCandidate((rp.maxX - ox) / dx, 1, 0, 0);
    if (dz > 1e-7) checkCandidate((rp.minZ - oz) / dz, 0, 0, -1);
    if (dz < -1e-7) checkCandidate((rp.maxZ - oz) / dz, 0, 0, 1);

    // 3. Underside face (for elevated ramps)
    if (!rp.solidToGround && rp.yLow > 0.01) {
      var thick = rp.thickness || 0.5;
      var uDenom = dx * (-snx) + dy * (-sny) + dz * (-snz);
      if (uDenom < -1e-7) {
        var tUnder = ((px0 - ox) * (-snx) + (py0 - thick - oy) * (-sny) + (pz0 - oz) * (-snz)) / uDenom;
        checkCandidate(tUnder, -snx, -sny, -snz);
      }
    }

    return best;
  }

  function rayIntersectOBB(ox, oy, oz, dx, dy, dz, obb, maxDist) {
    var cosY = Math.cos(obb.yaw || 0);
    var sinY = Math.sin(obb.yaw || 0);
    var relX = ox - obb.x;
    var relY = oy - obb.y;
    var relZ = oz - obb.z;

    // Transform world -> local (-yaw around Y)
    var lox = relX * cosY - relZ * sinY;
    var loy = relY;
    var loz = relX * sinY + relZ * cosY;

    var ldx = dx * cosY - dz * sinY;
    var ldy = dy;
    var ldz = dx * sinY + dz * cosY;

    var localBox = {
      minX: -obb.halfW,
      minY: 0,
      minZ: -obb.halfD,
      maxX: obb.halfW,
      maxY: obb.height,
      maxZ: obb.halfD
    };

    var hit = rayIntersectAABB(lox, loy, loz, ldx, ldy, ldz, localBox, maxDist);
    if (!hit) return null;

    // Transform local normal -> world (+yaw around Y)
    return {
      dist: hit.dist,
      nx: hit.nx * cosY + hit.nz * sinY,
      ny: hit.ny,
      nz: -hit.nx * sinY + hit.nz * cosY
    };
  }

  function rayIntersectSphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, radius, maxDist) {
    var ocX = ox - cx;
    var ocY = oy - cy;
    var ocZ = oz - cz;
    var b = ocX * dx + ocY * dy + ocZ * dz;
    var c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    if (c > 0 && b > 0) return null;
    var disc = b * b - c;
    if (disc < 0) return null;
    var sqrtD = Math.sqrt(disc);
    var t = -b - sqrtD;
    if (t < 0) {
      if (-b + sqrtD >= 0) t = 0;
      else return null;
    }
    if (t > maxDist) return null;
    var hx = ox + dx * t;
    var hy = oy + dy * t;
    var hz = oz + dz * t;
    var nx = hx - cx;
    var ny = hy - cy;
    var nz = hz - cz;
    var len = Math.hypot(nx, ny, nz) || 1;
    return {
      dist: t,
      nx: nx / len,
      ny: ny / len,
      nz: nz / len
    };
  }

  function getPlayerHitboxes(player) {
    var cfg = getConfig();
    var crouching = Boolean(player && player.crouching);
    var height = crouching ? cfg.CROUCH_HEIGHT : cfg.STAND_HEIGHT;
    var headCenterY = player.pos.y + (crouching ? 0.88 : 1.56);
    var headRadius = cfg.HEAD_RADIUS || 0.24;
    var bodyHalfW = 0.42;
    var bodyMaxY = player.pos.y + height - 0.34;
    return {
      head: {
        x: player.pos.x,
        y: headCenterY,
        z: player.pos.z,
        radius: headRadius
      },
      body: {
        minX: player.pos.x - bodyHalfW,
        minY: player.pos.y,
        minZ: player.pos.z - bodyHalfW,
        maxX: player.pos.x + bodyHalfW,
        maxY: bodyMaxY,
        maxZ: player.pos.z + bodyHalfW
      }
    };
  }

  function shouldIgnorePlayer(p, ignoreTeamOrId) {
    if (!ignoreTeamOrId) return false;
    if (typeof ignoreTeamOrId === 'string') {
      if (ignoreTeamOrId === 'blue' || ignoreTeamOrId === 'red') {
        return p.team === ignoreTeamOrId;
      }
      return p.id === ignoreTeamOrId;
    }
    if (typeof ignoreTeamOrId === 'object') {
      if (ignoreTeamOrId.id !== undefined && p.id === ignoreTeamOrId.id) return true;
      if (ignoreTeamOrId.team && p.team === ignoreTeamOrId.team) return true;
    }
    return false;
  }

  var Physics = {
    CONSTANTS: CONSTANTS,
    getPlayerHitboxes: getPlayerHitboxes,

    stepPlayer: function (player, input, dt, mapData, weaponDef, settings) {
      if (!player || !player.pos || !player.vel) {
        return { jumped: false, doubleJumped: false, slid: false, landed: false, jumpPad: null };
      }

      var cfg = getConfig();
      var r = cfg.PLAYER_RADIUS || 0.45;
      var safeDt = (typeof dt === 'number' && dt > 0) ? Math.min(dt, 0.05) : (1 / 60);
      var substeps = cfg.SUBSTEPS || 2;
      var subDt = safeDt / substeps;
      input = input || {};
      settings = settings || (Rivals.Settings && Rivals.Settings.current) || {};

      var out = {
        jumped: false,
        doubleJumped: false,
        slid: false,
        landed: false,
        jumpPad: null
      };

      if (player._padCooldown > 0) {
        player._padCooldown = Math.max(0, player._padCooldown - safeDt);
      }

      // Edge detection once per 60Hz frame so 2 substeps never double-trigger jump/crouch
      var rawJumpHeld = Boolean(input.jumpHeld);
      var jumpEdge = Boolean(input.jumpPressed) || (rawJumpHeld && !player._prevJumpHeld);
      player._prevJumpHeld = rawJumpHeld;

      var rawCrouchHeld = Boolean(input.crouchHeld);
      var crouchEdge = Boolean(input.crouchPressed) || (rawCrouchHeld && !player._prevCrouchHeld);
      player._prevCrouchHeld = rawCrouchHeld;

      var rawSprintHeld = Boolean(input.sprintHeld);
      var sprintEdge = Boolean(input.sprintPressed) || (rawSprintHeld && !player._prevSprintHeld);
      player._prevSprintHeld = rawSprintHeld;

      var aabbs = collectActiveAABBs(mapData);
      var ramps = mapData && mapData.ramps ? mapData.ramps : null;

      // Frozen status: lock horizontal movement, apply gravity only
      var isFrozen = Boolean(player.status && player.status.frozenTimer > 0);
      if (isFrozen) {
        player.vel.x = 0;
        player.vel.z = 0;
        player.sprinting = false;
        player.sliding = false;
        player.slideTimer = 0;
        var freezeH = player.crouching ? cfg.CROUCH_HEIGHT : cfg.STAND_HEIGHT;

        for (var fs = 0; fs < substeps; fs++) {
          var fWasOnGround = Boolean(player.onGround);
          player.vel.y -= CONSTANTS.gravity * subDt;
          var fNextY = player.pos.y + player.vel.y * subDt;
          var fGroundY = findSupportGroundY(player.pos.x, player.pos.y, player.pos.z, r, freezeH, aabbs, ramps);

          if (player.vel.y <= 0 && fNextY <= fGroundY + 0.001) {
            player.pos.y = fGroundY;
            player.vel.y = 0;
            player.onGround = true;
            if (!fWasOnGround) out.landed = true;
          } else {
            player.pos.y = fNextY;
            player.onGround = false;
          }
          clampBounds(player.pos, player.vel, r, mapData);
        }
        return out;
      }

      var moveX = clamp(input.moveX || 0, -1, 1);
      var moveZ = clamp(input.moveZ || 0, -1, 1);
      var yaw = player.yaw || 0;
      var fwdX = -Math.sin(yaw);
      var fwdZ = -Math.cos(yaw);
      var rightX = Math.cos(yaw);
      var rightZ = -Math.sin(yaw);

      var wishX = fwdX * moveZ + rightX * moveX;
      var wishZ = fwdZ * moveZ + rightZ * moveX;
      var wishLen = Math.hypot(wishX, wishZ);
      var hasWish = wishLen > 0.01;
      var wishDirX = hasWish ? wishX / wishLen : 0;
      var wishDirZ = hasWish ? wishZ / wishLen : 0;

      var ws = player.weaponState || {};
      var us = player.utilityState || {};
      var isScoped = Boolean(ws.scoped);
      var isMinigunSpin = Boolean(weaponDef && weaponDef.id === 'minigun' && (ws.spinning || (ws.spinUp || 0) > 0.15));
      var isChanneling = Boolean(us.channeling);
      var canSprintMove = hasWish && moveZ >= -0.05 && !isScoped && !isMinigunSpin && !isChanneling;

      var sprintMode = settings.sprintMode === 'toggle' ? 'toggle' : 'hold';
      var crouchMode = settings.crouchMode === 'toggle' ? 'toggle' : 'hold';
      var autoSprint = Boolean(settings.autoSprint);

      if (sprintMode === 'toggle') {
        if (sprintEdge) player._sprintToggle = !player._sprintToggle;
        if (!canSprintMove) player._sprintToggle = false;
      }

      var wantSprint = autoSprint
        ? canSprintMove
        : (sprintMode === 'toggle' ? Boolean(player._sprintToggle) && canSprintMove : Boolean(rawSprintHeld) && canSprintMove);

      if (crouchMode === 'toggle') {
        if (crouchEdge) player._crouchToggle = !player._crouchToggle;
      }
      var wantCrouch = crouchMode === 'toggle' ? Boolean(player._crouchToggle) : Boolean(rawCrouchHeld);

      var hasDoubleJump = Boolean(weaponDef && weaponDef.doubleJump);
      var speedMult = getWeaponSpeedMultiplier(player, weaponDef);

      for (var s = 0; s < substeps; s++) {
        var stepJumpEdge = (s === 0) && jumpEdge;
        var stepCrouchEdge = (s === 0) && crouchEdge;
        var wasOnGround = Boolean(player.onGround);

        var horizSpeed = Math.hypot(player.vel.x, player.vel.z);

        // Slide initiation on ground when crouching while sprinting above speed threshold
        if (
          player.onGround &&
          !player.sliding &&
          (stepCrouchEdge || (wantCrouch && player._landSlidePending)) &&
          horizSpeed >= CONSTANTS.slideMinSpeed &&
          !isScoped &&
          !isMinigunSpin
        ) {
          var sDirX = horizSpeed > 0.1 ? player.vel.x / horizSpeed : (hasWish ? wishDirX : fwdX);
          var sDirZ = horizSpeed > 0.1 ? player.vel.z / horizSpeed : (hasWish ? wishDirZ : fwdZ);
          player.sliding = true;
          player.crouching = true;
          player.sprinting = false;
          player.slideTimer = CONSTANTS.slideDuration;
          player.slideDir.x = sDirX;
          player.slideDir.z = sDirZ;
          var slideBurst = Math.max(horizSpeed, CONSTANTS.slideSpeed * (speedMult > 1 ? 1.07 : speedMult));
          player.vel.x = sDirX * slideBurst;
          player.vel.z = sDirZ * slideBurst;
          out.slid = true;
        }
        player._landSlidePending = false;

        // Manage active slide state
        if (player.sliding) {
          player.slideTimer -= subDt;
          var curSlideSpd = Math.hypot(player.vel.x, player.vel.z);
          if (player.slideTimer <= 0 || !wantCrouch || !player.onGround || curSlideSpd < 5.0) {
            player.sliding = false;
            player.slideTimer = 0;
          }
        }

        // Crouch resolution (check headroom before standing back up)
        if (player.sliding) {
          player.crouching = true;
        } else if (wantCrouch) {
          player.crouching = true;
        } else if (player.crouching) {
          if (isPositionFree(player.pos.x, player.pos.y, player.pos.z, r, cfg.STAND_HEIGHT, aabbs, ramps)) {
            player.crouching = false;
          }
        }

        var curHeight = player.crouching ? cfg.CROUCH_HEIGHT : cfg.STAND_HEIGHT;

        // Sync air jump availability dynamically (supports mid-air weapon swap to Fists/Bow/Daggers)
        if (player.onGround) {
          player._usedAirJumpThisAirborne = false;
          player.airJumpsLeft = hasDoubleJump ? 1 : 0;
        } else {
          player.airJumpsLeft = (!player._usedAirJumpThisAirborne && hasDoubleJump) ? 1 : 0;
        }

        // Jump & Slide-Jump & Double Jump
        if (stepJumpEdge) {
          if (player.onGround) {
            if (player.sliding) {
              // Slide-Jump: preserve horizontal momentum into a long, low-arc leap
              player.sliding = false;
              player.slideTimer = 0;
              if (crouchMode === 'toggle') player._crouchToggle = false;
              if (isPositionFree(player.pos.x, player.pos.y, player.pos.z, r, cfg.STAND_HEIGHT, aabbs, ramps)) {
                player.crouching = false;
                curHeight = cfg.STAND_HEIGHT;
              }
              player.vel.x *= 1.04;
              player.vel.z *= 1.04;
              player.vel.y = CONSTANTS.jumpVel * 0.92;
            } else {
              player.vel.y = CONSTANTS.jumpVel;
            }
            player.onGround = false;
            out.jumped = true;
          } else if (player.airJumpsLeft > 0) {
            // Double Jump passive (Fists, Bow, Daggers)
            player._usedAirJumpThisAirborne = true;
            player.airJumpsLeft = 0;
            player.vel.y = CONSTANTS.jumpVel * 0.98;
            if (hasWish) {
              var curAirSpd = Math.hypot(player.vel.x, player.vel.z);
              var boostSpd = Math.max(curAirSpd, CONSTANTS.walkSpeed * speedMult);
              player.vel.x = lerp(player.vel.x, wishDirX * boostSpd, 0.72);
              player.vel.z = lerp(player.vel.z, wishDirZ * boostSpd, 0.72);
            }
            out.doubleJumped = true;
          }
        }

        // Horizontal Acceleration & Friction
        if (player.onGround) {
          if (player.sliding) {
            player.sprinting = false;
            var sSpd = Math.hypot(player.vel.x, player.vel.z);
            if (sSpd > 0.001) {
              var sDrop = sSpd * CONSTANTS.slideFriction * subDt;
              var sNew = Math.max(0, sSpd - sDrop);
              var sRatio = sNew / sSpd;
              player.vel.x *= sRatio;
              player.vel.z *= sRatio;
            }
            // Gentle curve steering during slide
            if (hasWish) {
              player.vel.x += wishDirX * (CONSTANTS.airAccel * 0.75 * subDt);
              player.vel.z += wishDirZ * (CONSTANTS.airAccel * 0.75 * subDt);
            }
          } else {
            player.sprinting = Boolean(wantSprint && !player.crouching);
            var targetSpeed = player.crouching
              ? CONSTANTS.crouchSpeed
              : (player.sprinting ? CONSTANTS.sprintSpeed : CONSTANTS.walkSpeed);
            targetSpeed *= speedMult;

            var gSpd = Math.hypot(player.vel.x, player.vel.z);
            if (!hasWish) {
              if (gSpd > 0.001) {
                var gDrop = gSpd * CONSTANTS.groundFriction * subDt;
                var gNew = Math.max(0, gSpd - gDrop);
                var gScale = gNew / gSpd;
                player.vel.x *= gScale;
                player.vel.z *= gScale;
              } else {
                player.vel.x = 0;
                player.vel.z = 0;
              }
            } else {
              // Decompose velocity along wishDir so groundFriction snappily damps lateral/excess momentum
              // while groundAccel accelerates cleanly to the exact targetSpeed
              var curProj = player.vel.x * wishDirX + player.vel.z * wishDirZ;
              var perpX = player.vel.x - wishDirX * curProj;
              var perpZ = player.vel.z - wishDirZ * curProj;
              var perpFactor = Math.max(0, 1 - CONSTANTS.groundFriction * subDt);
              perpX *= perpFactor;
              perpZ *= perpFactor;

              if (curProj < targetSpeed) {
                curProj = Math.min(targetSpeed, curProj + CONSTANTS.groundAccel * subDt);
              } else if (curProj > targetSpeed) {
                curProj = Math.max(targetSpeed, curProj - curProj * CONSTANTS.groundFriction * subDt);
              }
              player.vel.x = wishDirX * curProj + perpX;
              player.vel.z = wishDirZ * curProj + perpZ;
            }
          }
        } else {
          player.sprinting = Boolean(wantSprint && !player.crouching);
          // Air strafing & control with Source-style airCap
          if (hasWish) {
            var wishAirSpd = CONSTANTS.airCap * Math.max(1, speedMult);
            var curAirProj = player.vel.x * wishDirX + player.vel.z * wishDirZ;
            var addAir = wishAirSpd - curAirProj;
            if (addAir > 0) {
              var airInc = Math.min(addAir, CONSTANTS.airAccel * subDt);
              player.vel.x += wishDirX * airInc;
              player.vel.z += wishDirZ * airInc;
            }
          }
        }

        // Gravity
        player.vel.y -= CONSTANTS.gravity * subDt;

        // Subdivided Swept Horizontal Integration (prevents tunneling on dashes/blasts)
        var moveDx = player.vel.x * subDt;
        var moveDz = player.vel.z * subDt;
        var horizDist = Math.hypot(moveDx, moveDz);
        var hSlices = horizDist > 0.2 ? Math.min(6, Math.ceil(horizDist / 0.2)) : 1;
        var stepDx = moveDx / hSlices;
        var stepDz = moveDz / hSlices;

        for (var hs = 0; hs < hSlices; hs++) {
          player.pos.x += stepDx;
          player.pos.z += stepDz;
          resolveHorizontal(player.pos, player.vel, r, curHeight, aabbs, ramps, player.onGround || player.vel.y <= 1.5);
        }

        // Vertical Integration & Ceiling / Ground / Ramp Snap
        var nextY = player.pos.y + player.vel.y * subDt;

        if (player.vel.y > 0) {
          var ceilY = findCeilingY(player.pos.x, player.pos.y, nextY, player.pos.z, r, curHeight, aabbs, ramps);
          if (nextY + curHeight > ceilY) {
            nextY = ceilY - curHeight;
            player.vel.y = 0;
          }
          player.pos.y = nextY;
          player.onGround = false;
        } else {
          var groundY = findSupportGroundY(player.pos.x, player.pos.y, player.pos.z, r, curHeight, aabbs, ramps);
          if (nextY <= groundY + 0.002) {
            player.pos.y = groundY;
            player.vel.y = 0;
            player.onGround = true;
            if (!wasOnGround) {
              out.landed = true;
              if (wantCrouch) player._landSlidePending = true;
            }
          } else if (wasOnGround && groundY > -900 && (player.pos.y - groundY) <= 0.45) {
            // Smooth slope adherence when running down ramps
            player.pos.y = groundY;
            player.vel.y = 0;
            player.onGround = true;
          } else {
            player.pos.y = nextY;
            player.onGround = false;
          }
        }

        // Jump Pads & Deployable Pads
        var padHit = checkJumpPads(player, mapData, wishDirX, wishDirZ, hasWish, fwdX, fwdZ, hasDoubleJump);
        if (padHit) {
          out.jumpPad = padHit;
        }

        clampBounds(player.pos, player.vel, r, mapData);
      }

      // Smooth Camera Height, Slide Roll, FOV Kick & Footstep Accumulator
      var targetEye = player.crouching ? cfg.EYE_CROUCH : cfg.EYE_STAND;
      if (typeof player.cameraHeight !== 'number') player.cameraHeight = targetEye;
      player.cameraHeight = lerp(player.cameraHeight, targetEye, 1 - Math.exp(-16 * safeDt));

      var targetRoll = 0;
      if (player.sliding) {
        targetRoll = moveX !== 0 ? -moveX * 0.065 : 0.045;
      }
      player.cameraRoll = lerp(player.cameraRoll || 0, targetRoll, 1 - Math.exp(-12 * safeDt));

      var targetFovKick = player.sliding ? 9.5 : (player.sprinting ? 3.5 : 0);
      player.fovKick = lerp(player.fovKick || 0, targetFovKick, 1 - Math.exp(-10 * safeDt));

      var finalHorizSpeed = Math.hypot(player.vel.x, player.vel.z);
      if (player.onGround && !player.sliding && finalHorizSpeed > 1.2) {
        player.stepAccum = (player.stepAccum || 0) + finalHorizSpeed * safeDt;
      }

      return out;
    },

    applyImpulse: function (player, vx, vy, vz) {
      if (!player || !player.vel) return;
      player.vel.x += vx || 0;
      player.vel.y += vy || 0;
      player.vel.z += vz || 0;
      if ((vy || 0) > 0) {
        player.onGround = false;
      }
    },

    raycastWorld: function (origin, dir, maxDist, mapData) {
      var limit = typeof maxDist === 'number' && maxDist > 0 ? maxDist : 300;
      if (!origin || !dir) {
        return { hit: false, dist: limit, point: null, normal: { x: 0, y: 1, z: 0 }, wallId: null, tag: null };
      }

      var len = Math.hypot(dir.x, dir.y, dir.z);
      if (len < 1e-8) {
        return { hit: false, dist: limit, point: null, normal: { x: 0, y: 1, z: 0 }, wallId: null, tag: null };
      }
      var dx = dir.x / len;
      var dy = dir.y / len;
      var dz = dir.z / len;
      var ox = origin.x;
      var oy = origin.y;
      var oz = origin.z;

      var bestDist = limit;
      var bestHit = null;

      if (mapData) {
        // 1. Static colliders
        var colliders = mapData.colliders || [];
        for (var i = 0; i < colliders.length; i++) {
          var box = colliders[i];
          var hitBox = rayIntersectAABB(ox, oy, oz, dx, dy, dz, box, bestDist);
          if (hitBox && hitBox.dist < bestDist) {
            bestDist = hitBox.dist;
            bestHit = {
              dist: hitBox.dist,
              nx: hitBox.nx,
              ny: hitBox.ny,
              nz: hitBox.nz,
              wallId: null,
              tag: box.tag || 'solid'
            };
          }
        }

        // 2. Ramps (exact wedge faces & slopes)
        var ramps = mapData.ramps || [];
        for (var j = 0; j < ramps.length; j++) {
          var rp = ramps[j];
          var hitRamp = rayIntersectRamp(ox, oy, oz, dx, dy, dz, rp, bestDist);
          if (hitRamp && hitRamp.dist < bestDist) {
            bestDist = hitRamp.dist;
            bestHit = {
              dist: hitRamp.dist,
              nx: hitRamp.nx,
              ny: hitRamp.ny,
              nz: hitRamp.nz,
              wallId: null,
              tag: 'ramp'
            };
          }
        }

        // 3. Dynamic Trowel walls (exact OBB intersection)
        var walls = mapData.dynamicWalls || [];
        for (var k = 0; k < walls.length; k++) {
          var w = walls[k];
          if (!w || w.hp <= 0) continue;
          var hitWall = w.obb
            ? rayIntersectOBB(ox, oy, oz, dx, dy, dz, w.obb, bestDist)
            : (w.collider ? rayIntersectAABB(ox, oy, oz, dx, dy, dz, w.collider, bestDist) : null);
          if (hitWall && hitWall.dist < bestDist) {
            bestDist = hitWall.dist;
            bestHit = {
              dist: hitWall.dist,
              nx: hitWall.nx,
              ny: hitWall.ny,
              nz: hitWall.nz,
              wallId: w.id,
              tag: 'dynamic_wall'
            };
          }
        }
      }

      if (!bestHit) {
        return {
          hit: false,
          dist: limit,
          point: { x: ox + dx * limit, y: oy + dy * limit, z: oz + dz * limit },
          normal: { x: 0, y: 1, z: 0 },
          wallId: null,
          tag: null
        };
      }

      return {
        hit: true,
        dist: bestHit.dist,
        point: {
          x: ox + dx * bestHit.dist,
          y: oy + dy * bestHit.dist,
          z: oz + dz * bestHit.dist
        },
        normal: { x: bestHit.nx, y: bestHit.ny, z: bestHit.nz },
        wallId: bestHit.wallId,
        tag: bestHit.tag
      };
    },

    raycastPlayers: function (origin, dir, maxDist, players, ignoreTeamOrId, mapData) {
      var limit = typeof maxDist === 'number' && maxDist > 0 ? maxDist : 300;
      if (!origin || !dir || !players) {
        return { hit: false, player: null, hitbox: null, dist: limit, point: null, normal: null };
      }

      var len = Math.hypot(dir.x, dir.y, dir.z);
      if (len < 1e-8) {
        return { hit: false, player: null, hitbox: null, dist: limit, point: null, normal: null };
      }
      var dx = dir.x / len;
      var dy = dir.y / len;
      var dz = dir.z / len;
      var ox = origin.x;
      var oy = origin.y;
      var oz = origin.z;

      // World occlusion check first
      var worldHit = mapData ? Physics.raycastWorld(origin, dir, limit, mapData) : null;
      var effectiveMax = (worldHit && worldHit.hit) ? worldHit.dist : limit;

      var bestDist = effectiveMax;
      var bestResult = null;

      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || !p.pos || p.alive === false || p.hp <= 0) continue;
        if (shouldIgnorePlayer(p, ignoreTeamOrId)) continue;

        var hb = getPlayerHitboxes(p);
        var headHit = rayIntersectSphere(
          ox, oy, oz, dx, dy, dz,
          hb.head.x, hb.head.y, hb.head.z, hb.head.radius,
          bestDist
        );
        var bodyHit = rayIntersectAABB(ox, oy, oz, dx, dy, dz, hb.body, bestDist);

        var chosen = null;
        var chosenPart = null;

        if (headHit && (!bodyHit || headHit.dist <= bodyHit.dist + 0.12)) {
          chosen = headHit;
          chosenPart = 'head';
        } else if (bodyHit) {
          chosen = bodyHit;
          chosenPart = 'body';
        }

        if (chosen && chosen.dist <= bestDist) {
          bestDist = chosen.dist;
          bestResult = {
            hit: true,
            player: p,
            hitbox: chosenPart,
            dist: chosen.dist,
            point: {
              x: ox + dx * chosen.dist,
              y: oy + dy * chosen.dist,
              z: oz + dz * chosen.dist
            },
            normal: { x: chosen.nx, y: chosen.ny, z: chosen.nz }
          };
        }
      }

      if (!bestResult) {
        return {
          hit: false,
          player: null,
          hitbox: null,
          dist: effectiveMax,
          point: null,
          normal: null
        };
      }
      return bestResult;
    }
  };

  Rivals.Physics = Physics;
})(typeof window !== 'undefined' ? window : globalThis);
