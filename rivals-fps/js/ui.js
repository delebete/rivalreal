(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var BIND_LABELS = [
    { key: 'forward', label: 'Move Forward' },
    { key: 'backward', label: 'Move Backward' },
    { key: 'left', label: 'Strafe Left' },
    { key: 'right', label: 'Strafe Right' },
    { key: 'jump', label: 'Jump' },
    { key: 'jumpAlt', label: 'Alt Jump (Scroll/Bhop)' },
    { key: 'sprint', label: 'Sprint' },
    { key: 'crouch', label: 'Crouch / Slide' },
    { key: 'crouchAlt', label: 'Alt Crouch / Slide' },
    { key: 'fire', label: 'Primary Fire' },
    { key: 'altFire', label: 'Alt Fire / Scope / Ability' },
    { key: 'reload', label: 'Reload' },
    { key: 'slot1', label: 'Slot 1 (Primary)' },
    { key: 'slot2', label: 'Slot 2 (Secondary)' },
    { key: 'slot3', label: 'Slot 3 (Melee)' },
    { key: 'slot4', label: 'Slot 4 (Utility)' },
    { key: 'quickSwitch', label: 'Quick Switch (Prev)' },
    { key: 'quickMelee', label: 'Quick Melee' },
    { key: 'quickMeleeAlt', label: 'Alt Quick Melee' },
    { key: 'quickUtility', label: 'Quick Utility' },
    { key: 'inspect', label: 'Inspect Weapon' },
    { key: 'scoreboard', label: 'Scoreboard (Hold)' }
  ];

  var _els = {};
  var _callbacks = {};
  var _initialized = false;
  var _activeLobbyMode = 'solo';
  var _banFilterSlot = 'all';
  var _listeningBindKey = null;
  var _settingsReturnScreen = null;

  var _hitmarkerState = { timer: 0, isHeadshot: false };
  var _damageArcs = []; // { attackerPos, time, ttl }
  var _dmgPopups = [];  // { amount, worldPos, isCrit, isHeal, time, ttl, el, stackY }
  var _killfeedItems = [];
  var _damageFlash = 0;
  var _hpTrail = 150;
  var _lastInspectorWeaponId = 'assault_rifle';

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatKeyLabel(code) {
    if (!code) return 'UNBOUND';
    if (code === 'Mouse0') return 'LMB';
    if (code === 'Mouse1') return 'MMB';
    if (code === 'Mouse2') return 'RMB';
    if (code === 'Mouse3') return 'Mouse 4';
    if (code === 'Mouse4') return 'Mouse 5';
    if (code === 'MouseWheelDown') return 'Wheel Down';
    if (code === 'MouseWheelUp') return 'Wheel Up';
    if (code === 'ShiftLeft') return 'L-Shift';
    if (code === 'ShiftRight') return 'R-Shift';
    if (code === 'ControlLeft') return 'L-Ctrl';
    if (code === 'ControlRight') return 'R-Ctrl';
    if (code === 'AltLeft') return 'L-Alt';
    if (code === 'Space') return 'Space';
    if (code.indexOf('Key') === 0) return code.slice(3);
    if (code.indexOf('Digit') === 0) return code.slice(5);
    return code;
  }

  function formatTeamSize(format) {
    if (format === '4v4') return 4;
    if (format === '3v3') return 3;
    if (format === '2v2') return 2;
    return 1;
  }

  function getWeaponDef(id) {
    if (Rivals.WeaponAPI && Rivals.WeaponAPI.get) return Rivals.WeaponAPI.get(id);
    return (Rivals.WEAPONS && Rivals.WEAPONS[id]) || null;
  }

  function getWeaponIcon(id) {
    if (Rivals.WeaponAPI && Rivals.WeaponAPI.getIconSvg) return Rivals.WeaponAPI.getIconSvg(id);
    var def = getWeaponDef(id);
    return (def && def.icon) || '';
  }

  function getSettings() {
    if (Rivals.Settings && Rivals.Settings.current) return Rivals.Settings.current;
    return {};
  }

  function cacheElements() {
    var ids = [
      'lobby-screen', 'lobby-player-name', 'btn-lobby-settings',
      'tab-mode-solo', 'tab-mode-host', 'tab-mode-join',
      'panel-mode-solo', 'panel-mode-host', 'panel-mode-join',
      'host-room-code', 'btn-create-host', 'btn-copy-code', 'host-status-dot', 'host-status-text',
      'join-code-input', 'btn-join-connect', 'btn-join-disconnect', 'join-status-dot', 'join-status-text',
      'cfg-format', 'cfg-map', 'cfg-bot-diff', 'cfg-ban-phase', 'cfg-fill-bots', 'cfg-map-desc',
      'roster-format-badge', 'roster-role-hint', 'blue-count', 'red-count',
      'roster-blue-list', 'roster-red-list', 'btn-start-match',
      'ban-phase-modal', 'ban-timer', 'ban-blue-choice', 'ban-red-choice', 'ban-turn-text',
      'ban-slot-filters', 'ban-weapon-grid', 'btn-skip-ban',
      'loadout-overlay', 'loadout-round-kicker', 'loadout-timer', 'btn-loadout-ready',
      'sel-name-primary', 'sel-name-secondary', 'sel-name-melee', 'sel-name-utility',
      'loadout-list-primary', 'loadout-list-secondary', 'loadout-list-melee', 'loadout-list-utility',
      'inspector-icon', 'inspector-name', 'inspector-tag', 'inspector-desc', 'inspector-stats',
      'hud', 'hud-stats', 'hud-fps', 'hud-ping', 'hud-room-pill', 'hud-room-code',
      'hud-blue-portraits', 'hud-red-portraits', 'hud-score-blue', 'hud-score-red',
      'hud-round-label', 'hud-round-timer', 'hud-overtime-alert', 'hud-hazard-radius',
      'hud-killfeed', 'crosshair', 'hitmarker', 'damage-indicators', 'damage-numbers',
      'hud-prompt', 'hud-spectate-banner', 'hud-spectate-target',
      'hud-status-badges', 'hud-channel-bar', 'hud-channel-text', 'hud-channel-pct', 'hud-channel-fill',
      'hud-team-badge', 'hud-hp-num', 'hud-hp-max', 'hud-hp-trail', 'hud-hp-fill',
      'hud-weapon-name', 'hud-weapon-mode', 'hud-ammo-readout', 'hud-ammo-mag', 'hud-ammo-reserve',
      'hud-special-meter', 'hud-special-label', 'hud-special-value', 'hud-special-fill',
      'hud-reload-bar', 'hud-reload-fill',
      'hud-slot-primary', 'hud-slot-secondary', 'hud-slot-melee', 'hud-slot-utility',
      'hud-key-primary', 'hud-key-secondary', 'hud-key-melee', 'hud-key-utility',
      'hud-icon-primary', 'hud-icon-secondary', 'hud-icon-melee', 'hud-icon-utility',
      'hud-name-primary', 'hud-name-secondary', 'hud-name-melee', 'hud-name-utility',
      'hud-meta-primary', 'hud-meta-secondary', 'hud-meta-melee', 'hud-meta-utility',
      'hud-utility-radial',
      'sniper-scope-overlay', 'blind-overlay', 'freeze-overlay', 'burn-overlay',
      'damage-vignette', 'hazard-vignette',
      'scoreboard-modal', 'sb-score-blue', 'sb-score-red', 'sb-map-title', 'sb-round-info',
      'sb-rows-blue', 'sb-rows-red',
      'pause-modal', 'pause-match-info', 'btn-pause-resume', 'btn-pause-settings', 'btn-pause-leave',
      'settings-modal', 'btn-settings-close', 'btn-settings-reset', 'btn-settings-save',
      'keybinds-grid', 'set-sens', 'val-sens', 'set-ads-mult', 'val-ads-mult',
      'set-invert-y', 'set-sprint-mode', 'set-crouch-mode', 'set-auto-sprint',
      'set-fov', 'val-fov', 'set-viewmodel-pos', 'set-shadow-quality', 'set-show-stats',
      'set-volume', 'val-volume', 'ch-preview',
      'set-ch-style', 'set-ch-color', 'set-ch-size', 'val-ch-size',
      'set-ch-thick', 'val-ch-thick', 'set-ch-gap', 'val-ch-gap', 'set-ch-dot', 'set-ch-dynamic',
      'set-player-name', 'set-dmg-numbers', 'set-hitmarkers',
      'round-end-banner', 'round-end-card', 're-kicker', 're-winner-title',
      're-score-blue', 're-score-red', 're-mvp-name', 're-mvp-stats', 're-countdown',
      'match-end-screen', 'match-end-card', 'me-winner-title', 'me-score-blue', 'me-score-red',
      'me-mvp-name', 'me-mvp-stats', 'me-scoreboard-summary', 'btn-match-rematch', 'btn-match-lobby'
    ];

    for (var i = 0; i < ids.length; i++) {
      _els[ids[i]] = $(ids[i]);
    }
  }

  function setVisible(el, visible) {
    if (!el) return;
    if (visible) el.classList.remove('hidden');
    else el.classList.add('hidden');
  }

  function applyCrosshairStyle(el, chCfg, dynamicSpreadPx) {
    if (!el || !chCfg) return;
    el.style.setProperty('--ch-color', chCfg.color || '#00ff88');
    el.style.setProperty('--ch-size', (chCfg.size || 8) + 'px');
    el.style.setProperty('--ch-thick', (chCfg.thickness || 2) + 'px');
    var gap = (chCfg.gap !== undefined ? chCfg.gap : 4) + (chCfg.dynamicSpread ? (dynamicSpreadPx || 0) : 0);
    el.style.setProperty('--ch-gap', gap.toFixed(1) + 'px');

    el.classList.remove('style-cross', 'style-dot', 'style-circle', 'style-tshape', 'no-dot');
    el.classList.add('style-' + (chCfg.style || 'cross'));
    if (!chCfg.centerDot && chCfg.style !== 'dot') {
      el.classList.add('no-dot');
    }
  }

  function updateMapDescription(mapId) {
    if (!_els['cfg-map-desc']) return;
    var list = Rivals.Maps && Rivals.Maps.list ? Rivals.Maps.list() : [];
    var desc = '';
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === mapId) {
        desc = list[i].description;
        break;
      }
    }
    _els['cfg-map-desc'].textContent = desc || '';
  }

  function getQuickWeaponStatText(w) {
    if (!w) return '';
    if (w.slot === 'melee') return 'DMG ' + (w.damage || 35);
    if (w.slot === 'utility') {
      if (w.heal) return '+' + w.heal + ' HP';
      if (w.freezeDuration) return w.freezeDuration + 's ICE';
      if (w.deployPad) return 'PAD x' + (w.charges || 1);
      return (w.damage > 0 ? 'DMG ' + w.damage : (w.charges || 1) + ' CHG');
    }
    if (w.heatBased) return 'HEAT ∞';
    if (w.noReload || w.infiniteAmmo) return 'DMG ' + (w.damage || 0);
    var dmgText = w.pellets ? (w.damage + 'x' + w.pellets) : String(w.damage || 0);
    return 'DMG ' + dmgText;
  }

  function updateInspector(weaponId) {
    var w = getWeaponDef(weaponId);
    if (!w) return;
    _lastInspectorWeaponId = w.id;
    if (_els['inspector-icon']) _els['inspector-icon'].innerHTML = getWeaponIcon(w.id);
    if (_els['inspector-name']) _els['inspector-name'].textContent = w.name;
    if (_els['inspector-tag']) _els['inspector-tag'].textContent = w.mechanicsTag || w.slot.toUpperCase();
    if (_els['inspector-desc']) _els['inspector-desc'].textContent = w.description || '';
    if (_els['inspector-stats']) {
      var st = w.stats || {};
      var html = '';
      var items = [
        { k: 'DMG', v: w.pellets ? (w.damage + '×' + w.pellets) : (w.damage || (w.heal ? '+' + w.heal : 'UTIL')) },
        { k: 'RATE', v: st.fireRate !== undefined ? st.fireRate : '-' },
        { k: 'RANGE', v: w.range ? (w.range + 'm') : (st.range || '-') },
        { k: 'MAG', v: st.mag || (w.magSize ? (w.magSize + '/' + (w.reserveAmmo || 0)) : '-') }
      ];
      for (var i = 0; i < items.length; i++) {
        html += '<div class="instat"><div class="instat-k">' + items[i].k + '</div><div class="instat-v">' + escapeHtml(items[i].v) + '</div></div>';
      }
      _els['inspector-stats'].innerHTML = html;
    }
  }

  // ==================== LOBBY UI ====================
  function setLobbyMode(mode) {
    _activeLobbyMode = mode;
    var tabs = document.querySelectorAll('.mode-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-mode') === mode);
    }
    setVisible(_els['panel-mode-solo'], mode === 'solo');
    setVisible(_els['panel-mode-host'], mode === 'host');
    setVisible(_els['panel-mode-join'], mode === 'join');
  }

  function updateNetworkStatus(role, statusText, detail) {
    var dot = role === 'host' ? _els['host-status-dot'] : _els['join-status-dot'];
    var txt = role === 'host' ? _els['host-status-text'] : _els['join-status-text'];
    if (txt) {
      txt.textContent = detail && statusText === 'Connection Error'
        ? statusText + ': ' + detail
        : statusText;
    }
    if (dot) {
      dot.classList.remove('connecting', 'connected', 'error');
      if (statusText === 'Connecting...') {
        dot.classList.add('connecting');
      } else if (statusText === 'Handshake complete' || statusText === 'Hosting') {
        dot.classList.add('connected');
      } else if (
        statusText === 'Room Full' ||
        statusText === 'Host Disconnected' ||
        statusText === 'Connection Error'
      ) {
        dot.classList.add('error');
      }
    }

    if (role === 'join') {
      var connected = statusText === 'Handshake complete' || statusText === 'Connecting...';
      if (_els['btn-join-disconnect']) setVisible(_els['btn-join-disconnect'], connected);
      if (_els['btn-join-connect']) _els['btn-join-connect'].disabled = statusText === 'Connecting...';
    }
  }

  function setHostRoomCode(code) {
    if (_els['host-room-code']) {
      _els['host-room-code'].textContent = code || 'NOT HOSTING';
    }
    if (_els['btn-copy-code']) {
      _els['btn-copy-code'].disabled = !code;
    }
  }

  function renderLobbyState(lobbyState, isAuthority, localPlayerId) {
    if (!lobbyState) return;

    var format = lobbyState.format || '2v2';
    var teamSize = formatTeamSize(format);
    var mapId = lobbyState.mapId || 'arena';
    var botDiff = lobbyState.botDifficulty || 'medium';
    var banEnabled = Boolean(lobbyState.banPhaseEnabled || lobbyState.banPhase);
    var fillBots = lobbyState.fillWithBots !== undefined ? Boolean(lobbyState.fillWithBots) : true;

    if (_els['cfg-format']) {
      _els['cfg-format'].value = format;
      _els['cfg-format'].disabled = !isAuthority;
    }
    if (_els['cfg-map']) {
      _els['cfg-map'].value = mapId;
      _els['cfg-map'].disabled = !isAuthority;
    }
    updateMapDescription(mapId);

    if (_els['cfg-bot-diff']) {
      _els['cfg-bot-diff'].value = botDiff;
      _els['cfg-bot-diff'].disabled = !isAuthority;
    }
    if (_els['cfg-ban-phase']) {
      _els['cfg-ban-phase'].checked = banEnabled;
      _els['cfg-ban-phase'].disabled = !isAuthority;
    }
    if (_els['cfg-fill-bots']) {
      _els['cfg-fill-bots'].checked = fillBots;
      _els['cfg-fill-bots'].disabled = !isAuthority;
    }

    if (_els['roster-format-badge']) _els['roster-format-badge'].textContent = format.toUpperCase();
    if (_els['roster-role-hint']) {
      _els['roster-role-hint'].textContent = isAuthority
        ? 'Click ↔ to swap player teams before match launch'
        : 'Connected to Host — waiting for Host to start match';
    }

    if (_els['btn-start-match']) {
      if (!isAuthority) {
        _els['btn-start-match'].disabled = true;
        _els['btn-start-match'].textContent = 'WAITING FOR HOST...';
      } else if (_activeLobbyMode === 'host' && !lobbyState.roomCode) {
        _els['btn-start-match'].disabled = true;
        _els['btn-start-match'].textContent = 'OPEN LOBBY FIRST';
      } else {
        _els['btn-start-match'].disabled = false;
        _els['btn-start-match'].textContent = 'START MATCH';
      }
    }

    var humans = lobbyState.players || [];
    var blue = [];
    var red = [];
    for (var i = 0; i < humans.length; i++) {
      if (humans[i].team === 'red') red.push(humans[i]);
      else blue.push(humans[i]);
    }

    function buildTeamRows(listEl, teamList, teamName) {
      if (!listEl) return;
      var html = '';
      var totalSlots = Math.max(teamSize, teamList.length);
      for (var s = 0; s < totalSlots; s++) {
        if (s < teamList.length) {
          var p = teamList[s];
          var isYou = p.id === localPlayerId;
          var otherTeam = teamName === 'blue' ? 'red' : 'blue';
          var swapBtn = isAuthority
            ? '<button class="btn-swap-team" data-swap-id="' + escapeHtml(p.id) + '" data-next-team="' + otherTeam + '" type="button">↔</button>'
            : '';
          html += '<div class="roster-slot">' +
            '<div class="roster-slot-name">' +
            '<span>' + escapeHtml(p.name) + '</span>' +
            (isYou ? '<span class="tag-you">YOU</span>' : '') +
            (p.isHost ? '<span class="badge-pill">HOST</span>' : '') +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
            (p.pingMs ? '<span style="font-size:10px;color:var(--text-dim);">' + p.pingMs + 'ms</span>' : '') +
            swapBtn +
            '</div>' +
            '</div>';
        } else if (fillBots) {
          html += '<div class="roster-slot">' +
            '<div class="roster-slot-name"><span>AI ' + (teamName === 'blue' ? 'Ally' : 'Rival') + '</span><span class="tag-bot">BOT (' + escapeHtml(botDiff.toUpperCase()) + ')</span></div>' +
            '</div>';
        } else {
          html += '<div class="roster-slot empty"><div class="roster-slot-name">Open Slot</div></div>';
        }
      }
      listEl.innerHTML = html;
    }

    buildTeamRows(_els['roster-blue-list'], blue, 'blue');
    buildTeamRows(_els['roster-red-list'], red, 'red');

    var blueFilled = fillBots ? Math.max(blue.length, teamSize) : blue.length;
    var redFilled = fillBots ? Math.max(red.length, teamSize) : red.length;
    if (_els['blue-count']) _els['blue-count'].textContent = blueFilled + '/' + teamSize;
    if (_els['red-count']) _els['red-count'].textContent = redFilled + '/' + teamSize;
  }

  // ==================== BAN PHASE ====================
  function updateBanTimer(seconds) {
    if (_els['ban-timer']) {
      _els['ban-timer'].textContent = Math.max(0, Math.ceil(seconds || 0)) + 's';
    }
  }

  function renderBanPhase(matchState, localTeam) {
    if (!matchState) return;
    var allWeapons = Rivals.WeaponAPI ? Rivals.WeaponAPI.getAll() : [];
    var bluePick = matchState.banPicks && matchState.banPicks.blue;
    var redPick = matchState.banPicks && matchState.banPicks.red;
    var myPicked = localTeam === 'red' ? redPick : bluePick;

    if (_els['ban-timer']) {
      _els['ban-timer'].textContent = Math.max(0, Math.ceil(matchState.phaseTimer || 0)) + 's';
    }
    if (_els['ban-blue-choice']) {
      var bDef = bluePick ? getWeaponDef(bluePick) : null;
      _els['ban-blue-choice'].textContent = bDef ? ('BANNED: ' + bDef.name) : 'Selecting...';
    }
    if (_els['ban-red-choice']) {
      var rDef = redPick ? getWeaponDef(redPick) : null;
      _els['ban-red-choice'].textContent = rDef ? ('BANNED: ' + rDef.name) : 'Selecting...';
    }
    if (_els['ban-turn-text']) {
      _els['ban-turn-text'].textContent = myPicked
        ? 'Your team ban is locked! Waiting for opponent...'
        : 'Pick 1 weapon to ban for this match (' + (localTeam || 'blue').toUpperCase() + ' TEAM)';
    }

    if (_els['btn-skip-ban']) {
      var isAuth = !Rivals.Network || Rivals.Network.isAuthority || Rivals.Network.isSolo;
      _els['btn-skip-ban'].style.display = isAuth ? 'inline-flex' : 'none';
    }

    var grid = _els['ban-weapon-grid'];
    if (!grid) return;

    var html = '';
    for (var i = 0; i < allWeapons.length; i++) {
      var w = allWeapons[i];
      if (_banFilterSlot !== 'all' && w.slot !== _banFilterSlot) continue;
      var isBanned = (bluePick === w.id || redPick === w.id ||
        (matchState.bannedWeapons && matchState.bannedWeapons.indexOf(w.id) !== -1));
      var disabled = Boolean(myPicked || isBanned);
      html += '<button class="weapon-card' + (isBanned ? ' banned' : '') + '" data-ban-id="' + escapeHtml(w.id) + '" ' +
        (disabled ? 'disabled' : '') + ' type="button">' +
        (isBanned ? '<span class="banned-badge">BANNED</span>' : '') +
        '<div class="wc-top"><div class="wc-icon">' + getWeaponIcon(w.id) + '</div><div class="wc-name">' + escapeHtml(w.name) + '</div></div>' +
        '<div class="wc-bottom"><span class="wc-tag">' + escapeHtml(w.slot.toUpperCase()) + '</span><span class="wc-stat">' + escapeHtml(getQuickWeaponStatText(w)) + '</span></div>' +
        '</button>';
    }
    grid.innerHTML = html;
  }

  // ==================== LOADOUT OVERLAY (ALL 38 WEAPONS) ====================
  function renderLoadoutOverlay(matchState, localPlayer) {
    if (!matchState || !localPlayer) return;
    var slots = ['primary', 'secondary', 'melee', 'utility'];
    var banned = matchState.bannedWeapons || [];
    var loadout = localPlayer.loadout || {};

    if (_els['loadout-round-kicker']) {
      _els['loadout-round-kicker'].textContent = 'ROUND ' + (matchState.roundNumber || 1) + ' DEPLOYMENT';
    }

    for (var s = 0; s < slots.length; s++) {
      var slot = slots[s];
      var listEl = _els['loadout-list-' + slot];
      var weapons = Rivals.WeaponAPI ? Rivals.WeaponAPI.listBySlot(slot) : [];
      var selectedId = loadout[slot];

      var selDef = getWeaponDef(selectedId);
      if (_els['sel-name-' + slot]) {
        _els['sel-name-' + slot].textContent = selDef ? selDef.name : (selectedId || '-');
      }

      if (!listEl) continue;
      var html = '';
      for (var i = 0; i < weapons.length; i++) {
        var w = weapons[i];
        var isBanned = banned.indexOf(w.id) !== -1;
        var isSelected = selectedId === w.id;
        html += '<button class="weapon-card' +
          (isSelected ? ' selected' : '') +
          (isBanned ? ' banned' : '') +
          '" data-slot="' + slot + '" data-weapon-id="' + escapeHtml(w.id) + '" ' +
          (isBanned ? 'disabled' : '') + ' type="button">' +
          (isBanned ? '<span class="banned-badge">BANNED</span>' : '') +
          '<div class="wc-top"><div class="wc-icon">' + getWeaponIcon(w.id) + '</div><div class="wc-name">' + escapeHtml(w.name) + '</div></div>' +
          '<div class="wc-bottom"><span class="wc-tag">' + escapeHtml(w.mechanicsTag || w.slot) + '</span><span class="wc-stat">' + escapeHtml(getQuickWeaponStatText(w)) + '</span></div>' +
          '</button>';
      }
      listEl.innerHTML = html;
    }

    updateInspector(loadout.primary || _lastInspectorWeaponId);
  }

  function updateLoadoutTimer(seconds, isReady) {
    if (_els['loadout-timer']) {
      _els['loadout-timer'].textContent = Math.max(0, seconds || 0).toFixed(1) + 's';
    }
    if (_els['btn-loadout-ready']) {
      _els['btn-loadout-ready'].textContent = isReady ? 'LOCKED IN ✓' : 'READY';
      _els['btn-loadout-ready'].classList.toggle('btn-primary', Boolean(isReady));
    }
  }

  // ==================== KILLFEED, DAMAGE NUMBERS & ARCS ====================
  function pushKillfeed(evt) {
    if (!evt) return;
    var wDef = getWeaponDef(evt.weaponId);
    _killfeedItems.unshift({
      killerName: evt.killerName || 'Hazard',
      killerTeam: evt.killerTeam || null,
      victimName: evt.victimName || 'Player',
      victimTeam: evt.victimTeam || 'red',
      weaponId: evt.weaponId || 'assault_rifle',
      weaponName: (wDef && wDef.name) || evt.weaponName || '',
      isHeadshot: Boolean(evt.isHeadshot),
      isBackstab: Boolean(evt.isBackstab),
      shattered: Boolean(evt.shattered),
      time: Date.now()
    });
    if (_killfeedItems.length > 5) _killfeedItems.length = 5;
    renderKillfeed();
  }

  function clearKillfeed() {
    _killfeedItems.length = 0;
    if (_els['hud-killfeed']) _els['hud-killfeed'].innerHTML = '';
  }

  function renderKillfeed() {
    var box = _els['hud-killfeed'];
    if (!box) return;
    var now = Date.now();
    for (var i = _killfeedItems.length - 1; i >= 0; i--) {
      if (now - _killfeedItems[i].time > 5500) {
        _killfeedItems.splice(i, 1);
      }
    }
    var html = '';
    for (var j = 0; j < _killfeedItems.length; j++) {
      var k = _killfeedItems[j];
      var kCls = k.killerTeam === 'red' ? 'red' : (k.killerTeam === 'blue' ? 'blue' : '');
      var vCls = k.victimTeam === 'red' ? 'red' : 'blue';
      var specialBadge = k.isHeadshot
        ? '<span class="kf-hs" title="Headshot">⊕</span>'
        : (k.isBackstab ? '<span class="kf-hs" title="Backstab">★</span>' : (k.shattered ? '<span class="kf-hs" title="Shatter">❄</span>' : ''));
      html += '<div class="killfeed-entry">' +
        '<span class="kf-name ' + kCls + '">' + escapeHtml(k.killerName) + '</span>' +
        '<span class="kf-weapon-icon" title="' + escapeHtml(k.weaponName) + '">' + getWeaponIcon(k.weaponId) + '</span>' +
        specialBadge +
        '<span class="kf-name ' + vCls + '">' + escapeHtml(k.victimName) + '</span>' +
        '</div>';
    }
    box.innerHTML = html;
  }

  function triggerHitmarker(isHeadshot) {
    var settings = getSettings();
    if (settings.hitmarkers === false) return;
    _hitmarkerState.timer = isHeadshot ? 0.24 : 0.16;
    _hitmarkerState.isHeadshot = Boolean(isHeadshot);
  }

  function pushDamageIndicator(attackerPos) {
    if (!attackerPos) return;
    _damageArcs.push({
      attackerPos: { x: attackerPos.x, y: attackerPos.y || 0, z: attackerPos.z },
      time: Date.now(),
      ttl: 900
    });
    if (_damageArcs.length > 6) _damageArcs.shift();
    _damageFlash = Math.min(1, _damageFlash + 0.75);
  }

  function pushDamageNumber(item) {
    var settings = getSettings();
    if (!item || settings.damageNumbers === 'off') return;
    var container = _els['damage-numbers'];
    if (!container) return;

    var el = document.createElement('div');
    el.className = 'dmg-num' + (item.isCrit ? ' crit' : '') + (item.isHeal ? ' heal' : '');
    el.textContent = item.isHeal ? ('+' + Math.round(item.amount)) : String(Math.round(item.amount));
    container.appendChild(el);

    _dmgPopups.push({
      amount: item.amount,
      worldPos: item.worldPos ? { x: item.worldPos.x, y: item.worldPos.y, z: item.worldPos.z } : null,
      isCrit: Boolean(item.isCrit),
      isHeal: Boolean(item.isHeal),
      time: Date.now(),
      ttl: 820,
      jitterX: (Math.random() - 0.5) * 24,
      stackIndex: _dmgPopups.length % 5,
      el: el
    });
  }

  function clearCombatOverlays() {
    _damageArcs.length = 0;
    _hitmarkerState.timer = 0;
    _damageFlash = 0;
    for (var i = 0; i < _dmgPopups.length; i++) {
      if (_dmgPopups[i].el && _dmgPopups[i].el.parentNode) {
        _dmgPopups[i].el.parentNode.removeChild(_dmgPopups[i].el);
      }
    }
    _dmgPopups.length = 0;
    if (_els['damage-indicators']) _els['damage-indicators'].innerHTML = '';
    setVisible(_els['hitmarker'], false);
    setVisible(_els['sniper-scope-overlay'], false);
    setVisible(_els['blind-overlay'], false);
    setVisible(_els['freeze-overlay'], false);
    setVisible(_els['burn-overlay'], false);
    setVisible(_els['damage-vignette'], false);
    setVisible(_els['hazard-vignette'], false);
  }

  function updateHUD(dt, matchState, players, localPlayer, feedback, networkPingMs, fps, camera, pointerLocked) {
    if (!matchState || !localPlayer) return;
    var settings = getSettings();
    var now = Date.now();

    // 1. Performance & Ping stats
    if (_els['hud-stats']) {
      setVisible(_els['hud-stats'], settings.showStats !== false);
      if (_els['hud-fps']) _els['hud-fps'].textContent = String(Math.round(fps || 60));
      if (_els['hud-ping']) {
        _els['hud-ping'].textContent = matchState.mode === 'solo' ? 'SOLO' : (Math.round(networkPingMs || 0) + ' ms');
      }
      if (_els['hud-room-pill'] && _els['hud-room-code']) {
        var showRoom = Boolean(matchState.roomCode && matchState.mode !== 'solo');
        _els['hud-room-pill'].style.display = showRoom ? 'flex' : 'none';
        if (showRoom) _els['hud-room-code'].textContent = matchState.roomCode;
      }
    }

    // 2. Top-Center Scores, Portraits, Round Timer & Overtime
    if (_els['hud-score-blue']) _els['hud-score-blue'].textContent = String((matchState.scores && matchState.scores.blue) || 0);
    if (_els['hud-score-red']) _els['hud-score-red'].textContent = String((matchState.scores && matchState.scores.red) || 0);
    if (_els['hud-round-label']) {
      _els['hud-round-label'].textContent = 'ROUND ' + (matchState.roundNumber || 1) + ' • FT' + (matchState.roundsToWin || 5);
    }

    var remTimer = Math.max(0, matchState.phaseTimer || 0);
    if (_els['hud-round-timer']) {
      var mins = Math.floor(Math.ceil(remTimer) / 60);
      var secs = Math.ceil(remTimer) % 60;
      _els['hud-round-timer'].textContent = mins + ':' + (secs < 10 ? '0' : '') + secs;
      _els['hud-round-timer'].classList.toggle('urgent', remTimer <= 15 || Boolean(matchState.overtimeActive));
    }

    var otActive = Boolean(matchState.overtimeActive);
    setVisible(_els['hud-overtime-alert'], otActive);
    if (otActive && _els['hud-hazard-radius']) {
      _els['hud-hazard-radius'].textContent = String(Math.max(0, Math.round(matchState.hazardRadius || 0)));
    }

    // Alive team portraits
    if (players && _els['hud-blue-portraits'] && _els['hud-red-portraits']) {
      var bHtml = '';
      var rHtml = '';
      for (var i = 0; i < players.length; i++) {
        var pl = players[i];
        var init = escapeHtml((pl.name || 'P').charAt(0).toUpperCase());
        var pip = '<div class="portrait-pip ' + (pl.team === 'red' ? 'red' : 'blue') + (pl.alive ? '' : ' dead') + '" title="' + escapeHtml(pl.name) + '">' +
          (pl.alive ? init : '') + '</div>';
        if (pl.team === 'red') rHtml += pip;
        else bHtml += pip;
      }
      _els['hud-blue-portraits'].innerHTML = bHtml;
      _els['hud-red-portraits'].innerHTML = rHtml;
    }

    // 3. Bottom-Left Vitals & Status Badges
    var hp = Math.max(0, Math.ceil(localPlayer.hp || 0));
    var maxHp = localPlayer.maxHp || 150;
    _hpTrail = _hpTrail + (hp - _hpTrail) * Math.min(1, dt * 6);
    if (_hpTrail < hp) _hpTrail = hp;

    if (_els['hud-hp-num']) _els['hud-hp-num'].textContent = String(hp);
    if (_els['hud-hp-max']) _els['hud-hp-max'].textContent = String(maxHp);
    if (_els['hud-hp-fill']) {
      var pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
      _els['hud-hp-fill'].style.width = pct.toFixed(1) + '%';
      _els['hud-hp-fill'].classList.toggle('low', hp <= 45);
    }
    if (_els['hud-hp-trail']) {
      var trailPct = Math.max(0, Math.min(100, (_hpTrail / maxHp) * 100));
      _els['hud-hp-trail'].style.width = trailPct.toFixed(1) + '%';
    }
    if (_els['hud-team-badge']) {
      var isRed = localPlayer.team === 'red';
      _els['hud-team-badge'].textContent = isRed ? 'RED' : 'BLUE';
      _els['hud-team-badge'].classList.toggle('red', isRed);
    }

    // Status Badges & Channel Bar
    var st = localPlayer.status || {};
    var ws = localPlayer.weaponState || {};
    var us = localPlayer.utilityState || {};
    if (_els['hud-status-badges']) {
      var badges = '';
      if ((st.frozenTimer || 0) > 0) badges += '<span class="status-badge frozen">FROZEN ' + st.frozenTimer.toFixed(1) + 's</span>';
      if ((st.burnTimer || 0) > 0) badges += '<span class="status-badge burning">BURNING ' + st.burnTimer.toFixed(1) + 's</span>';
      if ((st.blindTimer || 0) > 0) badges += '<span class="status-badge blinded">BLINDED</span>';
      if ((ws.deflectTimer || 0) > 0) badges += '<span class="status-badge deflect">KATANA DEFLECT</span>';
      if (localPlayer.sliding) badges += '<span class="status-badge slide">SLIDING</span>';
      _els['hud-status-badges'].innerHTML = badges;
    }

    if (_els['hud-channel-bar']) {
      if (us.channeling) {
        var healPct = Math.min(100, ((us.channelTimer || 0) / 2.5) * 100);
        setVisible(_els['hud-channel-bar'], true);
        if (_els['hud-channel-text']) _els['hud-channel-text'].textContent = 'HEALING MEDKIT (+50 HP)';
        if (_els['hud-channel-pct']) _els['hud-channel-pct'].textContent = Math.round(healPct) + '%';
        if (_els['hud-channel-fill']) _els['hud-channel-fill'].style.width = healPct.toFixed(1) + '%';
      } else if (us.cooking) {
        var cookPct = Math.min(100, ((us.cookTimer || 0) / 3.0) * 100);
        setVisible(_els['hud-channel-bar'], true);
        if (_els['hud-channel-text']) _els['hud-channel-text'].textContent = 'COOKING GRENADE';
        if (_els['hud-channel-pct']) _els['hud-channel-pct'].textContent = (us.cookTimer || 0).toFixed(1) + 's';
        if (_els['hud-channel-fill']) _els['hud-channel-fill'].style.width = cookPct.toFixed(1) + '%';
      } else {
        setVisible(_els['hud-channel-bar'], false);
      }
    }

    // 4. Bottom-Right Weapon Readout & 4 Slots
    var activeSlot = localPlayer.activeSlot || 'primary';
    var activeId = localPlayer.loadout && localPlayer.loadout[activeSlot];
    var activeDef = getWeaponDef(activeId);
    var ammo = (localPlayer.ammo && activeId && localPlayer.ammo[activeId]) || null;

    if (_els['hud-weapon-name']) _els['hud-weapon-name'].textContent = activeDef ? activeDef.name.toUpperCase() : 'WEAPON';
    if (_els['hud-weapon-mode']) {
      _els['hud-weapon-mode'].textContent = activeDef ? String(activeDef.fireMode || activeDef.slot).toUpperCase() : '';
    }

    if (_els['hud-ammo-mag'] && _els['hud-ammo-reserve']) {
      if (!activeDef || activeDef.slot === 'melee') {
        _els['hud-ammo-mag'].textContent = '∞';
        _els['hud-ammo-reserve'].textContent = 'MELEE';
      } else if (activeDef.slot === 'utility') {
        _els['hud-ammo-mag'].textContent = String(us.charges || 0);
        _els['hud-ammo-reserve'].textContent = String(us.maxCharges || 1);
      } else if (activeDef.heatBased && ammo) {
        _els['hud-ammo-mag'].textContent = ammo.overheated ? 'OVERHEAT' : Math.round(100 - (ammo.heat || 0)) + '%';
        _els['hud-ammo-reserve'].textContent = 'CELL';
      } else if (activeDef.noReload || activeDef.infiniteAmmo) {
        _els['hud-ammo-mag'].textContent = '∞';
        _els['hud-ammo-reserve'].textContent = 'INF';
      } else if (ammo) {
        _els['hud-ammo-mag'].textContent = String(ammo.mag !== undefined ? ammo.mag : 0);
        _els['hud-ammo-reserve'].textContent = String(ammo.reserve !== undefined ? ammo.reserve : 0);
      }
    }

    // Special Meter (Heat / Bow Charge / Minigun SpinUp)
    if (_els['hud-special-meter']) {
      if (activeDef && activeDef.heatBased && ammo) {
        setVisible(_els['hud-special-meter'], true);
        var hVal = Math.round(ammo.heat || 0);
        if (_els['hud-special-label']) _els['hud-special-label'].textContent = ammo.overheated ? 'OVERHEATED!' : 'ENERGY HEAT';
        if (_els['hud-special-value']) _els['hud-special-value'].textContent = hVal + '%';
        if (_els['hud-special-fill']) _els['hud-special-fill'].style.width = hVal + '%';
      } else if (activeDef && activeDef.id === 'bow') {
        var bPct = Math.round((ws.bowCharge || 0) * 100);
        setVisible(_els['hud-special-meter'], true);
        if (_els['hud-special-label']) _els['hud-special-label'].textContent = 'BOW DRAW';
        if (_els['hud-special-value']) _els['hud-special-value'].textContent = bPct + '%';
        if (_els['hud-special-fill']) _els['hud-special-fill'].style.width = bPct + '%';
      } else if (activeDef && activeDef.id === 'minigun' && (ws.spinUp || 0) > 0.02) {
        var sPct = Math.round((ws.spinUp || 0) * 100);
        setVisible(_els['hud-special-meter'], true);
        if (_els['hud-special-label']) _els['hud-special-label'].textContent = 'BARREL SPIN';
        if (_els['hud-special-value']) _els['hud-special-value'].textContent = sPct + '%';
        if (_els['hud-special-fill']) _els['hud-special-fill'].style.width = sPct + '%';
      } else {
        setVisible(_els['hud-special-meter'], false);
      }
    }

    // Reload bar
    if (_els['hud-reload-bar']) {
      if (ammo && ammo.reloading && ammo.reloadDuration > 0) {
        var relPct = Math.max(0, Math.min(100, (1 - ammo.reloadTimer / ammo.reloadDuration) * 100));
        setVisible(_els['hud-reload-bar'], true);
        if (_els['hud-reload-fill']) _els['hud-reload-fill'].style.width = relPct.toFixed(1) + '%';
      } else {
        setVisible(_els['hud-reload-bar'], false);
      }
    }

    // 4 Weapon Slot Cards
    var binds = settings.binds || {};
    var slotMeta = [
      { slot: 'primary', bindKey: 'slot1' },
      { slot: 'secondary', bindKey: 'slot2' },
      { slot: 'melee', bindKey: 'slot3' },
      { slot: 'utility', bindKey: 'slot4' }
    ];
    for (var si = 0; si < slotMeta.length; si++) {
      var sm = slotMeta[si];
      var card = _els['hud-slot-' + sm.slot];
      var wId = localPlayer.loadout && localPlayer.loadout[sm.slot];
      var wDef = getWeaponDef(wId);
      if (card) card.classList.toggle('active', activeSlot === sm.slot);
      if (_els['hud-key-' + sm.slot]) _els['hud-key-' + sm.slot].textContent = formatKeyLabel(binds[sm.bindKey] || String(si + 1));
      if (_els['hud-icon-' + sm.slot] && wId) {
        if (_els['hud-icon-' + sm.slot].getAttribute('data-wid') !== wId) {
          _els['hud-icon-' + sm.slot].setAttribute('data-wid', wId);
          _els['hud-icon-' + sm.slot].innerHTML = getWeaponIcon(wId);
        }
      }
      if (_els['hud-name-' + sm.slot]) _els['hud-name-' + sm.slot].textContent = wDef ? wDef.name : sm.slot;

      var metaEl = _els['hud-meta-' + sm.slot];
      if (metaEl) {
        if (sm.slot === 'melee') {
          metaEl.textContent = '+15% SPD';
        } else if (sm.slot === 'utility') {
          if ((us.charges || 0) > 0) {
            metaEl.textContent = 'x' + us.charges + ' READY';
          } else {
            metaEl.textContent = Math.max(0, us.cooldown || 0).toFixed(1) + 's';
          }
        } else {
          var sAmmo = localPlayer.ammo && wId && localPlayer.ammo[wId];
          if (wDef && (wDef.infiniteAmmo || wDef.noReload)) metaEl.textContent = '∞';
          else if (sAmmo) metaEl.textContent = sAmmo.mag + '/' + sAmmo.reserve;
        }
      }
    }

    // Utility radial cooldown SVG
    if (_els['hud-utility-radial']) {
      var uDef = getWeaponDef(localPlayer.loadout && localPlayer.loadout.utility);
      var maxCd = (uDef && uDef.cooldown) || 10;
      var circ = 94.25;
      var fracReady = (us.charges || 0) >= (us.maxCharges || 1)
        ? 1
        : Math.max(0, Math.min(1, 1 - (us.cooldown || 0) / maxCd));
      _els['hud-utility-radial'].style.strokeDashoffset = (circ * (1 - fracReady)).toFixed(2);
    }

    // 5. Center Crosshair & Scope
    var isScoped = Boolean(feedback && feedback.scoped && localPlayer.alive);
    setVisible(_els['sniper-scope-overlay'], isScoped);
    if (_els['crosshair']) {
      setVisible(_els['crosshair'], Boolean(localPlayer.alive && !isScoped));
      var horizSpeed = localPlayer.vel ? Math.hypot(localPlayer.vel.x, localPlayer.vel.z) : 0;
      var dynSpread = (horizSpeed * 0.45) + ((ws._bloom || 0) * 180) + (!localPlayer.onGround ? 4 : 0);
      applyCrosshairStyle(_els['crosshair'], settings.crosshair || {}, dynSpread);
    }

    // 6. Combat Feedback Drain (Hitmarkers, Damage Numbers, Killfeed, Damage Arcs)
    if (feedback) {
      if (feedback.hitmarkers && feedback.hitmarkers.length > 0) {
        var lastHm = feedback.hitmarkers[feedback.hitmarkers.length - 1];
        triggerHitmarker(lastHm.isHeadshot || lastHm.isKill);
      }
      if (feedback.damageNumbers && feedback.damageNumbers.length > 0) {
        for (var dn = 0; dn < feedback.damageNumbers.length; dn++) {
          pushDamageNumber(feedback.damageNumbers[dn]);
        }
      }
      if (feedback.damageIndicators && feedback.damageIndicators.length > 0) {
        for (var di = 0; di < feedback.damageIndicators.length; di++) {
          pushDamageIndicator(feedback.damageIndicators[di].attackerPos);
        }
      }
    }

    if (_hitmarkerState.timer > 0) {
      _hitmarkerState.timer = Math.max(0, _hitmarkerState.timer - dt);
      if (_els['hitmarker']) {
        setVisible(_els['hitmarker'], true);
        _els['hitmarker'].classList.toggle('headshot', _hitmarkerState.isHeadshot);
      }
    } else {
      setVisible(_els['hitmarker'], false);
    }

    // Directional Damage Arcs
    if (_els['damage-indicators']) {
      for (var ai = _damageArcs.length - 1; ai >= 0; ai--) {
        if (now - _damageArcs[ai].time > _damageArcs[ai].ttl) {
          _damageArcs.splice(ai, 1);
        }
      }
      var arcHtml = '';
      var yaw = localPlayer.yaw || 0;
      var fwdX = -Math.sin(yaw);
      var fwdZ = -Math.cos(yaw);
      var rightX = Math.cos(yaw);
      var rightZ = -Math.sin(yaw);
      for (var aj = 0; aj < _damageArcs.length; aj++) {
        var arc = _damageArcs[aj];
        var dx = arc.attackerPos.x - localPlayer.pos.x;
        var dz = arc.attackerPos.z - localPlayer.pos.z;
        var fwdDot = dx * fwdX + dz * fwdZ;
        var rightDot = dx * rightX + dz * rightZ;
        var deg = Math.atan2(rightDot, fwdDot) * (180 / Math.PI);
        var alpha = Math.max(0, 1 - (now - arc.time) / arc.ttl);
        arcHtml += '<div class="dmg-arc" style="transform:rotate(' + deg.toFixed(1) + 'deg);opacity:' + alpha.toFixed(2) + ';"></div>';
      }
      _els['damage-indicators'].innerHTML = arcHtml;
    }

    // 3D -> 2D Floating / Stacked Damage Numbers
    var dmgMode = settings.damageNumbers || 'floating';
    var wW = global.innerWidth || 1280;
    var wH = global.innerHeight || 720;
    for (var pi = _dmgPopups.length - 1; pi >= 0; pi--) {
      var pop = _dmgPopups[pi];
      var age = now - pop.time;
      if (age >= pop.ttl || dmgMode === 'off') {
        if (pop.el && pop.el.parentNode) pop.el.parentNode.removeChild(pop.el);
        _dmgPopups.splice(pi, 1);
        continue;
      }
      var t = age / pop.ttl;
      pop.el.style.opacity = String(Math.max(0, 1 - t * t));

      if (dmgMode === 'stacked' || !camera || !pop.worldPos || typeof THREE === 'undefined') {
        var sx = wW * 0.5 + 32 + pop.jitterX * 0.35;
        var sy = wH * 0.5 - 12 - pop.stackIndex * 22 - t * 24;
        pop.el.style.left = sx.toFixed(1) + 'px';
        pop.el.style.top = sy.toFixed(1) + 'px';
        pop.el.style.display = 'block';
      } else {
        var vec = new THREE.Vector3(pop.worldPos.x, pop.worldPos.y + t * 0.85, pop.worldPos.z);
        vec.project(camera);
        if (vec.z > 1) {
          pop.el.style.display = 'none';
        } else {
          var px = (vec.x * 0.5 + 0.5) * wW + pop.jitterX * 0.4;
          var py = (-vec.y * 0.5 + 0.5) * wH - t * 26;
          pop.el.style.left = px.toFixed(1) + 'px';
          pop.el.style.top = py.toFixed(1) + 'px';
          pop.el.style.display = 'block';
        }
      }
    }

    // 7. Screen Status Overlays (Blind / Freeze / Burn / Damage / Hazard)
    var blindVal = feedback ? (feedback.blindIntensity || 0) : (st.blindTimer > 0 ? (st.blindIntensity || 0.8) : 0);
    if (_els['blind-overlay']) {
      setVisible(_els['blind-overlay'], blindVal > 0.02);
      _els['blind-overlay'].style.opacity = Math.min(1, blindVal).toFixed(2);
    }
    setVisible(_els['freeze-overlay'], Boolean((st.frozenTimer || 0) > 0 && localPlayer.alive));
    setVisible(_els['burn-overlay'], Boolean((st.burnTimer || 0) > 0 && localPlayer.alive));

    if (_damageFlash > 0) {
      _damageFlash = Math.max(0, _damageFlash - dt * 2.2);
      setVisible(_els['damage-vignette'], true);
      _els['damage-vignette'].style.opacity = _damageFlash.toFixed(2);
    } else {
      setVisible(_els['damage-vignette'], false);
    }

    var outsideHazard = Boolean(
      otActive &&
      localPlayer.alive &&
      Math.hypot(localPlayer.pos.x, localPlayer.pos.z) > (matchState.hazardRadius || 999)
    );
    setVisible(_els['hazard-vignette'], outsideHazard);

    // 8. Prompts & Spectate Banner
    if (_els['hud-spectate-banner']) {
      var showSpec = !localPlayer.alive && matchState.phase === 'COMBAT';
      setVisible(_els['hud-spectate-banner'], showSpec);
      if (showSpec && _els['hud-spectate-target']) {
        _els['hud-spectate-target'].textContent = 'Spectating arena — next round soon';
      }
    }

    if (_els['hud-prompt']) {
      if (matchState.phase === 'COMBAT' && localPlayer.alive && !pointerLocked) {
        setVisible(_els['hud-prompt'], true);
        _els['hud-prompt'].textContent = 'Click viewport to lock aim • ESC for menu';
      } else if (ammo && !ammo.reloading && ammo.mag === 0 && ammo.reserve > 0 && activeDef && !activeDef.infiniteAmmo && !activeDef.noReload) {
        setVisible(_els['hud-prompt'], true);
        _els['hud-prompt'].textContent = 'PRESS [' + formatKeyLabel(binds.reload || 'KeyR') + '] TO RELOAD';
      } else {
        setVisible(_els['hud-prompt'], false);
      }
    }

    renderKillfeed();
  }

  // ==================== SCOREBOARD ====================
  function updateScoreboard(visible, matchState, players, localPlayerId, networkPingMs) {
    setVisible(_els['scoreboard-modal'], visible);
    if (!visible || !matchState || !players) return;

    if (_els['sb-score-blue']) _els['sb-score-blue'].textContent = String((matchState.scores && matchState.scores.blue) || 0);
    if (_els['sb-score-red']) _els['sb-score-red'].textContent = String((matchState.scores && matchState.scores.red) || 0);
    if (_els['sb-map-title']) _els['sb-map-title'].textContent = (matchState.mapId || 'arena').toUpperCase() + ' • FIRST TO ' + (matchState.roundsToWin || 5);
    if (_els['sb-round-info']) _els['sb-round-info'].textContent = 'ROUND ' + (matchState.roundNumber || 1);

    var blue = [];
    var red = [];
    for (var i = 0; i < players.length; i++) {
      if (players[i].team === 'red') red.push(players[i]);
      else blue.push(players[i]);
    }
    var sortFn = function (a, b) {
      return (b.kills - a.kills) || (b.damageDealt - a.damageDealt);
    };
    blue.sort(sortFn);
    red.sort(sortFn);

    function renderRows(el, list) {
      if (!el) return;
      var html = '';
      for (var j = 0; j < list.length; j++) {
        var p = list[j];
        var isYou = p.id === localPlayerId;
        var pingVal = p.isBot ? 'BOT' : ((isYou && matchState.mode === 'client') ? (Math.round(networkPingMs || 0) + 'ms') : (p.pingMs ? (p.pingMs + 'ms') : '0ms'));
        html += '<div class="sb-row' + (isYou ? ' is-you' : '') + (p.alive ? '' : ' is-dead') + '">' +
          '<span>' + escapeHtml(p.name) + (isYou ? ' (YOU)' : '') + '</span>' +
          '<span class="sb-alive-dot ' + (p.alive ? 'alive' : 'dead') + '">' + (p.alive ? 'ALIVE' : 'DEAD') + '</span>' +
          '<span>' + (p.kills || 0) + '</span>' +
          '<span>' + (p.deaths || 0) + '</span>' +
          '<span>' + (p.assists || 0) + '</span>' +
          '<span>' + Math.round(p.damageDealt || 0) + '</span>' +
          '<span>' + pingVal + '</span>' +
          '</div>';
      }
      el.innerHTML = html;
    }

    renderRows(_els['sb-rows-blue'], blue);
    renderRows(_els['sb-rows-red'], red);
  }

  // ==================== SETTINGS MODAL ====================
  function populateSettingsUI() {
    var s = getSettings();

    // Controls Keybinds
    if (_els['keybinds-grid']) {
      var html = '';
      for (var i = 0; i < BIND_LABELS.length; i++) {
        var b = BIND_LABELS[i];
        var code = (s.binds && s.binds[b.key]) || '';
        html += '<div class="keybind-row"><span>' + escapeHtml(b.label) + '</span>' +
          '<button class="btn-rebind" data-bind-key="' + b.key + '" type="button">' + escapeHtml(formatKeyLabel(code)) + '</button></div>';
      }
      _els['keybinds-grid'].innerHTML = html;
    }

    // Mouse
    if (_els['set-sens']) _els['set-sens'].value = String(s.sensitivity || 1.0);
    if (_els['val-sens']) _els['val-sens'].textContent = Number(s.sensitivity || 1.0).toFixed(2);
    if (_els['set-ads-mult']) _els['set-ads-mult'].value = String(s.adsMultiplier || 0.65);
    if (_els['val-ads-mult']) _els['val-ads-mult'].textContent = Number(s.adsMultiplier || 0.65).toFixed(2);
    if (_els['set-invert-y']) _els['set-invert-y'].checked = Boolean(s.invertY);
    if (_els['set-sprint-mode']) _els['set-sprint-mode'].value = s.sprintMode || 'hold';
    if (_els['set-crouch-mode']) _els['set-crouch-mode'].value = s.crouchMode || 'hold';
    if (_els['set-auto-sprint']) _els['set-auto-sprint'].checked = Boolean(s.autoSprint);

    // Video / HUD
    if (_els['set-fov']) _els['set-fov'].value = String(s.fov || 95);
    if (_els['val-fov']) _els['val-fov'].textContent = String(s.fov || 95);
    if (_els['set-viewmodel-pos']) _els['set-viewmodel-pos'].value = s.viewmodelPos || 'right';
    if (_els['set-shadow-quality']) _els['set-shadow-quality'].value = s.shadowQuality || 'high';
    if (_els['set-show-stats']) _els['set-show-stats'].checked = s.showStats !== false;
    if (_els['set-volume']) _els['set-volume'].value = String(s.masterVolume !== undefined ? s.masterVolume : 0.7);
    if (_els['val-volume']) _els['val-volume'].textContent = Math.round((s.masterVolume !== undefined ? s.masterVolume : 0.7) * 100) + '%';

    // Crosshair
    var ch = s.crosshair || {};
    if (_els['set-ch-style']) _els['set-ch-style'].value = ch.style || 'cross';
    if (_els['set-ch-color']) _els['set-ch-color'].value = ch.color || '#00ff88';
    if (_els['set-ch-size']) _els['set-ch-size'].value = String(ch.size || 8);
    if (_els['val-ch-size']) _els['val-ch-size'].textContent = String(ch.size || 8);
    if (_els['set-ch-thick']) _els['set-ch-thick'].value = String(ch.thickness || 2);
    if (_els['val-ch-thick']) _els['val-ch-thick'].textContent = String(ch.thickness || 2);
    if (_els['set-ch-gap']) _els['set-ch-gap'].value = String(ch.gap !== undefined ? ch.gap : 4);
    if (_els['val-ch-gap']) _els['val-ch-gap'].textContent = String(ch.gap !== undefined ? ch.gap : 4);
    if (_els['set-ch-dot']) _els['set-ch-dot'].checked = ch.centerDot !== false;
    if (_els['set-ch-dynamic']) _els['set-ch-dynamic'].checked = ch.dynamicSpread !== false;
    applyCrosshairStyle(_els['ch-preview'], ch, 0);

    // Gameplay
    if (_els['set-player-name']) _els['set-player-name'].value = s.playerName || 'Player';
    if (_els['set-dmg-numbers']) _els['set-dmg-numbers'].value = s.damageNumbers || 'floating';
    if (_els['set-hitmarkers']) _els['set-hitmarkers'].checked = s.hitmarkers !== false;
  }

  function persistAndApplySettings() {
    var s = getSettings();
    if (Rivals.Settings && Rivals.Settings.saveSettings) {
      Rivals.Settings.saveSettings(s);
    }
    if (_els['lobby-player-name'] && s.playerName) {
      _els['lobby-player-name'].value = s.playerName;
    }
    applyCrosshairStyle(_els['ch-preview'], s.crosshair || {}, 0);
    applyCrosshairStyle(_els['crosshair'], s.crosshair || {}, 0);
    if (_callbacks.onSettingsChanged) {
      _callbacks.onSettingsChanged(s);
    }
  }

  function openSettings(returnScreen) {
    _settingsReturnScreen = returnScreen || null;
    populateSettingsUI();
    setVisible(_els['settings-modal'], true);
  }

  function closeSettings() {
    _listeningBindKey = null;
    setVisible(_els['settings-modal'], false);
    if (_settingsReturnScreen === 'pause') {
      setVisible(_els['pause-modal'], true);
    }
    _settingsReturnScreen = null;
  }

  // ==================== ROUND END & MATCH END ====================
  function showRoundEnd(matchState, players) {
    if (!matchState) return;
    setVisible(_els['round-end-banner'], true);
    var winner = matchState.roundWinner || 'draw';
    if (_els['round-end-card']) {
      _els['round-end-card'].classList.remove('blue', 'red');
      if (winner === 'blue' || winner === 'red') _els['round-end-card'].classList.add(winner);
    }
    if (_els['re-kicker']) _els['re-kicker'].textContent = 'ROUND ' + (matchState.roundNumber || 1) + ' COMPLETE';
    if (_els['re-winner-title']) {
      _els['re-winner-title'].textContent = winner === 'blue'
        ? 'BLUE TEAM WINS THE ROUND'
        : (winner === 'red' ? 'RED TEAM WINS THE ROUND' : 'ROUND DRAW');
    }
    if (_els['re-score-blue']) _els['re-score-blue'].textContent = String((matchState.scores && matchState.scores.blue) || 0);
    if (_els['re-score-red']) _els['re-score-red'].textContent = String((matchState.scores && matchState.scores.red) || 0);

    var mvp = null;
    if (players && players.length > 0) {
      for (var i = 0; i < players.length; i++) {
        if (players[i].id === matchState.mvpPlayerId) { mvp = players[i]; break; }
      }
      if (!mvp) {
        mvp = players.slice().sort(function (a, b) {
          return (b.kills - a.kills) || (b.damageDealt - a.damageDealt);
        })[0];
      }
    }
    if (_els['re-mvp-name']) _els['re-mvp-name'].textContent = mvp ? mvp.name : 'Player';
    if (_els['re-mvp-stats']) {
      _els['re-mvp-stats'].textContent = mvp ? ((mvp.kills || 0) + ' Kills • ' + Math.round(mvp.damageDealt || 0) + ' DMG') : '';
    }
    if (_els['re-countdown']) {
      _els['re-countdown'].textContent = 'NEXT ROUND IN ' + Math.max(0, Math.ceil(matchState.phaseTimer || 3)) + 's';
    }
  }

  function updateRoundEndCountdown(seconds) {
    if (_els['re-countdown']) {
      _els['re-countdown'].textContent = 'NEXT ROUND IN ' + Math.max(0, Math.ceil(seconds || 0)) + 's';
    }
  }

  function showMatchEnd(matchState, players, isAuthority) {
    if (!matchState) return;
    setVisible(_els['match-end-screen'], true);
    var winner = matchState.winnerTeam || ((matchState.scores && matchState.scores.blue >= matchState.scores.red) ? 'blue' : 'red');
    if (_els['me-winner-title']) {
      _els['me-winner-title'].textContent = winner === 'red' ? 'RED TEAM VICTORY' : 'BLUE TEAM VICTORY';
      _els['me-winner-title'].style.color = winner === 'red' ? 'var(--red-bright)' : 'var(--blue-bright)';
    }
    if (_els['me-score-blue']) _els['me-score-blue'].textContent = String((matchState.scores && matchState.scores.blue) || 0);
    if (_els['me-score-red']) _els['me-score-red'].textContent = String((matchState.scores && matchState.scores.red) || 0);

    var sorted = (players || []).slice().sort(function (a, b) {
      return (b.kills - a.kills) || (b.damageDealt - a.damageDealt);
    });
    var mvp = sorted[0] || null;
    if (_els['me-mvp-name']) _els['me-mvp-name'].textContent = mvp ? mvp.name : 'Player';
    if (_els['me-mvp-stats']) {
      _els['me-mvp-stats'].textContent = mvp
        ? ((mvp.kills || 0) + ' K / ' + (mvp.deaths || 0) + ' D • ' + Math.round(mvp.damageDealt || 0) + ' DMG')
        : '';
    }

    if (_els['me-scoreboard-summary']) {
      var html = '<div class="sb-col-headers"><span>PLAYER</span><span>TEAM</span><span>K</span><span>D</span><span>A</span><span>DMG</span><span>MVP</span></div>';
      for (var i = 0; i < sorted.length; i++) {
        var p = sorted[i];
        html += '<div class="sb-row">' +
          '<span>' + escapeHtml(p.name) + '</span>' +
          '<span style="color:' + (p.team === 'red' ? 'var(--red-bright)' : 'var(--blue-bright)') + ';">' + p.team.toUpperCase() + '</span>' +
          '<span>' + (p.kills || 0) + '</span>' +
          '<span>' + (p.deaths || 0) + '</span>' +
          '<span>' + (p.assists || 0) + '</span>' +
          '<span>' + Math.round(p.damageDealt || 0) + '</span>' +
          '<span>' + (i === 0 ? '★' : '-') + '</span>' +
          '</div>';
      }
      _els['me-scoreboard-summary'].innerHTML = html;
    }

    if (_els['btn-match-rematch']) {
      _els['btn-match-rematch'].style.display = isAuthority ? 'inline-flex' : 'none';
    }
  }

  // ==================== SCREEN PHASE SWITCHER ====================
  function setScreenPhase(phase, matchState, localPlayer, isAuthority) {
    setVisible(_els['lobby-screen'], phase === 'LOBBY');
    setVisible(_els['ban-phase-modal'], phase === 'BAN');
    setVisible(_els['loadout-overlay'], phase === 'LOADOUT');
    setVisible(_els['hud'], phase === 'COMBAT' || phase === 'ROUND_END');
    setVisible(_els['round-end-banner'], phase === 'ROUND_END');
    setVisible(_els['match-end-screen'], phase === 'MATCH_END');
    if (phase !== 'COMBAT') {
      setVisible(_els['scoreboard-modal'], false);
      setVisible(_els['pause-modal'], false);
      setVisible(_els['sniper-scope-overlay'], false);
    }
    if (phase === 'BAN') {
      renderBanPhase(matchState, localPlayer ? localPlayer.team : 'blue');
    } else if (phase === 'LOADOUT') {
      renderLoadoutOverlay(matchState, localPlayer);
    } else if (phase === 'ROUND_END') {
      showRoundEnd(matchState, matchState ? matchState.players : []);
    } else if (phase === 'MATCH_END') {
      showMatchEnd(matchState, matchState ? matchState.players : [], isAuthority);
    }
  }

  function setPauseVisible(visible, matchState) {
    setVisible(_els['pause-modal'], visible);
    if (visible && matchState && _els['pause-match-info']) {
      _els['pause-match-info'].textContent = (matchState.mapId || 'arena').toUpperCase() + ' • ROUND ' + (matchState.roundNumber || 1);
    }
  }

  function isModalOpen() {
    var settingsOpen = _els['settings-modal'] && !_els['settings-modal'].classList.contains('hidden');
    var pauseOpen = _els['pause-modal'] && !_els['pause-modal'].classList.contains('hidden');
    return Boolean(settingsOpen || pauseOpen);
  }

  function isCapturingKeybind() {
    return _listeningBindKey !== null;
  }

  // ==================== EVENT WIRING ====================
  function bindEvents() {
    // Lobby mode tabs
    var modeTabs = document.querySelectorAll('.mode-tab');
    for (var i = 0; i < modeTabs.length; i++) {
      modeTabs[i].addEventListener('click', function () {
        var mode = this.getAttribute('data-mode');
        setLobbyMode(mode);
        if (_callbacks.onModeChange) _callbacks.onModeChange(mode);
      });
    }

    if (_els['lobby-player-name']) {
      var s = getSettings();
      _els['lobby-player-name'].value = s.playerName || 'Player';
      _els['lobby-player-name'].addEventListener('input', function () {
        var name = this.value.trim() || 'Player';
        var cur = getSettings();
        cur.playerName = name.slice(0, 20);
        if (Rivals.Settings && Rivals.Settings.saveSettings) Rivals.Settings.saveSettings(cur);
        if (_callbacks.onPlayerNameChange) _callbacks.onPlayerNameChange(cur.playerName);
      });
    }

    if (_els['btn-lobby-settings']) {
      _els['btn-lobby-settings'].addEventListener('click', function () {
        openSettings('lobby');
      });
    }

    if (_els['btn-create-host']) {
      _els['btn-create-host'].addEventListener('click', function () {
        if (_callbacks.onHostCreate) _callbacks.onHostCreate();
      });
    }

    if (_els['btn-copy-code']) {
      _els['btn-copy-code'].addEventListener('click', function () {
        var code = _els['host-room-code'] ? _els['host-room-code'].textContent.trim() : '';
        if (!code || code === 'NOT HOSTING') return;
        var btn = this;
        function showCopied() {
          btn.textContent = 'COPIED!';
          setTimeout(function () { btn.textContent = 'COPY CODE'; }, 1400);
        }
        function fallbackCopy() {
          var ta = document.createElement('textarea');
          ta.value = code;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); } catch (e) {}
          document.body.removeChild(ta);
          showCopied();
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(showCopied).catch(fallbackCopy);
        } else {
          fallbackCopy();
        }
      });
    }

    if (_els['btn-join-connect']) {
      _els['btn-join-connect'].addEventListener('click', function () {
        var code = _els['join-code-input'] ? _els['join-code-input'].value.trim() : '';
        if (_callbacks.onJoinConnect) _callbacks.onJoinConnect(code);
      });
    }
    if (_els['join-code-input']) {
      _els['join-code-input'].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && _callbacks.onJoinConnect) {
          _callbacks.onJoinConnect(this.value.trim());
        }
      });
    }
    if (_els['btn-join-disconnect']) {
      _els['btn-join-disconnect'].addEventListener('click', function () {
        if (_callbacks.onJoinDisconnect) _callbacks.onJoinDisconnect();
      });
    }

    // Lobby config changes
    function emitCfgChange() {
      var patch = {
        format: _els['cfg-format'] ? _els['cfg-format'].value : '2v2',
        mapId: _els['cfg-map'] ? _els['cfg-map'].value : 'arena',
        botDifficulty: _els['cfg-bot-diff'] ? _els['cfg-bot-diff'].value : 'medium',
        banPhaseEnabled: _els['cfg-ban-phase'] ? _els['cfg-ban-phase'].checked : false,
        fillWithBots: _els['cfg-fill-bots'] ? _els['cfg-fill-bots'].checked : true
      };
      updateMapDescription(patch.mapId);
      if (_callbacks.onLobbyConfigChange) _callbacks.onLobbyConfigChange(patch);
    }

    var cfgEls = ['cfg-format', 'cfg-map', 'cfg-bot-diff', 'cfg-ban-phase', 'cfg-fill-bots'];
    for (var c = 0; c < cfgEls.length; c++) {
      if (_els[cfgEls[c]]) {
        _els[cfgEls[c]].addEventListener('change', emitCfgChange);
      }
    }

    // Roster team swap delegation
    function handleRosterClick(e) {
      var btn = e.target.closest('[data-swap-id]');
      if (!btn) return;
      var pid = btn.getAttribute('data-swap-id');
      var nextTeam = btn.getAttribute('data-next-team');
      if (_callbacks.onTeamSwap) _callbacks.onTeamSwap(pid, nextTeam);
    }
    if (_els['roster-blue-list']) _els['roster-blue-list'].addEventListener('click', handleRosterClick);
    if (_els['roster-red-list']) _els['roster-red-list'].addEventListener('click', handleRosterClick);

    if (_els['btn-start-match']) {
      _els['btn-start-match'].addEventListener('click', function () {
        if (_callbacks.onStartMatch) _callbacks.onStartMatch();
      });
    }

    // Ban phase interactions
    if (_els['ban-slot-filters']) {
      _els['ban-slot-filters'].addEventListener('click', function (e) {
        var btn = e.target.closest('[data-slot]');
        if (!btn) return;
        _banFilterSlot = btn.getAttribute('data-slot');
        var all = _els['ban-slot-filters'].querySelectorAll('.filter-btn');
        for (var k = 0; k < all.length; k++) all[k].classList.remove('active');
        btn.classList.add('active');
        if (_callbacks.onBanFilterChange) _callbacks.onBanFilterChange();
      });
    }
    if (_els['ban-weapon-grid']) {
      _els['ban-weapon-grid'].addEventListener('click', function (e) {
        var card = e.target.closest('[data-ban-id]');
        if (!card || card.disabled) return;
        if (_callbacks.onBanPick) _callbacks.onBanPick(card.getAttribute('data-ban-id'));
      });
    }
    if (_els['btn-skip-ban']) {
      _els['btn-skip-ban'].addEventListener('click', function () {
        if (_callbacks.onSkipBan) _callbacks.onSkipBan();
      });
    }

    // Loadout interactions (all 4 columns)
    var loadoutSlots = ['primary', 'secondary', 'melee', 'utility'];
    for (var l = 0; l < loadoutSlots.length; l++) {
      var colEl = _els['loadout-list-' + loadoutSlots[l]];
      if (!colEl) continue;
      colEl.addEventListener('click', function (e) {
        var card = e.target.closest('[data-weapon-id]');
        if (!card || card.disabled) return;
        var slot = card.getAttribute('data-slot');
        var wId = card.getAttribute('data-weapon-id');
        updateInspector(wId);
        if (_callbacks.onLoadoutSelect) _callbacks.onLoadoutSelect(slot, wId);
      });
      colEl.addEventListener('mouseover', function (e) {
        var card = e.target.closest('[data-weapon-id]');
        if (!card) return;
        updateInspector(card.getAttribute('data-weapon-id'));
      });
    }

    if (_els['btn-loadout-ready']) {
      _els['btn-loadout-ready'].addEventListener('click', function () {
        if (_callbacks.onLoadoutReady) _callbacks.onLoadoutReady();
      });
    }

    // Pause Modal
    if (_els['btn-pause-resume']) {
      _els['btn-pause-resume'].addEventListener('click', function () {
        if (_callbacks.onResume) _callbacks.onResume();
      });
    }
    if (_els['btn-pause-settings']) {
      _els['btn-pause-settings'].addEventListener('click', function () {
        setVisible(_els['pause-modal'], false);
        openSettings('pause');
      });
    }
    if (_els['btn-pause-leave']) {
      _els['btn-pause-leave'].addEventListener('click', function () {
        if (_callbacks.onLeaveMatch) _callbacks.onLeaveMatch();
      });
    }

    // Match End
    if (_els['btn-match-rematch']) {
      _els['btn-match-rematch'].addEventListener('click', function () {
        if (_callbacks.onRematch) _callbacks.onRematch();
      });
    }
    if (_els['btn-match-lobby']) {
      _els['btn-match-lobby'].addEventListener('click', function () {
        if (_callbacks.onReturnLobby) _callbacks.onReturnLobby();
      });
    }

    // Settings Modal Tabs
    var sTabs = document.querySelectorAll('.settings-tab');
    for (var st = 0; st < sTabs.length; st++) {
      sTabs[st].addEventListener('click', function () {
        var tab = this.getAttribute('data-tab');
        for (var j = 0; j < sTabs.length; j++) sTabs[j].classList.remove('active');
        this.classList.add('active');
        var panes = document.querySelectorAll('.settings-tab-pane');
        for (var p = 0; p < panes.length; p++) {
          setVisible(panes[p], panes[p].id === 'settings-tab-' + tab);
        }
      });
    }

    if (_els['btn-settings-close']) _els['btn-settings-close'].addEventListener('click', closeSettings);
    if (_els['btn-settings-save']) {
      _els['btn-settings-save'].addEventListener('click', function () {
        persistAndApplySettings();
        closeSettings();
      });
    }
    if (_els['btn-settings-reset']) {
      _els['btn-settings-reset'].addEventListener('click', function () {
        if (Rivals.Settings && Rivals.Settings.resetSettings) Rivals.Settings.resetSettings();
        populateSettingsUI();
        persistAndApplySettings();
      });
    }

    // Keybind Rebinding (Keyboard + Mouse Buttons + Mouse Wheel)
    if (_els['keybinds-grid']) {
      _els['keybinds-grid'].addEventListener('click', function (e) {
        var btn = e.target.closest('.btn-rebind');
        if (!btn) return;
        var prevActive = _els['keybinds-grid'].querySelector('.btn-rebind.listening');
        if (prevActive) {
          prevActive.classList.remove('listening');
          var pk = prevActive.getAttribute('data-bind-key');
          prevActive.textContent = formatKeyLabel(getSettings().binds[pk]);
        }
        _listeningBindKey = btn.getAttribute('data-bind-key');
        btn.classList.add('listening');
        btn.textContent = 'PRESS KEY / WHEEL...';
      });
    }

    function finishRebind(newCode) {
      if (!_listeningBindKey) return;
      var s = getSettings();
      if (newCode && newCode !== 'Escape') {
        s.binds[_listeningBindKey] = newCode;
        persistAndApplySettings();
      }
      var btn = _els['keybinds-grid'] && _els['keybinds-grid'].querySelector('[data-bind-key="' + _listeningBindKey + '"]');
      if (btn) {
        btn.classList.remove('listening');
        btn.textContent = formatKeyLabel(s.binds[_listeningBindKey]);
      }
      _listeningBindKey = null;
    }

    global.addEventListener('keydown', function (e) {
      if (!_listeningBindKey) return;
      e.preventDefault();
      e.stopPropagation();
      finishRebind(e.code);
    }, true);

    global.addEventListener('mousedown', function (e) {
      if (!_listeningBindKey) return;
      if (e.target && e.target.classList && e.target.classList.contains('btn-rebind')) return;
      e.preventDefault();
      e.stopPropagation();
      finishRebind('Mouse' + e.button);
    }, true);

    global.addEventListener('wheel', function (e) {
      if (!_listeningBindKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY > 0) finishRebind('MouseWheelDown');
      else if (e.deltaY < 0) finishRebind('MouseWheelUp');
    }, { capture: true, passive: false });

    // Live Settings Controls
    function wireSetting(elId, eventName, handler) {
      if (!_els[elId]) return;
      _els[elId].addEventListener(eventName, function () {
        handler(this, getSettings());
        persistAndApplySettings();
      });
    }

    wireSetting('set-sens', 'input', function (el, s) {
      s.sensitivity = parseFloat(el.value);
      if (_els['val-sens']) _els['val-sens'].textContent = s.sensitivity.toFixed(2);
    });
    wireSetting('set-ads-mult', 'input', function (el, s) {
      s.adsMultiplier = parseFloat(el.value);
      if (_els['val-ads-mult']) _els['val-ads-mult'].textContent = s.adsMultiplier.toFixed(2);
    });
    wireSetting('set-invert-y', 'change', function (el, s) { s.invertY = el.checked; });
    wireSetting('set-sprint-mode', 'change', function (el, s) { s.sprintMode = el.value; });
    wireSetting('set-crouch-mode', 'change', function (el, s) { s.crouchMode = el.value; });
    wireSetting('set-auto-sprint', 'change', function (el, s) { s.autoSprint = el.checked; });

    wireSetting('set-fov', 'input', function (el, s) {
      s.fov = parseInt(el.value, 10);
      if (_els['val-fov']) _els['val-fov'].textContent = String(s.fov);
    });
    wireSetting('set-viewmodel-pos', 'change', function (el, s) { s.viewmodelPos = el.value; });
    wireSetting('set-shadow-quality', 'change', function (el, s) { s.shadowQuality = el.value; });
    wireSetting('set-show-stats', 'change', function (el, s) { s.showStats = el.checked; });
    wireSetting('set-volume', 'input', function (el, s) {
      s.masterVolume = parseFloat(el.value);
      if (_els['val-volume']) _els['val-volume'].textContent = Math.round(s.masterVolume * 100) + '%';
    });

    wireSetting('set-ch-style', 'change', function (el, s) { s.crosshair.style = el.value; });
    wireSetting('set-ch-color', 'input', function (el, s) { s.crosshair.color = el.value; });
    wireSetting('set-ch-size', 'input', function (el, s) {
      s.crosshair.size = parseInt(el.value, 10);
      if (_els['val-ch-size']) _els['val-ch-size'].textContent = String(s.crosshair.size);
    });
    wireSetting('set-ch-thick', 'input', function (el, s) {
      s.crosshair.thickness = parseInt(el.value, 10);
      if (_els['val-ch-thick']) _els['val-ch-thick'].textContent = String(s.crosshair.thickness);
    });
    wireSetting('set-ch-gap', 'input', function (el, s) {
      s.crosshair.gap = parseInt(el.value, 10);
      if (_els['val-ch-gap']) _els['val-ch-gap'].textContent = String(s.crosshair.gap);
    });
    wireSetting('set-ch-dot', 'change', function (el, s) { s.crosshair.centerDot = el.checked; });
    wireSetting('set-ch-dynamic', 'change', function (el, s) { s.crosshair.dynamicSpread = el.checked; });

    wireSetting('set-player-name', 'input', function (el, s) {
      s.playerName = el.value.trim().slice(0, 20) || 'Player';
    });
    wireSetting('set-dmg-numbers', 'change', function (el, s) { s.damageNumbers = el.value; });
    wireSetting('set-hitmarkers', 'change', function (el, s) { s.hitmarkers = el.checked; });
  }

  var UI = {
    init: function (callbacks) {
      _callbacks = callbacks || {};
      if (_initialized) return;
      _initialized = true;
      cacheElements();
      bindEvents();
      updateMapDescription('arena');
      populateSettingsUI();
      applyCrosshairStyle(_els['crosshair'], getSettings().crosshair || {}, 0);
    },
    setLobbyMode: setLobbyMode,
    updateNetworkStatus: updateNetworkStatus,
    setHostRoomCode: setHostRoomCode,
    renderLobbyState: renderLobbyState,
    renderBanPhase: renderBanPhase,
    updateBanTimer: updateBanTimer,
    renderLoadoutOverlay: renderLoadoutOverlay,
    updateLoadoutTimer: updateLoadoutTimer,
    setScreenPhase: setScreenPhase,
    updateHUD: updateHUD,
    pushKillfeed: pushKillfeed,
    clearKillfeed: clearKillfeed,
    triggerHitmarker: triggerHitmarker,
    pushDamageIndicator: pushDamageIndicator,
    pushDamageNumber: pushDamageNumber,
    clearCombatOverlays: clearCombatOverlays,
    updateScoreboard: updateScoreboard,
    setPauseVisible: setPauseVisible,
    openSettings: openSettings,
    closeSettings: closeSettings,
    isModalOpen: isModalOpen,
    isCapturingKeybind: isCapturingKeybind,
    showRoundEnd: showRoundEnd,
    updateRoundEndCountdown: updateRoundEndCountdown,
    showMatchEnd: showMatchEnd
  };

  Rivals.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
