/* The college floor in 3D.
   Everything is placed from ROOMS (the same plan coordinates the 2D drawing uses), 20 plan units = 1 scene unit.
   After working hours the rooms with open energy ideas stay lit; reserving or finishing the idea puts the light out. */
(function () {
  "use strict";
  const T = window.THREE;
  if (!T) return;
  const S = 1 / 20, OX = 380, OZ = 286, GROUND = -4;
  const X = x => (x - OX) * S, Z = y => (y - OZ) * S;
  const lerp = (a, b, k) => a + (b - a) * k, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const damp = (a, b, s, dt) => lerp(a, b, 1 - Math.exp(-s * dt));
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;

  const L = window.Living = { ready: false };
  let rooms = [], byId = {}, el, pinsEl, renderer, scene, cam, on = {}, data = {};
  let hour = 17.4, auto = !still, running = false, visible = true, time = 0, raf = 0, last = 0;
  let sun, hemi, sky, stars, roof, roofMats = [], roofK = 0, roofWant = 0;
  let selected = null, hover = null, intro = still ? 99 : 0;
  const tick = [];

  /* ---------- light map: one small canvas holds the light colour of every room ---------- */
  const lm = document.createElement("canvas"); lm.width = 380; lm.height = 278;
  const lg = lm.getContext("2d");
  const mk = document.createElement("canvas"); mk.width = 380; mk.height = 278;
  const U = { uRoom: { value: null }, uMask: { value: null }, uTime: { value: 0 }, uK: { value: 1 } };

  function lit(m, sway) {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = "varying vec3 vWp;varying vec3 vWn;uniform float uTime;\n" + s.vertexShader
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (sway ? `
          float ph=0.;
          #ifdef USE_INSTANCING
            ph=instanceMatrix[3].x*.7+instanceMatrix[3].z*.4;
          #endif
          float hh=max(0.,position.y);
          transformed.x+=sin(uTime*1.1+ph)*hh*hh*${sway};transformed.z+=cos(uTime*.8+ph)*hh*hh*${sway}*.6;` : ""))
        .replace("#include <project_vertex>", `#include <project_vertex>
          mat4 mm=modelMatrix;
          #ifdef USE_INSTANCING
            mm=modelMatrix*instanceMatrix;
          #endif
          vWp=(mm*vec4(transformed,1.)).xyz;vWn=normalize(mat3(mm)*normal);`);
      s.fragmentShader = "varying vec3 vWp;varying vec3 vWn;uniform sampler2D uRoom,uMask;uniform float uK;\n" + s.fragmentShader
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          vec2 q=(vWp.xz+vWn.xz*.2)*20.+vec2(380.,286.);
          vec2 luv=q/vec2(760.,556.);
          if(vWp.y>-.1&&luv.x>0.&&luv.x<1.&&luv.y>0.&&luv.y<1.){
            float f=1.-smoothstep(.4,2.8,vWp.y);
            totalEmissiveRadiance+=diffuseColor.rgb*texture2D(uRoom,luv).rgb*texture2D(uMask,luv).r*f*uK;
          }`);
    };
    m.customProgramCacheKey = () => "lit" + (sway || 0);
    return m;
  }

  /* ---------- instancing helpers ---------- */
  const O = new T.Object3D(), C = new T.Color();
  function inst(geo, mat, list, shadow) {
    const m = new T.InstancedMesh(geo, mat, Math.max(1, list.length));
    list.forEach((b, i) => {
      O.position.set(b[0], b[1], b[2]); O.scale.set(b[3], b[4], b[5]); O.rotation.set(0, b[7] || 0, 0); O.updateMatrix();
      m.setMatrixAt(i, O.matrix); if (b[6] != null) m.setColorAt(i, C.set(b[6]));
    });
    m.count = list.length; m.castShadow = !!shadow; m.receiveShadow = true; m.frustumCulled = false;
    return m;
  }

  /* ---------- the plan ---------- */
  const inRect = (r, x, y) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
  function roomAt(x, y) {
    let hit = null;
    for (const r of rooms) if (r.p && r.id !== "roof" && r.id !== "yard" && r.p.some(p => inRect(p, x, y))) { hit = r; if (r.id !== "corr") return r; }
    return hit;
  }
  const FLOOR = { lab: "#a9b5ab", h: "#b88a55", off: "#80583a", corr: "#d6ccb4", stairs: "#bcb096", wc: "#93aca8", cafe: "#bf8450", garden: "#577a3f", dean: "#6d4529", asst: "#80583a", exam: "#80583a", staff: "#80583a", hall: "#38564a", expo: "#ddd2ba", pray: "#7b3a31" };
  const floorOf = id => FLOOR[id] || FLOOR[id.replace(/[0-9]|N$|E$/g, "")] || "#b9ad95";
  const WALL = "#efe6d3", CAP = "#2f4a3d", WOOD = "#8d6238", OAK = "#c79a63", IVORY = "#f4ecdb", DARK = "#26332c", BRASS = "#c99a4b";

  const shades = [], pots = [], boxes = [], floors = [], screens = [], seats = {}, litterSpots = {};
  const bx = (px, y, pz, w, h, d, c, ry) => boxes.push([X(px), y + h / 2, Z(pz), w, h, d, c, ry]);

  function walls() {
    const hs = {}, vs = {}, dh = {}, dv = {};
    const add = (m, k, a, b) => (m[k] = m[k] || []).push([a, b]);
    const corr = byId.corr.p;
    for (const r of rooms) {
      if (!r.p || ["corr", "stairs", "garden", "roof", "yard", "all"].includes(r.id)) continue;
      for (const [x, y, w, h] of r.p) {
        add(hs, y, x, x + w); add(hs, y + h, x, x + w); add(vs, x, y, y + h); add(vs, x + w, y, y + h);
        const parts = r.div || 1;
        for (let d = 0; d < parts; d++) {
          const wide = w > h, cw = wide ? w / parts : w, ch = wide ? h : h / parts, cx = wide ? x + cw * d : x, cy = wide ? y : y + ch * d;
          if (d) wide ? add(vs, cx, y, y + h) : add(hs, cy, x, x + w);
          const mx = cx + cw / 2, my = cy + ch / 2, open = (a, b) => corr.some(c => inRect(c, a, b));
          if (open(mx, cy + ch + 7)) add(dh, cy + ch, mx - 9, mx + 9);
          else if (open(mx, cy - 7)) add(dh, cy, mx - 9, mx + 9);
          else if (open(cx + cw + 7, my)) add(dv, cx + cw, my - 9, my + 9);
          else if (open(cx - 7, my)) add(dv, cx, my - 9, my + 9);
          else add(dh, cy, mx - 9, mx + 9);
        }
      }
    }
    const run = (m, doors, horiz) => {
      for (const k in m) {
        const iv = m[k].sort((a, b) => a[0] - b[0]), out = [];
        for (const [a, b] of iv) { const l = out[out.length - 1]; if (l && a <= l[1] + .5) l[1] = Math.max(l[1], b); else out.push([a, b]); }
        let parts = out;
        for (const [a, b] of doors[k] || []) parts = parts.flatMap(([s, e]) => b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]].filter(q => q[1] - q[0] > 1));
        for (const [a, b] of parts) {
          const mid = (a + b) / 2, len = (b - a) * S + .1;
          if (horiz) { bx(mid, 0, +k, len, 1.42, .1, WALL); bx(mid, 1.42, +k, len + .04, .07, .15, CAP); }
          else { bx(+k, 0, mid, .1, 1.42, len, WALL); bx(+k, 1.42, mid, .15, .07, len + .04, CAP); }
        }
      }
    };
    run(hs, dh, true); run(vs, dv, false);
  }

  /* the open court between the wings: inlaid paving, shaded tables, planters */
  function court() {
    const P = (x, y, w, h, c, k) => floors.push([X(x), .024 + (k || 0) * .004, Z(y), w * S, .02, h * S, c]);
    P(385, 278, 330, 146, "#c9b890"); P(385, 278, 322, 138, "#e3d9c1", 1);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 7; j++) { const x = 235 + i * 20, y = 218 + j * 20; if (x > 432 && x < 532 && y < 268) continue; const g = [X(x), .034, Z(y), .52, .02, .52, (i + j) % 2 ? "#5d8272" : "#b8834c", Math.PI / 4]; floors.push(g); if ((i + j) % 2) floors.push([X(x), .037, Z(y), .3, .02, .3, "#e3d9c1", 0]); }
    P(326, 540, 236, 24, "#c9b890"); for (let i = 0; i < 11; i++) floors.push([X(222 + i * 21), .034, Z(540), .6, .02, .6, i % 2 ? "#5d8272" : "#b8834c", Math.PI / 4]);
    [[262, 240], [318, 258], [374, 240], [262, 312], [318, 330], [400, 318], [470, 312], [540, 300]].forEach(([x, y], i) => {
      bx(x, .32, y, .62, .05, .62, OAK, .4); bx(x, 0, y, .07, 1.5, .07, DARK); shades.push([X(x), 1.5, Z(y), 1, 1, 1, ["#f0e4c8", "#a4503c", "#4d7a68"][i % 3], i]);
      for (let a = 0; a < 4; a++) { const u = a * 1.57 + .4, px = x + Math.cos(u) * 13, pz = y + Math.sin(u) * 13; bx(px, 0, pz, .22, .2, .22, WOOD, u); (seats.cafe = seats.cafe || []).push([X(px), .02, Z(pz)]); }
    });
    for (let i = 0; i < 7; i++) { const x = 246 + i * 48; pots.push([x, 352]); if (x < 420 || x > 540) pots.push([x, 214]); }
    pots.push([205, 160], [205, 250], [205, 345], [205, 440], [664, 150], [664, 260], [590, 420], [590, 500]);
    pots.forEach(([x, y]) => bx(x, 0, y, .38, .34, .38, "#b5653f"));
  }

  function desk(px, pz, w, screen, sit, id, flip) {
    const s = flip ? -1 : 1;
    bx(px, .34, pz, w, .05, .3, OAK); bx(px, 0, pz - 3 * s, w * .9, .34, .04, WOOD);
    if (screen) { bx(px, .39, pz - 1.5 * s, .05, .1, .05, DARK); screens.push([X(px), .6, Z(pz - 1.5 * s), .3, .2, .03, "#cfe4dc", flip ? Math.PI : 0]); }
    bx(px, .17, pz + 6.5 * s, .22, .05, .2, CAP); bx(px, .2, pz + 8.5 * s, .22, .26, .04, CAP);
    if (sit) (seats[id] = seats[id] || []).push([X(px), .02, Z(pz + 6.5 * s)]);
  }

  function furnish() {
    for (const r of rooms) {
      if (!r.p || r.id === "roof" || r.id === "yard") continue;
      const id = r.id;
      r.p.forEach(([x, y, w, h], n) => {
        floors.push([X(x + w / 2), .02 + (id === "corr" ? 0 : .012) + n * .001, Z(y + h / 2), w * S, .04, h * S, floorOf(id)]);
        if (/^h\d/.test(id)) {
          bx(x + w / 2, .45, y + 3, w * S * .55, .55, .05, "#24463a"); bx(x + w * .8, 0, y + 14, .4, .5, .28, WOOD);
          for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { const px = x + w * (.2 + a * .3), pz = y + 26 + b * (h - 36) / 2.6; if (pz < y + h - 9) desk(px, pz, .62, 0, 1, id); }
        } else if (id.startsWith("lab")) {
          const cols = Math.floor(w / 20), rows = Math.floor(h / 24);
          for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) desk(x + (a + .5) * w / cols, y + 12 + b * 25, .72, 1, 1, id);
        } else if (r.div) {
          for (let d = 0; d < r.div; d++) { const wide = w > h, cx = wide ? x + w / r.div * (d + .5) : x + w * .62, cy = wide ? y + 13 : y + h / r.div * (d + .4); desk(cx, cy, .8, 1, 1, id); bx(wide ? cx - 19 : x + 5, 0, wide ? cy + 4 : cy, .22, .9, .7, WOOD); }
        } else if (["dean", "asst", "exam", "staff"].includes(id)) {
          if (id === "dean") { bx(x + w / 2, .045, y + h / 2, 2.7, .015, 1.7, "#355646"); desk(x + w * .55, y + 18, 1.3, 1, 1, id); bx(x + 20, 0, y + 40, 1.1, .3, .42, "#355646"); bx(x + 8, 0, y + 12, .3, 1.1, .8, WOOD); }
          else { desk(x + w * .3, y + 16, .8, 1, 1, id); desk(x + w * .72, y + 16, .8, 1, 1, id); bx(x + w * .5, 0, y + h - 6, 1.6, .9, .25, WOOD); }
        } else if (id === "hall") {
          bx(x + w / 2, 0, y + 14, w * S * .8, .16, .9, WOOD); bx(x + w / 2, .5, y + 3, 3, .8, .05, IVORY); bx(x + w * .3, .16, y + 14, .3, .5, .24, OAK);
          for (let b = 0; b < 6; b++) for (let a = 0; a < 9; a++) { if (a === 4) continue; const px = x + 11 + a * 12.2, pz = y + 36 + b * 13; bx(px, .1, pz, .36, .1, .3, "#8c3f33"); bx(px, .16, pz + 4, .36, .34, .05, "#7a352b"); (seats[id] = seats[id] || []).push([X(px), .02, Z(pz)]); }
        } else if (id === "cafe") {
          bx(x + w / 2, 0, y + 6, w * S * .75, .5, .3, WOOD); bx(x + w / 2, .5, y + 6, w * S * .78, .05, .36, IVORY);
          for (let a = 0; a < 4; a++) { const px = x + 16 + a * 23, pz = y + 31 + (a % 2) * 7; bx(px, .3, pz, .55, .05, .55, IVORY); bx(px, 0, pz, .08, .3, .08, DARK);[-9, 9].forEach(o => { bx(px + o, 0, pz, .2, .2, .2, BRASS); (seats[id] = seats[id] || []).push([X(px + o), .02, Z(pz)]); }); }
        } else if (id.startsWith("wc")) {
          for (let a = 0; a < 3; a++) { bx(x + 14 + a * 17, 0, y + 10, .04, .95, .8, "#dfe7e2"); bx(x + 22 + a * 17, 0, y + 9, .26, .28, .32, IVORY); }
          bx(x + w - 12, .3, y + 32, .8, .06, .3, IVORY);
        } else if (id === "expo") {
          [[18, 16, .7], [45, 34, 1], [70, 16, .55], [18, 44, .5]].forEach(([a, b, k]) => { bx(x + a, 0, y + b, .5, .42 * k + .2, .5, IVORY); bx(x + a, .42 * k + .2, y + b, .2, .3, .2, BRASS, .7); });
        } else if (id === "pray") {
          for (let a = 0; a < 4; a++) for (let b = 0; b < 2; b++) bx(x + 9 + a * 14, .045, y + 13 + b * 18, .5, .015, .75, a % 2 ? "#a5803e" : "#9a5043");
        } else if (id === "stairs") {
          const wide = w > h, N = 7; for (let a = 0; a < N; a++) wide ? bx(x + (a + .5) * w / N, 0, y + h / 2, w * S / N, .12 + a * .13, h * S * .8, "#cdbf9f") : bx(x + w / 2, 0, y + (a + .5) * h / N, w * S * .8, .12 + a * .13, h * S / N, "#cdbf9f");
        } else if (id === "garden") {
          bx(x + w / 2, 0, y + 1.5, w * S, .22, .14, "#c9a86f"); bx(x + w / 2, 0, y + h - 1.5, w * S, .22, .14, "#c9a86f"); bx(x + 1.5, 0, y + h / 2, .14, .22, h * S, "#c9a86f"); bx(x + w - 1.5, 0, y + h / 2, .14, .22, h * S, "#c9a86f");
        } else if (id === "corr") {
          const long = Math.max(w, h); for (let a = 30; a < long - 20; a += 95) { const px = w > h ? x + a : x + 6, pz = w > h ? y + 4 : y + a; if (!["stairs"].includes((roomAt(px, pz) || {}).id)) bx(px, 0, pz, .2, .38, .2, ["#4d6b57", "#a5803e", "#4b6d7c"][Math.floor(a / 95) % 3]); }
        }
        litterSpots[id] = litterSpots[id] || [];
        for (let a = 0; a < 26; a++) litterSpots[id].push([X(x + 5 + rnd() * (w - 10)), Z(y + 5 + rnd() * (h - 10))]);
      });
    }
  }

  /* ---------- outside ---------- */
  function brick(c1, c2) {
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d");
    g.fillStyle = "#a98c5d"; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 16; r++) for (let i = -1; i < 8; i++) { g.fillStyle = C.set(c1).lerp(new T.Color(c2), rnd()).getStyle(); g.fillRect(i * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t;
  }
  function arch(w, h, d) {
    const s = new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h * .58); s.quadraticCurveTo(-w / 2, h * .86, 0, h); s.quadraticCurveTo(w / 2, h * .86, w / 2, h * .58); s.lineTo(w / 2, 0); s.closePath();
    return new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 8 });
  }
  /* a crown of drooping leaves, written straight into one buffer */
  function crown(leaves, len, wide) {
    const p = [], q = [];
    for (let i = 0; i < leaves; i++) {
      const a = i / leaves * Math.PI * 2 + (i % 3) * .2, up = .35 + (i % 3) * .28, n = 6, l = len * (.85 + (i % 4) * .08), cs = Math.cos(a), sn = Math.sin(a), b = p.length / 3;
      for (let k = 0; k <= n; k++) { const u = k / n, r = l * u, y = up * u * 1.6 - u * u * (1.1 + (i % 3) * .1) * len * .75, w = wide * Math.sin(Math.PI * Math.min(1, u * .92 + .08)); p.push(cs * r - sn * w, y, sn * r + cs * w, cs * r + sn * w, y, sn * r - cs * w); }
      for (let k = 0; k < n; k++) { const v = b + k * 2; q.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(q); g.computeVertexNormals(); return g;
  }

  let glass, pools = [], carBody, carLight, cars = [], palmCrowns;
  function outside() {
    const std = (c, o) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .9 }, o));
    const ground = new T.Mesh(new T.CircleGeometry(150, 48), std("#c2b489")); ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND - .02; ground.receiveShadow = true; scene.add(ground);

    /* the floor below ours belongs to the other college: a brick base with arched windows */
    const bt = brick("#dcc08c", "#c6a46d"); bt.repeat.set(16, 2);
    const base = new T.Mesh(new T.BoxGeometry(38.2, 3.9, 27.8), std("#ffffff", { map: bt })); base.position.y = GROUND + 1.95; base.castShadow = base.receiveShadow = true; scene.add(base);
    const list = [], turn = [];
    for (let i = 0; i < 16; i++) { if (i === 7 || i === 8) continue; const x = -17.3 + i * 2.307; list.push([x, 13.9, 0]); } for (let i = 0; i < 16; i++) list.push([-17.3 + i * 2.307, -13.9, Math.PI]);
    for (let i = 0; i < 12; i++) { const z = -12.3 + i * 2.236; list.push([19.1, z, Math.PI / 2], [-19.1, z, -Math.PI / 2]); }
    const y = GROUND + .75;
    scene.add(inst(arch(1.35, 2.5, .08), std("#f0e4c8"), list.map(a => [a[0], y - .08, a[1], 1, 1, 1, null, a[2]])));
    glass = new T.MeshStandardMaterial({ color: "#35504a", roughness: .25, metalness: .3, emissive: "#ffb765", emissiveIntensity: 0 });
    scene.add(inst(arch(1.05, 2.25, .12), glass, list.map(a => [a[0], y, a[1], 1, 1, 1, null, a[2]])));
    /* portal */
    const portal = new T.Mesh(arch(4.4, 4.25, 1), std("#e4cfa0")); portal.position.set(0, GROUND, 13.9); portal.castShadow = true; scene.add(portal);
    const door = new T.Mesh(arch(2.7, 3.2, .1), new T.MeshStandardMaterial({ color: "#2c5046", roughness: .4, emissive: "#ffb765", emissiveIntensity: 0 })); door.position.set(0, GROUND, 14.92); scene.add(door); pools.push(door.material);
    /* slab edge and cornice */
    boxes.push([0, -.09, 0, 38.8, .18, 28.4, "#e9dcbd"]); floors.push([0, .01, 0, 37.5, .02, 27.1, "#d8ceb6"]);
    [[0, 13.95, 38.6, .22], [0, -13.95, 38.6, .22]].forEach(a => boxes.push([a[0], .2, a[1], a[2], .4, a[3], "#e4cfa0"])); [[19.15, 28], [-19.15, 28]].forEach(a => boxes.push([a[0], .2, 0, .22, .4, a[1], "#e4cfa0"]));

    /* front garden */
    const o = [], add = (x, y0, z, w, h, d, c, ry) => o.push([x, GROUND + y0 + h / 2, z, w, h, d, c, ry]);
    add(0, 0, 19.6, 4, .06, 9.4, "#dccca6"); add(0, 0, 18, 36, .05, 1.8, "#d3c299");
    [[-10, 16], [10, 16], [-10, 21.6], [10, 21.6]].forEach(([a, b]) => { add(a, 0, b, 14, .09, 2.4, "#6c8a4b"); add(a, 0, b + 1.2, 14, .16, .12, "#c9a86f"); add(a, 0, b - 1.2, 14, .16, .12, "#c9a86f"); });
    [[-4, 18.9], [4, 18.9], [-9, 18.9], [9, 18.9]].forEach(([a, b]) => { add(a, .28, b, 1.4, .07, .42, "#8d6238"); add(a - .5, 0, b, .08, .28, .36, "#26332c"); add(a + .5, 0, b, .08, .28, .36, "#26332c"); });
    for (const s of [-1, 1]) { add(s * 25.5, 0, 0, 7, .09, 25, "#7d9a56"); add(s * 21.2, 0, 1, 1.5, .05, 34, "#dccca6"); add(s * 25.5, 0, 12.7, 7.2, .16, .16, "#c9a86f"); add(s * 25.5, 0, -12.7, 7.2, .16, .16, "#c9a86f"); add(s * 22, 0, 0, .16, .16, 25.4, "#c9a86f"); for (let i = 0; i < 4; i++) add(s * 21.2, 0, -9 + i * 6.4, .42, .42, 1.4, "#8d6238"); }
    add(0, 0, -17.6, 60, .06, 5, "#cfc09a"); for (let i = 0; i < 9; i++) { const x = -20 + i * 4.6; add(x + 2.3, .06, -17.6, .08, .01, 4.4, "#f0e4c8"); if (i % 3 !== 1) { const c = ["#e8dfca", "#7c2f27", "#4b6d7c", "#d5a23c"][i % 4]; add(x, .2, -17.6, 1, .42, 2.2, c); add(x, .62, -17.5, .88, .34, 1.2, "#26332c"); } }
    /* generator */
    add(16.2, 0, 18.4, 2.4, 1.3, 1.3, "#b8842e"); add(16.2, 1.3, 18.4, 2.5, .08, 1.4, "#26332c"); add(17, 1.3, 18.4, .14, .8, .14, "#26332c"); add(15.4, .3, 19.07, .8, .6, .04, "#26332c");
    /* wall and gate */
    for (const s of [-1, 1]) { add(s * 11, 0, 24, 16.4, .9, .25, "#d9bd86"); add(s * 11, .9, 24, 16.6, .1, .35, "#f0e4c8"); add(s * 2.7, 0, 24, .7, 1.9, .7, "#e4cfa0"); add(s * 2.7, 1.9, 24, .9, .12, .9, "#f0e4c8"); }
    /* street */
    add(0, 0, 28.2, 220, .02, 5.4, "#4a4b45"); for (let i = -26; i < 27; i++) add(i * 4, .02, 28.2, 1.6, .01, .1, "#d9cda9"); add(0, 0, 25.1, 220, .06, .8, "#c8b98f");
    scene.add(inst(new T.BoxGeometry(1, 1, 1), std("#ffffff"), o, true));

    /* city around, only shapes in the haze */
    const city = [], win = [];
    for (let i = 0; i < 150; i++) { const a = rnd() * Math.PI * 2, r = 62 + rnd() * 62, w = 5 + rnd() * 7, h = 2.5 + rnd() * rnd() * 13, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(z - 28) < 9) continue; city.push([x, GROUND + h / 2, z, w, h, 5 + rnd() * 6, ["#c4a878", "#b89a6b", "#cfb78a", "#a98d62"][i % 4]]); const f = Math.sign(-z) || 1; for (let k = 0; k < 4; k++) if (rnd() < .6) win.push([x + (rnd() - .5) * w * .8, GROUND + .8 + rnd() * (h - 1.2), z + f * 5.6, .4, .55, .05]); }
    scene.add(inst(new T.BoxGeometry(1, 1, 1), std("#ffffff"), city));
    const wm = new T.MeshBasicMaterial({ color: "#ffc27a", transparent: true, opacity: 0 }); scene.add(inst(new T.BoxGeometry(1, 1, 1), wm, win)); wm.userData.city = 1; pools.push(wm);

    /* palms, orange trees and shrubs */
    const palms = []; [[-16, 16], [-12.5, 16], [-8.5, 16], [-5, 16], [5, 16], [8.5, 16], [12.5, 16], [-15, 21.7], [-10, 21.7], [-5.4, 21.7], [5.4, 21.7], [10, 21.7], [15, 21.7], [-23, 6], [-24, -4], [-22.5, -12], [23, 4], [24, -6], [22.6, -13], [-28, 18], [27, 18], [-34, 4], [33, -8], [26, 9], [27.5, -1], [25, -9.5], [-26, 10], [-27.6, 1], [-25.6, -8.6]].forEach(p => palms.push([p[0], p[1], .8 + rnd() * .5]));
    const trunk = new T.CylinderGeometry(.1, .17, 1, 7); trunk.translate(0, .5, 0);
    scene.add(inst(trunk, std("#7d5f3c"), palms.map(p => [p[0], GROUND, p[1], p[2], 3.1 * p[2], p[2]]), true));
    palmCrowns = inst(crown(13, 1.75, .13), lit(new T.MeshStandardMaterial({ color: "#6b8b48", roughness: .8, side: T.DoubleSide }), ".02"), palms.map((p, i) => [p[0], GROUND + 3.05 * p[2], p[1], p[2], p[2], p[2], ["#6f8f49", "#5e8042", "#7c9850"][i % 3], i]), true); scene.add(palmCrowns);
    const leaf = [], stem = [], bush = [], fruit = [];
    for (const p of byId.garden.p) {
      const n = Math.round(p[2] * p[3] / 1900);
      for (let i = 0; i < n; i++) { const a = p[0] + 16 + rnd() * (p[2] - 32), b = p[1] + 14 + rnd() * (p[3] - 28); if (p[2] > 100 && Math.abs(a - 326) < 34 && Math.abs(b - 440) < 26) continue; const k = .55 + rnd() * .35; stem.push([X(a), 0, Z(b), k, 1.05 * k, k]);[[0, 0, 1], [.32, -.12, .75], [-.28, -.08, .8]].forEach(([u, v, m]) => leaf.push([X(a) + u * k, (1.35 + v) * k, Z(b) + u * .7 * k, .56 * k * m, .5 * k * m, .56 * k * m, ["#547a3a", "#628a42", "#486c35"][i % 3]])); for (let f = 0; f < 5; f++) { const t = rnd() * 6.28; fruit.push([X(a) + Math.cos(t) * .5 * k, (1.15 + rnd() * .4) * k, Z(b) + Math.sin(t) * .5 * k, .06, .06, .06]); } }
      for (let i = 0; i < n * 3; i++) bush.push([X(p[0] + 7 + rnd() * (p[2] - 14)), .1, Z(p[1] + 7 + rnd() * (p[3] - 14)), .18 + rnd() * .12, .14 + rnd() * .14, .18 + rnd() * .12, ["#6d9247", "#517539", "#86a354"][i % 3]]);
    }
    for (let i = 0; i < 90; i++) { const s = [[-10, 16], [10, 16], [-10, 21.6], [10, 21.6]][i % 4]; bush.push([s[0] + (rnd() - .5) * 13, GROUND + .2, s[1] + (rnd() - .5) * 1.8, .25, .2 + rnd() * .15, .25, ["#6d9247", "#517539", "#86a354"][i % 3]]); }
    pots.forEach(([x, y], i) => { bush.push([X(x), .55, Z(y), .27, .32, .27, i % 2 ? "#5f8a43" : "#7c9a4c"]); });
    const cone = new T.CylinderGeometry(.03, .82, .34, 8); scene.add(inst(cone, lit(std("#ffffff")), shades, true));
    for (let i = 0; i < 70; i++) { const q = i % 2 ? 1 : -1; bush.push([q * (22.8 + rnd() * 5.6), GROUND + .25, -12 + rnd() * 24, .3 + rnd() * .25, .3 + rnd() * .25, .3 + rnd() * .25, ["#6d9247", "#517539", "#86a354"][i % 3]]); }
    const ico = new T.IcosahedronGeometry(1, 1), st2 = new T.CylinderGeometry(.05, .07, 1, 6); st2.translate(0, .5, 0);
    scene.add(inst(st2, lit(std("#6d5235")), stem, true), inst(ico, lit(std("#ffffff"), ".03"), leaf, true), inst(ico, lit(std("#ffffff")), bush, true), inst(new T.SphereGeometry(1, 6, 5), lit(std("#e08a2c")), fruit));
    /* courtyard pool */
    boxes.push([X(326), .1, Z(440), 2.7, .2, 1.9, "#e4cfa0"], [X(326), .3, Z(440), .3, .5, .3, "#f0e4c8"]);
    const water = new T.Mesh(new T.PlaneGeometry(2.4, 1.6, 24, 16), lit(new T.MeshStandardMaterial({ color: "#4f8f8c", roughness: .12, metalness: .35 }))); water.rotation.x = -Math.PI / 2; water.position.set(X(326), .215, Z(440)); scene.add(water);
    const wp = water.geometry.attributes.position; tick.push(() => { for (let i = 0; i < wp.count; i++) { const d = Math.hypot(wp.getX(i), wp.getY(i)); wp.setZ(i, Math.sin(d * 9 - time * 4) * .012); } wp.needsUpdate = true; water.geometry.computeVertexNormals(); });

    /* traffic */
    for (let i = 0; i < 8; i++) cars.push({ x: -100 + i * 26 + rnd() * 9, d: i % 2 ? 1 : -1, v: 6 + rnd() * 4, c: ["#e8dfca", "#7c2f27", "#d5a23c", "#3e5b66", "#e8dfca", "#4b4f4a", "#d5a23c", "#a9b0a5"][i] });
    const cg = new T.BoxGeometry(1, 1, 1); carBody = new T.InstancedMesh(cg, std("#ffffff", { roughness: .4 }), 16); carLight = new T.InstancedMesh(cg, new T.MeshBasicMaterial({ color: "#ffe6b8" }), 8); carBody.frustumCulled = carLight.frustumCulled = false; scene.add(carBody, carLight);
    cars.forEach((c, i) => { carBody.setColorAt(i * 2, C.set(c.c)); carBody.setColorAt(i * 2 + 1, C.set("#26332c")); });
    tick.push(dt => {
      cars.forEach((c, i) => { c.x += c.d * c.v * dt; if (Math.abs(c.x) > 105) c.x = -c.d * 105; const z = 28.2 + c.d * 1.35, put = (m, k, x, y0, w, h, d) => { O.rotation.set(0, 0, 0); O.position.set(x, GROUND + y0, z); O.scale.set(w, h, d); O.updateMatrix(); m.setMatrixAt(k, O.matrix); }; put(carBody, i * 2, c.x, .42, 2.1, .4, .95); put(carBody, i * 2 + 1, c.x - c.d * .1, .76, 1.15, .32, .85); put(carLight, i, c.x + c.d * 1.06, .44, .04, .12, night() > .3 ? .8 : 0.001); });
      carBody.instanceMatrix.needsUpdate = carLight.instanceMatrix.needsUpdate = true;
    });
  }

  /* ---------- roof: lifts off in the opening, comes back when the roof is chosen ---------- */
  let panels;
  function makeRoof() {
    roof = new T.Group();
    const s = new T.Shape(); s.moveTo(-19, -13.8); s.lineTo(19, -13.8); s.lineTo(19, 13.8); s.lineTo(-19, 13.8); s.closePath();
    const h = new T.Path(), a = X(200), b = X(570), c = -Z(150), d = -Z(352); h.moveTo(a, c); h.lineTo(b, c); h.lineTo(b, d); h.lineTo(X(420), d); h.lineTo(X(420), -Z(524)); h.lineTo(a, -Z(524)); h.closePath(); s.holes.push(h);
    const M = (c, o) => { const m = new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .9, transparent: true }, o)); roofMats.push(m); return m; };
    const slab = new T.Mesh(new T.ExtrudeGeometry(s, { depth: .3, bevelEnabled: false }), M("#d8c49a")); slab.rotation.x = -Math.PI / 2; slab.castShadow = slab.receiveShadow = true; roof.add(slab);
    const list = [], add = (x, y, z, w, hh, dd, c) => list.push([x, y + hh / 2, z, w, hh, dd, c]);
    [[0, 13.7, 38, .25], [0, -13.7, 38, .25]].forEach(q => add(q[0], .3, q[1], q[2], .5, q[3], "#e9d6aa")); [18.9, -18.9].forEach(x => add(x, .3, 0, .25, .5, 27.6, "#e9d6aa"));
    for (let i = 0; i < 7; i++) add(-16.4 + (i % 2) * 1.2, .3, -4 + i * 2.1, .9, .7, .7, "#dfe3da");
    [[15.6, -4], [15.6, 0], [15.6, 4]].forEach(p => { add(p[0], .3, p[1], 1.5, .25, 1.5, "#26332c"); add(p[0], .55, p[1], 1.3, 1.1, 1.3, "#e8dfca"); });
    roof.add(inst(new T.BoxGeometry(1, 1, 1), M("#ffffff"), list, true));
    const pl = []; for (let r = 0; r < 2; r++) for (let i = 0; i < 15; i++) pl.push([-15.4 + i * 2.2, .75, -11.9 + r * 2.2, 1.9, .06, 1.5]);
    for (let i = 0; i < 6; i++) pl.push([5 + i * 2.2, .75, 9, 1.9, .06, 1.5], [5 + i * 2.2, .75, 11.4, 1.9, .06, 1.5]);
    panels = inst(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: "#c99a4b", roughness: .5, transparent: true, depthWrite: false }), pl, true); pl.forEach((p, i) => { O.position.set(p[0], p[1], p[2]); O.rotation.set(.32, 0, 0); O.scale.set(p[3], p[4], p[5]); O.updateMatrix(); panels.setMatrixAt(i, O.matrix); }); panels.castShadow = false; roof.add(panels);
    roof.position.y = 1.52; scene.add(roof);
  }

  /* ---------- people ---------- */
  const COAT = ["#33463f", "#7c2f27", "#c99a4b", "#e8dfca", "#4b6d7c", "#5f5147", "#8a9a72"];
  let bodies, heads, walkers = [], sitters = [];
  function people() {
    const P = [[[96, 91], [650, 91]], [[660, 100], [660, 335]], [[620, 356], [620, 520]], [[104, 110], [104, 455]], [[150, 120], [150, 300]], [[186, 160], [186, 460]], [[210, 330], [430, 335], [560, 340]], [[430, 280], [560, 270], [560, 160]], [[215, 160], [215, 540], [420, 540]]];
    for (let i = 0; i < 34; i++) { const pts = P[i % P.length].map(p => [X(p[0]), Z(p[1])]); walkers.push({ pts, y: 0, u: rnd(), v: .5 + rnd() * .5, o: (rnd() - .5) * .7, c: i % 7, leave: 15.5 + rnd() * 3.2, come: 7 + rnd() * 1.6 }); }
    for (let i = 0; i < 16; i++) walkers.push({ pts: i % 2 ? [[0, 15.4], [0, 25], [i * 3 - 24, 25.1]] : [[-16, 18], [16, 18]], y: GROUND, u: rnd(), v: .6 + rnd() * .5, o: (rnd() - .5) * 1.1, c: (i * 3) % 7, leave: 17.5 + rnd() * 3, come: 6.4 + rnd() * 1.4 });
    walkers.forEach(w => { w.len = 0; w.seg = []; for (let i = 1; i < w.pts.length; i++) { const l = Math.hypot(w.pts[i][0] - w.pts[i - 1][0], w.pts[i][1] - w.pts[i - 1][1]); w.seg.push(l); w.len += l; } w.k = 0; });
    for (const id in seats) seats[id].forEach(s => { if (rnd() < .72) sitters.push({ id, s, c: Math.floor(rnd() * 7), k: 0, h: rnd() }); });
    const N = walkers.length + sitters.length, bg = new T.CapsuleGeometry(.12, .34, 3, 8); bg.translate(0, .36, 0);
    bodies = new T.InstancedMesh(bg, lit(new T.MeshStandardMaterial({ roughness: .85 })), N); heads = new T.InstancedMesh(new T.SphereGeometry(.1, 10, 8), lit(new T.MeshStandardMaterial({ roughness: .7 })), N);
    [...walkers, ...sitters].forEach((w, i) => { bodies.setColorAt(i, C.set(COAT[w.c])); heads.setColorAt(i, C.set(["#c79268", "#a8744d", "#5a3a2a", "#d6a67c"][i % 4])); });
    bodies.castShadow = true; bodies.frustumCulled = heads.frustumCulled = false; scene.add(bodies, heads);
    const put = (i, x, y, z, ry, k, sit) => { O.rotation.set(0, ry, 0); O.scale.setScalar(Math.max(.0001, k)); O.position.set(x, y, z); O.updateMatrix(); bodies.setMatrixAt(i, O.matrix); O.position.y = y + .74 * k; O.updateMatrix(); heads.setMatrixAt(i, O.matrix); };
    /* which classes are full changes with the hour */
    const full = (id, h) => { if (h < 8 || h > 16.4) return 0; if (/^off|dean|asst|exam|staff/.test(id)) return h < 15.5 ? 1 : 0; if (id === "cafe") return h > 10.5 && h < 14 ? 1 : .35; let n = Math.floor(h * .8); for (const c of id) n += c.charCodeAt(0) * 3; return n % 3 ? 1 : 0; };
    tick.push(dt => {
      walkers.forEach((w, i) => {
        const here = hour > w.come && hour < w.leave ? 1 : 0; w.k = damp(w.k, here, 4, dt); w.u += w.v * dt / w.len; let u = w.u % 2; const back = u > 1; if (back) u = 2 - u;
        let d = u * w.len, n = 0; while (n < w.seg.length - 1 && d > w.seg[n]) d -= w.seg[n++]; const a = w.pts[n], b = w.pts[n + 1], f = d / w.seg[n], dx = (b[0] - a[0]) / w.seg[n], dz = (b[1] - a[1]) / w.seg[n];
        put(i, lerp(a[0], b[0], f) - dz * w.o, w.y + .04 + Math.abs(Math.sin(time * 6 * w.v + i)) * .03, lerp(a[1], b[1], f) + dx * w.o, Math.atan2(dx, dz) + (back ? Math.PI : 0), w.k);
      });
      sitters.forEach((w, i) => { const f = full(w.id, hour); w.k = damp(w.k, w.h < f ? .92 : 0, 3, dt); put(walkers.length + i, w.s[0], w.s[1] - .02, w.s[2], Math.sin(time * .5 + i) * .2, w.k); });
      bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    });
  }

  /* ---------- things that show the state of the ideas ---------- */
  let litter, plants, plantK = [], motes, moteData = [], ring;
  function signs() {
    litter = new T.InstancedMesh(new T.CylinderGeometry(.05, .05, .2, 7), lit(new T.MeshStandardMaterial({ roughness: .4 })), 90); litter.count = 0; litter.frustumCulled = false; scene.add(litter);
    plants = new T.InstancedMesh(crown(11, .55, .09), lit(new T.MeshStandardMaterial({ color: "#7fae55", roughness: .8, side: T.DoubleSide }), ".05"), 60); plants.count = 0; plants.castShadow = true; plants.frustumCulled = false; scene.add(plants);
    const N = 240, g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute("info", new T.Float32BufferAttribute(new Float32Array(N * 2), 2));
    motes = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 1 } }, vertexShader: "attribute vec2 info;varying vec2 v;uniform float px;void main(){v=info;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=px*(40.+30.*info.y)/-m.z;}", fragmentShader: "varying vec2 v;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,.05,d)*v.x;gl_FragColor=vec4(mix(vec3(1.,.74,.36),vec3(.66,.85,.45),step(.5,v.y)),a);}" }));
    motes.frustumCulled = false; scene.add(motes); for (let i = 0; i < N; i++) moteData.push({ t: rnd() * 5, life: 0 });
    ring = new T.Mesh(new T.RingGeometry(.92, 1, 64), new T.MeshBasicMaterial({ color: "#e9c987", transparent: true, opacity: 0, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .3; ring.t = 9; scene.add(ring);
    tick.push(dt => {
      const p = motes.geometry.attributes.position, f = motes.geometry.attributes.info, leaky = rooms.filter(r => r.p && (data[r.id] || {}).leak && !["roof", "yard"].includes(r.id));
      moteData.forEach((m, i) => {
        m.t += dt;
        if (m.t > m.life) { m.t = 0; m.life = 3 + rnd() * 4; m.burst = 0; const r = leaky[Math.floor(rnd() * leaky.length)]; if (r) { const q = r.p[Math.floor(rnd() * r.p.length)]; m.x = X(q[0] + rnd() * q[2]); m.z = Z(q[1] + rnd() * q[3]); m.a = 1; } else m.a = 0; }
        const k = m.t / m.life; p.setXYZ(i, (m.x || 0) + Math.sin(time + i) * .15 + (m.vx || 0) * k * m.burst, (m.y0 && m.burst ? m.y0 : .4) + k * 3.2, (m.z || 0) + Math.cos(time * .8 + i) * .15 + (m.vz || 0) * k * m.burst); f.setXY(i, Math.sin(k * Math.PI) * m.a * (m.burst ? .95 : .15 + .55 * night()), m.burst ? 1 : 0);
      });
      p.needsUpdate = f.needsUpdate = true;
      ring.t += dt; const k = clamp(ring.t / 1.4, 0, 1); ring.scale.setScalar(.4 + ease(k) * 5); ring.material.opacity = (1 - k) * .9;
      for (let i = 0; i < plants.count; i++) { const q = plantK[i]; q.k = damp(q.k, 1, 1.6, dt); O.position.set(q.x, .1 + .3 * q.k, q.z); O.rotation.set(0, i, 0); O.scale.setScalar(q.k * q.s); O.updateMatrix(); plants.setMatrixAt(i, O.matrix); } plants.instanceMatrix.needsUpdate = true;
    });
  }
  function burst(id) {
    const c = centre(id); ring.position.set(c.x, id === "roof" ? 2.6 : id === "yard" ? GROUND + .2 : .35, c.z); ring.t = 0;
    for (let i = 0; i < 70; i++) { const m = moteData[i], a = rnd() * 6.28, r = 1 + rnd() * 2.4; Object.assign(m, { t: 0, life: 1.6 + rnd() * 1.6, burst: 1, a: 1, x: c.x, z: c.z, vx: Math.cos(a) * r, vz: Math.sin(a) * r, y0: ring.position.y }); }
  }

  /* ---------- hour of the day ---------- */
  const DAY = [[0, "#0c1930", "#2a3d4d", "#9db4d6", 1.05, "#6f88a8", 1.1], [5, "#1a2a42", "#6b5a5c", "#8ea6c9", .7, "#6b7a8c", 1], [6.4, "#5f86a6", "#f0b680", "#ffb775", 1.9, "#d8c4a8", 1.1], [9, "#5e9bc2", "#e9e0c6", "#fff0d8", 3, "#e6e6da", 1.5], [14.5, "#6199bd", "#ece2c4", "#ffeccb", 3, "#e9e4d2", 1.5], [16.6, "#6a90a8", "#f5d096", "#ffdcaa", 3, "#e9dcc4", 1.6], [17.8, "#50688a", "#efab78", "#ffb27a", 2.5, "#c9b6ae", 1.5], [18.8, "#24375a", "#a8787a", "#d9a08a", .8, "#8f8ba6", 1.3], [20, "#10203a", "#3a4a5c", "#9db4d6", .95, "#6f88a8", 1.15], [24, "#0c1930", "#2a3d4d", "#9db4d6", 1.05, "#6f88a8", 1.1]].map(k => [k[0], new T.Color(k[1]), new T.Color(k[2]), new T.Color(k[3]), k[4], new T.Color(k[5]), k[6]]);
  const night = () => clamp(hour < 12 ? (6.6 - hour) / 1.4 : (hour - 17.6) / 1.6, 0, 1);
  function skyAt() {
    let i = 0; while (i < DAY.length - 2 && hour >= DAY[i + 1][0]) i++; const a = DAY[i], b = DAY[i + 1], k = (hour - a[0]) / (b[0] - a[0]);
    sky.material.uniforms.a.value.lerpColors(a[1], b[1], k); sky.material.uniforms.b.value.lerpColors(a[2], b[2], k); scene.fog.color.copy(sky.material.uniforms.b.value);
    sun.color.lerpColors(a[3], b[3], k); sun.intensity = lerp(a[4], b[4], k); hemi.color.lerpColors(a[5], b[5], k); hemi.intensity = lerp(a[6], b[6], k);
    const day = hour > 5.7 && hour < 18.9, t = (clamp(hour, 5.7, 18.9) - 5.7) / 13.2 * Math.PI; if (day) sun.position.set(Math.cos(t) * -46, 8 + Math.sin(t) * 40, 24); else sun.position.set(-20, 44, 22);
    sky.material.uniforms.s.value.copy(sun.position).normalize(); sky.material.uniforms.d.value = day ? 1 : 0; sky.material.uniforms.c.value.copy(sun.color);
    const n = night(); stars.material.uniforms.o.value = n; glass.emissiveIntensity = n * .55; pools.forEach(m => m.userData.city ? m.opacity = n * .75 : m.emissiveIntensity = n * .5);
    U.uK.value = .5 + n * 1.5; renderer.toneMappingExposure = 1.02 + n * .22;
  }

  const lamp = {}, AMBER = [1, .64, .27], GREEN = [.62, .86, .56], WHITE = [1, .9, .72];
  function lights(dt) {
    lg.globalCompositeOperation = "source-over"; lg.fillStyle = "#000"; lg.fillRect(0, 0, 380, 278); lg.globalCompositeOperation = "lighten";
    for (const r of rooms) {
      if (!r.p || r.id === "roof" || r.id === "yard" || r.id === "all") continue;
      const d = data[r.id] || {}, l = lamp[r.id] = lamp[r.id] || { i: 0, c: WHITE.slice(), h: rnd() };
      const work = hour > 7.4 + l.h * .6 && hour < 16.6 + l.h * 2.2; let want = work ? .8 : 0, col = WHITE;
      if (d.leak) { want = 1; if (!work) col = AMBER; } else if (!work && d.res) { want = .16; col = GREEN; }
      if (r.id === "garden") want = night() * .3; if (r.id === "corr" && want) want *= work ? .5 : .42;
      if (selected === r.id) want = Math.max(want, work || d.leak ? .75 : .2); else if (hover === r.id) want += .35;
      if (d.leak && !work) want *= .94 + .06 * Math.sin(time * 1.5 + l.h * 9);
      l.i = damp(l.i, want, 3.2, dt); for (let k = 0; k < 3; k++) l.c[k] = damp(l.c[k], col[k], 3, dt);
      const q = Math.min(1, l.i) * 255; lg.fillStyle = `rgb(${l.c[0] * q | 0},${l.c[1] * q | 0},${l.c[2] * q | 0})`; r.p.forEach(p => lg.fillRect(p[0] / 2, p[1] / 2, p[2] / 2, p[3] / 2));
    }
    U.uRoom.value.needsUpdate = true;
  }

  /* ---------- camera ---------- */
  const V = { th: .55, ph: .83, r: 47, x: 0, y: 0, z: 0, sx: 0, sy: 0 }, W = Object.assign({}, V);
  let W0 = 1, H0 = 1, drag = null, idle = 0;
  const narrow = () => W0 < 820;
  function centre(id) { const r = byId[id]; if (!r || !r.p || id === "all") return { x: 0, z: 0, s: 30 }; if (id === "yard") return { x: 0, z: 19, s: 15 }; if (id === "roof") return { x: 0, z: 0, s: 26 }; if (id === "corr") return { x: X(330), z: Z(180), s: 20 }; const p = r.p[0]; return { x: X(p[0] + p[2] / 2), z: Z(p[1] + p[3] / 2), s: Math.max(p[2], p[3]) * S }; }
  function fit() { const a = W0 / H0; return narrow() ? clamp(47 / Math.max(a, .45), 58, 102) : clamp(60 * Math.max(1, 1.7 / a), 58, 84); }
  function home() { Object.assign(W, { th: .55, ph: .86, r: fit(), x: 0, y: -.5, z: .8 }); }
  function shift() { const rtl = document.documentElement.dir === "rtl", s = rtl ? 1 : -1; if (narrow()) { W.sx = 0; W.sy = H0 * .17; } else { W.sy = H0 * .045; W.sx = selected ? -s * Math.min(230, W0 * .15) : s * Math.min(300, W0 * .17); } }

  L.focus = id => {
    selected = id || null; idle = 0; intro = Math.max(intro, 99); roofWant = id === "roof" ? 1 : 0;
    if (!id) home(); else { const c = centre(id); Object.assign(W, { x: c.x, y: id === "yard" ? GROUND + .5 : id === "roof" ? 1.5 : .3, z: c.z, r: clamp(c.s * 2.2 + 8, 14, id === "roof" ? 48 : 42) * (narrow() ? 1.35 : 1), ph: id === "yard" ? 1.12 : id === "all" ? .86 : id === "roof" ? .8 : .72, th: V.th > 1.2 || V.th < -1.2 ? .4 : clamp(V.th, -.6, .75) }); if (id === "all") W.r = fit(); }
    shift(); wake();
  };
  L.hour = h => { if (h != null) { hour = (h + 24) % 24; wake(); } return hour; };
  L.auto = a => { if (a != null) auto = a; return auto; };
  L.pulse = burst;
  L.zoom = k => { W.r = clamp(W.r * k, 10, 104); wake(); };
  L.info = () => Object.assign({ dpr }, renderer.info.render);
  L.skip = () => { intro = 99; };

  L.sync = d => {
    data = d; if (!L.ready) return;
    let n = 0; const spots = []; for (const id in d) if (d[id].waste && litterSpots[id]) spots.push(...litterSpots[id].slice(0, Math.min(26, 5 + d[id].waste * 5)));
    spots.slice(0, 90).forEach((s, i) => { O.position.set(s[0], .1, s[1]); O.rotation.set(Math.PI / 2, 0, i * 1.7); O.scale.setScalar(.75); O.updateMatrix(); litter.setMatrixAt(i, O.matrix); litter.setColorAt(i, C.set(["#b9d3cf", "#f4ecdb", "#86a8a4"][i % 3])); n++; }); litter.count = n; litter.instanceMatrix.needsUpdate = true; if (litter.instanceColor) litter.instanceColor.needsUpdate = true;
    const old = plantK; plantK = []; for (const id in d) for (let i = 0; i < Math.min(4, d[id].done || 0) * 3 && plantK.length < 60; i++) { const key = id + i, was = old.find(o => o.key === key), sp = id === "yard" || id === "roof" || id === "all" ? [centre("garden").x + i - 3, centre("garden").z - 4] : litterSpots[id][20 - i]; plantK.push({ key, x: sp[0], z: sp[1], s: 1 + (i % 3) * .3, k: was ? was.k : 0 }); } plants.count = plantK.length;
    makePins(); wake();
  };

  /* ---------- pins ---------- */
  let pins = [], tip;
  function makePins() {
    pinsEl.querySelectorAll(".pin3").forEach(p => p.remove()); pins = [];
    for (const r of rooms) { const d = data[r.id]; if (!d || !d.open) continue; const b = document.createElement("button"); b.type = "button"; b.className = "pin3" + (d.leak ? " leak" : ""); b.dataset.room = r.id; b.innerHTML = `<i><u>${d.open}</u></i><span></span>`; b.lastChild.textContent = on.name(r.id); b.setAttribute("aria-label", on.name(r.id) + ": " + d.open); b.onclick = () => on.pick(r.id); b.onmouseenter = b.onfocus = () => hover = r.id; b.onmouseleave = b.onblur = () => hover = null; pinsEl.appendChild(b); const c = centre(r.id); pins.push({ b, id: r.id, v: new T.Vector3(r.id === "all" ? X(385) : r.id === "corr" ? X(141) : r.id === "yard" ? -8 : r.id === "roof" ? -13 : c.x, r.id === "yard" ? GROUND + 1.6 : r.id === "roof" ? 4.6 : 1.9, r.id === "all" ? Z(290) : r.id === "corr" ? Z(240) : r.id === "roof" ? -13 : r.id === "yard" ? 16.5 : c.z) }); }
  }
  const pv = new T.Vector3();
  function movePins() {
    const show = intro > 5.2; pinsEl.classList.toggle("on", show);
    for (const p of pins) { pv.copy(p.v).project(cam); const x = (pv.x * .5 + .5) * W0, y = (-pv.y * .5 + .5) * H0; p.b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; p.b.classList.toggle("sel", selected === p.id); p.b.classList.toggle("dimmed", !!selected && selected !== p.id); p.b.hidden = selected === "roof" && p.id !== "roof"; }
    if (tip.id && hover === tip.id) { const c = centre(tip.id); pv.set(c.x, 1.8, c.z).project(cam); tip.style.transform = `translate(${((pv.x * .5 + .5) * W0).toFixed(1)}px,${((-pv.y * .5 + .5) * H0).toFixed(1)}px)`; tip.style.opacity = 1; } else tip.style.opacity = 0;
  }

  /* ---------- pointer ---------- */
  const ray = new T.Raycaster(), mouse = new T.Vector2(), hit = new T.Vector3();
  function pickAt(e) {
    const b = renderer.domElement.getBoundingClientRect(); mouse.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(mouse, cam);
    if (roofK > .5 && ray.intersectObject(roof, true).length) return "roof";
    const pl = new T.Plane(new T.Vector3(0, 1, 0), 0); if (ray.ray.intersectPlane(pl, hit)) { const px = hit.x / S + OX, py = hit.z / S + OZ; if (px > 6 && px < 754 && py > 16 && py < 556) return (roomAt(px, py) || {}).id || null; }
    pl.constant = -GROUND; if (ray.ray.intersectPlane(pl, hit) && Math.abs(hit.x) < 19 && hit.z > 14 && hit.z < 24.5) return "yard"; return null;
  }
  function pointer(cv) {
    cv.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, th: W.th, ph: W.ph, m: 0 }; cv.setPointerCapture(e.pointerId); wake(); });
    cv.addEventListener("pointermove", e => {
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m = Math.max(drag.m, Math.hypot(dx, dy)); if (drag.m > 5) { intro = Math.max(intro, 99); W.th = drag.th - dx * .006; if (e.pointerType === "mouse") W.ph = clamp(drag.ph - dy * .004, .3, 1.32); idle = 0; } }
      else if (e.pointerType === "mouse" && intro > 5) { const id = pickAt(e); if (id !== hover) { hover = id; tip.id = id && !(data[id] || {}).open ? id : null; if (tip.id) tip.textContent = on.name(id); } cv.style.cursor = id ? "pointer" : "grab"; }
    });
    const up = e => { if (drag && drag.m <= 5 && e.type === "pointerup") { if (intro < 5) L.skip(); else { const id = pickAt(e); if (id) on.pick(id); } } drag = null; };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", () => { if (!drag) hover = null; });
  }

  /* ---------- frame ---------- */
  let dpr = 1, slow = 0, frames = 0, spent = 0, sh = 0;
  L.step = (dt, real) => {
    time += dt; U.uTime.value = time; idle += dt;
    if (auto && intro > 6 && !selected && !drag) { hour = (hour + dt * (night() > .9 ? .16 : .42)) % 24; }
    if (intro < 6) {
      intro += real || dt; const k = ease(clamp((intro - 1.1) / 4, 0, 1)), h = fit();
      Object.assign(V, { th: lerp(-.32, .55, k), ph: lerp(1.45, .86, k), r: lerp(33, h, k), x: 0, y: lerp(-.6, -.5, k), z: lerp(5, .8, k) }); Object.assign(W, { th: .55, ph: .86, r: h, x: 0, y: -.5, z: .8 }); shift(); V.sx = W.sx * k; V.sy = W.sy * k; roofK = 1 - ease(clamp((intro - 1.7) / 2.6, 0, 1));
    } else {
      if (!drag && !still && idle > 2.5) W.th += Math.sin(time * .12) * dt * .022;
      for (const k in V) V[k] = damp(V[k], W[k], drag ? 12 : 2.6, dt); roofK = damp(roofK, roofWant, 2.6, dt); if (Math.abs(roofK - roofWant) < .002) roofK = roofWant;
    }
    roof.position.y = 1.52 + (1 - roofK) * 13; roof.visible = roofK > .02; const solid = roofK > .97; roofMats.forEach(m => { m.opacity = solid ? 1 : clamp(roofK * 1.5, 0, 1); m.transparent = !solid; m.depthWrite = roofK > .3; });
    /* outlines of what the empty roof could hold; real panels once that project is done */
    const built = (data.roof || {}).done > 0; panels.material.color.set(built ? "#274a5c" : "#c99a4b"); panels.material.opacity = clamp(roofK * 1.5, 0, 1) * (built ? 1 : .3); panels.castShadow = built;
    cam.position.set(V.x + Math.sin(V.th) * Math.sin(V.ph) * V.r, V.y + Math.cos(V.ph) * V.r, V.z + Math.cos(V.th) * Math.sin(V.ph) * V.r); if (cam.position.y < GROUND + 1) cam.position.y = GROUND + 1; cam.lookAt(V.x, V.y, V.z); cam.setViewOffset(W0, H0, V.sx, V.sy, W0, H0); cam.updateMatrixWorld();
    scene.fog.near = V.r + 12; scene.fog.far = V.r + 105; skyAt(); lights(dt); tick.forEach(f => f(dt));
    if (screenMesh) { const n = night(); screenMesh.material.color.setRGB(.55 + .2 * n, .72 + .15 * n, .68 + .12 * n); }
    if (sh++ % 3 === 0) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, cam); movePins(); on.time && on.time(hour, intro);
  };
  let screenMesh;
  function loop(now) {
    raf = 0; if (!running || !visible || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(.05, (now - last) / 1000) : .016; if (last) { spent += now - last; if (++frames >= 45 || (spent > 1200 && frames > 3)) { const ms = spent / frames; frames = spent = 0; if (ms > 30 && slow < 5) { slow++; if (dpr > .8) { dpr = Math.max(.75, dpr - .25); renderer.setPixelRatio(dpr); motes.material.uniforms.px.value = dpr; } else if (sun.castShadow) sun.castShadow = false; } } }
    const real = last ? Math.min(1, (now - last) / 1000) : dt; last = now; L.step(dt, real); raf = requestAnimationFrame(loop);
  }
  function wake() { if (L.ready && running && visible && !raf && !document.hidden) raf = requestAnimationFrame(loop); }
  L.run = r => { running = r; last = 0; if (r) { size(); wake(); } };
  function size() { if (!renderer || !el.clientWidth) return; W0 = el.clientWidth; H0 = el.clientHeight; renderer.setSize(W0, H0, false); cam.aspect = W0 / H0; cam.updateProjectionMatrix(); shift(); if (!selected && intro > 5) W.r = fit(); }
  L.size = size; L.turned = () => { shift(); makePins(); };

  L.init = o => {
    el = o.el; pinsEl = o.pins; on = o; rooms = o.rooms; rooms.forEach(r => byId[r.id] = r);
    try { renderer = new T.WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: "high-performance" }); } catch (e) { return false; }
    dpr = Math.min(window.devicePixelRatio || 1, 1.5); renderer.setPixelRatio(dpr); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    scene = new T.Scene(); scene.fog = new T.Fog("#e8b080", 72, 165); cam = new T.PerspectiveCamera(36, 1, .5, 400);
    const mg = mk.getContext("2d"); mg.fillStyle = "#6a6a6a"; mg.fillRect(0, 0, 380, 278);
    rooms.forEach(r => (r.p || []).forEach(([x, y, w, h]) => { if (y > 556) return; mg.save(); mg.beginPath(); mg.rect(x / 2, y / 2, w / 2, h / 2); mg.clip(); const nx = Math.max(1, Math.round(w / 60)), ny = Math.max(1, Math.round(h / 60)); for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) { const cx = (x + (a + .5) * w / nx) / 2, cy = (y + (b + .5) * h / ny) / 2, g = mg.createRadialGradient(cx, cy, 0, cx, cy, 24); g.addColorStop(0, "rgba(255,255,255,.95)"); g.addColorStop(1, "rgba(255,255,255,0)"); mg.fillStyle = g; mg.fillRect(x / 2, y / 2, w / 2, h / 2); } mg.restore(); }));
    U.uRoom.value = new T.CanvasTexture(lm); U.uMask.value = new T.CanvasTexture(mk); [U.uRoom.value, U.uMask.value].forEach(t => { t.flipY = false; t.generateMipmaps = false; t.minFilter = T.LinearFilter; });
    hemi = new T.HemisphereLight("#e9d6b4", "#8a7450", 1); sun = new T.DirectionalLight("#ffcd86", 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -27, right: 27, top: 27, bottom: -27, near: 5, far: 110 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .04; scene.add(hemi, sun);
    sky = new T.Mesh(new T.SphereGeometry(200, 24, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { a: { value: new T.Color() }, b: { value: new T.Color() }, c: { value: new T.Color() }, s: { value: new T.Vector3() }, d: { value: 1 } }, vertexShader: "varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec3 p;uniform vec3 a,b,c,s;uniform float d;void main(){float h=max(0.,p.y);vec3 k=mix(b,a,pow(smoothstep(0.,.55,h),.75));float g=max(0.,dot(normalize(p),s));k+=c*(pow(g,12.)*.22+pow(g,900.)*1.4)*d;gl_FragColor=vec4(k,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}" })); scene.add(sky);
    const sp = []; for (let i = 0; i < 500; i++) { const a = rnd() * 6.28, y = .08 + rnd() * .9, r = Math.sqrt(1 - y * y); sp.push(Math.cos(a) * r * 190, y * 190, Math.sin(a) * r * 190); } const sg = new T.BufferGeometry(); sg.setAttribute("position", new T.Float32BufferAttribute(sp, 3)); stars = new T.Points(sg, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { o: { value: 0 } }, vertexShader: "varying float k;void main(){k=fract(position.x*7.3);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=1.+k*1.6;}", fragmentShader: "varying float k;uniform float o;void main(){gl_FragColor=vec4(.95,.92,.82,o*(.25+k*.6));}" })); scene.add(stars);

    walls(); court(); furnish(); outside(); makeRoof(); people(); signs();
    const box = new T.BoxGeometry(1, 1, 1);
    scene.add(inst(box, lit(new T.MeshStandardMaterial({ roughness: .85 })), boxes, true), inst(box, lit(new T.MeshStandardMaterial({ roughness: .8 })), floors));
    screenMesh = inst(box, new T.MeshBasicMaterial({ color: "#8fb5a9" }), screens); scene.add(screenMesh);
    tip = document.createElement("div"); tip.className = "tip3"; pinsEl.appendChild(tip);
    pointer(o.canvas); new ResizeObserver(size).observe(el); new IntersectionObserver(e => { visible = e[0].isIntersecting; last = 0; wake(); }).observe(el); document.addEventListener("visibilitychange", () => { last = 0; wake(); });
    if (still) { hour = 20.6; home(); Object.assign(V, W); }
    L.ready = true; size(); home(); shift(); L.sync(data); return true;
  };
})();
