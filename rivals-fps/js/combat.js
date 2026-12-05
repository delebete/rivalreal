(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var _scene = null;
  var _projectiles = [];
  var _firePools = [];
  var _smokeClouds = [];
  var _vfx = [];
  var _paintSplats = [];

  var _nextId = 1;
  var _prevInputByPlayer = Object.create(null);
  var _smokeTexture = null;

  var _trajectoryLine = null;
  var _trajectoryRing = null;

  var PAINT_COLORS = [0xec4899, 0x22d3ee, 0xa3e635, 0xfacc15, 0xa855f7, 0xf97316];

  var _feedback = {
    hitmarkers: [],
    damageNumbers: [],
    killfeed: [],
    damageIndicators: [],
    screenFlash: { timer: 0, duration: 0, intensity: 0, color: '#ffffff' },
    burnOverlay: 0,
    freezeOverlay: 0,
    blindIntensity: 0,
    deflectActive: false,
    medkitProgress: 0,
    bowCharge: 0,
    spinUp: 0,
    heat: 0,
    overheated: false,
    reloading: false,
    reloadProgress: 0,
    scoped: false,
    zoomLevel: 1
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getConfig() {
    return Rivals.Config || {
      GRAVITY: 30,
      PLAYER_RADIUS: 0.45,
      STAND_HEIGHT: 1.8,
      CROUCH_HEIGHT: 1.05,
      EYE_STAND: 1.62,
      EYE_CROUCH: 0.92
    };
  }

  function getWeaponDef(id) {
    if (!id) return null;
    if (Rivals.WeaponAPI && typeof Rivals.WeaponAPI.get === 'function') {
      return Rivals.WeaponAPI.get(id);
    }
    return (Rivals.WEAPONS && Rivals.WEAPONS[id]) || null;
  }

  function getAimDir(yaw, pitch) {
    if (Rivals.Utils && typeof Rivals.Utils.getAimDir === 'function') {
      return Rivals.Utils.getAimDir(yaw, pitch);
    }
    var cp = Math.cos(pitch);
    return {
      x: -Math.sin(yaw) * cp,
      y: Math.sin(pitch),
      z: -Math.cos(yaw) * cp
    };
  }

  function getForwardXZ(yaw) {
    return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
  }

  function getRightXZ(yaw) {
    return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  }

  function getEyePos(player) {
    var cfg = getConfig();
    var eyeH = typeof player.cameraHeight === 'number'
      ? player.cameraHeight
      : (player.crouching ? cfg.EYE_CROUCH : cfg.EYE_STAND);
    return {
      x: player.pos.x,
      y: player.pos.y + eyeH,
      z: player.pos.z
    };
  }

  function normalizeVec(v) {
    var len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (len < 1e-8) return { x: 0, y: 0, z: -1 };
    return { x: v.x / len, y: v.y / len, z: v.z / len };
  }

  function applySpread(dir, spreadRad) {
    if (!spreadRad || spreadRad <= 0) return normalizeVec(dir);
    // Construct orthonormal basis around dir
    var up = Math.abs(dir.y) < 0.92 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    var rx = dir.y * up.z - dir.z * up.y;
    var ry = dir.z * up.x - dir.x * up.z;
    var rz = dir.x * up.y - dir.y * up.x;
    var rLen = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
    rx /= rLen; ry /= rLen; rz /= rLen;

    var ux = ry * dir.z - rz * dir.y;
    var uy = rz * dir.x - rx * dir.z;
    var uz = rx * dir.y - ry * dir.x;

    var angle = Math.random() * Math.PI * 2;
    var mag = Math.sqrt(Math.random()) * spreadRad;
    var ox = Math.cos(angle) * mag;
    var oy = Math.sin(angle) * mag;

    return normalizeVec({
      x: dir.x + rx * ox + ux * oy,
      y: dir.y + ry * ox + uy * oy,
      z: dir.z + rz * ox + uz * oy
    });
  }

  function applyImpulse(player, vx, vy, vz) {
    if (!player) return;
    if (Rivals.Physics && typeof Rivals.Physics.applyImpulse === 'function') {
      Rivals.Physics.applyImpulse(player, vx, vy, vz);
      return;
    }
    player.vel.x += vx;
    player.vel.y += vy;
    player.vel.z += vz;
    if (vy > 0) player.onGround = false;
  }

  function raycastWorld(origin, dir, maxDist, mapData) {
    if (Rivals.Physics && typeof Rivals.Physics.raycastWorld === 'function') {
      return Rivals.Physics.raycastWorld(origin, dir, maxDist, mapData);
    }
    // Lightweight fallback floor check if Physics isn't loaded yet
    if (dir.y < -1e-4 && origin.y > 0) {
      var t = -origin.y / dir.y;
      if (t >= 0 && t <= maxDist) {
        return {
          hit: true,
          dist: t,
          point: { x: origin.x + dir.x * t, y: 0, z: origin.z + dir.z * t },
          normal: { x: 0, y: 1, z: 0 },
          wallId: null
        };
      }
    }
    return { hit: false, dist: maxDist, point: null, normal: null, wallId: null };
  }

  function raycastPlayers(origin, dir, maxDist, players, ignoreIdOrTeam, mapData) {
    if (Rivals.Physics && typeof Rivals.Physics.raycastPlayers === 'function') {
      return Rivals.Physics.raycastPlayers(origin, dir, maxDist, players, ignoreIdOrTeam, mapData);
    }
    return { hit: false, player: null, hitbox: 'body', dist: maxDist, point: null, normal: null };
  }

  function ensureAmmo(player, weaponId) {
    if (!player) return null;
    player.ammo = player.ammo || {};
    if (player.ammo[weaponId]) return player.ammo[weaponId];

    var def = getWeaponDef(weaponId);
    if (!def) return null;
    var isInf = Boolean(def.infiniteAmmo || def.noReload || def.heatBased);
    var magSize = typeof def.magSize === 'number' ? def.magSize : (isInf ? 100 : 12);
    var reserve = typeof def.reserveAmmo === 'number' ? def.reserveAmmo : (isInf ? 0 : magSize * 4);
    player.ammo[weaponId] = {
      mag: magSize,
      maxMag: magSize,
      reserve: reserve,
      maxReserve: reserve,
      infiniteAmmo: isInf,
      heat: 0,
      overheated: false,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: typeof def.reloadTime === 'number' ? def.reloadTime : 1.5
    };
    return player.ammo[weaponId];
  }

  function ensureUtilityState(player, def) {
    if (!player.utilityState) {
      var ch = (def && typeof def.charges === 'number') ? def.charges : 1;
      player.utilityState = {
        charges: ch,
        maxCharges: ch,
        cooldown: 0,
        cooking: false,
        cookTimer: 0,
        channeling: false,
        channelTimer: 0
      };
    }
    return player.utilityState;
  }

  function ensureWeaponState(player) {
    if (!player.weaponState) {
      player.weaponState = {
        fireCooldown: 0,
        burstRemaining: 0,
        burstTimer: 0,
        bowCharge: 0,
        chargingBow: false,
        spinUp: 0,
        spinning: false,
        deflectTimer: 0,
        dashCooldown: 0,
        slamCooldown: 0,
        wallCooldown: 0,
        inspectTimer: 0,
        attackAnimTimer: 0,
        scoped: false,
        zoomLevel: 1
      };
    }
    return player.weaponState;
  }

  function getSmokeTexture() {
    if (_smokeTexture || typeof document === 'undefined' || typeof THREE === 'undefined') {
      return _smokeTexture;
    }
    var canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    var ctx = canvas.getContext('2d');
    if (ctx) {
      var grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
      grad.addColorStop(0, 'rgba(226, 232, 240, 0.88)');
      grad.addColorStop(0.55, 'rgba(148, 163, 184, 0.58)');
      grad.addColorStop(1, 'rgba(100, 116, 139, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      _smokeTexture = new THREE.CanvasTexture(canvas);
    }
    return _smokeTexture;
  }

  function removeSceneObj(obj, scene) {
    if (!obj) return;
    if (obj.parent) obj.parent.remove(obj);
    else if (scene) scene.remove(obj);
  }

  function spawnTracerVfx(start, end, colorHex, thickness, ttl) {
    if (!_scene || typeof THREE === 'undefined') return;
    var dx = end.x - start.x;
    var dy = end.y - start.y;
    var dz = end.z - start.z;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.05) return;

    var r = thickness || 0.018;
    var geom = new THREE.CylinderGeometry(r, r, len, 6);
    geom.rotateX(Math.PI / 2);
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex || 0xfef08a,
      transparent: true,
      opacity: 0.85
    });
    var mesh = new THREE.Mesh(geom, mat);
    mesh.position.set((start.x + end.x) * 0.5, (start.y + end.y) * 0.5, (start.z + end.z) * 0.5);
    mesh.lookAt(end.x, end.y, end.z);
    _scene.add(mesh);

    _vfx.push({
      mesh: mesh,
      mat: mat,
      timer: 0,
      ttl: ttl || 0.08
    });
  }

  function spawnImpactSparks(pos, colorHex, count, scale) {
    if (!_scene || typeof THREE === 'undefined' || !pos) return;
    var group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);
    var mat = new THREE.MeshBasicMaterial({ color: colorHex || 0xfacc15, transparent: true, opacity: 0.9 });
    var n = count || 5;
    var s = scale || 0.06;
    var parts = [];
    for (var i = 0; i < n; i++) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat);
      m.userData.vel = {
        x: (Math.random() - 0.5) * 7,
        y: Math.random() * 5 + 1,
        z: (Math.random() - 0.5) * 7
      };
      group.add(m);
      parts.push(m);
    }
    _scene.add(group);

    _vfx.push({
      mesh: group,
      mat: mat,
      timer: 0,
      ttl: 0.28,
      onUpdate: function (dt, t) {
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          p.userData.vel.y -= 18 * dt;
          p.position.x += p.userData.vel.x * dt;
          p.position.y += p.userData.vel.y * dt;
          p.position.z += p.userData.vel.z * dt;
        }
        mat.opacity = clamp(1 - t, 0, 1);
      }
    });
  }

  function spawnPaintSplat(pos, normal, colorHex) {
    if (!_scene || typeof THREE === 'undefined' || !pos) return;
    var n = normal || { x: 0, y: 1, z: 0 };
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    var mesh = new THREE.Mesh(new THREE.CircleGeometry(0.32 + Math.random() * 0.22, 10), mat);
    mesh.position.set(pos.x + n.x * 0.025, pos.y + n.y * 0.025, pos.z + n.z * 0.025);
    mesh.lookAt(pos.x + n.x, pos.y + n.y, pos.z + n.z);
    _scene.add(mesh);

    _paintSplats.push({ mesh: mesh, mat: mat, timer: 0, ttl: 12 });
    if (_paintSplats.length > 48) {
      var oldest = _paintSplats.shift();
      removeSceneObj(oldest.mesh, _scene);
    }
  }

  function spawnExplosionVfx(pos, radius, colorA, colorB) {
    if (!_scene || typeof THREE === 'undefined' || !pos) return;
    var r = radius || 4.5;
    var sphereMat = new THREE.MeshBasicMaterial({
      color: colorA || 0xf97316,
      transparent: true,
      opacity: 0.78
    });
    var sphere = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), sphereMat);
    sphere.position.set(pos.x, pos.y, pos.z);
    _scene.add(sphere);

    var ringMat = new THREE.MeshBasicMaterial({
      color: colorB || 0xfef08a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    });
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.75, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.1, pos.z);
    _scene.add(ring);

    _vfx.push({
      mesh: sphere,
      mat: sphereMat,
      timer: 0,
      ttl: 0.36,
      onUpdate: function (dt, t) {
        var sc = lerp(0.5, r * 1.45, Math.sqrt(t));
        sphere.scale.setScalar(sc);
        sphereMat.opacity = clamp((1 - t) * 0.78, 0, 1);
      }
    });

    _vfx.push({
      mesh: ring,
      mat: ringMat,
      timer: 0,
      ttl: 0.42,
      onUpdate: function (dt, t) {
        var sc = lerp(0.4, r * 1.65, t);
        ring.scale.setScalar(sc);
        ringMat.opacity = clamp((1 - t) * 0.85, 0, 1);
      }
    });
  }

  function spawnShockwaveRing(pos, radius, colorHex) {
    if (!_scene || typeof THREE === 'undefined' || !pos) return;
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex || 0xe879f9,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.1, 8, 24), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.25, pos.z);
    _scene.add(ring);

    _vfx.push({
      mesh: ring,
      mat: mat,
      timer: 0,
      ttl: 0.45,
      onUpdate: function (dt, t) {
        var sc = lerp(0.5, radius * 2.1, t);
        ring.scale.set(sc, sc, 1);
        mat.opacity = clamp(1 - t, 0, 1);
      }
    });
  }

  function spawnSlashArcVfx(origin, aimDir, colorHex, range) {
    if (!_scene || typeof THREE === 'undefined') return;
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex || 0x38bdf8,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide
    });
    var arc = new THREE.Mesh(new THREE.RingGeometry(range * 0.45, range * 0.65, 14, 1, -0.9, 1.8), mat);
    arc.position.set(origin.x + aimDir.x * 0.6, origin.y + aimDir.y * 0.6 - 0.15, origin.z + aimDir.z * 0.6);
    arc.lookAt(origin.x + aimDir.x * 3, origin.y + aimDir.y * 3, origin.z + aimDir.z * 3);
    arc.rotateX(Math.PI / 2);
    arc.rotateZ(Math.random() * 0.8 - 0.4);
    _scene.add(arc);

    _vfx.push({
      mesh: arc,
      mat: mat,
      timer: 0,
      ttl: 0.18,
      onUpdate: function (dt, t) {
        arc.scale.setScalar(1 + t * 0.45);
        mat.opacity = clamp((1 - t) * 0.8, 0, 1);
      }
    });
  }

  function spawnFirePool(pos, radius, duration, dps, burnDuration, ownerId, team, noDirectDamage) {
    var r = radius || 3.5;
    var ttl = duration || 5.5;
    var group = null;
    var flames = [];

    if (_scene && typeof THREE !== 'undefined') {
      group = new THREE.Group();
      group.position.set(pos.x, pos.y + 0.04, pos.z);

      var disc = new THREE.Mesh(
        new THREE.CircleGeometry(r, 18),
        new THREE.MeshBasicMaterial({
          color: 0xea580c,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      disc.rotation.x = -Math.PI / 2;
      group.add(disc);

      var fMatA = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 });
      var fMatB = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9 });
      for (var i = 0; i < 12; i++) {
        var ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        var dist = Math.sqrt(Math.random()) * r * 0.82;
        var f = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 5), i % 2 === 0 ? fMatA : fMatB);
        f.position.set(Math.cos(ang) * dist, 0.32, Math.sin(ang) * dist);
        f.userData.phase = Math.random() * 6.28;
        group.add(f);
        flames.push(f);
      }
      _scene.add(group);
    }

    _firePools.push({
      id: 'fire_' + (_nextId++),
      type: 'fire',
      pos: { x: pos.x, y: pos.y, z: pos.z },
      radius: r,
      ttl: ttl,
      maxTtl: ttl,
      dps: dps || 16,
      burnDuration: burnDuration || 2.5,
      ownerId: ownerId || null,
      team: team || null,
      noDirectDamage: Boolean(noDirectDamage),
      tickAccum: 0,
      mesh: group,
      flames: flames
    });
  }

  function spawnSmokeCloud(pos, maxRadius, duration) {
    var rMax = maxRadius || 5.2;
    var ttl = duration || 9.0;
    var group = null;
    var puffs = [];

    if (_scene && typeof THREE !== 'undefined') {
      group = new THREE.Group();
      group.position.set(pos.x, pos.y + 1.2, pos.z);
      var tex = getSmokeTexture();

      for (var i = 0; i < 14; i++) {
        var ang = (i / 14) * Math.PI * 2;
        var rad = (i % 3 === 0 ? 0.25 : 0.62) * rMax;
        var py = (Math.random() - 0.2) * 2.2;
        var mat;
        var puff;
        if (tex) {
          mat = new THREE.SpriteMaterial({
            map: tex,
            color: i % 2 === 0 ? 0xcbd5e1 : 0x94a3b8,
            transparent: true,
            opacity: 0.82,
            depthWrite: false
          });
          puff = new THREE.Sprite(mat);
          puff.scale.set(rMax * 1.15, rMax * 1.15, 1);
        } else {
          mat = new THREE.MeshBasicMaterial({
            color: 0x94a3b8,
            transparent: true,
            opacity: 0.65,
            depthWrite: false
          });
          puff = new THREE.Mesh(new THREE.SphereGeometry(rMax * 0.45, 8, 6), mat);
        }
        puff.position.set(Math.cos(ang) * rad * 0.65, py, Math.sin(ang) * rad * 0.65);
        puff.userData.basePos = { x: puff.position.x, y: puff.position.y, z: puff.position.z };
        puff.userData.phase = i * 0.7;
        group.add(puff);
        puffs.push({ mesh: puff, mat: mat });
      }
      _scene.add(group);
    }

    _smokeClouds.push({
      id: 'smoke_' + (_nextId++),
      pos: { x: pos.x, y: pos.y + 1.2, z: pos.z },
      radius: 1.2,
      maxRadius: rMax,
      timer: 0,
      ttl: ttl,
      mesh: group,
      puffs: puffs
    });
  }

  function recordDamageFeedback(attacker, victim, weaponId, amount, hitbox, hitPos, isBackstab, isShatter, isKill, localPlayer) {
    var isLocalAttacker = attacker && localPlayer && attacker.id === localPlayer.id;
    var isLocalVictim = victim && localPlayer && victim.id === localPlayer.id;
    var isHeadshot = hitbox === 'head';

    if (isLocalAttacker && (!victim || victim.id !== attacker.id)) {
      _feedback.hitmarkers.push({
        isHeadshot: isHeadshot || isBackstab,
        isKill: Boolean(isKill),
        isBackstab: Boolean(isBackstab),
        isShatter: Boolean(isShatter),
        time: Date.now()
      });

      if (Rivals.Audio && typeof Rivals.Audio.playHitmarker === 'function') {
        Rivals.Audio.playHitmarker(isHeadshot || isBackstab);
      }

      if (hitPos) {
        _feedback.damageNumbers.push({
          amount: Math.round(amount),
          worldPos: { x: hitPos.x, y: hitPos.y + 0.35, z: hitPos.z },
          isHeadshot: isHeadshot,
          isCrit: Boolean(isHeadshot || isBackstab || isShatter),
          isHeal: false,
          time: Date.now()
        });
      }
    }

    if (isLocalVictim && attacker && attacker.id !== victim.id) {
      _feedback.damageIndicators.push({
        attackerPos: { x: attacker.pos.x, y: attacker.pos.y, z: attacker.pos.z },
        damage: amount,
        time: Date.now()
      });
    }
  }

  function applyDamage(attacker, victim, weaponId, amount, opts, players, callbacks, localPlayer) {
    if (!victim || !victim.alive) return { applied: false, damage: 0 };
    opts = opts || {};

    var dmg = Math.max(0, amount);
    var isSelf = attacker && victim.id === attacker.id;
    var shattered = false;

    // Cryo Shatter bonus if frozen and hit by non-freeze weapon
    if (victim.status && victim.status.frozenTimer > 0 && weaponId !== 'freeze_ray' && dmg > 0) {
      var freezeDef = getWeaponDef('freeze_ray');
      var mult = (freezeDef && freezeDef.shatterBonusMult) || 1.5;
      dmg = Math.round((dmg * mult + 20) * 10) / 10;
      victim.status.frozenTimer = 0;
      shattered = true;
      if (Rivals.Audio && typeof Rivals.Audio.playShatter === 'function') {
        Rivals.Audio.playShatter();
      }
      spawnImpactSparks(
        { x: victim.pos.x, y: victim.pos.y + 1.0, z: victim.pos.z },
        0x67e8f9,
        12,
        0.11
      );
    }

    // Interrupt Medkit channel when taking damage
    if (victim.utilityState && victim.utilityState.channeling && dmg > 0) {
      victim.utilityState.channeling = false;
      victim.utilityState.channelTimer = 0;
    }

    var isClient = Boolean(callbacks && callbacks.isClient);
    var hitPos = opts.hitPoint || opts.hitPos || { x: victim.pos.x, y: victim.pos.y + 1.1, z: victim.pos.z };

    // On remote client: emit HIT_CLAIM to Host only if localPlayer is the attacker
    if (isClient) {
      if (attacker && localPlayer && attacker.id === localPlayer.id && callbacks && typeof callbacks.onHitClaim === 'function') {
        callbacks.onHitClaim({
          attackerId: attacker.id,
          targetId: victim.id,
          victimId: victim.id,
          weaponId: weaponId,
          hitbox: opts.hitbox || 'body',
          isHeadshot: opts.hitbox === 'head',
          isBackstab: Boolean(opts.isBackstab),
          isProjectile: Boolean(opts.isProjectile),
          isSplash: Boolean(opts.isSplash),
          damage: dmg,
          hitPoint: hitPos,
          origin: opts.origin || getEyePos(attacker),
          burnTimer: opts.burnTimer || 0,
          burnDps: opts.burnDps || 0,
          freezeTimer: opts.freezeTimer || 0,
          blindTimer: opts.blindTimer || 0,
          blindIntensity: opts.blindIntensity || 0
        });
      }
      if (isSelf && opts.knockbackVec) {
        applyImpulse(victim, opts.knockbackVec.x, opts.knockbackVec.y, opts.knockbackVec.z);
      }
      recordDamageFeedback(attacker, victim, weaponId, dmg, opts.hitbox || 'body', hitPos, opts.isBackstab, shattered, false, localPlayer);
      return { applied: false, predicted: true, damage: dmg, shattered: shattered };
    }

    // Authoritative damage application (Solo / Host)
    victim.hp = Math.max(0, Math.round((victim.hp - dmg) * 10) / 10);
    victim.status = victim.status || {};
    if (dmg > 0) {
      victim.status.lastDamagedTime = Date.now() / 1000;
    }

    if (opts.burnTimer > 0) {
      victim.status.burnTimer = Math.max(victim.status.burnTimer || 0, opts.burnTimer);
      victim.status.burnDps = opts.burnDps || 14;
      victim.status.burnAttackerId = attacker ? attacker.id : null;
    }
    if (opts.freezeTimer > 0) {
      victim.status.frozenTimer = Math.max(victim.status.frozenTimer || 0, opts.freezeTimer);
      if (Rivals.Audio && typeof Rivals.Audio.playFreeze === 'function') {
        Rivals.Audio.playFreeze();
      }
    }
    if (opts.blindTimer > 0) {
      victim.status.blindTimer = Math.max(victim.status.blindTimer || 0, opts.blindTimer);
      victim.status.blindIntensity = Math.max(victim.status.blindIntensity || 0, opts.blindIntensity || 1);
    }

    if (opts.knockbackVec) {
      applyImpulse(victim, opts.knockbackVec.x, opts.knockbackVec.y, opts.knockbackVec.z);
    }

    if (attacker && !isSelf) {
      attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
      victim._assistAttackers = victim._assistAttackers || {};
      victim._assistAttackers[attacker.id] = Date.now();
    }

    var isKill = victim.hp <= 0;
    if (isKill) {
      victim.alive = false;
      victim.deaths = (victim.deaths || 0) + 1;

      var assistId = null;
      if (victim._assistAttackers) {
        var nowMs = Date.now();
        var ids = Object.keys(victim._assistAttackers);
        for (var ai = 0; ai < ids.length; ai++) {
          var aid = ids[ai];
          if (attacker && aid === attacker.id) continue;
          if (nowMs - victim._assistAttackers[aid] <= 8000) {
            assistId = aid;
            if (players) {
              for (var pi = 0; pi < players.length; pi++) {
                if (players[pi].id === aid) {
                  players[pi].assists = (players[pi].assists || 0) + 1;
                  break;
                }
              }
            }
            break;
          }
        }
      }

      if (attacker && !isSelf) {
        attacker.kills = (attacker.kills || 0) + 1;
        if (localPlayer && attacker.id === localPlayer.id && Rivals.Audio && typeof Rivals.Audio.playKill === 'function') {
          Rivals.Audio.playKill();
        }
      }

      var wDef = getWeaponDef(weaponId);
      var killEvt = {
        killerId: attacker ? attacker.id : null,
        killerName: attacker ? attacker.name : 'Hazard',
        killerTeam: attacker ? attacker.team : null,
        victimId: victim.id,
        victimName: victim.name,
        victimTeam: victim.team,
        weaponId: weaponId,
        weaponName: wDef ? wDef.name : weaponId,
        isHeadshot: opts.hitbox === 'head',
        isBackstab: Boolean(opts.isBackstab),
        shattered: shattered,
        assistId: assistId,
        time: Date.now()
      };
      _feedback.killfeed.push(killEvt);
      if (callbacks && typeof callbacks.onKill === 'function') {
        callbacks.onKill(killEvt);
      }
    }

    if (callbacks && typeof callbacks.onDamageApplied === 'function') {
      callbacks.onDamageApplied({
        attackerId: attacker ? attacker.id : null,
        targetId: victim.id,
        victimId: victim.id,
        weaponId: weaponId,
        damage: dmg,
        hitbox: opts.hitbox || 'body',
        isHeadshot: opts.hitbox === 'head',
        isBackstab: Boolean(opts.isBackstab),
        shattered: shattered,
        hpAfter: victim.hp,
        hpRemaining: victim.hp,
        hitPos: hitPos,
        hitPoint: hitPos,
        attackerPos: attacker ? attacker.pos : hitPos,
        origin: attacker ? getEyePos(attacker) : hitPos,
        isKill: isKill,
        isSelfDamage: isSelf,
        burnTimer: opts.burnTimer || 0,
        freezeTimer: opts.freezeTimer || 0,
        blindTimer: opts.blindTimer || 0,
        blindIntensity: opts.blindIntensity || 0
      });
    }

    recordDamageFeedback(attacker, victim, weaponId, dmg, opts.hitbox || 'body', hitPos, opts.isBackstab, shattered, isKill, localPlayer);
    return { applied: true, damage: dmg, isKill: isKill, shattered: shattered };
  }

  function testHitscanAgainstTripmines(origin, dir, maxDist, shooter, players, callbacks, localPlayer) {
    for (var i = _projectiles.length - 1; i >= 0; i--) {
      var p = _projectiles[i];
      if (!p || p.type !== 'tripmine' || !p.stuck) continue;
      if (shooter && p.team === shooter.team) continue;

      // Ray-sphere test radius 0.45
      var ocx = p.pos.x - origin.x;
      var ocy = p.pos.y - origin.y;
      var ocz = p.pos.z - origin.z;
      var proj = ocx * dir.x + ocy * dir.y + ocz * dir.z;
      if (proj < 0 || proj > maxDist) continue;
      var dSq = (ocx * ocx + ocy * ocy + ocz * ocz) - proj * proj;
      if (dSq <= 0.45 * 0.45) {
        detonateProjectile(p, p.pos, players, null, callbacks, localPlayer, shooter);
        _projectiles.splice(i, 1);
        return true;
      }
    }
    return false;
  }

  function fireSingleRay(shooter, weaponDef, origin, dir, maxDist, players, mapData, callbacks, localPlayer, options) {
    options = options || {};
    var reflectDepth = options.reflectDepth || 0;
    var colorHex = options.tracerColor || (weaponDef && weaponDef.color ? parseInt(String(weaponDef.color).replace('#', ''), 16) : 0xfef08a);

    var enemies = [];
    if (players) {
      for (var i = 0; i < players.length; i++) {
        var pl = players[i];
        if (!pl || !pl.alive) continue;
        if (shooter && (pl.id === shooter.id || pl.team === shooter.team)) continue;
        enemies.push(pl);
      }
    }

    // Check tripmines along path
    testHitscanAgainstTripmines(origin, dir, maxDist, shooter, players, callbacks, localPlayer);

    var worldHit = raycastWorld(origin, dir, maxDist, mapData);
    var effectiveMax = worldHit && worldHit.hit ? worldHit.dist : maxDist;

    // Support piercing (e.g. Energy Rifle)
    var pierce = Boolean(weaponDef && weaponDef.pierce);
    var remainingEnemies = enemies.slice();
    var endPoint = worldHit && worldHit.hit && worldHit.point
      ? worldHit.point
      : { x: origin.x + dir.x * maxDist, y: origin.y + dir.y * maxDist, z: origin.z + dir.z * maxDist };

    var hitRecords = [];
    var guard = 0;
    while (guard < (pierce ? 4 : 1) && remainingEnemies.length > 0) {
      guard++;
      var pHit = raycastPlayers(origin, dir, effectiveMax, remainingEnemies, shooter ? shooter.id : null, mapData);
      if (!pHit || !pHit.hit || !pHit.player) break;

      var victim = pHit.player;
      var hitPt = pHit.point || {
        x: origin.x + dir.x * pHit.dist,
        y: origin.y + dir.y * pHit.dist,
        z: origin.z + dir.z * pHit.dist
      };

      // Katana Deflect Check!
      var deflecting = victim.weaponState && victim.weaponState.deflectTimer > 0;
      var unreflectable = Boolean(weaponDef && (weaponDef.unreflectable || weaponDef.bypassDeflect || weaponDef.id === 'exogun'));
      if (deflecting && !unreflectable && reflectDepth < 2) {
        if (Rivals.Audio && typeof Rivals.Audio.playDeflect === 'function') {
          Rivals.Audio.playDeflect();
        }
        spawnTracerVfx(origin, hitPt, colorHex, weaponDef && weaponDef.beam ? 0.032 : 0.015, 0.11);
        spawnImpactSparks(hitPt, 0x22d3ee, 8, 0.08);
        var katanaDir = getAimDir(victim.yaw || 0, victim.pitch || 0);
        var katanaOrigin = getEyePos(victim);
        var reflectedHits = fireSingleRay(victim, weaponDef, katanaOrigin, katanaDir, maxDist, players, mapData, callbacks, localPlayer, {
          reflectDepth: reflectDepth + 1,
          tracerColor: 0x22d3ee
        });
        for (var rh = 0; rh < reflectedHits.length; rh++) {
          var rRec = reflectedHits[rh];
          applyDamage(victim, rRec.victim, weaponDef ? weaponDef.id : 'katana', rRec.damage, {
            hitbox: rRec.hitbox,
            hitPoint: rRec.hitPoint,
            origin: katanaOrigin,
            knockbackVec: rRec.knockbackVec
          }, players, callbacks, localPlayer);
        }
        return hitRecords;
      }

      if (!pierce) {
        endPoint = hitPt;
      }

      var baseDmg = (weaponDef && weaponDef.damage) || 20;
      // Falloff (e.g. Shotgun, Shorty)
      if (weaponDef && typeof weaponDef.falloffStart === 'number' && typeof weaponDef.falloffEnd === 'number') {
        var fStart = weaponDef.falloffStart;
        var fEnd = Math.max(fStart + 0.1, weaponDef.falloffEnd);
        if (pHit.dist > fStart) {
          var frac = clamp((pHit.dist - fStart) / (fEnd - fStart), 0, 1);
          var minMult = typeof weaponDef.minDamageMult === 'number' ? weaponDef.minDamageMult : 0.25;
          baseDmg *= lerp(1, minMult, frac);
        }
      }

      var headMult = (weaponDef && weaponDef.headshotMult) || 1.5;
      var finalDmg = pHit.hitbox === 'head' ? baseDmg * headMult : baseDmg;

      var knockVec = null;
      if (weaponDef && weaponDef.knockback) {
        knockVec = {
          x: dir.x * weaponDef.knockback,
          y: Math.max(2.5, dir.y * weaponDef.knockback + 3.2),
          z: dir.z * weaponDef.knockback
        };
      }

      hitRecords.push({
        victim: victim,
        hitbox: pHit.hitbox || 'body',
        damage: finalDmg,
        hitPoint: hitPt,
        knockbackVec: knockVec
      });

      spawnImpactSparks(hitPt, pHit.hitbox === 'head' ? 0xfacc15 : 0xef4444, 5, 0.06);

      if (!pierce) break;
      remainingEnemies = remainingEnemies.filter(function (e) { return e.id !== victim.id; });
    }

    // Visual beam / tracer
    if (!weaponDef || !weaponDef.silent) {
      var visualStart = options.tracerOrigin || origin;
      spawnTracerVfx(visualStart, endPoint, colorHex, weaponDef && weaponDef.beam ? 0.036 : 0.015, weaponDef && weaponDef.beam ? 0.16 : 0.08);
    }

    // World impact / dynamic wall damage / ricochet (Energy Rifle!)
    if (hitRecords.length === 0 || pierce) {
      if (worldHit && worldHit.hit && worldHit.point) {
        spawnImpactSparks(worldHit.point, colorHex, 4, 0.05);
        if (worldHit.wallId && Rivals.Maps && typeof Rivals.Maps.damageDynamicWall === 'function') {
          var wallDmg = (weaponDef && weaponDef.damage) || 20;
          Rivals.Maps.damageDynamicWall(mapData, _scene, worldHit.wallId, wallDmg);
        }

        // Wall Ricochet (Energy Rifle)
        var maxRic = (weaponDef && weaponDef.ricochets) || 0;
        if (reflectDepth < maxRic && worldHit.normal) {
          var n = worldHit.normal;
          var dot = dir.x * n.x + dir.y * n.y + dir.z * n.z;
          var reflDir = normalizeVec({
            x: dir.x - 2 * dot * n.x,
            y: dir.y - 2 * dot * n.y,
            z: dir.z - 2 * dot * n.z
          });
          var bounceOrigin = {
            x: worldHit.point.x + n.x * 0.04,
            y: worldHit.point.y + n.y * 0.04,
            z: worldHit.point.z + n.z * 0.04
          };
          var remainDist = Math.max(5, maxDist - worldHit.dist);
          var bouncedHits = fireSingleRay(shooter, weaponDef, bounceOrigin, reflDir, remainDist, players, mapData, callbacks, localPlayer, {
            reflectDepth: reflectDepth + 1,
            tracerColor: colorHex
          });
          for (var bh = 0; bh < bouncedHits.length; bh++) {
            hitRecords.push(bouncedHits[bh]);
          }
        }
      }
    }

    return hitRecords;
  }

  function fireHitscanWeapon(shooter, weaponDef, isAlt, players, mapData, callbacks, localPlayer) {
    var ws = ensureWeaponState(shooter);
    var eye = getEyePos(shooter);
    var baseDir = getAimDir(shooter.yaw || 0, shooter.pitch || 0);
    var isScopedOrAds = Boolean(ws.scoped || isAlt);
    var spread = isScopedOrAds
      ? (typeof weaponDef.adsSpread === 'number' ? weaponDef.adsSpread : 0.005)
      : (typeof weaponDef.spread === 'number' ? weaponDef.spread : 0.015);

    // Assault rifle tap accuracy bloom
    if (weaponDef.tapAccuracyBonus) {
      var bloom = ws._bloom || 0;
      spread = spread * (1 - weaponDef.tapAccuracyBonus * (1 - clamp(bloom / 0.03, 0, 1))) + bloom;
      ws._bloom = clamp(bloom + 0.007, 0, 0.032);
    }
    if (weaponDef.id === 'revolver' && isAlt) {
      spread = 0.048; // Fan-the-Hammer hip spray
    }

    var pellets = weaponDef.pellets || 1;
    var range = weaponDef.range || 120;
    var aggregatedByTarget = Object.create(null);
    var pelletDirs = [];

    for (var p = 0; p < pellets; p++) {
      var shotDir = applySpread(baseDir, spread);
      pelletDirs.push(shotDir);

      // Visual origin offset slightly down/right for crisp tracer look
      var right = getRightXZ(shooter.yaw || 0);
      var tracerOrigin = {
        x: eye.x + right.x * 0.14 + shotDir.x * 0.4,
        y: eye.y - 0.12 + shotDir.y * 0.4,
        z: eye.z + right.z * 0.14 + shotDir.z * 0.4
      };

      var hits = fireSingleRay(shooter, weaponDef, eye, shotDir, range, players, mapData, callbacks, localPlayer, {
        tracerOrigin: tracerOrigin
      });

      for (var h = 0; h < hits.length; h++) {
        var rec = hits[h];
        var vid = rec.victim.id;
        if (!aggregatedByTarget[vid]) {
          aggregatedByTarget[vid] = {
            victim: rec.victim,
            damage: 0,
            hitbox: rec.hitbox,
            hitPoint: rec.hitPoint,
            knockbackVec: rec.knockbackVec
          };
        }
        aggregatedByTarget[vid].damage += rec.damage;
        if (rec.hitbox === 'head') aggregatedByTarget[vid].hitbox = 'head';
      }
    }

    // Apply aggregated pellet/beam hits
    var targetIds = Object.keys(aggregatedByTarget);
    for (var ti = 0; ti < targetIds.length; ti++) {
      var agg = aggregatedByTarget[targetIds[ti]];
      applyDamage(shooter, agg.victim, weaponDef.id, agg.damage, {
        hitbox: agg.hitbox,
        hitPoint: agg.hitPoint,
        origin: eye,
        knockbackVec: agg.knockbackVec
      }, players, callbacks, localPlayer);
    }

    // Shorty self-knockback launch impulse
    if (weaponDef.selfKnockback) {
      applyImpulse(
        shooter,
        -baseDir.x * weaponDef.selfKnockback,
        Math.max(2.0, -baseDir.y * weaponDef.selfKnockback + 2.5),
        -baseDir.z * weaponDef.selfKnockback
      );
    }

    // Recoil kick on player pitch / camera
    if (weaponDef.recoil && shooter.isLocal) {
      shooter.pitch = clamp((shooter.pitch || 0) + weaponDef.recoil * (0.7 + Math.random() * 0.4), -1.48, 1.48);
    }

    if (Rivals.Audio && typeof Rivals.Audio.playGunshot === 'function') {
      Rivals.Audio.playGunshot(weaponDef.id, Boolean(localPlayer && shooter.id === localPlayer.id));
    }

    if (callbacks && typeof callbacks.onFireEvent === 'function') {
      callbacks.onFireEvent({
        shooterId: shooter.id,
        weaponId: weaponDef.id,
        slot: shooter.activeSlot,
        isAlt: Boolean(isAlt),
        origin: eye,
        dir: baseDir,
        pelletDirs: pelletDirs
      });
    }
  }

  function createProjectileMesh(proj) {
    if (!_scene || typeof THREE === 'undefined') return null;
    var mesh = null;
    var colorHex = proj.color || 0xfacc15;

    switch (proj.type) {
      case 'rocket': {
        var rg = new THREE.Group();
        var body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.06, 0.42, 8),
          new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.5 })
        );
        body.rotation.x = Math.PI / 2;
        rg.add(body);
        var tip = new THREE.Mesh(
          new THREE.ConeGeometry(0.08, 0.18, 8),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        tip.rotation.x = -Math.PI / 2;
        tip.position.z = -0.28;
        rg.add(tip);
        mesh = rg;
        break;
      }
      case 'arrow':
      case 'bolt': {
        var ag = new THREE.Group();
        var shaft = new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.014, 0.6, 6),
          new THREE.MeshBasicMaterial({ color: proj.type === 'bolt' ? 0xa78bfa : 0x34d399 })
        );
        shaft.rotation.x = Math.PI / 2;
        ag.add(shaft);
        mesh = ag;
        break;
      }
      case 'dagger': {
        var dg = new THREE.Mesh(
          new THREE.ConeGeometry(0.035, 0.34, 4),
          new THREE.MeshBasicMaterial({ color: 0x2dd4bf })
        );
        dg.rotation.x = -Math.PI / 2;
        mesh = dg;
        break;
      }
      case 'flame': {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.24, 6, 6),
          new THREE.MeshBasicMaterial({ color: Math.random() > 0.4 ? 0xf97316 : 0xfacc15, transparent: true, opacity: 0.78 })
        );
        break;
      }
      case 'paintball': {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 8, 8),
          new THREE.MeshBasicMaterial({ color: colorHex })
        );
        break;
      }
      case 'flare': {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xff5722 })
        );
        break;
      }
      case 'plasma': {
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.16, 1),
          new THREE.MeshBasicMaterial({ color: 0xe879f9 })
        );
        break;
      }
      case 'cryo': {
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.15, 0),
          new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
        );
        break;
      }
      case 'tripmine': {
        var tg = new THREE.Group();
        var tCore = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.22, 0),
          new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.85 })
        );
        tg.add(tCore);
        var tRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.28, 0.03, 6, 14),
          new THREE.MeshBasicMaterial({ color: 0x4a044e, transparent: true, opacity: 0.7 })
        );
        tg.add(tRing);
        mesh = tg;
        break;
      }
      case 'satchel': {
        var sg = new THREE.Group();
        var pack = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 0.14, 0.22),
          new THREE.MeshStandardMaterial({ color: 0x4d6b3c, roughness: 0.6 })
        );
        sg.add(pack);
        var led = new THREE.Mesh(
          new THREE.SphereGeometry(0.035, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        led.position.set(0.06, 0.08, 0);
        sg.add(led);
        mesh = sg;
        break;
      }
      case 'molotov': {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.07, 0.08, 0.24, 8),
          new THREE.MeshBasicMaterial({ color: 0xf97316 })
        );
        break;
      }
      default: {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(proj.radius || 0.12, 8, 8),
          new THREE.MeshBasicMaterial({ color: colorHex })
        );
        break;
      }
    }

    if (mesh) {
      mesh.position.set(proj.pos.x, proj.pos.y, proj.pos.z);
      _scene.add(mesh);
    }
    return mesh;
  }

  function spawnProjectileInternal(data, emitCallback, callbacks) {
    var proj = {
      id: data.id || ('proj_' + (_nextId++)),
      type: data.type || 'frag',
      weaponId: data.weaponId || 'grenade',
      ownerId: data.ownerId || null,
      team: data.team || 'blue',
      pos: { x: data.pos.x, y: data.pos.y, z: data.pos.z },
      vel: { x: data.vel.x, y: data.vel.y, z: data.vel.z },
      radius: data.radius || 0.14,
      gravity: typeof data.gravity === 'number' ? data.gravity : 24,
      bouncesLeft: typeof data.bouncesLeft === 'number' ? data.bouncesLeft : 0,
      fuseTimer: typeof data.fuseTimer === 'number' ? data.fuseTimer : -1,
      ttl: typeof data.ttl === 'number' ? data.ttl : 8.0,
      age: 0,
      armTime: typeof data.armTime === 'number' ? data.armTime : 0,
      proximityRadius: data.proximityRadius || 0,
      sticky: Boolean(data.sticky),
      stuck: false,
      impactDetonate: Boolean(data.impactDetonate),
      unreflectable: Boolean(data.unreflectable),
      damage: typeof data.damage === 'number' ? data.damage : 30,
      headshotMult: typeof data.headshotMult === 'number' ? data.headshotMult : 1.0,
      splashRadius: data.splashRadius || 0,
      splashImpulse: data.splashImpulse || 0,
      selfDamageMult: typeof data.selfDamageMult === 'number' ? data.selfDamageMult : 0.5,
      burnDps: data.burnDps || 0,
      burnDuration: data.burnDuration || 0,
      firePool: Boolean(data.firePool),
      firePoolRadius: data.firePoolRadius || 3.0,
      firePoolDuration: data.firePoolDuration || 5.0,
      smokeRadius: data.smokeRadius || 5.2,
      smokeDuration: data.smokeDuration || 9.0,
      blindRadius: data.blindRadius || 16,
      blindDuration: data.blindDuration || 2.8,
      freezeDuration: data.freezeDuration || 0,
      paintSplat: Boolean(data.paintSplat),
      color: data.color || 0xfacc15,
      isRemote: Boolean(data.isRemote),
      noDirectDamage: Boolean(data.noDirectDamage),
      hitTargets: {},
      mesh: null
    };

    proj.mesh = createProjectileMesh(proj);
    _projectiles.push(proj);

    if (emitCallback && callbacks && typeof callbacks.onProjectileSpawn === 'function') {
      callbacks.onProjectileSpawn({
        id: proj.id,
        type: proj.type,
        weaponId: proj.weaponId,
        ownerId: proj.ownerId,
        team: proj.team,
        pos: { x: proj.pos.x, y: proj.pos.y, z: proj.pos.z },
        vel: { x: proj.vel.x, y: proj.vel.y, z: proj.vel.z },
        radius: proj.radius,
        gravity: proj.gravity,
        bouncesLeft: proj.bouncesLeft,
        fuseTimer: proj.fuseTimer,
        ttl: proj.ttl,
        armTime: proj.armTime,
        proximityRadius: proj.proximityRadius,
        sticky: proj.sticky,
        impactDetonate: proj.impactDetonate,
        unreflectable: proj.unreflectable,
        damage: proj.damage,
        headshotMult: proj.headshotMult,
        splashRadius: proj.splashRadius,
        splashImpulse: proj.splashImpulse,
        selfDamageMult: proj.selfDamageMult,
        burnDps: proj.burnDps,
        burnDuration: proj.burnDuration,
        firePool: proj.firePool,
        firePoolRadius: proj.firePoolRadius,
        firePoolDuration: proj.firePoolDuration,
        smokeRadius: proj.smokeRadius,
        smokeDuration: proj.smokeDuration,
        blindRadius: proj.blindRadius,
        blindDuration: proj.blindDuration,
        freezeDuration: proj.freezeDuration,
        paintSplat: proj.paintSplat,
        color: proj.color
      });
    }

    return proj;
  }

  function spawnRemoteProjectile(data, scene) {
    if (!data || !data.pos || !data.vel) return null;
    if (scene && !_scene) _scene = scene;
    // Avoid duplicating our own locally spawned projectile
    for (var i = 0; i < _projectiles.length; i++) {
      if (_projectiles[i].id === data.id) return _projectiles[i];
    }
    var clone = Object.assign({}, data, { isRemote: true, noDirectDamage: true });
    return spawnProjectileInternal(clone, false, null);
  }

  function handleRemoteDetonate(data, scene) {
    if (!data) return;
    if (scene && !_scene) _scene = scene;
    for (var i = _projectiles.length - 1; i >= 0; i--) {
      var p = _projectiles[i];
      if (!p) continue;
      var matchesOwner = data.ownerId && p.ownerId === data.ownerId && p.type === 'satchel';
      var matchesId = data.projectileId && p.id === data.projectileId;
      if (matchesOwner || matchesId) {
        spawnExplosionVfx(p.pos, p.splashRadius || 5.2, 0xf97316, 0xfef08a);
        if (Rivals.Audio && typeof Rivals.Audio.playExplosion === 'function') {
          Rivals.Audio.playExplosion();
        }
        removeSceneObj(p.mesh, _scene);
        _projectiles.splice(i, 1);
      }
    }
  }

  function detonateProjectile(proj, detPos, players, mapData, callbacks, localPlayer, overrideAttacker) {
    var pos = detPos || proj.pos;
    var attacker = overrideAttacker || null;
    if (!attacker && players) {
      for (var i = 0; i < players.length; i++) {
        if (players[i].id === proj.ownerId) {
          attacker = players[i];
          break;
        }
      }
    }

    if (proj.type === 'smoke') {
      spawnSmokeCloud(pos, proj.smokeRadius, proj.smokeDuration);
      if (Rivals.Audio && typeof Rivals.Audio.playAirblast === 'function') {
        Rivals.Audio.playAirblast();
      }
      return;
    }

    if (proj.type === 'molotov') {
      spawnFirePool(pos, proj.firePoolRadius, proj.firePoolDuration, proj.burnDps, proj.burnDuration, proj.ownerId, proj.team, proj.noDirectDamage);
      spawnExplosionVfx(pos, 2.2, 0xf97316, 0xfef08a);
      if (Rivals.Audio && typeof Rivals.Audio.playExplosion === 'function') {
        Rivals.Audio.playExplosion();
      }
      return;
    }

    if (proj.type === 'flash') {
      spawnExplosionVfx(pos, 3.0, 0xffffff, 0xfef08a);
      if (Rivals.Audio && typeof Rivals.Audio.playFlashbang === 'function') {
        Rivals.Audio.playFlashbang();
      }
      if (players && !proj.noDirectDamage) {
        var blindR = proj.blindRadius || 16;
        for (var fi = 0; fi < players.length; fi++) {
          var target = players[fi];
          if (!target || !target.alive) continue;
          var eye = getEyePos(target);
          var dx = pos.x - eye.x;
          var dy = pos.y - eye.y;
          var dz = pos.z - eye.z;
          var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > blindR) continue;

          var toFlash = normalizeVec({ x: dx, y: dy, z: dz });
          var wCheck = raycastWorld(eye, toFlash, Math.max(0.1, dist - 0.3), mapData);
          if (wCheck && wCheck.hit) continue;

          var lookDir = getAimDir(target.yaw || 0, target.pitch || 0);
          var facingDot = clamp(lookDir.x * toFlash.x + lookDir.y * toFlash.y + lookDir.z * toFlash.z, -1, 1);
          var angleFactor = facingDot > 0 ? (0.3 + 0.7 * facingDot) : 0.18;
          var distFactor = clamp(1 - dist / blindR, 0.15, 1);
          var intensity = clamp(angleFactor * distFactor, 0.1, 1);
          var duration = (proj.blindDuration || 2.8) * intensity;

          if (localPlayer && target.id === localPlayer.id) {
            _feedback.screenFlash = {
              timer: duration,
              duration: duration,
              intensity: intensity,
              color: '#ffffff'
            };
          }

          applyDamage(attacker, target, proj.weaponId, 2, {
            hitbox: 'body',
            hitPoint: pos,
            isSplash: true,
            isProjectile: true,
            blindTimer: duration,
            blindIntensity: intensity
          }, players, callbacks, localPlayer);
        }
      }
      return;
    }

    // Explosive / Shockwave detonation (RPG, GL, Exogun, Grenade, Satchel, Tripmine)
    var radius = proj.splashRadius || 4.5;
    if (proj.type === 'tripmine') {
      spawnShockwaveRing(pos, radius, 0xe879f9);
      spawnExplosionVfx(pos, radius, 0xd946ef, 0xf0abfc);
    } else if (proj.type === 'plasma') {
      spawnExplosionVfx(pos, radius, 0xc084fc, 0xe879f9);
    } else {
      spawnExplosionVfx(pos, radius, 0xf97316, 0xfef08a);
    }

    if (Rivals.Audio && typeof Rivals.Audio.playExplosion === 'function') {
      Rivals.Audio.playExplosion();
    }

    // Damage dynamic Trowel walls in splash radius
    if (!proj.noDirectDamage && mapData && mapData.dynamicWalls && Rivals.Maps && typeof Rivals.Maps.damageDynamicWall === 'function') {
      for (var wi = mapData.dynamicWalls.length - 1; wi >= 0; wi--) {
        var wall = mapData.dynamicWalls[wi];
        if (!wall || !wall.collider) continue;
        var wcx = (wall.collider.minX + wall.collider.maxX) * 0.5;
        var wcy = (wall.collider.minY + wall.collider.maxY) * 0.5;
        var wcz = (wall.collider.minZ + wall.collider.maxZ) * 0.5;
        var wd = Math.hypot(wcx - pos.x, wcy - pos.y, wcz - pos.z);
        if (wd <= radius + 1.8) {
          Rivals.Maps.damageDynamicWall(mapData, _scene, wall.id, proj.damage * 0.85);
        }
      }
    }

    if (!players || proj.noDirectDamage) return;
    for (var pi = 0; pi < players.length; pi++) {
      var victim = players[pi];
      if (!victim || !victim.alive) continue;
      var isSelf = attacker && victim.id === attacker.id;
      if (!isSelf && attacker && victim.team === attacker.team) continue;

      var targetCenter = { x: victim.pos.x, y: victim.pos.y + 0.9, z: victim.pos.z };
      var dxp = targetCenter.x - pos.x;
      var dyp = targetCenter.y - pos.y;
      var dzp = targetCenter.z - pos.z;
      var d = Math.sqrt(dxp * dxp + dyp * dyp + dzp * dzp);
      if (d > radius) continue;

      var falloff = clamp(1 - (d / radius) * 0.72, 0.28, 1);
      var dmg = proj.damage * falloff;
      if (isSelf) {
        dmg *= proj.selfDamageMult;
      }

      var pushDir = d > 0.05
        ? { x: dxp / d, y: clamp(dyp / d + 0.45, 0.25, 1.0), z: dzp / d }
        : { x: 0, y: 1, z: 0 };
      var impMag = (proj.splashImpulse || 12) * falloff * (isSelf ? 1.15 : 1.0);
      var knockVec = {
        x: pushDir.x * impMag,
        y: Math.max(4.5, pushDir.y * impMag),
        z: pushDir.z * impMag
      };

      applyDamage(attacker, victim, proj.weaponId, dmg, {
        hitbox: 'body',
        hitPoint: pos,
        origin: pos,
        isSplash: true,
        isProjectile: true,
        knockbackVec: knockVec
      }, players, callbacks, localPlayer);
    }
  }

  function fireProjectileWeapon(shooter, weaponDef, isAlt, players, mapData, callbacks, localPlayer) {
    var ws = ensureWeaponState(shooter);
    var eye = getEyePos(shooter);
    var baseDir = getAimDir(shooter.yaw || 0, shooter.pitch || 0);
    var right = getRightXZ(shooter.yaw || 0);
    var cfg = getConfig();
    var gravityBase = cfg.GRAVITY || 30;

    var id = weaponDef.id;

    // Daggers RMB 3-dagger fan burst
    if (id === 'daggers' && isAlt) {
      var angles = [-0.07, 0, 0.07];
      for (var i = 0; i < angles.length; i++) {
        var yawOff = (shooter.yaw || 0) + angles[i];
        var fanDir = getAimDir(yawOff, shooter.pitch || 0);
        var speed = weaponDef.projSpeed || 74;
        spawnProjectileInternal({
          type: 'dagger',
          weaponId: 'daggers',
          ownerId: shooter.id,
          team: shooter.team,
          pos: { x: eye.x + fanDir.x * 0.5, y: eye.y - 0.08 + fanDir.y * 0.5, z: eye.z + fanDir.z * 0.5 },
          vel: { x: fanDir.x * speed, y: fanDir.y * speed, z: fanDir.z * speed },
          gravity: gravityBase * (weaponDef.gravityMult || 0.09),
          damage: weaponDef.damage || 25,
          headshotMult: weaponDef.headshotMult || 1.75,
          ttl: 3.0,
          color: 0x2dd4bf
        }, true, callbacks);
      }
      if (Rivals.Audio) Rivals.Audio.playGunshot('daggers', Boolean(localPlayer && shooter.id === localPlayer.id));
      return;
    }

    // Bow charged shot
    if (id === 'bow') {
      var charge = clamp(ws.bowCharge || 0, 0, 1);
      var bSpeed = lerp(weaponDef.projSpeedMin || 34, weaponDef.projSpeedMax || 90, charge);
      var bDmg = lerp(weaponDef.minDamage || 34, weaponDef.damage || 96, charge);
      var bGrav = gravityBase * lerp(0.85, 0.25, charge);
      spawnProjectileInternal({
        type: 'arrow',
        weaponId: 'bow',
        ownerId: shooter.id,
        team: shooter.team,
        pos: { x: eye.x + baseDir.x * 0.5, y: eye.y - 0.05 + baseDir.y * 0.5, z: eye.z + baseDir.z * 0.5 },
        vel: { x: baseDir.x * bSpeed, y: baseDir.y * bSpeed, z: baseDir.z * bSpeed },
        gravity: bGrav,
        damage: bDmg,
        headshotMult: weaponDef.headshotMult || 1.85,
        ttl: 4.5,
        color: 0x34d399
      }, true, callbacks);
      if (Rivals.Audio) Rivals.Audio.playGunshot('bow', Boolean(localPlayer && shooter.id === localPlayer.id));
      return;
    }

    // Flamethrower stream particle
    if (id === 'flamethrower') {
      var fDir = applySpread(baseDir, weaponDef.spread || 0.085);
      var fSpeed = 19;
      spawnProjectileInternal({
        type: 'flame',
        weaponId: 'flamethrower',
        ownerId: shooter.id,
        team: shooter.team,
        pos: { x: eye.x + right.x * 0.16 + fDir.x * 0.7, y: eye.y - 0.14 + fDir.y * 0.7, z: eye.z + right.z * 0.16 + fDir.z * 0.7 },
        vel: { x: fDir.x * fSpeed, y: fDir.y * fSpeed, z: fDir.z * fSpeed },
        radius: 0.36,
        gravity: -1.8, // slight heat rise
        damage: weaponDef.damage || 8,
        burnDps: weaponDef.burnDps || 14,
        burnDuration: weaponDef.burnDuration || 3.0,
        ttl: 0.52,
        color: 0xf97316
      }, true, callbacks);
      if (Rivals.Audio) Rivals.Audio.playGunshot('flamethrower', Boolean(localPlayer && shooter.id === localPlayer.id));
      return;
    }

    // Standard projectile weapons (Crossbow, RPG, GL, Paintball, Daggers LMB, Flare Gun, Slingshot, Exogun, Freeze Ray)
    var projDir = applySpread(baseDir, weaponDef.spread || 0.005);
    var pSpeed = weaponDef.projSpeed || weaponDef.throwSpeed || 45;
    var typeMap = {
      crossbow: 'bolt',
      rpg: 'rocket',
      grenade_launcher: 'gl_grenade',
      paintball_gun: 'paintball',
      daggers: 'dagger',
      flare_gun: 'flare',
      slingshot: 'slingshot',
      exogun: 'plasma',
      freeze_ray: 'cryo'
    };

    var pType = typeMap[id] || 'bolt';
    var sideShift = (id === 'daggers') ? ((ws._daggerSide = !ws._daggerSide) ? 0.14 : -0.14) : 0.12;
    var pColor = id === 'paintball_gun'
      ? PAINT_COLORS[Math.floor(Math.random() * PAINT_COLORS.length)]
      : (weaponDef.color ? parseInt(String(weaponDef.color).replace('#', ''), 16) : 0xfacc15);

    spawnProjectileInternal({
      type: pType,
      weaponId: id,
      ownerId: shooter.id,
      team: shooter.team,
      pos: { x: eye.x + right.x * sideShift + projDir.x * 0.55, y: eye.y - 0.08 + projDir.y * 0.55, z: eye.z + right.z * sideShift + projDir.z * 0.55 },
      vel: { x: projDir.x * pSpeed, y: projDir.y * pSpeed, z: projDir.z * pSpeed },
      radius: pType === 'rocket' ? 0.18 : pType === 'plasma' ? 0.18 : 0.12,
      gravity: gravityBase * (typeof weaponDef.gravityMult === 'number' ? weaponDef.gravityMult : 0.25),
      bouncesLeft: weaponDef.bounces || 0,
      fuseTimer: typeof weaponDef.fuseTime === 'number' ? weaponDef.fuseTime : -1,
      ttl: pType === 'gl_grenade' ? 2.2 : 6.0,
      unreflectable: Boolean(weaponDef.unreflectable),
      damage: weaponDef.damage || 30,
      headshotMult: weaponDef.headshotMult || 1.4,
      splashRadius: weaponDef.splashRadius || 0,
      splashImpulse: weaponDef.splashImpulse || 0,
      selfDamageMult: typeof weaponDef.selfDamageMult === 'number' ? weaponDef.selfDamageMult : 0.45,
      burnDps: weaponDef.burnDps || 0,
      burnDuration: weaponDef.burnDuration || 0,
      firePool: Boolean(weaponDef.firePool),
      firePoolRadius: weaponDef.firePoolRadius || 2.5,
      firePoolDuration: weaponDef.firePoolDuration || 4.5,
      freezeDuration: weaponDef.freezeDuration || 0,
      paintSplat: Boolean(weaponDef.paintSplat),
      color: pColor
    }, true, callbacks);

    if (Rivals.Audio) {
      Rivals.Audio.playGunshot(id, Boolean(localPlayer && shooter.id === localPlayer.id));
    }
    if (callbacks && typeof callbacks.onFireEvent === 'function') {
      callbacks.onFireEvent({
        shooterId: shooter.id,
        weaponId: id,
        slot: shooter.activeSlot,
        isAlt: Boolean(isAlt),
        origin: eye,
        dir: projDir
      });
    }
  }

  function executeAirblast(player, weaponDef, players, callbacks) {
    var eye = getEyePos(player);
    var aim = getAimDir(player.yaw || 0, player.pitch || 0);
    var range = 9.0;
    var force = weaponDef.airblastForce || 18;

    if (Rivals.Audio && typeof Rivals.Audio.playAirblast === 'function') {
      Rivals.Audio.playAirblast();
    }
    spawnSlashArcVfx(eye, aim, 0x7dd3fc, 2.5);

    // Push enemies in cone
    if (players) {
      for (var i = 0; i < players.length; i++) {
        var target = players[i];
        if (!target || !target.alive || target.id === player.id || target.team === player.team) continue;
        var tCenter = { x: target.pos.x, y: target.pos.y + 1.0, z: target.pos.z };
        var dx = tCenter.x - eye.x;
        var dy = tCenter.y - eye.y;
        var dz = tCenter.z - eye.z;
        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > range || dist < 0.05) continue;
        var dirTo = { x: dx / dist, y: dy / dist, z: dz / dist };
        var dot = dirTo.x * aim.x + dirTo.y * aim.y + dirTo.z * aim.z;
        if (dot > 0.5) {
          applyImpulse(target, aim.x * force, Math.max(5.5, aim.y * force + 4.5), aim.z * force);
        }
      }
    }

    // Reflect incoming projectiles in cone (except unreflectable / sticky stuck)
    for (var pi = 0; pi < _projectiles.length; pi++) {
      var proj = _projectiles[pi];
      if (!proj || proj.unreflectable || proj.stuck) continue;
      if (proj.team === player.team && proj.ownerId === player.id) continue;
      var pdx = proj.pos.x - eye.x;
      var pdy = proj.pos.y - eye.y;
      var pdz = proj.pos.z - eye.z;
      var pDist = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
      if (pDist > range + 0.8) continue;
      var pDot = pDist > 0.05 ? (pdx * aim.x + pdy * aim.y + pdz * aim.z) / pDist : 1;
      if (pDot > 0.42) {
        var spd = Math.max(24, Math.hypot(proj.vel.x, proj.vel.y, proj.vel.z) * 1.25);
        proj.ownerId = player.id;
        proj.team = player.team;
        proj.vel.x = aim.x * spd;
        proj.vel.y = aim.y * spd;
        proj.vel.z = aim.z * spd;
        proj.damage = Math.round(proj.damage * 1.25);
        if (proj.fuseTimer > 0 && proj.fuseTimer < 0.8) proj.fuseTimer += 0.6;
        spawnImpactSparks(proj.pos, 0x38bdf8, 6, 0.07);
      }
    }

    if (callbacks && typeof callbacks.onFireEvent === 'function') {
      callbacks.onFireEvent({ shooterId: player.id, weaponId: 'flamethrower', isAlt: true, origin: eye, dir: aim });
    }
  }

  function executeMeleeStrike(player, weaponDef, isAlt, players, mapData, callbacks, localPlayer) {
    var ws = ensureWeaponState(player);
    var eye = getEyePos(player);
    var aim = getAimDir(player.yaw || 0, player.pitch || 0);
    var range = (weaponDef.range || 2.8) + (isAlt && weaponDef.id === 'knife' ? 0.35 : 0);

    ws.attackAnimTimer = 0.25;
    if (Rivals.Audio && typeof Rivals.Audio.playGunshot === 'function') {
      Rivals.Audio.playGunshot(weaponDef.id, Boolean(localPlayer && player.id === localPlayer.id));
    }
    spawnSlashArcVfx(eye, aim, weaponDef.color ? parseInt(String(weaponDef.color).replace('#', ''), 16) : 0xe2e8f0, range * 0.75);

    // Damage dynamic brick wall if swung in range
    var wHit = raycastWorld(eye, aim, range, mapData);
    if (wHit && wHit.hit && wHit.wallId && Rivals.Maps && typeof Rivals.Maps.damageDynamicWall === 'function') {
      var wallDmg = (weaponDef.damage || 42) * (weaponDef.id === 'trowel' ? 2.0 : 1.0);
      Rivals.Maps.damageDynamicWall(mapData, _scene, wHit.wallId, wallDmg);
      spawnImpactSparks(wHit.point, 0xf97316, 6, 0.07);
    }

    if (!players) return;
    var hitConeDot = weaponDef.wideArc ? 0.2 : 0.42;
    var bestVictim = null;
    var bestDist = Infinity;

    for (var i = 0; i < players.length; i++) {
      var enemy = players[i];
      if (!enemy || !enemy.alive || enemy.id === player.id || enemy.team === player.team) continue;
      var eCenter = { x: enemy.pos.x, y: enemy.pos.y + 1.0, z: enemy.pos.z };
      var dx = eCenter.x - eye.x;
      var dy = eCenter.y - eye.y;
      var dz = eCenter.z - eye.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > range + 0.35) continue;

      var dirTo = dist > 0.05 ? { x: dx / dist, y: dy / dist, z: dz / dist } : aim;
      var dot = dirTo.x * aim.x + dirTo.y * aim.y + dirTo.z * aim.z;
      if (dot < hitConeDot && dist > 1.2) continue;

      if (wHit && wHit.hit && wHit.dist < dist - 0.35) continue;

      if (dist < bestDist) {
        bestDist = dist;
        bestVictim = enemy;
      }
    }

    if (bestVictim) {
      var dmg = (isAlt && weaponDef.heavyDamage) ? weaponDef.heavyDamage : (weaponDef.damage || 40);
      var isBackstab = false;

      // Knife 3.0x Backstab check when attacking from behind enemy back arc
      if (weaponDef.id === 'knife' && weaponDef.backstabMult) {
        var victimFwd = getForwardXZ(bestVictim.yaw || 0);
        var toVictimXZ = normalizeVec({ x: bestVictim.pos.x - player.pos.x, y: 0, z: bestVictim.pos.z - player.pos.z });
        var backDot = toVictimXZ.x * victimFwd.x + toVictimXZ.z * victimFwd.z;
        if (backDot > 0.35) {
          dmg = Math.max(150, dmg * weaponDef.backstabMult);
          isBackstab = true;
        }
      }

      var knockVec = null;
      if (isAlt && weaponDef.heavyKnockback) {
        knockVec = {
          x: aim.x * weaponDef.heavyKnockback,
          y: 6.5,
          z: aim.z * weaponDef.heavyKnockback
        };
      }

      var hitPos = { x: bestVictim.pos.x, y: bestVictim.pos.y + 1.1, z: bestVictim.pos.z };
      spawnImpactSparks(hitPos, isBackstab ? 0xfacc15 : 0xef4444, isBackstab ? 12 : 6, 0.07);

      applyDamage(player, bestVictim, weaponDef.id, dmg, {
        hitbox: isBackstab ? 'head' : 'body',
        hitPoint: hitPos,
        origin: eye,
        isBackstab: isBackstab,
        knockbackVec: knockVec
      }, players, callbacks, localPlayer);
    }

    if (callbacks && typeof callbacks.onFireEvent === 'function') {
      callbacks.onFireEvent({ shooterId: player.id, weaponId: weaponDef.id, isAlt: Boolean(isAlt), origin: eye, dir: aim });
    }
  }

  function handleMeleeAlt(player, weaponDef, input, mapData, players, callbacks, localPlayer) {
    var ws = ensureWeaponState(player);
    var id = weaponDef.id;
    var fwdXZ = getForwardXZ(player.yaw || 0);
    var rightXZ = getRightXZ(player.yaw || 0);

    if (id === 'fists') {
      if (ws.fireCooldown > 0) return;
      ws.fireCooldown = weaponDef.altFireInterval || 0.72;
      executeMeleeStrike(player, weaponDef, true, players, mapData, callbacks, localPlayer);
      return;
    }

    if (id === 'knife') {
      if (ws.fireCooldown > 0) return;
      ws.fireCooldown = weaponDef.altFireInterval || 0.85;
      var lunge = weaponDef.lungeForce || 10;
      applyImpulse(player, fwdXZ.x * lunge, 2.2, fwdXZ.z * lunge);
      executeMeleeStrike(player, weaponDef, true, players, mapData, callbacks, localPlayer);
      return;
    }

    if (id === 'katana') {
      if (ws.deflectTimer > 0 || (ws._deflectCooldown || 0) > 0) return;
      ws.deflectTimer = weaponDef.deflectDuration || 0.65;
      ws._deflectCooldown = (weaponDef.deflectCooldown || 1.4) + ws.deflectTimer;
      if (Rivals.Audio && typeof Rivals.Audio.playDeflect === 'function') {
        Rivals.Audio.playDeflect();
      }
      return;
    }

    if (id === 'scythe') {
      if (ws.dashCooldown > 0) return;
      ws.dashCooldown = weaponDef.dashCooldown || 2.2;
      var mx = input ? (input.moveX || 0) : 0;
      var mz = input ? (input.moveZ || 0) : 0;
      var dashDir = (Math.abs(mx) > 0.05 || Math.abs(mz) > 0.05)
        ? normalizeVec({ x: fwdXZ.x * mz + rightXZ.x * mx, y: 0, z: fwdXZ.z * mz + rightXZ.z * mx })
        : fwdXZ;
      var dForce = weaponDef.dashForce || 22;
      applyImpulse(player, dashDir.x * dForce, 4.2, dashDir.z * dForce);
      ws.attackAnimTimer = 0.28;
      if (Rivals.Audio && typeof Rivals.Audio.playDash === 'function') Rivals.Audio.playDash();
      return;
    }

    if (id === 'chainsaw') {
      if (ws.dashCooldown > 0) return;
      ws.dashCooldown = weaponDef.revDashCooldown || 2.5;
      var rForce = weaponDef.revDashForce || 20;
      applyImpulse(player, fwdXZ.x * rForce, 2.5, fwdXZ.z * rForce);
      player._revDashTimer = 0.45;
      player._revDashHit = {};
      ws.attackAnimTimer = 0.4;
      if (Rivals.Audio && typeof Rivals.Audio.playDash === 'function') Rivals.Audio.playDash();
      return;
    }

    if (id === 'battle_axe') {
      if (ws.slamCooldown > 0) return;
      ws.slamCooldown = weaponDef.slamCooldown || 3.2;
      var sForce = weaponDef.slamForce || 15;
      applyImpulse(player, fwdXZ.x * (sForce * 0.85), 11.2, fwdXZ.z * (sForce * 0.85));
      player._pendingSlam = { timer: 0, weaponDef: weaponDef };
      ws.attackAnimTimer = 0.45;
      if (Rivals.Audio && typeof Rivals.Audio.playJump === 'function') Rivals.Audio.playJump(true);
      return;
    }

    if (id === 'trowel') {
      if (ws.wallCooldown > 0 || !mapData) return;
      var eye = getEyePos(player);
      var aim = getAimDir(player.yaw || 0, player.pitch || 0);
      var targetX = player.pos.x + fwdXZ.x * 2.6;
      var targetZ = player.pos.z + fwdXZ.z * 2.6;
      // Raycast down from eye height at targetX, targetZ to snap wall cleanly onto floor/platform
      var downHit = raycastWorld({ x: targetX, y: player.pos.y + 1.6, z: targetZ }, { x: 0, y: -1, z: 0 }, 5.0, mapData);
      var baseY = (downHit && downHit.hit && downHit.point) ? downHit.point.y : player.pos.y;
      var wallPos = { x: targetX, y: baseY, z: targetZ };

      if (Rivals.Maps && typeof Rivals.Maps.addDynamicWall === 'function') {
        Rivals.Maps.addDynamicWall(mapData, _scene, wallPos, player.yaw || 0, player.id, player.team);
      }
      ws.wallCooldown = weaponDef.wallCooldown || 5.0;
      ws.attackAnimTimer = 0.25;
      if (Rivals.Audio && typeof Rivals.Audio.playReload === 'function') Rivals.Audio.playReload('rack');
      if (callbacks && typeof callbacks.onWallSpawn === 'function') {
        callbacks.onWallSpawn({ pos: wallPos, yaw: player.yaw || 0, ownerId: player.id, team: player.team });
      }
      void aim;
    }
  }

  function throwUtilityProjectile(player, weaponDef, cookElapsed, callbacks) {
    var eye = getEyePos(player);
    var dir = getAimDir(player.yaw || 0, player.pitch || 0);
    var cfg = getConfig();
    var g = (cfg.GRAVITY || 30) * (typeof weaponDef.gravityMult === 'number' ? weaponDef.gravityMult : 0.9);
    var spd = weaponDef.throwSpeed || 22;

    var typeMap = {
      grenade: 'frag',
      flashbang: 'flash',
      smoke_grenade: 'smoke',
      molotov: 'molotov',
      satchel: 'satchel',
      subspace_tripmine: 'tripmine'
    };

    var pType = typeMap[weaponDef.id] || 'frag';
    var fuse = typeof weaponDef.fuseTime === 'number'
      ? Math.max(0.12, weaponDef.fuseTime - (cookElapsed || 0))
      : -1;

    spawnProjectileInternal({
      type: pType,
      weaponId: weaponDef.id,
      ownerId: player.id,
      team: player.team,
      pos: { x: eye.x + dir.x * 0.65, y: eye.y + dir.y * 0.65, z: eye.z + dir.z * 0.65 },
      vel: { x: dir.x * spd, y: dir.y * spd + 2.4, z: dir.z * spd },
      radius: 0.16,
      gravity: g,
      bouncesLeft: typeof weaponDef.bounces === 'number' ? weaponDef.bounces : 0,
      fuseTimer: fuse,
      ttl: weaponDef.ttl || (pType === 'satchel' ? 35 : 10),
      armTime: weaponDef.armTime || 0,
      proximityRadius: weaponDef.proximityRadius || 0,
      sticky: Boolean(weaponDef.sticky),
      impactDetonate: Boolean(weaponDef.impactDetonate),
      damage: weaponDef.damage || 0,
      splashRadius: weaponDef.splashRadius || 0,
      splashImpulse: weaponDef.splashImpulse || 0,
      selfDamageMult: typeof weaponDef.selfDamageMult === 'number' ? weaponDef.selfDamageMult : 0.5,
      burnDps: weaponDef.burnDps || 18,
      burnDuration: weaponDef.burnDuration || 2.5,
      firePool: Boolean(weaponDef.firePool),
      firePoolRadius: weaponDef.firePoolRadius || 4.2,
      firePoolDuration: weaponDef.firePoolDuration || 6.5,
      smokeRadius: weaponDef.smokeRadius || 5.2,
      smokeDuration: weaponDef.smokeDuration || 9.0,
      blindRadius: weaponDef.blindRadius || 16,
      blindDuration: weaponDef.blindDuration || 2.8,
      color: weaponDef.color ? parseInt(String(weaponDef.color).replace('#', ''), 16) : 0x22c55e
    }, true, callbacks);

    if (Rivals.Audio && typeof Rivals.Audio.playGunshot === 'function') {
      Rivals.Audio.playGunshot(weaponDef.id, Boolean(player.isLocal));
    }
  }

  function detonatePlayerSatchels(player, players, mapData, callbacks, localPlayer) {
    var detonated = 0;
    for (var i = _projectiles.length - 1; i >= 0; i--) {
      var p = _projectiles[i];
      if (p && p.type === 'satchel' && p.ownerId === player.id) {
        var detPos = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
        detonateProjectile(p, detPos, players, mapData, callbacks, localPlayer, player);
        removeSceneObj(p.mesh, _scene);
        _projectiles.splice(i, 1);
        detonated++;
        if (callbacks && typeof callbacks.onDetonate === 'function') {
          callbacks.onDetonate({ ownerId: player.id, weaponId: 'satchel', pos: detPos });
        }
      }
    }
    return detonated;
  }

  function consumeUtilityCharge(player, weaponDef) {
    var us = ensureUtilityState(player, weaponDef);
    if (us.charges <= 0) return false;
    us.charges -= 1;
    if (us.cooldown <= 0) {
      us.cooldown = weaponDef.cooldown || 10;
    }
    var ammo = ensureAmmo(player, weaponDef.id);
    if (ammo) ammo.mag = us.charges;
    return true;
  }

  function handleUtilityUse(player, weaponDef, fireJustPressed, fireHeld, altJustPressed, mapData, players, callbacks, localPlayer) {
    var us = ensureUtilityState(player, weaponDef);
    var id = weaponDef.id;

    // Satchel RMB remote detonate works even with 0 charges!
    if (id === 'satchel' && altJustPressed) {
      detonatePlayerSatchels(player, players, mapData, callbacks, localPlayer);
      return;
    }

    // Cookable Grenade (LMB or Quick Utility G)
    if (weaponDef.cookable) {
      if (fireJustPressed && us.charges > 0 && !us.cooking) {
        us.cooking = true;
        us.cookTimer = 0;
      }
      if (us.cooking && !fireHeld) {
        if (consumeUtilityCharge(player, weaponDef)) {
          throwUtilityProjectile(player, weaponDef, us.cookTimer, callbacks);
        }
        us.cooking = false;
        us.cookTimer = 0;
      }
      return;
    }

    // Medkit 2.5s channel
    if (id === 'medkit') {
      if (fireJustPressed && us.charges > 0 && !us.channeling && player.hp < player.maxHp) {
        us.channeling = true;
        us.channelTimer = 0;
        if (Rivals.Audio && typeof Rivals.Audio.playGunshot === 'function') {
          Rivals.Audio.playGunshot('medkit', Boolean(player.isLocal));
        }
      }
      return;
    }

    if (!fireJustPressed) return;
    if (us.charges <= 0) {
      // Convenience: pressing G/LMB on empty satchel also detonates active charges
      if (id === 'satchel') {
        detonatePlayerSatchels(player, players, mapData, callbacks, localPlayer);
      }
      return;
    }

    if (id === 'freeze_ray') {
      if (consumeUtilityCharge(player, weaponDef)) {
        fireProjectileWeapon(player, weaponDef, false, players, mapData, callbacks, localPlayer);
      }
      return;
    }

    if (id === 'jump_pad') {
      if (!mapData) return;
      var fwd = getForwardXZ(player.yaw || 0);
      var tx = player.pos.x + fwd.x * 2.1;
      var tz = player.pos.z + fwd.z * 2.1;
      var downHit = raycastWorld({ x: tx, y: player.pos.y + 1.5, z: tz }, { x: 0, y: -1, z: 0 }, 5.0, mapData);
      var py = (downHit && downHit.hit && downHit.point) ? downHit.point.y : player.pos.y;
      var padPos = { x: tx, y: py, z: tz };
      if (consumeUtilityCharge(player, weaponDef)) {
        if (Rivals.Maps && typeof Rivals.Maps.addDeployablePad === 'function') {
          Rivals.Maps.addDeployablePad(mapData, _scene, padPos, player.id);
        }
        if (Rivals.Audio && typeof Rivals.Audio.playReload === 'function') Rivals.Audio.playReload('finish');
        if (callbacks && typeof callbacks.onPadSpawn === 'function') {
          callbacks.onPadSpawn({ pos: padPos, ownerId: player.id });
        }
      }
      return;
    }

    // Standard throwables (Flashbang, Smoke, Molotov, Satchel LMB, Tripmine)
    if (consumeUtilityCharge(player, weaponDef)) {
      throwUtilityProjectile(player, weaponDef, 0, callbacks);
    }
  }

  function startReload(player, weaponDef, ammo) {
    if (!ammo || ammo.reloading || weaponDef.infiniteAmmo || weaponDef.noReload) return;
    if (ammo.mag >= ammo.maxMag || ammo.reserve <= 0) return;
    ammo.reloading = true;
    ammo.reloadDuration = typeof weaponDef.reloadTime === 'number' ? weaponDef.reloadTime : 1.5;
    ammo.reloadTimer = ammo.reloadDuration;
    if (player.weaponState) player.weaponState.scoped = false;
    if (Rivals.Audio && typeof Rivals.Audio.playReload === 'function') {
      Rivals.Audio.playReload('start');
    }
  }

  function handleSlotChangeCleanup(player, newSlot) {
    var ws = ensureWeaponState(player);
    var oldSlot = player._lastActiveSlot;
    if (oldSlot === newSlot) return;

    // Cancel active states from previous slot
    ws.scoped = false;
    ws.zoomLevel = 1;
    ws.chargingBow = false;
    ws.bowCharge = 0;
    ws.spinning = false;
    ws.spinUp = 0;
    ws.burstRemaining = 0;

    if (oldSlot && player.loadout && player.loadout[oldSlot]) {
      var prevAmmo = player.ammo && player.ammo[player.loadout[oldSlot]];
      if (prevAmmo) {
        prevAmmo.reloading = false;
        prevAmmo.reloadTimer = 0;
      }
    }

    if (oldSlot === 'utility' && player.utilityState) {
      player.utilityState.channeling = false;
      player.utilityState.channelTimer = 0;
      player.utilityState.cooking = false;
      player.utilityState.cookTimer = 0;
    }

    player._lastActiveSlot = newSlot;
  }

  function handleLocalInput(player, input, dt, mapData, players, callbacks) {
    if (!player || !player.alive) return;
    input = input || {};
    var safeDt = clamp(typeof dt === 'number' ? dt : 0.016, 0, 0.1);
    var ws = ensureWeaponState(player);

    // Apply switchSlot if passed in input (bots use input.switchSlot)
    if (input.switchSlot && player.loadout && player.loadout[input.switchSlot]) {
      if (player.activeSlot !== input.switchSlot) {
        if (player.activeSlot !== 'utility') {
          player.lastCombatSlot = player.activeSlot;
        }
        player.activeSlot = input.switchSlot;
      }
    }

    var slot = player.activeSlot || 'primary';
    handleSlotChangeCleanup(player, slot);

    var prev = _prevInputByPlayer[player.id] || { fireHeld: false, altFireHeld: false, quickUtilityHeld: false };
    var fireHeld = Boolean(input.fireHeld);
    var altHeld = Boolean(input.altFireHeld);
    var quickUtilHeld = Boolean(input.quickUtilityHeld);

    var fireJustPressed = input.firePressed !== undefined ? Boolean(input.firePressed) : (fireHeld && !prev.fireHeld);
    var altJustPressed = input.altFirePressed !== undefined ? Boolean(input.altFirePressed) : (altHeld && !prev.altFireHeld);
    var quickUtilJustPressed = Boolean(input.quickUtilityPressed) || (quickUtilHeld && !prev.quickUtilityHeld);

    prev.fireHeld = fireHeld;
    prev.altFireHeld = altHeld;
    prev.quickUtilityHeld = quickUtilHeld;
    _prevInputByPlayer[player.id] = prev;

    // Inspect trigger
    if (input.inspectPressed) {
      ws.inspectTimer = 1.15;
    }

    // Frozen players cannot fire/use abilities
    if (player.status && player.status.frozenTimer > 0) {
      ws.chargingBow = false;
      ws.bowCharge = 0;
      ws.scoped = false;
      ws.spinning = false;
      return;
    }

    // Quick Utility (G) works from any slot without requiring manual slot switch
    if (quickUtilJustPressed || (quickUtilHeld && player.utilityState && player.utilityState.cooking)) {
      var qUtilId = player.loadout && player.loadout.utility;
      var qUtilDef = getWeaponDef(qUtilId);
      if (qUtilDef) {
        handleUtilityUse(player, qUtilDef, quickUtilJustPressed, quickUtilHeld, false, mapData, players, callbacks, player.isLocal ? player : null);
      }
    }

    var weaponId = (player.loadout && player.loadout[slot]) || 'assault_rifle';
    var weaponDef = getWeaponDef(weaponId);
    if (!weaponDef) return;

    var localRef = player.isLocal ? player : null;
    var ammo = ensureAmmo(player, weaponId);

    // Decay bloom when not firing
    if (!fireHeld && ws._bloom) {
      ws._bloom = Math.max(0, ws._bloom - safeDt * 0.065);
    }

    // Utility Slot
    if (slot === 'utility') {
      handleUtilityUse(player, weaponDef, fireJustPressed, fireHeld, altJustPressed, mapData, players, callbacks, localRef);
      return;
    }

    // Melee Slot
    if (weaponDef.slot === 'melee') {
      if (altJustPressed) {
        handleMeleeAlt(player, weaponDef, input, mapData, players, callbacks, localRef);
      }
      var canMeleeFire = weaponDef.continuous ? fireHeld : fireJustPressed;
      if (canMeleeFire && ws.fireCooldown <= 0) {
        ws.fireCooldown = weaponDef.fireInterval || 0.45;
        executeMeleeStrike(player, weaponDef, false, players, mapData, callbacks, localRef);
      }
      return;
    }

    // Reloading state tick
    if (ammo && ammo.reloading) {
      // Interrupt shell-by-shell reload (Shotgun) immediately if firing with shells loaded!
      if (weaponDef.shellReload && (fireJustPressed || fireHeld) && ammo.mag > 0) {
        ammo.reloading = false;
        ammo.reloadTimer = 0;
      } else {
        ammo.reloadTimer -= safeDt;
        if (ammo.reloadTimer <= 0) {
          if (weaponDef.shellReload) {
            if (ammo.reserve > 0 && ammo.mag < ammo.maxMag) {
              ammo.mag += 1;
              ammo.reserve -= 1;
              if (Rivals.Audio) Rivals.Audio.playReload('shell');
            }
            if (ammo.mag < ammo.maxMag && ammo.reserve > 0) {
              ammo.reloadTimer = ammo.reloadDuration;
            } else {
              ammo.reloading = false;
              if (Rivals.Audio) Rivals.Audio.playReload('finish');
            }
          } else {
            var needed = Math.min(ammo.maxMag - ammo.mag, ammo.reserve);
            ammo.mag += needed;
            ammo.reserve -= needed;
            ammo.reloading = false;
            if (Rivals.Audio) Rivals.Audio.playReload('finish');
          }
        }
        return;
      }
    }

    // Manual reload request
    if (input.reloadPressed) {
      startReload(player, weaponDef, ammo);
      if (ammo && ammo.reloading) return;
    }

    // Sniper Scope Zoom
    if (weaponDef.canScope) {
      ws.scoped = Boolean(altHeld && (!ammo || !ammo.reloading));
      ws.zoomLevel = ws.scoped ? 2.8 : 1;
    } else {
      ws.scoped = false;
      ws.zoomLevel = 1;
    }

    // Minigun Spin-Up & Pre-Spin
    if (weaponDef.id === 'minigun') {
      if ((fireHeld || altHeld) && (!ammo || ammo.mag > 0)) {
        ws.spinning = true;
        ws.spinUp = clamp((ws.spinUp || 0) + safeDt / (weaponDef.spinUpTime || 0.65), 0, 1);
      } else {
        ws.spinUp = Math.max(0, (ws.spinUp || 0) - safeDt * 1.6);
        ws.spinning = ws.spinUp > 0.05;
      }
    }

    // Flamethrower RMB Airblast
    if (weaponDef.id === 'flamethrower' && altJustPressed) {
      if ((ws._airblastCooldown || 0) <= 0 && ammo && ammo.mag >= (weaponDef.airblastCost || 15)) {
        ammo.mag -= (weaponDef.airblastCost || 15);
        ws._airblastCooldown = weaponDef.airblastCooldown || 0.85;
        executeAirblast(player, weaponDef, players, callbacks);
      }
      return;
    }

    // Bow Charge & Release / RMB Cancel
    if (weaponDef.id === 'bow') {
      if (altJustPressed && ws.chargingBow) {
        ws.chargingBow = false;
        ws.bowCharge = 0;
        return;
      }
      if (fireHeld && ws.fireCooldown <= 0) {
        ws.chargingBow = true;
        ws.bowCharge = clamp((ws.bowCharge || 0) + safeDt / (weaponDef.maxChargeTime || 0.85), 0, 1);
      } else if (!fireHeld && ws.chargingBow) {
        fireProjectileWeapon(player, weaponDef, false, players, mapData, callbacks, localRef);
        ws.chargingBow = false;
        ws.bowCharge = 0;
        ws.fireCooldown = weaponDef.fireInterval || 0.35;
      }
      return;
    }

    // Burst execution (Burst Rifle 3-round burst & Revolver Fan-the-Hammer)
    if (ws.burstRemaining > 0) {
      ws.burstTimer -= safeDt;
      if (ws.burstTimer <= 0) {
        if (ammo && ammo.mag > 0) {
          ammo.mag -= 1;
          fireHitscanWeapon(player, weaponDef, ws._burstIsAlt, players, mapData, callbacks, localRef);
          ws.burstRemaining -= 1;
          ws.burstTimer = ws._burstInterval || 0.065;
          ws.attackAnimTimer = 0.08;
        } else {
          ws.burstRemaining = 0;
        }
      }
      return;
    }

    // Revolver RMB Fan-the-Hammer
    if (weaponDef.id === 'revolver' && altJustPressed && ws.fireCooldown <= 0) {
      if (ammo && ammo.mag > 0) {
        ammo.mag -= 1;
        fireHitscanWeapon(player, weaponDef, true, players, mapData, callbacks, localRef);
        ws.attackAnimTimer = 0.12;
        if (ammo.mag > 0) {
          ws.burstRemaining = ammo.mag;
          ws._burstInterval = weaponDef.fanInterval || 0.11;
          ws.burstTimer = ws._burstInterval;
          ws._burstIsAlt = true;
        }
        ws.fireCooldown = 0.45;
      } else {
        startReload(player, weaponDef, ammo);
      }
      return;
    }

    // Daggers RMB 3-dagger fan burst
    if (weaponDef.id === 'daggers' && altJustPressed && ws.fireCooldown <= 0) {
      ws.fireCooldown = weaponDef.altFireInterval || 0.55;
      ws.attackAnimTimer = 0.18;
      fireProjectileWeapon(player, weaponDef, true, players, mapData, callbacks, localRef);
      return;
    }

    // Normal Firing Trigger
    var wantFire = weaponDef.fireMode === 'auto' ? fireHeld : fireJustPressed;
    if (!wantFire) return;
    if (ws.fireCooldown > 0) return;

    // Minigun must finish spin-up
    if (weaponDef.id === 'minigun' && (ws.spinUp || 0) < 0.96) return;

    // Heat-based energy weapons (Energy Rifle & Energy Pistols)
    if (weaponDef.heatBased && ammo) {
      if (ammo.overheated) return;
      ammo.heat = clamp((ammo.heat || 0) + (weaponDef.heatPerShot || 12), 0, 100);
      if (ammo.heat >= 100) {
        ammo.overheated = true;
      }
    } else if (ammo && !weaponDef.infiniteAmmo && !weaponDef.noReload) {
      if (ammo.mag <= 0) {
        startReload(player, weaponDef, ammo);
        return;
      }
      ammo.mag -= 1;
      // Auto-reload single-shot weapons (Crossbow, RPG, Flare Gun) when empty
      if (ammo.mag === 0 && (weaponDef.id === 'crossbow' || weaponDef.id === 'rpg' || weaponDef.id === 'flare_gun') && ammo.reserve > 0) {
        ws._autoReloadPending = weaponDef.id;
      }
    }

    ws.fireCooldown = weaponDef.fireInterval || 0.15;
    ws.attackAnimTimer = Math.min(0.22, ws.fireCooldown);

    // Burst Rifle starts 3-round burst
    if (weaponDef.fireMode === 'burst') {
      fireHitscanWeapon(player, weaponDef, altHeld, players, mapData, callbacks, localRef);
      var remain = Math.min((weaponDef.burstCount || 3) - 1, ammo ? ammo.mag : 0);
      if (remain > 0) {
        ws.burstRemaining = remain;
        ws._burstInterval = weaponDef.burstInterval || 0.065;
        ws.burstTimer = ws._burstInterval;
        ws._burstIsAlt = altHeld;
      }
      return;
    }

    if (weaponDef.delivery === 'projectile' || weaponDef.delivery === 'flame') {
      fireProjectileWeapon(player, weaponDef, altHeld, players, mapData, callbacks, localRef);
    } else {
      fireHitscanWeapon(player, weaponDef, altHeld, players, mapData, callbacks, localRef);
    }
  }

  function stepProjectiles(dt, players, mapData, callbacks, localPlayer) {
    for (var i = _projectiles.length - 1; i >= 0; i--) {
      var p = _projectiles[i];
      p.age += dt;
      p.ttl -= dt;

      if (p.fuseTimer > 0) {
        p.fuseTimer -= dt;
        if (p.fuseTimer <= 0) {
          detonateProjectile(p, p.pos, players, mapData, callbacks, localPlayer);
          removeSceneObj(p.mesh, _scene);
          _projectiles.splice(i, 1);
          continue;
        }
      }

      if (p.ttl <= 0) {
        if (p.type === 'gl_grenade' || p.type === 'frag') {
          detonateProjectile(p, p.pos, players, mapData, callbacks, localPlayer);
        }
        removeSceneObj(p.mesh, _scene);
        _projectiles.splice(i, 1);
        continue;
      }

      // Armed Subspace Tripmine proximity trigger + cloak appearance
      if (p.type === 'tripmine' && p.stuck) {
        var armed = p.age >= (p.armTime || 0.8);
        if (p.mesh && armed) {
          p.mesh.rotation.y += dt * 1.4;
          p.mesh.traverse(function (ch) {
            if (ch.material && ch.material.opacity > 0.35) {
              ch.material.transparent = true;
              ch.material.opacity = 0.28;
            }
          });
        }
        if (armed && players) {
          var proxR = p.proximityRadius || 3.2;
          var triggered = false;
          for (var ti = 0; ti < players.length; ti++) {
            var pl = players[ti];
            if (!pl || !pl.alive || pl.team === p.team) continue;
            var d = Math.hypot(pl.pos.x - p.pos.x, (pl.pos.y + 0.9) - p.pos.y, pl.pos.z - p.pos.z);
            if (d <= proxR) {
              triggered = true;
              break;
            }
          }
          if (triggered) {
            detonateProjectile(p, p.pos, players, mapData, callbacks, localPlayer);
            removeSceneObj(p.mesh, _scene);
            _projectiles.splice(i, 1);
            continue;
          }
        }
        continue;
      }

      if (p.stuck) {
        continue;
      }

      // Integrate velocity & position
      p.vel.y -= p.gravity * dt;
      var stepVec = { x: p.vel.x * dt, y: p.vel.y * dt, z: p.vel.z * dt };
      var stepLen = Math.sqrt(stepVec.x * stepVec.x + stepVec.y * stepVec.y + stepVec.z * stepVec.z);
      var stepDir = stepLen > 1e-6 ? { x: stepVec.x / stepLen, y: stepVec.y / stepLen, z: stepVec.z / stepLen } : { x: 0, y: -1, z: 0 };

      // Check Katana Deflect bubble around deflecting enemies BEFORE standard player hit
      var reflected = false;
      if (!p.unreflectable && !p.sticky && players) {
        for (var ki = 0; ki < players.length; ki++) {
          var kPlayer = players[ki];
          if (!kPlayer || !kPlayer.alive || kPlayer.team === p.team) continue;
          if (!kPlayer.weaponState || kPlayer.weaponState.deflectTimer <= 0) continue;
          var kCenter = { x: kPlayer.pos.x, y: kPlayer.pos.y + 1.05, z: kPlayer.pos.z };
          var kd = Math.hypot(p.pos.x - kCenter.x, p.pos.y - kCenter.y, p.pos.z - kCenter.z);
          if (kd <= 1.35 + p.radius) {
            var kAim = getAimDir(kPlayer.yaw || 0, kPlayer.pitch || 0);
            var curSpd = Math.max(25, Math.hypot(p.vel.x, p.vel.y, p.vel.z) * 1.25);
            p.ownerId = kPlayer.id;
            p.team = kPlayer.team;
            p.vel.x = kAim.x * curSpd;
            p.vel.y = kAim.y * curSpd;
            p.vel.z = kAim.z * curSpd;
            p.damage = Math.round(p.damage * 1.25);
            if (Rivals.Audio) Rivals.Audio.playDeflect();
            spawnImpactSparks(p.pos, 0x22d3ee, 8, 0.08);
            reflected = true;
            break;
          }
        }
      }
      if (reflected) {
        if (p.mesh) p.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
        continue;
      }

      // Sweep against enemy players
      var hitPlayer = null;
      var hitInfo = null;
      if (players && stepLen > 1e-5 && p.type !== 'smoke' && p.type !== 'flash' && p.type !== 'satchel') {
        var enemies = [];
        for (var ei = 0; ei < players.length; ei++) {
          var ep = players[ei];
          if (!ep || !ep.alive || ep.id === p.ownerId || ep.team === p.team) continue;
          if (p.type === 'flame' && p.hitTargets[ep.id]) continue;
          enemies.push(ep);
        }
        if (enemies.length > 0) {
          var pr = raycastPlayers(p.pos, stepDir, stepLen + p.radius, enemies, p.ownerId, mapData);
          if (pr && pr.hit && pr.player) {
            hitPlayer = pr.player;
            hitInfo = pr;
          }
        }
      }

      if (hitPlayer) {
        var hitPt = hitInfo.point || p.pos;
        var attacker = null;
        for (var ai = 0; ai < players.length; ai++) {
          if (players[ai].id === p.ownerId) { attacker = players[ai]; break; }
        }

        if (p.splashRadius > 0 || p.impactDetonate) {
          detonateProjectile(p, hitPt, players, mapData, callbacks, localPlayer, attacker);
          if (p.firePool && p.type === 'flare') {
            spawnFirePool(hitPt, p.firePoolRadius, p.firePoolDuration, p.burnDps, p.burnDuration, p.ownerId, p.team, p.noDirectDamage);
          }
          removeSceneObj(p.mesh, _scene);
          _projectiles.splice(i, 1);
          continue;
        }

        if (!p.noDirectDamage) {
          var dmg = hitInfo.hitbox === 'head' ? p.damage * (p.headshotMult || 1.4) : p.damage;
          applyDamage(attacker, hitPlayer, p.weaponId, dmg, {
            hitbox: hitInfo.hitbox || 'body',
            hitPoint: hitPt,
            origin: p.pos,
            isProjectile: true,
            burnTimer: p.burnDuration || 0,
            burnDps: p.burnDps || 0,
            freezeTimer: p.freezeDuration || 0
          }, players, callbacks, localPlayer);
        }

        if (p.paintSplat) {
          spawnPaintSplat(hitPt, { x: -stepDir.x, y: -stepDir.y, z: -stepDir.z }, p.color);
        } else if (p.firePool) {
          spawnFirePool(hitPlayer.pos, p.firePoolRadius, p.firePoolDuration, p.burnDps, p.burnDuration, p.ownerId, p.team, p.noDirectDamage);
        } else {
          spawnImpactSparks(hitPt, p.color, 6, 0.06);
        }

        if (p.type === 'flame') {
          p.hitTargets[hitPlayer.id] = true;
        } else {
          removeSceneObj(p.mesh, _scene);
          _projectiles.splice(i, 1);
          continue;
        }
      }

      // Sweep against world geometry + dynamic walls
      var wHit = stepLen > 1e-5 ? raycastWorld(p.pos, stepDir, stepLen + p.radius, mapData) : { hit: false };
      if (wHit && wHit.hit && wHit.point) {
        var n = wHit.normal || { x: 0, y: 1, z: 0 };

        if (wHit.wallId && p.damage > 0 && !p.noDirectDamage && Rivals.Maps && typeof Rivals.Maps.damageDynamicWall === 'function') {
          Rivals.Maps.damageDynamicWall(mapData, _scene, wHit.wallId, p.damage);
        }

        if (p.sticky) {
          p.pos.x = wHit.point.x + n.x * 0.06;
          p.pos.y = wHit.point.y + n.y * 0.06;
          p.pos.z = wHit.point.z + n.z * 0.06;
          p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
          p.stuck = true;
          if (p.mesh) p.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          continue;
        }

        if (p.bouncesLeft > 0) {
          p.bouncesLeft -= 1;
          var dot = p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z;
          var restitution = p.type === 'slingshot' ? 0.92 : (p.type === 'gl_grenade' ? 0.58 : 0.52);
          p.vel.x = (p.vel.x - 2 * dot * n.x) * restitution;
          p.vel.y = (p.vel.y - 2 * dot * n.y) * restitution;
          p.vel.z = (p.vel.z - 2 * dot * n.z) * restitution;
          p.pos.x = wHit.point.x + n.x * 0.08;
          p.pos.y = wHit.point.y + n.y * 0.08;
          p.pos.z = wHit.point.z + n.z * 0.08;

          if (p.type === 'gl_grenade' && p.bouncesLeft === 0) {
            p.fuseTimer = Math.min(p.fuseTimer > 0 ? p.fuseTimer : 0.45, 0.45);
          }
          if (p.type === 'slingshot') {
            spawnImpactSparks(wHit.point, 0xa3e635, 4, 0.05);
          }
        } else if (p.fuseTimer > 0 && p.type !== 'gl_grenade') {
          // Timed fuse throwables (grenade, flashbang, smoke_grenade) rest/slide on surface until fuseTimer hits 0
          var dotStop = p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z;
          p.vel.x = (p.vel.x - dotStop * n.x) * 0.4;
          p.vel.y = (p.vel.y - dotStop * n.y) * 0.2;
          p.vel.z = (p.vel.z - dotStop * n.z) * 0.4;
          p.pos.x = wHit.point.x + n.x * (p.radius + 0.02);
          p.pos.y = wHit.point.y + n.y * (p.radius + 0.02);
          p.pos.z = wHit.point.z + n.z * (p.radius + 0.02);
          if (Math.hypot(p.vel.x, p.vel.y, p.vel.z) < 0.6 && n.y > 0.6) {
            p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
            p.stuck = true;
          }
        } else {
          if (p.splashRadius > 0 || p.impactDetonate) {
            detonateProjectile(p, wHit.point, players, mapData, callbacks, localPlayer);
          } else if (p.firePool) {
            spawnFirePool(wHit.point, p.firePoolRadius, p.firePoolDuration, p.burnDps, p.burnDuration, p.ownerId, p.team, p.noDirectDamage);
          } else if (p.paintSplat) {
            spawnPaintSplat(wHit.point, n, p.color);
          } else {
            spawnImpactSparks(wHit.point, p.color, 5, 0.05);
          }
          removeSceneObj(p.mesh, _scene);
          _projectiles.splice(i, 1);
          continue;
        }
      } else {
        p.pos.x += stepVec.x;
        p.pos.y += stepVec.y;
        p.pos.z += stepVec.z;
      }

      if (p.mesh) {
        p.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
        if (p.type === 'arrow' || p.type === 'bolt' || p.type === 'rocket' || p.type === 'dagger') {
          p.mesh.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        } else if (p.type === 'flame') {
          var grow = 1 + p.age * 2.6;
          p.mesh.scale.setScalar(grow);
        }
      }
    }
  }

  function stepFirePools(dt, players, callbacks, localPlayer) {
    for (var i = _firePools.length - 1; i >= 0; i--) {
      var fp = _firePools[i];
      fp.ttl -= dt;
      if (fp.ttl <= 0) {
        removeSceneObj(fp.mesh, _scene);
        _firePools.splice(i, 1);
        continue;
      }

      // Animate flickering pool flames
      if (fp.flames) {
        var nowT = fp.maxTtl - fp.ttl;
        for (var fi = 0; fi < fp.flames.length; fi++) {
          var fl = fp.flames[fi];
          fl.scale.y = 0.75 + Math.sin(nowT * 18 + fl.userData.phase) * 0.35;
        }
      }

      fp.tickAccum += dt;
      if (fp.tickAccum >= 0.25) {
        var tickDt = fp.tickAccum;
        fp.tickAccum = 0;
        if (!players || fp.noDirectDamage) continue;

        var attacker = null;
        for (var ai = 0; ai < players.length; ai++) {
          if (players[ai].id === fp.ownerId) { attacker = players[ai]; break; }
        }

        for (var pi = 0; pi < players.length; pi++) {
          var target = players[pi];
          if (!target || !target.alive) continue;
          var isSelf = attacker && target.id === attacker.id;
          if (!isSelf && fp.team && target.team === fp.team) continue;

          var dXZ = Math.hypot(target.pos.x - fp.pos.x, target.pos.z - fp.pos.z);
          var dY = Math.abs(target.pos.y - fp.pos.y);
          if (dXZ <= fp.radius && dY < 2.2) {
            applyDamage(attacker, target, 'molotov', fp.dps * tickDt * (isSelf ? 0.5 : 1), {
              hitbox: 'body',
              hitPoint: { x: target.pos.x, y: target.pos.y + 0.5, z: target.pos.z },
              isSplash: true,
              burnTimer: fp.burnDuration,
              burnDps: 12
            }, players, callbacks, localPlayer);
          }
        }
      }
    }
  }

  function stepSmokeClouds(dt) {
    for (var i = _smokeClouds.length - 1; i >= 0; i--) {
      var sc = _smokeClouds[i];
      sc.timer += dt;
      if (sc.timer >= sc.ttl) {
        removeSceneObj(sc.mesh, _scene);
        _smokeClouds.splice(i, 1);
        continue;
      }

      var expandT = clamp(sc.timer / 0.85, 0, 1);
      var fadeOut = sc.timer > sc.ttl - 1.5 ? clamp((sc.ttl - sc.timer) / 1.5, 0, 1) : 1;
      sc.radius = lerp(1.2, sc.maxRadius, expandT);

      if (sc.mesh) {
        var scaleFrac = sc.radius / sc.maxRadius;
        sc.mesh.scale.setScalar(scaleFrac);
        for (var pi = 0; pi < sc.puffs.length; pi++) {
          var pf = sc.puffs[pi];
          var bp = pf.mesh.userData.basePos;
          pf.mesh.position.x = bp.x + Math.sin(sc.timer * 0.8 + pf.mesh.userData.phase) * 0.35;
          pf.mesh.position.y = bp.y + Math.cos(sc.timer * 0.6 + pf.mesh.userData.phase) * 0.2;
          pf.mat.opacity = 0.8 * fadeOut;
        }
      }
    }
  }

  function stepPlayersCombatState(dt, players, mapData, callbacks, localPlayer) {
    if (!players) return;

    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      if (!p) continue;
      var ws = ensureWeaponState(p);

      // Cooldown ticks
      if (ws.fireCooldown > 0) ws.fireCooldown = Math.max(0, ws.fireCooldown - dt);
      if (ws._autoReloadPending && ws.fireCooldown <= 0) {
        var pendingId = ws._autoReloadPending;
        ws._autoReloadPending = null;
        var curSlotWeapon = p.loadout && p.loadout[p.activeSlot];
        if (curSlotWeapon === pendingId) {
          var pDef = getWeaponDef(pendingId);
          var pAmmo = ensureAmmo(p, pendingId);
          if (pDef && pAmmo && pAmmo.mag === 0 && pAmmo.reserve > 0) {
            startReload(p, pDef, pAmmo);
          }
        }
      }
      if (ws.deflectTimer > 0) ws.deflectTimer = Math.max(0, ws.deflectTimer - dt);
      if (ws._deflectCooldown > 0) ws._deflectCooldown = Math.max(0, ws._deflectCooldown - dt);
      if (ws.dashCooldown > 0) ws.dashCooldown = Math.max(0, ws.dashCooldown - dt);
      if (ws.slamCooldown > 0) ws.slamCooldown = Math.max(0, ws.slamCooldown - dt);
      if (ws.wallCooldown > 0) ws.wallCooldown = Math.max(0, ws.wallCooldown - dt);
      if (ws.inspectTimer > 0) ws.inspectTimer = Math.max(0, ws.inspectTimer - dt);
      if (ws.attackAnimTimer > 0) ws.attackAnimTimer = Math.max(0, ws.attackAnimTimer - dt);
      if (ws._airblastCooldown > 0) ws._airblastCooldown = Math.max(0, ws._airblastCooldown - dt);

      // Heat weapon passive cooling
      if (p.ammo) {
        var ammoKeys = Object.keys(p.ammo);
        for (var ak = 0; ak < ammoKeys.length; ak++) {
          var wId = ammoKeys[ak];
          var a = p.ammo[wId];
          var def = getWeaponDef(wId);
          if (def && def.heatBased && a && a.heat > 0) {
            a.heat = Math.max(0, a.heat - (def.coolRate || 30) * dt);
            if (a.overheated && a.heat <= 20) {
              a.overheated = false;
            }
          }
        }
      }

      if (!p.alive) {
        if (p.utilityState) {
          p.utilityState.channeling = false;
          p.utilityState.cooking = false;
        }
        p._pendingSlam = null;
        p._revDashTimer = 0;
        continue;
      }

      // Utility charge cooldown + Grenade cook + Medkit channel
      if (p.utilityState) {
        var us = p.utilityState;
        var uDef = getWeaponDef(p.loadout && p.loadout.utility);
        if (us.charges < us.maxCharges) {
          us.cooldown -= dt;
          if (us.cooldown <= 0) {
            us.charges += 1;
            var uAmmo = p.ammo && uDef && p.ammo[uDef.id];
            if (uAmmo) uAmmo.mag = us.charges;
            us.cooldown = us.charges < us.maxCharges ? ((uDef && uDef.cooldown) || 10) : 0;
          }
        }

        // Cookable grenade fuse while held
        if (us.cooking && uDef && uDef.cookable) {
          us.cookTimer += dt;
          if (us.cookTimer >= (uDef.fuseTime || 3.0)) {
            // Overcooked! Explode in hand
            us.cooking = false;
            us.cookTimer = 0;
            consumeUtilityCharge(p, uDef);
            detonateProjectile({
              type: 'frag',
              weaponId: uDef.id,
              ownerId: p.id,
              team: p.team,
              damage: uDef.damage || 115,
              splashRadius: uDef.splashRadius || 5.5,
              splashImpulse: uDef.splashImpulse || 15,
              selfDamageMult: uDef.selfDamageMult || 0.5
            }, { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z }, players, mapData, callbacks, localPlayer, p);
          }
        }

        // Medkit 2.5s channel completion
        if (us.channeling && uDef && uDef.id === 'medkit') {
          var chTime = uDef.channelTime || 2.5;
          us.channelTimer += dt;
          if (us.channelTimer >= chTime) {
            us.channeling = false;
            us.channelTimer = 0;
            if (consumeUtilityCharge(p, uDef)) {
              var healAmt = uDef.heal || 50;
              var before = p.hp;
              p.hp = Math.min(p.maxHp || 150, p.hp + healAmt);
              var actualHeal = Math.round(p.hp - before);
              if (localPlayer && p.id === localPlayer.id && actualHeal > 0) {
                _feedback.damageNumbers.push({
                  amount: actualHeal,
                  worldPos: { x: p.pos.x, y: p.pos.y + 1.8, z: p.pos.z },
                  isHeadshot: false,
                  isCrit: false,
                  isHeal: true,
                  time: Date.now()
                });
                if (Rivals.Audio) Rivals.Audio.playReload('finish');
              }
            }
          }
        }
      }

      // Battle Axe ground-slam landing shockwave
      if (p._pendingSlam) {
        p._pendingSlam.timer += dt;
        if ((p.onGround && p._pendingSlam.timer > 0.14) || p._pendingSlam.timer > 1.45) {
          var sDef = p._pendingSlam.weaponDef;
          p._pendingSlam = null;
          var slamR = (sDef && sDef.slamRadius) || 4.2;
          var slamDmg = (sDef && sDef.slamDamage) || 65;
          spawnShockwaveRing(p.pos, slamR, 0xef4444);
          if (Rivals.Audio) Rivals.Audio.playExplosion();

          for (var si = 0; si < players.length; si++) {
            var target = players[si];
            if (!target || !target.alive || target.id === p.id || target.team === p.team) continue;
            var dist = Math.hypot(target.pos.x - p.pos.x, target.pos.y - p.pos.y, target.pos.z - p.pos.z);
            if (dist <= slamR) {
              var falloff = clamp(1 - dist / (slamR * 1.4), 0.4, 1);
              var dirXZ = normalizeVec({ x: target.pos.x - p.pos.x, y: 0, z: target.pos.z - p.pos.z });
              applyDamage(p, target, 'battle_axe', slamDmg * falloff, {
                hitbox: 'body',
                hitPoint: { x: target.pos.x, y: target.pos.y + 0.8, z: target.pos.z },
                isSplash: true,
                knockbackVec: { x: dirXZ.x * 10, y: 9.5, z: dirXZ.z * 10 }
              }, players, callbacks, localPlayer);
            }
          }
        }
      }

      // Chainsaw Rev-Dash contact shred
      if (p._revDashTimer > 0) {
        p._revDashTimer -= dt;
        for (var ci = 0; ci < players.length; ci++) {
          var victim = players[ci];
          if (!victim || !victim.alive || victim.id === p.id || victim.team === p.team) continue;
          if (p._revDashHit && p._revDashHit[victim.id]) continue;
          var cd = Math.hypot(victim.pos.x - p.pos.x, victim.pos.y - p.pos.y, victim.pos.z - p.pos.z);
          if (cd <= 2.3) {
            p._revDashHit[victim.id] = true;
            applyDamage(p, victim, 'chainsaw', 52, {
              hitbox: 'body',
              hitPoint: { x: victim.pos.x, y: victim.pos.y + 1.0, z: victim.pos.z }
            }, players, callbacks, localPlayer);
          }
        }
      }

      // Status effects (Frozen, Burn DoT, Blind)
      var st = p.status;
      if (st) {
        if (st.frozenTimer > 0) {
          st.frozenTimer = Math.max(0, st.frozenTimer - dt);
        }
        if (st.blindTimer > 0) {
          st.blindTimer = Math.max(0, st.blindTimer - dt);
          if (st.blindTimer <= 0) st.blindIntensity = 0;
        }
        if (st.burnTimer > 0) {
          st.burnTimer = Math.max(0, st.burnTimer - dt);
          p._burnAccum = (p._burnAccum || 0) + dt;
          if (p._burnAccum >= 0.35) {
            var burnDt = p._burnAccum;
            p._burnAccum = 0;
            var burnAttacker = null;
            for (var bi = 0; bi < players.length; bi++) {
              if (players[bi].id === st.burnAttackerId) { burnAttacker = players[bi]; break; }
            }
            applyDamage(burnAttacker, p, 'flamethrower', (st.burnDps || 14) * burnDt, {
              hitbox: 'body',
              hitPoint: { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z },
              isSplash: true
            }, players, callbacks, localPlayer);
          }
        }
      }
    }
  }

  function stepVfx(dt) {
    for (var i = _vfx.length - 1; i >= 0; i--) {
      var v = _vfx[i];
      v.timer += dt;
      var t = clamp(v.timer / v.ttl, 0, 1);
      if (v.onUpdate) {
        v.onUpdate(dt, t);
      } else if (v.mat) {
        v.mat.opacity = clamp(1 - t, 0, 1);
      }
      if (v.timer >= v.ttl) {
        removeSceneObj(v.mesh, _scene);
        _vfx.splice(i, 1);
      }
    }

    for (var j = _paintSplats.length - 1; j >= 0; j--) {
      var ps = _paintSplats[j];
      ps.timer += dt;
      if (ps.timer > ps.ttl - 2) {
        ps.mat.opacity = clamp((ps.ttl - ps.timer) / 2, 0, 0.92);
      }
      if (ps.timer >= ps.ttl) {
        removeSceneObj(ps.mesh, _scene);
        _paintSplats.splice(j, 1);
      }
    }
  }

  function updateLocalVisualFeedback(dt, localPlayer) {
    if (_feedback.screenFlash.timer > 0) {
      _feedback.screenFlash.timer = Math.max(0, _feedback.screenFlash.timer - dt);
    }

    if (!localPlayer) {
      _feedback.burnOverlay = 0;
      _feedback.freezeOverlay = 0;
      _feedback.blindIntensity = 0;
      _feedback.deflectActive = false;
      _feedback.medkitProgress = 0;
      _feedback.bowCharge = 0;
      _feedback.spinUp = 0;
      _feedback.heat = 0;
      _feedback.overheated = false;
      _feedback.reloading = false;
      _feedback.reloadProgress = 0;
      _feedback.scoped = false;
      _feedback.zoomLevel = 1;
      return;
    }

    var st = localPlayer.status || {};
    var ws = localPlayer.weaponState || {};
    var us = localPlayer.utilityState || {};
    var activeId = localPlayer.loadout && localPlayer.loadout[localPlayer.activeSlot];
    var activeDef = getWeaponDef(activeId);
    var ammo = localPlayer.ammo && activeId ? localPlayer.ammo[activeId] : null;

    _feedback.burnOverlay = st.burnTimer > 0 ? clamp(st.burnTimer / 2.0, 0.25, 1) : 0;
    _feedback.freezeOverlay = st.frozenTimer > 0 ? clamp(st.frozenTimer / 1.5, 0.3, 1) : 0;
    _feedback.blindIntensity = _feedback.screenFlash.timer > 0
      ? clamp((_feedback.screenFlash.timer / Math.max(0.1, _feedback.screenFlash.duration)) * _feedback.screenFlash.intensity, 0, 1)
      : (st.blindTimer > 0 ? clamp(st.blindIntensity || 0.8, 0, 1) : 0);

    _feedback.deflectActive = (ws.deflectTimer || 0) > 0;
    _feedback.medkitProgress = (us.channeling && localPlayer.loadout && localPlayer.loadout.utility === 'medkit')
      ? clamp((us.channelTimer || 0) / 2.5, 0, 1)
      : 0;
    _feedback.bowCharge = ws.bowCharge || 0;
    _feedback.spinUp = ws.spinUp || 0;
    _feedback.heat = ammo ? (ammo.heat || 0) : 0;
    _feedback.overheated = Boolean(ammo && ammo.overheated);
    _feedback.reloading = Boolean(ammo && ammo.reloading);
    _feedback.reloadProgress = (ammo && ammo.reloading && ammo.reloadDuration > 0)
      ? clamp(1 - ammo.reloadTimer / ammo.reloadDuration, 0, 1)
      : 0;
    _feedback.scoped = Boolean(ws.scoped && activeDef && activeDef.canScope);
    _feedback.zoomLevel = ws.zoomLevel || 1;
  }

  function update(dt, players, localPlayer, mapData, callbacks) {
    var safeDt = clamp(typeof dt === 'number' ? dt : 0.016, 0, 0.1);
    stepProjectiles(safeDt, players, mapData, callbacks, localPlayer);
    stepFirePools(safeDt, players, callbacks, localPlayer);
    stepSmokeClouds(safeDt);
    stepPlayersCombatState(safeDt, players, mapData, callbacks, localPlayer);
    stepVfx(safeDt);
    updateLocalVisualFeedback(safeDt, localPlayer);
  }

  function renderTrajectoryPreview(player, mapData, scene) {
    var targetScene = scene || _scene;
    if (!targetScene || typeof THREE === 'undefined') return;

    if (!_trajectoryLine) {
      var geom = new THREE.BufferGeometry();
      var positions = new Float32Array(36 * 3);
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      _trajectoryLine = new THREE.Line(
        geom,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
      );
      _trajectoryLine.frustumCulled = false;
      _trajectoryLine.visible = false;
      targetScene.add(_trajectoryLine);

      _trajectoryRing = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.55, 20),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
      );
      _trajectoryRing.rotation.x = -Math.PI / 2;
      _trajectoryRing.visible = false;
      targetScene.add(_trajectoryRing);
    }

    if (!player || !player.alive) {
      _trajectoryLine.visible = false;
      _trajectoryRing.visible = false;
      return;
    }

    var slot = player.activeSlot;
    var activeId = player.loadout && player.loadout[slot];
    var def = getWeaponDef(activeId);
    var us = player.utilityState;

    // Show arc when cooking a throwable OR holding a throwable utility in utility slot OR drawing bow
    var showThrowable = Boolean(
      (us && us.cooking) ||
      (slot === 'utility' && def && def.delivery === 'throwable' && us && us.charges > 0)
    );
    var showBow = Boolean(def && def.id === 'bow' && player.weaponState && player.weaponState.chargingBow);

    if (!showThrowable && !showBow) {
      _trajectoryLine.visible = false;
      _trajectoryRing.visible = false;
      return;
    }

    var throwDef = showThrowable && us && us.cooking
      ? getWeaponDef(player.loadout && player.loadout.utility)
      : def;

    var cfg = getConfig();
    var eye = getEyePos(player);
    var dir = getAimDir(player.yaw || 0, player.pitch || 0);
    var p = { x: eye.x + dir.x * 0.55, y: eye.y + dir.y * 0.55, z: eye.z + dir.z * 0.55 };
    var v;
    var g;

    if (showBow) {
      var charge = clamp(player.weaponState.bowCharge || 0, 0, 1);
      var bSpd = lerp(throwDef.projSpeedMin || 34, throwDef.projSpeedMax || 90, charge);
      v = { x: dir.x * bSpd, y: dir.y * bSpd, z: dir.z * bSpd };
      g = (cfg.GRAVITY || 30) * lerp(0.85, 0.25, charge);
    } else {
      var tSpd = throwDef.throwSpeed || 22;
      v = { x: dir.x * tSpd, y: dir.y * tSpd + 2.4, z: dir.z * tSpd };
      g = (cfg.GRAVITY || 30) * (typeof throwDef.gravityMult === 'number' ? throwDef.gravityMult : 0.9);
    }

    var attr = _trajectoryLine.geometry.attributes.position;
    var stepDt = 0.055;
    var hitPoint = null;
    var count = 36;

    for (var i = 0; i < count; i++) {
      attr.setXYZ(i, p.x, p.y, p.z);
      if (hitPoint) continue;

      v.y -= g * stepDt;
      var nx = p.x + v.x * stepDt;
      var ny = p.y + v.y * stepDt;
      var nz = p.z + v.z * stepDt;
      var segX = nx - p.x;
      var segY = ny - p.y;
      var segZ = nz - p.z;
      var segLen = Math.sqrt(segX * segX + segY * segY + segZ * segZ);

      if (segLen > 1e-4) {
        var hit = raycastWorld(p, { x: segX / segLen, y: segY / segLen, z: segZ / segLen }, segLen, mapData);
        if (hit && hit.hit && hit.point) {
          hitPoint = hit.point;
          p = { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z };
          continue;
        }
      }
      p.x = nx; p.y = ny; p.z = nz;
    }

    attr.needsUpdate = true;
    _trajectoryLine.visible = true;
    if (hitPoint) {
      _trajectoryRing.position.set(hitPoint.x, hitPoint.y + 0.05, hitPoint.z);
      _trajectoryRing.visible = true;
    } else {
      _trajectoryRing.visible = false;
    }
  }

  function clearEntities(scene) {
    var s = scene || _scene;
    for (var i = 0; i < _projectiles.length; i++) removeSceneObj(_projectiles[i].mesh, s);
    for (var j = 0; j < _firePools.length; j++) removeSceneObj(_firePools[j].mesh, s);
    for (var k = 0; k < _smokeClouds.length; k++) removeSceneObj(_smokeClouds[k].mesh, s);
    for (var l = 0; l < _vfx.length; l++) removeSceneObj(_vfx[l].mesh, s);
    for (var m = 0; m < _paintSplats.length; m++) removeSceneObj(_paintSplats[m].mesh, s);

    _projectiles = [];
    _firePools = [];
    _smokeClouds = [];
    _vfx = [];
    _paintSplats = [];
    _prevInputByPlayer = Object.create(null);

    if (_trajectoryLine) {
      removeSceneObj(_trajectoryLine, s);
      _trajectoryLine = null;
    }
    if (_trajectoryRing) {
      removeSceneObj(_trajectoryRing, s);
      _trajectoryRing = null;
    }

    _feedback.hitmarkers = [];
    _feedback.damageNumbers = [];
    _feedback.killfeed = [];
    _feedback.damageIndicators = [];
    _feedback.screenFlash = { timer: 0, duration: 0, intensity: 0, color: '#ffffff' };
  }

  function init(scene) {
    clearEntities(_scene);
    _scene = scene || null;
  }

  function resetRound(scene) {
    clearEntities(scene || _scene);
    if (scene) _scene = scene;
  }

  function getSmokeClouds() {
    var out = [];
    for (var i = 0; i < _smokeClouds.length; i++) {
      out.push({
        id: _smokeClouds[i].id,
        pos: _smokeClouds[i].pos,
        radius: _smokeClouds[i].radius,
        maxRadius: _smokeClouds[i].maxRadius,
        timer: _smokeClouds[i].timer,
        ttl: _smokeClouds[i].ttl
      });
    }
    return out;
  }

  function getHazards() {
    var hazards = [];
    for (var i = 0; i < _firePools.length; i++) {
      var fp = _firePools[i];
      hazards.push({
        id: fp.id,
        type: 'fire',
        pos: fp.pos,
        radius: fp.radius,
        ownerId: fp.ownerId,
        team: fp.team
      });
    }
    for (var j = 0; j < _projectiles.length; j++) {
      var p = _projectiles[j];
      if (p.type === 'tripmine') {
        hazards.push({
          id: p.id,
          type: 'tripmine',
          pos: p.pos,
          radius: p.proximityRadius || 3.2,
          ownerId: p.ownerId,
          team: p.team
        });
      }
    }
    return hazards;
  }

  function getActiveVisualFeedback(peek) {
    var snap = {
      hitmarkers: _feedback.hitmarkers.slice(),
      damageNumbers: _feedback.damageNumbers.slice(),
      killfeed: _feedback.killfeed.slice(),
      damageIndicators: _feedback.damageIndicators.slice(),
      screenFlash: {
        timer: _feedback.screenFlash.timer,
        duration: _feedback.screenFlash.duration,
        intensity: _feedback.screenFlash.intensity,
        color: _feedback.screenFlash.color
      },
      burnOverlay: _feedback.burnOverlay,
      freezeOverlay: _feedback.freezeOverlay,
      blindIntensity: _feedback.blindIntensity,
      deflectActive: _feedback.deflectActive,
      medkitProgress: _feedback.medkitProgress,
      bowCharge: _feedback.bowCharge,
      spinUp: _feedback.spinUp,
      heat: _feedback.heat,
      overheated: _feedback.overheated,
      reloading: _feedback.reloading,
      reloadProgress: _feedback.reloadProgress,
      scoped: _feedback.scoped,
      zoomLevel: _feedback.zoomLevel
    };

    if (!peek) {
      _feedback.hitmarkers.length = 0;
      _feedback.damageNumbers.length = 0;
      _feedback.killfeed.length = 0;
      _feedback.damageIndicators.length = 0;
    }
    return snap;
  }

  function playRemoteFireEffect(data, scene) {
    if (!data || !data.origin || !data.dir) return;
    if (scene && !_scene) _scene = scene;
    var wDef = getWeaponDef(data.weaponId);
    if (Rivals.Audio && typeof Rivals.Audio.playGunshot === 'function') {
      Rivals.Audio.playGunshot(data.weaponId, false);
    }
    if (wDef && wDef.slot === 'melee') {
      spawnSlashArcVfx(data.origin, data.dir, wDef.color ? parseInt(String(wDef.color).replace('#', ''), 16) : 0xe2e8f0, (wDef.range || 2.8) * 0.75);
      return;
    }
    if (wDef && wDef.delivery === 'hitscan') {
      var dirs = Array.isArray(data.pelletDirs) && data.pelletDirs.length > 0 ? data.pelletDirs : [data.dir];
      var color = wDef.color ? parseInt(String(wDef.color).replace('#', ''), 16) : 0xfef08a;
      var dist = Math.min(wDef.range || 80, 60);
      for (var i = 0; i < dirs.length; i++) {
        var d = dirs[i];
        spawnTracerVfx(data.origin, {
          x: data.origin.x + d.x * dist,
          y: data.origin.y + d.y * dist,
          z: data.origin.z + d.z * dist
        }, color, wDef.beam ? 0.032 : 0.014, 0.08);
      }
    }
  }

  Rivals.Combat = {
    init: init,
    resetRound: resetRound,
    update: update,
    handleLocalInput: handleLocalInput,
    spawnRemoteProjectile: spawnRemoteProjectile,
    handleRemoteDetonate: handleRemoteDetonate,
    playRemoteFireEffect: playRemoteFireEffect,
    renderTrajectoryPreview: renderTrajectoryPreview,
    getSmokeClouds: getSmokeClouds,
    getHazards: getHazards,
    getActiveHazards: getHazards,
    getActiveVisualFeedback: getActiveVisualFeedback,
    detonatePlayerSatchels: detonatePlayerSatchels
  };
})(typeof window !== 'undefined' ? window : globalThis);
