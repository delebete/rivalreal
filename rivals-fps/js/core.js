(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var Config = {
    TICK_RATE: 60,
    SUBSTEPS: 2,
    FIXED_DT: 1 / 60,
    SUBSTEP_DT: 1 / 120,
    MAX_HP: 150,
    ROUNDS_TO_WIN: 5,
    LOADOUT_TIME: 10,
    COMBAT_TIME: 90,
    ROUND_END_TIME: 3,
    BAN_TIME: 12,
    GRAVITY: 30,
    PLAYER_RADIUS: 0.45,
    STAND_HEIGHT: 1.8,
    CROUCH_HEIGHT: 1.05,
    EYE_STAND: 1.62,
    EYE_CROUCH: 0.92,
    HEAD_RADIUS: 0.24,
    OVERTIME_START_TIME: 15,
    HAZARD_DPS: 18,
    SETTINGS_STORAGE_KEY: 'rivals_fps_settings_v1'
  };

  var _uidCounter = 0;

  function deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      var arr = new Array(obj.length);
      for (var i = 0; i < obj.length; i++) {
        arr[i] = deepClone(obj[i]);
      }
      return arr;
    }
    var out = {};
    var keys = Object.keys(obj);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      out[k] = deepClone(obj[k]);
    }
    return out;
  }

  function clamp(val, min, max) {
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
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

  function lerpAngle(a, b, t) {
    return normalizeAngle(a + angleDiff(a, b) * t);
  }

  function degToRad(deg) {
    return deg * (Math.PI / 180);
  }

  function radToDeg(rad) {
    return rad * (180 / Math.PI);
  }

  function vec3(x, y, z) {
    return { x: x || 0, y: y || 0, z: z || 0 };
  }

  function vec3Clone(v) {
    return { x: v.x, y: v.y, z: v.z };
  }

  function vec3Copy(dst, src) {
    dst.x = src.x;
    dst.y = src.y;
    dst.z = src.z;
    return dst;
  }

  function vec3Set(dst, x, y, z) {
    dst.x = x;
    dst.y = y;
    dst.z = z;
    return dst;
  }

  function vec3Add(a, b) {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  }

  function vec3Sub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  }

  function vec3Scale(v, s) {
    return { x: v.x * s, y: v.y * s, z: v.z * s };
  }

  function vec3Dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function vec3Cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }

  function vec3LenSq(v) {
    return v.x * v.x + v.y * v.y + v.z * v.z;
  }

  function vec3Len(v) {
    return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  }

  function vec3DistSq(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    var dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
  }

  function vec3Dist(a, b) {
    return Math.sqrt(vec3DistSq(a, b));
  }

  function vec3Normalize(v) {
    var len = vec3Len(v);
    if (len < 1e-8) return { x: 0, y: 0, z: 0 };
    var inv = 1 / len;
    return { x: v.x * inv, y: v.y * inv, z: v.z * inv };
  }

  function vec3Lerp(a, b, t) {
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t
    };
  }

  vec3.create = vec3;
  vec3.clone = vec3Clone;
  vec3.copy = vec3Copy;
  vec3.set = vec3Set;
  vec3.add = vec3Add;
  vec3.sub = vec3Sub;
  vec3.scale = vec3Scale;
  vec3.dot = vec3Dot;
  vec3.cross = vec3Cross;
  vec3.lenSq = vec3LenSq;
  vec3.len = vec3Len;
  vec3.distSq = vec3DistSq;
  vec3.dist = vec3Dist;
  vec3.normalize = vec3Normalize;
  vec3.lerp = vec3Lerp;

  function aabbOverlap(a, b) {
    return (
      a.minX < b.maxX &&
      a.maxX > b.minX &&
      a.minY < b.maxY &&
      a.maxY > b.minY &&
      a.minZ < b.maxZ &&
      a.maxZ > b.minZ
    );
  }

  function pointInAabb(p, box) {
    return (
      p.x >= box.minX &&
      p.x <= box.maxX &&
      p.y >= box.minY &&
      p.y <= box.maxY &&
      p.z >= box.minZ &&
      p.z <= box.maxZ
    );
  }

  function generateRoomCode() {
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var code = 'RIVALS-';
    for (var i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  function uid(prefix) {
    _uidCounter += 1;
    return (prefix || 'id') + '_' + _uidCounter + '_' + Math.floor(Math.random() * 10000).toString(36);
  }

  function formatTime(seconds) {
    var s = Math.max(0, Math.ceil(seconds || 0));
    var mins = Math.floor(s / 60);
    var secs = s % 60;
    return mins + ':' + (secs < 10 ? '0' : '') + secs;
  }

  function getPlayerHeight(player) {
    return player && player.crouching ? Config.CROUCH_HEIGHT : Config.STAND_HEIGHT;
  }

  function getEyeHeight(player) {
    if (!player) return Config.EYE_STAND;
    if (typeof player.cameraHeight === 'number') return player.cameraHeight;
    return player.crouching ? Config.EYE_CROUCH : Config.EYE_STAND;
  }

  function getPlayerAABB(player) {
    var h = getPlayerHeight(player);
    var r = Config.PLAYER_RADIUS;
    return {
      minX: player.pos.x - r,
      minY: player.pos.y,
      minZ: player.pos.z - r,
      maxX: player.pos.x + r,
      maxY: player.pos.y + h,
      maxZ: player.pos.z + r
    };
  }

  function getForwardXZ(yaw) {
    return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
  }

  function getRightXZ(yaw) {
    return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  }

  function getAimDir(yaw, pitch) {
    var cp = Math.cos(pitch);
    return {
      x: -Math.sin(yaw) * cp,
      y: Math.sin(pitch),
      z: -Math.cos(yaw) * cp
    };
  }

  function initWeaponAmmoForPlayer(player) {
    if (!player) return;
    player.ammo = player.ammo || {};
    var weapons = Rivals.WEAPONS || {};
    var loadout = player.loadout || {};
    var slots = ['primary', 'secondary', 'melee', 'utility'];

    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var weaponId = loadout[slot];
      if (!weaponId) continue;
      var def = weapons[weaponId];
      if (!def) continue;

      if (slot === 'utility') {
        var charges = typeof def.charges === 'number' ? def.charges : 1;
        player.utilityState = {
          charges: charges,
          maxCharges: charges,
          cooldown: 0,
          cooking: false,
          cookTimer: 0,
          channeling: false,
          channelTimer: 0
        };
        player.ammo[weaponId] = {
          mag: charges,
          maxMag: charges,
          reserve: 0,
          maxReserve: 0,
          infiniteAmmo: false,
          heat: 0,
          overheated: false,
          reloading: false,
          reloadTimer: 0,
          reloadDuration: 0
        };
      } else if (slot === 'melee') {
        player.ammo[weaponId] = {
          mag: 0,
          maxMag: 0,
          reserve: 0,
          maxReserve: 0,
          infiniteAmmo: true,
          heat: 0,
          overheated: false,
          reloading: false,
          reloadTimer: 0,
          reloadDuration: 0
        };
      } else {
        var isInfinite = Boolean(def.infiniteAmmo || def.noReload || def.heatBased);
        var magSize = typeof def.magSize === 'number' ? def.magSize : (isInfinite ? 100 : 12);
        var reserve = typeof def.reserveAmmo === 'number' ? def.reserveAmmo : (isInfinite ? 0 : magSize * 4);
        player.ammo[weaponId] = {
          mag: magSize,
          maxMag: magSize,
          reserve: reserve,
          maxReserve: reserve,
          infiniteAmmo: isInfinite,
          heat: 0,
          overheated: false,
          reloading: false,
          reloadTimer: 0,
          reloadDuration: typeof def.reloadTime === 'number' ? def.reloadTime : 1.5
        };
      }
    }

    if (player.weaponState) {
      player.weaponState.fireCooldown = 0;
      player.weaponState.burstRemaining = 0;
      player.weaponState.burstTimer = 0;
      player.weaponState.bowCharge = 0;
      player.weaponState.chargingBow = false;
      player.weaponState.spinUp = 0;
      player.weaponState.spinning = false;
      player.weaponState.deflectTimer = 0;
      player.weaponState.dashCooldown = 0;
      player.weaponState.slamCooldown = 0;
      player.weaponState.wallCooldown = 0;
      player.weaponState.inspectTimer = 0;
      player.weaponState.attackAnimTimer = 0;
      player.weaponState.scoped = false;
      player.weaponState.zoomLevel = 1;
    }
  }

  var Utils = {
    clamp: clamp,
    lerp: lerp,
    lerpAngle: lerpAngle,
    normalizeAngle: normalizeAngle,
    angleDiff: angleDiff,
    degToRad: degToRad,
    radToDeg: radToDeg,
    deepClone: deepClone,
    vec3: vec3,
    Vec3: vec3,
    vec3Clone: vec3Clone,
    vec3Copy: vec3Copy,
    vec3Set: vec3Set,
    vec3Add: vec3Add,
    vec3Sub: vec3Sub,
    vec3Scale: vec3Scale,
    vec3Dot: vec3Dot,
    vec3Cross: vec3Cross,
    vec3LenSq: vec3LenSq,
    vec3Len: vec3Len,
    vec3DistSq: vec3DistSq,
    vec3Dist: vec3Dist,
    vec3Normalize: vec3Normalize,
    vec3Lerp: vec3Lerp,
    aabbOverlap: aabbOverlap,
    pointInAabb: pointInAabb,
    generateRoomCode: generateRoomCode,
    uid: uid,
    formatTime: formatTime,
    getPlayerHeight: getPlayerHeight,
    getEyeHeight: getEyeHeight,
    getPlayerAABB: getPlayerAABB,
    getForwardXZ: getForwardXZ,
    getRightXZ: getRightXZ,
    getAimDir: getAimDir,
    initWeaponAmmoForPlayer: initWeaponAmmoForPlayer
  };

  var DEFAULT_SETTINGS = {
    binds: {
      forward: 'KeyW',
      backward: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      jump: 'Space',
      jumpAlt: 'MouseWheelDown',
      sprint: 'ShiftLeft',
      crouch: 'KeyC',
      crouchAlt: 'ControlLeft',
      fire: 'Mouse0',
      altFire: 'Mouse2',
      reload: 'KeyR',
      slot1: 'Digit1',
      slot2: 'Digit2',
      slot3: 'Digit3',
      slot4: 'Digit4',
      quickSwitch: 'KeyQ',
      quickMelee: 'KeyF',
      quickMeleeAlt: 'KeyV',
      quickUtility: 'KeyG',
      inspect: 'KeyT',
      scoreboard: 'Tab'
    },
    sensitivity: 1.0,
    adsMultiplier: 0.65,
    invertY: false,
    sprintMode: 'hold',
    crouchMode: 'hold',
    autoSprint: false,
    crosshair: {
      style: 'cross',
      color: '#00ff88',
      size: 8,
      thickness: 2,
      gap: 4,
      centerDot: true,
      dynamicSpread: true
    },
    fov: 95,
    viewmodelPos: 'right',
    damageNumbers: 'floating',
    hitmarkers: true,
    showStats: true,
    shadowQuality: 'high',
    masterVolume: 0.7,
    playerName: 'Player'
  };

  function sanitizeSettings(raw) {
    var base = deepClone(DEFAULT_SETTINGS);
    if (!raw || typeof raw !== 'object') return base;

    if (raw.binds && typeof raw.binds === 'object') {
      var bindKeys = Object.keys(base.binds);
      for (var i = 0; i < bindKeys.length; i++) {
        var bk = bindKeys[i];
        if (typeof raw.binds[bk] === 'string' && raw.binds[bk].length > 0) {
          base.binds[bk] = raw.binds[bk];
        }
      }
    }

    if (typeof raw.sensitivity === 'number' && !isNaN(raw.sensitivity)) {
      base.sensitivity = clamp(raw.sensitivity, 0.1, 5.0);
    }
    if (typeof raw.adsMultiplier === 'number' && !isNaN(raw.adsMultiplier)) {
      base.adsMultiplier = clamp(raw.adsMultiplier, 0.2, 2.0);
    }
    if (typeof raw.invertY === 'boolean') base.invertY = raw.invertY;

    if (raw.sprintMode === 'hold' || raw.sprintMode === 'toggle') {
      base.sprintMode = raw.sprintMode;
    }
    if (raw.crouchMode === 'hold' || raw.crouchMode === 'toggle') {
      base.crouchMode = raw.crouchMode;
    }
    if (typeof raw.autoSprint === 'boolean') base.autoSprint = raw.autoSprint;

    if (raw.crosshair && typeof raw.crosshair === 'object') {
      var ch = raw.crosshair;
      if (ch.style === 'cross' || ch.style === 'dot' || ch.style === 'circle' || ch.style === 'tshape') {
        base.crosshair.style = ch.style;
      }
      if (typeof ch.color === 'string' && ch.color.length > 0) {
        base.crosshair.color = ch.color;
      }
      if (typeof ch.size === 'number' && !isNaN(ch.size)) {
        base.crosshair.size = clamp(ch.size, 2, 32);
      }
      if (typeof ch.thickness === 'number' && !isNaN(ch.thickness)) {
        base.crosshair.thickness = clamp(ch.thickness, 1, 8);
      }
      if (typeof ch.gap === 'number' && !isNaN(ch.gap)) {
        base.crosshair.gap = clamp(ch.gap, 0, 24);
      }
      if (typeof ch.centerDot === 'boolean') base.crosshair.centerDot = ch.centerDot;
      if (typeof ch.dynamicSpread === 'boolean') base.crosshair.dynamicSpread = ch.dynamicSpread;
    }

    if (typeof raw.fov === 'number' && !isNaN(raw.fov)) {
      base.fov = clamp(raw.fov, 70, 120);
    }
    if (raw.viewmodelPos === 'right' || raw.viewmodelPos === 'left' || raw.viewmodelPos === 'hidden') {
      base.viewmodelPos = raw.viewmodelPos;
    }
    if (raw.damageNumbers === 'floating' || raw.damageNumbers === 'stacked' || raw.damageNumbers === 'off') {
      base.damageNumbers = raw.damageNumbers;
    }
    if (typeof raw.hitmarkers === 'boolean') base.hitmarkers = raw.hitmarkers;
    if (typeof raw.showStats === 'boolean') base.showStats = raw.showStats;
    if (raw.shadowQuality === 'off' || raw.shadowQuality === 'low' || raw.shadowQuality === 'high') {
      base.shadowQuality = raw.shadowQuality;
    }
    if (typeof raw.masterVolume === 'number' && !isNaN(raw.masterVolume)) {
      base.masterVolume = clamp(raw.masterVolume, 0, 1);
    }
    if (typeof raw.playerName === 'string' && raw.playerName.trim().length > 0) {
      base.playerName = raw.playerName.trim().slice(0, 20);
    }

    return base;
  }

  function hasLocalStorage() {
    try {
      return typeof global.localStorage !== 'undefined' && global.localStorage !== null;
    } catch (e) {
      return false;
    }
  }

  var Settings = {
    current: deepClone(DEFAULT_SETTINGS),

    getDefaults: function () {
      return deepClone(DEFAULT_SETTINGS);
    },

    get: function () {
      return this.current;
    },

    loadSettings: function () {
      var loaded = null;
      if (hasLocalStorage()) {
        try {
          var raw = global.localStorage.getItem(Config.SETTINGS_STORAGE_KEY);
          if (raw) {
            loaded = JSON.parse(raw);
          }
        } catch (e) {
          loaded = null;
        }
      }
      this.current = sanitizeSettings(loaded);
      return this.current;
    },

    saveSettings: function (nextSettings) {
      if (nextSettings) {
        this.current = sanitizeSettings(nextSettings);
      } else {
        this.current = sanitizeSettings(this.current);
      }
      if (hasLocalStorage()) {
        try {
          global.localStorage.setItem(
            Config.SETTINGS_STORAGE_KEY,
            JSON.stringify(this.current)
          );
        } catch (e) {
          // Ignore storage quota or privacy-mode errors
        }
      }
      return this.current;
    },

    resetSettings: function () {
      this.current = deepClone(DEFAULT_SETTINGS);
      if (hasLocalStorage()) {
        try {
          global.localStorage.setItem(
            Config.SETTINGS_STORAGE_KEY,
            JSON.stringify(this.current)
          );
        } catch (e) {
          // Ignore storage errors
        }
      }
      return this.current;
    }
  };

  Settings.loadSettings();

  function createPlayerState(opts) {
    opts = opts || {};
    var loadout = opts.loadout || {};
    return {
      id: opts.id || uid('player'),
      name: opts.name || 'Player',
      team: opts.team === 'red' ? 'red' : 'blue',
      isLocal: Boolean(opts.isLocal),
      isBot: Boolean(opts.isBot),
      botDifficulty: opts.botDifficulty || 'medium',
      peerId: opts.peerId !== undefined ? opts.peerId : null,
      loadout: {
        primary: loadout.primary || 'assault_rifle',
        secondary: loadout.secondary || 'handgun',
        melee: loadout.melee || 'knife',
        utility: loadout.utility || 'grenade'
      },
      activeSlot: 'primary',
      lastCombatSlot: 'primary',
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      onGround: false,
      crouching: false,
      sliding: false,
      slideTimer: 0,
      slideDir: { x: 0, z: 0 },
      sprinting: false,
      airJumpsLeft: 0,
      cameraHeight: Config.EYE_STAND,
      cameraRoll: 0,
      fovKick: 0,
      stepAccum: 0,
      hp: Config.MAX_HP,
      maxHp: Config.MAX_HP,
      alive: true,
      kills: 0,
      deaths: 0,
      assists: 0,
      damageDealt: 0,
      ammo: {},
      utilityState: {
        charges: 1,
        maxCharges: 1,
        cooldown: 0,
        cooking: false,
        cookTimer: 0,
        channeling: false,
        channelTimer: 0
      },
      weaponState: {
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
      },
      status: {
        frozenTimer: 0,
        burnTimer: 0,
        burnDps: 0,
        burnAttackerId: null,
        blindTimer: 0,
        blindIntensity: 0,
        lastDamagedTime: -999
      },
      snapshotBuffer: []
    };
  }

  function createMatchState(opts) {
    opts = opts || {};
    return {
      phase: opts.phase || 'LOBBY',
      mode: opts.mode || 'solo',
      roomCode: opts.roomCode || '',
      mapId: opts.mapId || 'arena',
      format: opts.format || '1v1',
      botDifficulty: opts.botDifficulty || 'medium',
      banPhaseEnabled: Boolean(opts.banPhaseEnabled),
      fillWithBots: opts.fillWithBots !== undefined ? Boolean(opts.fillWithBots) : true,
      roundNumber: 0,
      roundsToWin: Config.ROUNDS_TO_WIN,
      scores: { blue: 0, red: 0 },
      phaseTimer: 0,
      elapsedCombatTime: 0,
      overtimeActive: false,
      hazardRadius: 999,
      bannedWeapons: [],
      banPicks: { blue: null, red: null },
      players: [],
      readyPlayers: {},
      winnerTeam: null,
      roundWinner: null,
      roundWinReason: '',
      mvpPlayerId: null,
      killFeed: []
    };
  }

  Rivals.Config = Config;
  Rivals.Utils = Utils;
  Rivals.Settings = Settings;
  Rivals.createPlayerState = createPlayerState;
  Rivals.createMatchState = createMatchState;
})(typeof window !== 'undefined' ? window : globalThis);
