(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var _rigs = Object.create(null);
  var _lastScene = null;

  var TEAM_COLORS = {
    blue: {
      primary: 0x2563eb,
      secondary: 0x1e3a8a,
      accent: 0x38bdf8,
      visor: 0x7dd3fc,
      badgeBg: 'rgba(15, 35, 85, 0.85)',
      badgeBorder: '#38bdf8',
      text: '#e0f2fe'
    },
    red: {
      primary: 0xdc2626,
      secondary: 0x7f1d1d,
      accent: 0xf97316,
      visor: 0xfdba74,
      badgeBg: 'rgba(75, 15, 20, 0.85)',
      badgeBorder: '#fb7185',
      text: '#ffe4e6'
    }
  };

  function getConfig() {
    return Rivals.Config || {
      PLAYER_RADIUS: 0.45,
      STAND_HEIGHT: 1.8,
      CROUCH_HEIGHT: 1.05,
      EYE_STAND: 1.62,
      EYE_CROUCH: 0.92,
      HEAD_RADIUS: 0.25
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function createNameplateTexture(name, team, hpRatio) {
    if (typeof document === 'undefined') return null;
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    var palette = TEAM_COLORS[team === 'red' ? 'red' : 'blue'];
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Rounded pill background
    var x = 12;
    var y = 8;
    var w = 232;
    var h = 48;
    var r = 12;

    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = palette.badgeBg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = palette.badgeBorder;
    ctx.stroke();

    // Name label
    ctx.fillStyle = palette.text;
    ctx.font = 'bold 20px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var label = (name || 'Player').slice(0, 14);
    ctx.fillText(label, 128, 25);

    // Compact health bar inside plate
    var barX = 30;
    var barY = 41;
    var barW = 196;
    var barH = 6;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(barX, barY, barW, barH);

    var ratio = clamp(typeof hpRatio === 'number' ? hpRatio : 1, 0, 1);
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(barX, barY, Math.round(barW * ratio), barH);

    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return { texture: tex, canvas: canvas, ctx: ctx };
  }

  function redrawNameplate(rig, name, team, hpRatio) {
    if (!rig || !rig.nameplateData) return;
    var roundedHp = Math.round(clamp(hpRatio, 0, 1) * 40);
    if (
      rig.lastPlateName === name &&
      rig.lastPlateTeam === team &&
      rig.lastPlateHpBucket === roundedHp
    ) {
      return;
    }
    rig.lastPlateName = name;
    rig.lastPlateTeam = team;
    rig.lastPlateHpBucket = roundedHp;

    var ctx = rig.nameplateData.ctx;
    var canvas = rig.nameplateData.canvas;
    var palette = TEAM_COLORS[team === 'red' ? 'red' : 'blue'];
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var x = 12;
    var y = 8;
    var w = 232;
    var h = 48;
    var r = 12;

    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = palette.badgeBg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = palette.badgeBorder;
    ctx.stroke();

    ctx.fillStyle = palette.text;
    ctx.font = 'bold 20px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((name || 'Player').slice(0, 14), 128, 25);

    var barX = 30;
    var barY = 41;
    var barW = 196;
    var barH = 6;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(barX, barY, barW, barH);

    var ratio = clamp(hpRatio, 0, 1);
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(barX, barY, Math.round(barW * ratio), barH);

    rig.nameplateData.texture.needsUpdate = true;
  }

  function buildFallbackWeaponMesh(weaponId) {
    var group = new THREE.Group();
    var def = Rivals.WEAPONS && Rivals.WEAPONS[weaponId];
    var color = (def && def.color) || 0x334155;
    var slot = def ? def.slot : 'primary';

    var bodyMat = new THREE.MeshStandardMaterial({ color: color, roughness: 0.45, metalness: 0.4 });
    var darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.3 });

    if (slot === 'melee') {
      var blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.08), bodyMat);
      blade.position.set(0, 0.22, -0.1);
      blade.rotation.x = -0.3;
      group.add(blade);
      var hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 8), darkMat);
      hilt.position.set(0, 0, 0);
      group.add(hilt);
    } else if (slot === 'utility') {
      var item = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), bodyMat);
      item.position.set(0, 0.02, -0.05);
      group.add(item);
    } else if (slot === 'secondary') {
      var slide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.28), bodyMat);
      slide.position.set(0, 0.04, -0.1);
      group.add(slide);
      var grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.07), darkMat);
      grip.position.set(0, -0.04, 0.01);
      grip.rotation.x = 0.2;
      group.add(grip);
    } else {
      var rec = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.5), bodyMat);
      rec.position.set(0, 0.02, -0.15);
      group.add(rec);
      var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 8), darkMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.04, -0.5);
      group.add(barrel);
    }
    return group;
  }

  function createThirdPersonWeaponMesh(weaponId) {
    if (Rivals.Viewmodel && typeof Rivals.Viewmodel.buildWeaponMesh === 'function') {
      var mesh = Rivals.Viewmodel.buildWeaponMesh(weaponId, { thirdPerson: true });
      if (mesh) {
        mesh.scale.set(0.85, 0.85, 0.85);
        return mesh;
      }
    }
    return buildFallbackWeaponMesh(weaponId);
  }

  function segmentIntersectsSphere(p0, p1, center, radius) {
    var dx = p1.x - p0.x;
    var dy = p1.y - p0.y;
    var dz = p1.z - p0.z;
    var lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 1e-6) {
      var ex = p0.x - center.x;
      var ey = p0.y - center.y;
      var ez = p0.z - center.z;
      return ex * ex + ey * ey + ez * ez <= radius * radius;
    }
    var t = ((center.x - p0.x) * dx + (center.y - p0.y) * dy + (center.z - p0.z) * dz) / lenSq;
    t = clamp(t, 0, 1);
    var cx = p0.x + dx * t - center.x;
    var cy = p0.y + dy * t - center.y;
    var cz = p0.z + dz * t - center.z;
    return cx * cx + cy * cy + cz * cz <= radius * radius;
  }

  function isPlayerObscuredBySmoke(playerHeadPos, localCameraPos, smokeClouds) {
    if (!smokeClouds || smokeClouds.length === 0) return false;
    for (var i = 0; i < smokeClouds.length; i++) {
      var cloud = smokeClouds[i];
      if (!cloud || !cloud.pos) continue;
      var r = (cloud.radius || 4.5) * 0.92;
      // Inside smoke check
      var dx = playerHeadPos.x - cloud.pos.x;
      var dy = playerHeadPos.y - cloud.pos.y;
      var dz = playerHeadPos.z - cloud.pos.z;
      if (dx * dx + dy * dy + dz * dz <= (r + 0.35) * (r + 0.35)) {
        return true;
      }
      // Line-of-sight check
      if (localCameraPos && segmentIntersectsSphere(localCameraPos, playerHeadPos, cloud.pos, r)) {
        return true;
      }
    }
    return false;
  }

  function computePlayerBounds(player) {
    var cfg = getConfig();
    var crouching = Boolean(player.crouching || player.sliding);
    var height = crouching ? cfg.CROUCH_HEIGHT : cfg.STAND_HEIGHT;
    var headCenterY = player.pos.y + (crouching ? 0.88 : 1.56);
    var headRadius = cfg.HEAD_RADIUS || 0.25;
    var bodyHalfW = 0.42;
    var bodyMaxY = player.pos.y + height - 0.34;

    return {
      head: {
        center: { x: player.pos.x, y: headCenterY, z: player.pos.z },
        radius: headRadius,
        minX: player.pos.x - headRadius,
        minY: headCenterY - headRadius,
        minZ: player.pos.z - headRadius,
        maxX: player.pos.x + headRadius,
        maxY: headCenterY + headRadius,
        maxZ: player.pos.z + headRadius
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

  function createRig(player, scene) {
    if (!player || typeof THREE === 'undefined') return null;
    if (scene) _lastScene = scene;

    if (_rigs[player.id]) {
      removeRig(player, scene || _rigs[player.id].scene);
    }

    var team = player.team === 'red' ? 'red' : 'blue';
    var palette = TEAM_COLORS[team];

    var root = new THREE.Group();
    root.name = 'PlayerRig_' + player.id;

    // Materials (stored on rig so team changes can recolor without rebuilding)
    var primaryMat = new THREE.MeshStandardMaterial({
      color: palette.primary,
      roughness: 0.45,
      metalness: 0.18
    });
    var secondaryMat = new THREE.MeshStandardMaterial({
      color: palette.secondary,
      roughness: 0.55,
      metalness: 0.15
    });
    var accentMat = new THREE.MeshStandardMaterial({
      color: palette.accent,
      roughness: 0.35,
      metalness: 0.35
    });
    var skinMat = new THREE.MeshStandardMaterial({
      color: 0xf2c9a0,
      roughness: 0.65,
      metalness: 0.05
    });
    var visorMat = new THREE.MeshStandardMaterial({
      color: palette.visor,
      emissive: palette.accent,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.6
    });
    var bootMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.7,
      metalness: 0.2
    });

    // Articulated hierarchy (feet at y = 0, facing -Z)
    var bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Legs (pivoted at hip y = 0.72)
    var leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.15, 0.72, 0);
    bodyPivot.add(leftLegPivot);

    var leftThigh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.54, 0.22), secondaryMat);
    leftThigh.position.set(0, -0.27, 0);
    leftThigh.castShadow = true;
    leftThigh.receiveShadow = true;
    leftLegPivot.add(leftThigh);

    var leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.28), bootMat);
    leftBoot.position.set(0, -0.63, -0.02);
    leftBoot.castShadow = true;
    leftLegPivot.add(leftBoot);

    var rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.15, 0.72, 0);
    bodyPivot.add(rightLegPivot);

    var rightThigh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.54, 0.22), secondaryMat);
    rightThigh.position.set(0, -0.27, 0);
    rightThigh.castShadow = true;
    rightThigh.receiveShadow = true;
    rightLegPivot.add(rightThigh);

    var rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.28), bootMat);
    rightBoot.position.set(0, -0.63, -0.02);
    rightBoot.castShadow = true;
    rightLegPivot.add(rightBoot);

    // Torso pivot (at hip y = 0.72)
    var torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.72, 0);
    bodyPivot.add(torsoPivot);

    var torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.62, 0.32), primaryMat);
    torsoMesh.position.set(0, 0.31, 0);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoPivot.add(torsoMesh);

    // Tactical chest plate + shoulder pads + back pack (helps backstab arc readability!)
    var chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.06), accentMat);
    chestPlate.position.set(0, 0.35, -0.17);
    torsoPivot.add(chestPlate);

    var backPack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.14), secondaryMat);
    backPack.position.set(0, 0.33, 0.2);
    backPack.castShadow = true;
    torsoPivot.add(backPack);

    var leftShoulder = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.28), accentMat);
    leftShoulder.position.set(-0.35, 0.54, 0);
    torsoPivot.add(leftShoulder);

    var rightShoulder = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.28), accentMat);
    rightShoulder.position.set(0.35, 0.54, 0);
    torsoPivot.add(rightShoulder);

    // Head pivot (at neck y = 0.66 relative to torsoPivot -> world 1.38 + head center ~1.56)
    var headPivot = new THREE.Group();
    headPivot.position.set(0, 0.66, 0);
    torsoPivot.add(headPivot);

    var headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), skinMat);
    headMesh.position.set(0, 0.2, 0);
    headMesh.castShadow = true;
    headPivot.add(headMesh);

    var helmetMesh = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.44), primaryMat);
    helmetMesh.position.set(0, 0.32, 0);
    helmetMesh.castShadow = true;
    headPivot.add(helmetMesh);

    // Visor on -Z (front face)
    var visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.06), visorMat);
    visorMesh.position.set(0, 0.22, -0.2);
    headPivot.add(visorMesh);

    // Arms (pivoted at shoulders)
    var leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.36, 0.52, 0);
    torsoPivot.add(leftArmPivot);

    var leftArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.16), primaryMat);
    leftArmMesh.position.set(0, -0.22, 0);
    leftArmMesh.castShadow = true;
    leftArmPivot.add(leftArmMesh);

    var leftHand = new THREE.Group();
    leftHand.position.set(0, -0.48, -0.04);
    leftArmPivot.add(leftHand);

    var rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.36, 0.52, 0);
    torsoPivot.add(rightArmPivot);

    var rightArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.16), primaryMat);
    rightArmMesh.position.set(0, -0.22, 0);
    rightArmMesh.castShadow = true;
    rightArmPivot.add(rightArmMesh);

    var rightHand = new THREE.Group();
    rightHand.position.set(0, -0.48, -0.04);
    rightArmPivot.add(rightHand);

    // Visual status effect attachments
    // 1. Frozen Ice Block
    var iceGroup = new THREE.Group();
    var iceMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x0e7490,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.52,
      roughness: 0.1,
      metalness: 0.2
    });
    var iceCube = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.95, 1.02), iceMat);
    iceCube.position.set(0, 0.98, 0);
    iceGroup.add(iceCube);

    for (var ic = 0; ic < 4; ic++) {
      var shard = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.65, 5), iceMat);
      var ang = (ic / 4) * Math.PI * 2 + 0.4;
      shard.position.set(Math.cos(ang) * 0.48, 0.4 + (ic % 2) * 0.6, Math.sin(ang) * 0.48);
      shard.rotation.z = Math.cos(ang) * -0.4;
      shard.rotation.x = Math.sin(ang) * 0.4;
      iceGroup.add(shard);
    }
    iceGroup.visible = false;
    root.add(iceGroup);

    // 2. Burn Flame Particles
    var burnGroup = new THREE.Group();
    var flames = [];
    var flameMatA = new THREE.MeshBasicMaterial({ color: 0xff6b00, transparent: true, opacity: 0.88 });
    var flameMatB = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9 });
    for (var fi = 0; fi < 8; fi++) {
      var flameMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        fi % 2 === 0 ? flameMatA : flameMatB
      );
      flameMesh.userData.phase = fi * 0.85;
      flameMesh.userData.angle = (fi / 8) * Math.PI * 2;
      burnGroup.add(flameMesh);
      flames.push(flameMesh);
    }
    burnGroup.visible = false;
    root.add(burnGroup);

    // 3. Katana Deflect Arc
    var deflectGroup = new THREE.Group();
    deflectGroup.position.set(0, 1.15, -0.52);
    var arcMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    });
    var deflectArc = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 8, 24, Math.PI * 1.15), arcMat);
    deflectArc.rotation.z = -Math.PI * 0.55;
    deflectGroup.add(deflectArc);

    var deflectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.63, 24),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    deflectGroup.add(deflectRing);
    deflectGroup.visible = false;
    root.add(deflectGroup);

    // 4. Medkit Healing Aura
    var healGroup = new THREE.Group();
    var healRing = new THREE.Mesh(
      new THREE.RingGeometry(0.52, 0.65, 24),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    healRing.rotation.x = -Math.PI / 2;
    healRing.position.y = 0.08;
    healGroup.add(healRing);
    healGroup.visible = false;
    root.add(healGroup);

    // Floating Nameplate Sprite
    var nameplateData = createNameplateTexture(player.name, team, 1);
    var nameplateSprite = null;
    if (nameplateData) {
      var spriteMat = new THREE.SpriteMaterial({
        map: nameplateData.texture,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      nameplateSprite = new THREE.Sprite(spriteMat);
      nameplateSprite.position.set(0, 2.22, 0);
      nameplateSprite.scale.set(1.5, 0.38, 1);
      nameplateSprite.renderOrder = 10;
      root.add(nameplateSprite);
    }

    if (scene) {
      scene.add(root);
    }

    var rig = {
      id: player.id,
      scene: scene || null,
      root: root,
      bodyPivot: bodyPivot,
      torsoPivot: torsoPivot,
      headPivot: headPivot,
      leftLegPivot: leftLegPivot,
      rightLegPivot: rightLegPivot,
      leftArmPivot: leftArmPivot,
      rightArmPivot: rightArmPivot,
      leftHand: leftHand,
      rightHand: rightHand,
      materials: {
        primary: primaryMat,
        secondary: secondaryMat,
        accent: accentMat,
        visor: visorMat
      },
      iceGroup: iceGroup,
      burnGroup: burnGroup,
      flames: flames,
      deflectGroup: deflectGroup,
      deflectArc: deflectArc,
      healGroup: healGroup,
      nameplateData: nameplateData,
      nameplateSprite: nameplateSprite,
      lastTeam: team,
      lastPlateName: player.name,
      lastPlateTeam: team,
      lastPlateHpBucket: 40,
      currentWeaponId: null,
      heldWeaponMesh: null,
      offhandWeaponMesh: null,
      walkPhase: 0,
      effectTime: 0,
      crouchBlend: 0,
      slideBlend: 0,
      deathBlend: 0,
      bounds: computePlayerBounds(player)
    };

    _rigs[player.id] = rig;
    syncWeaponMesh(rig, player);
    return rig;
  }

  function syncTeamColors(rig, team) {
    var normalized = team === 'red' ? 'red' : 'blue';
    if (rig.lastTeam === normalized) return;
    rig.lastTeam = normalized;
    var palette = TEAM_COLORS[normalized];
    rig.materials.primary.color.setHex(palette.primary);
    rig.materials.secondary.color.setHex(palette.secondary);
    rig.materials.accent.color.setHex(palette.accent);
    rig.materials.visor.color.setHex(palette.visor);
    rig.materials.visor.emissive.setHex(palette.accent);
  }

  function syncWeaponMesh(rig, player) {
    var slot = player.activeSlot || 'primary';
    var weaponId = (player.loadout && player.loadout[slot]) || 'assault_rifle';
    if (rig.currentWeaponId === weaponId) return;
    rig.currentWeaponId = weaponId;

    if (rig.heldWeaponMesh && rig.heldWeaponMesh.parent) {
      rig.heldWeaponMesh.parent.remove(rig.heldWeaponMesh);
    }
    if (rig.offhandWeaponMesh && rig.offhandWeaponMesh.parent) {
      rig.offhandWeaponMesh.parent.remove(rig.offhandWeaponMesh);
    }
    rig.heldWeaponMesh = null;
    rig.offhandWeaponMesh = null;

    var mesh = createThirdPersonWeaponMesh(weaponId);
    if (mesh) {
      mesh.rotation.set(Math.PI / 2, 0, 0);
      mesh.position.set(0, -0.02, -0.04);
      rig.rightHand.add(mesh);
      rig.heldWeaponMesh = mesh;

      if (mesh.userData && mesh.userData.offhandMesh) {
        var off = mesh.userData.offhandMesh;
        off.scale.set(0.85, 0.85, 0.85);
        off.rotation.set(Math.PI / 2, 0, 0);
        off.position.set(0, -0.02, -0.04);
        rig.leftHand.add(off);
        rig.offhandWeaponMesh = off;
      }
    }
  }

  function updateRig(player, dt, localCameraPos, smokeClouds) {
    if (!player) return null;
    var rig = _rigs[player.id];
    if (!rig) {
      if (_lastScene) {
        rig = createRig(player, _lastScene);
      } else {
        return null;
      }
    }

    var safeDt = clamp(typeof dt === 'number' ? dt : 0.016, 0, 0.1);
    rig.effectTime += safeDt;

    syncTeamColors(rig, player.team);
    syncWeaponMesh(rig, player);

    // Position & Yaw
    var pos = player.pos || { x: 0, y: 0, z: 0 };
    rig.root.position.set(pos.x, pos.y, pos.z);
    rig.root.rotation.y = player.yaw || 0;

    // Update exact physics-compatible bounds
    rig.bounds = computePlayerBounds(player);
    player._bounds = rig.bounds;

    // Hide local rig in 1st-person (when camera is inside head), show if camera pulled back (e.g. killcam)
    var hideForLocalFP = false;
    if (player.isLocal && localCameraPos) {
      var eyeY = pos.y + (typeof player.cameraHeight === 'number' ? player.cameraHeight : 1.62);
      var cdx = localCameraPos.x - pos.x;
      var cdy = localCameraPos.y - eyeY;
      var cdz = localCameraPos.z - pos.z;
      if (cdx * cdx + cdy * cdy + cdz * cdz < 0.72) {
        hideForLocalFP = true;
      }
    }

    if (hideForLocalFP) {
      rig.root.visible = false;
      return rig;
    }
    rig.root.visible = true;

    // Death animation vs alive stance
    if (!player.alive) {
      rig.deathBlend = lerp(rig.deathBlend, 1, clamp(safeDt * 10, 0, 1));
      rig.bodyPivot.rotation.x = rig.deathBlend * (Math.PI * 0.48);
      rig.bodyPivot.position.y = lerp(0, 0.2, rig.deathBlend);
      rig.iceGroup.visible = false;
      rig.burnGroup.visible = false;
      rig.deflectGroup.visible = false;
      rig.healGroup.visible = false;
      if (rig.nameplateSprite) rig.nameplateSprite.visible = false;
      return rig;
    }
    rig.deathBlend = 0;

    // Crouch / slide blending
    var isSliding = Boolean(player.sliding);
    var isCrouching = Boolean(player.crouching || isSliding);
    var blendRate = clamp(safeDt * 16, 0, 1);
    rig.crouchBlend = lerp(rig.crouchBlend, isCrouching ? 1 : 0, blendRate);
    rig.slideBlend = lerp(rig.slideBlend, isSliding ? 1 : 0, blendRate);

    // Squash / lower pelvis when crouching or sliding so head sits around ~0.88m
    rig.bodyPivot.position.y = -0.34 * rig.crouchBlend - 0.12 * rig.slideBlend;
    rig.bodyPivot.scale.y = 1 - 0.24 * rig.crouchBlend;

    // Slide tilts torso back athletic-style along forward/back axis
    var pitch = clamp(player.pitch || 0, -1.35, 1.35);
    rig.torsoPivot.rotation.x = 0.28 * rig.slideBlend - 0.14 * (rig.crouchBlend * (1 - rig.slideBlend));
    rig.headPivot.rotation.x = pitch * 0.85;

    // Walking stride animation
    var vel = player.vel || { x: 0, y: 0, z: 0 };
    var horizSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
    if (player.onGround && horizSpeed > 0.35 && !isSliding) {
      rig.walkPhase += horizSpeed * safeDt * 1.9;
    } else if (!player.onGround) {
      rig.walkPhase = lerp(rig.walkPhase, 0, safeDt * 4);
    }

    var swing = (player.onGround && horizSpeed > 0.35 && !isSliding)
      ? Math.sin(rig.walkPhase) * clamp(horizSpeed / 9, 0.2, 1.1) * 0.65
      : 0;

    if (isSliding) {
      rig.leftLegPivot.rotation.x = -0.95;
      rig.rightLegPivot.rotation.x = -0.45;
    } else if (!player.onGround) {
      rig.leftLegPivot.rotation.x = -0.35;
      rig.rightLegPivot.rotation.x = 0.25;
    } else {
      rig.leftLegPivot.rotation.x = swing - 0.35 * rig.crouchBlend;
      rig.rightLegPivot.rotation.x = -swing - 0.35 * rig.crouchBlend;
    }

    // Arm aiming & attack swing animation
    var ws = player.weaponState || {};
    var attackTimer = ws.attackAnimTimer || 0;
    var attackSwing = attackTimer > 0 ? Math.sin(clamp(attackTimer * 14, 0, Math.PI)) * 0.95 : 0;

    var baseAimX = Math.PI * 0.44 + pitch * 0.72;
    rig.rightArmPivot.rotation.x = baseAimX - attackSwing;
    rig.rightArmPivot.rotation.z = -0.08;

    var def = Rivals.WEAPONS && Rivals.WEAPONS[rig.currentWeaponId];
    var isDual = Boolean(rig.offhandWeaponMesh) || rig.currentWeaponId === 'fists' || rig.currentWeaponId === 'daggers' || rig.currentWeaponId === 'energy_pistols';
    if (isDual) {
      rig.leftArmPivot.rotation.x = baseAimX - attackSwing * 0.65;
      rig.leftArmPivot.rotation.z = 0.08;
    } else if (def && def.slot === 'primary') {
      // Support arm angled slightly toward barrel
      rig.leftArmPivot.rotation.x = baseAimX * 0.88;
      rig.leftArmPivot.rotation.z = -0.38;
    } else {
      rig.leftArmPivot.rotation.x = -swing * 0.55 + 0.15;
      rig.leftArmPivot.rotation.z = 0.08;
    }

    // Minigun / chainsaw spinning in 3rd person if mesh exposes it
    if (rig.heldWeaponMesh && rig.heldWeaponMesh.userData) {
      if (rig.heldWeaponMesh.userData.spinGroup && (ws.spinning || ws.spinUp > 0.1)) {
        rig.heldWeaponMesh.userData.spinGroup.rotation.z += safeDt * (6 + (ws.spinUp || 0) * 28);
      }
    }

    // Status effects
    var status = player.status || {};
    var isFrozen = (status.frozenTimer || 0) > 0;
    rig.iceGroup.visible = isFrozen;
    if (isFrozen) {
      rig.iceGroup.scale.y = isCrouching ? 0.65 : 1.0;
      rig.iceGroup.rotation.y = Math.sin(rig.effectTime * 3) * 0.03;
    }

    var isBurning = (status.burnTimer || 0) > 0;
    rig.burnGroup.visible = isBurning;
    if (isBurning) {
      for (var i = 0; i < rig.flames.length; i++) {
        var f = rig.flames[i];
        var t = (rig.effectTime * 3.8 + f.userData.phase) % 1;
        var ang = f.userData.angle + rig.effectTime * 2.2;
        var rad = 0.34 + Math.sin(rig.effectTime * 7 + i) * 0.07;
        f.position.set(Math.cos(ang) * rad, 0.3 + t * 1.35, Math.sin(ang) * rad);
        var sc = (1 - t * 0.6) * (0.85 + Math.sin(rig.effectTime * 18 + i) * 0.25);
        f.scale.set(sc, sc * 1.4, sc);
      }
    }

    var deflectTimer = ws.deflectTimer || player.deflectTimer || 0;
    var isDeflecting = deflectTimer > 0;
    rig.deflectGroup.visible = isDeflecting;
    if (isDeflecting) {
      rig.deflectGroup.position.y = isCrouching ? 0.72 : 1.15;
      rig.deflectArc.rotation.z += safeDt * 18;
    }

    var isHealing = Boolean(player.utilityState && player.utilityState.channeling);
    rig.healGroup.visible = isHealing;
    if (isHealing) {
      var pulse = 0.95 + Math.sin(rig.effectTime * 8) * 0.1;
      rig.healGroup.scale.set(pulse, 1, pulse);
    }

    // Floating Nameplate & Smoke Occlusion
    if (rig.nameplateSprite) {
      var hpRatio = (player.hp || 0) / (player.maxHp || 150);
      redrawNameplate(rig, player.name, player.team, hpRatio);
      rig.nameplateSprite.position.y = isCrouching ? 1.52 : 2.22;

      var obscured = isPlayerObscuredBySmoke(rig.bounds.head.center, localCameraPos, smokeClouds);
      rig.nameplateSprite.visible = !obscured;
    }

    return rig;
  }

  function removeRig(playerOrId, scene) {
    var id = typeof playerOrId === 'string' ? playerOrId : (playerOrId && playerOrId.id);
    if (!id) return;
    var rig = _rigs[id];
    if (!rig) return;

    var targetScene = scene || rig.scene || (rig.root && rig.root.parent);
    if (targetScene && rig.root) {
      targetScene.remove(rig.root);
    }
    if (rig.nameplateData && rig.nameplateData.texture) {
      rig.nameplateData.texture.dispose();
    }
    delete _rigs[id];
  }

  function clear(scene) {
    var keys = Object.keys(_rigs);
    for (var i = 0; i < keys.length; i++) {
      removeRig(keys[i], scene);
    }
  }

  function getRig(playerId) {
    return _rigs[playerId] || null;
  }

  Rivals.Entities = {
    createRig: createRig,
    updateRig: updateRig,
    removeRig: removeRig,
    clear: clear,
    getRig: getRig,
    getPlayerBounds: computePlayerBounds,
    isPlayerObscuredBySmoke: isPlayerObscuredBySmoke
  };
})(typeof window !== 'undefined' ? window : globalThis);
