(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var PEER_CONFIG = {
    debug: 1,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
      ]
    }
  };

  var MAX_PEERS = 7; // Host + 7 peers = 8 players max (up to 4v4)
  var SEND_INTERVAL_SEC = 1 / 25; // 25Hz
  var INTERP_DELAY_MS = 80;
  var MAX_SNAPSHOT_BUFFER = 24;
  var MAX_EXTRAPOLATE_MS = 120;
  var HISTORY_RETENTION_MS = 700;
  var PING_INTERVAL_MS = 1000;
  var CONNECT_TIMEOUT_MS = 15000;

  var RELAY_PACKET_TYPES = {
    BAN_PICK: true,
    LOADOUT_LOCK: true,
    FIRE_SHOT: true,
    SPAWN_PROJECTILE: true,
    DETONATE: true,
    WALL_SPAWN: true,
    PAD_SPAWN: true
  };

  var HOST_BROADCAST_TYPES = {
    LOBBY_SYNC: true,
    DAMAGE_APPLIED: true,
    PLAYER_DIED: true,
    ROUND_START: true,
    ROUND_END: true,
    MATCH_END: true
  };

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function round2(v) {
    return Math.round((v || 0) * 100) / 100;
  }

  function round3(v) {
    return Math.round((v || 0) * 1000) / 1000;
  }

  function round4(v) {
    return Math.round((v || 0) * 10000) / 10000;
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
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

  function lerpAngle(a, b, t) {
    return normalizeAngle(a + normalizeAngle(b - a) * t);
  }

  function dist3(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    var dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  function distPointToSegment3(p, a, b) {
    var abx = b.x - a.x;
    var aby = b.y - a.y;
    var abz = b.z - a.z;
    var lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-8) {
      return dist3(p, a);
    }
    var apx = p.x - a.x;
    var apy = p.y - a.y;
    var apz = p.z - a.z;
    var t = clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1);
    var cx = a.x + abx * t;
    var cy = a.y + aby * t;
    var cz = a.z + abz * t;
    var dx = p.x - cx;
    var dy = p.y - cy;
    var dz = p.z - cz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  function generateRoomCode() {
    if (Rivals.Utils && typeof Rivals.Utils.generateRoomCode === 'function') {
      return Rivals.Utils.generateRoomCode();
    }
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var code = 'RIVALS-';
    for (var i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  function normalizeRoomCode(rawCode) {
    var s = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!s) return '';
    if (s.indexOf('RIVALS-') === 0) return s;
    s = s.replace(/^RIVALS/, '').replace(/^-+/, '');
    return 'RIVALS-' + s;
  }

  function formatTeamSize(format) {
    if (format === '4v4') return 4;
    if (format === '3v3') return 3;
    if (format === '2v2') return 2;
    return 1;
  }

  function sanitizeName(name) {
    var s = String(name || 'Player').trim();
    return s ? s.slice(0, 20) : 'Player';
  }

  function createDefaultLobbyState(roomCode, hostName, options) {
    options = options || {};
    var format = options.format || '1v1';
    var teamSize = formatTeamSize(format);
    return {
      roomCode: roomCode || '',
      hostId: 'host',
      mapId: options.mapId || 'arena',
      format: format,
      teamSize: teamSize,
      botCount: typeof options.botCount === 'number' ? options.botCount : Math.max(0, teamSize * 2 - 1),
      botDifficulty: options.botDifficulty || 'medium',
      banPhaseEnabled: Boolean(options.banPhaseEnabled !== undefined ? options.banPhaseEnabled : options.banPhase),
      banPhase: Boolean(options.banPhaseEnabled !== undefined ? options.banPhaseEnabled : options.banPhase),
      fillWithBots: options.fillWithBots !== undefined ? Boolean(options.fillWithBots) : true,
      phase: 'LOBBY',
      scores: { blue: 0, red: 0 },
      bannedWeapons: [],
      players: [
        {
          id: 'host',
          peerId: 'host',
          name: sanitizeName(hostName),
          team: 'blue',
          isHost: true,
          ready: false,
          pingMs: 0,
          loadout: null
        }
      ]
    };
  }

  function serializePlayerSnapshot(p) {
    var slot = p.activeSlot || 'primary';
    var weaponId = (p.loadout && p.loadout[slot]) ? p.loadout[slot] : null;
    return {
      id: p.id,
      name: p.name,
      team: p.team === 'red' ? 'red' : 'blue',
      isBot: Boolean(p.isBot),
      pos: {
        x: round3(p.pos ? p.pos.x : 0),
        y: round3(p.pos ? p.pos.y : 0),
        z: round3(p.pos ? p.pos.z : 0)
      },
      vel: {
        x: round3(p.vel ? p.vel.x : 0),
        y: round3(p.vel ? p.vel.y : 0),
        z: round3(p.vel ? p.vel.z : 0)
      },
      yaw: round4(p.yaw || 0),
      pitch: round4(p.pitch || 0),
      crouching: Boolean(p.crouching),
      sliding: Boolean(p.sliding),
      sprinting: Boolean(p.sprinting),
      onGround: Boolean(p.onGround),
      cameraHeight: round3(typeof p.cameraHeight === 'number' ? p.cameraHeight : 1.62),
      activeSlot: slot,
      weaponId: weaponId,
      loadout: p.loadout ? {
        primary: p.loadout.primary,
        secondary: p.loadout.secondary,
        melee: p.loadout.melee,
        utility: p.loadout.utility
      } : null,
      hp: Math.max(0, Math.round((p.hp || 0) * 10) / 10),
      maxHp: p.maxHp || 150,
      alive: Boolean(p.alive),
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      assists: p.assists || 0,
      damageDealt: Math.round(p.damageDealt || 0),
      status: {
        frozenTimer: p.status ? round2(p.status.frozenTimer) : 0,
        burnTimer: p.status ? round2(p.status.burnTimer) : 0,
        blindTimer: p.status ? round2(p.status.blindTimer) : 0,
        blindIntensity: p.status ? round2(p.status.blindIntensity) : 0
      },
      deflectTimer: p.weaponState ? round2(p.weaponState.deflectTimer) : 0,
      attackAnimTimer: p.weaponState ? round2(p.weaponState.attackAnimTimer) : 0,
      scoped: p.weaponState ? Boolean(p.weaponState.scoped) : false,
      chargingBow: p.weaponState ? Boolean(p.weaponState.chargingBow) : false,
      bowCharge: p.weaponState ? round2(p.weaponState.bowCharge) : 0,
      channeling: p.utilityState ? Boolean(p.utilityState.channeling) : false
    };
  }

  var Network = {
    mode: 'idle', // 'idle' | 'solo' | 'host' | 'client'
    isHost: false,
    isClient: false,
    isSolo: false,
    isOnline: false,
    isAuthority: false,
    roomCode: null,
    localPeerId: null,
    localPlayerId: 'local',
    localPlayerName: 'Player',
    pingMs: 0,
    status: 'Idle',
    lobbyState: null,
    autoProcessHitClaims: true,

    _peer: null,
    _hostConn: null,
    _peers: Object.create(null), // peerId -> { conn, peerId, name, team, pingMs, joinedAt }
    _listeners: Object.create(null),
    _sendAccum: 0,
    _snapshotSeq: 0,
    _clientSeq: 0,
    _pingTimer: null,
    _connectTimer: null,
    _intentionalClose: false,
    _rejected: false,
    _hostAttempt: 0,
    _simContext: { matchState: null, players: null, mapData: null },
    _posHistory: Object.create(null), // playerId -> [{ time, pos, crouching, alive }]
    _remoteBuffers: Object.create(null), // playerId -> snapshot[]
    _clockOffsetMs: null,
    _lastClockSampleTime: 0,
    _lastSnapshot: null,

    on: function (event, fn) {
      if (typeof fn !== 'function') return function () {};
      var key = String(event || '').toLowerCase();
      if (!this._listeners[key]) {
        this._listeners[key] = [];
      }
      this._listeners[key].push(fn);
      var self = this;
      return function unsubscribe() {
        self.off(key, fn);
      };
    },

    once: function (event, fn) {
      if (typeof fn !== 'function') return function () {};
      var self = this;
      var unsub = this.on(event, function wrapper() {
        unsub();
        fn.apply(null, arguments);
      });
      return unsub;
    },

    off: function (event, fn) {
      var key = String(event || '').toLowerCase();
      var list = this._listeners[key];
      if (!list) return;
      if (!fn) {
        delete this._listeners[key];
        return;
      }
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] === fn) {
          list.splice(i, 1);
        }
      }
    },

    _emit: function (event) {
      var key = String(event || '').toLowerCase();
      var list = this._listeners[key];
      if (!list || list.length === 0) return;
      var args = Array.prototype.slice.call(arguments, 1);
      var copy = list.slice();
      for (var i = 0; i < copy.length; i++) {
        try {
          copy[i].apply(null, args);
        } catch (err) {
          if (typeof console !== 'undefined' && console.error) {
            console.error('[Rivals.Network] Listener error on "' + key + '":', err);
          }
        }
      }
    },

    _setStatus: function (statusText, detail) {
      this.status = statusText;
      this._emit('status', statusText, detail);
    },

    _syncRoleFlags: function (mode) {
      this.mode = mode;
      this.isHost = mode === 'host';
      this.isClient = mode === 'client';
      this.isSolo = mode === 'solo';
      this.isOnline = mode === 'host' || mode === 'client';
      this.isAuthority = mode === 'host' || mode === 'solo';
    },

    setSimulationContext: function (ctx) {
      ctx = ctx || {};
      if (ctx.matchState !== undefined) this._simContext.matchState = ctx.matchState;
      if (ctx.players !== undefined) this._simContext.players = ctx.players;
      if (ctx.mapData !== undefined) this._simContext.mapData = ctx.mapData;
    },

    setAutoHitValidation: function (enabled) {
      this.autoProcessHitClaims = Boolean(enabled);
    },

    getConnectedPeers: function () {
      var out = [];
      var keys = Object.keys(this._peers);
      for (var i = 0; i < keys.length; i++) {
        out.push(this._peers[keys[i]]);
      }
      return out;
    },

    getLobbyState: function () {
      return this.lobbyState;
    },

    startSolo: function (playerName, options) {
      this.disconnect(true);
      this._syncRoleFlags('solo');
      this.localPlayerName = sanitizeName(playerName);
      this.localPlayerId = 'local';
      this.localPeerId = null;
      this.roomCode = null;
      this.pingMs = 0;
      this.lobbyState = createDefaultLobbyState('', this.localPlayerName, options);
      this.lobbyState.hostId = 'local';
      this.lobbyState.players[0].id = 'local';
      this.lobbyState.players[0].peerId = null;
      this._setStatus('Solo Mode');
      this._emit('lobby_sync', this.lobbyState);
      this._emit('connected', {
        mode: 'solo',
        roomCode: null,
        localPlayerId: this.localPlayerId,
        lobbyState: this.lobbyState
      });
      return this.lobbyState;
    },

    hostMatch: function (playerName, options) {
      options = options || {};
      this.disconnect(true);
      this._intentionalClose = false;
      this._rejected = false;
      this._hostAttempt = 0;
      this._syncRoleFlags('host');
      this.localPlayerName = sanitizeName(playerName);
      this.localPlayerId = 'host';
      this.pingMs = 0;

      if (typeof global.Peer !== 'function') {
        this._setStatus('Connection Error', 'PeerJS library not loaded');
        this._emit('error', new Error('PeerJS global Peer is not available'));
        return null;
      }

      var code = normalizeRoomCode(options.roomCode) || generateRoomCode();
      this.roomCode = code;
      this.lobbyState = createDefaultLobbyState(code, this.localPlayerName, options);
      this._setStatus('Connecting...');
      this._openHostPeer(code, options);
      return code;
    },

    _openHostPeer: function (code, options) {
      var self = this;
      this.roomCode = code;
      if (this.lobbyState) {
        this.lobbyState.roomCode = code;
      }

      var peer;
      try {
        peer = new global.Peer(code, PEER_CONFIG);
      } catch (err) {
        this._setStatus('Connection Error', err.message);
        this._emit('error', err);
        return;
      }

      this._peer = peer;

      peer.on('open', function (id) {
        if (self._peer !== peer) return;
        self.localPeerId = id;
        self.roomCode = id;
        if (self.lobbyState) {
          self.lobbyState.roomCode = id;
        }
        self._setStatus('Hosting', { roomCode: id });
        self._emit('host_ready', {
          roomCode: id,
          peerId: id,
          lobbyState: self.lobbyState
        });
        self._emit('lobby_sync', self.lobbyState);
      });

      peer.on('connection', function (conn) {
        if (self._peer !== peer) return;
        self._handleIncomingClientConnection(conn);
      });

      peer.on('disconnected', function () {
        if (self._peer !== peer || self._intentionalClose) return;
        try {
          peer.reconnect();
        } catch (e) {
          // Ignore if already destroyed
        }
      });

      peer.on('error', function (err) {
        if (self._peer !== peer) return;
        if (err && err.type === 'unavailable-id' && self._hostAttempt < 3 && !options.roomCode) {
          self._hostAttempt += 1;
          try {
            peer.destroy();
          } catch (e) {}
          var retryCode = generateRoomCode();
          self._openHostPeer(retryCode, options);
          return;
        }
        self._setStatus('Connection Error', err && (err.message || err.type));
        self._emit('error', err);
      });
    },

    _handleIncomingClientConnection: function (conn) {
      var self = this;
      var peerId = conn.peer;

      function rejectFull() {
        var sendReject = function () {
          try {
            conn.send({ type: 'REJECT', reason: 'Room Full' });
          } catch (e) {}
          setTimeout(function () {
            try {
              conn.close();
            } catch (e) {}
          }, 150);
        };
        if (conn.open) {
          sendReject();
        } else {
          conn.on('open', sendReject);
        }
      }

      var currentPeerCount = Object.keys(this._peers).length;
      if (currentPeerCount >= MAX_PEERS) {
        rejectFull();
        return;
      }

      // Reserve slot immediately so concurrent joins cannot bypass MAX_PEERS
      var blueCount = 0;
      var redCount = 0;
      if (this.lobbyState && this.lobbyState.players) {
        for (var i = 0; i < this.lobbyState.players.length; i++) {
          if (this.lobbyState.players[i].team === 'red') redCount++;
          else blueCount++;
        }
      }
      var assignedTeam = redCount <= blueCount ? 'red' : 'blue';
      var initialName = sanitizeName(
        (conn.metadata && conn.metadata.name) ? conn.metadata.name : ('Player ' + (currentPeerCount + 2))
      );

      var peerEntry = {
        conn: conn,
        peerId: peerId,
        name: initialName,
        team: assignedTeam,
        pingMs: 0,
        joinedAt: Date.now(),
        handshakeDone: false
      };
      this._peers[peerId] = peerEntry;

      var finalized = false;

      function finalizeHandshake(nameFromHello) {
        if (finalized) return;
        finalized = true;
        if (nameFromHello) {
          peerEntry.name = sanitizeName(nameFromHello);
        }
        peerEntry.handshakeDone = true;

        if (self.lobbyState) {
          var existing = null;
          for (var j = 0; j < self.lobbyState.players.length; j++) {
            if (self.lobbyState.players[j].id === peerId) {
              existing = self.lobbyState.players[j];
              break;
            }
          }
          if (!existing) {
            existing = {
              id: peerId,
              peerId: peerId,
              name: peerEntry.name,
              team: peerEntry.team,
              isHost: false,
              ready: false,
              pingMs: 0,
              loadout: null
            };
            self.lobbyState.players.push(existing);
          } else {
            existing.name = peerEntry.name;
          }
        }

        self._sendToConn(conn, {
          type: 'HANDSHAKE_ACK',
          roomCode: self.roomCode,
          peerId: peerId,
          playerId: peerId,
          lobbyState: self.lobbyState
        });

        self._emit('peer_joined', {
          id: peerId,
          peerId: peerId,
          name: peerEntry.name,
          team: peerEntry.team
        });

        self.broadcastLobbySync();
      }

      conn.on('open', function () {
        if (self._peers[peerId] !== peerEntry) return;
        // Wait briefly for HELLO packet with explicit playerName, fallback if not sent
        setTimeout(function () {
          if (!finalized && self._peers[peerId] === peerEntry && conn.open) {
            finalizeHandshake(initialName);
          }
        }, 400);
      });

      conn.on('data', function (data) {
        if (!data || typeof data !== 'object') return;
        if (data.type === 'HELLO') {
          finalizeHandshake(data.name);
          return;
        }
        if (!finalized) {
          finalizeHandshake(initialName);
        }
        self._onHostReceivePacket(peerId, data);
      });

      conn.on('close', function () {
        self._removeHostPeer(peerId);
      });

      conn.on('error', function () {
        self._removeHostPeer(peerId);
      });
    },

    _removeHostPeer: function (peerId) {
      var entry = this._peers[peerId];
      if (!entry) return;
      delete this._peers[peerId];

      if (this.lobbyState && this.lobbyState.players) {
        for (var i = this.lobbyState.players.length - 1; i >= 0; i--) {
          if (this.lobbyState.players[i].id === peerId || this.lobbyState.players[i].peerId === peerId) {
            this.lobbyState.players.splice(i, 1);
          }
        }
      }

      this._emit('peer_left', { id: peerId, peerId: peerId, name: entry.name, team: entry.team });
      this.broadcastLobbySync();
    },

    _onHostReceivePacket: function (fromPeerId, packet) {
      var type = packet.type;
      if (!type) return;

      if (type === 'PING') {
        if (typeof packet.pingMs === 'number' && this._peers[fromPeerId]) {
          this._peers[fromPeerId].pingMs = Math.max(0, Math.round(packet.pingMs));
          this._updateLobbyPlayerPing(fromPeerId, this._peers[fromPeerId].pingMs);
        }
        var connEntry = this._peers[fromPeerId];
        if (connEntry && connEntry.conn) {
          this._sendToConn(connEntry.conn, {
            type: 'PONG',
            ts: packet.ts,
            hostTime: nowMs()
          });
        }
        return;
      }

      if (type === 'CLIENT_STATE') {
        this._applyClientStateOnHost(fromPeerId, packet);
        this._emit('client_state', packet, fromPeerId);
        return;
      }

      if (type === 'HIT_CLAIM') {
        this._emit('hit_claim', packet, fromPeerId);
        if (this.autoProcessHitClaims && this._simContext && this._simContext.players) {
          this.processHitClaim(
            packet,
            fromPeerId,
            this._simContext.players,
            this._simContext.mapData,
            this._simContext.matchState
          );
        }
        return;
      }

      if (type === 'LOADOUT_LOCK') {
        if (this.lobbyState && this.lobbyState.players) {
          for (var i = 0; i < this.lobbyState.players.length; i++) {
            if (this.lobbyState.players[i].id === fromPeerId) {
              this.lobbyState.players[i].ready = packet.ready !== undefined ? Boolean(packet.ready) : true;
              if (packet.loadout) {
                this.lobbyState.players[i].loadout = packet.loadout;
              }
            }
          }
        }
        if (this._simContext && this._simContext.players) {
          for (var j = 0; j < this._simContext.players.length; j++) {
            var p = this._simContext.players[j];
            if (p.id === fromPeerId || p.peerId === fromPeerId) {
              if (packet.loadout) {
                p.loadout = {
                  primary: packet.loadout.primary || p.loadout.primary,
                  secondary: packet.loadout.secondary || p.loadout.secondary,
                  melee: packet.loadout.melee || p.loadout.melee,
                  utility: packet.loadout.utility || p.loadout.utility
                };
                if (Rivals.Utils && Rivals.Utils.initWeaponAmmoForPlayer) {
                  Rivals.Utils.initWeaponAmmoForPlayer(p);
                }
              }
            }
          }
        }
      }

      if (RELAY_PACKET_TYPES[type]) {
        var relayed = {};
        var keys = Object.keys(packet);
        for (var k = 0; k < keys.length; k++) {
          relayed[keys[k]] = packet[keys[k]];
        }
        relayed.fromId = relayed.fromId || fromPeerId;
        relayed.senderId = relayed.senderId || fromPeerId;

        this._emit(type.toLowerCase(), relayed, fromPeerId);
        this._emit('packet', relayed, fromPeerId);
        this.broadcast(relayed, fromPeerId);
        return;
      }

      this._emit(type.toLowerCase(), packet, fromPeerId);
      this._emit('packet', packet, fromPeerId);
    },

    _updateLobbyPlayerPing: function (peerId, pingMs) {
      if (!this.lobbyState || !this.lobbyState.players) return;
      for (var i = 0; i < this.lobbyState.players.length; i++) {
        if (this.lobbyState.players[i].id === peerId) {
          this.lobbyState.players[i].pingMs = pingMs;
          break;
        }
      }
    },

    _applyClientStateOnHost: function (fromPeerId, packet) {
      var players = this._simContext && this._simContext.players;
      if (!players) return;
      var target = null;
      for (var i = 0; i < players.length; i++) {
        if (players[i].id === fromPeerId || players[i].peerId === fromPeerId) {
          target = players[i];
          break;
        }
      }
      if (!target || !target.alive) return;

      // Respect authoritative freeze on Host (don't let frozen client move horizontally)
      var isFrozen = target.status && target.status.frozenTimer > 0.12;
      if (!isFrozen && packet.pos && isFinite(packet.pos.x) && isFinite(packet.pos.y) && isFinite(packet.pos.z)) {
        // Sanity teleport clamp (prevent wild NaN/out-of-bounds corruption)
        var dx = packet.pos.x - target.pos.x;
        var dy = packet.pos.y - target.pos.y;
        var dz = packet.pos.z - target.pos.z;
        var jumpDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (jumpDist < 25 || target.pos.x === 0 && target.pos.y === 0 && target.pos.z === 0) {
          target.pos.x = packet.pos.x;
          target.pos.y = packet.pos.y;
          target.pos.z = packet.pos.z;
        }
      }
      if (packet.vel && isFinite(packet.vel.x) && isFinite(packet.vel.y) && isFinite(packet.vel.z)) {
        target.vel.x = isFrozen ? 0 : packet.vel.x;
        target.vel.y = packet.vel.y;
        target.vel.z = isFrozen ? 0 : packet.vel.z;
      }
      if (isFinite(packet.yaw)) target.yaw = packet.yaw;
      if (isFinite(packet.pitch)) target.pitch = clamp(packet.pitch, -1.55, 1.55);
      if (packet.crouching !== undefined) target.crouching = Boolean(packet.crouching);
      if (packet.sliding !== undefined) target.sliding = Boolean(packet.sliding);
      if (packet.sprinting !== undefined) target.sprinting = Boolean(packet.sprinting);
      if (packet.onGround !== undefined) target.onGround = Boolean(packet.onGround);
      if (typeof packet.cameraHeight === 'number' && isFinite(packet.cameraHeight)) {
        target.cameraHeight = packet.cameraHeight;
      }
      if (packet.activeSlot) target.activeSlot = packet.activeSlot;
      if (packet.loadout && target.loadout) {
        if (packet.loadout.primary) target.loadout.primary = packet.loadout.primary;
        if (packet.loadout.secondary) target.loadout.secondary = packet.loadout.secondary;
        if (packet.loadout.melee) target.loadout.melee = packet.loadout.melee;
        if (packet.loadout.utility) target.loadout.utility = packet.loadout.utility;
      } else if (packet.weaponId && packet.activeSlot && target.loadout) {
        target.loadout[packet.activeSlot] = packet.weaponId;
      }
      if (target.weaponState) {
        if (typeof packet.deflectTimer === 'number') target.weaponState.deflectTimer = Math.max(0, packet.deflectTimer);
        if (typeof packet.attackAnimTimer === 'number') target.weaponState.attackAnimTimer = Math.max(0, packet.attackAnimTimer);
        if (packet.scoped !== undefined) target.weaponState.scoped = Boolean(packet.scoped);
        if (packet.chargingBow !== undefined) target.weaponState.chargingBow = Boolean(packet.chargingBow);
      }
      if (target.utilityState && packet.channeling !== undefined) {
        target.utilityState.channeling = Boolean(packet.channeling);
      }

      this._recordSinglePlayerHistory(target, nowMs());
    },

    joinMatch: function (roomCode, playerName) {
      var normalized = normalizeRoomCode(roomCode);
      this.disconnect(true);
      this._intentionalClose = false;
      this._rejected = false;
      this._syncRoleFlags('client');
      this.localPlayerName = sanitizeName(playerName);
      this.roomCode = normalized;
      this.pingMs = 0;

      if (!normalized || normalized === 'RIVALS-') {
        this._setStatus('Connection Error', 'Invalid room code');
        this._emit('error', new Error('Invalid room code'));
        return false;
      }

      if (typeof global.Peer !== 'function') {
        this._setStatus('Connection Error', 'PeerJS library not loaded');
        this._emit('error', new Error('PeerJS global Peer is not available'));
        return false;
      }

      this._setStatus('Connecting...');

      var self = this;
      var peer;
      try {
        peer = new global.Peer(undefined, PEER_CONFIG);
      } catch (err) {
        this._setStatus('Connection Error', err.message);
        this._emit('error', err);
        return false;
      }

      this._peer = peer;

      if (this._connectTimer) {
        clearTimeout(this._connectTimer);
      }
      this._connectTimer = setTimeout(function () {
        if (self._peer === peer && self.status === 'Connecting...') {
          self._setStatus('Connection Error', 'Connection timed out');
          self._emit('error', new Error('Connection timed out'));
          self.disconnect(true);
        }
      }, CONNECT_TIMEOUT_MS);

      peer.on('open', function (id) {
        if (self._peer !== peer) return;
        self.localPeerId = id;
        self.localPlayerId = id;

        var conn = peer.connect(normalized, {
          reliable: true,
          serialization: 'json',
          metadata: { name: self.localPlayerName }
        });
        self._hostConn = conn;

        conn.on('open', function () {
          if (self._hostConn !== conn) return;
          self._sendToConn(conn, {
            type: 'HELLO',
            name: self.localPlayerName,
            peerId: id
          });
        });

        conn.on('data', function (data) {
          if (self._hostConn !== conn || !data || typeof data !== 'object') return;
          self._onClientReceivePacket(data);
        });

        conn.on('close', function () {
          if (self._hostConn !== conn) return;
          if (self._connectTimer) {
            clearTimeout(self._connectTimer);
            self._connectTimer = null;
          }
          self._stopPingLoop();
          if (!self._intentionalClose && !self._rejected) {
            self._setStatus('Host Disconnected');
            self._emit('disconnected', { reason: 'Host Disconnected' });
          }
        });

        conn.on('error', function (err) {
          if (self._hostConn !== conn) return;
          if (self._connectTimer) {
            clearTimeout(self._connectTimer);
            self._connectTimer = null;
          }
          self._setStatus('Connection Error', err && err.message);
          self._emit('error', err);
        });
      });

      peer.on('error', function (err) {
        if (self._peer !== peer) return;
        if (self._connectTimer) {
          clearTimeout(self._connectTimer);
          self._connectTimer = null;
        }
        self._stopPingLoop();
        self._setStatus('Connection Error', err && (err.message || err.type));
        self._emit('error', err);
      });

      return true;
    },

    _onClientReceivePacket: function (packet) {
      var type = packet.type;
      if (!type) return;

      if (type === 'REJECT') {
        this._rejected = true;
        if (this._connectTimer) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        var reason = packet.reason || 'Room Full';
        this._setStatus(reason === 'Room Full' ? 'Room Full' : reason, reason);
        this._emit('rejected', { reason: reason });
        this.disconnect(true);
        return;
      }

      if (type === 'HANDSHAKE_ACK') {
        if (this._connectTimer) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        this.roomCode = packet.roomCode || this.roomCode;
        this.localPlayerId = packet.playerId || this.localPeerId;
        if (packet.lobbyState) {
          this.lobbyState = packet.lobbyState;
        }
        this._setStatus('Handshake complete');
        this._startPingLoop();
        this._emit('connected', {
          mode: 'client',
          roomCode: this.roomCode,
          peerId: this.localPeerId,
          localPlayerId: this.localPlayerId,
          lobbyState: this.lobbyState
        });
        if (this.lobbyState) {
          this._emit('lobby_sync', this.lobbyState);
        }
        return;
      }

      if (type === 'PONG') {
        if (typeof packet.ts === 'number') {
          var rtt = Math.max(1, Math.round(nowMs() - packet.ts));
          this.pingMs = this.pingMs > 0 ? Math.round(this.pingMs * 0.4 + rtt * 0.6) : rtt;
        }
        return;
      }

      if (type === 'LOBBY_SYNC') {
        this.lobbyState = packet.lobbyState || packet;
        this._emit('lobby_sync', this.lobbyState);
        return;
      }

      if (type === 'STATE_SNAPSHOT') {
        this._handleIncomingSnapshot(packet);
        this._emit('state_snapshot', packet);
        return;
      }

      this._emit(type.toLowerCase(), packet, 'host');
      this._emit('packet', packet, 'host');
    },

    _startPingLoop: function () {
      this._stopPingLoop();
      var self = this;
      function sendPing() {
        if (!self.isClient || !self._hostConn || !self._hostConn.open) return;
        self._sendToConn(self._hostConn, {
          type: 'PING',
          ts: nowMs(),
          pingMs: self.pingMs
        });
      }
      sendPing();
      this._pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
    },

    _stopPingLoop: function () {
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
    },

    _handleIncomingSnapshot: function (snapshot) {
      this._lastSnapshot = snapshot;
      var recvTime = nowMs();

      // Sync authoritative match timer, scores, and overtime hazard radius onto bound client matchState
      var simMatch = this._simContext && this._simContext.matchState;
      if (this.isClient && simMatch) {
        if (typeof snapshot.phaseTimer === 'number') simMatch.phaseTimer = snapshot.phaseTimer;
        else if (typeof snapshot.roundTimer === 'number') simMatch.phaseTimer = snapshot.roundTimer;
        if (typeof snapshot.roundNumber === 'number') simMatch.roundNumber = snapshot.roundNumber;
        if (snapshot.scores) {
          simMatch.scores = {
            blue: snapshot.scores.blue || 0,
            red: snapshot.scores.red || 0
          };
        }
        if (snapshot.overtimeActive !== undefined) simMatch.overtimeActive = Boolean(snapshot.overtimeActive);
        if (typeof snapshot.hazardRadius === 'number') simMatch.hazardRadius = snapshot.hazardRadius;
      }

      // Align host serverTime onto local performance.now() timeline using min-latency tracking
      var alignedTime = recvTime;
      if (typeof snapshot.serverTime === 'number' && isFinite(snapshot.serverTime)) {
        var sampleOffset = recvTime - snapshot.serverTime;
        if (this._clockOffsetMs === null || sampleOffset < this._clockOffsetMs) {
          this._clockOffsetMs = sampleOffset;
        } else {
          // Gentle drift compensation upward if host/client clocks drift
          this._clockOffsetMs = lerp(this._clockOffsetMs, sampleOffset, 0.05);
        }
        alignedTime = snapshot.serverTime + this._clockOffsetMs;
        // Clamp against extreme spike outliers
        if (Math.abs(alignedTime - recvTime) > 300) {
          alignedTime = recvTime;
          this._clockOffsetMs = recvTime - snapshot.serverTime;
        }
      }

      var snapPlayers = snapshot.players || [];
      var simPlayers = this._simContext && this._simContext.players;
      var simById = Object.create(null);
      if (simPlayers) {
        for (var i = 0; i < simPlayers.length; i++) {
          simById[simPlayers[i].id] = simPlayers[i];
        }
      }

      for (var j = 0; j < snapPlayers.length; j++) {
        var sp = snapPlayers[j];
        var entry = {
          time: alignedTime,
          recvTime: recvTime,
          seq: snapshot.seq || 0,
          pos: { x: sp.pos.x, y: sp.pos.y, z: sp.pos.z },
          vel: sp.vel ? { x: sp.vel.x, y: sp.vel.y, z: sp.vel.z } : { x: 0, y: 0, z: 0 },
          yaw: sp.yaw || 0,
          pitch: sp.pitch || 0,
          crouching: Boolean(sp.crouching),
          sliding: Boolean(sp.sliding),
          sprinting: Boolean(sp.sprinting),
          onGround: Boolean(sp.onGround),
          cameraHeight: typeof sp.cameraHeight === 'number' ? sp.cameraHeight : (sp.crouching ? 0.92 : 1.62),
          activeSlot: sp.activeSlot || 'primary',
          weaponId: sp.weaponId || null,
          loadout: sp.loadout || null,
          hp: sp.hp,
          maxHp: sp.maxHp,
          alive: Boolean(sp.alive),
          deflectTimer: sp.deflectTimer || 0,
          attackAnimTimer: sp.attackAnimTimer || 0,
          scoped: Boolean(sp.scoped),
          chargingBow: Boolean(sp.chargingBow),
          channeling: Boolean(sp.channeling)
        };

        var simPlayer = simById[sp.id];
        var isLocalPlayer = sp.id === this.localPlayerId || (simPlayer && simPlayer.isLocal);

        if (simPlayer) {
          // Authoritative health, alive, scoreboard, and status effects sync immediately
          simPlayer.hp = sp.hp;
          if (sp.maxHp) simPlayer.maxHp = sp.maxHp;
          simPlayer.alive = Boolean(sp.alive);
          simPlayer.kills = sp.kills || 0;
          simPlayer.deaths = sp.deaths || 0;
          simPlayer.assists = sp.assists || 0;
          simPlayer.damageDealt = sp.damageDealt || 0;
          if (simPlayer.status && sp.status) {
            simPlayer.status.frozenTimer = sp.status.frozenTimer || 0;
            simPlayer.status.burnTimer = sp.status.burnTimer || 0;
            simPlayer.status.blindTimer = sp.status.blindTimer || 0;
            simPlayer.status.blindIntensity = sp.status.blindIntensity || 0;
          }
          if (!isLocalPlayer) {
            simPlayer.snapshotBuffer = simPlayer.snapshotBuffer || [];
            this._pushSnapshotToBuffer(simPlayer.snapshotBuffer, entry);
          }
        }

        if (!isLocalPlayer) {
          if (!this._remoteBuffers[sp.id]) {
            this._remoteBuffers[sp.id] = [];
          }
          this._pushSnapshotToBuffer(this._remoteBuffers[sp.id], entry);
        }
      }
    },

    _pushSnapshotToBuffer: function (buffer, entry) {
      // Ensure strictly monotonic timestamps inside buffer
      var len = buffer.length;
      if (len > 0 && entry.time <= buffer[len - 1].time) {
        entry.time = buffer[len - 1].time + 1;
      }
      buffer.push(entry);
      if (buffer.length > MAX_SNAPSHOT_BUFFER) {
        buffer.splice(0, buffer.length - MAX_SNAPSHOT_BUFFER);
      }
    },

    applyStateSnapshot: function (snapshot, players) {
      if (!snapshot) return;
      if (players) {
        this._simContext.players = players;
      }
      this._handleIncomingSnapshot(snapshot);
    },

    interpolateRemotePlayers: function (players, renderTime) {
      if (!players || !players.length) return;
      var tRender = typeof renderTime === 'number' && isFinite(renderTime) ? renderTime : nowMs();
      var targetTime = tRender - INTERP_DELAY_MS;

      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || p.isLocal || p.id === this.localPlayerId) continue;

        // Ensure player.snapshotBuffer receives any internally buffered snapshots
        var buf = p.snapshotBuffer;
        var cached = this._remoteBuffers[p.id];
        if ((!buf || buf.length === 0) && cached && cached.length > 0) {
          p.snapshotBuffer = cached.slice();
          buf = p.snapshotBuffer;
        } else if (buf && cached && cached.length > 0 && buf !== cached) {
          var lastBufTime = buf.length > 0 ? (buf[buf.length - 1].time || buf[buf.length - 1].timestamp || 0) : -Infinity;
          for (var c = 0; c < cached.length; c++) {
            if (cached[c].time > lastBufTime) {
              buf.push(cached[c]);
            }
          }
          if (buf.length > MAX_SNAPSHOT_BUFFER) {
            buf.splice(0, buf.length - MAX_SNAPSHOT_BUFFER);
          }
        }

        if (!buf || buf.length === 0) continue;

        // Normalize timestamp lookup helper (supports .time, .timestamp, .t)
        var getSnapTime = function (s) {
          if (typeof s.time === 'number') return s.time;
          if (typeof s.timestamp === 'number') return s.timestamp;
          if (typeof s.t === 'number') return s.t;
          return 0;
        };

        // Prune snapshots older than needed, always leaving at least 2 when available
        while (buf.length > 2 && getSnapTime(buf[1]) <= targetTime) {
          buf.shift();
        }

        var chosen = null;
        var s0 = buf[0];
        var s1 = buf.length > 1 ? buf[1] : null;
        var t0 = getSnapTime(s0);

        if (!s1 || targetTime <= t0) {
          chosen = s0;
          this._applyInterpolatedPose(p, chosen, chosen, 0);
        } else {
          // Find bracketing pair [a, b]
          var a = s0;
          var b = s1;
          for (var k = 1; k < buf.length; k++) {
            var tk = getSnapTime(buf[k]);
            if (tk >= targetTime) {
              a = buf[k - 1];
              b = buf[k];
              break;
            }
            if (k === buf.length - 1) {
              a = buf[k - 1];
              b = buf[k];
            }
          }

          var ta = getSnapTime(a);
          var tb = getSnapTime(b);

          if (targetTime <= tb) {
            var span = Math.max(1, tb - ta);
            var alpha = clamp((targetTime - ta) / span, 0, 1);
            this._applyInterpolatedPose(p, a, b, alpha);
          } else {
            // Brief packet-loss extrapolation capped at MAX_EXTRAPOLATE_MS
            var extraMs = Math.min(targetTime - tb, MAX_EXTRAPOLATE_MS);
            this._applyInterpolatedPose(p, b, b, 0, extraMs / 1000);
          }
        }
      }
    },

    _applyInterpolatedPose: function (player, a, b, alpha, extrapolateSec) {
      // Snap across large teleports / round respawns (> 20m)
      var distSq = 0;
      if (a.pos && b.pos) {
        var dx = b.pos.x - a.pos.x;
        var dy = b.pos.y - a.pos.y;
        var dz = b.pos.z - a.pos.z;
        distSq = dx * dx + dy * dy + dz * dz;
      }
      var effAlpha = distSq > 400 ? 1 : alpha;

      if (a.pos && b.pos && player.pos) {
        player.pos.x = lerp(a.pos.x, b.pos.x, effAlpha);
        player.pos.y = lerp(a.pos.y, b.pos.y, effAlpha);
        player.pos.z = lerp(a.pos.z, b.pos.z, effAlpha);
        if (extrapolateSec && extrapolateSec > 0 && b.vel) {
          player.pos.x += b.vel.x * extrapolateSec;
          player.pos.y += b.vel.y * extrapolateSec * 0.5;
          player.pos.z += b.vel.z * extrapolateSec;
        }
      }

      if (a.vel && b.vel && player.vel) {
        player.vel.x = lerp(a.vel.x, b.vel.x, effAlpha);
        player.vel.y = lerp(a.vel.y, b.vel.y, effAlpha);
        player.vel.z = lerp(a.vel.z, b.vel.z, effAlpha);
      }

      player.yaw = lerpAngle(a.yaw || 0, b.yaw || 0, effAlpha);
      player.pitch = clamp(lerp(a.pitch || 0, b.pitch || 0, effAlpha), -1.55, 1.55);

      var discrete = effAlpha >= 0.5 ? b : a;
      if (discrete.crouching !== undefined) player.crouching = Boolean(discrete.crouching);
      if (discrete.sliding !== undefined) player.sliding = Boolean(discrete.sliding);
      if (discrete.sprinting !== undefined) player.sprinting = Boolean(discrete.sprinting);
      if (discrete.onGround !== undefined) player.onGround = Boolean(discrete.onGround);

      var hA = typeof a.cameraHeight === 'number' ? a.cameraHeight : (a.crouching ? 0.92 : 1.62);
      var hB = typeof b.cameraHeight === 'number' ? b.cameraHeight : (b.crouching ? 0.92 : 1.62);
      player.cameraHeight = lerp(hA, hB, effAlpha);

      var latest = b || a;
      if (latest.activeSlot) player.activeSlot = latest.activeSlot;
      if (latest.loadout && player.loadout) {
        if (latest.loadout.primary) player.loadout.primary = latest.loadout.primary;
        if (latest.loadout.secondary) player.loadout.secondary = latest.loadout.secondary;
        if (latest.loadout.melee) player.loadout.melee = latest.loadout.melee;
        if (latest.loadout.utility) player.loadout.utility = latest.loadout.utility;
      } else if (latest.weaponId && player.activeSlot && player.loadout) {
        player.loadout[player.activeSlot] = latest.weaponId;
      }

      if (player.weaponState) {
        if (typeof latest.deflectTimer === 'number') player.weaponState.deflectTimer = latest.deflectTimer;
        if (typeof latest.attackAnimTimer === 'number') player.weaponState.attackAnimTimer = latest.attackAnimTimer;
        if (latest.scoped !== undefined) player.weaponState.scoped = Boolean(latest.scoped);
        if (latest.chargingBow !== undefined) player.weaponState.chargingBow = Boolean(latest.chargingBow);
      }
      if (player.utilityState && latest.channeling !== undefined) {
        player.utilityState.channeling = Boolean(latest.channeling);
      }
    },

    // Lobby Management (Host authoritative)
    setLobbyConfig: function (patch) {
      if (!this.lobbyState) return null;
      patch = patch || {};
      if (patch.mapId !== undefined) this.lobbyState.mapId = patch.mapId;
      if (patch.format !== undefined) {
        this.lobbyState.format = patch.format;
        this.lobbyState.teamSize = formatTeamSize(patch.format);
      }
      if (typeof patch.botCount === 'number') {
        this.lobbyState.botCount = Math.max(0, Math.min(7, Math.floor(patch.botCount)));
      }
      if (patch.botDifficulty !== undefined) this.lobbyState.botDifficulty = patch.botDifficulty;
      if (patch.banPhaseEnabled !== undefined) {
        this.lobbyState.banPhaseEnabled = Boolean(patch.banPhaseEnabled);
        this.lobbyState.banPhase = this.lobbyState.banPhaseEnabled;
      } else if (patch.banPhase !== undefined) {
        this.lobbyState.banPhase = Boolean(patch.banPhase);
        this.lobbyState.banPhaseEnabled = this.lobbyState.banPhase;
      }
      if (patch.fillWithBots !== undefined) this.lobbyState.fillWithBots = Boolean(patch.fillWithBots);
      if (patch.phase !== undefined) this.lobbyState.phase = patch.phase;
      if (patch.bannedWeapons !== undefined) this.lobbyState.bannedWeapons = patch.bannedWeapons.slice();
      if (patch.scores !== undefined) {
        this.lobbyState.scores = {
          blue: patch.scores.blue || 0,
          red: patch.scores.red || 0
        };
      }

      if (this.isHost) {
        this.broadcastLobbySync();
      } else {
        this._emit('lobby_sync', this.lobbyState);
      }
      return this.lobbyState;
    },

    setPlayerTeam: function (playerId, team) {
      if (!this.lobbyState || !this.lobbyState.players) return;
      var normalizedTeam = team === 'red' ? 'red' : 'blue';
      for (var i = 0; i < this.lobbyState.players.length; i++) {
        if (this.lobbyState.players[i].id === playerId) {
          this.lobbyState.players[i].team = normalizedTeam;
          break;
        }
      }
      if (this.isHost) {
        this.broadcastLobbySync();
      } else {
        this._emit('lobby_sync', this.lobbyState);
      }
    },

    broadcastLobbySync: function () {
      if (!this.lobbyState) return;
      this._emit('lobby_sync', this.lobbyState);
      if (this.isHost) {
        this.broadcast({
          type: 'LOBBY_SYNC',
          lobbyState: this.lobbyState
        });
      }
    },

    // Periodic 25Hz network tick helper
    update: function (dt, matchState, players, mapData, localPlayer) {
      if (matchState) this._simContext.matchState = matchState;
      if (players) this._simContext.players = players;
      if (mapData) this._simContext.mapData = mapData;

      if (this.isHost && players) {
        this.recordPlayerHistory(players);
      }

      if (!this.isOnline) return;

      this._sendAccum += dt || 0;
      if (this._sendAccum < SEND_INTERVAL_SEC) return;
      this._sendAccum = this._sendAccum % SEND_INTERVAL_SEC;

      if (this.isHost && players) {
        this.sendStateSnapshot(matchState, players, true);
      } else if (this.isClient) {
        var lp = localPlayer;
        if (!lp && players) {
          for (var i = 0; i < players.length; i++) {
            if (players[i].isLocal || players[i].id === this.localPlayerId) {
              lp = players[i];
              break;
            }
          }
        }
        if (lp) {
          this.sendClientState(lp, true);
        }
      }
    },

    sendStateSnapshot: function (matchState, players, force) {
      if (!this.isHost || !players) return;
      if (!force && this._sendAccum < SEND_INTERVAL_SEC) return;

      var serializedPlayers = new Array(players.length);
      for (var i = 0; i < players.length; i++) {
        serializedPlayers[i] = serializePlayerSnapshot(players[i]);
      }

      var ms = matchState || {};
      var roundTimer = typeof ms.roundTimer === 'number'
        ? ms.roundTimer
        : (typeof ms.phaseTimer === 'number' ? ms.phaseTimer : 0);

      var snapshot = {
        type: 'STATE_SNAPSHOT',
        seq: ++this._snapshotSeq,
        serverTime: nowMs(),
        phase: ms.phase || 'COMBAT',
        roundNumber: ms.roundNumber || 0,
        roundTimer: round2(roundTimer),
        phaseTimer: round2(roundTimer),
        scores: ms.scores ? { blue: ms.scores.blue || 0, red: ms.scores.red || 0 } : { blue: 0, red: 0 },
        overtimeActive: Boolean(ms.overtimeActive),
        hazardRadius: typeof ms.hazardRadius === 'number' ? round2(ms.hazardRadius) : 999,
        players: serializedPlayers
      };

      this.broadcast(snapshot);
    },

    sendClientState: function (localPlayer, force) {
      if (!this.isClient || !localPlayer || !this._hostConn || !this._hostConn.open) return;
      if (!force && this._sendAccum < SEND_INTERVAL_SEC) return;

      var slot = localPlayer.activeSlot || 'primary';
      var weaponId = localPlayer.loadout ? localPlayer.loadout[slot] : null;
      var packet = {
        type: 'CLIENT_STATE',
        seq: ++this._clientSeq,
        clientTime: nowMs(),
        id: localPlayer.id || this.localPlayerId,
        pos: {
          x: round3(localPlayer.pos ? localPlayer.pos.x : 0),
          y: round3(localPlayer.pos ? localPlayer.pos.y : 0),
          z: round3(localPlayer.pos ? localPlayer.pos.z : 0)
        },
        vel: {
          x: round3(localPlayer.vel ? localPlayer.vel.x : 0),
          y: round3(localPlayer.vel ? localPlayer.vel.y : 0),
          z: round3(localPlayer.vel ? localPlayer.vel.z : 0)
        },
        yaw: round4(localPlayer.yaw || 0),
        pitch: round4(localPlayer.pitch || 0),
        crouching: Boolean(localPlayer.crouching),
        sliding: Boolean(localPlayer.sliding),
        sprinting: Boolean(localPlayer.sprinting),
        onGround: Boolean(localPlayer.onGround),
        cameraHeight: round3(typeof localPlayer.cameraHeight === 'number' ? localPlayer.cameraHeight : 1.62),
        activeSlot: slot,
        weaponId: weaponId,
        loadout: localPlayer.loadout ? {
          primary: localPlayer.loadout.primary,
          secondary: localPlayer.loadout.secondary,
          melee: localPlayer.loadout.melee,
          utility: localPlayer.loadout.utility
        } : null,
        deflectTimer: localPlayer.weaponState ? round2(localPlayer.weaponState.deflectTimer) : 0,
        attackAnimTimer: localPlayer.weaponState ? round2(localPlayer.weaponState.attackAnimTimer) : 0,
        scoped: localPlayer.weaponState ? Boolean(localPlayer.weaponState.scoped) : false,
        chargingBow: localPlayer.weaponState ? Boolean(localPlayer.weaponState.chargingBow) : false,
        channeling: localPlayer.utilityState ? Boolean(localPlayer.utilityState.channeling) : false
      };

      this._sendToConn(this._hostConn, packet);
    },

    recordPlayerHistory: function (players) {
      if (!players || !players.length) return;
      var t = nowMs();
      for (var i = 0; i < players.length; i++) {
        this._recordSinglePlayerHistory(players[i], t);
      }
    },

    _recordSinglePlayerHistory: function (player, t) {
      if (!player || !player.id || !player.pos) return;
      var list = this._posHistory[player.id];
      if (!list) {
        list = [];
        this._posHistory[player.id] = list;
      }
      if (list.length > 0 && t - list[list.length - 1].time < 16) {
        return;
      }
      list.push({
        time: t,
        pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
        crouching: Boolean(player.crouching),
        alive: Boolean(player.alive)
      });
      while (list.length > 2 && t - list[0].time > HISTORY_RETENTION_MS) {
        list.shift();
      }
    },

    validateHitClaim: function (claim, fromPeerId, players, mapData) {
      if (!claim || !players) {
        return { valid: false, reason: 'Missing claim or players' };
      }

      var attackerId = claim.attackerId || fromPeerId || 'host';
      var attacker = null;
      var target = null;
      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (p.id === attackerId || p.peerId === fromPeerId) attacker = p;
        if (p.id === claim.targetId) target = p;
      }

      if (!attacker || !target) {
        return { valid: false, reason: 'Invalid attacker or target' };
      }
      if (!attacker.alive && !claim.isProjectile && !claim.isSplash) {
        return { valid: false, reason: 'Attacker dead' };
      }
      if (!target.alive) {
        return { valid: false, reason: 'Target already dead' };
      }

      var weaponDef = Rivals.WeaponAPI && Rivals.WeaponAPI.get ? Rivals.WeaponAPI.get(claim.weaponId) : null;
      if (Rivals.WEAPONS && !weaponDef) {
        weaponDef = Rivals.WEAPONS[claim.weaponId] || null;
      }

      var isSplash = Boolean(claim.isSplash || (weaponDef && weaponDef.splashRadius > 0));
      var isSelf = attacker.id === target.id;
      if (isSelf && !isSplash) {
        return { valid: false, reason: 'Invalid self hit' };
      }
      if (!isSelf && attacker.team === target.team) {
        return { valid: false, reason: 'Friendly fire disabled' };
      }

      // Katana deflect check (does not block Exogun, splash, or melee unless melee blocked separately)
      if (!isSelf && target.weaponState && target.weaponState.deflectTimer > 0) {
        var bypassDeflect = Boolean(
          isSplash ||
          (weaponDef && (weaponDef.bypassDeflect || weaponDef.slot === 'melee' || weaponDef.id === 'exogun'))
        );
        if (!bypassDeflect) {
          return { valid: false, reason: 'Deflected by Katana', deflected: true, attacker: attacker, target: target };
        }
      }

      // Build candidate authoritative positions for target within lag tolerance window
      var peerEntry = this._peers[fromPeerId];
      var rttMs = peerEntry ? (peerEntry.pingMs || 80) : 100;
      var maxLagWindowMs = Math.min(HISTORY_RETENTION_MS, Math.max(260, rttMs + 180));
      var now = nowMs();

      var candidates = [{
        pos: target.pos,
        crouching: Boolean(target.crouching)
      }];
      var hist = this._posHistory[target.id];
      if (hist && hist.length > 0) {
        for (var h = hist.length - 1; h >= 0; h--) {
          if (now - hist[h].time <= maxLagWindowMs && hist[h].alive) {
            candidates.push(hist[h]);
          }
        }
      }

      var hitPoint = claim.hitPoint || target.pos;
      var origin = claim.origin || {
        x: attacker.pos.x,
        y: attacker.pos.y + (attacker.crouching ? 0.92 : 1.62),
        z: attacker.pos.z
      };

      // Verify attacker origin plausibility (skip strict origin check for remote projectile explosions)
      if (!claim.isProjectile && !isSplash && claim.origin) {
        var attackerEye = {
          x: attacker.pos.x,
          y: attacker.pos.y + (attacker.crouching ? 0.92 : 1.62),
          z: attacker.pos.z
        };
        if (dist3(claim.origin, attackerEye) > 5.0) {
          return { valid: false, reason: 'Origin out of tolerance' };
        }
      }

      // Geometry / hitbox lag-tolerant check
      var matched = false;
      var hitboxMatched = claim.hitbox === 'head' || claim.isHeadshot ? 'head' : 'body';
      var standHeight = (Rivals.Config && Rivals.Config.STAND_HEIGHT) || 1.8;
      var crouchHeight = (Rivals.Config && Rivals.Config.CROUCH_HEIGHT) || 1.05;
      var playerRadius = (Rivals.Config && Rivals.Config.PLAYER_RADIUS) || 0.45;
      var lagRadiusSlack = 0.85;

      for (var c = 0; c < candidates.length; c++) {
        var cand = candidates[c];
        var hHeight = cand.crouching ? crouchHeight : standHeight;
        var headCenter = {
          x: cand.pos.x,
          y: cand.pos.y + (cand.crouching ? 0.88 : 1.56),
          z: cand.pos.z
        };
        var bodyCenter = {
          x: cand.pos.x,
          y: cand.pos.y + hHeight * 0.48,
          z: cand.pos.z
        };

        if (isSplash) {
          var splashR = (weaponDef && weaponDef.splashRadius ? weaponDef.splashRadius : 5.0) + 1.6;
          if (dist3(bodyCenter, hitPoint) <= splashR || dist3(cand.pos, hitPoint) <= splashR) {
            matched = true;
            break;
          }
        } else if (weaponDef && weaponDef.slot === 'melee') {
          var meleeRange = (weaponDef.range || 3.2) + 2.2;
          if (dist3(attacker.pos, cand.pos) <= meleeRange) {
            matched = true;
            break;
          }
        } else {
          // Ray segment check against generous capsule / point check around hitPoint
          var segDistHead = distPointToSegment3(headCenter, origin, hitPoint);
          var segDistBody = distPointToSegment3(bodyCenter, origin, hitPoint);
          var ptDistBody = dist3(bodyCenter, hitPoint);
          var horizDist = Math.hypot(hitPoint.x - cand.pos.x, hitPoint.z - cand.pos.z);
          var vertOk = hitPoint.y >= cand.pos.y - 0.5 && hitPoint.y <= cand.pos.y + hHeight + 0.55;

          if (
            (horizDist <= playerRadius + lagRadiusSlack && vertOk) ||
            segDistBody <= playerRadius + lagRadiusSlack ||
            segDistHead <= 0.55 ||
            ptDistBody <= 1.35
          ) {
            matched = true;
            if (hitboxMatched === 'head' && segDistHead > 0.75 && dist3(headCenter, hitPoint) > 0.75) {
              hitboxMatched = 'body';
            }
            break;
          }
        }
      }

      if (!matched) {
        return { valid: false, reason: 'Hitbox mismatch' };
      }

      // Gentle static-wall occlusion check for hitscan (ignore if wallPierce / splash / projectile)
      if (
        mapData &&
        !isSplash &&
        !claim.isProjectile &&
        !(weaponDef && (weaponDef.wallPierce || weaponDef.slot === 'melee')) &&
        Rivals.Physics &&
        typeof Rivals.Physics.raycastWorld === 'function'
      ) {
        var rayVec = {
          x: hitPoint.x - origin.x,
          y: hitPoint.y - origin.y,
          z: hitPoint.z - origin.z
        };
        var rayLen = Math.sqrt(rayVec.x * rayVec.x + rayVec.y * rayVec.y + rayVec.z * rayVec.z);
        if (rayLen > 1.5) {
          var rayDir = { x: rayVec.x / rayLen, y: rayVec.y / rayLen, z: rayVec.z / rayLen };
          var worldHit = Rivals.Physics.raycastWorld(origin, rayDir, rayLen - 0.85, mapData);
          if (worldHit && worldHit.hit && worldHit.dist < rayLen - 1.1) {
            return { valid: false, reason: 'Occluded by world geometry' };
          }
        }
      }

      // Clamp damage within plausible weapon maximums
      var rawDmg = typeof claim.damage === 'number' && isFinite(claim.damage) ? claim.damage : 20;
      var maxPlausible = 180;
      if (weaponDef) {
        var base = weaponDef.damage || weaponDef.pelletDamage || 30;
        var pellets = weaponDef.pellets || 1;
        var headMult = weaponDef.headMult || weaponDef.headshotMult || 2.0;
        var backstabMult = weaponDef.backstabMult || 1.0;
        var maxMult = Math.max(headMult, backstabMult, weaponDef.chargeMaxMult || 1.0);
        maxPlausible = Math.max(60, base * pellets * maxMult * 1.55);
      }
      var finalDamage = Math.round(clamp(rawDmg, 0, maxPlausible) * 10) / 10;

      return {
        valid: true,
        attacker: attacker,
        target: target,
        hitbox: hitboxMatched,
        isHeadshot: hitboxMatched === 'head',
        finalDamage: finalDamage,
        weaponDef: weaponDef
      };
    },

    processHitClaim: function (claim, fromPeerId, players, mapData, matchState) {
      var res = this.validateHitClaim(claim, fromPeerId, players, mapData);
      if (!res.valid) return res;

      var attacker = res.attacker;
      var target = res.target;
      var dmg = res.finalDamage;
      var isSelf = attacker.id === target.id;

      // Freeze shatter bonus if target was frozen and hit by non-freeze weapon
      var shattered = false;
      if (target.status && target.status.frozenTimer > 0 && claim.weaponId !== 'freeze_ray') {
        target.status.frozenTimer = 0;
        shattered = true;
      }

      // Interrupt Medkit channel when damaged
      if (target.utilityState && target.utilityState.channeling && dmg > 0) {
        target.utilityState.channeling = false;
        target.utilityState.channelTimer = 0;
      }

      target.hp = Math.max(0, Math.round((target.hp - dmg) * 10) / 10);
      if (target.status) {
        target.status.lastDamagedTime = nowMs() / 1000;
        if (claim.burnTimer > 0) {
          target.status.burnTimer = Math.max(target.status.burnTimer || 0, claim.burnTimer);
          target.status.burnDps = claim.burnDps || 10;
          target.status.burnAttackerId = attacker.id;
        }
        if (claim.freezeTimer > 0) {
          target.status.frozenTimer = Math.max(target.status.frozenTimer || 0, claim.freezeTimer);
        }
        if (claim.blindTimer > 0) {
          target.status.blindTimer = Math.max(target.status.blindTimer || 0, claim.blindTimer);
          target.status.blindIntensity = Math.max(target.status.blindIntensity || 0, claim.blindIntensity || 1);
        }
      }

      if (!isSelf) {
        attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
      }

      var dmgEvent = {
        type: 'DAMAGE_APPLIED',
        attackerId: attacker.id,
        targetId: target.id,
        weaponId: claim.weaponId,
        damage: dmg,
        hpRemaining: target.hp,
        hitbox: res.hitbox,
        isHeadshot: res.isHeadshot,
        isBackstab: Boolean(claim.isBackstab),
        shattered: shattered,
        hitPoint: claim.hitPoint || target.pos,
        origin: claim.origin || attacker.pos,
        burnTimer: claim.burnTimer || 0,
        freezeTimer: claim.freezeTimer || 0,
        blindTimer: claim.blindTimer || 0,
        blindIntensity: claim.blindIntensity || 0
      };

      this.broadcastDamageApplied(dmgEvent);

      if (target.hp <= 0 && target.alive) {
        target.alive = false;
        target.deaths = (target.deaths || 0) + 1;
        if (!isSelf) {
          attacker.kills = (attacker.kills || 0) + 1;
        }
        var diedEvent = {
          type: 'PLAYER_DIED',
          victimId: target.id,
          killerId: attacker.id,
          weaponId: claim.weaponId,
          isHeadshot: res.isHeadshot,
          isBackstab: Boolean(claim.isBackstab),
          shattered: shattered
        };
        this.broadcastPlayerDied(diedEvent);
      }

      return res;
    },

    // Reliable Packet Senders / Broadcasts
    _sendToConn: function (conn, packet) {
      if (!conn || !conn.open) return false;
      try {
        conn.send(packet);
        return true;
      } catch (e) {
        return false;
      }
    },

    broadcast: function (packet, excludePeerId) {
      if (!this.isHost) return;
      var keys = Object.keys(this._peers);
      for (var i = 0; i < keys.length; i++) {
        var pid = keys[i];
        if (excludePeerId && pid === excludePeerId) continue;
        this._sendToConn(this._peers[pid].conn, packet);
      }
    },

    sendToHost: function (packet) {
      if (!this.isClient || !this._hostConn || !this._hostConn.open) return false;
      return this._sendToConn(this._hostConn, packet);
    },

    sendReliable: function (type, payload) {
      var packet = {};
      if (payload && typeof payload === 'object') {
        var keys = Object.keys(payload);
        for (var i = 0; i < keys.length; i++) {
          packet[keys[i]] = payload[keys[i]];
        }
      }
      packet.type = type;
      packet.senderId = packet.senderId || this.localPlayerId;

      if (this.isHost) {
        this.broadcast(packet);
      } else if (this.isClient) {
        this.sendToHost(packet);
      }
      return packet;
    },

    sendBanPick: function (weaponId, team) {
      return this.sendReliable('BAN_PICK', { weaponId: weaponId, team: team });
    },

    sendLoadoutLock: function (loadout, ready) {
      return this.sendReliable('LOADOUT_LOCK', {
        playerId: this.localPlayerId,
        loadout: loadout,
        ready: ready !== undefined ? Boolean(ready) : true
      });
    },

    sendFireShot: function (data) {
      return this.sendReliable('FIRE_SHOT', data);
    },

    sendSpawnProjectile: function (data) {
      return this.sendReliable('SPAWN_PROJECTILE', data);
    },

    sendHitClaim: function (data) {
      if (this.isClient) {
        return this.sendReliable('HIT_CLAIM', data);
      }
      return null;
    },

    sendDetonate: function (data) {
      return this.sendReliable('DETONATE', data);
    },

    sendWallSpawn: function (data) {
      return this.sendReliable('WALL_SPAWN', data);
    },

    sendPadSpawn: function (data) {
      return this.sendReliable('PAD_SPAWN', data);
    },

    broadcastDamageApplied: function (data) {
      var packet = this._makeHostPacket('DAMAGE_APPLIED', data);
      this._emit('damage_applied', packet, 'host');
      if (this.isHost) this.broadcast(packet);
      return packet;
    },

    broadcastPlayerDied: function (data) {
      var packet = this._makeHostPacket('PLAYER_DIED', data);
      this._emit('player_died', packet, 'host');
      if (this.isHost) this.broadcast(packet);
      return packet;
    },

    broadcastRoundStart: function (data) {
      var packet = this._makeHostPacket('ROUND_START', data);
      if (this.isHost) this.broadcast(packet);
      return packet;
    },

    broadcastRoundEnd: function (data) {
      var packet = this._makeHostPacket('ROUND_END', data);
      if (this.isHost) this.broadcast(packet);
      return packet;
    },

    broadcastMatchEnd: function (data) {
      var packet = this._makeHostPacket('MATCH_END', data);
      if (this.isHost) this.broadcast(packet);
      return packet;
    },

    _makeHostPacket: function (type, data) {
      var packet = {};
      if (data && typeof data === 'object') {
        var keys = Object.keys(data);
        for (var i = 0; i < keys.length; i++) {
          packet[keys[i]] = data[keys[i]];
        }
      }
      packet.type = type;
      return packet;
    },

    disconnect: function (silent) {
      this._intentionalClose = true;
      this._stopPingLoop();

      if (this._connectTimer) {
        clearTimeout(this._connectTimer);
        this._connectTimer = null;
      }

      var peerKeys = Object.keys(this._peers);
      for (var i = 0; i < peerKeys.length; i++) {
        var entry = this._peers[peerKeys[i]];
        if (entry && entry.conn) {
          try {
            entry.conn.close();
          } catch (e) {}
        }
      }
      this._peers = Object.create(null);

      if (this._hostConn) {
        try {
          this._hostConn.close();
        } catch (e) {}
        this._hostConn = null;
      }

      if (this._peer) {
        try {
          this._peer.destroy();
        } catch (e) {}
        this._peer = null;
      }

      this._posHistory = Object.create(null);
      this._remoteBuffers = Object.create(null);
      this._clockOffsetMs = null;
      this._lastSnapshot = null;
      this._sendAccum = 0;

      var prevMode = this.mode;
      this._syncRoleFlags('idle');
      this.roomCode = null;
      this.localPeerId = null;
      this.pingMs = 0;
      this.lobbyState = null;

      if (!silent) {
        this._setStatus('Disconnected');
        if (prevMode !== 'idle') {
          this._emit('disconnected', { reason: 'Disconnected' });
        }
      }
    }
  };

  Rivals.Network = Network;
})(typeof window !== 'undefined' ? window : globalThis);
