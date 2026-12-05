(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var _canvas = null;
  var _renderer = null;
  var _scene = null;
  var _camera = null;
  var _mapData = null;

  var _matchState = null;
  var _localPlayer = null;
  var _lobbyMode = 'solo';

  var _pointerLocked = false;
  var _paused = false;
  var _scoreboardOpen = false;
  var _lastShadowQuality = 'high';
  var _lastMapId = 'arena';

  var _accumulator = 0;
  var _lastFrameMs = 0;
  var _fpsAccum = 0;
  var _fpsFrames = 0;
  var _fpsValue = 60;
  var _lobbyOrbitAngle = 0;
  var _hazardTickAccum = 0;
  var _recentKills = Object.create(null);

  // Input Tracking
  var _downCodes = Object.create(null);
  var _pressedCodes = Object.create(null);
  var _wheelJumpQueued = false;
  var _toggleSprintOn = false;
  var _toggleCrouchOn = false;
  var _prevFootstepAccum = 0;

  function getCfg() {
    return Rivals.Config || {
      FIXED_DT: 1 / 60,
      MAX_HP: 150,
      ROUNDS_TO_WIN: 5,
      LOADOUT_TIME: 10,
      COMBAT_TIME: 90,
      ROUND_END_TIME: 3,
      BAN_TIME: 12,
      HAZARD_DPS: 18,
      EYE_STAND: 1.62
    };
  }

  function getSettings() {
    return (Rivals.Settings && Rivals.Settings.current) || {};
  }

  function formatTeamSize(format) {
    if (format === '4v4') return 4;
    if (format === '3v3') return 3;
    if (format === '2v2') return 2;
    return 1;
  }

  function requestPointerLockSafe() {
    if (!_canvas || typeof _canvas.requestPointerLock !== 'function') return;
    try {
      var res = _canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') {
        res.catch(function () {});
      }
    } catch (e) {}
  }

  function exitPointerLockSafe() {
    if (typeof document !== 'undefined' && document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch (e) {}
    }
  }

  function clearInputState() {
    _downCodes = Object.create(null);
    _pressedCodes = Object.create(null);
    _wheelJumpQueued = false;
    _toggleSprintOn = false;
    _toggleCrouchOn = false;
    _scoreboardOpen = false;
  }

  function buildOrSwitchMap(mapId, shadowQuality) {
    if (!Rivals.Maps || !_scene) return null;
    _lastMapId = mapId || 'arena';
    _lastShadowQuality = shadowQuality || 'high';
    if (_renderer && _renderer.shadowMap) {
      _renderer.shadowMap.enabled = _lastShadowQuality !== 'off';
    }
    _mapData = Rivals.Maps.build(_lastMapId, _scene, _lastShadowQuality);
    if (_matchState) {
      _matchState.mapId = _lastMapId;
      _matchState.hazardRadius = (_mapData && _mapData.bounds && _mapData.bounds.maxRadius) || 55;
    }
    if (Rivals.Network && Rivals.Network.setSimulationContext) {
      Rivals.Network.setSimulationContext({ mapData: _mapData });
    }
    return _mapData;
  }

  function syncPlayerRigs(players) {
    if (!Rivals.Entities || !_scene) return;
    Rivals.Entities.clear(_scene);
    if (!players) return;
    for (var i = 0; i < players.length; i++) {
      Rivals.Entities.createRig(players[i], _scene);
    }
  }

  function findLocalPlayer(players) {
    if (!players || !players.length) return null;
    var localId = (Rivals.Network && Rivals.Network.localPlayerId) || 'local';
    for (var i = 0; i < players.length; i++) {
      if (players[i].id === localId || players[i].isLocal) {
        players[i].isLocal = true;
        return players[i];
      }
    }
    return players[0];
  }

  function ensureValidLoadout(player, bannedList) {
    if (!player || !player.loadout || !Rivals.WeaponAPI) return;
    var slots = ['primary', 'secondary', 'melee', 'utility'];
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var curId = player.loadout[slot];
      if (!curId || Rivals.WeaponAPI.isBanned(curId, bannedList)) {
        var avail = Rivals.WeaponAPI.listBySlot(slot);
        for (var j = 0; j < avail.length; j++) {
          if (!Rivals.WeaponAPI.isBanned(avail[j].id, bannedList)) {
            player.loadout[slot] = avail[j].id;
            break;
          }
        }
      }
    }
  }

  function buildPlayersFromLobby(lobbyState) {
    var format = (lobbyState && lobbyState.format) || '2v2';
    var teamSize = formatTeamSize(format);
    var fillBots = lobbyState && lobbyState.fillWithBots !== undefined ? Boolean(lobbyState.fillWithBots) : true;
    var botDiff = (lobbyState && lobbyState.botDifficulty) || 'medium';
    var lobbyPlayers = (lobbyState && lobbyState.players) || [];
    var localId = (Rivals.Network && Rivals.Network.localPlayerId) || 'local';

    var players = [];
    var blueCount = 0;
    var redCount = 0;

    for (var i = 0; i < lobbyPlayers.length; i++) {
      var lp = lobbyPlayers[i];
      var team = lp.team === 'red' ? 'red' : 'blue';
      if (team === 'red') redCount++;
      else blueCount++;

      var ps = Rivals.createPlayerState({
        id: lp.id,
        name: lp.name || 'Player',
        team: team,
        isLocal: lp.id === localId,
        isBot: false,
        peerId: lp.peerId !== undefined ? lp.peerId : lp.id
      });
      ps.pingMs = lp.pingMs || 0;
      if (lp.loadout) ps.loadout = Rivals.Utils.deepClone(lp.loadout);
      players.push(ps);
    }

    if (fillBots) {
      var botNamesBlue = ['Vanguard', 'Nova', 'Cobalt', 'Apex'];
      var botNamesRed = ['Phantom', 'Blaze', 'Viper', 'Specter'];
      var bIdx = 0;
      while (blueCount < teamSize) {
        bIdx++;
        blueCount++;
        players.push(Rivals.createPlayerState({
          id: 'bot_blue_' + bIdx,
          name: botNamesBlue[(bIdx - 1) % botNamesBlue.length] + ' [AI]',
          team: 'blue',
          isLocal: false,
          isBot: true,
          botDifficulty: botDiff
        }));
      }
      var rIdx = 0;
      while (redCount < teamSize) {
        rIdx++;
        redCount++;
        players.push(Rivals.createPlayerState({
          id: 'bot_red_' + rIdx,
          name: botNamesRed[(rIdx - 1) % botNamesRed.length] + ' [AI]',
          team: 'red',
          isLocal: false,
          isBot: true,
          botDifficulty: botDiff
        }));
      }
    }

    return players;
  }

  function spawnAllPlayers(players) {
    if (!players || !_mapData || !_mapData.spawns) return;
    var bSpawns = _mapData.spawns.blue || [{ x: 0, y: 0, z: 24, yaw: 0 }];
    var rSpawns = _mapData.spawns.red || [{ x: 0, y: 0, z: -24, yaw: Math.PI }];
    var bi = 0;
    var ri = 0;
    var cfg = getCfg();

    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      var sp = p.team === 'red' ? rSpawns[ri++ % rSpawns.length] : bSpawns[bi++ % bSpawns.length];
      p.pos = { x: sp.x, y: sp.y, z: sp.z };
      p.vel = { x: 0, y: 0, z: 0 };
      p.yaw = sp.yaw || 0;
      p.pitch = 0;
      p.onGround = true;
      p.crouching = false;
      p.sliding = false;
      p.slideTimer = 0;
      p.sprinting = false;
      p.airJumpsLeft = 0;
      p.cameraHeight = cfg.EYE_STAND || 1.62;
      p.cameraRoll = 0;
      p.fovKick = 0;
      p.hp = cfg.MAX_HP || 150;
      p.maxHp = cfg.MAX_HP || 150;
      p.alive = true;
      p.activeSlot = 'primary';
      p.lastCombatSlot = 'primary';
      p._assistAttackers = {};
      p._pendingSlam = null;
      p._revDashTimer = 0;
      p.status = {
        frozenTimer: 0,
        burnTimer: 0,
        burnDps: 0,
        burnAttackerId: null,
        blindTimer: 0,
        blindIntensity: 0,
        lastDamagedTime: -999
      };
      ensureValidLoadout(p, _matchState ? _matchState.bannedWeapons : []);
      Rivals.Utils.initWeaponAmmoForPlayer(p);
    }
  }

  function recordKillEvent(evt) {
    if (!evt) return;
    var key = (evt.killerId || 'hazard') + '->' + (evt.victimId || '') + ':' + (evt.weaponId || '');
    var now = Date.now();
    if (_recentKills[key] && now - _recentKills[key] < 350) return;
    _recentKills[key] = now;

    var players = (_matchState && _matchState.players) || [];
    var killer = null;
    var victim = null;
    for (var i = 0; i < players.length; i++) {
      if (players[i].id === evt.killerId) killer = players[i];
      if (players[i].id === evt.victimId) victim = players[i];
    }

    Rivals.UI.pushKillfeed({
      killerName: evt.killerName || (killer ? killer.name : 'Hazard'),
      killerTeam: evt.killerTeam || (killer ? killer.team : null),
      victimName: evt.victimName || (victim ? victim.name : 'Player'),
      victimTeam: evt.victimTeam || (victim ? victim.team : 'red'),
      weaponId: evt.weaponId || 'assault_rifle',
      weaponName: evt.weaponName,
      isHeadshot: evt.isHeadshot,
      isBackstab: evt.isBackstab,
      shattered: evt.shattered
    });
  }

  function getCombatCallbacks() {
    var net = Rivals.Network;
    return {
      isClient: Boolean(net && net.isClient),
      onFireEvent: function (data) {
        if (net && net.isOnline) net.sendFireShot(data);
      },
      onProjectileSpawn: function (data) {
        if (net && net.isOnline) net.sendSpawnProjectile(data);
      },
      onHitClaim: function (claim) {
        if (net && net.isClient) net.sendHitClaim(claim);
      },
      onDamageApplied: function (data) {
        if (net && net.isHost) net.broadcastDamageApplied(data);
      },
      onKill: function (killEvt) {
        recordKillEvent(killEvt);
        if (net && net.isHost) {
          net.broadcastPlayerDied(killEvt);
        }
      },
      onWallSpawn: function (data) {
        if (net && net.isOnline) net.sendWallSpawn(data);
      },
      onPadSpawn: function (data) {
        if (net && net.isOnline) net.sendPadSpawn(data);
      },
      onDetonate: function (data) {
        if (net && net.isOnline) net.sendDetonate(data);
      }
    };
  }

  // ==================== MATCH FLOW ORCHESTRATION ====================
  function serializeRoundPlayers(players) {
    var out = [];
    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      out.push({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
        peerId: p.peerId,
        loadout: Rivals.Utils.deepClone(p.loadout),
        pos: Rivals.Utils.vec3Clone(p.pos),
        yaw: p.yaw,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        damageDealt: p.damageDealt
      });
    }
    return out;
  }

  function startMatchAsAuthority() {
    var net = Rivals.Network;
    var lobby = net.getLobbyState();
    if (!lobby) return;

    var settings = getSettings();
    var players = buildPlayersFromLobby(lobby);

    _matchState = Rivals.createMatchState({
      phase: 'LOBBY',
      mode: net.mode || 'solo',
      roomCode: net.roomCode || '',
      mapId: lobby.mapId || 'arena',
      format: lobby.format || '2v2',
      botDifficulty: lobby.botDifficulty || 'medium',
      banPhaseEnabled: Boolean(lobby.banPhaseEnabled || lobby.banPhase),
      fillWithBots: lobby.fillWithBots !== undefined ? Boolean(lobby.fillWithBots) : true
    });
    _matchState.players = players;
    _localPlayer = findLocalPlayer(players);

    buildOrSwitchMap(_matchState.mapId, settings.shadowQuality || 'high');
    syncPlayerRigs(players);
    Rivals.Combat.resetRound(_scene);
    Rivals.UI.clearKillfeed();
    Rivals.UI.clearCombatOverlays();
    net.setSimulationContext({ matchState: _matchState, players: players, mapData: _mapData });

    if (_matchState.banPhaseEnabled) {
      beginBanPhase();
    } else {
      beginLoadoutRound();
    }
  }

  function beginBanPhase() {
    var cfg = getCfg();
    _matchState.phase = 'BAN';
    _matchState.phaseTimer = cfg.BAN_TIME || 12;
    _matchState.banPicks = { blue: null, red: null };
    _matchState.bannedWeapons = [];
    exitPointerLockSafe();
    Rivals.UI.setScreenPhase('BAN', _matchState, _localPlayer, Rivals.Network.isAuthority);

    if (Rivals.Network.isHost) {
      Rivals.Network.broadcastRoundStart({
        phase: 'BAN',
        mapId: _matchState.mapId,
        format: _matchState.format,
        roundNumber: 0,
        scores: _matchState.scores,
        bannedWeapons: [],
        banPicks: _matchState.banPicks,
        players: serializeRoundPlayers(_matchState.players)
      });
    }
  }

  function finalizeBanAndStartLoadout() {
    var all = Rivals.WeaponAPI ? Rivals.WeaponAPI.getAll() : [];
    var picks = _matchState.banPicks || { blue: null, red: null };
    if (!picks.blue && all.length > 0) {
      var candB = all[Math.floor(Math.random() * all.length)];
      if (candB && candB.id !== picks.red) picks.blue = candB.id;
    }
    if (!picks.red && all.length > 0) {
      var candR = all[Math.floor(Math.random() * all.length)];
      if (candR && candR.id !== picks.blue) picks.red = candR.id;
    }

    var banned = [];
    if (picks.blue) banned.push(picks.blue);
    if (picks.red && banned.indexOf(picks.red) === -1) banned.push(picks.red);
    _matchState.bannedWeapons = banned;

    for (var i = 0; i < _matchState.players.length; i++) {
      ensureValidLoadout(_matchState.players[i], banned);
    }
    beginLoadoutRound();
  }

  function beginLoadoutRound() {
    var cfg = getCfg();
    _matchState.roundNumber = (_matchState.roundNumber || 0) + 1;
    _matchState.phase = 'LOADOUT';
    _matchState.phaseTimer = cfg.LOADOUT_TIME || 10;
    _matchState.overtimeActive = false;
    _matchState.hazardRadius = (_mapData && _mapData.bounds && _mapData.bounds.maxRadius) || 55;
    _matchState.readyPlayers = {};

    if (Rivals.Bots && Rivals.Bots.prepareBotsForRound) {
      Rivals.Bots.prepareBotsForRound(_matchState.players, _matchState.bannedWeapons);
    }
    for (var i = 0; i < _matchState.players.length; i++) {
      var p = _matchState.players[i];
      if (p.isBot) _matchState.readyPlayers[p.id] = true;
      ensureValidLoadout(p, _matchState.bannedWeapons);
    }

    Rivals.Combat.resetRound(_scene);
    Rivals.Maps.updateHazardRing(_mapData, _matchState.hazardRadius);
    exitPointerLockSafe();
    clearInputState();
    Rivals.UI.clearCombatOverlays();
    Rivals.UI.setScreenPhase('LOADOUT', _matchState, _localPlayer, Rivals.Network.isAuthority);
    Rivals.UI.updateLoadoutTimer(_matchState.phaseTimer, false);

    if (Rivals.Network.isHost) {
      Rivals.Network.broadcastRoundStart({
        phase: 'LOADOUT',
        mapId: _matchState.mapId,
        format: _matchState.format,
        roundNumber: _matchState.roundNumber,
        scores: _matchState.scores,
        bannedWeapons: _matchState.bannedWeapons,
        players: serializeRoundPlayers(_matchState.players)
      });
    }
  }

  function beginCombatRound() {
    var cfg = getCfg();
    _matchState.phase = 'COMBAT';
    _matchState.phaseTimer = cfg.COMBAT_TIME || 90;
    _matchState.elapsedCombatTime = 0;
    _matchState.overtimeActive = false;
    _matchState.hazardRadius = (_mapData && _mapData.bounds && _mapData.bounds.maxRadius) || 55;
    _paused = false;
    _hazardTickAccum = 0;

    // Rebuild dynamic walls/pads cleanly each round
    if (_mapData) {
      buildOrSwitchMap(_matchState.mapId, getSettings().shadowQuality || 'high');
    }
    spawnAllPlayers(_matchState.players);
    syncPlayerRigs(_matchState.players);
    Rivals.Combat.resetRound(_scene);
    if (Rivals.Bots && Rivals.Bots.resetRound) {
      Rivals.Bots.resetRound(_matchState.players);
    }
    Rivals.Maps.updateHazardRing(_mapData, _matchState.hazardRadius);
    Rivals.Network.setSimulationContext({ matchState: _matchState, players: _matchState.players, mapData: _mapData });

    Rivals.UI.clearCombatOverlays();
    Rivals.UI.setScreenPhase('COMBAT', _matchState, _localPlayer, Rivals.Network.isAuthority);

    if (Rivals.Audio && Rivals.Audio.playHorn) {
      Rivals.Audio.playHorn('start');
    }

    if (Rivals.Network.isHost) {
      Rivals.Network.broadcastRoundStart({
        phase: 'COMBAT',
        mapId: _matchState.mapId,
        format: _matchState.format,
        roundNumber: _matchState.roundNumber,
        scores: _matchState.scores,
        bannedWeapons: _matchState.bannedWeapons,
        players: serializeRoundPlayers(_matchState.players)
      });
    }
  }

  function endRoundAsAuthority(winnerTeam) {
    if (!_matchState || _matchState.phase !== 'COMBAT') return;
    var cfg = getCfg();
    _matchState.phase = 'ROUND_END';
    _matchState.phaseTimer = cfg.ROUND_END_TIME || 3;
    _matchState.roundWinner = winnerTeam;

    if (winnerTeam === 'blue' || winnerTeam === 'red') {
      _matchState.scores[winnerTeam] = (_matchState.scores[winnerTeam] || 0) + 1;
    }

    var sorted = _matchState.players.slice().sort(function (a, b) {
      var sa = (a.kills || 0) * 120 + (a.damageDealt || 0) + (a.alive ? 40 : 0);
      var sb = (b.kills || 0) * 120 + (b.damageDealt || 0) + (b.alive ? 40 : 0);
      return sb - sa;
    });
    _matchState.mvpPlayerId = sorted[0] ? sorted[0].id : null;

    exitPointerLockSafe();
    _scoreboardOpen = false;
    Rivals.UI.setScreenPhase('ROUND_END', _matchState, _localPlayer, Rivals.Network.isAuthority);

    if (Rivals.Audio && Rivals.Audio.playHorn && _localPlayer) {
      Rivals.Audio.playHorn(winnerTeam === _localPlayer.team ? 'win' : 'loss');
    }

    if (Rivals.Network.isHost) {
      Rivals.Network.broadcastRoundEnd({
        roundNumber: _matchState.roundNumber,
        roundWinner: winnerTeam,
        scores: _matchState.scores,
        mvpPlayerId: _matchState.mvpPlayerId,
        players: serializeRoundPlayers(_matchState.players)
      });
    }
  }

  function finishMatchAsAuthority() {
    var scores = _matchState.scores || { blue: 0, red: 0 };
    var winnerTeam = scores.blue >= scores.red ? 'blue' : 'red';
    _matchState.phase = 'MATCH_END';
    _matchState.winnerTeam = winnerTeam;

    exitPointerLockSafe();
    Rivals.UI.setScreenPhase('MATCH_END', _matchState, _localPlayer, Rivals.Network.isAuthority);

    if (Rivals.Network.isHost) {
      Rivals.Network.broadcastMatchEnd({
        winnerTeam: winnerTeam,
        scores: scores,
        players: serializeRoundPlayers(_matchState.players)
      });
    }
  }

  function returnToLobby() {
    _paused = false;
    clearInputState();
    exitPointerLockSafe();
    Rivals.Combat.resetRound(_scene);
    Rivals.UI.clearKillfeed();
    Rivals.UI.clearCombatOverlays();

    if (Rivals.Network.isClient) {
      Rivals.Network.disconnect();
      Rivals.UI.updateNetworkStatus('join', 'Disconnected');
    } else if (Rivals.Network.isHost) {
      Rivals.Network.setLobbyConfig({ phase: 'LOBBY' });
    }

    if (!_matchState) _matchState = Rivals.createMatchState();
    _matchState.phase = 'LOBBY';
    _localPlayer = null;
    buildOrSwitchMap(_lastMapId || 'arena', getSettings().shadowQuality || 'high');
    Rivals.Entities.clear(_scene);
    Rivals.UI.setScreenPhase('LOBBY', _matchState, null, Rivals.Network.isAuthority);

    var lobby = Rivals.Network.getLobbyState();
    if (lobby) {
      Rivals.UI.renderLobbyState(lobby, Rivals.Network.isAuthority || Rivals.Network.isSolo, Rivals.Network.localPlayerId);
    }
  }

  // ==================== NETWORK EVENT BINDINGS ====================
  function bindNetworkEvents() {
    var net = Rivals.Network;
    if (!net || !net.on) return;

    net.on('status', function (statusText, detail) {
      if (_lobbyMode === 'host' || net.isHost) {
        Rivals.UI.updateNetworkStatus('host', statusText, detail);
      } else if (_lobbyMode === 'join' || net.isClient) {
        Rivals.UI.updateNetworkStatus('join', statusText, detail);
      }
    });

    net.on('host_ready', function (info) {
      if (info && info.roomCode) {
        Rivals.UI.setHostRoomCode(info.roomCode);
      }
    });

    net.on('lobby_sync', function (lobbyState) {
      if (net.isClient && lobbyState && lobbyState.phase === 'LOBBY' && _matchState && _matchState.phase !== 'LOBBY') {
        _paused = false;
        clearInputState();
        exitPointerLockSafe();
        Rivals.Combat.resetRound(_scene);
        Rivals.UI.clearKillfeed();
        Rivals.UI.clearCombatOverlays();
        _matchState.phase = 'LOBBY';
        _localPlayer = null;
        Rivals.Entities.clear(_scene);
        Rivals.UI.setScreenPhase('LOBBY', _matchState, null, false);
      }
      Rivals.UI.renderLobbyState(lobbyState, net.isAuthority || net.isSolo, net.localPlayerId);
      if (lobbyState && lobbyState.mapId && lobbyState.mapId !== _lastMapId && (!_matchState || _matchState.phase === 'LOBBY')) {
        buildOrSwitchMap(lobbyState.mapId, getSettings().shadowQuality || 'high');
      }
    });

    net.on('disconnected', function (info) {
      if (_matchState && _matchState.phase !== 'LOBBY') {
        returnToLobby();
      }
      if (info && info.reason) {
        Rivals.UI.updateNetworkStatus('join', info.reason);
      }
    });

    net.on('ban_pick', function (pkt) {
      if (!_matchState || _matchState.phase !== 'BAN' || !pkt) return;
      var t = pkt.team === 'red' ? 'red' : 'blue';
      if (!_matchState.banPicks[t] && pkt.weaponId) {
        _matchState.banPicks[t] = pkt.weaponId;
        Rivals.UI.renderBanPhase(_matchState, _localPlayer ? _localPlayer.team : 'blue');
      }
    });

    net.on('loadout_lock', function (pkt, fromId) {
      if (!_matchState || !pkt) return;
      var pid = pkt.playerId || pkt.senderId || fromId;
      for (var i = 0; i < _matchState.players.length; i++) {
        var p = _matchState.players[i];
        if (p.id === pid) {
          if (pkt.loadout) {
            p.loadout = Rivals.Utils.deepClone(pkt.loadout);
            ensureValidLoadout(p, _matchState.bannedWeapons);
            Rivals.Utils.initWeaponAmmoForPlayer(p);
          }
          if (pkt.ready) _matchState.readyPlayers[p.id] = true;
          break;
        }
      }
    });

    net.on('round_start', function (pkt) {
      if (!net.isClient || !pkt) return;
      if (!_matchState) _matchState = Rivals.createMatchState({ mode: 'client', roomCode: net.roomCode });
      _matchState.mode = 'client';
      _matchState.roomCode = net.roomCode || '';
      _matchState.mapId = pkt.mapId || _matchState.mapId;
      _matchState.format = pkt.format || _matchState.format;
      _matchState.roundNumber = pkt.roundNumber || 0;
      _matchState.scores = pkt.scores || _matchState.scores;
      _matchState.bannedWeapons = pkt.bannedWeapons || [];
      _matchState.banPicks = pkt.banPicks || _matchState.banPicks;

      if (_matchState.mapId !== _lastMapId || pkt.phase === 'COMBAT') {
        buildOrSwitchMap(_matchState.mapId, getSettings().shadowQuality || 'high');
      }

      if (Array.isArray(pkt.players)) {
        var newPlayers = [];
        for (var i = 0; i < pkt.players.length; i++) {
          var sp = pkt.players[i];
          var ps = Rivals.createPlayerState({
            id: sp.id,
            name: sp.name,
            team: sp.team,
            isLocal: sp.id === net.localPlayerId,
            isBot: Boolean(sp.isBot),
            botDifficulty: sp.botDifficulty || 'medium',
            peerId: sp.peerId,
            loadout: sp.loadout
          });
          if (sp.pos) ps.pos = Rivals.Utils.vec3Clone(sp.pos);
          if (typeof sp.yaw === 'number') ps.yaw = sp.yaw;
          ps.kills = sp.kills || 0;
          ps.deaths = sp.deaths || 0;
          ps.assists = sp.assists || 0;
          ps.damageDealt = sp.damageDealt || 0;
          Rivals.Utils.initWeaponAmmoForPlayer(ps);
          newPlayers.push(ps);
        }
        _matchState.players = newPlayers;
        _localPlayer = findLocalPlayer(newPlayers);
        syncPlayerRigs(newPlayers);
      }

      net.setSimulationContext({ matchState: _matchState, players: _matchState.players, mapData: _mapData });
      Rivals.Combat.resetRound(_scene);
      Rivals.UI.clearCombatOverlays();

      var cfg = getCfg();
      _matchState.phase = pkt.phase || 'LOADOUT';
      if (_matchState.phase === 'BAN') {
        _matchState.phaseTimer = cfg.BAN_TIME || 12;
        exitPointerLockSafe();
      } else if (_matchState.phase === 'LOADOUT') {
        _matchState.phaseTimer = cfg.LOADOUT_TIME || 10;
        _matchState.readyPlayers = {};
        exitPointerLockSafe();
        Rivals.UI.updateLoadoutTimer(_matchState.phaseTimer, false);
      } else if (_matchState.phase === 'COMBAT') {
        _matchState.phaseTimer = cfg.COMBAT_TIME || 90;
        _matchState.overtimeActive = false;
        _matchState.hazardRadius = (_mapData && _mapData.bounds && _mapData.bounds.maxRadius) || 55;
        Rivals.Maps.updateHazardRing(_mapData, _matchState.hazardRadius);
        if (Rivals.Audio && Rivals.Audio.playHorn) Rivals.Audio.playHorn('start');
      }
      Rivals.UI.setScreenPhase(_matchState.phase, _matchState, _localPlayer, false);
    });

    net.on('state_snapshot', function (snap) {
      if (!net.isClient || !_matchState || !snap) return;
      if (typeof snap.roundTimer === 'number') _matchState.phaseTimer = snap.roundTimer;
      if (snap.scores) _matchState.scores = snap.scores;
      _matchState.overtimeActive = Boolean(snap.overtimeActive);
      if (typeof snap.hazardRadius === 'number') {
        _matchState.hazardRadius = snap.hazardRadius;
        Rivals.Maps.updateHazardRing(_mapData, _matchState.hazardRadius);
      }
    });

    net.on('round_end', function (pkt) {
      if (!net.isClient || !_matchState || !pkt) return;
      _matchState.phase = 'ROUND_END';
      _matchState.phaseTimer = getCfg().ROUND_END_TIME || 3;
      _matchState.roundWinner = pkt.roundWinner;
      if (pkt.scores) _matchState.scores = pkt.scores;
      _matchState.mvpPlayerId = pkt.mvpPlayerId || null;
      exitPointerLockSafe();
      if (Rivals.Audio && Rivals.Audio.playHorn && _localPlayer) {
        Rivals.Audio.playHorn(pkt.roundWinner === _localPlayer.team ? 'win' : 'loss');
      }
      Rivals.UI.setScreenPhase('ROUND_END', _matchState, _localPlayer, false);
    });

    net.on('match_end', function (pkt) {
      if (!net.isClient || !_matchState || !pkt) return;
      _matchState.phase = 'MATCH_END';
      _matchState.winnerTeam = pkt.winnerTeam;
      if (pkt.scores) _matchState.scores = pkt.scores;
      exitPointerLockSafe();
      Rivals.UI.setScreenPhase('MATCH_END', _matchState, _localPlayer, false);
    });

    net.on('fire_shot', function (pkt) {
      if (!pkt || (_localPlayer && pkt.shooterId === _localPlayer.id)) return;
      Rivals.Combat.playRemoteFireEffect(pkt, _scene);
    });

    net.on('spawn_projectile', function (pkt) {
      if (!pkt || (_localPlayer && pkt.ownerId === _localPlayer.id)) return;
      Rivals.Combat.spawnRemoteProjectile(pkt, _scene);
    });

    net.on('detonate', function (pkt) {
      if (!pkt || (_localPlayer && pkt.ownerId === _localPlayer.id)) return;
      Rivals.Combat.handleRemoteDetonate(pkt, _scene);
    });

    net.on('wall_spawn', function (pkt) {
      if (!pkt || !_mapData || (_localPlayer && pkt.ownerId === _localPlayer.id)) return;
      Rivals.Maps.addDynamicWall(_mapData, _scene, pkt.pos, pkt.yaw, pkt.ownerId, pkt.team);
    });

    net.on('pad_spawn', function (pkt) {
      if (!pkt || !_mapData || (_localPlayer && pkt.ownerId === _localPlayer.id)) return;
      Rivals.Maps.addDeployablePad(_mapData, _scene, pkt.pos, pkt.ownerId);
    });

    net.on('damage_applied', function (pkt) {
      if (!pkt || !_localPlayer) return;
      // Apply local victim feedback when hit via network authority
      if (pkt.targetId === _localPlayer.id && pkt.attackerId !== _localPlayer.id) {
        if (pkt.origin) Rivals.UI.pushDamageIndicator(pkt.origin);
        if (pkt.blindTimer > 0) {
          _localPlayer.status.blindTimer = Math.max(_localPlayer.status.blindTimer || 0, pkt.blindTimer);
          _localPlayer.status.blindIntensity = Math.max(_localPlayer.status.blindIntensity || 0, pkt.blindIntensity || 1);
        }
        if (pkt.freezeTimer > 0) {
          _localPlayer.status.frozenTimer = Math.max(_localPlayer.status.frozenTimer || 0, pkt.freezeTimer);
          if (Rivals.Audio && Rivals.Audio.playFreeze) Rivals.Audio.playFreeze();
        }
        if (pkt.shattered && Rivals.Audio && Rivals.Audio.playShatter) {
          Rivals.Audio.playShatter();
        }
      }
    });

    net.on('player_died', function (pkt) {
      if (!pkt) return;
      recordKillEvent(pkt);
      if (_matchState && _matchState.players) {
        for (var i = 0; i < _matchState.players.length; i++) {
          if (_matchState.players[i].id === pkt.victimId) {
            _matchState.players[i].alive = false;
            _matchState.players[i].hp = 0;
            break;
          }
        }
      }
      if (_localPlayer && pkt.killerId === _localPlayer.id && pkt.victimId !== _localPlayer.id) {
        if (Rivals.Audio && Rivals.Audio.playKill) Rivals.Audio.playKill();
      }
    });
  }

  // ==================== INPUT LISTENERS & TRANSLATION ====================
  function isInputFocused() {
    var el = document.activeElement;
    if (!el) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function isActionDown(codeList) {
    for (var i = 0; i < codeList.length; i++) {
      if (codeList[i] && _downCodes[codeList[i]]) return true;
    }
    return false;
  }

  function consumeActionPressed(codeList) {
    var hit = false;
    for (var i = 0; i < codeList.length; i++) {
      var c = codeList[i];
      if (c && _pressedCodes[c]) {
        hit = true;
        delete _pressedCodes[c];
      }
    }
    return hit;
  }

  function switchLocalSlot(targetSlot) {
    if (!_localPlayer || !_localPlayer.loadout || !_localPlayer.loadout[targetSlot]) return;
    if (_localPlayer.activeSlot === targetSlot) return;
    _localPlayer.lastCombatSlot = _localPlayer.activeSlot;
    _localPlayer.activeSlot = targetSlot;
  }

  function cycleLocalSlot(dir) {
    if (!_localPlayer) return;
    var order = ['primary', 'secondary', 'melee', 'utility'];
    var idx = order.indexOf(_localPlayer.activeSlot || 'primary');
    if (idx < 0) idx = 0;
    var nextIdx = (idx + dir + order.length) % order.length;
    switchLocalSlot(order[nextIdx]);
  }

  function buildLocalInputForTick() {
    var s = getSettings();
    var b = s.binds || {};

    // Slot switches
    if (consumeActionPressed([b.slot1])) switchLocalSlot('primary');
    if (consumeActionPressed([b.slot2])) switchLocalSlot('secondary');
    if (consumeActionPressed([b.slot3])) switchLocalSlot('melee');
    if (consumeActionPressed([b.slot4])) switchLocalSlot('utility');

    if (consumeActionPressed([b.quickSwitch])) {
      var prev = _localPlayer.lastCombatSlot || 'secondary';
      if (prev === _localPlayer.activeSlot) {
        prev = _localPlayer.activeSlot === 'primary' ? 'secondary' : 'primary';
      }
      switchLocalSlot(prev);
    }

    var quickMeleePressed = consumeActionPressed([b.quickMelee, b.quickMeleeAlt]);
    if (quickMeleePressed) {
      switchLocalSlot('melee');
    }

    var moveZ = (isActionDown([b.forward]) ? 1 : 0) - (isActionDown([b.backward]) ? 1 : 0);
    var moveX = (isActionDown([b.right]) ? 1 : 0) - (isActionDown([b.left]) ? 1 : 0);

    var jumpPressed = consumeActionPressed([b.jump, b.jumpAlt]) || _wheelJumpQueued;
    _wheelJumpQueued = false;
    var jumpHeld = isActionDown([b.jump, b.jumpAlt]) || jumpPressed;

    var sprintPressed = consumeActionPressed([b.sprint]);
    if (s.sprintMode === 'toggle' && sprintPressed) {
      _toggleSprintOn = !_toggleSprintOn;
    }
    var sprintHeld = s.sprintMode === 'toggle' ? _toggleSprintOn : isActionDown([b.sprint]);
    if (s.autoSprint && moveZ > 0) sprintHeld = true;

    var crouchPressed = consumeActionPressed([b.crouch, b.crouchAlt]);
    if (s.crouchMode === 'toggle' && crouchPressed) {
      _toggleCrouchOn = !_toggleCrouchOn;
    }
    var crouchHeld = s.crouchMode === 'toggle' ? _toggleCrouchOn : isActionDown([b.crouch, b.crouchAlt]);

    var firePressed = consumeActionPressed([b.fire]) || quickMeleePressed;
    var fireHeld = isActionDown([b.fire]) || quickMeleePressed;
    var altFirePressed = consumeActionPressed([b.altFire]);
    var altFireHeld = isActionDown([b.altFire]);
    var reloadPressed = consumeActionPressed([b.reload]);
    var quickUtilityPressed = consumeActionPressed([b.quickUtility]);
    var quickUtilityHeld = isActionDown([b.quickUtility]);
    var inspectPressed = consumeActionPressed([b.inspect]);

    return {
      moveX: moveX,
      moveZ: moveZ,
      jumpPressed: jumpPressed,
      jumpHeld: jumpHeld,
      sprintPressed: sprintPressed,
      sprintHeld: sprintHeld,
      crouchPressed: crouchPressed,
      crouchHeld: crouchHeld,
      firePressed: firePressed,
      fireHeld: fireHeld,
      altFirePressed: altFirePressed,
      altFireHeld: altFireHeld,
      reloadPressed: reloadPressed,
      quickUtilityPressed: quickUtilityPressed,
      quickUtilityHeld: quickUtilityHeld,
      inspectPressed: inspectPressed
    };
  }

  function bindGlobalInputListeners() {
    document.addEventListener('pointerlockchange', function () {
      _pointerLocked = document.pointerLockElement === _canvas;
      if (!_pointerLocked && _matchState && _matchState.phase === 'COMBAT' && !Rivals.UI.isModalOpen()) {
        _paused = true;
        clearInputState();
        Rivals.UI.setPauseVisible(true, _matchState);
      }
    });

    if (_canvas) {
      _canvas.addEventListener('mousedown', function () {
        if (Rivals.Audio && Rivals.Audio.unlock) Rivals.Audio.unlock();
        if (_matchState && _matchState.phase === 'COMBAT' && !Rivals.UI.isModalOpen() && !_paused && !_pointerLocked) {
          requestPointerLockSafe();
        }
      });
    }

    global.addEventListener('keydown', function (e) {
      if (Rivals.UI && Rivals.UI.isCapturingKeybind && Rivals.UI.isCapturingKeybind()) return;
      if (isInputFocused()) return;

      if (e.code === 'Escape') {
        if (_matchState && _matchState.phase === 'COMBAT') {
          if (Rivals.UI.isModalOpen()) {
            if (!_paused) {
              Rivals.UI.closeSettings();
            } else {
              resumeMatch();
            }
          } else {
            _paused = true;
            clearInputState();
            exitPointerLockSafe();
            Rivals.UI.setPauseVisible(true, _matchState);
          }
        }
        return;
      }

      if (!_matchState || _matchState.phase !== 'COMBAT' || _paused || Rivals.UI.isModalOpen()) return;

      var binds = getSettings().binds || {};
      if (e.code === (binds.scoreboard || 'Tab')) {
        e.preventDefault();
        _scoreboardOpen = true;
        return;
      }

      if (e.code === 'Space' || e.code === 'Tab') {
        e.preventDefault();
      }

      if (!_downCodes[e.code]) {
        _pressedCodes[e.code] = true;
      }
      _downCodes[e.code] = true;
    });

    global.addEventListener('keyup', function (e) {
      var binds = getSettings().binds || {};
      if (e.code === (binds.scoreboard || 'Tab')) {
        _scoreboardOpen = false;
      }
      delete _downCodes[e.code];
    });

    global.addEventListener('mousedown', function (e) {
      if (Rivals.UI && Rivals.UI.isCapturingKeybind && Rivals.UI.isCapturingKeybind()) return;
      if (Rivals.Audio && Rivals.Audio.unlock) Rivals.Audio.unlock();
      if (!_matchState || _matchState.phase !== 'COMBAT' || _paused || Rivals.UI.isModalOpen()) return;
      if (e.target && e.target !== _canvas && !e.target.classList.contains('pointer-none')) return;

      var code = 'Mouse' + e.button;
      if (!_downCodes[code]) _pressedCodes[code] = true;
      _downCodes[code] = true;
    });

    global.addEventListener('mouseup', function (e) {
      delete _downCodes['Mouse' + e.button];
    });

    global.addEventListener('contextmenu', function (e) {
      if (_matchState && _matchState.phase === 'COMBAT' && !_paused && !Rivals.UI.isModalOpen()) {
        e.preventDefault();
      }
    });

    global.addEventListener('wheel', function (e) {
      if (Rivals.UI && Rivals.UI.isCapturingKeybind && Rivals.UI.isCapturingKeybind()) return;
      if (!_matchState || _matchState.phase !== 'COMBAT' || _paused || Rivals.UI.isModalOpen()) return;
      if (!e.deltaY) return;

      var wheelCode = e.deltaY > 0 ? 'MouseWheelDown' : 'MouseWheelUp';
      var binds = getSettings().binds || {};
      if (wheelCode === binds.jump || wheelCode === binds.jumpAlt) {
        _wheelJumpQueued = true;
        return;
      }
      if (wheelCode === binds.fire || wheelCode === binds.altFire || wheelCode === binds.quickMelee || wheelCode === binds.quickUtility) {
        _pressedCodes[wheelCode] = true;
        return;
      }
      cycleLocalSlot(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });

    global.addEventListener('mousemove', function (e) {
      if (!_pointerLocked || !_localPlayer || !_localPlayer.alive) return;
      if (!_matchState || _matchState.phase !== 'COMBAT' || _paused || Rivals.UI.isModalOpen()) return;

      var s = getSettings();
      var ws = _localPlayer.weaponState || {};
      var sensScale = (s.sensitivity || 1.0) * 0.0022;
      if (ws.scoped) {
        sensScale *= (s.adsMultiplier || 0.65) * 0.55;
      } else if (_downCodes[(s.binds && s.binds.altFire) || 'Mouse2']) {
        sensScale *= (s.adsMultiplier || 0.65);
      }

      var yDir = s.invertY ? 1 : -1;
      var mx = e.movementX || 0;
      var my = e.movementY || 0;
      _localPlayer.yaw = Rivals.Utils.normalizeAngle(_localPlayer.yaw - mx * sensScale);
      _localPlayer.pitch = Rivals.Utils.clamp(_localPlayer.pitch + my * sensScale * yDir, -1.52, 1.52);
    });

    global.addEventListener('blur', function () {
      clearInputState();
    });

    global.addEventListener('resize', function () {
      if (!_renderer || !_camera) return;
      var w = global.innerWidth || 1280;
      var h = global.innerHeight || 720;
      _camera.aspect = w / h;
      _camera.updateProjectionMatrix();
      _renderer.setSize(w, h, false);
    });
  }

  function resumeMatch() {
    _paused = false;
    Rivals.UI.setPauseVisible(false, _matchState);
    Rivals.UI.closeSettings();
    if (_matchState && _matchState.phase === 'COMBAT') {
      requestPointerLockSafe();
    }
  }

  // ==================== MAIN SIMULATION & RENDER LOOP ====================
  function stepGameplayTick(dt) {
    if (!_matchState || !_mapData) return;
    var net = Rivals.Network;
    var phase = _matchState.phase;

    if (phase === 'BAN') {
      _matchState.phaseTimer = Math.max(0, _matchState.phaseTimer - dt);
      if (Rivals.UI.updateBanTimer) {
        Rivals.UI.updateBanTimer(_matchState.phaseTimer);
      }

      if (net.isAuthority) {
        // Auto-pick ban for bot-only teams after brief delay
        var banElapsed = (getCfg().BAN_TIME || 12) - _matchState.phaseTimer;
        if (banElapsed >= 1.2) {
          var teams = ['blue', 'red'];
          for (var bt = 0; bt < teams.length; bt++) {
            var teamName = teams[bt];
            if (_matchState.banPicks[teamName]) continue;
            var hasHuman = false;
            for (var hp = 0; hp < _matchState.players.length; hp++) {
              if (_matchState.players[hp].team === teamName && !_matchState.players[hp].isBot) {
                hasHuman = true;
                break;
              }
            }
            if (!hasHuman && Rivals.WeaponAPI) {
              var allW = Rivals.WeaponAPI.getAll();
              var otherPick = _matchState.banPicks[teamName === 'blue' ? 'red' : 'blue'];
              var pool = allW.filter(function (w) { return w.id !== otherPick; });
              if (pool.length > 0) {
                var pick = pool[Math.floor(Math.random() * pool.length)];
                _matchState.banPicks[teamName] = pick.id;
                Rivals.UI.renderBanPhase(_matchState, _localPlayer ? _localPlayer.team : 'blue');
                if (net.isHost) net.broadcast({ type: 'BAN_PICK', weaponId: pick.id, team: teamName });
              }
            }
          }
        }

        var blueReady = Boolean(_matchState.banPicks.blue);
        var redReady = Boolean(_matchState.banPicks.red);
        if (_matchState.phaseTimer <= 0 || (blueReady && redReady)) {
          finalizeBanAndStartLoadout();
        }
      }
      return;
    }

    if (phase === 'LOADOUT') {
      _matchState.phaseTimer = Math.max(0, _matchState.phaseTimer - dt);
      var localReady = Boolean(_localPlayer && _matchState.readyPlayers[_localPlayer.id]);
      Rivals.UI.updateLoadoutTimer(_matchState.phaseTimer, localReady);

      if (net.isAuthority) {
        var allHumansReady = true;
        for (var i = 0; i < _matchState.players.length; i++) {
          var p = _matchState.players[i];
          if (!p.isBot && !_matchState.readyPlayers[p.id]) {
            allHumansReady = false;
            break;
          }
        }
        if (allHumansReady || _matchState.phaseTimer <= 0) {
          beginCombatRound();
        }
      }
      return;
    }

    if (phase === 'COMBAT') {
      Rivals.Maps.tick(_mapData, _scene, dt);

      if (net.isAuthority) {
        _matchState.elapsedCombatTime = (_matchState.elapsedCombatTime || 0) + dt;
        _matchState.phaseTimer = Math.max(0, _matchState.phaseTimer - dt);

        if (_matchState.phaseTimer <= 0) {
          if (!_matchState.overtimeActive) {
            _matchState.overtimeActive = true;
            _matchState.hazardRadius = (_mapData.bounds && _mapData.bounds.maxRadius) || 55;
            if (Rivals.Audio && Rivals.Audio.playHorn) Rivals.Audio.playHorn('overtime');
          }
          _matchState.hazardRadius = Math.max(4.0, _matchState.hazardRadius - 4.2 * dt);
          Rivals.Maps.updateHazardRing(_mapData, _matchState.hazardRadius);

          // Overtime Hazard ring DPS
          _hazardTickAccum += dt;
          if (_hazardTickAccum >= 0.4) {
            var hDt = _hazardTickAccum;
            _hazardTickAccum = 0;
            var dps = getCfg().HAZARD_DPS || 18;
            for (var hi = 0; hi < _matchState.players.length; hi++) {
              var hpTarget = _matchState.players[hi];
              if (!hpTarget || !hpTarget.alive) continue;
              if (Math.hypot(hpTarget.pos.x, hpTarget.pos.z) > _matchState.hazardRadius) {
                hpTarget.hp = Math.max(0, Math.round((hpTarget.hp - dps * hDt) * 10) / 10);
                if (net.isHost) {
                  net.broadcastDamageApplied({
                    attackerId: null,
                    targetId: hpTarget.id,
                    weaponId: 'hazard',
                    damage: dps * hDt,
                    hpRemaining: hpTarget.hp,
                    hitbox: 'body'
                  });
                }
                if (hpTarget.hp <= 0) {
                  hpTarget.alive = false;
                  hpTarget.deaths = (hpTarget.deaths || 0) + 1;
                  var hKill = {
                    killerId: null,
                    killerName: 'Hazard Ring',
                    killerTeam: null,
                    victimId: hpTarget.id,
                    victimName: hpTarget.name,
                    victimTeam: hpTarget.team,
                    weaponId: 'molotov',
                    isHeadshot: false
                  };
                  recordKillEvent(hKill);
                  if (net.isHost) net.broadcastPlayerDied(hKill);
                }
              }
            }
          }
        }
      }

      var cbs = getCombatCallbacks();
      var settings = getSettings();

      // Local player physics & combat
      if (_localPlayer && _localPlayer.alive) {
        var localIn = (_paused || Rivals.UI.isModalOpen()) ? {
          moveX: 0, moveZ: 0, jumpPressed: false, jumpHeld: false,
          sprintHeld: false, crouchPressed: false, crouchHeld: false,
          firePressed: false, fireHeld: false, altFirePressed: false, altFireHeld: false,
          reloadPressed: false, quickUtilityPressed: false, quickUtilityHeld: false, inspectPressed: false
        } : buildLocalInputForTick();

        var localWep = Rivals.WeaponAPI.get(_localPlayer.loadout[_localPlayer.activeSlot]);
        var physOut = Rivals.Physics.stepPlayer(_localPlayer, localIn, dt, _mapData, localWep, settings);
        if (physOut && Rivals.Audio) {
          if (physOut.doubleJumped) Rivals.Audio.playJump(true);
          else if (physOut.jumped) Rivals.Audio.playJump(false);
          if (physOut.slid) Rivals.Audio.playSlide();
          if (physOut.jumpPad) Rivals.Audio.playDash();
          if ((_localPlayer.stepAccum || 0) - _prevFootstepAccum >= 2.2) {
            _prevFootstepAccum = _localPlayer.stepAccum;
            Rivals.Audio.playFootstep();
          }
        }

        Rivals.Combat.handleLocalInput(_localPlayer, localIn, dt, _mapData, _matchState.players, cbs);
        _localPlayer._lastInputState = localIn;
      }

      // Authority Bot simulation
      if (net.isAuthority && Rivals.Bots) {
        var botCtx = { hazards: Rivals.Combat.getHazards(), roundTimeRemaining: _matchState.phaseTimer };
        for (var bi = 0; bi < _matchState.players.length; bi++) {
          var bot = _matchState.players[bi];
          if (!bot || !bot.isBot || !bot.alive) continue;
          var botIn = Rivals.Bots.think(bot, dt, _matchState.players, _mapData, _matchState, botCtx);
          var botWep = Rivals.WeaponAPI.get(bot.loadout[bot.activeSlot]);
          Rivals.Physics.stepPlayer(bot, botIn, dt, _mapData, botWep, Rivals.Bots.BOT_SETTINGS);
          Rivals.Combat.handleLocalInput(bot, botIn, dt, _mapData, _matchState.players, cbs);
        }
      }

      Rivals.Combat.update(dt, _matchState.players, _localPlayer, _mapData, cbs);

      // Authority Round Win Check
      if (net.isAuthority) {
        var blueAlive = 0;
        var redAlive = 0;
        var blueTotal = 0;
        var redTotal = 0;
        for (var pi = 0; pi < _matchState.players.length; pi++) {
          var pl = _matchState.players[pi];
          if (pl.team === 'red') {
            redTotal++;
            if (pl.alive) redAlive++;
          } else {
            blueTotal++;
            if (pl.alive) blueAlive++;
          }
        }
        if ((blueTotal > 0 && blueAlive === 0) || (redTotal > 0 && redAlive === 0)) {
          var winner = (blueAlive > 0 && redAlive === 0) ? 'blue' : ((redAlive > 0 && blueAlive === 0) ? 'red' : 'draw');
          endRoundAsAuthority(winner);
        }
      }
      return;
    }

    if (phase === 'ROUND_END') {
      _matchState.phaseTimer = Math.max(0, _matchState.phaseTimer - dt);
      Rivals.UI.updateRoundEndCountdown(_matchState.phaseTimer);

      if (net.isAuthority && _matchState.phaseTimer <= 0) {
        var scores = _matchState.scores || { blue: 0, red: 0 };
        var toWin = _matchState.roundsToWin || getCfg().ROUNDS_TO_WIN || 5;
        if (scores.blue >= toWin || scores.red >= toWin) {
          finishMatchAsAuthority();
        } else {
          beginLoadoutRound();
        }
      }
    }
  }

  function updateCameraAndPresentation(frameDt) {
    if (!_camera || !_scene) return;
    var settings = getSettings();
    var phase = (_matchState && _matchState.phase) || 'LOBBY';

    if (phase === 'LOBBY' || phase === 'BAN' || phase === 'LOADOUT' || phase === 'MATCH_END' || !_localPlayer) {
      _lobbyOrbitAngle += frameDt * 0.14;
      var rad = 36;
      _camera.position.set(Math.sin(_lobbyOrbitAngle) * rad, 18, Math.cos(_lobbyOrbitAngle) * rad);
      _camera.lookAt(0, 2.5, 0);
      _camera.fov = settings.fov || 95;
      _camera.updateProjectionMatrix();
      if (Rivals.Viewmodel) {
        Rivals.Viewmodel.update(null, null, frameDt, settings, {});
      }
      return;
    }

    // COMBAT or ROUND_END camera
    if (phase === 'ROUND_END' || !_localPlayer.alive) {
      // MVP Freeze-Cam / Spectate framing
      var focus = null;
      var players = _matchState.players || [];
      if (phase === 'ROUND_END' && _matchState.mvpPlayerId) {
        for (var i = 0; i < players.length; i++) {
          if (players[i].id === _matchState.mvpPlayerId) { focus = players[i]; break; }
        }
      }
      if (!focus) {
        for (var j = 0; j < players.length; j++) {
          if (players[j].alive) { focus = players[j]; break; }
        }
      }
      if (!focus) focus = _localPlayer;

      var fYaw = (focus.yaw || 0) + (phase === 'ROUND_END' ? frameDt * 0.5 : 0);
      var camDist = phase === 'ROUND_END' ? 4.2 : 5.0;
      var cx = focus.pos.x + Math.sin(fYaw) * camDist;
      var cz = focus.pos.z + Math.cos(fYaw) * camDist;
      var cy = focus.pos.y + 2.3;
      _camera.position.set(cx, cy, cz);
      _camera.lookAt(focus.pos.x, focus.pos.y + 1.25, focus.pos.z);
      _camera.fov = settings.fov || 95;
      _camera.updateProjectionMatrix();
      if (Rivals.Viewmodel) {
        Rivals.Viewmodel.update(null, null, frameDt, settings, {});
      }
    } else {
      // 1st-person FPS camera
      var eyeH = typeof _localPlayer.cameraHeight === 'number' ? _localPlayer.cameraHeight : 1.62;
      _camera.position.set(_localPlayer.pos.x, _localPlayer.pos.y + eyeH, _localPlayer.pos.z);
      _camera.rotation.order = 'YXZ';
      _camera.rotation.y = _localPlayer.yaw || 0;
      _camera.rotation.x = _localPlayer.pitch || 0;
      _camera.rotation.z = _localPlayer.cameraRoll || 0;

      var ws = _localPlayer.weaponState || {};
      var baseFov = settings.fov || 95;
      var targetFov = ws.scoped ? 28 : (baseFov + (_localPlayer.fovKick || 0));
      if (Math.abs(_camera.fov - targetFov) > 0.05) {
        _camera.fov = Rivals.Utils.lerp(_camera.fov, targetFov, Math.min(1, frameDt * 18));
        _camera.updateProjectionMatrix();
      }

      if (Rivals.Combat && Rivals.Combat.renderTrajectoryPreview) {
        Rivals.Combat.renderTrajectoryPreview(_localPlayer, _mapData, _scene);
      }
      if (Rivals.Viewmodel) {
        var curWepId = _localPlayer.loadout && _localPlayer.loadout[_localPlayer.activeSlot];
        var curWepDef = Rivals.WeaponAPI.get(curWepId);
        Rivals.Viewmodel.update(_localPlayer, curWepDef, frameDt, settings, _localPlayer._lastInputState || {});
      }
    }

    // Interpolate remote players smoothly & update 3D rigs
    if (Rivals.Network && Rivals.Network.isClient && _matchState.players) {
      Rivals.Network.interpolateRemotePlayers(_matchState.players, performance.now());
    }
    var smokeClouds = Rivals.Combat && Rivals.Combat.getSmokeClouds ? Rivals.Combat.getSmokeClouds() : [];
    if (Rivals.Entities && _matchState.players) {
      for (var k = 0; k < _matchState.players.length; k++) {
        Rivals.Entities.updateRig(_matchState.players[k], frameDt, _camera.position, smokeClouds);
      }
    }
  }

  function frameLoop(nowMs) {
    requestAnimationFrame(frameLoop);

    if (!_lastFrameMs) _lastFrameMs = nowMs;
    var rawDt = (nowMs - _lastFrameMs) / 1000;
    _lastFrameMs = nowMs;
    var frameDt = Math.min(Math.max(rawDt, 0.001), 0.1);

    // FPS counter
    _fpsAccum += rawDt;
    _fpsFrames += 1;
    if (_fpsAccum >= 0.4) {
      _fpsValue = Math.round(_fpsFrames / _fpsAccum);
      _fpsAccum = 0;
      _fpsFrames = 0;
    }

    var fixedDt = getCfg().FIXED_DT || (1 / 60);
    _accumulator = Math.min(_accumulator + frameDt, fixedDt * 5);
    while (_accumulator >= fixedDt) {
      stepGameplayTick(fixedDt);
      _accumulator -= fixedDt;
    }

    if (Rivals.Network && _matchState) {
      Rivals.Network.update(frameDt, _matchState, _matchState.players, _mapData, _localPlayer);
    }

    updateCameraAndPresentation(frameDt);

    if (_matchState && (_matchState.phase === 'COMBAT' || _matchState.phase === 'ROUND_END')) {
      var fb = Rivals.Combat && Rivals.Combat.getActiveVisualFeedback
        ? Rivals.Combat.getActiveVisualFeedback(false)
        : null;
      if (fb && fb.killfeed && fb.killfeed.length > 0) {
        for (var ki = 0; ki < fb.killfeed.length; ki++) {
          recordKillEvent(fb.killfeed[ki]);
        }
      }
      Rivals.UI.updateHUD(
        frameDt,
        _matchState,
        _matchState.players,
        _localPlayer,
        fb,
        Rivals.Network ? Rivals.Network.pingMs : 0,
        _fpsValue,
        _camera,
        _pointerLocked
      );
      Rivals.UI.updateScoreboard(
        _scoreboardOpen && _matchState.phase === 'COMBAT',
        _matchState,
        _matchState.players,
        _localPlayer ? _localPlayer.id : null,
        Rivals.Network ? Rivals.Network.pingMs : 0
      );
    }

    if (_renderer && _scene && _camera) {
      _renderer.render(_scene, _camera);
      if (
        _matchState &&
        _matchState.phase === 'COMBAT' &&
        _localPlayer &&
        _localPlayer.alive &&
        Rivals.Viewmodel
      ) {
        Rivals.Viewmodel.render(_renderer);
      }
    }
  }

  // ==================== BOOTSTRAP ====================
  function init() {
    _canvas = document.getElementById('game-canvas');
    var settings = Rivals.Settings.loadSettings();

    if (Rivals.Audio && Rivals.Audio.init) {
      Rivals.Audio.init();
      Rivals.Audio.setVolume(settings.masterVolume);
    }

    if (typeof global.THREE !== 'undefined' && _canvas) {
      _renderer = new THREE.WebGLRenderer({
        canvas: _canvas,
        antialias: true,
        powerPreference: 'high-performance'
      });
      _renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      _renderer.setSize(global.innerWidth || 1280, global.innerHeight || 720, false);
      _renderer.shadowMap.enabled = settings.shadowQuality !== 'off';
      _renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (THREE.sRGBEncoding) _renderer.outputEncoding = THREE.sRGBEncoding;

      _scene = new THREE.Scene();
      _camera = new THREE.PerspectiveCamera(
        settings.fov || 95,
        (global.innerWidth || 1280) / (global.innerHeight || 720),
        0.08,
        450
      );
      _camera.rotation.order = 'YXZ';

      if (Rivals.Viewmodel) Rivals.Viewmodel.init(_renderer);
      if (Rivals.Combat) Rivals.Combat.init(_scene);
      buildOrSwitchMap('arena', settings.shadowQuality || 'high');
    }

    _matchState = Rivals.createMatchState({ phase: 'LOBBY' });

    Rivals.UI.init({
      onModeChange: function (mode) {
        _lobbyMode = mode;
        var name = getSettings().playerName || 'Player';
        var prev = Rivals.Network.getLobbyState() || {};
        var preserved = {
          format: prev.format || '2v2',
          mapId: prev.mapId || _lastMapId || 'arena',
          botDifficulty: prev.botDifficulty || 'medium',
          banPhaseEnabled: Boolean(prev.banPhaseEnabled),
          fillWithBots: prev.fillWithBots !== undefined ? Boolean(prev.fillWithBots) : true
        };
        if (mode === 'solo') {
          Rivals.Network.startSolo(name, preserved);
          Rivals.UI.setHostRoomCode(null);
        } else if (mode === 'host') {
          Rivals.Network.startSolo(name, preserved);
          Rivals.UI.setHostRoomCode(null);
          Rivals.UI.updateNetworkStatus('host', 'Idle', 'Click OPEN LOBBY to generate a PeerJS room code');
        } else if (mode === 'join') {
          Rivals.Network.disconnect(true);
          Rivals.UI.updateNetworkStatus('join', 'Idle — Enter host code and click Connect');
        }
      },
      onPlayerNameChange: function (newName) {
        if (Rivals.Network && Rivals.Network.lobbyState && Rivals.Network.lobbyState.players) {
          Rivals.Network.localPlayerName = newName;
          for (var i = 0; i < Rivals.Network.lobbyState.players.length; i++) {
            if (Rivals.Network.lobbyState.players[i].id === Rivals.Network.localPlayerId) {
              Rivals.Network.lobbyState.players[i].name = newName;
            }
          }
          if (Rivals.Network.isHost) Rivals.Network.broadcastLobbySync();
          else Rivals.UI.renderLobbyState(Rivals.Network.lobbyState, Rivals.Network.isAuthority || Rivals.Network.isSolo, Rivals.Network.localPlayerId);
        }
      },
      onHostCreate: function () {
        var lobby = Rivals.Network.getLobbyState() || {};
        var code = Rivals.Network.hostMatch(getSettings().playerName || 'Player', {
          format: lobby.format || '2v2',
          mapId: lobby.mapId || _lastMapId || 'arena',
          botDifficulty: lobby.botDifficulty || 'medium',
          banPhaseEnabled: Boolean(lobby.banPhaseEnabled),
          fillWithBots: lobby.fillWithBots !== undefined ? Boolean(lobby.fillWithBots) : true
        });
        Rivals.UI.setHostRoomCode(code);
        Rivals.UI.renderLobbyState(Rivals.Network.getLobbyState(), true, Rivals.Network.localPlayerId);
      },
      onJoinConnect: function (code) {
        Rivals.Network.joinMatch(code, getSettings().playerName || 'Player');
      },
      onJoinDisconnect: function () {
        Rivals.Network.disconnect();
        Rivals.UI.updateNetworkStatus('join', 'Disconnected');
      },
      onLobbyConfigChange: function (patch) {
        if (Rivals.Network && (Rivals.Network.isAuthority || Rivals.Network.isSolo)) {
          Rivals.Network.setLobbyConfig(patch);
        }
        if (patch && patch.mapId && patch.mapId !== _lastMapId) {
          buildOrSwitchMap(patch.mapId, getSettings().shadowQuality || 'high');
        }
      },
      onTeamSwap: function (playerId, nextTeam) {
        if (Rivals.Network && (Rivals.Network.isAuthority || Rivals.Network.isSolo)) {
          Rivals.Network.setPlayerTeam(playerId, nextTeam);
        }
      },
      onStartMatch: function () {
        if (Rivals.Audio && Rivals.Audio.unlock) Rivals.Audio.unlock();
        if (Rivals.Network.isSolo || Rivals.Network.isHost) {
          startMatchAsAuthority();
        }
      },
      onBanFilterChange: function () {
        Rivals.UI.renderBanPhase(_matchState, _localPlayer ? _localPlayer.team : 'blue');
      },
      onBanPick: function (weaponId) {
        if (!_matchState || _matchState.phase !== 'BAN' || !_localPlayer) return;
        var team = _localPlayer.team || 'blue';
        if (_matchState.banPicks[team]) return;
        _matchState.banPicks[team] = weaponId;
        Rivals.UI.renderBanPhase(_matchState, team);
        if (Rivals.Network.isClient) {
          Rivals.Network.sendBanPick(weaponId, team);
        } else if (Rivals.Network.isHost) {
          Rivals.Network.broadcast({ type: 'BAN_PICK', weaponId: weaponId, team: team });
        }
      },
      onSkipBan: function () {
        if (!_matchState || _matchState.phase !== 'BAN') return;
        if (Rivals.Network.isAuthority) {
          finalizeBanAndStartLoadout();
        }
      },
      onLoadoutSelect: function (slot, weaponId) {
        if (!_localPlayer || !_matchState || _matchState.phase !== 'LOADOUT') return;
        if (Rivals.WeaponAPI && Rivals.WeaponAPI.isBanned(weaponId, _matchState.bannedWeapons)) return;
        _localPlayer.loadout[slot] = weaponId;
        Rivals.Utils.initWeaponAmmoForPlayer(_localPlayer);
        Rivals.UI.renderLoadoutOverlay(_matchState, _localPlayer);
        if (Rivals.Network.isClient) {
          Rivals.Network.sendLoadoutLock(_localPlayer.loadout, Boolean(_matchState.readyPlayers[_localPlayer.id]));
        }
      },
      onLoadoutReady: function () {
        if (!_localPlayer || !_matchState || _matchState.phase !== 'LOADOUT') return;
        _matchState.readyPlayers[_localPlayer.id] = true;
        Rivals.UI.updateLoadoutTimer(_matchState.phaseTimer, true);
        if (Rivals.Network.isClient) {
          Rivals.Network.sendLoadoutLock(_localPlayer.loadout, true);
        }
      },
      onSettingsChanged: function (s) {
        if (Rivals.Audio && Rivals.Audio.setVolume) {
          Rivals.Audio.setVolume(s.masterVolume);
        }
        if (s.shadowQuality !== _lastShadowQuality && _scene) {
          buildOrSwitchMap(_lastMapId, s.shadowQuality);
        }
      },
      onResume: resumeMatch,
      onLeaveMatch: returnToLobby,
      onRematch: function () {
        if (Rivals.Network.isAuthority) startMatchAsAuthority();
      },
      onReturnLobby: returnToLobby
    });

    bindNetworkEvents();
    bindGlobalInputListeners();

    Rivals.Network.startSolo(settings.playerName || 'Player', {
      format: '2v2',
      mapId: 'arena',
      botDifficulty: 'medium',
      banPhaseEnabled: false,
      fillWithBots: true
    });
    Rivals.UI.setScreenPhase('LOBBY', _matchState, null, true);

    requestAnimationFrame(frameLoop);
  }

  Rivals.Game = {
    init: init,
    getMatchState: function () { return _matchState; },
    getLocalPlayer: function () { return _localPlayer; },
    getMapData: function () { return _mapData; },
    getScene: function () { return _scene; },
    getCamera: function () { return _camera; }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
