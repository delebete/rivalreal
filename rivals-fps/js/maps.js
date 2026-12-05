(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var MAP_LIST = [
    {
      id: 'arena',
      name: 'Arena',
      description: 'Symmetrical duel arena with central bridge, underpass tunnels, opposing high-ground towers, flank ramps, and 4 jump pads.'
    },
    {
      id: 'construction',
      name: 'Construction',
      description: 'Multi-story scaffolding platforms, connecting ramps, tight CQC interior rooms, and a towering crane sniper perch.'
    },
    {
      id: 'station',
      name: 'Station',
      description: 'Open mid-lane with enterable & jumpable train cars, flanking side alleys, elevated platform catwalks, and jump pads.'
    }
  ];

  var _activeMapData = null;

  function hasThree() {
    return typeof global.THREE !== 'undefined' && global.THREE !== null;
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function disposeObjectTree(root) {
    if (!root) return;
    root.traverse(function (obj) {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          for (var i = 0; i < obj.material.length; i++) {
            if (obj.material[i] && typeof obj.material[i].dispose === 'function') {
              obj.material[i].dispose();
            }
          }
        } else if (typeof obj.material.dispose === 'function') {
          obj.material.dispose();
        }
      }
    });
  }

  function createMaterialCache() {
    var cache = Object.create(null);
    return function getMat(color, opts) {
      if (!hasThree()) return null;
      opts = opts || {};
      var roughness = opts.roughness !== undefined ? opts.roughness : 0.72;
      var metalness = opts.metalness !== undefined ? opts.metalness : 0.08;
      var emissive = opts.emissive !== undefined ? opts.emissive : 0x000000;
      var emissiveIntensity = opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 0;
      var transparent = Boolean(opts.transparent);
      var opacity = opts.opacity !== undefined ? opts.opacity : 1;
      var key = [color, roughness, metalness, emissive, emissiveIntensity, transparent ? 1 : 0, opacity].join('|');
      if (!cache[key]) {
        cache[key] = new global.THREE.MeshStandardMaterial({
          color: color,
          roughness: roughness,
          metalness: metalness,
          emissive: emissive,
          emissiveIntensity: emissiveIntensity,
          transparent: transparent,
          opacity: opacity
        });
      }
      return cache[key];
    };
  }

  function createSkyDome(topColorHex, horizonColorHex, bottomColorHex) {
    if (!hasThree()) return null;
    var THREE = global.THREE;
    var geo = new THREE.SphereGeometry(230, 24, 16);
    var pos = geo.attributes.position;
    var colors = new Float32Array(pos.count * 3);
    var topCol = new THREE.Color(topColorHex);
    var horCol = new THREE.Color(horizonColorHex);
    var botCol = new THREE.Color(bottomColorHex);
    var tmp = new THREE.Color();

    for (var i = 0; i < pos.count; i++) {
      var y = pos.getY(i) / 230;
      if (y >= 0) {
        tmp.copy(horCol).lerp(topCol, Math.pow(clamp(y, 0, 1), 0.7));
      } else {
        tmp.copy(horCol).lerp(botCol, clamp(-y * 2.5, 0, 1));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    var mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'skyDome';
    return mesh;
  }

  function createWedgeGeometry(minX, maxX, minZ, maxZ, yLow, yHigh, dir, thickness) {
    var THREE = global.THREE;
    var isElevated = yLow > 0.01;
    var thick = thickness !== undefined ? thickness : (isElevated ? 0.5 : (yHigh - yLow));

    function getTopY(x, z) {
      if (dir === 'px') return x >= maxX - 1e-4 ? yHigh : yLow;
      if (dir === 'nx') return x <= minX + 1e-4 ? yHigh : yLow;
      if (dir === 'pz') return z >= maxZ - 1e-4 ? yHigh : yLow;
      return z <= minZ + 1e-4 ? yHigh : yLow;
    }

    function getBotY(x, z) {
      if (!isElevated) return 0;
      return Math.max(0, getTopY(x, z) - thick);
    }

    // 8 corners of the distorted prism:
    // bottom: 0=(minX,minZ), 1=(maxX,minZ), 2=(maxX,maxZ), 3=(minX,maxZ)
    // top:    4=(minX,minZ), 5=(maxX,minZ), 6=(maxX,maxZ), 7=(minX,maxZ)
    var p = [
      [minX, getBotY(minX, minZ), minZ],
      [maxX, getBotY(maxX, minZ), minZ],
      [maxX, getBotY(maxX, maxZ), maxZ],
      [minX, getBotY(minX, maxZ), maxZ],
      [minX, getTopY(minX, minZ), minZ],
      [maxX, getTopY(maxX, minZ), minZ],
      [maxX, getTopY(maxX, maxZ), maxZ],
      [minX, getTopY(minX, maxZ), maxZ]
    ];

    var positions = [];
    function pushTri(a, b, c) {
      positions.push(
        p[a][0], p[a][1], p[a][2],
        p[b][0], p[b][1], p[b][2],
        p[c][0], p[c][1], p[c][2]
      );
    }
    function pushQuad(a, b, c, d) {
      pushTri(a, b, c);
      pushTri(a, c, d);
    }

    // Top slope (+Y outward)
    pushQuad(4, 7, 6, 5);
    // Bottom (-Y outward)
    pushQuad(0, 1, 2, 3);
    // -Z face
    pushQuad(0, 4, 5, 1);
    // +Z face
    pushQuad(3, 2, 6, 7);
    // -X face
    pushQuad(0, 3, 7, 4);
    // +X face
    pushQuad(1, 5, 6, 2);

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  function createContext(mapId, scene, shadowQuality) {
    var shadowMode = shadowQuality === 'off' || shadowQuality === 'low' || shadowQuality === 'high'
      ? shadowQuality
      : 'high';
    var castShadows = shadowMode !== 'off';
    var THREE = hasThree() ? global.THREE : null;
    var group = THREE ? new THREE.Group() : null;
    if (group) group.name = 'map_' + mapId;
    var dynamicGroup = THREE ? new THREE.Group() : null;
    if (dynamicGroup && group) {
      dynamicGroup.name = 'dynamicEntities';
      group.add(dynamicGroup);
    }

    var getMat = createMaterialCache();
    var colliders = [];
    var ramps = [];
    var jumpPads = [];
    var waypoints = [];

    function addBox(minX, minY, minZ, maxX, maxY, maxZ, color, tag, matOpts) {
      var w = maxX - minX;
      var h = maxY - minY;
      var d = maxZ - minZ;
      if (w <= 0 || h <= 0 || d <= 0) return null;

      colliders.push({
        minX: minX,
        minY: minY,
        minZ: minZ,
        maxX: maxX,
        maxY: maxY,
        maxZ: maxZ,
        tag: tag || 'solid'
      });

      if (!THREE || !group) return null;
      var geo = new THREE.BoxGeometry(w, h, d);
      var mat = getMat(color, matOpts);
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
      mesh.castShadow = castShadows && tag !== 'floor';
      mesh.receiveShadow = castShadows;
      group.add(mesh);
      return mesh;
    }

    function addVisualBox(minX, minY, minZ, maxX, maxY, maxZ, color, matOpts) {
      if (!THREE || !group) return null;
      var w = maxX - minX;
      var h = maxY - minY;
      var d = maxZ - minZ;
      if (w <= 0 || h <= 0 || d <= 0) return null;
      var geo = new THREE.BoxGeometry(w, h, d);
      var mat = getMat(color, matOpts);
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
      mesh.castShadow = castShadows;
      mesh.receiveShadow = castShadows;
      group.add(mesh);
      return mesh;
    }

    function addRamp(minX, maxX, minZ, maxZ, yLow, yHigh, dir, color, thickness) {
      var isElevated = yLow > 0.01;
      var thick = thickness !== undefined ? thickness : (isElevated ? 0.5 : (yHigh - yLow));
      ramps.push({
        minX: minX,
        maxX: maxX,
        minZ: minZ,
        maxZ: maxZ,
        yLow: yLow,
        yHigh: yHigh,
        dir: dir,
        thickness: thick,
        solidToGround: !isElevated
      });

      if (!THREE || !group) return null;
      var geo = createWedgeGeometry(minX, maxX, minZ, maxZ, yLow, yHigh, dir, thick);
      var mat = getMat(color || 0x8d99ae, { roughness: 0.68, metalness: 0.08 });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadows;
      mesh.receiveShadow = castShadows;
      group.add(mesh);

      // Visual stripe arrows along ramp center
      var cx = (minX + maxX) * 0.5;
      var cz = (minZ + maxZ) * 0.5;
      var midY = (yLow + yHigh) * 0.5 + 0.04;
      var stripeLen = (dir === 'px' || dir === 'nx') ? (maxX - minX) * 0.72 : (maxZ - minZ) * 0.72;
      var rise = yHigh - yLow;
      var run = (dir === 'px' || dir === 'nx') ? (maxX - minX) : (maxZ - minZ);
      var slopeAngle = Math.atan2(rise, run);
      var stripeGeo = (dir === 'px' || dir === 'nx')
        ? new THREE.BoxGeometry(stripeLen, 0.04, 0.36)
        : new THREE.BoxGeometry(0.36, 0.04, stripeLen);
      var stripeMat = getMat(0xffd166, { roughness: 0.4, emissive: 0xffb703, emissiveIntensity: 0.18 });
      var stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(cx, midY, cz);
      if (dir === 'px') stripe.rotation.z = slopeAngle;
      else if (dir === 'nx') stripe.rotation.z = -slopeAngle;
      else if (dir === 'pz') stripe.rotation.x = -slopeAngle;
      else if (dir === 'nz') stripe.rotation.x = slopeAngle;
      group.add(stripe);

      return mesh;
    }

    function addJumpPad(x, y, z, radius, vy, hBoost, accentColor) {
      var r = radius || 1.5;
      var padData = {
        x: x,
        y: y,
        z: z,
        radius: r,
        vy: vy || 16.5,
        hBoost: hBoost !== undefined ? hBoost : 6.0,
        mesh: null,
        ringMesh: null
      };

      if (THREE && group) {
        var padGroup = new THREE.Group();
        padGroup.position.set(x, y, z);

        var baseMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r * 1.1, 0.18, 12),
          getMat(0x2b2d42, { roughness: 0.5, metalness: 0.35 })
        );
        baseMesh.position.y = 0.09;
        baseMesh.receiveShadow = castShadows;
        padGroup.add(baseMesh);

        var coreColor = accentColor || 0x00f5d4;
        var coreMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.22, 12),
          getMat(coreColor, {
            roughness: 0.25,
            metalness: 0.1,
            emissive: coreColor,
            emissiveIntensity: 0.65
          })
        );
        coreMesh.position.y = 0.11;
        padGroup.add(coreMesh);

        var ringMesh = new THREE.Mesh(
          new THREE.TorusGeometry(r * 0.78, 0.06, 8, 20),
          getMat(0xffffff, {
            emissive: coreColor,
            emissiveIntensity: 0.8,
            transparent: true,
            opacity: 0.75
          })
        );
        ringMesh.rotation.x = Math.PI * 0.5;
        ringMesh.position.y = 0.38;
        padGroup.add(ringMesh);

        group.add(padGroup);
        padData.mesh = padGroup;
        padData.ringMesh = ringMesh;
      }

      jumpPads.push(padData);
      return padData;
    }

    function addWaypoints(pts) {
      for (var i = 0; i < pts.length; i++) {
        waypoints.push({
          x: pts[i][0],
          y: pts[i][1],
          z: pts[i][2],
          neighbors: []
        });
      }
    }

    function connect(pairs) {
      for (var i = 0; i < pairs.length; i++) {
        var a = pairs[i][0];
        var b = pairs[i][1];
        var oneWay = Boolean(pairs[i][2]);
        if (a < 0 || a >= waypoints.length || b < 0 || b >= waypoints.length || a === b) continue;
        if (waypoints[a].neighbors.indexOf(b) === -1) {
          waypoints[a].neighbors.push(b);
        }
        if (!oneWay && waypoints[b].neighbors.indexOf(a) === -1) {
          waypoints[b].neighbors.push(a);
        }
      }
    }

    function setupLighting(cfg) {
      if (!THREE || !group) return { sunLight: null };
      if (scene) {
        scene.background = new THREE.Color(cfg.bgColor);
        scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
      }

      var sky = createSkyDome(cfg.skyTop, cfg.skyHorizon, cfg.skyBottom);
      if (sky) group.add(sky);

      var hemi = new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity || 0.78);
      hemi.position.set(0, 60, 0);
      group.add(hemi);

      var ambient = new THREE.AmbientLight(0xffffff, 0.24);
      group.add(ambient);

      var sun = new THREE.DirectionalLight(cfg.sunColor || 0xfff6e5, cfg.sunIntensity || 1.15);
      sun.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);
      sun.castShadow = castShadows;
      if (castShadows) {
        var res = shadowMode === 'low' ? 1024 : 2048;
        sun.shadow.mapSize.set(res, res);
        sun.shadow.camera.near = 2;
        sun.shadow.camera.far = 175;
        sun.shadow.camera.left = -62;
        sun.shadow.camera.right = 62;
        sun.shadow.camera.top = 62;
        sun.shadow.camera.bottom = -62;
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.025;
      }
      group.add(sun);

      return { sunLight: sun };
    }

    function createHazardRing(maxRadius) {
      if (!THREE || !group) return null;
      var ringGroup = new THREE.Group();
      ringGroup.name = 'hazardRing';

      var cylGeo = new THREE.CylinderGeometry(1, 1, 44, 48, 1, true);
      var cylMat = new THREE.MeshBasicMaterial({
        color: 0xff2a5f,
        transparent: true,
        opacity: 0.26,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      var wall = new THREE.Mesh(cylGeo, cylMat);
      wall.position.y = 20;
      ringGroup.add(wall);

      var baseGeo = new THREE.RingGeometry(0.97, 1.0, 48);
      var baseMat = new THREE.MeshBasicMaterial({
        color: 0xff5478,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      var baseRing = new THREE.Mesh(baseGeo, baseMat);
      baseRing.rotation.x = -Math.PI * 0.5;
      baseRing.position.y = 0.08;
      ringGroup.add(baseRing);

      ringGroup.scale.set(maxRadius, 1, maxRadius);
      ringGroup.visible = false;
      group.add(ringGroup);
      return ringGroup;
    }

    return {
      group: group,
      dynamicGroup: dynamicGroup,
      colliders: colliders,
      ramps: ramps,
      jumpPads: jumpPads,
      waypoints: waypoints,
      getMat: getMat,
      addBox: addBox,
      addVisualBox: addVisualBox,
      addRamp: addRamp,
      addJumpPad: addJumpPad,
      addWaypoints: addWaypoints,
      connect: connect,
      setupLighting: setupLighting,
      createHazardRing: createHazardRing
    };
  }

  function addPerimeterWalls(ctx, minX, maxX, minZ, maxZ, wallH, wallColor) {
    var t = 1.5;
    // South (+Z, Blue) & North (-Z, Red)
    ctx.addBox(minX - t, -2, maxZ, maxX + t, wallH, maxZ + t, wallColor, 'boundary');
    ctx.addBox(minX - t, -2, minZ - t, maxX + t, wallH, minZ, wallColor, 'boundary');
    // West (-X) & East (+X)
    ctx.addBox(minX - t, -2, minZ, minX, wallH, maxZ, wallColor, 'boundary');
    ctx.addBox(maxX, -2, minZ, maxX + t, wallH, maxZ, wallColor, 'boundary');

    // Team-colored neon trim stripes on Blue (+Z) and Red (-Z) end walls
    ctx.addVisualBox(minX + 2, 2.2, maxZ - 0.14, maxX - 2, 2.55, maxZ, 0x3a86ff, {
      emissive: 0x3a86ff,
      emissiveIntensity: 0.45
    });
    ctx.addVisualBox(minX + 2, 2.2, minZ, maxX - 2, 2.55, minZ + 0.14, 0xef476f, {
      emissive: 0xef476f,
      emissiveIntensity: 0.45
    });
  }

  function buildArenaMap(ctx) {
    var bounds = { minX: -36, maxX: 36, minZ: -46, maxZ: 46, maxRadius: 52 };
    var lightInfo = ctx.setupLighting({
      bgColor: 0x8ecae6,
      fogColor: 0xa8dadc,
      fogDensity: 0.005,
      skyTop: 0x1d4ed8,
      skyHorizon: 0xbae6fd,
      skyBottom: 0x64748b,
      hemiSky: 0xdbeafe,
      hemiGround: 0x475569,
      hemiIntensity: 0.85,
      sunColor: 0xfff5dc,
      sunIntensity: 1.2,
      sunPos: [34, 58, 28]
    });

    // Main arena floor
    ctx.addBox(-36, -2, -46, 36, 0, 46, 0xd8e0e8, 'floor', { roughness: 0.85, metalness: 0.04 });
    // Center tactical floor inlay strips (visual)
    ctx.addVisualBox(-34, 0.01, -0.35, 34, 0.03, 0.35, 0xf59e0b, { roughness: 0.5 });
    ctx.addVisualBox(-12, 0.01, 28, 12, 0.03, 28.5, 0x3a86ff, { roughness: 0.5 });
    ctx.addVisualBox(-12, 0.01, -28.5, 12, 0.03, -28, 0xef476f, { roughness: 0.5 });

    addPerimeterWalls(ctx, -36, 36, -46, 46, 8, 0x334155);

    // Central Bridge (y = 4.0) with open underpass beneath
    ctx.addBox(-10, 3.4, -7.5, 10, 4.0, 7.5, 0xe2e8f0, 'bridge', { roughness: 0.65 });
    // Bridge support corner piers
    ctx.addBox(-9.8, 0, -7.3, -8.4, 3.4, -5.9, 0x475569, 'pillar');
    ctx.addBox(8.4, 0, -7.3, 9.8, 3.4, -5.9, 0x475569, 'pillar');
    ctx.addBox(-9.8, 0, 5.9, -8.4, 3.4, 7.3, 0x475569, 'pillar');
    ctx.addBox(8.4, 0, 5.9, 9.8, 3.4, 7.3, 0x475569, 'pillar');

    // Underpass center support & CQC cover
    ctx.addBox(-1.6, 0, -1.6, 1.6, 3.4, 1.6, 0xf97316, 'pillar');
    ctx.addBox(-6.2, 0, -1.1, -4.0, 1.25, 1.1, 0x64748b, 'cover');
    ctx.addBox(4.0, 0, -1.1, 6.2, 1.25, 1.1, 0x64748b, 'cover');

    // Bridge top parapets (split for peek & jump-over gap in middle)
    ctx.addBox(-9.5, 4.0, -7.4, -2.5, 5.0, -6.7, 0xef476f, 'cover');
    ctx.addBox(2.5, 4.0, -7.4, 9.5, 5.0, -6.7, 0xef476f, 'cover');
    ctx.addBox(-9.5, 4.0, 6.7, -2.5, 5.0, 7.4, 0x3a86ff, 'cover');
    ctx.addBox(2.5, 4.0, 6.7, 9.5, 5.0, 7.4, 0x3a86ff, 'cover');

    // East & West Bridge Ramps
    ctx.addRamp(-20, -10, -3.4, 3.4, 0, 4.0, 'px', 0x94a3b8);
    ctx.addRamp(10, 20, -3.4, 3.4, 0, 4.0, 'nx', 0x94a3b8);

    // Opposing West High-Ground Tower (y = 5.1)
    ctx.addBox(-32, 4.5, -5, -22, 5.1, 5, 0xcbd5e1, 'tower');
    ctx.addBox(-31.8, 0, -4.8, -30.6, 4.5, -3.6, 0x475569, 'pillar');
    ctx.addBox(-23.4, 0, -4.8, -22.2, 4.5, -3.6, 0x475569, 'pillar');
    ctx.addBox(-31.8, 0, 3.6, -30.6, 4.5, 4.8, 0x475569, 'pillar');
    ctx.addBox(-23.4, 0, 3.6, -22.2, 4.5, 4.8, 0x475569, 'pillar');
    // West tower battlements
    ctx.addBox(-22.7, 5.1, -4.6, -22.0, 6.15, -1.6, 0xf97316, 'cover');
    ctx.addBox(-22.7, 5.1, 1.6, -22.0, 6.15, 4.6, 0xf97316, 'cover');

    // Opposing East High-Ground Tower (y = 5.1)
    ctx.addBox(22, 4.5, -5, 32, 5.1, 5, 0xcbd5e1, 'tower');
    ctx.addBox(30.6, 0, -4.8, 31.8, 4.5, -3.6, 0x475569, 'pillar');
    ctx.addBox(22.2, 0, -4.8, 23.4, 4.5, -3.6, 0x475569, 'pillar');
    ctx.addBox(30.6, 0, 3.6, 31.8, 4.5, 4.8, 0x475569, 'pillar');
    ctx.addBox(22.2, 0, 3.6, 23.4, 4.5, 4.8, 0x475569, 'pillar');
    // East tower battlements
    ctx.addBox(22.0, 5.1, -4.6, 22.7, 6.15, -1.6, 0xf97316, 'cover');
    ctx.addBox(22.0, 5.1, 1.6, 22.7, 6.15, 4.6, 0xf97316, 'cover');

    // Tower Flank Ramps (mirrored on Blue +Z and Red -Z)
    ctx.addRamp(-31, -23, 5, 17, 0, 5.1, 'nz', 0x94a3b8);
    ctx.addRamp(-31, -23, -17, -5, 0, 5.1, 'pz', 0x94a3b8);
    ctx.addRamp(23, 31, 5, 17, 0, 5.1, 'nz', 0x94a3b8);
    ctx.addRamp(23, 31, -17, -5, 0, 5.1, 'pz', 0x94a3b8);

    // Symmetrical Blue (+Z) & Red (-Z) Courtyard & Spawn Cover
    // Mid-courtyard center barriers
    ctx.addBox(-4.2, 0, 23.5, 4.2, 1.85, 25.0, 0x3a86ff, 'cover');
    ctx.addBox(-4.2, 0, -25.0, 4.2, 1.85, -23.5, 0xef476f, 'cover');
    // Chest-high angled lane cover crates
    ctx.addBox(-11.5, 0, 14.5, -8.0, 1.45, 16.5, 0xf97316, 'cover');
    ctx.addBox(8.0, 0, 14.5, 11.5, 1.45, 16.5, 0xf97316, 'cover');
    ctx.addBox(-11.5, 0, -16.5, -8.0, 1.45, -14.5, 0xf97316, 'cover');
    ctx.addBox(8.0, 0, -16.5, 11.5, 1.45, -14.5, 0xf97316, 'cover');
    // Tall flank pillars
    ctx.addBox(-15.5, 0, 9.0, -13.0, 3.2, 11.5, 0x475569, 'cover');
    ctx.addBox(13.0, 0, 9.0, 15.5, 3.2, 11.5, 0x475569, 'cover');
    ctx.addBox(-15.5, 0, -11.5, -13.0, 3.2, -9.0, 0x475569, 'cover');
    ctx.addBox(13.0, 0, -11.5, 15.5, 3.2, -9.0, 0x475569, 'cover');
    // Spawn protection shields
    ctx.addBox(-9.5, 0, 32.5, -4.5, 2.3, 33.8, 0x2563eb, 'cover');
    ctx.addBox(4.5, 0, 32.5, 9.5, 2.3, 33.8, 0x2563eb, 'cover');
    ctx.addBox(-9.5, 0, -33.8, -4.5, 2.3, -32.5, 0xdc2626, 'cover');
    ctx.addBox(4.5, 0, -33.8, 9.5, 2.3, -32.5, 0xdc2626, 'cover');

    // 4 Jump Pads (vy^2 / 60 >= 6.0m apex to clear 5.1m towers cleanly)
    ctx.addJumpPad(-16, 0, 22, 1.5, 19.0, 6.5, 0x00f5d4);
    ctx.addJumpPad(16, 0, 22, 1.5, 19.0, 6.5, 0x00f5d4);
    ctx.addJumpPad(-16, 0, -22, 1.5, 19.0, 6.5, 0x00f5d4);
    ctx.addJumpPad(16, 0, -22, 1.5, 19.0, 6.5, 0x00f5d4);

    // Waypoint Graph (30 connected nodes)
    ctx.addWaypoints([
      [0, 0, 38],       // 0 Blue spawn center
      [-12, 0, 36],     // 1 Blue left
      [12, 0, 36],      // 2 Blue right
      [0, 0, 28],       // 3 Blue mid behind bunker
      [-16, 0, 22],     // 4 Blue West jump pad
      [16, 0, 22],      // 5 Blue East jump pad
      [-27, 0, 20],     // 6 Blue West ramp foot
      [27, 0, 20],      // 7 Blue East ramp foot
      [-6, 0, 16],      // 8 Blue mid-left
      [6, 0, 16],       // 9 Blue mid-right
      [-22, 0, 0],      // 10 West bridge ramp foot
      [22, 0, 0],       // 11 East bridge ramp foot
      [-5, 0, 4],       // 12 Underpass South-West
      [5, 0, 4],        // 13 Underpass South-East
      [-5, 0, -4],      // 14 Underpass North-West
      [5, 0, -4],       // 15 Underpass North-East
      [0, 4.0, 0],      // 16 Central Bridge top center
      [-7, 4.0, 0],     // 17 Central Bridge top West
      [7, 4.0, 0],      // 18 Central Bridge top East
      [-27, 5.1, 0],    // 19 West Tower top
      [27, 5.1, 0],     // 20 East Tower top
      [-6, 0, -16],     // 21 Red mid-left
      [6, 0, -16],      // 22 Red mid-right
      [-27, 0, -20],    // 23 Red West ramp foot
      [27, 0, -20],     // 24 Red East ramp foot
      [-16, 0, -22],    // 25 Red West jump pad
      [16, 0, -22],     // 26 Red East jump pad
      [0, 0, -28],      // 27 Red mid behind bunker
      [-12, 0, -36],    // 28 Red left
      [12, 0, -36],     // 29 Red right
      [0, 0, -38]       // 30 Red spawn center
    ]);

    ctx.connect([
      [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [1, 4], [2, 5],
      [3, 8], [3, 9], [4, 6], [4, 8], [5, 7], [5, 9],
      [6, 19], [7, 20], // Tower ramps
      [8, 12], [9, 13], [8, 10], [9, 11], [4, 10], [5, 11],
      [10, 17], [11, 18], [17, 16], [18, 16], // Bridge ramps & deck
      [12, 13], [12, 14], [13, 15], [14, 15], // Underpass loop
      [14, 21], [15, 22], [10, 21], [11, 22], [21, 25], [22, 26],
      [21, 27], [22, 27], [23, 19], [24, 20], [23, 25], [24, 26],
      [25, 28], [26, 29], [27, 28], [27, 29], [27, 30], [28, 30], [29, 30],
      // Jump pad aerial shortcuts (one-way)
      [4, 17, true], [4, 19, true], [5, 18, true], [5, 20, true],
      [25, 17, true], [25, 19, true], [26, 18, true], [26, 20, true]
    ]);

    var spawns = {
      blue: [
        { x: -6, y: 0, z: 39, yaw: 0 },
        { x: -2, y: 0, z: 40, yaw: 0 },
        { x: 2, y: 0, z: 40, yaw: 0 },
        { x: 6, y: 0, z: 39, yaw: 0 }
      ],
      red: [
        { x: -6, y: 0, z: -39, yaw: Math.PI },
        { x: -2, y: 0, z: -40, yaw: Math.PI },
        { x: 2, y: 0, z: -40, yaw: Math.PI },
        { x: 6, y: 0, z: -39, yaw: Math.PI }
      ]
    };

    var hazardRingMesh = ctx.createHazardRing(bounds.maxRadius);

    return {
      bounds: bounds,
      spawns: spawns,
      hazardRingMesh: hazardRingMesh,
      sunLight: lightInfo.sunLight
    };
  }

  function buildConstructionMap(ctx) {
    var bounds = { minX: -38, maxX: 38, minZ: -46, maxZ: 46, maxRadius: 54 };
    var lightInfo = ctx.setupLighting({
      bgColor: 0xf4d58d,
      fogColor: 0xe6ccb2,
      fogDensity: 0.0045,
      skyTop: 0x0284c7,
      skyHorizon: 0xfde68a,
      skyBottom: 0x78716c,
      hemiSky: 0xfef3c7,
      hemiGround: 0x57534e,
      hemiIntensity: 0.85,
      sunColor: 0xffe8b8,
      sunIntensity: 1.25,
      sunPos: [-38, 62, 24]
    });

    // Concrete foundation floor
    ctx.addBox(-38, -2, -46, 38, 0, 46, 0xc7c4bc, 'floor', { roughness: 0.9, metalness: 0.03 });
    ctx.addVisualBox(-35, 0.01, -0.3, 35, 0.03, 0.3, 0xf59e0b, { roughness: 0.5 });

    addPerimeterWalls(ctx, -38, 38, -46, 46, 8, 0x44403c);

    // Central 2-Story CQC Interior Building (X: -10..10, Z: -9..9, roof top at y=3.9)
    // Exterior concrete walls with 4m doorways on all 4 sides
    ctx.addBox(-10, 0, -9, -2.5, 3.4, -8.4, 0x9ca3af, 'wall');
    ctx.addBox(2.5, 0, -9, 10, 3.4, -8.4, 0x9ca3af, 'wall');
    ctx.addBox(-10, 0, 8.4, -2.5, 3.4, 9, 0x9ca3af, 'wall');
    ctx.addBox(2.5, 0, 8.4, 10, 3.4, 9, 0x9ca3af, 'wall');
    ctx.addBox(-10, 0, -8.4, -9.4, 3.4, -2.2, 0x9ca3af, 'wall');
    ctx.addBox(-10, 0, 2.2, -9.4, 3.4, 8.4, 0x9ca3af, 'wall');
    ctx.addBox(9.4, 0, -8.4, 10, 3.4, -2.2, 0x9ca3af, 'wall');
    ctx.addBox(9.4, 0, 2.2, 10, 3.4, 8.4, 0x9ca3af, 'wall');
    // Interior CQC partition wall with center doorway + crates
    ctx.addBox(-0.35, 0, -6.2, 0.35, 3.4, -1.8, 0x6b7280, 'wall');
    ctx.addBox(-0.35, 0, 1.8, 0.35, 3.4, 6.2, 0x6b7280, 'wall');
    ctx.addBox(-6.0, 0, -4.5, -4.2, 1.25, -2.8, 0xd97706, 'cover');
    ctx.addBox(4.2, 0, 2.8, 6.0, 1.25, 4.5, 0xd97706, 'cover');

    // Central Building 2nd Floor Deck (y = 3.9)
    ctx.addBox(-10.5, 3.4, -9.5, 10.5, 3.9, 9.5, 0xd6d3d1, 'deck');
    // 2nd Floor partial parapet cover
    ctx.addBox(-9.5, 3.9, -9.4, -3.5, 4.85, -8.9, 0xf59e0b, 'cover');
    ctx.addBox(3.5, 3.9, -9.4, 9.5, 4.85, -8.9, 0xf59e0b, 'cover');
    ctx.addBox(-9.5, 3.9, 8.9, -3.5, 4.85, 9.4, 0xf59e0b, 'cover');
    ctx.addBox(3.5, 3.9, 8.9, 9.5, 4.85, 9.4, 0xf59e0b, 'cover');
    ctx.addBox(-2.0, 3.9, -1.4, 2.0, 5.1, 1.4, 0xe76f51, 'cover');

    // West Scaffolding Tower (Level 2 y=3.9, Level 3 y=7.4)
    ctx.addBox(-28, 3.4, -13, -16, 3.9, 13, 0xe9c46a, 'scaffold');
    // Scaffolding steel supports
    ctx.addBox(-27.8, 0, -12.8, -27.0, 3.4, -12.0, 0xe76f51, 'pillar');
    ctx.addBox(-16.8, 0, -12.8, -16.0, 3.4, -12.0, 0xe76f51, 'pillar');
    ctx.addBox(-27.8, 0, 12.0, -27.0, 3.4, 12.8, 0xe76f51, 'pillar');
    ctx.addBox(-16.8, 0, 12.0, -16.0, 3.4, 12.8, 0xe76f51, 'pillar');
    // Catwalk connecting West L2 to Central L2
    ctx.addBox(-16, 3.4, -3.0, -10.5, 3.9, 3.0, 0xf4a261, 'bridge');
    // Ground -> West L2 Ramps
    ctx.addRamp(-25, -19, 13, 23, 0, 3.9, 'nz', 0xd97706);
    ctx.addRamp(-25, -19, -23, -13, 0, 3.9, 'pz', 0xd97706);
    // West L3 Deck (y = 7.4) + L2->L3 Ramp
    ctx.addBox(-28, 6.9, -7, -18, 7.4, 7, 0xe9c46a, 'scaffold');
    ctx.addBox(-27.8, 3.9, -6.8, -27.1, 6.9, -6.1, 0xe76f51, 'pillar');
    ctx.addBox(-18.7, 3.9, -6.8, -18.0, 6.9, -6.1, 0xe76f51, 'pillar');
    ctx.addBox(-27.8, 3.9, 6.1, -27.1, 6.9, 6.8, 0xe76f51, 'pillar');
    ctx.addBox(-18.7, 3.9, 6.1, -18.0, 6.9, 6.8, 0xe76f51, 'pillar');
    ctx.addRamp(-26, -20, 7, 13, 3.9, 7.4, 'nz', 0xf4a261, 0.5);

    // East Scaffolding Tower (Level 2 y=3.9, Level 3 y=7.4)
    ctx.addBox(16, 3.4, -13, 28, 3.9, 13, 0xe9c46a, 'scaffold');
    ctx.addBox(27.0, 0, -12.8, 27.8, 3.4, -12.0, 0xe76f51, 'pillar');
    ctx.addBox(16.0, 0, -12.8, 16.8, 3.4, -12.0, 0xe76f51, 'pillar');
    ctx.addBox(27.0, 0, 12.0, 27.8, 3.4, 12.8, 0xe76f51, 'pillar');
    ctx.addBox(16.0, 0, 12.0, 16.8, 3.4, 12.8, 0xe76f51, 'pillar');
    // Catwalk connecting East L2 to Central L2
    ctx.addBox(10.5, 3.4, -3.0, 16, 3.9, 3.0, 0xf4a261, 'bridge');
    // Ground -> East L2 Ramps
    ctx.addRamp(19, 25, 13, 23, 0, 3.9, 'nz', 0xd97706);
    ctx.addRamp(19, 25, -23, -13, 0, 3.9, 'pz', 0xd97706);
    // East L3 Deck (y = 7.4) + L2->L3 Ramp
    ctx.addBox(18, 6.9, -7, 28, 7.4, 7, 0xe9c46a, 'scaffold');
    ctx.addBox(27.1, 3.9, -6.8, 27.8, 6.9, -6.1, 0xe76f51, 'pillar');
    ctx.addBox(18.0, 3.9, -6.8, 18.7, 6.9, -6.1, 0xe76f51, 'pillar');
    ctx.addBox(27.1, 3.9, 6.1, 27.8, 6.9, 6.8, 0xe76f51, 'pillar');
    ctx.addBox(18.0, 3.9, 6.1, 18.7, 6.9, 6.8, 0xe76f51, 'pillar');
    ctx.addRamp(20, 26, -13, -7, 3.9, 7.4, 'pz', 0xf4a261, 0.5);

    // High Level 3 Overhead Catwalk connecting West L3 and East L3 (y = 7.4)
    ctx.addBox(-18, 6.9, -2.2, 18, 7.4, 2.2, 0xf59e0b, 'bridge');

    // High Crane Sniper Perch (West side, y = 10.6)
    // Crane structural mast & visual overhead jib boom
    ctx.addBox(-36.5, 0, -1.8, -34.2, 14.2, 1.8, 0xffb703, 'crane');
    ctx.addVisualBox(-37.5, 13.5, -1.3, -8.0, 14.5, 1.3, 0xfbbf24, { metalness: 0.25 });
    // Crane Sniper Perch Platform (y = 10.6)
    ctx.addBox(-34.2, 10.1, -4.5, -29.0, 10.6, 4.5, 0xfbbf24, 'crane');
    ctx.addBox(-29.5, 10.6, -4.3, -29.0, 11.55, -1.6, 0xe76f51, 'cover');
    ctx.addBox(-29.5, 10.6, 1.6, -29.0, 11.55, 4.3, 0xe76f51, 'cover');
    // Ramp from West L3 (y=7.4) up to Crane Perch (y=10.6)
    ctx.addRamp(-29.0, -24.0, -3.5, 3.5, 7.4, 10.6, 'nx', 0xfbbf24, 0.5);

    // Yard Shipping Containers & Spawn Cover
    ctx.addBox(-14, 0, 26, -8, 2.6, 29, 0x2563eb, 'container');
    ctx.addBox(8, 0, 26, 14, 2.6, 29, 0x0ea5e9, 'container');
    ctx.addBox(-14, 0, -29, -8, 2.6, -26, 0xdc2626, 'container');
    ctx.addBox(8, 0, -29, 14, 2.6, -26, 0xf97316, 'container');
    // Concrete Jersey spawn barriers
    ctx.addBox(-4.5, 0, 33.5, 4.5, 1.4, 34.8, 0x78716c, 'cover');
    ctx.addBox(-4.5, 0, -34.8, 4.5, 1.4, -33.5, 0x78716c, 'cover');

    // 4 Jump Pads (Blue/Red mid yard -> L2, L2 Crane booster -> 10.6m perch, East L2 booster -> L3)
    ctx.addJumpPad(-14, 0, 20, 1.5, 17.5, 6.0, 0x00f5d4);
    ctx.addJumpPad(14, 0, -20, 1.5, 17.5, 6.0, 0x00f5d4);
    ctx.addJumpPad(-26, 3.9, -10, 1.4, 21.5, 6.0, 0xffb703);
    ctx.addJumpPad(26, 3.9, 10, 1.4, 17.5, 5.5, 0xffb703);

    // Waypoint Graph (32 connected nodes)
    ctx.addWaypoints([
      [0, 0, 39],       // 0 Blue spawn
      [-12, 0, 34],     // 1 Blue West yard
      [12, 0, 34],      // 2 Blue East yard
      [0, 0, 22],       // 3 Blue mid approach
      [-14, 0, 20],     // 4 Blue jump pad
      [-22, 0, 25],     // 5 Blue West ramp foot
      [22, 0, 25],      // 6 Blue East ramp foot
      [-5, 0, 4],       // 7 CQC interior South-West
      [5, 0, 4],        // 8 CQC interior South-East
      [-5, 0, -4],      // 9 CQC interior North-West
      [5, 0, -4],       // 10 CQC interior North-East
      [0, 3.9, 6],      // 11 Central L2 South
      [0, 3.9, -6],     // 12 Central L2 North
      [-22, 3.9, 0],    // 13 West L2 center
      [22, 3.9, 0],     // 14 East L2 center
      [-26, 3.9, -10],  // 15 West L2 jump pad
      [26, 3.9, 10],    // 16 East L2 jump pad
      [-22, 7.4, 0],    // 17 West L3 center
      [22, 7.4, 0],     // 18 East L3 center
      [0, 7.4, 0],      // 19 L3 high catwalk center
      [-31, 10.6, 0],   // 20 Crane Sniper Perch
      [-22, 0, -25],    // 21 Red West ramp foot
      [22, 0, -25],     // 22 Red East ramp foot
      [14, 0, -20],     // 23 Red jump pad
      [0, 0, -22],      // 24 Red mid approach
      [-12, 0, -34],    // 25 Red West yard
      [12, 0, -34],     // 26 Red East yard
      [0, 0, -39]       // 27 Red spawn
    ]);

    ctx.connect([
      [0, 1], [0, 2], [1, 3], [2, 3], [1, 5], [2, 6], [3, 4], [4, 5],
      [3, 7], [3, 8], [7, 8], [7, 9], [8, 10], [9, 10],
      [9, 24], [10, 24], [10, 23],
      [5, 13], [21, 13], [6, 14], [22, 14], // Ground->L2 ramps
      [13, 11], [13, 12], [14, 11], [14, 12], [11, 12], // L2 catwalks
      [13, 15], [14, 16],
      [13, 17], [14, 18], // L2->L3 ramps
      [17, 19], [18, 19], // L3 catwalk
      [17, 20], // L3->Crane ramp
      [24, 25], [24, 26], [21, 25], [22, 26], [25, 27], [26, 27],
      // Jump pad one-way aerial connections
      [4, 11, true], [4, 13, true], [23, 12, true], [23, 14, true],
      [15, 20, true], [16, 18, true]
    ]);

    var spawns = {
      blue: [
        { x: -7, y: 0, z: 40, yaw: 0 },
        { x: -2.5, y: 0, z: 41, yaw: 0 },
        { x: 2.5, y: 0, z: 41, yaw: 0 },
        { x: 7, y: 0, z: 40, yaw: 0 }
      ],
      red: [
        { x: -7, y: 0, z: -40, yaw: Math.PI },
        { x: -2.5, y: 0, z: -41, yaw: Math.PI },
        { x: 2.5, y: 0, z: -41, yaw: Math.PI },
        { x: 7, y: 0, z: -40, yaw: Math.PI }
      ]
    };

    var hazardRingMesh = ctx.createHazardRing(bounds.maxRadius);

    return {
      bounds: bounds,
      spawns: spawns,
      hazardRingMesh: hazardRingMesh,
      sunLight: lightInfo.sunLight
    };
  }

  function buildTrainCar(ctx, minX, maxX, minZ, maxZ, bodyColor, trimColor, rampFromDir) {
    // Enterable & jumpable train car: floor y=0..0.38, roof y=3.0..3.45, doorways on both sides & ends
    var floorY = 0.38;
    var roofMinY = 3.0;
    var roofMaxY = 3.45;
    var cx = (minX + maxX) * 0.5;
    var wallT = 0.36;

    // Floor slab (0.38m steppable, plus door steps)
    ctx.addBox(minX, 0, minZ, maxX, floorY, maxZ, 0x334155, 'train_floor');
    // Roof slab (jumpable!)
    ctx.addBox(minX, roofMinY, minZ, maxX, roofMaxY, maxZ, trimColor, 'train_roof');
    // Roof AC unit cover
    ctx.addBox(cx - 0.9, roofMaxY, (minZ + maxZ) * 0.5 - 1.6, cx + 0.9, roofMaxY + 0.55, (minZ + maxZ) * 0.5 + 1.6, 0x94a3b8, 'cover');

    // Side walls along Z divided into 3 solid piers leaving 2 wide doors
    var len = maxZ - minZ;
    var s1End = minZ + len * 0.22;
    var d1End = minZ + len * 0.44;
    var s2End = minZ + len * 0.56;
    var d2End = minZ + len * 0.78;

    // West wall
    ctx.addBox(minX, floorY, minZ, minX + wallT, roofMinY, s1End, bodyColor, 'train_wall');
    ctx.addBox(minX, floorY, d1End, minX + wallT, roofMinY, s2End, bodyColor, 'train_wall');
    ctx.addBox(minX, floorY, d2End, minX + wallT, roofMinY, maxZ, bodyColor, 'train_wall');
    // East wall
    ctx.addBox(maxX - wallT, floorY, minZ, maxX, roofMinY, s1End, bodyColor, 'train_wall');
    ctx.addBox(maxX - wallT, floorY, d1End, maxX, roofMinY, s2End, bodyColor, 'train_wall');
    ctx.addBox(maxX - wallT, floorY, d2End, maxX, roofMinY, maxZ, bodyColor, 'train_wall');

    // End bulkheads with 2.4m open central walkthrough
    ctx.addBox(minX + wallT, floorY, minZ, cx - 1.2, roofMinY, minZ + wallT, bodyColor, 'train_wall');
    ctx.addBox(cx + 1.2, floorY, minZ, maxX - wallT, roofMinY, minZ + wallT, bodyColor, 'train_wall');
    ctx.addBox(minX + wallT, floorY, maxZ - wallT, cx - 1.2, roofMinY, maxZ, bodyColor, 'train_wall');
    ctx.addBox(cx + 1.2, floorY, maxZ - wallT, maxX - wallT, roofMinY, maxZ, bodyColor, 'train_wall');

    // Interior bench cover
    ctx.addBox(cx - 0.55, floorY, (minZ + maxZ) * 0.5 - 1.3, cx + 0.55, floorY + 0.95, (minZ + maxZ) * 0.5 + 1.3, 0x64748b, 'cover');

    // Cargo ramp up onto train roof from outer end
    if (rampFromDir === 'nz') {
      ctx.addRamp(minX + 0.5, maxX - 0.5, maxZ, maxZ + 8.0, 0, roofMaxY, 'nz', 0xf59e0b);
    } else if (rampFromDir === 'pz') {
      ctx.addRamp(minX + 0.5, maxX - 0.5, minZ - 8.0, minZ, 0, roofMaxY, 'pz', 0xf59e0b);
    }
  }

  function buildStationMap(ctx) {
    var bounds = { minX: -36, maxX: 36, minZ: -48, maxZ: 48, maxRadius: 54 };
    var lightInfo = ctx.setupLighting({
      bgColor: 0x1e293b,
      fogColor: 0x334155,
      fogDensity: 0.0055,
      skyTop: 0x0f172a,
      skyHorizon: 0x475569,
      skyBottom: 0x1e293b,
      hemiSky: 0x93c5fd,
      hemiGround: 0x334155,
      hemiIntensity: 0.88,
      sunColor: 0xfff1d6,
      sunIntensity: 1.18,
      sunPos: [30, 56, -26]
    });

    // Main station concourse & track bed floor
    ctx.addBox(-36, -2, -48, 36, 0, 48, 0xbec7d2, 'floor', { roughness: 0.85 });
    // Visual train tracks along West & East train lanes
    ctx.addVisualBox(-10.2, 0.01, -46, -9.8, 0.06, 46, 0x475569, { metalness: 0.6 });
    ctx.addVisualBox(-5.8, 0.01, -46, -5.4, 0.06, 46, 0x475569, { metalness: 0.6 });
    ctx.addVisualBox(5.4, 0.01, -46, 5.8, 0.06, 46, 0x475569, { metalness: 0.6 });
    ctx.addVisualBox(9.8, 0.01, -46, 10.2, 0.06, 46, 0x475569, { metalness: 0.6 });
    // Yellow platform warning stripes
    ctx.addVisualBox(-14.5, 1.61, -28, -14.1, 1.63, 28, 0xfbbf24, { roughness: 0.5 });
    ctx.addVisualBox(14.1, 1.61, -28, 14.5, 1.63, 28, 0xfbbf24, { roughness: 0.5 });

    addPerimeterWalls(ctx, -36, 36, -48, 48, 8.5, 0x1e293b);

    // Decorative overhead steel station canopy arches (high above playable space)
    for (var az = -30; az <= 30; az += 20) {
      ctx.addVisualBox(-35, 10.5, az - 0.4, 35, 11.2, az + 0.4, 0x334155, { metalness: 0.45 });
    }

    // Two Enterable & Jumpable Train Cars flanking the open mid-lane
    buildTrainCar(ctx, -10.5, -5.5, -14, 4, 0x2563eb, 0x60a5fa, 'nz');
    buildTrainCar(ctx, 5.5, 10.5, -4, 14, 0xdc2626, 0xf87171, 'pz');

    // Open mid-lane low cover barriers
    ctx.addBox(-1.1, 0, -1.1, 1.1, 1.35, 1.1, 0xf59e0b, 'cover');
    ctx.addBox(-2.0, 0, 19.5, 2.0, 1.25, 20.8, 0x64748b, 'cover');
    ctx.addBox(-2.0, 0, -20.8, 2.0, 1.25, -19.5, 0x64748b, 'cover');

    // Elevated Side Platforms (y = 1.6) leaving Outer Flanking Alleys (X: -36..-25 & 25..36)
    ctx.addBox(-25, 0, -28, -14.5, 1.6, 28, 0xe2e8f0, 'platform');
    ctx.addBox(14.5, 0, -28, 25, 1.6, 28, 0xe2e8f0, 'platform');
    // End ramps onto platforms
    ctx.addRamp(-24, -15.5, 28, 34, 0, 1.6, 'nz', 0x94a3b8);
    ctx.addRamp(-24, -15.5, -34, -28, 0, 1.6, 'pz', 0x94a3b8);
    ctx.addRamp(15.5, 24, 28, 34, 0, 1.6, 'nz', 0x94a3b8);
    ctx.addRamp(15.5, 24, -34, -28, 0, 1.6, 'pz', 0x94a3b8);
    // Side alley entry ramps onto platforms
    ctx.addRamp(-28.5, -25, -4, 4, 0, 1.6, 'px', 0x94a3b8);
    ctx.addRamp(25, 28.5, -4, 4, 0, 1.6, 'nx', 0x94a3b8);

    // Station Platform Ticket Kiosks / Pillars
    ctx.addBox(-21.2, 1.6, 13, -18.8, 4.2, 15.4, 0x3b82f6, 'cover');
    ctx.addBox(-21.2, 1.6, -15.4, -18.8, 4.2, -13, 0xef4444, 'cover');
    ctx.addBox(18.8, 1.6, 13, 21.2, 4.2, 15.4, 0x3b82f6, 'cover');
    ctx.addBox(18.8, 1.6, -15.4, 21.2, 4.2, -13, 0xef4444, 'cover');

    // Overhead Station Catwalk Bridge spanning tracks (y = 5.0)
    ctx.addBox(-22, 4.5, -2.5, 22, 5.0, 2.5, 0xfbbf24, 'catwalk');
    // Catwalk Parapets
    ctx.addBox(-7, 5.0, -2.4, 7, 5.9, -2.0, 0x334155, 'cover');
    ctx.addBox(-7, 5.0, 2.0, 7, 5.9, 2.4, 0x334155, 'cover');
    // Ramps from Platforms (1.6) up to Overhead Catwalk (5.0)
    ctx.addRamp(-22.5, -16.5, 2.5, 11.5, 1.6, 5.0, 'nz', 0x94a3b8, 0.5);
    ctx.addRamp(16.5, 22.5, -11.5, -2.5, 1.6, 5.0, 'pz', 0x94a3b8, 0.5);

    // Flanking Side Alley Luggage & Generator Cover
    ctx.addBox(-32.0, 0, 14, -29.0, 1.65, 17, 0xf97316, 'cover');
    ctx.addBox(-32.0, 0, -17, -29.0, 1.65, -14, 0xf97316, 'cover');
    ctx.addBox(29.0, 0, 14, 32.0, 1.65, 17, 0xf97316, 'cover');
    ctx.addBox(29.0, 0, -17, 32.0, 1.65, -14, 0xf97316, 'cover');

    // Spawn Shield Cover
    ctx.addBox(-9.5, 0, 34, -4, 2.1, 35.2, 0x2563eb, 'cover');
    ctx.addBox(4, 0, 34, 9.5, 2.1, 35.2, 0x2563eb, 'cover');
    ctx.addBox(-9.5, 0, -35.2, -4, 2.1, -34, 0xdc2626, 'cover');
    ctx.addBox(4, 0, -35.2, 9.5, 2.1, -34, 0xdc2626, 'cover');

    // 4 Jump Pads
    ctx.addJumpPad(12.5, 0, 25, 1.4, 17.0, 6.0, 0x00f5d4);
    ctx.addJumpPad(-12.5, 0, -25, 1.4, 17.0, 6.0, 0x00f5d4);
    ctx.addJumpPad(-30.5, 0, -5, 1.4, 19.2, 6.5, 0xfbbf24);
    ctx.addJumpPad(30.5, 0, 5, 1.4, 19.2, 6.5, 0xfbbf24);

    // Waypoint Graph (30 connected nodes)
    ctx.addWaypoints([
      [0, 0, 41],       // 0 Blue spawn
      [-14, 0, 38],     // 1 Blue West approach
      [14, 0, 38],      // 2 Blue East approach
      [0, 0, 26],       // 3 Blue mid-lane
      [12.5, 0, 25],    // 4 Blue jump pad
      [-8, 0, 14],      // 5 West train ramp foot
      [-8, 3.45, -4],   // 6 West train roof
      [-8, 0.38, -5],   // 7 West train interior
      [0, 0, 10],       // 8 Mid-lane South
      [0, 0, -10],      // 9 Mid-lane North
      [8, 0.38, 5],     // 10 East train interior
      [8, 3.45, 4],     // 11 East train roof
      [8, 0, -14],      // 12 East train ramp foot
      [-19.5, 1.6, 20], // 13 West platform South
      [-19.5, 1.6, 0],  // 14 West platform mid
      [-19.5, 1.6, -20],// 15 West platform North
      [19.5, 1.6, 20],  // 16 East platform South
      [19.5, 1.6, 0],   // 17 East platform mid
      [19.5, 1.6, -20], // 18 East platform North
      [-19.5, 5.0, 0],  // 19 Catwalk West
      [0, 5.0, 0],      // 20 Catwalk center
      [19.5, 5.0, 0],   // 21 Catwalk East
      [-30.5, 0, 20],   // 22 West alley South
      [-30.5, 0, -5],   // 23 West alley pad
      [-30.5, 0, -20],  // 24 West alley North
      [30.5, 0, 20],    // 25 East alley South
      [30.5, 0, 5],     // 26 East alley pad
      [30.5, 0, -20],   // 27 East alley North
      [-12.5, 0, -25],  // 28 Red jump pad
      [0, 0, -26],      // 29 Red mid-lane
      [-14, 0, -38],    // 30 Red West approach
      [14, 0, -38],     // 31 Red East approach
      [0, 0, -41]       // 32 Red spawn
    ]);

    ctx.connect([
      [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 4], [3, 4],
      [1, 13], [2, 16], [1, 22], [2, 25], // Platform & alley links from Blue
      [3, 5], [5, 6], [3, 8], [8, 9], [8, 7], [7, 9], [8, 10], [10, 9], // Mid + trains
      [9, 12], [12, 11], [9, 29],
      [13, 14], [14, 15], [16, 17], [17, 18],
      [14, 23], [22, 23], [23, 24], [17, 26], [25, 26], [26, 27], // Alley links
      [13, 19], [18, 21], [19, 20], [20, 21], // Catwalk ramps & bridge
      [15, 30], [24, 30], [18, 31], [27, 31], [28, 30], [28, 29],
      [29, 30], [29, 31], [29, 32], [30, 32], [31, 32],
      // Jump pad aerial shortcuts (one-way)
      [4, 11, true], [4, 16, true], [28, 6, true], [28, 15, true],
      [23, 19, true], [26, 21, true]
    ]);

    var spawns = {
      blue: [
        { x: -6, y: 0, z: 42, yaw: 0 },
        { x: -2, y: 0, z: 43, yaw: 0 },
        { x: 2, y: 0, z: 43, yaw: 0 },
        { x: 6, y: 0, z: 42, yaw: 0 }
      ],
      red: [
        { x: -6, y: 0, z: -42, yaw: Math.PI },
        { x: -2, y: 0, z: -43, yaw: Math.PI },
        { x: 2, y: 0, z: -43, yaw: Math.PI },
        { x: 6, y: 0, z: -42, yaw: Math.PI }
      ]
    };

    var hazardRingMesh = ctx.createHazardRing(bounds.maxRadius);

    return {
      bounds: bounds,
      spawns: spawns,
      hazardRingMesh: hazardRingMesh,
      sunLight: lightInfo.sunLight
    };
  }

  function buildDynamicWallGeometry(pos, yaw, team) {
    if (!hasThree()) return null;
    var THREE = global.THREE;
    var wallGroup = new THREE.Group();
    wallGroup.position.set(pos.x, pos.y, pos.z);
    wallGroup.rotation.y = yaw || 0;

    var baseHex = team === 'red' ? 0xc2410c : (team === 'blue' ? 0x1d4ed8 : 0xb45309);
    var brickHex = team === 'red' ? 0xea580c : (team === 'blue' ? 0x3b82f6 : 0xd97706);

    var frameMat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness: 0.78,
      metalness: 0.08
    });
    var brickMat = new THREE.MeshStandardMaterial({
      color: brickHex,
      roughness: 0.72,
      metalness: 0.05
    });

    // Core slab (3.2m wide x 2.4m tall x 0.45m deep)
    var core = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 0.44), frameMat);
    core.position.y = 1.2;
    core.castShadow = true;
    core.receiveShadow = true;
    wallGroup.add(core);

    // Stylized raised brick rows for crisp Trowel identity
    for (var row = 0; row < 4; row++) {
      var y = 0.32 + row * 0.56;
      var offset = (row % 2 === 0) ? 0.35 : -0.35;
      for (var col = -1; col <= 1; col++) {
        var brick = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.42, 0.50), brickMat);
        brick.position.set(col * 0.92 + offset * 0.4, y, 0);
        brick.castShadow = true;
        brick.receiveShadow = true;
        wallGroup.add(brick);
      }
    }

    wallGroup.userData.frameMat = frameMat;
    wallGroup.userData.brickMat = brickMat;
    return wallGroup;
  }

  function computeWallSubColliders(cx, baseY, cz, halfW, height, halfD, yaw) {
    var cosY = Math.cos(yaw);
    var sinY = Math.sin(yaw);
    // If nearly axis-aligned, exact single rotated-to-cardinal AABB is exact
    if (Math.abs(Math.sin(2 * yaw)) < 0.14) {
      var alignedX = Math.abs(cosY) > Math.abs(sinY);
      var hx = alignedX ? halfW : halfD;
      var hz = alignedX ? halfD : halfW;
      return [{
        minX: cx - hx,
        minY: baseY,
        minZ: cz - hz,
        maxX: cx + hx,
        maxY: baseY + height,
        maxZ: cz + hz,
        tag: 'dynamic_wall'
      }];
    }
    // Diagonal wall: 6 tight overlapping AABB segments along the width
    var segs = [];
    var count = 6;
    var segR = Math.max(halfD, (halfW * 2) / (count * 2) + 0.06);
    for (var i = 0; i < count; i++) {
      var t = ((i + 0.5) / count - 0.5) * (halfW * 2 - segR * 1.4);
      var sx = cx + cosY * t;
      var sz = cz - sinY * t;
      segs.push({
        minX: sx - segR,
        minY: baseY,
        minZ: sz - segR,
        maxX: sx + segR,
        maxY: baseY + height,
        maxZ: sz + segR,
        tag: 'dynamic_wall'
      });
    }
    return segs;
  }

  function removeMeshFromParent(mesh, scene, mapData) {
    if (!mesh) return;
    if (mesh.parent) {
      mesh.parent.remove(mesh);
    } else if (mapData && mapData._dynamicGroup) {
      mapData._dynamicGroup.remove(mesh);
    } else if (mapData && mapData.group) {
      mapData.group.remove(mesh);
    } else if (scene) {
      scene.remove(mesh);
    }
    disposeObjectTree(mesh);
  }

  var Maps = {
    list: function () {
      var out = [];
      for (var i = 0; i < MAP_LIST.length; i++) {
        out.push({
          id: MAP_LIST[i].id,
          name: MAP_LIST[i].name,
          description: MAP_LIST[i].description
        });
      }
      return out;
    },

    build: function (mapId, scene, shadowQuality) {
      // Clear previous map group cleanly
      if (_activeMapData && _activeMapData.group) {
        if (_activeMapData.group.parent) {
          _activeMapData.group.parent.remove(_activeMapData.group);
        } else if (scene) {
          scene.remove(_activeMapData.group);
        }
        disposeObjectTree(_activeMapData.group);
      }
      _activeMapData = null;

      var resolvedId = mapId === 'construction' || mapId === 'station' ? mapId : 'arena';
      var ctx = createContext(resolvedId, scene, shadowQuality);

      var built;
      if (resolvedId === 'construction') {
        built = buildConstructionMap(ctx);
      } else if (resolvedId === 'station') {
        built = buildStationMap(ctx);
      } else {
        built = buildArenaMap(ctx);
      }

      if (scene && ctx.group) {
        scene.add(ctx.group);
      }

      var mapData = {
        id: resolvedId,
        group: ctx.group,
        colliders: ctx.colliders,
        ramps: ctx.ramps,
        jumpPads: ctx.jumpPads,
        dynamicWalls: [],
        deployablePads: [],
        spawns: built.spawns,
        waypoints: ctx.waypoints,
        bounds: built.bounds,
        hazardRingMesh: built.hazardRingMesh,
        hazardRadius: built.bounds.maxRadius,
        _dynamicGroup: ctx.dynamicGroup,
        _sunLight: built.sunLight,
        _nextDynamicId: 1
      };

      _activeMapData = mapData;
      return mapData;
    },

    updateHazardRing: function (mapData, radius) {
      if (!mapData) return;
      var maxR = mapData.bounds ? mapData.bounds.maxRadius : 55;
      var r = typeof radius === 'number' && !isNaN(radius) ? radius : maxR;
      mapData.hazardRadius = r;

      var mesh = mapData.hazardRingMesh;
      if (!mesh) return;

      if (r >= maxR - 0.05) {
        mesh.visible = false;
        return;
      }

      mesh.visible = true;
      var clampedR = Math.max(0.25, r);
      mesh.scale.set(clampedR, 1, clampedR);
    },

    addDynamicWall: function (mapData, scene, pos, yaw, ownerId, team) {
      if (!mapData || !pos) return null;
      mapData.dynamicWalls = mapData.dynamicWalls || [];
      mapData._nextDynamicId = (mapData._nextDynamicId || 1) + 1;
      var wallId = 'wall_' + mapData._nextDynamicId;
      var angle = typeof yaw === 'number' ? yaw : 0;

      var halfW = 1.6;
      var height = 2.4;
      var halfD = 0.225;
      var cx = pos.x;
      var baseY = pos.y || 0;
      var cz = pos.z;

      var cosY = Math.cos(angle);
      var sinY = Math.sin(angle);
      var extentX = Math.abs(cosY) * halfW + Math.abs(sinY) * halfD;
      var extentZ = Math.abs(sinY) * halfW + Math.abs(cosY) * halfD;

      var collider = {
        minX: cx - extentX,
        minY: baseY,
        minZ: cz - extentZ,
        maxX: cx + extentX,
        maxY: baseY + height,
        maxZ: cz + extentZ,
        tag: 'dynamic_wall',
        wallId: wallId
      };

      var subColliders = computeWallSubColliders(cx, baseY, cz, halfW, height, halfD, angle);
      for (var i = 0; i < subColliders.length; i++) {
        subColliders[i].wallId = wallId;
      }

      var mesh = buildDynamicWallGeometry({ x: cx, y: baseY, z: cz }, angle, team);
      if (mesh) {
        if (mapData._dynamicGroup) mapData._dynamicGroup.add(mesh);
        else if (mapData.group) mapData.group.add(mesh);
        else if (scene) scene.add(mesh);
      }

      var wall = {
        id: wallId,
        mesh: mesh,
        collider: collider,
        subColliders: subColliders,
        obb: { x: cx, y: baseY, z: cz, halfW: halfW, height: height, halfD: halfD, yaw: angle },
        hp: 120,
        maxHp: 120,
        ttl: 14,
        ownerId: ownerId !== undefined ? ownerId : null,
        team: team || null
      };

      mapData.dynamicWalls.push(wall);
      return wall;
    },

    damageDynamicWall: function (mapData, scene, wallId, dmg) {
      if (!mapData || !mapData.dynamicWalls) return false;
      var amount = typeof dmg === 'number' ? dmg : 0;
      for (var i = 0; i < mapData.dynamicWalls.length; i++) {
        var wall = mapData.dynamicWalls[i];
        if (wall.id !== wallId) continue;

        wall.hp -= amount;
        if (wall.hp <= 0) {
          removeMeshFromParent(wall.mesh, scene, mapData);
          mapData.dynamicWalls.splice(i, 1);
          return true;
        }

        // Visual damage feedback
        if (wall.mesh && wall.mesh.userData) {
          var ratio = clamp(wall.hp / wall.maxHp, 0.15, 1);
          if (wall.mesh.userData.brickMat) {
            wall.mesh.userData.brickMat.opacity = 0.45 + 0.55 * ratio;
            wall.mesh.userData.brickMat.transparent = ratio < 0.99;
          }
          wall.mesh.scale.y = 0.72 + 0.28 * ratio;
        }
        return false;
      }
      return false;
    },

    addDeployablePad: function (mapData, scene, pos, ownerId) {
      if (!mapData || !pos) return null;
      mapData.deployablePads = mapData.deployablePads || [];
      mapData._nextDynamicId = (mapData._nextDynamicId || 1) + 1;
      var padId = 'pad_' + mapData._nextDynamicId;

      var x = pos.x;
      var y = pos.y || 0;
      var z = pos.z;
      var radius = 1.25;
      var mesh = null;

      if (hasThree()) {
        var THREE = global.THREE;
        var padGroup = new THREE.Group();
        padGroup.position.set(x, y, z);

        var base = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius * 1.12, 0.16, 8),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.4 })
        );
        base.position.y = 0.08;
        base.receiveShadow = true;
        padGroup.add(base);

        var core = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, 0.2, 8),
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x00f5d4,
            emissiveIntensity: 0.75,
            roughness: 0.25
          })
        );
        core.position.y = 0.1;
        padGroup.add(core);

        if (mapData._dynamicGroup) mapData._dynamicGroup.add(padGroup);
        else if (mapData.group) mapData.group.add(padGroup);
        else if (scene) scene.add(padGroup);

        mesh = padGroup;
      }

      var pad = {
        id: padId,
        x: x,
        y: y,
        z: z,
        radius: radius,
        vy: 19.5,
        hBoost: 6.0,
        mesh: mesh,
        ownerId: ownerId !== undefined ? ownerId : null,
        ttl: 25
      };

      mapData.deployablePads.push(pad);
      return pad;
    },

    tick: function (mapData, scene, dt) {
      if (!mapData) return;
      var step = typeof dt === 'number' ? dt : 0;

      // Subtle animation for jump pad rings
      if (mapData.jumpPads) {
        for (var j = 0; j < mapData.jumpPads.length; j++) {
          var jp = mapData.jumpPads[j];
          if (jp.ringMesh) {
            jp.ringMesh.rotation.z += step * 2.2;
          }
        }
      }

      // Expire dynamic walls TTL
      if (mapData.dynamicWalls && step > 0) {
        for (var i = mapData.dynamicWalls.length - 1; i >= 0; i--) {
          var w = mapData.dynamicWalls[i];
          w.ttl -= step;
          if (w.ttl <= 0 || w.hp <= 0) {
            removeMeshFromParent(w.mesh, scene, mapData);
            mapData.dynamicWalls.splice(i, 1);
          }
        }
      }

      // Expire deployable pads TTL
      if (mapData.deployablePads && step > 0) {
        for (var k = mapData.deployablePads.length - 1; k >= 0; k--) {
          var p = mapData.deployablePads[k];
          p.ttl -= step;
          if (p.ttl <= 0) {
            removeMeshFromParent(p.mesh, scene, mapData);
            mapData.deployablePads.splice(k, 1);
          }
        }
      }
    }
  };

  Rivals.Maps = Maps;
})(typeof window !== 'undefined' ? window : globalThis);
