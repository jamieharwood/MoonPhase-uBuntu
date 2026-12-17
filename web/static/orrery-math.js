/* Geometry and JPL Keplerian positions for the Solar System orrery.
 *
 * Elements are the same tables Orbitly uses on the server
 * (E. M. Standish, "Approximate Positions of the Planets").
 * This file has no DOM. The canvas view is orrery.js.
 */
(function (root) {
  'use strict';

  var JD_UNIX = 2440587.5;
  var J2000 = 2451545.0;
  var DAY_MS = 86400000;
  var AU_KM = 149597870.7;
  var GM_SUN_KM = 1.32712440018e11;
  var YEAR_DAYS = 365.256363;
  var OBLIQUITY = 23.4392911 * Math.PI / 180;
  var RANGE_START = Date.UTC(1900, 0, 1);
  var RANGE_END = Date.UTC(2100, 11, 31, 23, 59, 59);

  var ORDER = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
  var INNER = ['mercury', 'venus', 'earth', 'mars'];
  var DWARF = { pluto: true };

  var SPEEDS = [
    { id: 'day', daysPerSecond: 1 },
    { id: 'week', daysPerSecond: 7 },
    { id: 'month', daysPerSecond: 30.436875 }
  ];

  /* Table 1 (1800–2050), then Table 2a, then Table 2b {b, c, s, f}. */
  var CATALOG = {
    mercury: {
      table1: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593,
        0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
      table2: [0.38709843, 0.20563661, 7.00559432, 252.25166724, 77.45771895, 48.33961819,
        0.00000000, 0.00002123, -0.00590158, 149472.67486623, 0.15940013, -0.12214182]
    },
    venus: {
      table1: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255,
        0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418],
      table2: [0.72332102, 0.00676399, 3.39777545, 181.97970850, 131.76755713, 76.67261496,
        -0.00000026, -0.00005107, 0.00043494, 58517.81560260, 0.05679648, -0.27274174]
    },
    earth: {
      table1: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0,
        0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
      table2: [1.00000018, 0.01673163, -0.00054346, 100.46691572, 102.93005885, -5.11260389,
        -0.00000003, -0.00003661, -0.01337178, 35999.37306329, 0.31795260, -0.24123856]
    },
    mars: {
      table1: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891,
        0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
      table2: [1.52371243, 0.09336511, 1.85181869, -4.56813164, -23.91744784, 49.71320984,
        0.00000097, 0.00009149, -0.00724757, 19140.29934243, 0.45223625, -0.26852431]
    },
    jupiter: {
      table1: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909,
        -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
      table2: [5.20248019, 0.04853590, 1.29861416, 34.33479152, 14.27495244, 100.29282654,
        -0.00002864, 0.00018026, -0.00322699, 3034.90371757, 0.18199196, 0.13024619],
      table2b: [-0.00012452, 0.06064060, -0.35635438, 38.35125000]
    },
    saturn: {
      table1: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448,
        -0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
      table2: [9.54149883, 0.05550825, 2.49424102, 50.07571329, 92.86136063, 113.63998702,
        -0.00003065, -0.00032044, 0.00451969, 1222.11494724, 0.54179478, -0.25015002],
      table2b: [0.00025899, -0.13434469, 0.87320147, 38.35125000]
    },
    uranus: {
      table1: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503,
        -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
      table2: [19.18797948, 0.04685740, 0.77298127, 314.20276625, 172.43404441, 73.96250215,
        -0.00020455, -0.00001550, -0.00180155, 428.49512595, 0.09266985, 0.05739699],
      table2b: [0.00058331, -0.97731848, 0.17689245, 7.67025000]
    },
    neptune: {
      table1: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574,
        0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
      table2: [30.06952752, 0.00895439, 1.77005520, 304.22289287, 46.68158724, 131.78635853,
        0.00006447, 0.00000818, 0.00022400, 218.46515314, 0.01009938, -0.00606302],
      table2b: [-0.00041348, 0.68346318, -0.10162547, 7.67025000]
    },
    /* Last JPL Table 1 that listed Pluto (1800–2050). No Table 2 was published. */
    pluto: {
      table1: [39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684,
        -0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482]
    }
  };

  /* IAU abbreviation → [en, de, es, fr, pt]. */
  var LANGS = { en: 0, de: 1, es: 2, fr: 3, pt: 4 };
  var NAMES = {
    And: ['Andromeda', 'Andromeda', 'Andrómeda', 'Andromède', 'Andrômeda'],
    Ant: ['Antlia', 'Luftpumpe', 'Máquina Neumática', 'Machine pneumatique', 'Máquina Pneumática'],
    Aps: ['Apus', 'Paradiesvogel', 'Ave del Paraíso', 'Oiseau de paradis', 'Ave do Paraíso'],
    Aql: ['Aquila', 'Adler', 'Águila', 'Aigle', 'Águia'],
    Aqr: ['Aquarius', 'Wassermann', 'Acuario', 'Verseau', 'Aquário'],
    Ara: ['Ara', 'Altar', 'Altar', 'Autel', 'Altar'],
    Ari: ['Aries', 'Widder', 'Aries', 'Bélier', 'Áries'],
    Aur: ['Auriga', 'Fuhrmann', 'Auriga', 'Cocher', 'Cocheiro'],
    Boo: ['Boötes', 'Bärenhüter', 'Boyero', 'Bouvier', 'Boieiro'],
    Cae: ['Caelum', 'Grabstichel', 'Cincel', 'Burin', 'Cinzel'],
    Cam: ['Camelopardalis', 'Giraffe', 'Jirafa', 'Girafe', 'Girafa'],
    Cap: ['Capricornus', 'Steinbock', 'Capricornio', 'Capricorne', 'Capricórnio'],
    Car: ['Carina', 'Kiel', 'Quilla', 'Carène', 'Quilha'],
    Cas: ['Cassiopeia', 'Kassiopeia', 'Casiopea', 'Cassiopée', 'Cassiopeia'],
    Cen: ['Centaurus', 'Zentaur', 'Centauro', 'Centaure', 'Centauro'],
    Cep: ['Cepheus', 'Kepheus', 'Cefeo', 'Céphée', 'Cefeu'],
    Cet: ['Cetus', 'Walfisch', 'Ballena', 'Baleine', 'Baleia'],
    Cha: ['Chamaeleon', 'Chamäleon', 'Camaleón', 'Caméléon', 'Camaleão'],
    Cir: ['Circinus', 'Zirkel', 'Compás', 'Compas', 'Compasso'],
    CMa: ['Canis Major', 'Großer Hund', 'Can Mayor', 'Grand Chien', 'Cão Maior'],
    CMi: ['Canis Minor', 'Kleiner Hund', 'Can Menor', 'Petit Chien', 'Cão Menor'],
    Cnc: ['Cancer', 'Krebs', 'Cáncer', 'Cancer', 'Câncer'],
    Col: ['Columba', 'Taube', 'Paloma', 'Colombe', 'Pomba'],
    Com: ['Coma Berenices', 'Haar der Berenike', 'Cabellera de Berenice', 'Chevelure de Bérénice', 'Cabeleira de Berenice'],
    CrA: ['Corona Australis', 'Südliche Krone', 'Corona Austral', 'Couronne australe', 'Coroa Austral'],
    CrB: ['Corona Borealis', 'Nördliche Krone', 'Corona Boreal', 'Couronne boréale', 'Coroa Boreal'],
    Crt: ['Crater', 'Becher', 'Copa', 'Coupe', 'Taça'],
    Cru: ['Crux', 'Kreuz des Südens', 'Cruz del Sur', 'Croix du Sud', 'Cruzeiro do Sul'],
    Crv: ['Corvus', 'Rabe', 'Cuervo', 'Corbeau', 'Corvo'],
    CVn: ['Canes Venatici', 'Jagdhunde', 'Lebreles', 'Chiens de chasse', 'Cães de Caça'],
    Cyg: ['Cygnus', 'Schwan', 'Cisne', 'Cygne', 'Cisne'],
    Del: ['Delphinus', 'Delphin', 'Delfín', 'Dauphin', 'Delfim'],
    Dor: ['Dorado', 'Schwertfisch', 'Dorado', 'Dorade', 'Dorado'],
    Dra: ['Draco', 'Drache', 'Dragón', 'Dragon', 'Dragão'],
    Equ: ['Equuleus', 'Füllen', 'Caballito', 'Petit Cheval', 'Potro'],
    Eri: ['Eridanus', 'Eridanus', 'Erídano', 'Éridan', 'Erídano'],
    For: ['Fornax', 'Chemischer Ofen', 'Horno', 'Fourneau', 'Fornalha'],
    Gem: ['Gemini', 'Zwillinge', 'Géminis', 'Gémeaux', 'Gêmeos'],
    Gru: ['Grus', 'Kranich', 'Grulla', 'Grue', 'Grou'],
    Her: ['Hercules', 'Herkules', 'Hércules', 'Hercule', 'Hércules'],
    Hor: ['Horologium', 'Pendeluhr', 'Reloj', 'Horloge', 'Relógio'],
    Hya: ['Hydra', 'Wasserschlange', 'Hidra', 'Hydre', 'Hidra'],
    Hyi: ['Hydrus', 'Kleine Wasserschlange', 'Hidra Austral', 'Hydre mâle', 'Hidra Macho'],
    Ind: ['Indus', 'Inder', 'Indio', 'Indien', 'Índio'],
    Lac: ['Lacerta', 'Eidechse', 'Lagarto', 'Lézard', 'Lagarto'],
    Leo: ['Leo', 'Löwe', 'Leo', 'Lion', 'Leão'],
    LMi: ['Leo Minor', 'Kleiner Löwe', 'León Menor', 'Petit Lion', 'Leão Menor'],
    Lep: ['Lepus', 'Hase', 'Liebre', 'Lièvre', 'Lebre'],
    Lib: ['Libra', 'Waage', 'Libra', 'Balance', 'Libra'],
    Lup: ['Lupus', 'Wolf', 'Lobo', 'Loup', 'Lobo'],
    Lyn: ['Lynx', 'Luchs', 'Lince', 'Lynx', 'Lince'],
    Lyr: ['Lyra', 'Leier', 'Lira', 'Lyre', 'Lira'],
    Men: ['Mensa', 'Tafelberg', 'Mesa', 'Table', 'Mesa'],
    Mic: ['Microscopium', 'Mikroskop', 'Microscopio', 'Microscope', 'Microscópio'],
    Mon: ['Monoceros', 'Einhorn', 'Unicornio', 'Licorne', 'Unicórnio'],
    Mus: ['Musca', 'Fliege', 'Mosca', 'Mouche', 'Mosca'],
    Nor: ['Norma', 'Winkelmaß', 'Escuadra', 'Règle', 'Régua'],
    Oct: ['Octans', 'Oktant', 'Octante', 'Octant', 'Oitante'],
    Oph: ['Ophiuchus', 'Schlangenträger', 'Ofiuco', 'Ophiuchus', 'Ofiúco'],
    Ori: ['Orion', 'Orion', 'Orión', 'Orion', 'Órion'],
    Pav: ['Pavo', 'Pfau', 'Pavo', 'Paon', 'Pavão'],
    Peg: ['Pegasus', 'Pegasus', 'Pegaso', 'Pégase', 'Pégaso'],
    Per: ['Perseus', 'Perseus', 'Perseo', 'Persée', 'Perseu'],
    Phe: ['Phoenix', 'Phönix', 'Fénix', 'Phénix', 'Fênix'],
    Pic: ['Pictor', 'Maler', 'Caballete del Pintor', 'Peintre', 'Pintor'],
    PsA: ['Piscis Austrinus', 'Südlicher Fisch', 'Pez Austral', 'Poisson austral', 'Peixe Austral'],
    Psc: ['Pisces', 'Fische', 'Peces', 'Poissons', 'Peixes'],
    Pup: ['Puppis', 'Achterdeck', 'Popa', 'Poupe', 'Popa'],
    Pyx: ['Pyxis', 'Schiffskompass', 'Brújula', 'Boussole', 'Bússola'],
    Ret: ['Reticulum', 'Netz', 'Retículo', 'Réticule', 'Retículo'],
    Scl: ['Sculptor', 'Bildhauer', 'Escultor', 'Sculpteur', 'Escultor'],
    Sco: ['Scorpius', 'Skorpion', 'Escorpio', 'Scorpion', 'Escorpião'],
    Sct: ['Scutum', 'Schild', 'Escudo', 'Écu de Sobieski', 'Escudo'],
    Ser: ['Serpens', 'Schlange', 'Serpiente', 'Serpent', 'Serpente'],
    Sex: ['Sextans', 'Sextant', 'Sextante', 'Sextant', 'Sextante'],
    Sge: ['Sagitta', 'Pfeil', 'Flecha', 'Flèche', 'Seta'],
    Sgr: ['Sagittarius', 'Schütze', 'Sagitario', 'Sagittaire', 'Sagitário'],
    Tau: ['Taurus', 'Stier', 'Tauro', 'Taureau', 'Touro'],
    Tel: ['Telescopium', 'Teleskop', 'Telescopio', 'Télescope', 'Telescópio'],
    TrA: ['Triangulum Australe', 'Südliches Dreieck', 'Triángulo Austral', 'Triangle austral', 'Triângulo Austral'],
    Tri: ['Triangulum', 'Dreieck', 'Triángulo', 'Triangle', 'Triângulo'],
    Tuc: ['Tucana', 'Tukan', 'Tucán', 'Toucan', 'Tucano'],
    UMa: ['Ursa Major', 'Großer Bär', 'Osa Mayor', 'Grande Ourse', 'Ursa Maior'],
    UMi: ['Ursa Minor', 'Kleiner Bär', 'Osa Menor', 'Petite Ourse', 'Ursa Menor'],
    Vel: ['Vela', 'Segel', 'Vela', 'Voiles', 'Vela'],
    Vir: ['Virgo', 'Jungfrau', 'Virgo', 'Vierge', 'Virgem'],
    Vol: ['Volans', 'Fliegender Fisch', 'Pez Volador', 'Poisson volant', 'Peixe Voador'],
    Vul: ['Vulpecula', 'Fuchs', 'Zorra', 'Petit Renard', 'Raposa']
  };

  function normalizeAngle(deg) {
    return ((deg % 360) + 360) % 360;
  }

  function normalizeSigned(deg) {
    var d = normalizeAngle(deg);
    return d > 180 ? d - 360 : d;
  }

  function julianDate(ms) {
    return JD_UNIX + ms / DAY_MS;
  }

  function centuries(ms) {
    return (julianDate(ms) - J2000) / 36525;
  }

  function solveKepler(m, e) {
    var ecc = m + e * Math.sin(m);
    for (var k = 0; k < 30; k++) {
      var delta = (ecc - e * Math.sin(ecc) - m) / (1 - e * Math.cos(ecc));
      ecc -= delta;
      if (Math.abs(delta) < 1e-12) break;
    }
    return ecc;
  }

  function elements(id, ms) {
    var body = CATALOG[id];
    if (!body) return null;
    var t = centuries(ms);
    var year = new Date(ms).getUTCFullYear();
    var useTable1 = !body.table2 || (year >= 1800 && year <= 2050);
    var el = useTable1 ? body.table1 : body.table2;
    var a = el[0] + el[6] * t;
    var e = el[1] + el[7] * t;
    var inc = el[2] + el[8] * t;
    var meanLong = el[3] + el[9] * t;
    var varpi = el[4] + el[10] * t;
    var node = el[5] + el[11] * t;
    var meanAnomaly = meanLong - varpi;
    if (!useTable1 && body.table2b) {
      var b = body.table2b[0], c = body.table2b[1], s = body.table2b[2], f = body.table2b[3];
      var fr = f * t * Math.PI / 180;
      meanAnomaly += b * t * t + c * Math.cos(fr) + s * Math.sin(fr);
    }
    return { a: a, e: e, inc: inc, node: node, varpi: varpi, meanAnomaly: meanAnomaly };
  }

  function positionFrom(el, meanAnomalyDeg) {
    var m = normalizeSigned(meanAnomalyDeg) * Math.PI / 180;
    var E = solveKepler(m, el.e);
    var xp = el.a * (Math.cos(E) - el.e);
    var yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
    var w = (el.varpi - el.node) * Math.PI / 180;
    var o = el.node * Math.PI / 180;
    var i = el.inc * Math.PI / 180;
    var cw = Math.cos(w), sw = Math.sin(w), co = Math.cos(o), so = Math.sin(o);
    var ci = Math.cos(i), si = Math.sin(i);
    return {
      x: (cw * co - sw * so * ci) * xp + (-sw * co - cw * so * ci) * yp,
      y: (cw * so + sw * co * ci) * xp + (-sw * so + cw * co * ci) * yp,
      z: (sw * si) * xp + (cw * si) * yp
    };
  }

  function heliocentric(id, ms) {
    var el = elements(id, ms);
    if (!el) return null;
    return positionFrom(el, el.meanAnomaly);
  }

  function orbitSamples(id, ms, count) {
    var el = elements(id, ms);
    var n = count || 180;
    var pts = [];
    for (var i = 0; i < n; i++) {
      pts.push(positionFrom(el, (i / n) * 360));
    }
    return pts;
  }

  function hypot3(p) {
    return Math.hypot(p.x, p.y, p.z);
  }

  function separation(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  }

  function orbitalSpeed(rAu, aAu) {
    var r = rAu * AU_KM;
    var a = aAu * AU_KM;
    var inside = GM_SUN_KM * (2 / r - 1 / a);
    return inside > 0 ? Math.sqrt(inside) : 0;
  }

  function periodDays(aAu) {
    return YEAR_DAYS * Math.pow(aAu, 1.5);
  }

  /**
   * Radial display scale. Inner is linear out to Mars. Full is the existing
   * logarithm out to 32 AU, so Mercury through Neptune stay where they were,
   * then a short continuation so Pluto's aphelion sits outside that rim and
   * the 0.25 eccentricity stays visible.
   */
  var FULL_RIM_AU = 32;
  var PLUTO_REACH_AU = 49.6;
  var PLUTO_EXTRA = 0.46;

  function compressRadius(au, mode) {
    var r = Math.max(au, 0.05);
    if (mode === 'inner') return r / 1.62;
    var t = Math.log(r / 0.3) / Math.log(FULL_RIM_AU / 0.3);
    if (t < 0) t = 0;
    if (r <= FULL_RIM_AU) return 0.16 + Math.min(t, 1) * 0.84;
    var extra = Math.log(r / FULL_RIM_AU) / Math.log(PLUTO_REACH_AU / FULL_RIM_AU);
    if (extra > 1.25) extra = 1.25;
    return 1 + extra * PLUTO_EXTRA;
  }

  function scalePoint(x, y, z, mode) {
    var r = Math.hypot(x, y);
    if (r < 1e-9) return { x: 0, y: 0, z: 0, r: 0 };
    var c = compressRadius(r, mode);
    var s = c / r;
    return { x: x * s, y: y * s, z: z * s, r: c };
  }

  /**
   * Azimuth and tilt after a pointer drag that grabs the near side of the orrery.
   * dx and dy are pixels from the drag origin. Canvas y grows downward, and
   * negative depth is the front of the scene (the bottom of the canvas).
   * Increasing azimuth slides that front point to the right; decreasing tilt
   * drops it down the screen. Tilt stays in [0, 1.2].
   */
  function applyPointerDrag(azimuth, tilt, dx, dy) {
    return {
      azimuth: azimuth + dx * 0.0075,
      tilt: clamp(tilt - dy * 0.0055, 0, 1.2)
    };
  }

  /**
   * Camera zoom. 1 is the view the card opens on. The minimum frames Pluto's
   * inclined orbit with margin, and still leaves Neptune inset. The maximum
   * spreads Mercury through Mars across the card.
   */
  var ZOOM_MIN = 0.48;
  var ZOOM_MAX = 4.5;
  var ZOOM_DEFAULT = 1;
  /* One Firefox line is about a third of a Chrome notch (deltaY ≈ 100px). */
  var WHEEL_LINE_PX = 33;
  var WHEEL_PAGE_PX = 800;
  /* A single event cannot slam the camera from the outer system to the inner. */
  var WHEEL_PIXEL_CAP = 280;
  var WHEEL_GAIN = 0.00115;

  function clampZoom(zoom) {
    return clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  }

  function resetZoom() {
    return ZOOM_DEFAULT;
  }

  /**
   * Wheel delta in CSS pixels. deltaMode 0 is pixels, 1 is lines, 2 is pages.
   * Trackpad pinch-zoom arrives as a pixel wheel with ctrlKey; the same scale
   * keeps a notch and a stream of small deltas proportional.
   */
  function normalizeWheelDelta(deltaY, deltaMode) {
    var mode = deltaMode | 0;
    var pixels = +deltaY || 0;
    if (mode === 1) pixels *= WHEEL_LINE_PX;
    else if (mode === 2) pixels *= WHEEL_PAGE_PX;
    return pixels;
  }

  /**
   * Next zoom after a wheel event. Positive deltaY (wheel down, or a trackpad
   * pinch closing) zooms out. Equal pixel distances are equal factors.
   */
  function wheelZoom(zoom, deltaY, deltaMode) {
    var pixels = normalizeWheelDelta(deltaY, deltaMode);
    if (pixels > WHEEL_PIXEL_CAP) pixels = WHEEL_PIXEL_CAP;
    else if (pixels < -WHEEL_PIXEL_CAP) pixels = -WHEEL_PIXEL_CAP;
    if (!pixels) return clampZoom(zoom);
    return clampZoom(clampZoom(zoom) * Math.exp(-pixels * WHEEL_GAIN));
  }

  /** Distance between two pointer positions, in CSS pixels. */
  function pointerSpan(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /**
   * Two-finger pinch. Spreading the fingers (distance > startDistance) zooms in.
   * A missing distance keeps the zoom where the gesture started.
   */
  function pinchZoom(startZoom, startDistance, distance) {
    var start = clampZoom(startZoom);
    if (!(startDistance > 0) || !(distance > 0)) return start;
    return clampZoom(start * (distance / startDistance));
  }

  /**
   * Drag anchor for the finger that remains after a pinch. Angles stay as they
   * are, and the origin is that finger's current point, so the next delta
   * starts at zero and the camera does not jump. moved is set so lifting the
   * finger is not a tap.
   */
  function handoffDrag(pointer, azimuth, tilt) {
    return {
      x: pointer.x,
      y: pointer.y,
      moved: true,
      az: azimuth,
      tilt: tilt
    };
  }

  /**
   * Stage pixels per scaled astronomical unit.
   * Inner mode wins over the maximized framing, matching the card's buttons.
   */
  function viewUnit(minSide, mode, zoom, showAll) {
    var base = 0.4;
    if (mode === 'inner') base = 0.44;
    else if (showAll) base = 0.33;
    return minSide * base * clampZoom(zoom);
  }

  /**
   * Planet discs stay near their un-zoomed size: a little larger when the
   * orbits open up, never a blob, and never a speck when the system is small.
   */
  function markerZoomScale(zoom) {
    var s = Math.pow(clampZoom(zoom), 0.12);
    if (s < 0.88) s = 0.88;
    if (s > 1.32) s = 1.32;
    return s;
  }

  /**
   * Sun disc in CSS pixels. At zoom 1 this is the original cap (5..14).
   * Further zoom raises the cap a little so the Sun stays the focus.
   */
  function sunCoreRadius(unit, zoom) {
    var z = clampZoom(zoom);
    var cap = 14 * Math.pow(z, 0.22);
    if (cap < 12) cap = 12;
    if (cap > 22) cap = 22;
    var core = unit * 0.055;
    if (core < 5) core = 5;
    if (core > cap) core = cap;
    return core;
  }

  /**
   * Tilted view of ecliptic coordinates.
   * tilt 0 is top-down. Screen y is positive downward, matching a canvas.
   */
  function project(x, y, z, azimuth, tilt) {
    var ca = Math.cos(azimuth), sa = Math.sin(azimuth);
    var xr = x * ca - y * sa;
    var yr = x * sa + y * ca;
    var ct = Math.cos(tilt), st = Math.sin(tilt);
    var y2 = yr * ct - z * st;
    var depth = yr * st + z * ct;
    return { x: xr, y: -y2, depth: depth };
  }

  /** Unit vector from a planet toward the Sun (the origin). */
  function sunward(x, y, z) {
    var len = Math.hypot(x, y, z) || 1;
    return { x: -x / len, y: -y / len, z: -z / len };
  }

  function elongationOf(planet, earth) {
    var sx = -earth.x, sy = -earth.y, sz = -earth.z;
    var px = planet.x - earth.x, py = planet.y - earth.y, pz = planet.z - earth.z;
    var sl = Math.hypot(sx, sy, sz) || 1;
    var pl = Math.hypot(px, py, pz) || 1;
    var dot = (sx * px + sy * py + sz * pz) / (sl * pl);
    if (dot > 1) dot = 1;
    if (dot < -1) dot = -1;
    var sunLon = Math.atan2(sy, sx);
    var plaLon = Math.atan2(py, px);
    var delta = plaLon - sunLon;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return {
      degrees: Math.acos(dot) * 180 / Math.PI,
      limb: delta >= 0 ? 'evening' : 'morning'
    };
  }

  function visibilityKind(opts) {
    opts = opts || {};
    if (opts.body === 'earth') return 'home';
    if (opts.elongationDeg != null && opts.elongationDeg < 10) return 'glare';
    if (opts.altitude != null && opts.sunAltitude != null) {
      if (opts.altitude > 5 && opts.sunAltitude < -6) return 'night';
      if (opts.altitude > 5) return 'day';
      return 'down';
    }
    return opts.limb === 'morning' ? 'morning' : 'evening';
  }

  function eclipticToRaDec(x, y, z) {
    var ce = Math.cos(OBLIQUITY), se = Math.sin(OBLIQUITY);
    var xe = x;
    var ye = y * ce - z * se;
    var ze = y * se + z * ce;
    var ra = Math.atan2(ye, xe);
    if (ra < 0) ra += Math.PI * 2;
    var dec = Math.atan2(ze, Math.hypot(xe, ye));
    return { raHours: ra * 12 / Math.PI, decDeg: dec * 180 / Math.PI };
  }

  function constellationName(symbol, lang) {
    var row = NAMES[symbol];
    if (!row) return symbol || '';
    var idx = LANGS[lang];
    if (idx == null) idx = 0;
    return row[idx];
  }

  function stepTime(ms, daysPerSecond, dtSeconds) {
    var next = ms + daysPerSecond * dtSeconds * DAY_MS;
    if (next < RANGE_START) return { ms: RANGE_START, clamped: true };
    if (next > RANGE_END) return { ms: RANGE_END, clamped: true };
    return { ms: next, clamped: false };
  }

  function clampTime(ms) {
    if (ms < RANGE_START) return RANGE_START;
    if (ms > RANGE_END) return RANGE_END;
    return ms;
  }

  function dayIndex(ms) {
    return Math.round((clampTime(ms) - RANGE_START) / DAY_MS);
  }

  function fromDayIndex(index) {
    return clampTime(RANGE_START + index * DAY_MS);
  }

  function spanDays() {
    return Math.round((RANGE_END - RANGE_START) / DAY_MS);
  }

  function rectsOverlap(a, b, gap) {
    return !(a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x ||
      a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y);
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * Place callout boxes so they stay inside bounds and avoid each other.
   * anchors: [{id, x, y}]. labelFor(id) → {w, h}. bounds: {x, y, w, h}.
   */
  function placeLabels(anchors, bounds, labelFor) {
    var cx = bounds.x + bounds.w / 2;
    var cy = bounds.y + bounds.h / 2;
    var ordered = anchors.slice().sort(function (a, b) {
      var da = (a.x - cx) * (a.x - cx) + (a.y - cy) * (a.y - cy);
      var db = (b.x - cx) * (b.x - cx) + (b.y - cy) * (b.y - cy);
      return db - da;
    });
    var placed = [];
    ordered.forEach(function (anchor) {
      var size = labelFor(anchor.id);
      var dx = anchor.x - cx;
      var dy = anchor.y - cy;
      var len = Math.hypot(dx, dy) || 1;
      var ux = dx / len;
      var uy = dy / len;
      var best = null;
      var bestScore = Infinity;
      for (var i = 0; i < 14; i++) {
        var turn = i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.38;
        var ang = Math.atan2(uy, ux) + turn;
        var dist = 16 + Math.floor(i / 2) * 10;
        var lx = anchor.x + Math.cos(ang) * dist;
        var ly = anchor.y + Math.sin(ang) * dist - size.h * 0.35;
        if (Math.cos(ang) < -0.15) lx -= size.w;
        var box = {
          id: anchor.id,
          ax: anchor.x,
          ay: anchor.y,
          x: clamp(lx, bounds.x, bounds.x + bounds.w - size.w),
          y: clamp(ly, bounds.y, bounds.y + bounds.h - size.h),
          w: size.w,
          h: size.h
        };
        var score = Math.hypot((box.x + size.w / 2) - (anchor.x + Math.cos(ang) * dist),
          (box.y + size.h / 2) - (anchor.y + Math.sin(ang) * dist)) * 0.15;
        score += dist * 0.02;
        var mx = box.x + size.w / 2 - cx;
        var my = box.y + size.h / 2 - cy;
        if (mx * ux + my * uy < 0) score += 30;
        for (var p = 0; p < placed.length; p++) {
          if (rectsOverlap(box, placed[p], 5)) score += 120;
        }
        if (score < bestScore) {
          bestScore = score;
          best = box;
        }
      }
      placed.push(best);
    });
    relaxLabels(placed, bounds);
    return placed;
  }

  function relaxLabels(placed, bounds) {
    var gap = 6;
    for (var iter = 0; iter < 28; iter++) {
      var moved = false;
      for (var i = 0; i < placed.length; i++) {
        for (var j = i + 1; j < placed.length; j++) {
          var a = placed[i];
          var b = placed[j];
          if (!rectsOverlap(a, b, gap)) continue;
          var ax = a.x + a.w / 2;
          var ay = a.y + a.h / 2;
          var bx = b.x + b.w / 2;
          var by = b.y + b.h / 2;
          var dx = bx - ax;
          var dy = by - ay;
          var len = Math.hypot(dx, dy) || 1;
          var push = 5;
          a.x = clamp(a.x - (dx / len) * push, bounds.x, bounds.x + bounds.w - a.w);
          a.y = clamp(a.y - (dy / len) * push, bounds.y, bounds.y + bounds.h - a.h);
          b.x = clamp(b.x + (dx / len) * push, bounds.x, bounds.x + bounds.w - b.w);
          b.y = clamp(b.y + (dy / len) * push, bounds.y, bounds.y + bounds.h - b.h);
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }

  function unit(v) {
    var l = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }

  function equatorialToEcliptic(x, y, z) {
    var ce = Math.cos(OBLIQUITY), se = Math.sin(OBLIQUITY);
    return { x: x, y: y * ce + z * se, z: -y * se + z * ce };
  }

  /* Saturn's north pole, J2000 equatorial RA/Dec, in the ecliptic frame. */
  var SATURN_POLE = (function () {
    var ra = 40.589 * Math.PI / 180;
    var dec = 83.537 * Math.PI / 180;
    var x = Math.cos(dec) * Math.cos(ra);
    var y = Math.cos(dec) * Math.sin(ra);
    var z = Math.sin(dec);
    return unit(equatorialToEcliptic(x, y, z));
  })();

  function ringBasis(pole) {
    var p = unit(pole);
    var ref = Math.abs(p.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    var u = unit(cross(p, ref));
    var v = cross(p, u);
    return { u: u, v: v };
  }

  function systemAt(ms) {
    var earth = heliocentric('earth', ms);
    var out = [];
    for (var i = 0; i < ORDER.length; i++) {
      var id = ORDER[i];
      var el = elements(id, ms);
      var p = positionFrom(el, el.meanAnomaly);
      var sunAu = hypot3(p);
      var earthAu = id === 'earth' ? 0 : separation(p, earth);
      var elong = id === 'earth' ? null : elongationOf(p, earth);
      var dirx = id === 'earth' ? p.x : p.x - earth.x;
      var diry = id === 'earth' ? p.y : p.y - earth.y;
      var dirz = id === 'earth' ? p.z : p.z - earth.z;
      var sky = eclipticToRaDec(dirx, diry, dirz);
      out.push({
        id: id,
        x: p.x, y: p.y, z: p.z,
        a: el.a,
        sunAu: sunAu,
        earthAu: earthAu,
        speed: orbitalSpeed(sunAu, el.a),
        periodDays: periodDays(el.a),
        elongation: elong,
        raHours: sky.raHours,
        decDeg: sky.decDeg,
        inc: el.inc,
        dwarf: !!DWARF[id]
      });
    }
    return out;
  }

  function speedById(id) {
    for (var i = 0; i < SPEEDS.length; i++) {
      if (SPEEDS[i].id === id) return SPEEDS[i];
    }
    return SPEEDS[1];
  }

  root.OrbitlyOrreryMath = {
    ORDER: ORDER,
    INNER: INNER,
    SPEEDS: SPEEDS,
    RANGE_START: RANGE_START,
    RANGE_END: RANGE_END,
    SATURN_POLE: SATURN_POLE,
    julianDate: julianDate,
    elements: elements,
    heliocentric: heliocentric,
    orbitSamples: orbitSamples,
    separation: separation,
    orbitalSpeed: orbitalSpeed,
    periodDays: periodDays,
    compressRadius: compressRadius,
    scalePoint: scalePoint,
    project: project,
    applyPointerDrag: applyPointerDrag,
    ZOOM_MIN: ZOOM_MIN,
    ZOOM_MAX: ZOOM_MAX,
    ZOOM_DEFAULT: ZOOM_DEFAULT,
    clampZoom: clampZoom,
    resetZoom: resetZoom,
    normalizeWheelDelta: normalizeWheelDelta,
    wheelZoom: wheelZoom,
    pointerSpan: pointerSpan,
    pinchZoom: pinchZoom,
    handoffDrag: handoffDrag,
    viewUnit: viewUnit,
    markerZoomScale: markerZoomScale,
    sunCoreRadius: sunCoreRadius,
    sunward: sunward,
    elongationOf: elongationOf,
    visibilityKind: visibilityKind,
    eclipticToRaDec: eclipticToRaDec,
    constellationName: constellationName,
    stepTime: stepTime,
    clampTime: clampTime,
    dayIndex: dayIndex,
    fromDayIndex: fromDayIndex,
    spanDays: spanDays,
    placeLabels: placeLabels,
    ringBasis: ringBasis,
    systemAt: systemAt,
    speedById: speedById
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
