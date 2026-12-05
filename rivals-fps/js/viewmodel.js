(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var _vmScene = null;
  var _vmCamera = null;
  var _vmRoot = null;
  var _rightHolder = null;
  var _leftHolder = null;

  var _currentWeaponId = null;
  var _activeMesh = null;
  var _activeOffhand = null;

  var _state = {
    bobPhase: 0,
    recoilZ: 0,
    recoilPitch: 0,
    recoilRoll: 0,
    adsBlend: 0,
    slideBlend: 0,
    reloadBlend: 0,
    inspectTimer: 0,
    inspectDuration: 1.15,
    attackPhase: 0,
    altHandToggle: false,
    lastMag: null,
    lastAttackTimer: 0,
    equipDrop: 0,
    swayX: 0,
    swayY: 0,
    time: 0,
    lastWidth: 0,
    lastHeight: 0
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function makeMat(color, opts) {
    opts = opts || {};
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.45,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.3,
      emissive: opts.emissive !== undefined ? opts.emissive : 0x000000,
      emissiveIntensity: opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 0,
      transparent: Boolean(opts.transparent),
      opacity: opts.opacity !== undefined ? opts.opacity : 1
    });
  }

  function addBox(parent, w, h, d, x, y, z, mat, rx, ry, rz) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    parent.add(m);
    return m;
  }

  function addCyl(parent, rt, rb, h, seg, x, y, z, mat, rx, ry, rz) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    parent.add(m);
    return m;
  }

  // Builds distinct, recognizable procedural 3D meshes for ALL 38 weapons.
  // Forward direction is -Z, up is +Y.
  function buildWeaponMesh(weaponId, options) {
    if (typeof THREE === 'undefined') return null;
    options = options || {};

    var g = new THREE.Group();
    g.name = 'WeaponMesh_' + weaponId;

    var gunMetal = makeMat(0x27303f, { roughness: 0.35, metalness: 0.7 });
    var darkPolymer = makeMat(0x141821, { roughness: 0.72, metalness: 0.15 });
    var steel = makeMat(0x94a3b8, { roughness: 0.25, metalness: 0.85 });
    var chrome = makeMat(0xe2e8f0, { roughness: 0.15, metalness: 0.92 });
    var wood = makeMat(0x8b5a2b, { roughness: 0.75, metalness: 0.05 });
    var olive = makeMat(0x4d6b3c, { roughness: 0.65, metalness: 0.15 });
    var cyanGlow = makeMat(0x22d3ee, { emissive: 0x06b6d4, emissiveIntensity: 1.2, roughness: 0.2 });
    var redGlow = makeMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 1.0, roughness: 0.2 });
    var orangeGlow = makeMat(0xf97316, { emissive: 0xea580c, emissiveIntensity: 1.1, roughness: 0.2 });
    var magentaGlow = makeMat(0xe879f9, { emissive: 0xd946ef, emissiveIntensity: 1.2, roughness: 0.2 });
    var gold = makeMat(0xf59e0b, { roughness: 0.25, metalness: 0.8 });

    switch (weaponId) {
      // ================= PRIMARIES (12) =================
      case 'assault_rifle': {
        addBox(g, 0.075, 0.11, 0.42, 0, 0, -0.05, gunMetal);
        addBox(g, 0.068, 0.065, 0.22, 0, -0.02, 0.24, darkPolymer); // stock
        addBox(g, 0.055, 0.14, 0.065, 0, -0.1, 0.06, darkPolymer, 0.25); // grip
        addBox(g, 0.048, 0.2, 0.075, 0, -0.13, -0.1, darkPolymer, -0.22); // curved mag
        addBox(g, 0.058, 0.058, 0.24, 0, 0.01, -0.32, darkPolymer); // handguard
        addBox(g, 0.032, 0.09, 0.035, 0, -0.06, -0.34, darkPolymer); // foregrip
        addCyl(g, 0.015, 0.015, 0.24, 8, 0, 0.018, -0.52, steel, Math.PI / 2); // barrel
        addCyl(g, 0.022, 0.018, 0.06, 8, 0, 0.018, -0.65, gunMetal, Math.PI / 2); // flash hider
        // Holo sight
        addBox(g, 0.05, 0.05, 0.08, 0, 0.08, -0.03, darkPolymer);
        addBox(g, 0.036, 0.03, 0.008, 0, 0.085, -0.03, cyanGlow);
        break;
      }

      case 'burst_rifle': {
        var tan = makeMat(0x4b5563, { roughness: 0.45, metalness: 0.4 });
        addBox(g, 0.08, 0.11, 0.46, 0, 0, 0.02, tan);
        addBox(g, 0.052, 0.045, 0.36, 0, 0.09, -0.02, darkPolymer); // carry handle
        addBox(g, 0.03, 0.04, 0.04, 0, 0.06, 0.1, darkPolymer);
        addBox(g, 0.03, 0.04, 0.04, 0, 0.06, -0.15, darkPolymer);
        addBox(g, 0.055, 0.14, 0.065, 0, -0.1, -0.02, darkPolymer, 0.22); // grip
        addBox(g, 0.048, 0.17, 0.07, 0, -0.11, 0.18, gunMetal, 0.1); // bullpup mag
        addCyl(g, 0.016, 0.016, 0.32, 8, 0, 0.015, -0.34, steel, Math.PI / 2);
        // 3 burst LED indicators
        addBox(g, 0.085, 0.014, 0.014, 0, 0.03, -0.02, cyanGlow);
        addBox(g, 0.085, 0.014, 0.014, 0, 0.03, -0.05, cyanGlow);
        addBox(g, 0.085, 0.014, 0.014, 0, 0.03, -0.08, cyanGlow);
        break;
      }

      case 'sniper': {
        var sniperBody = makeMat(0x2d4a3e, { roughness: 0.5, metalness: 0.35 });
        addBox(g, 0.075, 0.1, 0.52, 0, 0, 0.04, sniperBody);
        addBox(g, 0.06, 0.09, 0.26, 0, -0.02, 0.32, darkPolymer); // cheek-rest stock
        addBox(g, 0.05, 0.13, 0.06, 0, -0.09, 0.1, darkPolymer, 0.25);
        addBox(g, 0.048, 0.1, 0.09, 0, -0.08, -0.05, gunMetal);
        // Long fluted barrel + heavy muzzle brake
        addCyl(g, 0.018, 0.022, 0.62, 10, 0, 0.025, -0.52, steel, Math.PI / 2);
        addBox(g, 0.048, 0.042, 0.09, 0, 0.025, -0.84, gunMetal);
        // Prominent Scope
        addCyl(g, 0.026, 0.026, 0.34, 12, 0, 0.098, -0.04, darkPolymer, Math.PI / 2);
        addCyl(g, 0.036, 0.028, 0.08, 12, 0, 0.098, -0.22, darkPolymer, Math.PI / 2);
        addCyl(g, 0.032, 0.026, 0.06, 12, 0, 0.098, 0.14, darkPolymer, Math.PI / 2);
        addCyl(g, 0.03, 0.03, 0.01, 12, 0, 0.098, -0.262, cyanGlow, Math.PI / 2);
        // Bolt handle
        var bolt = addCyl(g, 0.01, 0.01, 0.07, 8, 0.055, 0.03, 0.06, chrome, 0, 0, -1.2);
        g.userData.boltHandle = bolt;
        // Folded bipod
        addCyl(g, 0.01, 0.01, 0.2, 6, -0.045, -0.04, -0.34, gunMetal, Math.PI / 2);
        addCyl(g, 0.01, 0.01, 0.2, 6, 0.045, -0.04, -0.34, gunMetal, Math.PI / 2);
        break;
      }

      case 'shotgun': {
        addBox(g, 0.08, 0.11, 0.36, 0, 0.01, 0.0, gunMetal);
        addBox(g, 0.068, 0.09, 0.28, 0, -0.03, 0.28, wood, 0.14); // wood stock
        addCyl(g, 0.024, 0.024, 0.56, 10, 0, 0.038, -0.44, steel, Math.PI / 2); // top barrel
        addCyl(g, 0.02, 0.02, 0.48, 10, 0, -0.01, -0.4, gunMetal, Math.PI / 2); // tube mag
        var pump = addBox(g, 0.072, 0.065, 0.2, 0, -0.018, -0.34, wood);
        g.userData.pumpGrip = pump;
        // Side shell carrier
        for (var si = 0; si < 4; si++) {
          addCyl(g, 0.01, 0.01, 0.045, 8, -0.045, 0.01, -0.08 + si * 0.036, redGlow);
        }
        break;
      }

      case 'bow': {
        var bowWood = makeMat(0x9a6232, { roughness: 0.55, metalness: 0.15 });
        var limbMat = makeMat(0x1f2937, { roughness: 0.4, metalness: 0.5 });
        var stringMat = makeMat(0xe2e8f0, { emissive: 0x38bdf8, emissiveIntensity: 0.4 });
        // Riser grip held vertically (offset slightly)
        addBox(g, 0.042, 0.26, 0.065, 0, 0, -0.12, bowWood);
        addBox(g, 0.052, 0.11, 0.075, 0, -0.01, -0.11, darkPolymer);
        // Curved limbs
        addBox(g, 0.03, 0.34, 0.045, 0, 0.26, -0.06, limbMat, 0.32);
        addBox(g, 0.03, 0.34, 0.045, 0, -0.26, -0.06, limbMat, -0.32);
        addBox(g, 0.024, 0.18, 0.035, 0, 0.48, 0.03, cyanGlow, 0.58);
        addBox(g, 0.024, 0.18, 0.035, 0, -0.48, 0.03, cyanGlow, -0.58);
        // Flexing bowstring (2 segments pivoted at tips)
        var stringTop = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.54, 6), stringMat);
        stringTop.position.set(0, 0.28, 0.08);
        g.add(stringTop);
        var stringBot = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.54, 6), stringMat);
        stringBot.position.set(0, -0.28, 0.08);
        g.add(stringBot);
        // Arrow
        var arrowGroup = new THREE.Group();
        addCyl(arrowGroup, 0.007, 0.007, 0.68, 6, 0, 0.02, -0.22, steel, Math.PI / 2);
        var tip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 4), cyanGlow);
        tip.rotation.x = -Math.PI / 2;
        tip.position.set(0, 0.02, -0.58);
        arrowGroup.add(tip);
        addBox(arrowGroup, 0.04, 0.004, 0.09, 0, 0.02, 0.08, redGlow);
        g.add(arrowGroup);

        g.userData.bowStringTop = stringTop;
        g.userData.bowStringBot = stringBot;
        g.userData.bowArrow = arrowGroup;
        break;
      }

      case 'crossbow': {
        addBox(g, 0.065, 0.085, 0.56, 0, -0.01, -0.06, wood); // stock & rail
        addBox(g, 0.05, 0.12, 0.06, 0, -0.1, 0.12, darkPolymer, 0.25);
        addBox(g, 0.08, 0.03, 0.42, 0, 0.038, -0.18, gunMetal); // bolt track
        // Horizontal prod limbs
        addBox(g, 0.34, 0.025, 0.055, -0.17, 0.03, -0.36, darkPolymer, 0, -0.35);
        addBox(g, 0.34, 0.025, 0.055, 0.17, 0.03, -0.36, darkPolymer, 0, 0.35);
        // String
        addCyl(g, 0.004, 0.004, 0.62, 6, 0, 0.03, -0.24, chrome, 0, 0, Math.PI / 2);
        // Loaded bolt
        var boltGroup = new THREE.Group();
        addCyl(boltGroup, 0.008, 0.008, 0.44, 6, 0, 0.055, -0.26, steel, Math.PI / 2);
        var bHead = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.075, 4), orangeGlow);
        bHead.rotation.x = -Math.PI / 2;
        bHead.position.set(0, 0.055, -0.5);
        boltGroup.add(bHead);
        g.add(boltGroup);
        g.userData.crossbowBolt = boltGroup;
        // Sight
        addBox(g, 0.036, 0.036, 0.07, 0, 0.08, 0.02, gunMetal);
        break;
      }

      case 'rpg': {
        addCyl(g, 0.062, 0.062, 0.88, 12, 0, 0.02, -0.08, olive, Math.PI / 2);
        addCyl(g, 0.082, 0.062, 0.14, 12, 0, 0.02, 0.4, gunMetal, Math.PI / 2); // rear venturi
        addBox(g, 0.13, 0.06, 0.24, 0, 0.02, -0.12, wood); // heat shield
        addBox(g, 0.05, 0.14, 0.06, 0, -0.09, -0.05, darkPolymer, 0.15);
        addBox(g, 0.045, 0.11, 0.055, 0, -0.08, 0.15, darkPolymer);
        // Rocket warhead sticking out front
        var warhead = new THREE.Group();
        addCyl(warhead, 0.042, 0.042, 0.14, 10, 0, 0.02, -0.58, olive, Math.PI / 2);
        var cone = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.2, 10), redGlow);
        cone.rotation.x = -Math.PI / 2;
        cone.position.set(0, 0.02, -0.72);
        warhead.add(cone);
        g.add(warhead);
        g.userData.rpgWarhead = warhead;
        // Optical side sight
        addBox(g, 0.04, 0.06, 0.08, -0.07, 0.08, -0.05, gunMetal);
        break;
      }

      case 'grenade_launcher': {
        addBox(g, 0.075, 0.09, 0.34, 0, 0.01, 0.05, gunMetal);
        addBox(g, 0.06, 0.08, 0.24, 0, -0.03, 0.26, darkPolymer, 0.1);
        addBox(g, 0.05, 0.13, 0.06, 0, -0.09, 0.08, darkPolymer, 0.2);
        // Revolving 6-shot drum
        var drum = new THREE.Group();
        drum.position.set(0, 0.015, -0.1);
        addCyl(drum, 0.095, 0.095, 0.15, 12, 0, 0, 0, darkPolymer, Math.PI / 2);
        for (var di = 0; di < 6; di++) {
          var a = (di / 6) * Math.PI * 2;
          addCyl(drum, 0.024, 0.024, 0.16, 8, Math.cos(a) * 0.052, Math.sin(a) * 0.052, 0, gold, Math.PI / 2);
        }
        g.add(drum);
        g.userData.glDrum = drum;
        // Short wide barrel
        addCyl(g, 0.042, 0.042, 0.3, 12, 0, 0.03, -0.32, steel, Math.PI / 2);
        addBox(g, 0.04, 0.06, 0.02, 0, 0.09, -0.22, steel);
        break;
      }

      case 'minigun': {
        addBox(g, 0.16, 0.18, 0.34, 0, -0.04, 0.08, gunMetal); // motor housing
        addBox(g, 0.12, 0.03, 0.24, 0, 0.11, 0.04, darkPolymer); // top handle
        addBox(g, 0.03, 0.08, 0.03, 0, 0.07, 0.14, darkPolymer);
        addBox(g, 0.03, 0.08, 0.03, 0, 0.07, -0.06, darkPolymer);
        // 6-barrel spinning cluster
        var spinGroup = new THREE.Group();
        spinGroup.position.set(0, -0.02, -0.34);
        for (var bi = 0; bi < 6; bi++) {
          var ba = (bi / 6) * Math.PI * 2;
          addCyl(spinGroup, 0.014, 0.014, 0.56, 8, Math.cos(ba) * 0.052, Math.sin(ba) * 0.052, 0, steel, Math.PI / 2);
        }
        addCyl(spinGroup, 0.075, 0.075, 0.035, 12, 0, 0, 0.14, gold, Math.PI / 2);
        addCyl(spinGroup, 0.075, 0.075, 0.035, 12, 0, 0, -0.16, gold, Math.PI / 2);
        g.add(spinGroup);
        g.userData.spinGroup = spinGroup;
        break;
      }

      case 'flamethrower': {
        var ftRed = makeMat(0xdc2626, { roughness: 0.35, metalness: 0.4 });
        addBox(g, 0.09, 0.11, 0.44, 0, 0, -0.02, gunMetal);
        addCyl(g, 0.075, 0.075, 0.28, 12, 0.06, -0.08, 0.08, ftRed); // fuel tank
        addCyl(g, 0.03, 0.03, 0.48, 10, 0, 0.02, -0.38, steel, Math.PI / 2); // nozzle tube
        addCyl(g, 0.042, 0.036, 0.12, 10, 0, 0.02, -0.58, darkPolymer, Math.PI / 2); // shroud
        // Pilot flame at tip
        var pilot = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 6), orangeGlow);
        pilot.position.set(0, 0.04, -0.66);
        pilot.rotation.x = -Math.PI / 3;
        g.add(pilot);
        g.userData.pilotFlame = pilot;
        break;
      }

      case 'paintball_gun': {
        var pbBlue = makeMat(0x0ea5e9, { roughness: 0.3, metalness: 0.4 });
        var pbPink = makeMat(0xf43f5e, { roughness: 0.25, metalness: 0.2 });
        addBox(g, 0.07, 0.09, 0.38, 0, 0, 0.0, pbBlue);
        addCyl(g, 0.045, 0.045, 0.22, 10, 0, -0.06, 0.24, darkPolymer, Math.PI / 2); // air tank stock
        addBox(g, 0.048, 0.12, 0.055, 0, -0.09, 0.04, darkPolymer, 0.2);
        addCyl(g, 0.018, 0.018, 0.34, 10, 0, 0.02, -0.32, chrome, Math.PI / 2);
        // Prominent spherical hopper offset on top
        addCyl(g, 0.02, 0.02, 0.07, 8, 0.03, 0.07, -0.04, darkPolymer);
        var hopper = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), pbPink);
        hopper.scale.set(0.95, 0.85, 1.3);
        hopper.position.set(0.045, 0.13, -0.02);
        g.add(hopper);
        break;
      }

      case 'energy_rifle': {
        var sciWhite = makeMat(0xe2e8f0, { roughness: 0.25, metalness: 0.5 });
        addBox(g, 0.08, 0.11, 0.44, 0, 0, 0.02, sciWhite);
        addBox(g, 0.06, 0.08, 0.22, 0, -0.02, 0.25, darkPolymer);
        // Split rail barrel + 3 glowing cyan coils
        addBox(g, 0.03, 0.025, 0.42, 0, 0.045, -0.35, darkPolymer);
        addBox(g, 0.03, 0.025, 0.42, 0, -0.025, -0.35, darkPolymer);
        addBox(g, 0.02, 0.02, 0.36, 0, 0.01, -0.32, cyanGlow);
        for (var ci = 0; ci < 3; ci++) {
          var ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.01, 8, 16), cyanGlow);
          ring.position.set(0, 0.01, -0.22 - ci * 0.11);
          g.add(ring);
        }
        break;
      }

      // ================= SECONDARIES (10) =================
      case 'handgun': {
        var slide = addBox(g, 0.052, 0.055, 0.26, 0, 0.035, -0.06, gunMetal);
        g.userData.slidePart = slide;
        addBox(g, 0.048, 0.035, 0.24, 0, 0.0, -0.05, darkPolymer);
        addBox(g, 0.045, 0.12, 0.06, 0, -0.07, 0.04, darkPolymer, 0.25);
        addBox(g, 0.012, 0.018, 0.015, 0, 0.068, -0.17, cyanGlow); // front sight
        break;
      }

      case 'revolver': {
        addBox(g, 0.046, 0.055, 0.16, 0, 0.01, 0.0, chrome);
        addBox(g, 0.042, 0.12, 0.055, 0, -0.07, 0.08, wood, 0.32); // wood grip
        addCyl(g, 0.02, 0.02, 0.26, 8, 0, 0.035, -0.2, steel, Math.PI / 2); // long barrel
        addBox(g, 0.024, 0.03, 0.22, 0, 0.008, -0.18, steel); // underlug
        // 6-shot cylinder
        var cyl = new THREE.Group();
        cyl.position.set(0, 0.025, -0.03);
        addCyl(cyl, 0.044, 0.044, 0.08, 12, 0, 0, 0, gunMetal, Math.PI / 2);
        g.add(cyl);
        g.userData.revolverCylinder = cyl;
        // Exposed hammer
        addBox(g, 0.016, 0.035, 0.03, 0, 0.055, 0.07, chrome, -0.4);
        break;
      }

      case 'uzi': {
        addBox(g, 0.065, 0.09, 0.26, 0, 0.02, -0.04, gunMetal);
        addBox(g, 0.05, 0.13, 0.06, 0, -0.08, 0.02, darkPolymer, 0.15);
        addBox(g, 0.035, 0.18, 0.045, 0, -0.16, 0.04, gunMetal, 0.15); // long mag
        addCyl(g, 0.018, 0.018, 0.16, 8, 0, 0.02, -0.22, steel, Math.PI / 2);
        addBox(g, 0.025, 0.025, 0.04, 0, 0.075, -0.02, steel); // top bolt knob
        break;
      }

      case 'shorty': {
        addBox(g, 0.072, 0.06, 0.14, 0, 0.01, 0.02, gunMetal);
        addBox(g, 0.05, 0.1, 0.08, 0, -0.05, 0.11, wood, 0.55); // stubby wood grip
        // Twin side-by-side barrels
        addCyl(g, 0.022, 0.022, 0.3, 10, -0.023, 0.025, -0.17, steel, Math.PI / 2);
        addCyl(g, 0.022, 0.022, 0.3, 10, 0.023, 0.025, -0.17, steel, Math.PI / 2);
        addBox(g, 0.065, 0.035, 0.16, 0, -0.005, -0.14, wood);
        break;
      }

      case 'daggers': {
        var buildDagger = function () {
          var dg = new THREE.Group();
          addBox(dg, 0.028, 0.11, 0.034, 0, -0.02, 0, darkPolymer); // hilt
          addBox(dg, 0.06, 0.018, 0.04, 0, 0.04, 0, gunMetal); // guard
          var blade = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.24, 4), chrome);
          blade.position.set(0, 0.17, 0);
          blade.scale.set(0.5, 1, 1.2);
          dg.add(blade);
          var edge = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.22, 4), cyanGlow);
          edge.position.set(0, 0.16, -0.012);
          edge.scale.set(0.3, 1, 0.6);
          dg.add(edge);
          dg.rotation.x = -Math.PI * 0.35;
          return dg;
        };
        g.add(buildDagger());
        g.userData.offhandMesh = buildDagger();
        break;
      }

      case 'flare_gun': {
        var flareOrange = makeMat(0xf97316, { roughness: 0.35, metalness: 0.25 });
        addBox(g, 0.056, 0.07, 0.16, 0, 0.01, 0.0, flareOrange);
        addBox(g, 0.048, 0.11, 0.06, 0, -0.07, 0.06, darkPolymer, 0.28);
        addCyl(g, 0.032, 0.028, 0.18, 10, 0, 0.03, -0.14, flareOrange, Math.PI / 2); // wide flared muzzle
        addCyl(g, 0.022, 0.022, 0.04, 10, 0, 0.03, -0.22, redGlow, Math.PI / 2);
        break;
      }

      case 'slingshot': {
        var forkMat = makeMat(0xa16207, { roughness: 0.6 });
        var rubberMat = makeMat(0xef4444, { roughness: 0.4 });
        addCyl(g, 0.022, 0.024, 0.14, 8, 0, -0.05, 0, forkMat); // handle
        addCyl(g, 0.016, 0.018, 0.14, 8, -0.055, 0.07, -0.02, forkMat, 0, 0, 0.45); // left fork
        addCyl(g, 0.016, 0.018, 0.14, 8, 0.055, 0.07, -0.02, forkMat, 0, 0, -0.45); // right fork
        var bL = addCyl(g, 0.006, 0.006, 0.14, 6, -0.05, 0.12, 0.04, rubberMat, Math.PI / 2);
        var bR = addCyl(g, 0.006, 0.006, 0.14, 6, 0.05, 0.12, 0.04, rubberMat, Math.PI / 2);
        var pouch = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), steel);
        pouch.position.set(0, 0.12, 0.09);
        g.add(pouch);
        g.userData.slingshotBandL = bL;
        g.userData.slingshotBandR = bR;
        g.userData.slingshotPouch = pouch;
        break;
      }

      case 'exogun': {
        var alienDark = makeMat(0x2e1065, { roughness: 0.35, metalness: 0.6 });
        addBox(g, 0.06, 0.08, 0.24, 0, 0.01, -0.02, alienDark);
        addBox(g, 0.044, 0.11, 0.055, 0, -0.07, 0.06, darkPolymer, 0.3);
        var core = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), magentaGlow);
        core.position.set(0, 0.03, -0.14);
        g.add(core);
        g.userData.exoCore = core;
        // Curved prongs
        addBox(g, 0.018, 0.022, 0.16, -0.045, 0.03, -0.19, alienDark, 0, -0.15);
        addBox(g, 0.018, 0.022, 0.16, 0.045, 0.03, -0.19, alienDark, 0, 0.15);
        break;
      }

      case 'spray': {
        addBox(g, 0.062, 0.095, 0.28, 0, 0.01, -0.02, gunMetal);
        addBox(g, 0.046, 0.11, 0.055, 0, -0.08, 0.08, darkPolymer, 0.2);
        addBox(g, 0.038, 0.19, 0.048, 0, -0.13, -0.09, darkPolymer, -0.08); // front stick mag
        addCyl(g, 0.024, 0.024, 0.22, 10, 0, 0.02, -0.24, steel, Math.PI / 2); // perforated shroud
        break;
      }

      case 'energy_pistols': {
        var buildEnergyPistol = function () {
          var ep = new THREE.Group();
          var bodyMat = makeMat(0xf1f5f9, { roughness: 0.25, metalness: 0.45 });
          addBox(ep, 0.048, 0.068, 0.25, 0, 0.02, -0.06, bodyMat);
          addBox(ep, 0.042, 0.11, 0.055, 0, -0.07, 0.04, darkPolymer, 0.28);
          addBox(ep, 0.052, 0.016, 0.22, 0, 0.035, -0.07, cyanGlow);
          return ep;
        };
        g.add(buildEnergyPistol());
        g.userData.offhandMesh = buildEnergyPistol();
        break;
      }

      // ================= MELEES (7) =================
      case 'fists': {
        var buildGlove = function () {
          var gl = new THREE.Group();
          var gloveMat = makeMat(0xef4444, { roughness: 0.4, metalness: 0.1 });
          addBox(gl, 0.13, 0.12, 0.15, 0, 0, -0.02, gloveMat);
          addBox(gl, 0.11, 0.06, 0.08, 0, -0.04, 0.08, darkPolymer); // wrist wrap
          addBox(gl, 0.05, 0.06, 0.07, -0.06, -0.02, -0.04, gloveMat); // thumb
          return gl;
        };
        g.add(buildGlove());
        g.userData.offhandMesh = buildGlove();
        break;
      }

      case 'knife': {
        addCyl(g, 0.018, 0.02, 0.14, 8, 0, -0.02, 0, darkPolymer);
        addBox(g, 0.06, 0.015, 0.032, 0, 0.055, 0, gunMetal);
        addBox(g, 0.014, 0.24, 0.048, 0, 0.18, -0.01, chrome);
        addBox(g, 0.016, 0.2, 0.014, 0, 0.17, -0.032, steel);
        g.rotation.x = -0.35;
        break;
      }

      case 'katana': {
        addCyl(g, 0.016, 0.018, 0.24, 8, 0, -0.04, 0, darkPolymer); // tsuka
        addCyl(g, 0.048, 0.048, 0.016, 12, 0, 0.085, 0, gold); // tsuba guard
        var bladeGroup = new THREE.Group();
        addBox(bladeGroup, 0.01, 0.36, 0.036, 0, 0.27, 0, chrome);
        addBox(bladeGroup, 0.01, 0.34, 0.034, 0, 0.6, -0.025, chrome, -0.14);
        var aura = addBox(bladeGroup, 0.014, 0.68, 0.014, 0, 0.43, -0.024, cyanGlow);
        g.add(bladeGroup);
        g.userData.katanaAura = aura;
        g.rotation.x = -0.4;
        break;
      }

      case 'scythe': {
        var reaperPurple = makeMat(0x7e22ce, { emissive: 0x581c87, emissiveIntensity: 0.7, roughness: 0.25 });
        addCyl(g, 0.018, 0.018, 0.9, 8, 0, 0.22, 0, darkPolymer);
        // Crescent reaper blade
        addBox(g, 0.018, 0.09, 0.32, 0, 0.64, -0.15, steel, 0.12);
        addBox(g, 0.014, 0.07, 0.26, 0, 0.56, -0.36, reaperPurple, 0.55);
        addBox(g, 0.012, 0.045, 0.18, 0, 0.43, -0.48, reaperPurple, 0.95);
        g.rotation.x = -0.25;
        break;
      }

      case 'chainsaw': {
        var sawYellow = makeMat(0xeab308, { roughness: 0.4, metalness: 0.3 });
        addBox(g, 0.14, 0.16, 0.26, 0, 0, 0.08, sawYellow);
        addBox(g, 0.18, 0.025, 0.03, 0, 0.11, 0.04, darkPolymer); // top handle
        addBox(g, 0.025, 0.06, 0.025, -0.08, 0.08, 0.04, darkPolymer);
        addBox(g, 0.025, 0.06, 0.025, 0.08, 0.08, 0.04, darkPolymer);
        // Guide bar
        addBox(g, 0.022, 0.085, 0.46, 0, -0.01, -0.28, steel);
        // Animated chain teeth
        var teeth = [];
        for (var ti = 0; ti < 10; ti++) {
          var tooth = addBox(g, 0.028, 0.024, 0.026, 0, 0.04, -0.08 - ti * 0.042, chrome);
          tooth.userData.phase = ti / 10;
          teeth.push(tooth);
        }
        g.userData.chainTeeth = teeth;
        break;
      }

      case 'battle_axe': {
        addCyl(g, 0.022, 0.024, 0.78, 8, 0, 0.2, 0, wood);
        addBox(g, 0.06, 0.12, 0.09, 0, 0.5, 0, gunMetal);
        // Double-headed blades
        addBox(g, 0.02, 0.22, 0.18, 0, 0.51, -0.14, steel, 0.1);
        addBox(g, 0.02, 0.22, 0.18, 0, 0.51, 0.14, steel, -0.1);
        addBox(g, 0.014, 0.24, 0.04, 0, 0.51, -0.24, chrome);
        addBox(g, 0.014, 0.24, 0.04, 0, 0.51, 0.24, chrome);
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 6), steel);
        spike.position.set(0, 0.64, 0);
        g.add(spike);
        g.rotation.x = -0.3;
        break;
      }

      case 'trowel': {
        addCyl(g, 0.02, 0.022, 0.14, 8, 0, -0.04, 0, wood);
        addCyl(g, 0.01, 0.01, 0.08, 6, 0, 0.06, -0.02, steel, 0.4);
        // Flat diamond trowel blade
        var trowelBlade = addBox(g, 0.11, 0.012, 0.2, 0, 0.08, -0.13, chrome);
        trowelBlade.rotation.y = Math.PI / 4;
        addBox(g, 0.07, 0.016, 0.04, 0, 0.09, -0.14, makeMat(0xb91c1c, { roughness: 0.9 })); // brick dust accent
        g.rotation.x = -0.2;
        break;
      }

      // ================= UTILITIES (9) =================
      case 'grenade': {
        var frag = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 1), olive);
        frag.scale.set(0.9, 1.15, 0.9);
        g.add(frag);
        addCyl(g, 0.024, 0.026, 0.038, 8, 0, 0.085, 0, gunMetal);
        addBox(g, 0.018, 0.09, 0.018, 0.042, 0.04, 0, gunMetal, 0, 0, -0.25); // spoon
        var pin = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 12), gold);
        pin.position.set(-0.03, 0.09, 0.02);
        g.add(pin);
        break;
      }

      case 'flashbang': {
        var fbMat = makeMat(0x334155, { roughness: 0.4, metalness: 0.6 });
        addCyl(g, 0.048, 0.048, 0.18, 12, 0, 0, 0, fbMat);
        addCyl(g, 0.05, 0.05, 0.032, 12, 0, 0.04, 0, cyanGlow);
        addCyl(g, 0.05, 0.05, 0.032, 12, 0, -0.04, 0, gold);
        addBox(g, 0.016, 0.1, 0.016, 0.052, 0.03, 0, steel);
        break;
      }

      case 'smoke_grenade': {
        var smMat = makeMat(0x64748b, { roughness: 0.55, metalness: 0.3 });
        var greenBand = makeMat(0x22c55e, { roughness: 0.4 });
        addCyl(g, 0.05, 0.05, 0.2, 12, 0, 0, 0, smMat);
        addCyl(g, 0.052, 0.052, 0.045, 12, 0, 0.01, 0, greenBand);
        addCyl(g, 0.022, 0.022, 0.03, 8, 0, 0.11, 0, darkPolymer);
        break;
      }

      case 'molotov': {
        var bottleMat = makeMat(0x92400e, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 });
        addCyl(g, 0.052, 0.054, 0.15, 10, 0, -0.02, 0, bottleMat);
        addCyl(g, 0.022, 0.045, 0.08, 10, 0, 0.09, 0, bottleMat);
        addCyl(g, 0.018, 0.018, 0.05, 8, 0, 0.14, 0, makeMat(0xe5e7eb, { roughness: 0.9 })); // rag
        var mFlame = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 6), orangeGlow);
        mFlame.position.set(0, 0.18, 0);
        g.add(mFlame);
        g.userData.molotovFlame = mFlame;
        break;
      }

      case 'medkit': {
        var whiteMed = makeMat(0xf8fafc, { roughness: 0.35, metalness: 0.1 });
        var redCross = makeMat(0xef4444, { emissive: 0x991b1b, emissiveIntensity: 0.4, roughness: 0.3 });
        addBox(g, 0.22, 0.16, 0.09, 0, 0, 0, whiteMed);
        addBox(g, 0.09, 0.03, 0.03, 0, 0.095, 0, darkPolymer); // handle
        // Bold red cross on front
        addBox(g, 0.09, 0.03, 0.015, 0, 0, -0.05, redCross);
        addBox(g, 0.03, 0.09, 0.015, 0, 0, -0.05, redCross);
        break;
      }

      case 'satchel': {
        addBox(g, 0.16, 0.075, 0.12, 0, 0, 0, olive);
        addBox(g, 0.17, 0.02, 0.03, 0, 0, 0.02, darkPolymer);
        addBox(g, 0.17, 0.02, 0.03, 0, 0, -0.02, darkPolymer);
        var led = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), redGlow);
        led.position.set(0.04, 0.042, -0.02);
        g.add(led);
        g.userData.satchelLed = led;
        // Remote clacker in offhand
        var clacker = new THREE.Group();
        addBox(clacker, 0.05, 0.11, 0.04, 0, 0, 0, darkPolymer);
        addCyl(clacker, 0.015, 0.015, 0.03, 8, 0, 0.065, 0, redGlow);
        g.userData.offhandMesh = clacker;
        break;
      }

      case 'subspace_tripmine': {
        var darkFrame = makeMat(0x1f2937, { roughness: 0.4, metalness: 0.7 });
        var coreOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 0), magentaGlow);
        g.add(coreOrb);
        g.userData.tripmineCore = coreOrb;
        addBox(g, 0.16, 0.018, 0.16, 0, 0.075, 0, darkFrame);
        addBox(g, 0.16, 0.018, 0.16, 0, -0.075, 0, darkFrame);
        addBox(g, 0.018, 0.15, 0.018, -0.07, 0, -0.07, darkFrame);
        addBox(g, 0.018, 0.15, 0.018, 0.07, 0, -0.07, darkFrame);
        addBox(g, 0.018, 0.15, 0.018, -0.07, 0, 0.07, darkFrame);
        addBox(g, 0.018, 0.15, 0.018, 0.07, 0, 0.07, darkFrame);
        break;
      }

      case 'freeze_ray': {
        var cryoBody = makeMat(0xbae6fd, { roughness: 0.25, metalness: 0.3 });
        addBox(g, 0.068, 0.085, 0.26, 0, 0.01, -0.04, cryoBody);
        addBox(g, 0.048, 0.11, 0.055, 0, -0.07, 0.06, darkPolymer, 0.25);
        addCyl(g, 0.032, 0.032, 0.16, 10, 0, 0.045, -0.05, cyanGlow, Math.PI / 2);
        var dish = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.08, 12, 1, true), steel);
        dish.rotation.x = -Math.PI / 2;
        dish.position.set(0, 0.025, -0.22);
        g.add(dish);
        break;
      }

      case 'jump_pad': {
        addCyl(g, 0.15, 0.17, 0.038, 8, 0, 0, 0, gunMetal);
        addCyl(g, 0.12, 0.12, 0.042, 8, 0, 0.005, 0, cyanGlow);
        addBox(g, 0.08, 0.05, 0.02, 0, 0.01, -0.03, chrome);
        break;
      }

      default: {
        addBox(g, 0.06, 0.08, 0.28, 0, 0, -0.1, gunMetal);
        break;
      }
    }

    return g;
  }

  function ensureInit(renderer) {
    if (_vmScene && _vmCamera) return;
    if (typeof THREE === 'undefined') return;

    _vmScene = new THREE.Scene();

    var aspect = 16 / 9;
    if (renderer && renderer.domElement && renderer.domElement.height > 0) {
      aspect = renderer.domElement.width / renderer.domElement.height;
    } else if (typeof global.innerWidth === 'number' && global.innerHeight > 0) {
      aspect = global.innerWidth / global.innerHeight;
    }

    _vmCamera = new THREE.PerspectiveCamera(65, aspect, 0.03, 25);
    _vmCamera.position.set(0, 0, 0);

    var hemi = new THREE.HemisphereLight(0xf0f9ff, 0x334155, 1.05);
    _vmScene.add(hemi);

    var keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(2, 4, 3);
    _vmScene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.5);
    rimLight.position.set(-3, 1, -2);
    _vmScene.add(rimLight);

    _vmRoot = new THREE.Group();
    _rightHolder = new THREE.Group();
    _leftHolder = new THREE.Group();
    _vmRoot.add(_rightHolder);
    _vmRoot.add(_leftHolder);
    _vmScene.add(_vmRoot);
  }

  function init(renderer) {
    ensureInit(renderer);
    return { vmScene: _vmScene, vmCamera: _vmCamera };
  }

  function equipWeapon(weaponId) {
    if (_currentWeaponId === weaponId && _activeMesh) return;
    _currentWeaponId = weaponId;
    _state.equipDrop = 0.18;
    _state.lastMag = null;

    if (_activeMesh && _activeMesh.parent) {
      _activeMesh.parent.remove(_activeMesh);
    }
    if (_activeOffhand && _activeOffhand.parent) {
      _activeOffhand.parent.remove(_activeOffhand);
    }
    _activeMesh = null;
    _activeOffhand = null;

    if (!_rightHolder || !weaponId) return;
    var mesh = buildWeaponMesh(weaponId, { thirdPerson: false });
    if (mesh) {
      _rightHolder.add(mesh);
      _activeMesh = mesh;
      if (mesh.userData && mesh.userData.offhandMesh) {
        _leftHolder.add(mesh.userData.offhandMesh);
        _activeOffhand = mesh.userData.offhandMesh;
      }
    }
  }

  function triggerRecoil(amount, isAlt) {
    var amt = typeof amount === 'number' ? amount : 0.06;
    _state.recoilZ = clamp(_state.recoilZ + amt, 0, 0.18);
    _state.recoilPitch = clamp(_state.recoilPitch + amt * 2.4, 0, 0.42);
    _state.recoilRoll = (isAlt ? -1 : 1) * amt * 0.6;
    _state.altHandToggle = !_state.altHandToggle;
  }

  function canWeaponADS(weaponId, def) {
    if (!def) return false;
    if (def.slot === 'melee' || def.slot === 'utility') return false;
    if (weaponId === 'bow' || weaponId === 'minigun' || weaponId === 'daggers' || weaponId === 'energy_pistols' || weaponId === 'slingshot') {
      return false;
    }
    return true;
  }

  function update(player, weaponDef, dt, settings, inputState) {
    ensureInit();
    if (!_vmScene || !_vmRoot) return;

    var safeDt = clamp(typeof dt === 'number' ? dt : 0.016, 0, 0.1);
    _state.time += safeDt;
    settings = settings || (Rivals.Settings && Rivals.Settings.current) || {};
    inputState = inputState || {};

    if (!player || !player.alive || settings.viewmodelPos === 'hidden') {
      _vmRoot.visible = false;
      return;
    }

    var weaponId = typeof weaponDef === 'string'
      ? weaponDef
      : (weaponDef && weaponDef.id) || (player.loadout && player.loadout[player.activeSlot]) || 'assault_rifle';
    var def = (typeof weaponDef === 'object' && weaponDef) || (Rivals.WEAPONS && Rivals.WEAPONS[weaponId]) || { id: weaponId, slot: 'primary' };

    equipWeapon(weaponId);

    var ws = player.weaponState || {};
    var us = player.utilityState || {};
    var ammo = (player.ammo && player.ammo[weaponId]) || {};

    // Hide 3D gun mesh when sniper scope overlay is active
    if (ws.scoped && weaponId === 'sniper') {
      _vmRoot.visible = false;
      return;
    }
    _vmRoot.visible = true;

    // Viewmodel FOV response
    var baseFov = typeof settings.fov === 'number' ? settings.fov : 95;
    var vmFov = clamp(64 + (baseFov - 95) * 0.22, 56, 76);
    if (Math.abs(_vmCamera.fov - vmFov) > 0.05) {
      _vmCamera.fov = vmFov;
      _vmCamera.updateProjectionMatrix();
    }

    // Detect ammo drop or attack anim spike to trigger recoil kick automatically
    if (typeof ammo.mag === 'number') {
      if (_state.lastMag !== null && ammo.mag < _state.lastMag) {
        var kick = def.slot === 'primary' ? 0.055 : 0.045;
        if (weaponId === 'shotgun' || weaponId === 'sniper' || weaponId === 'rpg' || weaponId === 'revolver' || weaponId === 'shorty') {
          kick = 0.11;
        }
        triggerRecoil(kick, _state.altHandToggle);
      }
      _state.lastMag = ammo.mag;
    }

    var atkTimer = ws.attackAnimTimer || 0;
    if (atkTimer > _state.lastAttackTimer + 0.02) {
      triggerRecoil(def.slot === 'melee' ? 0.07 : 0.045, _state.altHandToggle);
    }
    _state.lastAttackTimer = atkTimer;

    // Inspect trigger (`T`)
    if (inputState.inspectPressed) {
      _state.inspectTimer = _state.inspectDuration;
    }
    if (ws.inspectTimer > 0 && _state.inspectTimer <= 0) {
      _state.inspectTimer = ws.inspectTimer;
    }
    if (_state.inspectTimer > 0) {
      _state.inspectTimer = Math.max(0, _state.inspectTimer - safeDt);
    }

    // Spring-decay recoil & equip drop
    _state.recoilZ = lerp(_state.recoilZ, 0, clamp(safeDt * 15, 0, 1));
    _state.recoilPitch = lerp(_state.recoilPitch, 0, clamp(safeDt * 14, 0, 1));
    _state.recoilRoll = lerp(_state.recoilRoll, 0, clamp(safeDt * 12, 0, 1));
    _state.equipDrop = lerp(_state.equipDrop, 0, clamp(safeDt * 13, 0, 1));

    // ADS centering
    var isADS = Boolean((inputState.altFireHeld || ws.scoped) && canWeaponADS(weaponId, def) && !ammo.reloading);
    _state.adsBlend = lerp(_state.adsBlend, isADS ? 1 : 0, clamp(safeDt * 14, 0, 1));

    // Slide & Reload blends
    _state.slideBlend = lerp(_state.slideBlend, player.sliding ? 1 : 0, clamp(safeDt * 12, 0, 1));
    _state.reloadBlend = lerp(_state.reloadBlend, ammo.reloading ? 1 : 0, clamp(safeDt * 11, 0, 1));

    // Walk bob
    var vel = player.vel || { x: 0, y: 0, z: 0 };
    var speed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
    if (player.onGround && speed > 0.4 && !player.sliding) {
      _state.bobPhase += speed * safeDt * 1.45;
    } else {
      _state.bobPhase += safeDt * 1.6;
    }
    var moveFactor = (player.onGround && !player.sliding) ? clamp(speed / 10, 0, 1.2) : 0.08;
    var adsDamp = 1 - _state.adsBlend * 0.78;
    var bobX = Math.cos(_state.bobPhase) * 0.015 * moveFactor * adsDamp;
    var bobY = Math.abs(Math.sin(_state.bobPhase)) * -0.016 * moveFactor * adsDamp + Math.sin(_state.time * 2.2) * 0.003 * adsDamp;

    // Base handedness ('right' vs 'left')
    var sideSign = settings.viewmodelPos === 'left' ? -1 : 1;
    var hipX = 0.27 * sideSign;
    var hipY = -0.22;
    var hipZ = -0.44;
    if (def.slot === 'melee') {
      hipX = 0.25 * sideSign;
      hipY = -0.24;
      hipZ = -0.4;
    } else if (def.slot === 'utility') {
      hipX = 0.24 * sideSign;
      hipY = -0.23;
      hipZ = -0.38;
    }

    var adsX = 0;
    var adsY = -0.155;
    var adsZ = -0.35;

    var baseX = lerp(hipX, adsX, _state.adsBlend) + bobX;
    var baseY = lerp(hipY, adsY, _state.adsBlend) + bobY - _state.equipDrop - _state.reloadBlend * 0.22 - _state.slideBlend * 0.05;
    var baseZ = lerp(hipZ, adsZ, _state.adsBlend) + _state.recoilZ;

    // Inspect animation offsets
    var inspectRotY = 0;
    var inspectRotZ = 0;
    var inspectRotX = 0;
    if (_state.inspectTimer > 0) {
      var ip = 1 - _state.inspectTimer / _state.inspectDuration;
      var env = Math.sin(ip * Math.PI);
      inspectRotY = Math.sin(ip * Math.PI * 2) * 0.85 * sideSign;
      inspectRotZ = env * 0.55 * sideSign;
      inspectRotX = env * 0.25;
      baseX -= env * 0.08 * sideSign;
    }

    // Melee slash arc
    var slashX = 0;
    var slashY = 0;
    var slashZ = 0;
    var slashPosZ = 0;
    if (atkTimer > 0 && def.slot === 'melee') {
      var sp = Math.sin(clamp(atkTimer * 12, 0, Math.PI));
      slashX = -sp * 0.95;
      slashY = sp * 0.65 * sideSign;
      slashZ = sp * 0.45 * sideSign;
      slashPosZ = -sp * 0.16;
    }

    // Katana Deflect stance
    var deflectBlend = (ws.deflectTimer || 0) > 0 ? 1 : 0;
    if (deflectBlend > 0 && weaponId === 'katana') {
      baseX = lerp(baseX, 0.02 * sideSign, 0.85);
      baseY = lerp(baseY, -0.1, 0.85);
      slashZ = 0.95 * sideSign + Math.sin(_state.time * 28) * 0.12;
      slashX = -0.35;
    }

    // Utility animations: grenade cook pull-back, medkit channel lift
    if (us.cooking) {
      baseX += 0.06 * sideSign;
      baseY += 0.05;
      baseZ += 0.1;
    } else if (us.channeling && weaponId === 'medkit') {
      baseX = lerp(baseX, 0, 0.8);
      baseY = lerp(baseY, -0.14 + Math.sin(_state.time * 7) * 0.015, 0.8);
      baseZ = lerp(baseZ, -0.32, 0.8);
      inspectRotY = Math.sin(_state.time * 3) * 0.2;
    }

    _rightHolder.position.set(baseX, baseY, baseZ + slashPosZ);
    _rightHolder.rotation.set(
      _state.recoilPitch - _state.reloadBlend * 0.55 + inspectRotX + slashX,
      inspectRotY + slashY,
      _state.slideBlend * 0.26 * sideSign + _state.recoilRoll + _state.reloadBlend * 0.28 * sideSign + inspectRotZ + slashZ
    );

    // Offhand holder (for dual daggers, energy_pistols, fists, satchel clacker)
    if (_activeOffhand) {
      _leftHolder.visible = true;
      var offX = -hipX + bobX * -0.8;
      var offY = hipY + bobY - _state.equipDrop - _state.reloadBlend * 0.2 - _state.slideBlend * 0.04;
      var offZ = hipZ + (_state.altHandToggle ? _state.recoilZ * 0.35 : _state.recoilZ * 0.95);
      var offSlash = (atkTimer > 0 && def.slot === 'melee' && _state.altHandToggle) ? -Math.sin(clamp(atkTimer * 12, 0, Math.PI)) * 0.95 : 0;
      _leftHolder.position.set(offX, offY, offZ + (offSlash ? -0.14 : 0));
      _leftHolder.rotation.set(
        (_state.altHandToggle ? _state.recoilPitch * 0.4 : _state.recoilPitch) + offSlash,
        -inspectRotY * 0.7,
        _state.slideBlend * 0.26 * sideSign - inspectRotZ * 0.7
      );
    } else {
      _leftHolder.visible = false;
    }

    // Weapon-specific procedural part animations
    if (_activeMesh && _activeMesh.userData) {
      var ud = _activeMesh.userData;

      // Bow charge pull-back & flexing string
      if (ud.bowArrow) {
        var charge = clamp(ws.bowCharge || 0, 0, 1);
        var pull = charge * 0.26;
        var tremor = charge > 0.9 ? Math.sin(_state.time * 45) * 0.004 : 0;
        ud.bowArrow.position.z = pull;
        ud.bowArrow.position.x = tremor;
        if (ud.bowStringTop && ud.bowStringBot) {
          ud.bowStringTop.position.z = 0.08 + pull * 0.5;
          ud.bowStringTop.rotation.x = -pull * 1.7;
          ud.bowStringBot.position.z = 0.08 + pull * 0.5;
          ud.bowStringBot.rotation.x = pull * 1.7;
        }
      }

      // Minigun barrel spin
      if (ud.spinGroup) {
        var spinRate = ws.spinning ? 28 : (ws.spinUp || 0) * 26;
        if (spinRate > 0.1) {
          ud.spinGroup.rotation.z += safeDt * spinRate;
        }
      }

      // Chainsaw moving teeth
      if (ud.chainTeeth) {
        var sawSpeed = (atkTimer > 0 || inputState.fireHeld || inputState.altFireHeld) ? 4.8 : 0.75;
        for (var ti = 0; ti < ud.chainTeeth.length; ti++) {
          var tooth = ud.chainTeeth[ti];
          var loopT = (tooth.userData.phase + _state.time * sawSpeed) % 1;
          // Loop along top (+0.045) and bottom (-0.055) of guide bar
          if (loopT < 0.5) {
            var u = loopT * 2;
            tooth.position.set(0, 0.044, -0.06 - u * 0.44);
          } else {
            var u2 = (loopT - 0.5) * 2;
            tooth.position.set(0, -0.058, -0.5 + u2 * 0.44);
          }
        }
      }

      // Flamethrower & Molotov pilot flame flicker
      if (ud.pilotFlame) {
        var fScale = 0.8 + Math.sin(_state.time * 32) * 0.25;
        ud.pilotFlame.scale.set(fScale, 0.9 + Math.cos(_state.time * 27) * 0.3, fScale);
      }
      if (ud.molotovFlame) {
        var mfScale = 0.85 + Math.sin(_state.time * 28) * 0.25;
        ud.molotovFlame.scale.set(mfScale, 0.9 + Math.cos(_state.time * 23) * 0.3, mfScale);
      }

      // Katana deflect aura pulse
      if (ud.katanaAura) {
        ud.katanaAura.scale.setScalar(deflectBlend > 0 ? 1.8 : 1.0);
      }

      // Exogun & Tripmine core spin
      if (ud.exoCore) {
        ud.exoCore.rotation.y += safeDt * 3.2;
        ud.exoCore.rotation.x += safeDt * 1.8;
      }
      if (ud.tripmineCore) {
        ud.tripmineCore.rotation.y += safeDt * 2.5;
      }

      // Satchel blinking LED
      if (ud.satchelLed) {
        ud.satchelLed.visible = Math.sin(_state.time * 10) > -0.2;
      }

      // Revolver cylinder & GL drum spin on recoil
      if (ud.revolverCylinder) {
        ud.revolverCylinder.rotation.z = lerp(ud.revolverCylinder.rotation.z, 0, safeDt * 10) + _state.recoilZ * 0.6;
      }
      if (ud.glDrum) {
        ud.glDrum.rotation.z += _state.recoilZ * 0.35;
      }

      // Pistol slide blowback on recoil
      if (ud.slidePart) {
        ud.slidePart.position.z = -0.06 + _state.recoilZ * 0.7;
      }

      // Shotgun pump pull on fire cooldown
      if (ud.pumpGrip && (ws.fireCooldown || 0) > 0.2) {
        ud.pumpGrip.position.z = -0.34 + Math.sin(clamp((ws.fireCooldown - 0.2) * 5, 0, Math.PI)) * 0.08;
      } else if (ud.pumpGrip) {
        ud.pumpGrip.position.z = -0.34;
      }
    }
  }

  function render(renderer) {
    if (!renderer || !_vmScene || !_vmCamera || !_vmRoot || !_vmRoot.visible) return;

    if (renderer.domElement && renderer.domElement.height > 0) {
      var w = renderer.domElement.width;
      var h = renderer.domElement.height;
      if (w !== _state.lastWidth || h !== _state.lastHeight) {
        _state.lastWidth = w;
        _state.lastHeight = h;
        _vmCamera.aspect = w / h;
        _vmCamera.updateProjectionMatrix();
      }
    }

    var prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(_vmScene, _vmCamera);
    renderer.autoClear = prevAutoClear;
  }

  Rivals.Viewmodel = {
    init: init,
    update: update,
    render: render,
    buildWeaponMesh: buildWeaponMesh,
    triggerRecoil: triggerRecoil,
    getScene: function () { return _vmScene; },
    getCamera: function () { return _vmCamera; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
